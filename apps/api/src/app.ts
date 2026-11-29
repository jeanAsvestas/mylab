import cookieParser from 'cookie-parser';
import { sql } from 'drizzle-orm';
import express from 'express';
import helmet from 'helmet';
import { config } from './config';
import { db } from './db/client';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { originCheck } from './middleware/origin-check';
import { authRouter } from './routes/auth';
import { usersRouter } from './routes/users';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', originCheck(config.APP_ORIGINS));

  app.get('/api/health', async (_req, res) => {
    await db.execute(sql`select 1`);
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
