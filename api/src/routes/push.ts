import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../auth/session.js';
import type { AppContext } from '../context.js';
import { pushSubscriptions } from '../db/schema.js';
import { parseOrThrow } from '../validation.js';

const MSG = 'Inscrição de notificação inválida.';
const keySchema = z.string({ required_error: MSG, invalid_type_error: MSG }).min(1, MSG).max(256, MSG);

const subscribeSchema = z.object({
  endpoint: z.string({ required_error: MSG, invalid_type_error: MSG }).url(MSG).max(2048, MSG).startsWith('https://', MSG),
  keys: z.object({ p256dh: keySchema, auth: keySchema }, { required_error: MSG, invalid_type_error: MSG }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string({ required_error: MSG, invalid_type_error: MSG }).max(2048, MSG),
});

export const pushRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db, push } = ctx;

  /** Chave pública VAPID (null = push desligado no servidor). */
  app.get('/push/key', async (request) => {
    requireUser(request);
    return { publicKey: push.enabled ? push.publicKey : null };
  });

  app.post('/push/subscriptions', async (request, reply) => {
    const auth = requireUser(request);
    const body = parseOrThrow(subscribeSchema, request.body ?? {});
    // O mesmo aparelho pode trocar de conta: o endpoint passa a ser de quem está logado agora.
    await db
      .insert(pushSubscriptions)
      .values({ userId: auth.user.id, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId: auth.user.id, p256dh: body.keys.p256dh, auth: body.keys.auth },
      });
    return reply.code(204).send();
  });

  app.delete('/push/subscriptions', async (request, reply) => {
    const auth = requireUser(request);
    const body = parseOrThrow(unsubscribeSchema, request.body ?? {});
    await db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, body.endpoint), eq(pushSubscriptions.userId, auth.user.id)));
    return reply.code(204).send();
  });
};
