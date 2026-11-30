import { mkdir } from 'node:fs/promises';
import { buildApp } from './app.js';
import { createGoogleVerifier } from './auth/google.js';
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
  googleVerifier: env.GOOGLE_CLIENT_ID ? createGoogleVerifier(env.GOOGLE_CLIENT_ID) : null,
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
        '*.credential',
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
} catch (err) {
  app.log.error({ err }, 'falha ao subir o servidor');
  await pool.end();
  process.exit(1);
}
