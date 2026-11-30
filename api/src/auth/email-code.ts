// Código de 6 dígitos para confirmar o e-mail. Só o hash vai pro banco.
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { emailCodes } from '../db/schema.js';
import { AppError } from '../errors.js';
import { verificationEmail, type Mailer } from '../mail.js';

export const CODE_TTL_MS = 15 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_ATTEMPTS = 5;

const hashCode = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

/**
 * Gera e manda um código novo, a menos que um tenha saído há menos de 1 minuto
 * (aí não faz nada e devolve false).
 */
export async function sendVerificationCode(
  db: Db,
  mailer: Mailer,
  user: { id: string; email: string; name: string },
  opts: { force?: boolean } = {},
): Promise<boolean> {
  const [current] = await db.select().from(emailCodes).where(eq(emailCodes.userId, user.id)).limit(1);
  if (!opts.force && current && Date.now() - current.sentAt.getTime() < RESEND_COOLDOWN_MS) return false;

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const now = new Date();
  const values = {
    codeHash: hashCode(user.id, code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    attempts: 0,
    sentAt: now,
  };
  await db
    .insert(emailCodes)
    .values({ userId: user.id, ...values })
    .onConflictDoUpdate({ target: emailCodes.userId, set: values });
  try {
    await mailer.send(verificationEmail(user.email, user.name, code));
  } catch (err) {
    // Sem o e-mail o código não serve: apaga pra pessoa poder tentar de novo na hora.
    await db.delete(emailCodes).where(eq(emailCodes.userId, user.id));
    console.error('falha ao mandar código de confirmação', { to: user.email, err: (err as Error)?.message });
    throw new AppError(502, 'INTERNAL', 'Não deu pra mandar o e-mail agora. Tente de novo em instantes.');
  }
  return true;
}

export type CheckResult = 'ok' | 'wrong' | 'expired' | 'missing' | 'locked';

/** Confere o código; erro conta tentativa. Em 'ok' o código é apagado. */
export async function checkVerificationCode(db: Db, userId: string, code: string): Promise<CheckResult> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(emailCodes).where(eq(emailCodes.userId, userId)).for('update').limit(1);
    if (!row) return 'missing';
    if (row.expiresAt.getTime() <= Date.now()) return 'expired';
    if (row.attempts >= MAX_ATTEMPTS) return 'locked';
    const a = Buffer.from(row.codeHash, 'hex');
    const b = Buffer.from(hashCode(userId, code), 'hex');
    if (a.length === b.length && timingSafeEqual(a, b)) {
      await tx.delete(emailCodes).where(eq(emailCodes.userId, userId));
      return 'ok';
    }
    await tx.update(emailCodes).set({ attempts: row.attempts + 1 }).where(eq(emailCodes.userId, userId));
    return row.attempts + 1 >= MAX_ATTEMPTS ? 'locked' : 'wrong';
  });
}
