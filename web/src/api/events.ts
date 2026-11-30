import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_URL } from './client';
import { qk, removeMemory, upsertMemory } from './hooks';
import type { Couple, Me, Memory } from './types';

type Handlers = { onMemberJoined?: (c: Couple) => void };

/**
 * Tempo real: abre o EventSource enquanto houver casal e aplica cada evento no cache do TanStack Query.
 * O EventSource reconecta sozinho; ao reconectar, revalida as listas pra não perder nada que chegou offline.
 */
export function useRealtime(enabled: boolean, handlers: Handlers = {}) {
  const qc = useQueryClient();
  const { onMemberJoined } = handlers;

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const es = new EventSource(`${API_URL}/events`, { withCredentials: true });
    let opened = false;

    const parse = <T,>(e: MessageEvent): T | null => {
      try {
        return JSON.parse(e.data) as T;
      } catch {
        return null;
      }
    };

    const onCreatedOrUpdated = (e: MessageEvent) => {
      const m = parse<Memory>(e);
      if (m) upsertMemory(qc, m);
    };
    const onDeleted = (e: MessageEvent) => {
      const d = parse<{ id: string }>(e);
      if (d) removeMemory(qc, d.id);
    };
    const onCouple = (e: MessageEvent) => {
      const c = parse<Couple>(e);
      if (c) qc.setQueryData<Me>(qk.me, me => (me ? { ...me, couple: c } : me));
      qc.invalidateQueries({ queryKey: qk.me });
    };
    const onJoined = (e: MessageEvent) => {
      onCouple(e);
      const c = parse<Couple>(e);
      if (c) onMemberJoined?.(c);
    };
    const onOpen = () => {
      // reconexão: pode ter perdido eventos enquanto estava fora
      if (opened) qc.invalidateQueries({ queryKey: ['memories'] });
      opened = true;
    };

    es.addEventListener('memory.created', onCreatedOrUpdated);
    es.addEventListener('memory.updated', onCreatedOrUpdated);
    es.addEventListener('memory.deleted', onDeleted);
    es.addEventListener('couple.updated', onCouple);
    es.addEventListener('member.joined', onJoined);
    es.addEventListener('open', onOpen);
    return () => es.close();
  }, [enabled, qc, onMemberJoined]);
}
