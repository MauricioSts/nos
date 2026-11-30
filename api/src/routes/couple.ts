import { count, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireCouple, requireUser } from '../auth/session.js';
import type { AppContext } from '../context.js';
import { isUniqueViolation } from '../db/index.js';
import { couples, members } from '../db/schema.js';
import { conflict, notFound } from '../errors.js';
import {
  INVITE_RE,
  buildMe,
  generateInviteCode,
  loadCouple,
  normalizeInviteCode,
} from '../services/couples.js';
import { dateSchema, parseOrThrow, personNameSchema } from '../validation.js';

const createSchema = z.object({
  nameA: personNameSchema.optional(),
  nameB: personNameSchema,
  since: dateSchema('a data de início'),
});

const joinSchema = z.object({
  code: z.string({ required_error: 'Informe o código de convite.', invalid_type_error: 'Código inválido.' }).max(40, 'Código inválido.'),
});

const patchSchema = z.object({
  nameA: personNameSchema.optional(),
  nameB: personNameSchema.optional(),
  since: dateSchema('a data de início').optional(),
});

const ALREADY_IN_COUPLE = 'Você já faz parte de um casal.';
const INVALID_CODE = 'Código de convite inválido.';

export const coupleRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.post('/couple', async (request, reply) => {
    const auth = requireUser(request);
    const body = parseOrThrow(createSchema, request.body);

    let coupleId: string;
    try {
      coupleId = await ctx.db.transaction(async (tx) => {
        const existing = await tx.select({ coupleId: members.coupleId }).from(members).where(eq(members.userId, auth.user.id));
        if (existing.length > 0) throw conflict(ALREADY_IN_COUPLE);

        let code = generateInviteCode();
        for (let i = 0; i < 10; i++) {
          const clash = await tx.select({ id: couples.id }).from(couples).where(eq(couples.inviteCode, code)).limit(1);
          if (clash.length === 0) break;
          code = generateInviteCode();
        }
        const [couple] = await tx
          .insert(couples)
          .values({ nameA: body.nameA ?? auth.user.name, nameB: body.nameB, since: body.since, inviteCode: code })
          .returning({ id: couples.id });
        if (!couple) throw new Error('insert de casal não retornou linha');
        await tx.insert(members).values({ coupleId: couple.id, userId: auth.user.id, side: 'a' });
        return couple.id;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(ALREADY_IN_COUPLE);
      throw err;
    }

    ctx.bus.attachUserToCouple(auth.user.id, coupleId);
    const me = await buildMe(ctx.db, auth.user.id);
    return reply.code(201).send(me);
  });

  app.post('/couple/join', async (request) => {
    const auth = requireUser(request);
    const body = parseOrThrow(joinSchema, request.body);
    const code = normalizeInviteCode(body.code);
    if (!INVITE_RE.test(code)) throw notFound(INVALID_CODE);

    let coupleId: string;
    try {
      coupleId = await ctx.db.transaction(async (tx) => {
        const existing = await tx.select({ coupleId: members.coupleId }).from(members).where(eq(members.userId, auth.user.id));
        if (existing.length > 0) throw conflict(ALREADY_IN_COUPLE);

        const [couple] = await tx
          .select({ id: couples.id })
          .from(couples)
          .where(eq(couples.inviteCode, code))
          .for('update');
        if (!couple) throw notFound(INVALID_CODE);

        const [row] = await tx.select({ n: count() }).from(members).where(eq(members.coupleId, couple.id));
        if ((row?.n ?? 0) >= 2) throw conflict('Esse casal já está completo.');

        await tx.insert(members).values({ coupleId: couple.id, userId: auth.user.id, side: 'b' });
        return couple.id;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Não foi possível entrar: o casal já está completo ou você já tem um casal.');
      throw err;
    }

    ctx.bus.attachUserToCouple(auth.user.id, coupleId);
    const me = await buildMe(ctx.db, auth.user.id);
    if (me.couple) ctx.bus.publish(coupleId, 'member.joined', me.couple);
    return me;
  });

  app.patch('/couple', async (request) => {
    const auth = requireCouple(request);
    const body = parseOrThrow(patchSchema, request.body ?? {});
    const changes: Partial<typeof couples.$inferInsert> = {};
    if (body.nameA !== undefined) changes.nameA = body.nameA;
    if (body.nameB !== undefined) changes.nameB = body.nameB;
    if (body.since !== undefined) changes.since = body.since;
    if (Object.keys(changes).length > 0) {
      await ctx.db.update(couples).set(changes).where(eq(couples.id, auth.coupleId));
    }
    const couple = await loadCouple(ctx.db, auth.coupleId);
    if (!couple) throw notFound('Casal não encontrado.');
    ctx.bus.publish(auth.coupleId, 'couple.updated', couple);
    return couple;
  });
};
