import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export const demoPath = fileURLToPath(new URL('./.demo-db', import.meta.url));

export function connectDatabase() {
  const { DATABASE_URL, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD } = process.env;
  if (!DATABASE_URL && !DB_HOST) return new PGlite(demoPath);

  const timeouts = { connectionTimeoutMillis: 3000, query_timeout: 5000 };
  const pool = new pg.Pool(DATABASE_URL
    ? { connectionString: DATABASE_URL, ...timeouts }
    : {
      host: DB_HOST,
      port: Number(DB_PORT ?? 5432),
      database: DB_NAME,
      user: DB_USER,
      password: DB_PASSWORD,
      ...timeouts,
    });
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message));
  return pool;
}

export async function transaction(db, work) {
  if (typeof db.transaction === 'function') return db.transaction(work);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function seedDemo(db) {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const sample = await readFile(new URL('./demo.sql', import.meta.url), 'utf8');
  await db.exec(`BEGIN;\n${schema}\n${sample}\nCOMMIT;`);
}
