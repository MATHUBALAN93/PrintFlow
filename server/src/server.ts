import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { startRetentionScheduler } from './jobs/retentionScheduler';

const app = createApp();
const retentionTimer = startRetentionScheduler();

const server = app.listen(env.PORT, () => {
  console.log(`PrintFlow server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

async function shutdown(signal: string) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  if (retentionTimer) {
    clearInterval(retentionTimer);
  }
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
