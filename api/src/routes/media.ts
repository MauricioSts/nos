import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { requireCouple } from '../auth/session.js';
import type { AppContext } from '../context.js';
import { memories, photos } from '../db/schema.js';
import { notFound } from '../errors.js';
import { photoPath, type Variant } from '../media/pipeline.js';
import { uuidParam } from '../validation.js';

const PHOTO_NOT_FOUND = 'Foto não encontrada.';

export const mediaRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get('/media/:photoId/:variant', async (request, reply) => {
    const auth = requireCouple(request);
    const photoId = uuidParam(request.params, 'photoId', PHOTO_NOT_FOUND);
    const variant = (request.params as { variant?: string }).variant;
    if (variant !== 'full' && variant !== 'thumb') throw notFound(PHOTO_NOT_FOUND);

    const [row] = await ctx.db
      .select({ id: photos.id })
      .from(photos)
      .innerJoin(memories, eq(memories.id, photos.memoryId))
      .where(and(eq(photos.id, photoId), eq(memories.coupleId, auth.coupleId)))
      .limit(1);
    if (!row) throw notFound(PHOTO_NOT_FOUND);

    const path = photoPath(ctx.mediaDir, auth.coupleId, photoId, variant as Variant);
    let size: number;
    try {
      size = (await stat(path)).size;
    } catch {
      throw notFound(PHOTO_NOT_FOUND);
    }

    // Os headers de CORS (Allow-Origin/Credentials/Vary) já foram postos pelo @fastify/cors no onRequest.
    return reply
      .header('content-type', 'image/webp')
      .header('content-length', size)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .send(createReadStream(path));
  });
};
