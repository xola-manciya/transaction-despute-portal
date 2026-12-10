import { buildApp } from './app.js';
import { config } from './shared/config.js';

// N-04: Exit on unhandled rejection so the process restarter (ECS, PM2, Docker)
// can spin up a clean replica rather than leaving a corrupted-state process alive.
// Registered once here (not inside buildApp) so test suites that call buildApp
// multiple times do not accumulate duplicate listeners.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection — exiting:', reason);
  process.exit(1);
});

const start = async () => {
  const app = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'shutdown signal received');
    await app.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  try {
    await app.listen({ port: config.PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

void start();
