import type { CookieConfig } from './auth/session.js';
import type { Db } from './db/index.js';
import type { GoogleVerifier } from './auth/google.js';
import type { EventBus } from './realtime/bus.js';

export interface RateLimits {
  /** login/registro, por IP, por minuto */
  auth: number;
  /** uploads, por usuário, por minuto */
  upload: number;
  /** demais rotas, por usuário (ou IP), por minuto */
  global: number;
}

export interface AppContext {
  db: Db;
  mediaDir: string;
  publicUrl: string;
  corsOrigins: string[];
  cookie: CookieConfig;
  bus: EventBus;
  limits: RateLimits;
  /** null quando GOOGLE_CLIENT_ID não está configurado */
  google: GoogleVerifier | null;
}

export const MAX_UPLOAD_REQUEST_BYTES = 160 * 1024 * 1024;
