/**
 * Creates an admin account (typically the first one).
 *
 *   pnpm seed:admin --username admin --display-name "Administrator"
 *
 * The password is read from SEED_ADMIN_PASSWORD or prompted for (hidden).
 * The account must change its password on first login.
 */
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { displayNameSchema, passwordSchema, usernameSchema } from '@mylab/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { hashPassword } from '../auth/password';
import { db, pool } from '../db/client';
import { users } from '../db/schema';

async function prompt(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden && process.stdin.isTTY) {
    // Echo the prompt but not the typed characters.
    const internal = rl as unknown as { _writeToOutput: (s: string) => void };
    internal._writeToOutput = (s: string) => {
      if (s.includes(question)) process.stdout.write(question);
    };
  }
  try {
    return await rl.question(question);
  } finally {
    rl.close();
    if (hidden) process.stdout.write('\n');
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    // pnpm forwards a literal "--" separator when used as `pnpm seed:admin -- ...`
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      username: { type: 'string' },
      'display-name': { type: 'string' },
    },
  });

  const username = usernameSchema.parse(values.username ?? (await prompt('Username: ')));
  const displayName = displayNameSchema.parse(
    values['display-name'] ?? ((await prompt(`Display name [${username}]: `)) || username),
  );

  let password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) {
    password = await prompt('Password: ', true);
    if ((await prompt('Repeat password: ', true)) !== password) {
      throw new Error('Passwords do not match');
    }
  }
  passwordSchema.parse(password);

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username));
  if (existing) {
    throw new Error(`User "${username}" already exists`);
  }

  const passwordHash = await hashPassword(password);
  const user = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({ username, displayName, passwordHash, role: 'admin', mustChangePassword: true })
      .returning();
    if (!created) throw new Error('Insert failed');
    await writeAudit(tx, {
      action: 'user.created',
      entityType: 'user',
      entityId: created.id,
      details: { username, role: 'admin', via: 'cli' },
    });
    return created;
  });

  console.log(
    `Created admin "${user.username}" (${user.id}). Password change required on first login.`,
  );
}

main()
  .then(() => pool.end())
  .catch(async (err: unknown) => {
    console.error(err instanceof z.ZodError ? z.prettifyError(err) : (err as Error).message);
    await pool.end();
    process.exitCode = 1;
  });
