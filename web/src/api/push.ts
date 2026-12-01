// Web Push do aviso de comentário: pede permissão, inscreve o aparelho e manda a inscrição pra API.
import { useCallback, useEffect, useState } from 'react';
import { api } from './client';

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on' | 'loading';

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** iPhone/iPad só têm push com o app adicionado à Tela de Início. */
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
};

async function currentSub() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

async function send(sub: PushSubscription) {
  const json = sub.toJSON();
  await api('/push/subscriptions', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys } });
}

export function usePush() {
  const [state, setState] = useState<PushState>('loading');

  const refresh = useCallback(async () => {
    if (!supported()) return setState(isIos() && !standalone() ? 'needs-install' : 'unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    const sub = await currentSub().catch(() => null);
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enable = useCallback(async () => {
    setState('loading');
    try {
      // a permissão precisa vir direto do toque (iOS); por isso é a primeira coisa
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return setState(perm === 'denied' ? 'denied' : 'off');
      const { publicKey } = await api<{ publicKey: string | null }>('/push/key');
      if (!publicKey) throw new Error('Notificações desligadas no servidor.');
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
      await send(sub);
      setState('on');
    } catch (e) {
      await refresh();
      throw e;
    }
  }, [refresh]);

  const disable = useCallback(async () => {
    setState('loading');
    try {
      const sub = await currentSub();
      if (sub) {
        await api('/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      }
    } finally {
      await refresh();
    }
  }, [refresh]);

  return { state, enable, disable };
}

/** Já tem inscrição neste aparelho: reenvia pra API (pode ter trocado de conta ou a chave ter girado). */
export async function syncPushSubscription() {
  if (!supported() || Notification.permission !== 'granted') return;
  const sub = await currentSub().catch(() => null);
  if (sub) await send(sub).catch(() => {});
}
