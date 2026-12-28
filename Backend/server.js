import { createApp } from './app.js';
import { connectDatabase } from './database.js';

const port = Number(process.env.PORT ?? 5000);
const host = process.env.HOST ?? '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');

const db = connectDatabase();
const closeDatabase = () => db.close ? db.close() : db.end();
const server = createApp(db).listen(port, host, (error) => {
  if (error) return;
  console.log(`Smart HR API listening on http://${host}:${port}`);
});

server.once('error', async (error) => {
  console.error('Could not start backend:', error.message);
  process.exitCode = 1;
  await closeDatabase();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      try {
        await closeDatabase();
      } catch (error) {
        console.error('Could not close the database:', error.message);
        process.exitCode = 1;
      }
    });
  });
}
