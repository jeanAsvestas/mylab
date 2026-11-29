import { createApp } from './app';
import { deleteExpiredSessions } from './auth/sessions';
import { config } from './config';
import { pool } from './db/client';

const app = createApp();

const server = app.listen(config.PORT, config.HOST, () => {
  console.log(`api listening on http://${config.HOST}:${config.PORT}`);
});

const cleanup = setInterval(
  () => {
    deleteExpiredSessions().catch((err) => console.error('session cleanup failed', err));
  },
  60 * 60 * 1000,
);
cleanup.unref();

function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  clearInterval(cleanup);
  server.close(() => {
    pool.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
