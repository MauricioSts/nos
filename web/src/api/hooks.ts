import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, upload, ApiError } from './client';
import type { Category, Couple, Me, Memory, Side } from './types';
import { toast } from '../toast';

/* ---------------- chaves e helpers de cache ---------------- */

export const qk = {
  me: ['me'] as const,
  memories: (year?: number) => ['memories', year ?? 'all'] as const,
  memory: (id: string) => ['memory', id] as const
};

type List = { memories: Memory[] };

const byDateDesc = (x: Memory, y: Memory) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt);

/** ano da chave ['memories', 2026 | 'all'] */
const yearOfKey = (key: readonly unknown[]) => (typeof key[1] === 'number' ? key[1] : null);

/** Insere/atualiza uma memória em todas as listas em cache (respeitando o filtro de ano) e no detalhe. */
export function upsertMemory(qc: QueryClient, m: Memory) {
  for (const [key, data] of qc.getQueriesData<List>({ queryKey: ['memories'] })) {
    if (!data) continue;
    const y = yearOfKey(key);
    const fits = y === null || m.date.startsWith(String(y));
    const rest = data.memories.filter(x => x.id !== m.id);
    qc.setQueryData<List>(key, { memories: fits ? [...rest, m].sort(byDateDesc) : rest });
  }
  qc.setQueryData(qk.memory(m.id), m);
}

export function removeMemory(qc: QueryClient, id: string) {
  for (const [key, data] of qc.getQueriesData<List>({ queryKey: ['memories'] })) {
    if (data) qc.setQueryData<List>(key, { memories: data.memories.filter(x => x.id !== id) });
  }
  qc.removeQueries({ queryKey: qk.memory(id) });
}

/** Acha uma memória em qualquer cache (detalhe ou listas). */
export function findMemory(qc: QueryClient, id: string): Memory | undefined {
  const one = qc.getQueryData<Memory>(qk.memory(id));
  if (one) return one;
  for (const [, data] of qc.getQueriesData<List>({ queryKey: ['memories'] })) {
    const m = data?.memories.find(x => x.id === id);
    if (m) return m;
  }
  return undefined;
}

/** Snapshot de tudo que envolve uma memória, pra desfazer um update otimista. */
function snapshot(qc: QueryClient, id: string) {
  const lists = qc.getQueriesData<List>({ queryKey: ['memories'] });
  const one = qc.getQueryData<Memory>(qk.memory(id));
  return () => {
    for (const [key, data] of lists) qc.setQueryData(key, data);
    if (one) qc.setQueryData(qk.memory(id), one);
  };
}

const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : 'Algo deu errado. Tente de novo.');

/* ---------------- sessão e casal ---------------- */

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: () => api<Me>('/me'),
    retry: (n, e) => !(e instanceof ApiError && e.status === 401) && n < 2,
    staleTime: 60_000
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { email: string; password: string }) => api<Me>('/auth/login', { method: 'POST', body: b }),
    onSuccess: me => {
      qc.clear();
      qc.setQueryData(qk.me, me);
    }
  });
}

export function useVerifyEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { email: string; code: string }) => api<Me>('/auth/verify', { method: 'POST', body: b }),
    onSuccess: me => {
      qc.clear();
      qc.setQueryData(qk.me, me);
    }
  });
}

export function useResendCode() {
  return useMutation({
    mutationFn: (email: string) => api<void>('/auth/resend', { method: 'POST', body: { email } })
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { name: string; email: string; password: string }) =>
      api<{ pending: true; email: string }>('/auth/register', { method: 'POST', body: b }),
    onSuccess: () => qc.clear()
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => qc.clear()
  });
}

export function useCreateCouple() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { nameA?: string; nameB: string; since: string }) => api<Me>('/couple', { method: 'POST', body: b }),
    onSuccess: me => qc.setQueryData(qk.me, me)
  });
}

export function useJoinCouple() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api<Me>('/couple/join', { method: 'POST', body: { code } }),
    onSuccess: me => qc.setQueryData(qk.me, me)
  });
}

export function useUpdateCouple() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { nameA?: string; nameB?: string; since?: string }) => api<Couple>('/couple', { method: 'PATCH', body: b }),
    onSuccess: couple => qc.setQueryData<Me>(qk.me, me => (me ? { ...me, couple } : me)),
    onError: fail
  });
}

/* ---------------- memórias ---------------- */

export function useMemories(year?: number, enabled = true) {
  return useQuery({
    queryKey: qk.memories(year),
    queryFn: () => api<List>(year ? `/memories?year=${year}` : '/memories'),
    enabled
  });
}

export function useMemory(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: qk.memory(id ?? ''),
    queryFn: () => api<Memory>(`/memories/${id}`),
    enabled: !!id,
    initialData: () => (id ? findMemory(qc, id) : undefined),
    staleTime: 30_000
  });
}

export interface MemoryFields {
  title: string;
  date: string;
  place: string;
  category: Category;
}

