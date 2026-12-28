import { PGlite } from '@electric-sql/pglite';
import { demoPath, seedDemo } from './database.js';

const db = new PGlite(demoPath);
try {
  await seedDemo(db);
  console.log('Local demo database seeded.');
} finally {
  await db.close();
}
