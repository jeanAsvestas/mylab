import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lt, ne } from 'drizzle-orm';
import { config } from '../config';
import { db, type Executor } from '../db/client';
import { type Session, sessions, type User, users } from '../db/schema';

// Avoid a DB write on every request: only slide the expiry once per minute.
const TOUCH_INTERVAL_MS = 60_000;

export const SESSION_COOKIE_NAME = config.cookieSecure ? '__Host-mylab_sid' : 'mylab_sid';

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CreatedSession {
  token: string;
  session: Session;
}

export async function createSession(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  exec: Executor = db,
): Promise<CreatedSession> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const [session] = await exec
    .insert(sessions)
    .values({
      id: hashSessionToken(token),
      userId,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + config.sessionTtlMs),
      ip: meta.ip ?? null,
      userAgent: meta.userAgent?.slice(0, 500) ?? null,
    })
    .returning();
  if (!session) throw new Error('Failed to create session');
  return { token, session };
}

export interface ValidatedSession {
  session: Session;
  user: User;
  /** True when the expiry was extended and the cookie should be re-issued. */
  refreshed: boolean;
}

export async function validateSession(token: string): Promise<ValidatedSession | null> {
  const now = new Date();
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashSessionToken(token)), gt(sessions.expiresAt, now)))
    .limit(1);

  if (!row) return null;

  if (!row.user.isActive) {
    await revokeSession(row.session.id);
    return null;
  }

  if (now.getTime() - row.session.lastSeenAt.getTime() < TOUCH_INTERVAL_MS) {
    return { ...row, refreshed: false };
  }

  const [session] = await db
    .update(sessions)
    .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + config.sessionTtlMs) })
    .where(eq(sessions.id, row.session.id))
    .returning();

  return session ? { session, user: row.user, refreshed: true } : null;
}

export async function revokeSession(sessionId: string, exec: Executor = db): Promise<void> {
  await exec.delete(sessions).where(eq(sessions.id, sessionId));
}

/** Revokes the session behind a raw cookie token; returns its user id if it existed. */
export async function revokeSessionByToken(token: string): Promise<string | null> {
  const [row] = await db
    .delete(sessions)
    .where(eq(sessions.id, hashSessionToken(token)))
    .returning({ userId: sessions.userId });
  return row?.userId ?? null;
}

/** Revokes every session of a user, optionally keeping the current one. */
export async function revokeUserSessions(
  userId: string,
  options: { exceptSessionId?: string } = {},
  exec: Executor = db,
): Promise<void> {
  const byUser = eq(sessions.userId, userId);
  await exec
    .delete(sessions)
    .where(
      options.exceptSessionId ? and(byUser, ne(sessions.id, options.exceptSessionId)) : byUser,
    );
}

export async function deleteExpiredSessions(): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, new Date()))
    .returning({ id: sessions.id });
  return deleted.length;
}