export function useCreateMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: MemoryFields & { score?: number; note?: string; files: Blob[]; onProgress?: (p: number) => void }) => {
      const f = new FormData();
      // campos de texto antes dos arquivos (o backend lê o multipart em ordem)
      f.append('title', v.title);
      f.append('date', v.date);
      f.append('place', v.place);
      f.append('category', v.category);
      if (v.score) f.append('score', String(v.score));
      if (v.note) f.append('note', v.note);
      v.files.forEach((b, i) => f.append('photos', b, fileName(b, i)));
      return upload<Memory>('/memories', 'POST', f, v.onProgress);
    },
    onSuccess: m => upsertMemory(qc, m)
  });
}

const fileName = (b: Blob, i: number) =>
  b instanceof File && b.name
    ? b.name
    : b.type.startsWith('video/')
      ? `video-${i + 1}.${b.type === 'video/quicktime' ? 'mov' : 'mp4'}`
      : `foto-${i + 1}.${b.type === 'image/png' ? 'png' : b.type === 'image/webp' ? 'webp' : 'jpg'}`;

export function useUpdateMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; patch: Partial<MemoryFields> & { favorite?: boolean } }) =>
      api<Memory>(`/memories/${v.id}`, { method: 'PATCH', body: v.patch }),
    onMutate: async v => {
      await qc.cancelQueries({ queryKey: ['memories'] });
      await qc.cancelQueries({ queryKey: qk.memory(v.id) });
      const undo = snapshot(qc, v.id);
      const cur = findMemory(qc, v.id);
      if (cur) upsertMemory(qc, { ...cur, ...v.patch });
      return { undo };
    },
    onError: (e, _v, ctx) => {
      ctx?.undo();
      fail(e);
    },
    onSuccess: m => upsertMemory(qc, m)
  });
}

export function useDeleteMemory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/memories/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => removeMemory(qc, id),
    onError: fail
  });
}

/**
 * Nota + comentário de quem está logado. O PUT sempre grava os dois campos,
 * então mande o valor atual do outro campo (o hook completa a partir do cache).
 */
export function useRate(side: Side | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; score?: number | null; note?: string | null }) => {
      const cur = findMemory(qc, v.id);
      const score = v.score !== undefined ? v.score : (side && cur?.ratings[side]) ?? null;
      // `note` só vai quando muda: omitido, o backend mantém o comentário atual (evita sobrescrever um mais novo)
      const body = v.note !== undefined ? { score, note: v.note } : { score };
      return api<Memory>(`/memories/${v.id}/rating`, { method: 'PUT', body });
    },
    onMutate: async v => {
      await qc.cancelQueries({ queryKey: ['memories'] });
      await qc.cancelQueries({ queryKey: qk.memory(v.id) });
      const undo = snapshot(qc, v.id);
      const cur = findMemory(qc, v.id);
      if (cur && side) {
        const ratings = { ...cur.ratings };
        const notes = { ...cur.notes };
        if (v.score !== undefined) {
          if (v.score) ratings[side] = v.score;
          else delete ratings[side];
        }
        if (v.note !== undefined) {
          if (v.note) notes[side] = v.note;
          else delete notes[side];
        }
        const seenBy = cur.seenBy.includes(side) ? cur.seenBy : ([...cur.seenBy, side].sort() as Side[]);
        upsertMemory(qc, { ...cur, ratings, notes, seenBy });
      }
      return { undo };
    },
    onError: (e, _v, ctx) => {
      ctx?.undo();
      fail(e);
    },
    onSuccess: m => upsertMemory(qc, m)
  });
}

/** Abriu a memória: tira o selo "novo" pra quem está logado (otimista; falha é silenciosa). */
export function useMarkSeen(side: Side) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Memory>(`/memories/${id}/seen`, { method: 'POST' }),
    onMutate: id => {
      const cur = findMemory(qc, id);
      if (cur && !cur.seenBy.includes(side)) upsertMemory(qc, { ...cur, seenBy: [...cur.seenBy, side].sort() as Side[] });
    },
    onSuccess: m => upsertMemory(qc, m)
  });
}

export function useAddPhotos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; files: Blob[]; onProgress?: (p: number) => void }) => {
      const f = new FormData();
      v.files.forEach((b, i) => f.append('photos', b, fileName(b, i)));
      return upload<Memory>(`/memories/${v.id}/photos`, 'POST', f, v.onProgress);
    },
    onSuccess: m => upsertMemory(qc, m)
  });
}

export function useDeletePhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; photoId: string }) => api<Memory>(`/memories/${v.id}/photos/${v.photoId}`, { method: 'DELETE' }),
    onSuccess: m => upsertMemory(qc, m)
  });
}

export function useReorderPhotos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; photoIds: string[] }) =>
      api<Memory>(`/memories/${v.id}/photos/order`, { method: 'PATCH', body: { photoIds: v.photoIds } }),
    onSuccess: m => upsertMemory(qc, m),
    onError: fail
  });
}
