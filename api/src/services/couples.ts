import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { couples, members, users } from '../db/schema.js';
import { notFound } from '../errors.js';
import { serializeCouple, serializeUser, type CoupleDto, type MeDto } from '../serializers.js';

export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_LENGTH = 6;
export const INVITE_RE = new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_LENGTH}}$`);

export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_LENGTH; i++) code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return code;
}

/** trim, maiúsculas, sem espaços nem hífens. */
export function normalizeInviteCode(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export async function loadCouple(db: Db, coupleId: string): Promise<CoupleDto | null> {
  const [couple] = await db.select().from(couples).where(eq(couples.id, coupleId)).limit(1);
  if (!couple) return null;
  const memberRows = await db
    .select({ userId: members.userId, side: members.side, name: users.name })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(eq(members.coupleId, coupleId));
  return serializeCouple(couple, memberRows);
}

export async function buildMe(db: Db, userId: string): Promise<MeDto> {
  const [user] = await db
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw notFound('Usuário não encontrado.');
  const [membership] = await db
    .select({ coupleId: members.coupleId, side: members.side })
    .from(members)
    .where(eq(members.userId, userId))
    .limit(1);
  if (!membership) return { user: serializeUser(user), couple: null, side: null };
  const couple = await loadCouple(db, membership.coupleId);
  return { user: serializeUser(user), couple, side: couple ? membership.side : null };
}
