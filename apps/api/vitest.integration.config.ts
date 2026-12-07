import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Integration tests require real PostgreSQL + Redis (run with Docker)
    include: ['src/**/*.integration.test.ts', 'src/**/*.routes.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
