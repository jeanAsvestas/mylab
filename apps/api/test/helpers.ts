import type { Role } from '@mylab/shared';
import { sql } from 'drizzle-orm';
import { hashPassword } from '../src/auth/password';
import { createSession, SESSION_COOKIE_NAME } from '../src/auth/sessions';
import { db } from '../src/db/client';
import { type User, users } from '../src/db/schema';

export const TEST_PASSWORD = 'correct horse battery';
export const APP_ORIGIN = 'http://localhost:5173';

let cachedHash: string | undefined;

export async function resetDb(): Promise<void> {
  await db.execute(sql`truncate table audit_log, sessions, users restart identity cascade`);
}

export async function createUser(
  overrides: Partial<{
    username: string;
    role: Role;
    isActive: boolean;
    mustChangePassword: boolean;
  }> = {},
): Promise<User> {
  cachedHash ??= await hashPassword(TEST_PASSWORD);
  const [user] = await db
    .insert(users)
    .values({
      username: overrides.username ?? `user${Math.random().toString(36).slice(2, 10)}`,
      displayName: 'Test User',
      passwordHash: cachedHash,
      role: overrides.role ?? 'user',
      isActive: overrides.isActive ?? true,
      mustChangePassword: overrides.mustChangePassword ?? false,
    })
    .returning();
  if (!user) throw new Error('createUser failed');
  return user;
}

export async function loginAs(user: User): Promise<{ cookie: string; sessionId: string }> {
  const { token, session } = await createSession(user.id);
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, sessionId: session.id };
}
