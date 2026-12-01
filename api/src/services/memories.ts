import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import {
  memories,
  memoryViews,
  photos,
  ratings,
  type MemoryRow,
  type MemoryViewRow,
  type PhotoRow,
  type RatingRow,
} from '../db/schema.js';
import { notFound } from '../errors.js';
import { serializeMemory, type MemoryDto } from '../serializers.js';

export const MEMORY_NOT_FOUND = 'Memória não encontrada.';

async function hydrate(db: Db, publicUrl: string, rows: MemoryRow[]): Promise<MemoryDto[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const photoRows = await db
    .select()
    .from(photos)
    .where(inArray(photos.memoryId, ids))
    .orderBy(asc(photos.memoryId), asc(photos.position));
  const ratingRows = await db.select().from(ratings).where(inArray(ratings.memoryId, ids));
  const viewRows = await db.select().from(memoryViews).where(inArray(memoryViews.memoryId, ids));

  const photosBy = new Map<string, PhotoRow[]>();
  for (const p of photoRows) {
    const list = photosBy.get(p.memoryId) ?? [];
    list.push(p);
    photosBy.set(p.memoryId, list);
  }
  const ratingsBy = new Map<string, RatingRow[]>();
  for (const r of ratingRows) {
    const list = ratingsBy.get(r.memoryId) ?? [];
    list.push(r);
    ratingsBy.set(r.memoryId, list);
  }
  const viewsBy = new Map<string, MemoryViewRow[]>();
  for (const v of viewRows) {
    const list = viewsBy.get(v.memoryId) ?? [];
    list.push(v);
    viewsBy.set(v.memoryId, list);
  }
  return rows.map((m) =>
    serializeMemory(m, photosBy.get(m.id) ?? [], ratingsBy.get(m.id) ?? [], publicUrl, viewsBy.get(m.id) ?? []),
  );
}

export async function listMemories(
  db: Db,
  publicUrl: string,
  coupleId: string,
  year?: number,
): Promise<MemoryDto[]> {
  const conditions = [eq(memories.coupleId, coupleId)];
  if (year !== undefined) {
    const y = String(year).padStart(4, '0');
    conditions.push(gte(memories.happenedOn, `${y}-01-01`), lte(memories.happenedOn, `${y}-12-31`));
  }
  const rows = await db
    .select()
    .from(memories)
    .where(and(...conditions))
    .orderBy(desc(memories.happenedOn), desc(memories.createdAt));
  return hydrate(db, publicUrl, rows);
}

export async function getMemory(
  db: Db,
  publicUrl: string,
  coupleId: string,
  id: string,
): Promise<MemoryDto | null> {
  const rows = await db
    .select()
    .from(memories)
    .where(and(eq(memories.id, id), eq(memories.coupleId, coupleId)))
    .limit(1);
  const [memory] = await hydrate(db, publicUrl, rows);
  return memory ?? null;
}

export async function getMemoryOrThrow(db: Db, publicUrl: string, coupleId: string, id: string): Promise<MemoryDto> {
  const memory = await getMemory(db, publicUrl, coupleId, id);
  if (!memory) throw notFound(MEMORY_NOT_FOUND);
  return memory;
}

/** Trava a linha da memória (dentro de uma transação) garantindo que é do casal. */
export async function lockMemory(tx: Db, coupleId: string, id: string): Promise<MemoryRow> {
  const [row] = await tx
    .select()
    .from(memories)
    .where(and(eq(memories.id, id), eq(memories.coupleId, coupleId)))
    .for('update');
  if (!row) throw notFound(MEMORY_NOT_FOUND);
  return row;
}

export async function touchMemory(tx: Db, id: string): Promise<void> {
  await tx.update(memories).set({ updatedAt: new Date() }).where(eq(memories.id, id));
}

/** Marca a memória como vista por um lado. Devolve true se é a primeira vez. */
export async function markSeen(db: Db, memoryId: string, side: 'a' | 'b'): Promise<boolean> {
  const inserted = await db
    .insert(memoryViews)
    .values({ memoryId, side })
    .onConflictDoNothing()
    .returning({ side: memoryViews.side });
  return inserted.length > 0;
}
