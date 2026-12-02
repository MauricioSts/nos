import { randomUUID } from 'node:crypto';
import { and, asc, eq, max } from 'drizzle-orm';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireCouple } from '../auth/session.js';
import type { AppContext } from '../context.js';
import { memories, memoryViews, photos, ratings } from '../db/schema.js';
import { conflict, notFound, validation } from '../errors.js';
import {
  MAX_PHOTOS_PER_MEMORY,
  assertImages,
  filesOfPhoto,
  photoDir,
  processImages,
  removeFiles,
  type ProcessedPhoto,
} from '../media/pipeline.js';
import { checkUploadSize, discardUpload, readUpload } from '../media/upload.js';
import type { MemoryDto } from '../serializers.js';
import {
  MEMORY_NOT_FOUND,
  getMemoryOrThrow,
  listMemories,
  lockMemory,
  markSeen,
  touchMemory,
} from '../services/memories.js';
import {
  categorySchema,
  dateSchema,
  isUuid,
  noteSchema,
  parseOrThrow,
  placeSchema,
  scoreSchema,
  titleSchema,
  uuidParam,
} from '../validation.js';

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const listQuerySchema = z.object({
  year: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ invalid_type_error: 'Ano inválido.' })
      .int('Ano inválido.')
      .min(1900, 'Ano inválido.')
      .max(9999, 'Ano inválido.')
      .optional(),
  ),
});

/** Campos de texto do multipart de criação (tudo chega como string). */
const createFieldsSchema = z.object({
  title: titleSchema,
  date: dateSchema('a data'),
  place: z.preprocess((v) => v ?? '', placeSchema),
  category: categorySchema,
  score: z.preprocess(
    (v) => {
      const e = emptyToUndefined(v);
      return typeof e === 'string' ? Number(e) : e;
    },
    scoreSchema.optional(),
  ),
  note: z.preprocess(emptyToUndefined, noteSchema.optional()),
});

const patchSchema = z.object({
  title: titleSchema.optional(),
  date: dateSchema('a data').optional(),
  place: placeSchema.optional(),
  category: categorySchema.optional(),
  favorite: z.boolean({ invalid_type_error: 'Favorito deve ser verdadeiro ou falso.' }).optional(),
});

const ratingSchema = z.object({
  score: scoreSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
});

const orderSchema = z.object({
  photoIds: z
    .array(z.string({ invalid_type_error: 'ID de foto inválido.' }).refine(isUuid, { message: 'ID de foto inválido.' }), {
      required_error: 'Informe a nova ordem das fotos.',
      invalid_type_error: 'Informe a nova ordem das fotos.',
    })
    .min(1, 'Informe a nova ordem das fotos.')
    .max(MAX_PHOTOS_PER_MEMORY, 'Informe a nova ordem das fotos.'),
});

const TOO_MANY_PHOTOS = `Cada memória pode ter no máximo ${MAX_PHOTOS_PER_MEMORY} fotos e vídeos.`;

const photoRow = (p: ProcessedPhoto) => ({
  id: p.id,
  width: p.width,
  height: p.height,
  hash: p.hash,
  kind: p.kind,
  format: p.format,
  status: p.status,
  durationMs: p.durationMs,
});

