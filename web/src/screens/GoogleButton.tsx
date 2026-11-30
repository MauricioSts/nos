// Botão oficial "Continuar com Google" (Google Identity Services).
// O Google devolve um ID token (JWT) que a API confere em POST /auth/google.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/client';
import { useGoogleLogin } from '../api/hooks';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleId {
  initialize(cfg: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; use_fedcm_for_button?: boolean }): void;
  renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<GoogleId> | null = null;
function loadGis(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve(window.google.accounts.id);
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('gis')));
    s.onerror = () => {
      loading = null;
      reject(new Error('gis'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export const googleEnabled = CLIENT_ID !== '';

export function GoogleButton({ text = 'continue_with' }: { text?: 'continue_with' | 'signup_with' | 'signin_with' }) {
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const google = useGoogleLogin();
  const mutate = useRef(google.mutate);
  mutate.current = google.mutate;
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!googleEnabled) return;
    let alive = true;
    loadGis()
      .then(id => {
        if (!alive || !ref.current) return;
        id.initialize({
          client_id: CLIENT_ID,
          ux_mode: 'popup',
          use_fedcm_for_button: true,
          callback: ({ credential }) =>
            mutate.current(credential, { onSuccess: me => navigate(me.couple ? '/' : '/casal', { replace: true }) })
        });
        const width = Math.min(400, Math.max(200, Math.round(ref.current.getBoundingClientRect().width)));
        id.renderButton(ref.current, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text, logo_alignment: 'center', width, locale: 'pt-BR' });
      })
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [navigate, text]);

  if (!googleEnabled) return null;
  const err = google.error instanceof ApiError ? google.error.message : google.error ? 'Algo deu errado. Tente de novo.' : null;

  return (
    <div className="google-auth">
      <div className="or"><span>ou</span></div>
      <div ref={ref} className="google-btn" aria-busy={google.isPending} />
      {google.isPending && <p className="auth-sub" style={{ marginTop: 8 }}>Entrando…</p>}
      {loadError && <p className="f-err">Não deu pra carregar o login do Google.</p>}
      {err && <p className="f-err" role="alert">{err}</p>}
    </div>
  );
}
