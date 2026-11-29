import { existsSync } from 'node:fs';
import { z } from 'zod';

// Tests inject their own environment (see vitest.config.ts) and must never pick up the dev .env.
if (!process.env.VITEST && existsSync('.env')) {
  process.loadEnvFile('.env');
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  APP_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  COOKIE_SECURE: z.stringbool().optional(),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(8),
  LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().positive().default(15),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
  process.exit(1);
}

const env = parsed.data;

export const config = {
  ...env,
  isProduction: env.NODE_ENV === 'production',
  cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  sessionTtlMs: env.SESSION_TTL_HOURS * 60 * 60 * 1000,
  lockoutMs: env.LOGIN_LOCKOUT_MINUTES * 60 * 1000,
};

export type Config = typeof config;
