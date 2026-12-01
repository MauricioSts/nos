import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { resolveSession, setSessionCookie, SESSION_COOKIE, type AuthContext, type CookieConfig } from './auth/session.js';
import type { AppContext, RateLimits } from './context.js';
import type { Db } from './db/index.js';
import { errorBody, rateLimited, toErrorResponse, validation } from './errors.js';
import { MAX_VIDEO_BYTES, removeFiles, videoPath, videoSourcePath } from './media/pipeline.js';
import { configureMediaCache } from './media/cache.js';
import { VideoQueue } from './media/video.js';
import { logMailer, type Mailer } from './mail.js';
import { EventBus } from './realtime/bus.js';
import { PushService, webPushSender, type PushSender, type VapidConfig } from './push/service.js';
import { pushRoutes } from './routes/push.js';
import { authRoutes } from './routes/auth.js';
import { coupleRoutes } from './routes/couple.js';
import { eventRoutes } from './routes/events.js';
import { mediaRoutes } from './routes/media.js';
import { memoryRoutes } from './routes/memories.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export interface BuildAppOptions {
  db: Db;
  mediaDir: string;
  publicUrl: string;
  corsOrigins: string[];
  cookie: CookieConfig;
  logger?: FastifyServerOptions['logger'];
  trustProxy?: boolean;
  rateLimits?: Partial<RateLimits>;
  bus?: EventBus;
  /** envio do código de confirmação; omitido = só loga */
  mailer?: Mailer;
  /** chaves VAPID; omitido = notificações desligadas */
  vapid?: VapidConfig;
  /** substitui o envio real (testes) */
  pushSender?: PushSender;
  /** espera antes do aviso de comentário (testes) */
  commentDebounceMs?: number;
  /** RAM pro cache de imagens (bytes); omitido = 256 MB */
  mediaCacheBytes?: number;
}

const DEFAULT_LIMITS: RateLimits = { auth: 10, upload: 30, global: 300 };

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: opts.trustProxy ?? false,
    bodyLimit: 1024 * 1024,
  });

  if (opts.mediaCacheBytes !== undefined) configureMediaCache(opts.mediaCacheBytes);
  const bus = opts.bus ?? new EventBus();
  const publicUrl = opts.publicUrl.replace(/\/+$/, '');
  const ctx: AppContext = {
    db: opts.db,
    mediaDir: opts.mediaDir,
    publicUrl,
    corsOrigins: opts.corsOrigins,
    cookie: opts.cookie,
    bus,
    limits: { ...DEFAULT_LIMITS, ...opts.rateLimits },
    mailer: opts.mailer ?? logMailer((line) => app.log.warn(line)),
    push: new PushService(
      opts.db,
      opts.pushSender ?? (opts.vapid ? webPushSender(opts.vapid) : null),
      opts.vapid?.publicKey ?? (opts.pushSender ? 'test-public-key' : null),
      (msg, err) => app.log.warn({ err }, msg),
      opts.commentDebounceMs,
    ),
    videos: new VideoQueue(
      opts.db,
      {
        source: (coupleId, id) => videoSourcePath(opts.mediaDir, coupleId, id),
        video: (coupleId, id) => videoPath(opts.mediaDir, coupleId, id),
        remove: removeFiles,
      },
      bus,
      publicUrl,
      (msg, err) => app.log.warn({ err }, msg),
    ),
  };

  app.decorate('pushService', ctx.push);
  app.decorate('videoQueue', ctx.videos);
  app.decorateRequest('auth', null);

  // JSON: aceita corpo vazio (ex.: DELETE com content-type json) e devolve 422 em JSON inválido.
  // (JSON.parse não altera protótipos; os corpos ainda passam pelo zod, que só copia campos conhecidos.)
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = String(body);
    if (text.trim() === '') {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(text) as unknown);
    } catch {
      done(validation('JSON inválido no corpo da requisição.'), undefined);
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const { status, body, internal } = toErrorResponse(error);
    if (internal) request.log.error({ err: error }, 'erro interno');
    else request.log.info({ code: body.error.code, status }, 'erro de requisição');
    void reply.status(status).send(body);
  });

  app.setNotFoundHandler((request, reply) => {
    void reply.status(404).send(errorBody('NOT_FOUND', 'Rota não encontrada.'));
  });

  await app.register(helmet, {
    // As fotos são carregadas pelo front em outro subdomínio do mesmo site (inclusive em WebGL).
    crossOriginResourcePolicy: { policy: 'same-site' },
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: opts.corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  });

  await app.register(cookie);

  // Resolve a sessão (se houver cookie) antes do rate limit, para limitar por usuário.
  app.addHook('onRequest', async (request, reply) => {
    request.auth = null;
    const token = request.cookies[SESSION_COOKIE];
    if (!token) return;
    const result = await resolveSession(ctx.db, token);
    if (!result) return;
    request.auth = result.auth;
    if (result.renewed) setSessionCookie(reply, ctx.cookie, token);
  });

  await app.register(rateLimit, {
    global: true,
    max: ctx.limits.global,
    timeWindow: '1 minute',
    keyGenerator: (request) => (request.auth ? `u:${request.auth.user.id}` : `ip:${request.ip}`),
    // Mídia fica fora do limite geral: uma retrospectiva carrega centenas de miniaturas (e elas têm cache imutável).
    allowList: (request) => request.routeOptions.url === '/media/:photoId/:variant',
    errorResponseBuilder: () => rateLimited(),
  });

  await app.register(multipart, {
    limits: {
      fileSize: MAX_VIDEO_BYTES,
      files: 30,
      fields: 30,
      fieldSize: 64 * 1024,
      parts: 80,
    },
  });

  // Encerra conexões SSE para o close() não ficar esperando.
  app.addHook('preClose', async () => {
    ctx.bus.closeAll();
    ctx.push.cancelAll();
    ctx.videos.stop();
  });

  app.get('/health', async () => ({ ok: true }));

  await app.register(authRoutes, { ctx });
  await app.register(coupleRoutes, { ctx });
  await app.register(memoryRoutes, { ctx });
  await app.register(mediaRoutes, { ctx });
  await app.register(eventRoutes, { ctx });
  await app.register(pushRoutes, { ctx });

  return app;
}
