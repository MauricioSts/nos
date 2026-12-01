import type { CookieConfig } from './auth/session.js';
import type { Db } from './db/index.js';
import type { Mailer } from './mail.js';
import type { PushService } from './push/service.js';
import type { EventBus } from './realtime/bus.js';
import type { VideoQueue } from './media/video.js';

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
  mailer: Mailer;
  push: PushService;
  videos: VideoQueue;
}

export const MAX_UPLOAD_REQUEST_BYTES = 600 * 1024 * 1024;
