import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test_secret_value_that_is_long_enough_for_signing_0123456789',
      JWT_REFRESH_SECRET: 'test_refresh_secret_value_long_enough_9876543210',
      DATABASE_URL:
        process.env['TEST_DATABASE_URL'] ??
        'postgresql://traceback:traceback_dev_pw@127.0.0.1:5433/traceback_test',
      STORAGE_DRIVER: 'local',
      EMAIL_DRIVER: 'log',
      UPLOAD_DIR: './test-uploads',
      // Tests exercise auth and write paths aggressively; the limiter must not
      // turn a valid suite into a 429 failure.
      RATE_LIMIT_GENERAL: '100000',
      RATE_LIMIT_AUTH: '5000',
      RATE_LIMIT_WRITE: '50000',
      BCRYPT_ROUNDS: '10',
      LOG_LEVEL: 'silent',
      MATCH_THRESHOLD: '40',
    },
    testTimeout: 20000,
    hookTimeout: 60000,
    pool: 'forks',
    fileParallelism: false,
  },
});
