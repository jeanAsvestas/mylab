import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { writeAudit } from '../src/audit/audit';
import { authenticate } from '../src/auth/authenticate';
import { hashPassword } from '../src/auth/password';
import { config } from '../src/config';
import { db, pool } from '../src/db/client';
import { auditLog, users } from '../src/db/schema';
import { createUser, resetDb, TEST_PASSWORD } from './helpers';

const MAX = config.LOGIN_MAX_FAILED_ATTEMPTS;

async function auditActions(userId: string) {
  const rows = await db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, userId))
    .orderBy(auditLog.id);
  return rows.map((r) => r.action);
}

async function reload(userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new Error('user vanished');
  return user;
}

beforeEach(resetDb);
afterAll(() => pool.end());

describe('authenticate', () => {
  it('hashes with argon2id', async () => {
    expect(await hashPassword('some password here')).toMatch(/^\$argon2id\$/);
  });

  it('succeeds with correct credentials, case-insensitively, and resets the failure count', async () => {
    const user = await createUser({ username: 'bob' });
    await db.update(users).set({ failedLoginCount: 2 }).where(eq(users.id, user.id));

    const result = await authenticate('  BOB ', TEST_PASSWORD, { ip: '10.0.0.1' });

    expect(result.ok).toBe(true);
    const after = await reload(user.id);
    expect(after.failedLoginCount).toBe(0);
    expect(after.lastLoginAt).not.toBeNull();
    expect(await auditActions(user.id)).toEqual(['auth.login_succeeded']);
  });

  it('reports unknown and inactive users exactly like a wrong password', async () => {
    const inactive = await createUser({ isActive: false });

    expect(await authenticate('nobody', TEST_PASSWORD)).toEqual({
      ok: false,
      reason: 'invalid_credentials',
    });
    expect(await authenticate(inactive.username, TEST_PASSWORD)).toEqual({
      ok: false,
      reason: 'invalid_credentials',
    });

    const [unknown] = await db
      .select()
      .from(auditLog)
      .where(sql`${auditLog.details}->>'reason' = 'unknown_user'`);
    expect(unknown?.details).toMatchObject({ username: 'nobody' });
  });

  it('locks the account after the maximum failed attempts and blocks even the right password', async () => {
    const user = await createUser();

    for (let i = 1; i < MAX; i++) {
      expect(await authenticate(user.username, 'wrong password!')).toEqual({
        ok: false,
        reason: 'invalid_credentials',
      });
    }
    const locking = await authenticate(user.username, 'wrong password!');
    expect(locking).toMatchObject({ ok: false, reason: 'locked' });

    const blocked = await authenticate(user.username, TEST_PASSWORD);
    expect(blocked).toMatchObject({ ok: false, reason: 'locked' });

    const actions = await auditActions(user.id);
    expect(actions.filter((a) => a === 'auth.login_failed')).toHaveLength(MAX);
    expect(actions.filter((a) => a === 'auth.account_locked')).toHaveLength(1);
    expect(actions.at(-1)).toBe('auth.login_blocked');
  });

  it('starts counting again once a lock has expired', async () => {
    const user = await createUser();
    await db
      .update(users)
      .set({ failedLoginCount: MAX, lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id));

    expect(await authenticate(user.username, 'wrong password!')).toEqual({
      ok: false,
      reason: 'invalid_credentials',
    });
    const after = await reload(user.id);
    expect(after.failedLoginCount).toBe(1);
    expect(after.lockedUntil).toBeNull();

    expect((await authenticate(user.username, TEST_PASSWORD)).ok).toBe(true);
  });

  it('counts concurrent failures and writes a single lock audit row', async () => {
    const user = await createUser();

    await Promise.all(
      Array.from({ length: MAX + 3 }, () => authenticate(user.username, 'wrong password!')),
    );

    const after = await reload(user.id);
    expect(after.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
    const locks = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, user.id), eq(auditLog.action, 'auth.account_locked')));
    expect(locks).toHaveLength(1);
  });
});

describe('audit log', () => {
  it('is append-only', async () => {
    await writeAudit(db, { action: 'user.created', details: { test: true } });

    await expect(db.update(auditLog).set({ action: 'tampered' })).rejects.toThrow();
    await expect(db.delete(auditLog)).rejects.toThrow();
    expect(await db.select().from(auditLog)).toHaveLength(1);
  });
});
