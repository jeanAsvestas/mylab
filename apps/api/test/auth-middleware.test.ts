import cookieParser from 'cookie-parser';
import { eq } from 'drizzle-orm';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { config } from '../src/config';
import { db, pool } from '../src/db/client';
import { sessions } from '../src/db/schema';
import { getAuth, requireAuth, requireRole } from '../src/middleware/auth';
import { errorHandler } from '../src/middleware/error-handler';
import { originCheck } from '../src/middleware/origin-check';
import { APP_ORIGIN, createUser, loginAs, resetDb } from './helpers';

function middlewareApp() {
  const app = express();
  app.use(cookieParser());
  app.use(originCheck(config.APP_ORIGINS));
  app.get('/protected', requireAuth(), (req, res) => {
    res.json({ id: getAuth(req).user.id });
  });
  app.get('/admin', requireAuth(), requireRole('admin'), (_req, res) => {
    res.json({ ok: true });
  });
  app.post('/mutate', (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('requireAuth', () => {
  it('rejects requests without a valid session cookie', async () => {
    const app = middlewareApp();
    const none = await request(app).get('/protected');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('UNAUTHENTICATED');

    const bogus = await request(app).get('/protected').set('Cookie', 'mylab_sid=not-a-session');
    expect(bogus.status).toBe(401);
  });

  it('returns the public user from /api/auth/me without leaking the password hash', async () => {
    const user = await createUser({ username: 'alice' });
    const { cookie } = await loginAs(user);

    const res = await request(createApp()).get('/api/auth/me').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, username: 'alice', role: 'user' });
    expect(JSON.stringify(res.body)).not.toContain('argon2');
  });

  it('blocks users with a pending password change except on allowed routes', async () => {
    const user = await createUser({ mustChangePassword: true });
    const { cookie } = await loginAs(user);

    const blocked = await request(middlewareApp()).get('/protected').set('Cookie', cookie);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const me = await request(createApp()).get('/api/auth/me').set('Cookie', cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(true);
  });

  it('rejects expired sessions and clears the cookie', async () => {
    const { cookie, sessionId } = await loginAs(await createUser());
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, sessionId));

    const res = await request(middlewareApp()).get('/protected').set('Cookie', cookie);

    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']?.[0]).toMatch(/^mylab_sid=;.*Expires=Thu, 01 Jan 1970/);
  });

  it('rejects and revokes sessions of deactivated users', async () => {
    const user = await createUser({ isActive: false });
    const { cookie, sessionId } = await loginAs(user);

    const res = await request(middlewareApp()).get('/protected').set('Cookie', cookie);

    expect(res.status).toBe(401);
    expect(await db.select().from(sessions).where(eq(sessions.id, sessionId))).toHaveLength(0);
  });

  it('slides the expiry and re-issues the cookie once the session has been idle a minute', async () => {
    const { cookie, sessionId } = await loginAs(await createUser());
    const app = middlewareApp();

    const fresh = await request(app).get('/protected').set('Cookie', cookie);
    expect(fresh.status).toBe(200);
    expect(fresh.headers['set-cookie']).toBeUndefined();

    await db
      .update(sessions)
      .set({
        lastSeenAt: new Date(Date.now() - 2 * 60_000),
        expiresAt: new Date(Date.now() + 60_000),
      })
      .where(eq(sessions.id, sessionId));

    const idle = await request(app).get('/protected').set('Cookie', cookie);
    expect(idle.status).toBe(200);
    expect(idle.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    expect(idle.headers['set-cookie']?.[0]).toMatch(/SameSite=Lax/);

    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    const remainingMs = (row?.expiresAt.getTime() ?? 0) - Date.now();
    expect(remainingMs).toBeGreaterThan(config.sessionTtlMs - 60_000);
  });
});

describe('requireRole', () => {
  it('allows only the listed roles', async () => {
    const app = middlewareApp();
    const asUser = await loginAs(await createUser({ role: 'user' }));
    const asAdmin = await loginAs(await createUser({ role: 'admin' }));

    const denied = await request(app).get('/admin').set('Cookie', asUser.cookie);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');

    expect((await request(app).get('/admin').set('Cookie', asAdmin.cookie)).status).toBe(200);
  });
});

describe('originCheck', () => {
  it('requires an allowed Origin or Referer on state-changing requests', async () => {
    const app = middlewareApp();

    const missing = await request(app).post('/mutate');
    expect(missing.status).toBe(403);
    expect(missing.body.error.code).toBe('INVALID_ORIGIN');

    const foreign = await request(app).post('/mutate').set('Origin', 'https://evil.example');
    expect(foreign.status).toBe(403);

    expect((await request(app).post('/mutate').set('Origin', APP_ORIGIN)).status).toBe(200);
    expect(
      (await request(app).post('/mutate').set('Referer', `${APP_ORIGIN}/users?x=1`)).status,
    ).toBe(200);
  });
});
