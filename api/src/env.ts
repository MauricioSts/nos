import { existsSync } from 'node:fs';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatória'),
  PORT: z.coerce.number().int().positive().default(3333),
  HOST: z.string().min(1).default('127.0.0.1'),
  PUBLIC_URL: z.string().url().default('http://localhost:3333'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((s) =>
      s
        .split(',')
        .map((x) => x.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    ),
  COOKIE_DOMAIN: z.string().optional(),
  /** SMTP para o código de confirmação. Sem SMTP_HOST o código só aparece no log. */
  SMTP_HOST: z.string().trim().optional().transform((s) => s || undefined),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('Memories <nao-responda@mauriciosts.com>'),
  /** Web Push (aviso de comentário). Sem as duas chaves, fica desligado. */
  VAPID_PUBLIC_KEY: z.string().trim().optional().transform((s) => s || undefined),
  VAPID_PRIVATE_KEY: z.string().trim().optional().transform((s) => s || undefined),
  VAPID_SUBJECT: z.string().default('https://memories.mauriciosts.com'),
  MEDIA_DIR: z.string().min(1).default('/var/lib/memories/media'),
  /** RAM reservada pro cache de imagens servidas */
  MEDIA_CACHE_MB: z.coerce.number().int().min(0).default(256),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Env = z.infer<typeof EnvSchema>;

/** Lê `.env` do diretório atual (se existir) e valida as variáveis. */
export function loadEnv(): Env {
  if (existsSync('.env')) {
    // Não sobrescreve variáveis já definidas (ex.: pelo systemd).
    const before = { ...process.env };
    process.loadEnvFile('.env');
    for (const [k, v] of Object.entries(before)) {
      if (v !== undefined) process.env[k] = v;
    }
  }
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Variáveis de ambiente inválidas:\n${msg}`);
  }
  return parsed.data;
}
