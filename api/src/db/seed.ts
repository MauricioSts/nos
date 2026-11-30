// `npm run seed` (só em dev): cria 2 usuários, o casal e as 11 memórias de exemplo do protótipo.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../auth/password.js';
import { loadEnv } from '../env.js';
import { assertImages, processImages } from '../media/pipeline.js';
import { generateInviteCode } from '../services/couples.js';
import { createPgDb } from './index.js';
import { couples, members, memories, photos, ratings, users } from './schema.js';

type Cat = 'date' | 'viagem' | 'role' | 'casa' | 'comida' | 'especial';

interface SampleMemory {
  title: string;
  date: string;
  place: string;
  category: Cat;
  photos: string[];
  ratings: { a: number; b: number };
  notes: { a: string; b: string };
  fav: boolean;
}

const SAMPLE: SampleMemory[] = [
  { title: 'Pôr do sol em Pipa', date: '2026-01-18', place: 'Chapadão, Pipa', category: 'viagem', photos: ['pipa', 'ceu'], ratings: { a: 10, b: 10 }, notes: { a: 'O céu ficou rosa do nada e a gente só ficou calado olhando.', b: 'Melhor fim de tarde da vida. Quero voltar!' }, fav: true },
  { title: 'Primeiro show do ano', date: '2026-03-07', place: 'Arena das Dunas', category: 'role', photos: ['show'], ratings: { a: 9, b: 9 }, notes: { a: 'Perdi a voz na terceira música.', b: 'Você cantando errado foi o ponto alto 😂' }, fav: false },
  { title: 'Cinema de terça', date: '2026-04-14', place: 'Midway Mall', category: 'date', photos: ['cinema'], ratings: { a: 7, b: 8 }, notes: { a: 'Filme meio fraco, pipoca excelente.', b: 'Dormi um pouquinho, confesso.' }, fav: false },
  { title: 'Jantar do Dia dos Namorados', date: '2026-06-12', place: 'Ponta Negra', category: 'comida', photos: ['jantar', 'cidade'], ratings: { a: 10, b: 10 }, notes: { a: 'Dois anos. Passou voando.', b: 'A sobremesa e você, nessa ordem 🤍' }, fav: true },
  { title: 'Café da manhã na cama', date: '2026-07-05', place: 'Em casa', category: 'casa', photos: ['cafe'], ratings: { a: 8, b: 9 }, notes: { a: 'Queimei a primeira torrada.', b: 'Mas acertou o café!' }, fav: false },
  { title: 'Fim de tarde no Morro do Careca', date: '2026-08-23', place: 'Ponta Negra', category: 'role', photos: ['morro'], ratings: { a: 9, b: 8 }, notes: { a: 'Água geladíssima.', b: 'Muito vento, mas valeu.' }, fav: false },
  { title: 'Noite de estrelas', date: '2026-09-20', place: 'São Miguel do Gostoso', category: 'viagem', photos: ['estrelas', 'ceu'], ratings: { a: 10, b: 9 }, notes: { a: 'Vimos três estrelas cadentes.', b: 'Eu vi quatro. Ganhei.' }, fav: true },
  { title: 'Domingo de chuva e filme', date: '2026-10-11', place: 'Em casa', category: 'casa', photos: ['chuva'], ratings: { a: 8, b: 9 }, notes: { a: 'Maratona inteira debaixo da coberta.', b: 'Dia perfeito pra não fazer nada.' }, fav: false },
  { title: 'Piquenique no Parque das Dunas', date: '2026-10-26', place: 'Parque das Dunas', category: 'role', photos: ['parque'], ratings: { a: 8, b: 9 }, notes: { a: 'Formigas: 1, nós: 0.', b: 'O suco de cajá salvou.' }, fav: false },
  { title: 'Festa surpresa', date: '2026-11-08', place: 'Casa da família', category: 'especial', photos: ['niver'], ratings: { a: 9, b: 10 }, notes: { a: 'Quase estraguei a surpresa duas vezes.', b: 'Eu juro que não desconfiei de nada!' }, fav: true },
  { title: 'Rooftop na cidade', date: '2026-11-21', place: 'Petrópolis, Natal', category: 'date', photos: ['cidade'], ratings: { a: 9, b: 8 }, notes: { a: 'A vista compensou o preço do drink.', b: 'Drink caro, companhia ótima.' }, fav: false },
];

const env = loadEnv();
if (env.NODE_ENV === 'production') {
  console.error('O seed é só para desenvolvimento (NODE_ENV=production).');
  process.exit(1);
}

const password = process.env.SEED_PASSWORD ?? 'senha1234';
const photosDir = fileURLToPath(new URL('../../seed-photos/', import.meta.url));
const { db, pool } = createPgDb(env.DATABASE_URL);

try {
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, 'mau@nos.local')).limit(1);
  if (existing.length > 0) {
    console.log('Seed já aplicado (mau@nos.local existe). Nada a fazer.');
  } else {
    await mkdir(env.MEDIA_DIR, { recursive: true, mode: 0o750 });
    const passwordHash = await hashPassword(password);
    const [mau] = await db.insert(users).values({ name: 'Mau', email: 'mau@nos.local', passwordHash }).returning();
    const [amor] = await db.insert(users).values({ name: 'Amor', email: 'amor@nos.local', passwordHash }).returning();
    if (!mau || !amor) throw new Error('falha ao criar usuários');

    const [couple] = await db
      .insert(couples)
      .values({ nameA: 'Mau', nameB: 'Amor', since: '2024-06-12', inviteCode: generateInviteCode() })
      .returning();
    if (!couple) throw new Error('falha ao criar casal');
    await db.insert(members).values([
      { coupleId: couple.id, userId: mau.id, side: 'a' },
      { coupleId: couple.id, userId: amor.id, side: 'b' },
    ]);

    for (const [i, m] of SAMPLE.entries()) {
      const files = await Promise.all(
        m.photos.map(async (name) => ({ buffer: await readFile(`${photosDir}${name}.jpg`), filename: `${name}.jpg` })),
      );
      const processed = await processImages(files, assertImages(files), env.MEDIA_DIR, couple.id, randomUUID);
      const memoryId = randomUUID();
      const createdAt = new Date(`${m.date}T20:00:00Z`);
      await db.transaction(async (tx) => {
        await tx.insert(memories).values({
          id: memoryId,
          coupleId: couple.id,
          title: m.title,
          happenedOn: m.date,
          place: m.place,
          category: m.category,
          favorite: m.fav,
          createdBy: i % 2 === 0 ? 'a' : 'b',
          createdAt,
          updatedAt: createdAt,
        });
        await tx.insert(photos).values(
          processed.map((p, position) => ({
            id: p.id,
            memoryId,
            position,
            width: p.width,
            height: p.height,
            hash: p.hash,
          })),
        );
        await tx.insert(ratings).values([
          { memoryId, side: 'a', score: m.ratings.a, note: m.notes.a },
          { memoryId, side: 'b', score: m.ratings.b, note: m.notes.b },
        ]);
      });
      console.log(`  ✓ ${m.title}`);
    }
    console.log(`\nSeed ok. Logins: mau@nos.local e amor@nos.local (senha: ${password}).`);
  }
} catch (err) {
  console.error('Falha no seed:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
