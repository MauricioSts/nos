import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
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
import { AppError, unauthorized } from '../errors.js';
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

const INVALID_CREDENTIALS = 'E-mail ou senha incorretos.';

export const authRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const authLimit = {
    max: ctx.limits.auth,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => `auth:${request.ip}`,
  };

  app.post('/auth/register', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(registerSchema, request.body);
    const passwordHash = await hashPassword(body.password);
    let userId: string;
    try {
      const [created] = await ctx.db
        .insert(users)
        .values({ name: body.name, email: body.email, passwordHash })
        .returning({ id: users.id });
      if (!created) throw new Error('insert de usuário não retornou linha');
      userId = created.id;
    } catch (err) {
      if (isUniqueViolation(err)) {
        const msg = 'Já existe uma conta com esse e-mail.';
        throw new AppError(409, 'CONFLICT', msg, { email: msg });
      }
      throw err;
    }
    const { token } = await createSession(ctx.db, userId);
    setSessionCookie(reply, ctx.cookie, token);
    const me = await buildMe(ctx.db, userId);
    return reply.code(201).send(me);
  });

  app.post('/auth/login', { config: { rateLimit: authLimit } }, async (request, reply) => {
    const body = parseOrThrow(loginSchema, request.body);
    const [user] = await ctx.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (!user) {
      await fakeVerify(body.password);
      throw unauthorized(INVALID_CREDENTIALS);
    }
    const ok = await verifyPassword(user.passwordHash, body.password);
    if (!ok) throw unauthorized(INVALID_CREDENTIALS);
    const { token } = await createSession(ctx.db, user.id);
    setSessionCookie(reply, ctx.cookie, token);
    return buildMe(ctx.db, user.id);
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
