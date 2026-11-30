import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { checkVerificationCode, sendVerificationCode, type CheckResult } from '../auth/email-code.js';
import { fakeVerify, hashPassword, verifyPassword } from '../auth/password.js';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  requireUser,
  setSessionCookie,
} from '../auth/session.js';
import type { AppContext } from '../context.js';
import { isUniqueViolation } from '../db/index.js';
import { users } from '../db/schema.js';
import { AppError, unauthorized, validation } from '../errors.js';
import { buildMe } from '../services/couples.js';
import { parseOrThrow, personNameSchema } from '../validation.js';

const emailSchema = z
  .string({ required_error: 'Informe o e-mail.', invalid_type_error: 'E-mail inválido.' })
  .trim()
  .toLowerCase()
  .min(1, 'Informe o e-mail.')
  .max(254, 'E-mail longo demais.')
  .email('E-mail inválido.');

const registerSchema = z.object({
  name: personNameSchema,
  email: emailSchema,
  password: z
    .string({ required_error: 'Informe a senha.', invalid_type_error: 'Senha inválida.' })
    .min(8, 'A senha precisa ter pelo menos 8 caracteres.')
    .max(200, 'A senha pode ter no máximo 200 caracteres.'),
});

const loginSchema = z.object({
  email: z
    .string({ required_error: 'Informe o e-mail.', invalid_type_error: 'E-mail inválido.' })
    .trim()
    .toLowerCase()
    .min(1, 'Informe o e-mail.')
    .max(254, 'E-mail longo demais.'),
  password: z
    .string({ required_error: 'Informe a senha.', invalid_type_error: 'Senha inválida.' })
    .min(1, 'Informe a senha.')
    .max(200, 'Senha inválida.'),
});

const verifySchema = z.object({
  email: emailSchema,
  code: z
    .string({ required_error: 'Informe o código.', invalid_type_error: 'Código inválido.' })
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v.length === 6, 'O código tem 6 números.'),
});

const resendSchema = z.object({ email: emailSchema });

const CODE_ERRORS: Record<Exclude<CheckResult, 'ok'>, string> = {
  wrong: 'Código incorreto.',
  expired: 'Esse código expirou. Peça um novo.',
  missing: 'Peça um novo código.',
  locked: 'Tentativas demais com esse código. Peça um novo.',
};

const INVALID_CREDENTIALS = 'E-mail ou senha incorretos.';

export const authRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const openSession = async (reply: FastifyReply, userId: string) => {
    const { token } = await createSession(ctx.db, userId);
    setSessionCookie(reply, ctx.cookie, token);
    return buildMe(ctx.db, userId);
  };

  const authLimit = {
    max: ctx.limits.auth,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => `auth:${request.ip}`,
  };

  // Cria a conta (ou atualiza uma ainda não confirmada) e manda o código. Não abre sessão.
  app.post('/auth/register', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(registerSchema, request.body);
    const passwordHash = await hashPassword(body.password);
    const taken = () => {
      const msg = 'Já existe uma conta com esse e-mail.';
      return new AppError(409, 'CONFLICT', msg, { email: msg });
    };

    const [existing] = await ctx.db
      .select({ id: users.id, verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    let user: { id: string; email: string; name: string };
    if (existing) {
      if (existing.verified) throw taken();
      // Ninguém confirmou esse e-mail ainda: quem tem acesso a ele fica com a conta.
      const [row] = await ctx.db
        .update(users)
        .set({ name: body.name, passwordHash })
        .where(eq(users.id, existing.id))
        .returning({ id: users.id, email: users.email, name: users.name });
      if (!row) throw new Error('update de usuário não retornou linha');
      user = row;
    } else {
      try {
        const [row] = await ctx.db
          .insert(users)
          .values({ name: body.name, email: body.email, passwordHash })
          .returning({ id: users.id, email: users.email, name: users.name });
        if (!row) throw new Error('insert de usuário não retornou linha');
        user = row;
      } catch (err) {
        if (isUniqueViolation(err)) throw taken();
        throw err;
      }
    }
    await sendVerificationCode(ctx.db, ctx.mailer, user, { force: !existing });
    return reply.code(202).send({ pending: true, email: user.email });
  });

  // Confere o código; certo = e-mail confirmado + sessão aberta.
  app.post('/auth/verify', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(verifySchema, request.body ?? {});
    const [user] = await ctx.db
      .select({ id: users.id, verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (!user) throw validation(CODE_ERRORS.missing, { code: CODE_ERRORS.missing });
    if (user.verified) {
      throw new AppError(409, 'CONFLICT', 'Esse e-mail já foi confirmado. Entre com sua senha.');
    }
    const result = await checkVerificationCode(ctx.db, user.id, body.code);
    if (result !== 'ok') throw validation(CODE_ERRORS[result], { code: CODE_ERRORS[result] });
    await ctx.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, user.id));
    return openSession(reply, user.id);
  });

  // Manda outro código (no máximo 1 por minuto). Sempre 204, exista ou não a conta.
  app.post('/auth/resend', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(resendSchema, request.body ?? {});
    const [user] = await ctx.db
      .select({ id: users.id, email: users.email, name: users.name, verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (user && !user.verified) await sendVerificationCode(ctx.db, ctx.mailer, user);
    return reply.code(204).send();
  });

  app.post('/auth/login', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(loginSchema, request.body);
    const [user] = await ctx.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
        verified: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (!user) {
      await fakeVerify(body.password);
      throw unauthorized(INVALID_CREDENTIALS);
    }
    const ok = await verifyPassword(user.passwordHash, body.password);
    if (!ok) throw unauthorized(INVALID_CREDENTIALS);
    if (!user.verified) {
      // Senha certa mas e-mail não confirmado: manda código (se não saiu um há menos de 1 min).
      await sendVerificationCode(ctx.db, ctx.mailer, user);
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Confirme seu e-mail: mandamos um código pra você.', {
        email: user.email,
      });
    }
    return openSession(reply, user.id);
  });

  app.post('/auth/logout', async (request, reply) => {
    const auth = requireUser(request);
    await deleteSession(ctx.db, auth.sessionId);
    clearSessionCookie(reply, ctx.cookie);
    return reply.code(204).send();
  });

  app.get('/me', async (request) => {
    const auth = requireUser(request);
    return buildMe(ctx.db, auth.user.id);
  });
};
