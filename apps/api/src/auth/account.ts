import { type ChangePasswordRequest, ERROR_CODES } from '@mylab/shared';
import { eq } from 'drizzle-orm';
import { type AuditContext, writeAudit } from '../audit/audit';
import { db } from '../db/client';
import { type User, users } from '../db/schema';
import { HttpError } from '../http/errors';
import { hashPassword, verifyPassword } from './password';
import { revokeUserSessions } from './sessions';

/**
 * Changes the signed-in user's own password, clears the forced-change flag and
 * signs out every other session of that user.
 */
export async function changeOwnPassword(
  user: User,
  currentSessionId: string,
  input: ChangePasswordRequest,
  ctx: AuditContext,
): Promise<User> {
  // 400 rather than 401 so clients don't mistake it for an expired session.
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new HttpError(400, ERROR_CODES.INVALID_CREDENTIALS, 'Current password is incorrect');
  }
  if (input.newPassword.toLowerCase().includes(user.username)) {
    throw new HttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Password must not contain your username',
    );
  }

  const passwordHash = await hashPassword(input.newPassword);

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(users)
      .set({ passwordHash, mustChangePassword: false, passwordChangedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();
    if (!updated) throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'User not found');

    await revokeUserSessions(user.id, { exceptSessionId: currentSessionId }, tx);
    await writeAudit(tx, {
      ...ctx,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: user.id,
      details: { forced: user.mustChangePassword },
    });
    return updated;
  });
}
