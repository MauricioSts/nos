// Linhas do banco → tipos do contrato da API.
import type { CoupleRow, MemoryRow, MemoryViewRow, PhotoRow, RatingRow } from './db/schema.js';

export type Side = 'a' | 'b';
export type Category = 'date' | 'viagem' | 'role' | 'casa' | 'comida' | 'especial';

export interface UserDto {
  id: string;
  email: string;
  name: string;
}

export interface CoupleDto {
  id: string;
  nameA: string;
  nameB: string;
  since: string;
  inviteCode: string | null;
  members: { userId: string; side: Side; name: string }[];
}

export interface MeDto {
  user: UserDto;
  couple: CoupleDto | null;
  side: Side | null;
}

export interface PhotoDto {
  id: string;
  /** 'video': url/thumbUrl são o pôster; o vídeo em si está em videoUrl quando status = 'ready' */
  kind: 'photo' | 'video';
  url: string;
  thumbUrl: string;
  videoUrl: string | null;
  status: 'processing' | 'ready' | 'failed';
  durationMs: number | null;
  width: number;
  height: number;
  position: number;
}

export interface MemoryDto {
  id: string;
  title: string;
  date: string;
  place: string;
  category: Category;
  favorite: boolean;
  photos: PhotoDto[];
  ratings: { a?: number; b?: number };
  notes: { a?: string; b?: string };
  createdBy: Side;
  /** lados que já abriram ou comentaram (quem criou sempre está aqui) */
  seenBy: Side[];
  createdAt: string;
  updatedAt: string;
}

export const toIso = (v: Date | string): string => new Date(v).toISOString();

export const toYmd = (v: string | Date): string => {
  if (typeof v === 'string') return v.slice(0, 10);
  // Datas "date" puras: usa os componentes locais para não deslocar o dia.
  const y = v.getFullYear();
  const m = String(v.getMonth() + 1).padStart(2, '0');
  const d = String(v.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export function serializeUser(u: { id: string; email: string; name: string }): UserDto {
  return { id: u.id, email: u.email, name: u.name };
}

export function serializeCouple(
  c: CoupleRow,
  members: { userId: string; side: Side; name: string }[],
): CoupleDto {
  const sorted = [...members].sort((x, y) => x.side.localeCompare(y.side));
  return {
    id: c.id,
    nameA: c.nameA,
    nameB: c.nameB,
    since: toYmd(c.since),
    // O código só é exposto enquanto o casal tem 1 membro.
    inviteCode: sorted.length < 2 ? c.inviteCode : null,
    members: sorted.map((m) => ({ userId: m.userId, side: m.side, name: m.name })),
  };
}

export function photoUrls(publicUrl: string, p: { id: string; hash: string }) {
  const base = publicUrl.replace(/\/+$/, '');
  return {
    url: `${base}/media/${p.id}/full?v=${p.hash}`,
    thumbUrl: `${base}/media/${p.id}/thumb?v=${p.hash}`,
  };
}

export function serializePhoto(p: PhotoRow, publicUrl: string): PhotoDto {
  const { url, thumbUrl } = photoUrls(publicUrl, p);
  const videoUrl =
    p.kind === 'video' && p.status === 'ready' ? `${publicUrl.replace(/\/+$/, '')}/media/${p.id}/video?v=${p.hash}` : null;
  return {
    id: p.id,
    kind: p.kind,
    url,
    thumbUrl,
    videoUrl,
    status: p.status,
    durationMs: p.durationMs ?? null,
    width: p.width,
    height: p.height,
    position: p.position,
  };
}

export function serializeMemory(
  m: MemoryRow,
  photoRows: PhotoRow[],
  ratingRows: RatingRow[],
  publicUrl: string,
  viewRows: Pick<MemoryViewRow, 'side'>[] = [],
): MemoryDto {
  const ratings: { a?: number; b?: number } = {};
  const notes: { a?: string; b?: string } = {};
  for (const r of ratingRows) {
    if (r.score !== null && r.score !== undefined) ratings[r.side] = r.score;
    if (r.note !== null && r.note !== undefined && r.note !== '') notes[r.side] = r.note;
  }
  return {
    id: m.id,
    title: m.title,
    date: toYmd(m.happenedOn),
    place: m.place,
    category: m.category,
    favorite: m.favorite,
    photos: [...photoRows].sort((x, y) => x.position - y.position).map((p) => serializePhoto(p, publicUrl)),
    ratings,
    notes,
    createdBy: m.createdBy,
    seenBy: (['a', 'b'] as const).filter(
      (side) => side === m.createdBy || viewRows.some((v) => v.side === side) || side in ratings || side in notes,
    ),
    createdAt: toIso(m.createdAt),
    updatedAt: toIso(m.updatedAt),
  };
}
