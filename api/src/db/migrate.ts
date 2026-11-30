// `npm run db:migrate` — aplica as migrations versionadas em ./drizzle
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '../env.js';

const env = loadEnv();
const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));

const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 1 });
const db = drizzle({ client: pool });
try {
  await migrate(db, { migrationsFolder });
  console.log(`Migrations aplicadas (${migrationsFolder}).`);
} catch (err) {
  console.error('Falha ao aplicar migrations:', err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
