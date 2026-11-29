import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './test/test-db-url.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // All test files share one database, so run them one at a time.
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      APP_ORIGINS: 'http://localhost:5173',
      COOKIE_SECURE: 'false',
      SESSION_TTL_HOURS: '8',
      LOGIN_MAX_FAILED_ATTEMPTS: '3',
      LOGIN_LOCKOUT_MINUTES: '15',
    },
  },
});
