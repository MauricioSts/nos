// Tabelas do Drizzle. Mantenha este arquivo sem imports relativos (o drizzle-kit o carrega sozinho).
import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  customType,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const SIDES = ['a', 'b'] as const;
export const CATEGORIES = ['date', 'viagem', 'role', 'casa', 'comida', 'especial'] as const;

const citext = customType<{ data: string }>({
  dataType() {
    return 'citext';
  },
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: citext('email').notNull().unique(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    /** null = ainda não confirmou o e-mail (não consegue entrar) */
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  () => [check('users_name_length', sql`char_length("name") between 1 and 40`)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

/** Código de confirmação de e-mail em aberto (um por usuário; só o hash fica no banco). */
export const emailCodes = pgTable('email_codes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
});

export const couples = pgTable('couples', {
  id: uuid('id').primaryKey().defaultRandom(),
  nameA: text('name_a').notNull(),
  nameB: text('name_b').notNull(),
  since: date('since', { mode: 'string' }).notNull(),
  inviteCode: text('invite_code').unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const members = pgTable(
  'members',
  {
    coupleId: uuid('couple_id')
      .notNull()
      .references(() => couples.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    side: char('side', { length: 1, enum: SIDES }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.coupleId, t.side] }),
    check('members_side_check', sql`"side" in ('a', 'b')`),
  ],
);

export const memories = pgTable(
  'memories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    coupleId: uuid('couple_id')
      .notNull()
      .references(() => couples.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    happenedOn: date('happened_on', { mode: 'string' }).notNull(),
    place: text('place').notNull().default(''),
    category: text('category', { enum: CATEGORIES }).notNull(),
    favorite: boolean('favorite').notNull().default(false),
    createdBy: char('created_by', { length: 1, enum: SIDES }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('memories_couple_happened_idx').on(t.coupleId, t.happenedOn.desc(), t.createdAt.desc()),
    check('memories_title_length', sql`char_length("title") between 1 and 60`),
    check('memories_place_length', sql`char_length("place") <= 50`),
    check(
      'memories_category_check',
      sql`"category" in ('date', 'viagem', 'role', 'casa', 'comida', 'especial')`,
    ),
    check('memories_created_by_check', sql`"created_by" in ('a', 'b')`),
  ],
);

export const photos = pgTable(
  'photos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    memoryId: uuid('memory_id')
      .notNull()
      .references(() => memories.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    hash: text('hash').notNull(),
    /** 'photo' ou 'video' (vídeo também tem pôster nas variantes full/thumb) */
    kind: text('kind').$type<'photo' | 'video'>().notNull().default('photo'),
    /** formato da variante full: 'webp' (antigas) ou 'avif' */
    format: text('format').$type<'webp' | 'avif'>().notNull().default('webp'),
    /** vídeo: 'processing' enquanto o ffmpeg comprime, depois 'ready' ou 'failed' */
    status: text('status').$type<'processing' | 'ready' | 'failed'>().notNull().default('ready'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('photos_memory_position_idx').on(t.memoryId, t.position),
    check('photos_kind_check', sql`"kind" in ('photo', 'video')`),
    check('photos_format_check', sql`"format" in ('webp', 'avif')`),
    check('photos_status_check', sql`"status" in ('processing', 'ready', 'failed')`),
  ],
);

export const ratings = pgTable(
  'ratings',
  {
    memoryId: uuid('memory_id')
      .notNull()
      .references(() => memories.id, { onDelete: 'cascade' }),
    side: char('side', { length: 1, enum: SIDES }).notNull(),
    score: integer('score'),
    note: text('note'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.memoryId, t.side] }),
    check('ratings_side_check', sql`"side" in ('a', 'b')`),
    check('ratings_score_check', sql`"score" between 1 and 10`),
    check('ratings_note_length', sql`char_length("note") <= 240`),
  ],
);

/** Quem já abriu (ou comentou) cada memória — some o selo "novo" pra esse lado. */
export const memoryViews = pgTable(
  'memory_views',
  {
    memoryId: uuid('memory_id')
      .notNull()
      .references(() => memories.id, { onDelete: 'cascade' }),
    side: char('side', { length: 1, enum: SIDES }).notNull(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.memoryId, t.side] }),
    check('memory_views_side_check', sql`"side" in ('a', 'b')`),
  ],
);

/** Inscrições de Web Push (uma por aparelho/navegador). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_subscriptions_user_id_idx').on(t.userId)],
);

export type UserRow = typeof users.$inferSelect;
export type CoupleRow = typeof couples.$inferSelect;
export type MemoryRow = typeof memories.$inferSelect;
export type PhotoRow = typeof photos.$inferSelect;
export type RatingRow = typeof ratings.$inferSelect;
export type MemoryViewRow = typeof memoryViews.$inferSelect;
