import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { db, pool } from '../src/db/client';
import { auditLog, sessions, users } from '../src/db/schema';
import { APP_ORIGIN, createUser, loginAs, resetDb } from './helpers';

const app = createApp();

function send(method: 'post' | 'patch', path: string, cookie: string, body?: object) {
  const req = request(app)[method](path).set('Origin', APP_ORIGIN).set('Cookie', cookie);
  return body ? req.send(body) : req;
}

async function adminSession() {
  const admin = await createUser({ username: 'root', role: 'admin' });
  return { admin, cookie: (await loginAs(admin)).cookie };
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('/api/users access', () => {
  it('is admin-only', async () => {
    const { cookie } = await loginAs(await createUser({ role: 'user' }));
    const res = await request(app).get('/api/users').set('Cookie', cookie);
    expect(res.status).toBe(403);
  });

  it('lists users without password hashes', async () => {
    const { cookie } = await adminSession();
    await createUser({ username: 'zed' });

    const res = await request(app).get('/api/users').set('Cookie', cookie);

    expect(res.status).toBe(200);
    expect(res.body.users.map((u: { username: string }) => u.username)).toEqual(['root', 'zed']);
    expect(JSON.stringify(res.body)).not.toContain('argon2');
  });
});

describe('creating users', () => {
  it('returns a temporary password that works once and forces a change', async () => {
    const { admin, cookie } = await adminSession();

    const res = await send('post', '/api/users', cookie, {
      username: 'NewUser',
      displayName: 'New User',
    });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ username: 'newuser', role: 'user' });
    expect(res.body.user.mustChangePassword).toBe(true);
    expect(res.body.temporaryPassword).toMatch(/^[A-Za-z2-9]{16}$/);

    const login = await request(app)
      .post('/api/auth/login')
      .set('Origin', APP_ORIGIN)
      .send({ username: 'newuser', password: res.body.temporaryPassword });
    expect(login.status).toBe(200);
    expect(login.body.user.mustChangePassword).toBe(true);

    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'user.created'));
    expect(entry).toMatchObject({ actorUserId: admin.id, entityId: res.body.user.id });
    expect(JSON.stringify(entry?.details)).not.toContain(res.body.temporaryPassword);
  });

  it('rejects duplicate usernames case-insensitively with 409', async () => {
    const { cookie } = await adminSession();
    await createUser({ username: 'taken' });

    const res = await send('post', '/api/users', cookie, { username: 'TAKEN', displayName: 'x' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('validates usernames', async () => {
    const { cookie } = await adminSession();
    const res = await send('post', '/api/users', cookie, {
      username: 'no spaces',
      displayName: 'x',
    });
    expect(res.status).toBe(400);
  });
});

describe('updating users', () => {
  it('changes role and display name and audits the diff', async () => {
    const { cookie } = await adminSession();
    const user = await createUser({ username: 'erin' });

    const res = await send('patch', `/api/users/${user.id}`, cookie, {
      role: 'admin',
      displayName: 'Erin A.',
    });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: 'admin', displayName: 'Erin A.' });
    const [entry] = await db.select().from(auditLog).where(eq(auditLog.action, 'user.updated'));
    expect(entry?.details).toEqual({
      changes: {
        role: { from: 'user', to: 'admin' },
        displayName: { from: 'Test User', to: 'Erin A.' },
      },
    });
  });

  it('refuses to demote the last active admin', async () => {
    const { admin, cookie } = await adminSession();

    const res = await send('patch', `/api/users/${admin.id}`, cookie, { role: 'user' });

    expect(res.status).toBe(409);
    await createUser({ username: 'second', role: 'admin' });
    expect((await send('patch', `/api/users/${admin.id}`, cookie, { role: 'user' })).status).toBe(
      200,
    );
  });

  it('returns 404 for unknown or malformed ids', async () => {
    const { cookie } = await adminSession();
    const body = { displayName: 'x' };
    expect((await send('patch', '/api/users/not-a-uuid', cookie, body)).status).toBe(404);
    expect(
      (await send('patch', '/api/users/00000000-0000-4000-8000-000000000000', cookie, body)).status,
    ).toBe(404);
  });
});

describe('admin password reset', () => {
  it('issues a new temporary password, unlocks and signs the user out everywhere', async () => {
    const { cookie } = await adminSession();
    const user = await createUser();
    const userSession = await loginAs(user);
    await db
      .update(users)
      .set({ failedLoginCount: 3, lockedUntil: new Date(Date.now() + 60_000) })
      .where(eq(users.id, user.id));

    const res = await send('post', `/api/users/${user.id}/reset-password`, cookie);

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ mustChangePassword: true, lockedUntil: null });
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0);
    expect((await request(app).get('/api/auth/me').set('Cookie', userSession.cookie)).status).toBe(
      401,
    );
    const login = await request(app)
      .post('/api/auth/login')
      .set('Origin', APP_ORIGIN)
      .send({ username: user.username, password: res.body.temporaryPassword });
    expect(login.status).toBe(200);
  });

  it('is not allowed on your own account', async () => {
    const { admin, cookie } = await adminSession();
    expect((await send('post', `/api/users/${admin.id}/reset-password`, cookie)).status).toBe(409);
  });
});

describe('deactivation', () => {
  it('signs the user out, blocks login, and can be reversed', async () => {
    const { cookie } = await adminSession();
    const user = await createUser();
    const userSession = await loginAs(user);

    const res = await send('post', `/api/users/${user.id}/deactivate`, cookie);
    expect(res.status).toBe(200);
    expect(res.body.user.isActive).toBe(false);
    expect((await request(app).get('/api/auth/me').set('Cookie', userSession.cookie)).status).toBe(
      401,
    );

    const back = await send('post', `/api/users/${user.id}/reactivate`, cookie);
    expect(back.body.user.isActive).toBe(true);

    const actions = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.entityId, user.id));
    expect(actions.map((a) => a.action)).toEqual(['user.deactivated', 'user.reactivated']);
  });

  it('refuses self-deactivation', async () => {
    const { admin, cookie } = await adminSession();
    expect((await send('post', `/api/users/${admin.id}/deactivate`, cookie)).status).toBe(409);
  });

  it('lets only one of two admins deactivate the other when they race', async () => {
    const a = await createUser({ username: 'admin-a', role: 'admin' });
    const b = await createUser({ username: 'admin-b', role: 'admin' });
    const [aCookie, bCookie] = [(await loginAs(a)).cookie, (await loginAs(b)).cookie];

    const results = await Promise.all([
      send('post', `/api/users/${b.id}/deactivate`, aCookie),
      send('post', `/api/users/${a.id}/deactivate`, bCookie),
    ]);

    // The loser gets 409 from the guard, or 401 if it was already signed out by the winner.
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(200);
    expect([401, 409]).toContain(statuses[1]);
    const activeAdmins = await db
      .select()
      .from(users)
      .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
    expect(activeAdmins).toHaveLength(1);
  });
});

describe('unlock', () => {
  it('clears the lockout', async () => {
    const { cookie } = await adminSession();
    const user = await createUser();
    await db
      .update(users)
      .set({ failedLoginCount: 5, lockedUntil: new Date(Date.now() + 60_000) })
      .where(eq(users.id, user.id));

    const res = await send('post', `/api/users/${user.id}/unlock`, cookie);

    expect(res.status).toBe(200);
    expect(res.body.user.lockedUntil).toBeNull();
  });
});
