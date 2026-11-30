import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/index.js';
import { members, sessions, users } from '../db/schema.js';
import { forbidden, unauthorized } from '../errors.js';
import type { Side } from '../serializers.js';

export const SESSION_COOKIE = 'memories_session';
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_TTL_MS = 60 * DAY_MS;
export const RENEW_BELOW_MS = 30 * DAY_MS;
const TOUCH_EVERY_MS = 10 * 60 * 1000;

export interface CookieConfig {
  secure: boolean;
  domain?: string;
}

export interface AuthContext {
  sessionId: string;
  user: { id: string; email: string; name: string };
  coupleId: string | null;
  side: Side | null;
}

export interface CoupleAuth extends AuthContext {
  coupleId: string;
  side: Side;
}

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

/** Acha a sessão pelo hash do token; renova se faltar menos de 30 dias. */
export async function resolveSession(
  db: Db,
  token: string,
): Promise<{ auth: AuthContext; renewed: boolean } | null> {
  if (!token || token.length > 200) return null;
  const rows = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      userId: users.id,
      email: users.email,
      name: users.name,
      coupleId: members.coupleId,
      side: members.side,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(members, eq(members.userId, users.id))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  const now = Date.now();
  const expiresAt = new Date(row.expiresAt).getTime();
  if (expiresAt <= now) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }

  const renewed = expiresAt - now < RENEW_BELOW_MS;
  const stale = now - new Date(row.lastSeenAt).getTime() > TOUCH_EVERY_MS;
  if (renewed || stale) {
    await db
      .update(sessions)
      .set(
        renewed
          ? { expiresAt: new Date(now + SESSION_TTL_MS), lastSeenAt: new Date(now) }
          : { lastSeenAt: new Date(now) },
      )
      .where(eq(sessions.id, row.sessionId));
  }

  return {
    auth: {
      sessionId: row.sessionId,
      user: { id: row.userId, email: row.email, name: row.name },
      coupleId: row.coupleId ?? null,
      side: row.side ?? null,
    },
    renewed,
  };
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

function cookieOptions(cfg: CookieConfig) {
  return {
    httpOnly: true,
    secure: cfg.secure,
    sameSite: 'lax' as const,
    path: '/',
    ...(cfg.domain ? { domain: cfg.domain } : {}),
  };
}

export function setSessionCookie(reply: FastifyReply, cfg: CookieConfig, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, { ...cookieOptions(cfg), maxAge: SESSION_TTL_MS / 1000 });
}

export function clearSessionCookie(reply: FastifyReply, cfg: CookieConfig): void {
  reply.clearCookie(SESSION_COOKIE, cookieOptions(cfg));
}

export function requireUser(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}

export function requireCouple(request: FastifyRequest): CoupleAuth {
  const auth = requireUser(request);
  if (!auth.coupleId || !auth.side) {
    throw forbidden('Crie um casal ou entre com um código de convite primeiro.');
  }
  return auth as CoupleAuth;
}
