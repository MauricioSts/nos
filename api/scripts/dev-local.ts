// `npm run dev:local` — sobe a API sem PostgreSQL instalado, usando PGlite (Postgres em WASM) gravado em disco,
// com a mesma migration da produção e o seed das 11 memórias do protótipo. Só para desenvolvimento.
import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { drizzle } from 'drizzle-orm/pglite';
import { buildApp } from '../src/app.js';
import type { Db } from '../src/db/index.js';
import * as schema from '../src/db/schema.js';
import { seedDatabase } from '../src/db/seed-data.js';

const root = fileURLToPath(new URL('../.local/', import.meta.url));
const dataDir = `${root}pgdata`;
const mediaDir = `${root}media`;
const port = Number(process.env.PORT ?? 3333);
const publicUrl = process.env.PUBLIC_URL ?? `http://localhost:${port}`;
const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173').split(',').map(s => s.trim());

await mkdir(mediaDir, { recursive: true });
const fresh = !existsSync(dataDir);
const client = new PGlite(dataDir, { extensions: { citext } });

if (fresh) {
  const sql = await readFile(fileURLToPath(new URL('../drizzle/0000_init.sql', import.meta.url)), 'utf8');
  // pgcrypto não existe no PGlite; gen_random_uuid() é nativo
  await client.exec(
    sql
      .split('--> statement-breakpoint')
      .filter(s => !/create extension if not exists pgcrypto/i.test(s))
      .join('\n'),
  );
  console.log('banco local criado em .local/pgdata');
}

const db: Db = drizzle({ client, schema });
if (await seedDatabase(db, mediaDir, process.env.SEED_PASSWORD ?? 'senha1234')) {
  console.log('seed ok — logins: mau@memories.local / amor@memories.local (senha: senha1234)');
}

const app = await buildApp({
  db,
  mediaDir,
  publicUrl,
  corsOrigins: origins,
  cookie: { secure: false },
  logger: { level: 'info' },
});

const stop = async () => {
  await app.close();
  await client.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

await app.listen({ port, host: '127.0.0.1' });
