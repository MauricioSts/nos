// `npm run seed` (só em dev): cria 2 usuários, o casal e as 11 memórias de exemplo do protótipo.
import { loadEnv } from '../env.js';
import { createPgDb } from './index.js';
import { seedDatabase } from './seed-data.js';

const env = loadEnv();
if (env.NODE_ENV === 'production') {
  console.error('O seed é só para desenvolvimento (NODE_ENV=production).');
  process.exit(1);
}

const password = process.env.SEED_PASSWORD ?? 'senha1234';
const { db, pool } = createPgDb(env.DATABASE_URL);

try {
  const created = await seedDatabase(db, env.MEDIA_DIR, password);
  console.log(created ? `Seed ok. Logins: mau@memories.local e amor@memories.local (senha: ${password}).` : 'Seed já aplicado (mau@memories.local existe). Nada a fazer.');
} catch (err) {
  console.error('Falha no seed:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}