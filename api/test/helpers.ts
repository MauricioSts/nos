import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { drizzle } from 'drizzle-orm/pglite';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { buildApp, type BuildAppOptions } from '../src/app.js';
import type { Db } from '../src/db/index.js';
import * as schema from '../src/db/schema.js';
import type { MailMessage, Mailer } from '../src/mail.js';
import type { PushService } from '../src/push/service.js';
import type { VideoQueue } from '../src/media/video.js';

/** Mailer de teste: guarda os e-mails; `lastCode(email)` devolve o último código mandado. */
export class TestMailer implements Mailer {
  sent: MailMessage[] = [];
  async send(msg: MailMessage) {
    this.sent.push(msg);
  }
  lastCode(email: string): string {
    const m = [...this.sent].reverse().find((x) => x.to.toLowerCase() === email.toLowerCase());
    const code = m?.text.match(/(\d{3}) (\d{3})/);
    if (!code) throw new Error(`nenhum código para ${email}`);
    return `${code[1]}${code[2]}`;
  }
}

export const PUBLIC_URL = 'http://api.test';
export const FRONT_ORIGIN = 'http://localhost:5173';

/** Mesmas migrations da produção, na ordem do journal; o pgcrypto é dispensável (gen_random_uuid é nativo no PG ≥ 13). */
function migrationSql(): string {
  const dir = fileURLToPath(new URL('../drizzle/', import.meta.url));
  const journal = JSON.parse(readFileSync(`${dir}meta/_journal.json`, 'utf8')) as { entries: { tag: string }[] };
  return journal.entries
    .map((e) => readFileSync(`${dir}${e.tag}.sql`, 'utf8'))
    .join('\n--> statement-breakpoint\n')
    .split('--> statement-breakpoint')
    .filter((stmt) => !/create extension if not exists pgcrypto/i.test(stmt))
    .join('\n');
}

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
  client: PGlite;
  mediaDir: string;
  mail: TestMailer;
  push: PushService;
  videos: VideoQueue;
  close(): Promise<void>;
}

export async function createTestApp(overrides: Partial<BuildAppOptions> = {}): Promise<TestCtx> {
  const client = new PGlite({ extensions: { citext } });
  await client.exec(migrationSql());
  const db: Db = drizzle({ client, schema });
  const mediaDir = await mkdtemp(join(tmpdir(), 'memories-media-'));
  const mail = new TestMailer();
  const app = await buildApp({
    db,
    mediaDir,
    publicUrl: PUBLIC_URL,
    corsOrigins: [FRONT_ORIGIN],
    cookie: { secure: false },
    rateLimits: { auth: 10_000, upload: 10_000, global: 100_000 },
    mailer: mail,
    ...overrides,
  });
  (app as FastifyInstance & { testMail?: TestMailer }).testMail = mail;
  await app.ready();
  return {
    app,
    db,
    client,
    mediaDir,
    mail,
    push: (app as FastifyInstance & { pushService: PushService }).pushService,
    videos: (app as FastifyInstance & { videoQueue: VideoQueue }).videoQueue,
    async close() {
      await app.close();
      await client.close();
      await rm(mediaDir, { recursive: true, force: true });
    },
  };
}

let counter = 0;
export const uniqueEmail = (prefix = 'user') => `${prefix}.${Date.now()}.${++counter}@teste.com`;

export function sessionCookie(res: { cookies: { name: string; value: string }[] }): string {
  const c = res.cookies.find((x) => x.name === 'memories_session');
  if (!c || !c.value) throw new Error('cookie memories_session ausente');
  return c.value;
}

/** Cria a conta e confirma o e-mail com o código (já logado no fim). */
export async function register(app: FastifyInstance, name = 'Pessoa', email = uniqueEmail()) {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { name, email, password: 'senha-segura-123' },
  });
  if (res.statusCode !== 202) throw new Error(`register falhou: ${res.statusCode} ${res.body}`);
  const mail = (app as FastifyInstance & { testMail?: TestMailer }).testMail;
  if (!mail) throw new Error('app sem TestMailer');
  const verified = await app.inject({
    method: 'POST',
    url: '/auth/verify',
    payload: { email, code: mail.lastCode(email) },
  });
  if (verified.statusCode !== 200) throw new Error(`verify falhou: ${verified.statusCode} ${verified.body}`);
  return { token: sessionCookie(verified), me: verified.json(), email };
}

/** Cria um casal completo (a + b) e devolve os tokens. */
export async function createCouple(app: FastifyInstance) {
  const a = await register(app, 'Ana');
  const b = await register(app, 'Bia');
  const created = await app.inject({
    method: 'POST',
    url: '/couple',
    cookies: { memories_session: a.token },
    payload: { nameB: 'Bia', since: '2024-06-12' },
  });
  if (created.statusCode !== 201) throw new Error(`couple falhou: ${created.body}`);
  const code = created.json().couple.inviteCode as string;
  const joined = await app.inject({
    method: 'POST',
    url: '/couple/join',
    cookies: { memories_session: b.token },
    payload: { code },
  });
  if (joined.statusCode !== 200) throw new Error(`join falhou: ${joined.body}`);
  return { a: a.token, b: b.token, coupleId: created.json().couple.id as string, code };
}

export async function makeImage(width = 64, height = 48, format: 'jpeg' | 'png' | 'webp' = 'jpeg'): Promise<Buffer> {
  const img = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 80 } } });
  return format === 'png' ? img.png().toBuffer() : format === 'webp' ? img.webp().toBuffer() : img.jpeg().toBuffer();
}

export interface FilePart {
  field?: string;
  filename: string;
  contentType: string;
  data: Buffer;
}

/** Monta um corpo multipart/form-data (campos de texto antes dos arquivos, como o front). */
export function multipart(fields: Record<string, string>, files: FilePart[]) {
  const boundary = `----memoriesTestBoundary${Math.random().toString(16).slice(2)}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8'),
    );
  }
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.field ?? 'photos'}"; filename="${f.filename}"\r\nContent-Type: ${f.contentType}\r\n\r\n`,
        'utf8',
      ),
      f.data,
      Buffer.from('\r\n', 'utf8'),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(chunks),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export async function jpegFiles(n: number): Promise<FilePart[]> {
  const out: FilePart[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ filename: `foto${i}.jpg`, contentType: 'image/jpeg', data: await makeImage(64 + i, 48) });
  }
  return out;
}

export async function createMemory(
  app: FastifyInstance,
  token: string,
  fields: Partial<Record<'title' | 'date' | 'place' | 'category' | 'score' | 'note', string>> = {},
  photoCount = 1,
) {
  const body = multipart(
    { title: 'Praia', date: '2026-03-10', place: 'Pipa', category: 'viagem', ...fields },
    await jpegFiles(photoCount),
  );
  const res = await app.inject({
    method: 'POST',
    url: '/memories',
    cookies: { memories_session: token },
    payload: body.payload,
    headers: body.headers,
  });
  return res;
}
