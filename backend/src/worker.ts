/**
 * Background worker: runs the pollers and schedulers (mailbox sync, scheduled
 * sends, event outbox, automations, crons) without serving HTTP.
 *
 * Use with BACKGROUND_JOBS=none on the web process:
 *   web:    BACKGROUND_JOBS=none npm start
 *   worker: npm run start:worker
 * Run exactly one worker; the web process can be scaled on its own.
 */
process.env.BACKGROUND_JOBS = 'all';

import { connectDatabase, disconnectDatabase } from './config/database';
import { closeRedisConnection } from './config/redis';
import { logger } from './common/utils/logger';
import { domainEventOutbox } from './common/events/domain-event-outbox.service';
import { registerEventHandlers, startBackgroundJobs, stopBackgroundJobs } from './background-jobs';
// Registers the write hooks that publish live change signals and clear the auth cache.
import './common/realtime/live-events';

async function startWorker(): Promise<void> {
  await connectDatabase();
  await domainEventOutbox.assertReady();
  registerEventHandlers();
  startBackgroundJobs();
  logger.info('🛠️  Background worker started');

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received. Stopping background worker...`);
    stopBackgroundJobs();
    const force = setTimeout(() => process.exit(1), 30000);
    force.unref();
    try {
      await disconnectDatabase();
      await closeRedisConnection();
      process.exit(0);
    } catch (error) {
      logger.error('Error during worker shutdown', { error });
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

startWorker().catch((error) => {
  logger.error('Background worker failed to start', { error });
  process.exit(1);
});
