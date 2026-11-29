import {
  type CreateUserRequest,
  createUserRequestSchema,
  ERROR_CODES,
  type UpdateUserRequest,
} from '@mylab/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { type AuditContext, writeAudit } from '../audit/audit';
import { generateTemporaryPassword, hashPassword } from '../auth/password';
import { revokeUserSessions } from '../auth/sessions';
import { db, type Tx } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { type User, users } from '../db/schema';
import { HttpError } from '../http/errors';

export interface UserWithTemporaryPassword {
  user: User;
  temporaryPassword: string;
}

const notFound = () => new HttpError(404, ERROR_CODES.NOT_FOUND, 'User not found');
const conflict = (message: string) => new HttpError(409, ERROR_CODES.CONFLICT, message);

export function listUsers(): Promise<User[]> {
  return db.select().from(users).orderBy(asc(users.username));
}

async function lockUser(tx: Tx, id: string): Promise<User> {
  const [user] = await tx.select().from(users).where(eq(users.id, id)).for('update');
  if (!user) throw notFound();
  return user;
}

/**
 * Throws if `target` is the only active admin. Admin-affecting changes are serialised
 * with a transaction-scoped advisory lock, so two admins removing each other at the same
 * moment can't both succeed, and no row-lock ordering can deadlock.
 */
async function assertNotLastActiveAdmin(tx: Tx, target: User): Promise<void> {
  if (target.role !== 'admin' || !target.isActive) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('users.last-admin-guard'))`);
  const [row] = await tx
    .select({ count: count() })
    .from(users)
    .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  if ((row?.count ?? 0) <= 1) {
    throw conflict('At least one active admin is required');
  }
}

function assertNotSelf(ctx: AuditContext, id: string, message: string): void {
  if (ctx.actorUserId === id) throw conflict(message);
}

export async function createUser(
  input: CreateUserRequest,
  ctx: AuditContext,
): Promise<UserWithTemporaryPassword> {
  const { username, displayName, role } = createUserRequestSchema.parse(input);
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  try {
    const user = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({ username, displayName, role, passwordHash, mustChangePassword: true })
        .returning();
      if (!created) throw new Error('Insert returned no row');
      await writeAudit(tx, {
        ...ctx,
        action: 'user.created',
        entityType: 'user',
        entityId: created.id,
        details: { username, displayName, role },
      });
      return created;
    });
    return { user, temporaryPassword };
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(`Username "${username}" is already taken`);
    throw err;
  }
}

export function updateUser(id: string, input: UpdateUserRequest, ctx: AuditContext): Promise<User> {
  return db.transaction(async (tx) => {
    const before = await lockUser(tx, id);

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (input.displayName !== undefined && input.displayName !== before.displayName) {
      changes.displayName = { from: before.displayName, to: input.displayName };
    }
    if (input.role !== undefined && input.role !== before.role) {
      if (input.role !== 'admin') await assertNotLastActiveAdmin(tx, before);
      changes.role = { from: before.role, to: input.role };
    }
    if (Object.keys(changes).length === 0) return before;

    const [updated] = await tx
      .update(users)
      .set({ displayName: input.displayName, role: input.role })
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw notFound();

    await writeAudit(tx, {
      ...ctx,
      action: 'user.updated',
      entityType: 'user',
      entityId: id,
      details: { changes },
    });
    return updated;
  });
}

/**
 * Issues a new temporary password, forces a change on next login, clears any lockout
 * and signs the user out everywhere.
 */
export async function resetUserPassword(
  id: string,
  ctx: AuditContext,
): Promise<UserWithTemporaryPassword> {
  assertNotSelf(ctx, id, 'Use "change password" to change your own password');
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const user = await db.transaction(async (tx) => {
    await lockUser(tx, id);
    const [updated] = await tx
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      })
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw notFound();

    await revokeUserSessions(id, {}, tx);
    await writeAudit(tx, {
      ...ctx,
      action: 'user.password_reset',
      entityType: 'user',
      entityId: id,
    });
    return updated;
  });

  return { user, temporaryPassword };
}

export function setUserActive(id: string, active: boolean, ctx: AuditContext): Promise<User> {
  if (!active) assertNotSelf(ctx, id, 'You cannot deactivate your own account');

  return db.transaction(async (tx) => {
    const before = await lockUser(tx, id);
    if (before.isActive === active) return before;
    if (!active) await assertNotLastActiveAdmin(tx, before);

    const [updated] = await tx
      .update(users)
      .set({ isActive: active })
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw notFound();

    if (!active) await revokeUserSessions(id, {}, tx);
    await writeAudit(tx, {
      ...ctx,
      action: active ? 'user.reactivated' : 'user.deactivated',
      entityType: 'user',
      entityId: id,
    });
    return updated;
  });
}

export function unlockUser(id: string, ctx: AuditContext): Promise<User> {
  return db.transaction(async (tx) => {
    await lockUser(tx, id);
    const [updated] = await tx
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, id))
      .returning();
    if (!updated) throw notFound();

    await writeAudit(tx, { ...ctx, action: 'user.unlocked', entityType: 'user', entityId: id });
    return updated;
  });
}