export const memoryRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db, publicUrl, mediaDir, bus, push, videos } = ctx;
  const enqueueVideos = (coupleId: string, list: ProcessedPhoto[]) => {
    for (const p of list) if (p.kind === 'video') videos.enqueue(p.id, coupleId);
  };

  const uploadLimit = {
    max: ctx.limits.upload,
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) =>
      request.auth ? `upload:${request.auth.user.id}` : `upload-ip:${request.ip}`,
  };

  const publishUpdated = (coupleId: string, memory: MemoryDto) => bus.publish(coupleId, 'memory.updated', memory);

  // ---------- listagem e leitura ----------

  app.get('/memories', async (request) => {
    const auth = requireCouple(request);
    const query = parseOrThrow(listQuerySchema, request.query ?? {});
    const list = await listMemories(db, publicUrl, auth.coupleId, query.year);
    return { memories: list };
  });

  app.get('/memories/:id', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    return getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
  });

  // ---------- "novo": marca como visto por quem está logado ----------

  app.post('/memories/:id/seen', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    // confere que é do casal antes de gravar
    await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    const first = await markSeen(db, id, auth.side);
    const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    // outros aparelhos da mesma pessoa tiram o selo também
    if (first) publishUpdated(auth.coupleId, memory);
    return memory;
  });

  // ---------- criação (multipart) ----------

  app.post(
    '/memories',
    { config: { rateLimit: uploadLimit }, preValidation: checkUploadSize },
    async (request, reply) => {
      const auth = requireCouple(request);
      const upload = await readUpload(request, MAX_PHOTOS_PER_MEMORY, photoDir(mediaDir, auth.coupleId));
      let input: z.infer<typeof createFieldsSchema>;
      let kinds: ReturnType<typeof assertImages>;
      try {
        input = parseOrThrow(createFieldsSchema, upload.fields);
        if (upload.files.length === 0) {
          throw validation('Adicione pelo menos uma foto.', { photos: 'Adicione pelo menos uma foto.' });
        }
        if (upload.overflow > 0) {
          throw validation(TOO_MANY_PHOTOS, { photos: TOO_MANY_PHOTOS });
        }
        kinds = assertImages(upload.files);
      } catch (err) {
        await discardUpload(upload.files);
        throw err;
      }
      const processed = await processImages(upload.files, kinds, mediaDir, auth.coupleId, randomUUID);

      const memoryId = randomUUID();
      try {
        await db.transaction(async (tx) => {
          await tx.insert(memories).values({
            id: memoryId,
            coupleId: auth.coupleId,
            title: input.title,
            happenedOn: input.date,
            place: input.place,
            category: input.category,
            createdBy: auth.side,
          });
          await tx.insert(memoryViews).values({ memoryId, side: auth.side });
          await tx.insert(photos).values(
            processed.map((p, i) => ({ ...photoRow(p), memoryId, position: i })),
          );
          const score = input.score ?? null;
          const note = input.note ?? null;
          if (score !== null || note !== null) {
            await tx.insert(ratings).values({ memoryId, side: auth.side, score, note });
          }
        });
      } catch (err) {
        await removeFiles(processed.flatMap((p) => p.files));
        throw err;
      }

      const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, memoryId);
      bus.publish(auth.coupleId, 'memory.created', memory);
      push.notifyNewMemory(memoryId);
      enqueueVideos(auth.coupleId, processed);
      return reply.code(201).send(memory);
    },
  );

  // ---------- edição ----------

  app.patch('/memories/:id', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    const body = parseOrThrow(patchSchema, request.body ?? {});
    const changes: Partial<typeof memories.$inferInsert> = { updatedAt: new Date() };
    if (body.title !== undefined) changes.title = body.title;
    if (body.date !== undefined) changes.happenedOn = body.date;
    if (body.place !== undefined) changes.place = body.place;
    if (body.category !== undefined) changes.category = body.category;
    if (body.favorite !== undefined) changes.favorite = body.favorite;

    const updated = await db
      .update(memories)
      .set(changes)
      .where(and(eq(memories.id, id), eq(memories.coupleId, auth.coupleId)))
      .returning({ id: memories.id });
    if (updated.length === 0) throw notFound(MEMORY_NOT_FOUND);

    const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    publishUpdated(auth.coupleId, memory);
    return memory;
  });

  app.delete('/memories/:id', async (request, reply) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    const photoIds = await db.transaction(async (tx) => {
      await lockMemory(tx, auth.coupleId, id);
      const rows = await tx.select({ id: photos.id }).from(photos).where(eq(photos.memoryId, id));
      await tx.delete(memories).where(and(eq(memories.id, id), eq(memories.coupleId, auth.coupleId)));
      return rows.map((r) => r.id);
    });
    // Depois do commit: apaga os arquivos.
    await removeFiles(photoIds.flatMap((pid) => filesOfPhoto(mediaDir, auth.coupleId, pid)));
    bus.publish(auth.coupleId, 'memory.deleted', { id });
    return reply.code(204).send();
  });

  // ---------- nota e comentário (sempre no lado de quem está logado) ----------

  app.put('/memories/:id/rating', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    const body = parseOrThrow(ratingSchema, request.body ?? {});

    const noteChanged = await db.transaction(async (tx) => {
      const row = await lockMemory(tx, auth.coupleId, id);
      const [current] = await tx
        .select()
        .from(ratings)
        .where(and(eq(ratings.memoryId, id), eq(ratings.side, auth.side)));
      const score = body.score === undefined ? (current?.score ?? null) : body.score;
      const note = body.note === undefined ? (current?.note ?? null) : body.note;

      if (score === null && note === null) {
        await tx.delete(ratings).where(and(eq(ratings.memoryId, id), eq(ratings.side, auth.side)));
      } else {
        await tx
          .insert(ratings)
          .values({ memoryId: id, side: auth.side, score, note })
          .onConflictDoUpdate({
            target: [ratings.memoryId, ratings.side],
            set: { score, note, updatedAt: new Date() },
          });
      }
      // comentar também conta como ter visto
      await tx.insert(memoryViews).values({ memoryId: id, side: auth.side }).onConflictDoNothing();
      await touchMemory(tx, id);
      const before = (current?.note ?? '').trim();
      const after = (note ?? '').trim();
      return row.createdBy !== auth.side && after !== '' && after !== before;
    });

    // comentário (novo ou editado) na memória da outra pessoa: avisa quem criou
    if (noteChanged) push.scheduleCommentNotice(id, auth.side);

    const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    publishUpdated(auth.coupleId, memory);
    return memory;
  });

  // ---------- fotos ----------

  app.post(
    '/memories/:id/photos',
    { config: { rateLimit: uploadLimit }, preValidation: checkUploadSize },
    async (request) => {
      const auth = requireCouple(request);
      const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);

      const existing = await db
        .select({ id: photos.id })
        .from(photos)
        .innerJoin(memories, eq(memories.id, photos.memoryId))
        .where(and(eq(photos.memoryId, id), eq(memories.coupleId, auth.coupleId)));
      if (existing.length === 0) {
        // Toda memória tem ≥ 1 foto; nenhuma linha = memória inexistente ou de outro casal.
        await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
      }
      const remaining = Math.max(0, MAX_PHOTOS_PER_MEMORY - existing.length);

      const upload = await readUpload(request, remaining, photoDir(mediaDir, auth.coupleId));
      let kinds: ReturnType<typeof assertImages>;
      try {
        if (upload.overflow > 0) throw conflict(TOO_MANY_PHOTOS);
        if (upload.files.length === 0) {
          throw validation('Selecione pelo menos uma foto.', { photos: 'Selecione pelo menos uma foto.' });
        }
        kinds = assertImages(upload.files);
      } catch (err) {
        await discardUpload(upload.files);
        throw err;
      }
      const processed: ProcessedPhoto[] = await processImages(
        upload.files,
        kinds,
        mediaDir,
        auth.coupleId,
        randomUUID,
      );

      try {
        await db.transaction(async (tx) => {
          await lockMemory(tx, auth.coupleId, id);
          const [agg] = await tx
            .select({ maxPos: max(photos.position) })
            .from(photos)
            .where(eq(photos.memoryId, id));
          const current = await tx.select({ id: photos.id }).from(photos).where(eq(photos.memoryId, id));
          if (current.length + processed.length > MAX_PHOTOS_PER_MEMORY) throw conflict(TOO_MANY_PHOTOS);
          const maxPos = agg?.maxPos;
          const start = typeof maxPos === 'number' ? maxPos + 1 : 0;
          await tx.insert(photos).values(
            processed.map((p, i) => ({ ...photoRow(p), memoryId: id, position: start + i })),
          );
          await touchMemory(tx, id);
        });
      } catch (err) {
        await removeFiles(processed.flatMap((p) => p.files));
        throw err;
      }

      const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
      publishUpdated(auth.coupleId, memory);
      const videoCount = processed.filter((p) => p.kind === 'video').length;
      push.notifyNewMedia(id, auth.side, { photos: processed.length - videoCount, videos: videoCount });
      enqueueVideos(auth.coupleId, processed);
      return memory;
    },
  );

  app.delete('/memories/:id/photos/:photoId', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    const photoId = uuidParam(request.params, 'photoId', 'Foto não encontrada.');

    await db.transaction(async (tx) => {
      await lockMemory(tx, auth.coupleId, id);
      const list = await tx
        .select({ id: photos.id })
        .from(photos)
        .where(eq(photos.memoryId, id))
        .orderBy(asc(photos.position));
      if (!list.some((p) => p.id === photoId)) throw notFound('Foto não encontrada.');
      if (list.length <= 1) throw conflict('A memória precisa ter pelo menos uma foto.');
      await tx.delete(photos).where(and(eq(photos.id, photoId), eq(photos.memoryId, id)));
      // Renumera as posições restantes (0..n-1).
      const rest = list.filter((p) => p.id !== photoId);
      for (const [index, p] of rest.entries()) {
        await tx.update(photos).set({ position: index }).where(eq(photos.id, p.id));
      }
      await touchMemory(tx, id);
    });

    await removeFiles(filesOfPhoto(mediaDir, auth.coupleId, photoId));
    const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    publishUpdated(auth.coupleId, memory);
    return memory;
  });

  app.patch('/memories/:id/photos/order', async (request) => {
    const auth = requireCouple(request);
    const id = uuidParam(request.params, 'id', MEMORY_NOT_FOUND);
    const body = parseOrThrow(orderSchema, request.body ?? {});
    const wanted = body.photoIds.map((p) => p.toLowerCase());

    await db.transaction(async (tx) => {
      await lockMemory(tx, auth.coupleId, id);
      const list = await tx.select({ id: photos.id }).from(photos).where(eq(photos.memoryId, id));
      const have = new Set(list.map((p) => p.id));
      const unique = new Set(wanted);
      if (unique.size !== wanted.length || wanted.length !== have.size || wanted.some((p) => !have.has(p))) {
        const msg = 'A nova ordem precisa conter exatamente as fotos da memória.';
        throw validation(msg, { photoIds: msg });
      }
      for (const [index, pid] of wanted.entries()) {
        await tx.update(photos).set({ position: index }).where(eq(photos.id, pid));
      }
      await touchMemory(tx, id);
    });

    const memory = await getMemoryOrThrow(db, publicUrl, auth.coupleId, id);
    publishUpdated(auth.coupleId, memory);
    return memory;
  });
};
