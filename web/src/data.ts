// Lógica de exibição do protótipo (data.ts), agora sobre os tipos da API.
// avg, fmtScore, fmtDate, agrupamento por mês e a retrospectiva continuam no cliente.
import type { Category, Couple, Memory, Side } from './api/types';

export type { Category, Couple, Memory, Side };
export type CategoryId = Category;
export type Who = Side;

export const CATEGORIES: { id: CategoryId; label: string; tint: string }[] = [
  { id: 'date', label: 'Date', tint: 'var(--pink)' },
  { id: 'viagem', label: 'Viagem', tint: 'var(--blue)' },
  { id: 'role', label: 'Rolê', tint: 'var(--purple)' },
  { id: 'casa', label: 'Em casa', tint: 'var(--orange)' },
  { id: 'comida', label: 'Comida', tint: 'var(--yellow)' },
  { id: 'especial', label: 'Especial', tint: 'var(--teal)' }
];

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export const parseDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day);
};
export const fmtDate = (d: string) => {
  const dt = parseDate(d);
  return `${dt.getDate()} de ${MONTHS[dt.getMonth()]}`;
};
export const fmtShort = (d: string) => {
  const dt = parseDate(d);
  return `${dt.getDate()} ${MONTHS[dt.getMonth()].slice(0, 3)}`;
};
export const avg = (m: Memory) => {
  const v = Object.values(m.ratings).filter((x): x is number => typeof x === 'number');
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
};
export const fmtScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
export const daysBetween = (from: string, to = new Date()) =>
  Math.max(0, Math.floor((to.getTime() - parseDate(from).getTime()) / 86400000));

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** a outra pessoa criou e você ainda não abriu nem comentou */
export const isNew = (m: Memory, me: Side) => m.createdBy !== me && !(m.seenBy ?? [me]).includes(me);

/** ordem de postagem: a última guardada primeiro, seja qual for a data da memória */
export const byPosted = (x: Memory, y: Memory) => y.createdAt.localeCompare(x.createdAt) || y.date.localeCompare(x.date);

/** "Hoje", "Ontem", "Últimos 7 dias" ou "março 2026", pelo dia em que foi postada */
export const postedLabel = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  if (days < 7) return 'Últimos 7 dias';
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** nome exibido de cada lado */
export const nameOf = (c: Couple, w: Side) => (w === 'a' ? c.nameA : c.nameB);
/** "" = sem lugar */
export const placeLabel = (p: string) => p || 'Algum lugar';
/** "3 fotos · 1 vídeo" */
export const mediaLabel = (m: { photos: { kind: 'photo' | 'video' }[] }) => {
  const v = m.photos.filter(p => p.kind === 'video').length;
  const f = m.photos.length - v;
  return [f && `${f} ${f === 1 ? 'foto' : 'fotos'}`, v && `${v} ${v === 1 ? 'vídeo' : 'vídeos'}`].filter(Boolean).join(' · ');
};
/** inicial pro avatar, segura com nome vazio */
export const initial = (s: string) => (s.trim()[0] ?? '?').toUpperCase();
