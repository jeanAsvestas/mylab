import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { auditLog, sessions, users } from '../src/db/schema';
import { APP_ORIGIN, createUser, loginAs, resetDb, TEST_PASSWORD } from './helpers';

const app = createApp();

function post(path: string, body?: object, cookie?: string) {
  const req = request(app).post(path).set('Origin', APP_ORIGIN);
  if (cookie) req.set('Cookie', cookie);
  return body ? req.send(body) : req;
}

function sessionCookie(res: request.Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((c) => c.startsWith('mylab_sid='))?.split(';')[0];
  if (!cookie) throw new Error('no session cookie set');
  return cookie;
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('POST /api/auth/login', () => {
  it('sets an httpOnly session cookie and returns the user', async () => {
    const user = await createUser({ username: 'carol' });

    const res = await post('/api/auth/login', { username: 'Carol', password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, username: 'carol' });
    expect(res.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);

    const me = await request(app).get('/api/auth/me').set('Cookie', sessionCookie(res));
    expect(me.status).toBe(200);
  });

  it('rejects wrong credentials with 401 and a locked account with 423', async () => {
    const user = await createUser();

    const wrong = await post('/api/auth/login', { username: user.username, password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');

    await db
      .update(users)
      .set({ lockedUntil: new Date(Date.now() + 60_000) })
      .where(eq(users.id, user.id));
    const locked = await post('/api/auth/login', {
      username: user.username,
      password: TEST_PASSWORD,
    });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(locked.body.error.details.lockedUntil).toBeDefined();
  });

  it('validates the request body', async () => {
    const res = await post('/api/auth/login', { username: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('replaces a session the browser already holds', async () => {
    const user = await createUser();
    const old = await loginAs(user);

    const res = await post(
      '/api/auth/login',
      { username: user.username, password: TEST_PASSWORD },
      old.cookie,
    );

    expect(res.status).toBe(200);
    expect(await db.select().from(sessions).where(eq(sessions.id, old.sessionId))).toHaveLength(0);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the session, clears the cookie and audits', async () => {
    const user = await createUser();
    const { cookie } = await loginAs(user);

    const res = await post('/api/auth/logout', undefined, cookie);

    expect(res.status).toBe(204);
    expect(res.headers['set-cookie']?.[0]).toMatch(/^mylab_sid=;/);
    expect((await request(app).get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'auth.logout'));
    expect(entry?.actorUserId).toBe(user.id);
  });

  it('succeeds without a session', async () => {
    expect((await post('/api/auth/logout')).status).toBe(204);
  });
});

describe('POST /api/auth/change-password', () => {
  const NEW_PASSWORD = 'a brand new passphrase';

  it('clears the forced change, keeps this session and revokes the others', async () => {
    const user = await createUser({ mustChangePassword: true });
    const current = await loginAs(user);
    const other = await loginAs(user);

    const res = await post(
      '/api/auth/change-password',
      { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD },
      current.cookie,
    );

    expect(res.status).toBe(200);
    expect(res.body.user.mustChangePassword).toBe(false);
    expect((await request(app).get('/api/auth/me').set('Cookie', current.cookie)).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Cookie', other.cookie)).status).toBe(401);

    const relogin = await post('/api/auth/login', {
      username: user.username,
      password: NEW_PASSWORD,
    });
    expect(relogin.status).toBe(200);
  });

  it('rejects a wrong current password with 400, not 401', async () => {
    const { cookie } = await loginAs(await createUser());

    const res = await post(
      '/api/auth/change-password',
      { currentPassword: 'wrong', newPassword: NEW_PASSWORD },
      cookie,
    );

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('enforces the password policy', async () => {
    const user = await createUser({ username: 'dave' });
    const { cookie } = await loginAs(user);

    const tooShort = await post(
      '/api/auth/change-password',
      { currentPassword: TEST_PASSWORD, newPassword: 'short' },
      cookie,
    );
    expect(tooShort.status).toBe(400);

    const same = await post(
      '/api/auth/change-password',
      { currentPassword: TEST_PASSWORD, newPassword: TEST_PASSWORD },
      cookie,
    );
    expect(same.status).toBe(400);

    const containsUsername = await post(
      '/api/auth/change-password',
      { currentPassword: TEST_PASSWORD, newPassword: 'my name is DAVE ok?' },
      cookie,
    );
    expect(containsUsername.status).toBe(400);
  });
});
