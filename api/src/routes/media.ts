import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import { requireCouple } from '../auth/session.js';
import type { AppContext } from '../context.js';
import { memories, photos } from '../db/schema.js';
import { AppError, notFound } from '../errors.js';
import { readCached } from '../media/cache.js';
import { photoPath, videoPath } from '../media/pipeline.js';
import { uuidParam } from '../validation.js';

const PHOTO_NOT_FOUND = 'Foto não encontrada.';
const IMMUTABLE = 'private, max-age=31536000, immutable';

/** "bytes=a-b" → intervalo válido dentro do arquivo, ou null se não der pra atender. */
function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    // sufixo: últimos N bytes
    const n = Number(m[2]);
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}

export const mediaRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get('/media/:photoId/:variant', async (request, reply) => {
    const auth = requireCouple(request);
    const photoId = uuidParam(request.params, 'photoId', PHOTO_NOT_FOUND);
    const variant = (request.params as { variant?: string }).variant;
    if (variant !== 'full' && variant !== 'thumb' && variant !== 'video') throw notFound(PHOTO_NOT_FOUND);

    const [row] = await ctx.db
      .select({ id: photos.id, kind: photos.kind, format: photos.format, status: photos.status })
      .from(photos)
      .innerJoin(memories, eq(memories.id, photos.memoryId))
      .where(and(eq(photos.id, photoId), eq(memories.coupleId, auth.coupleId)))
      .limit(1);
    if (!row) throw notFound(PHOTO_NOT_FOUND);

    if (variant === 'video') {
      if (row.kind !== 'video' || row.status !== 'ready') throw notFound(PHOTO_NOT_FOUND);
      const path = videoPath(ctx.mediaDir, auth.coupleId, photoId);
      let size: number;
      try {
        size = (await stat(path)).size;
      } catch {
        throw notFound(PHOTO_NOT_FOUND);
      }
      reply.header('content-type', 'video/mp4').header('accept-ranges', 'bytes').header('cache-control', IMMUTABLE);
      const range = request.headers.range;
      if (range) {
        const r = parseRange(range, size);
        if (!r) {
          reply.header('content-range', `bytes */${size}`);
          throw new AppError(416, 'RANGE_NOT_SATISFIABLE', 'Intervalo inválido.');
        }
        return reply
          .code(206)
          .header('content-range', `bytes ${r.start}-${r.end}/${size}`)
          .header('content-length', r.end - r.start + 1)
          .send(createReadStream(path, { start: r.start, end: r.end }));
      }
      return reply.header('content-length', size).send(createReadStream(path));
    }

    const format = variant === 'thumb' ? 'webp' : row.format;
    const path = photoPath(ctx.mediaDir, auth.coupleId, photoId, variant, format);
    let data: Buffer;
    try {
      data = await readCached(path);
    } catch {
      throw notFound(PHOTO_NOT_FOUND);
    }

    // Os headers de CORS (Allow-Origin/Credentials/Vary) já foram postos pelo @fastify/cors no onRequest.
    return reply
      .header('content-type', format === 'avif' ? 'image/avif' : 'image/webp')
      .header('content-length', data.length)
      .header('cache-control', IMMUTABLE)
      .send(data);
  });
};
