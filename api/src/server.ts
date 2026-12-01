import { mkdir } from 'node:fs/promises';
import { buildApp } from './app.js';
import { createSmtpMailer } from './mail.js';
import { createPgDb } from './db/index.js';
import { loadEnv } from './env.js';

const env = loadEnv();
const isProd = env.NODE_ENV === 'production';

await mkdir(env.MEDIA_DIR, { recursive: true, mode: 0o750 });

const { db, pool } = createPgDb(env.DATABASE_URL);

const app = await buildApp({
  db,
  mediaDir: env.MEDIA_DIR,
  publicUrl: env.PUBLIC_URL,
  corsOrigins: env.CORS_ORIGINS,
  // Em dev: sem Domain e sem Secure.
  cookie: isProd ? { secure: true, domain: env.COOKIE_DOMAIN } : { secure: false },
  mailer: env.SMTP_HOST
    ? createSmtpMailer({ host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.SMTP_FROM })
    : undefined,
  vapid:
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT }
      : undefined,
  mediaCacheBytes: env.MEDIA_CACHE_MB * 1024 * 1024,
  trustProxy: true, // atrás do Caddy (a API só escuta em 127.0.0.1)
  logger: {
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        'password',
        '*.password',
        '*.code',
      ],
      censor: '[oculto]',
    },
  },
});

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  app.log.info({ signal }, 'encerrando');
  try {
    await app.close();
    await pool.end();
    process.exit(0);
  } catch (err) {
    app.log.error({ err }, 'erro ao encerrar');
    process.exit(1);
  }
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: env.PORT, host: env.HOST });
  // vídeos que estavam comprimindo quando o serviço caiu/reiniciou
  await (app as typeof app & { videoQueue: { recover(): Promise<void> } }).videoQueue
    .recover()
    .catch((err) => app.log.error({ err }, 'falha ao retomar vídeos'));
} catch (err) {
  app.log.error({ err }, 'falha ao subir o servidor');
  await pool.end();
  process.exit(1);
}
