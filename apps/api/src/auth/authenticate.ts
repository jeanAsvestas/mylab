import { eq } from 'drizzle-orm';
import { type AuditContext, writeAudit } from '../audit/audit';
import { config } from '../config';
import { db } from '../db/client';
import { type User, users } from '../db/schema';
import { verifyAgainstDummy, verifyPassword } from './password';

export type AuthenticateResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'invalid_credentials' }
  | { ok: false; reason: 'locked'; lockedUntil: Date };

/**
 * Verifies a username/password pair and applies lockout rules. Unknown, inactive
 * and wrong-password cases all return `invalid_credentials` so they look the same to the caller.
 */
export async function authenticate(
  username: string,
  password: string,
  ctx: Omit<AuditContext, 'actorUserId'> = {},
): Promise<AuthenticateResult> {
  const normalized = username.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.username, normalized)).limit(1);

  if (!user?.isActive) {
    await verifyAgainstDummy(password);
    await writeAudit(db, {
      ...ctx,
      action: 'auth.login_failed',
      entityType: user ? 'user' : undefined,
      entityId: user?.id,
      details: { username: normalized, reason: user ? 'inactive' : 'unknown_user' },
    });
    return { ok: false, reason: 'invalid_credentials' };
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    await writeAudit(db, {
      ...ctx,
      action: 'auth.login_blocked',
      entityType: 'user',
      entityId: user.id,
      details: { lockedUntil: user.lockedUntil.toISOString() },
    });
    return { ok: false, reason: 'locked', lockedUntil: user.lockedUntil };
  }

  if (!(await verifyPassword(user.passwordHash, password))) {
    return recordFailedAttempt(user, ctx);
  }

  const [updated] = await db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
    .where(eq(users.id, user.id))
    .returning();
  await writeAudit(db, {
    ...ctx,
    actorUserId: user.id,
    action: 'auth.login_succeeded',
    entityType: 'user',
    entityId: user.id,
  });
  return { ok: true, user: updated ?? user };
}

/**
 * Locks the user row so concurrent failures are counted one after another: exactly one
 * attempt crosses the threshold and writes the lock audit row, and a lock set by a
 * parallel request is never cleared.
 */
function recordFailedAttempt(
  user: User,
  ctx: Omit<AuditContext, 'actorUserId'>,
): Promise<AuthenticateResult> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select({ failedLoginCount: users.failedLoginCount, lockedUntil: users.lockedUntil })
      .from(users)
      .where(eq(users.id, user.id))
      .for('update');
    if (!current) return { ok: false, reason: 'invalid_credentials' } as const;

    const audit = { ...ctx, entityType: 'user', entityId: user.id };
    const now = new Date();

    if (current.lockedUntil && current.lockedUntil > now) {
      await writeAudit(tx, {
        ...audit,
        action: 'auth.login_blocked',
        details: { lockedUntil: current.lockedUntil.toISOString() },
      });
      return { ok: false, reason: 'locked', lockedUntil: current.lockedUntil } as const;
    }

    // A count left over from an expired lock starts again from 1.
    const failedLoginCount = current.lockedUntil ? 1 : current.failedLoginCount + 1;
    const lockedUntil =
      failedLoginCount >= config.LOGIN_MAX_FAILED_ATTEMPTS
        ? new Date(now.getTime() + config.lockoutMs)
        : null;

    await tx.update(users).set({ failedLoginCount, lockedUntil }).where(eq(users.id, user.id));
    await writeAudit(tx, {
      ...audit,
      action: 'auth.login_failed',
      details: { reason: 'bad_password', failedLoginCount },
    });

    if (!lockedUntil) return { ok: false, reason: 'invalid_credentials' } as const;

    await writeAudit(tx, {
      ...audit,
      action: 'auth.account_locked',
      details: { lockedUntil: lockedUntil.toISOString() },
    });
    return { ok: false, reason: 'locked', lockedUntil } as const;
  });
}
