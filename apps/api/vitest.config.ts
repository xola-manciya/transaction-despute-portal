import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.integration.test.ts'],
    poolOptions: {
      forks: {
        // Run test files sequentially to avoid port conflicts in integration tests
        singleFork: false,
      },
    },
  },
});
