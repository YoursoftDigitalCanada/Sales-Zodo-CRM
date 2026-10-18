import { app } from './app';
import { config } from './config';
import { connectDatabase, disconnectDatabase } from './config/database';
import { closeRedisConnection } from './config/redis';
import { logger } from './common/utils/logger';
import { imapPoller } from './common/services/imap-poller.service';
import { emailScheduler } from './common/services/email-scheduler.service';
import { permissionSyncService } from './common/services/permission-sync.service';
import { invoiceReminderService } from './modules/invoices/invoice-reminder.service';
import { automationService } from './modules/automation/automation.service';
import { leadSourceSyncScheduler } from './modules/lead-sources/lead-source-sync.scheduler';
import { billingService } from './modules/billing/billing.service';
import { engagementService } from './modules/engagement/engagement.service';
import { salesAIService } from './modules/sales-ai/sales-ai.service';
import { lifecycleCronService } from './common/services/lifecycle-cron.service';
import { adminAuthService } from './modules/super-admin/admin-auth.service';
import { domainEventOutbox } from './common/events/domain-event-outbox.service';
import { contractsService } from './modules/contracts/contracts.service';

// ============================================================================
// SERVER STARTUP
// ============================================================================

async function startServer(): Promise<void> {
  try {
    // Connect to database
    await connectDatabase();
    await domainEventOutbox.assertReady();
    await adminAuthService.seedSuperAdmin();
    await permissionSyncService.sync();

    // Register event handlers and start database-backed workers only after the
    // database is available. Importing the Express app must remain side-effect free.
    automationService.initialize();
    contractsService.initializeSigningHandlers();
    billingService.initializeProposalAcceptedHandler();
    engagementService.initializeAutomation();
    salesAIService.initializeAutomation();
    domainEventOutbox.start();
    lifecycleCronService.start();
    leadSourceSyncScheduler.start();

    // Start HTTP server
    const server = app.listen(config.app.port, () => {
      logger.info(`🚀 Server started successfully`, {
        port: config.app.port,
        environment: config.app.env,
        apiVersion: config.app.apiVersion,
        nodeVersion: process.version,
      });

      if (!config.app.isProduction) {
        logger.info(`📚 API Documentation: http://localhost:${config.app.port}/api-docs`);
        logger.info(`❤️  Health Check: http://localhost:${config.app.port}/health`);
      }

      // Start IMAP poller (check for incoming emails every 2 minutes)
      imapPoller.start(2 * 60 * 1000);
      emailScheduler.start(60 * 1000);
      // SalesAutomation owns invoice reminder scheduling and atomic delivery.
      // Keep the legacy polling engine opt-in for older deployments only.
      if (process.env.ENABLE_LEGACY_INVOICE_REMINDERS === 'true') {
        invoiceReminderService.start();
      }
    });

    // ========================================================================
    // GRACEFUL SHUTDOWN
    // ========================================================================

    const gracefulShutdown = async (signal: string): Promise<void> => {
      logger.info(`${signal} received. Starting graceful shutdown...`);

      // Stop IMAP poller
      imapPoller.stop();
      emailScheduler.stop();
      invoiceReminderService.stop();
      lifecycleCronService.stop();
      leadSourceSyncScheduler.stop();
      automationService.stop();
      domainEventOutbox.stop();

      // Stop accepting new connections
      server.close(async () => {
        logger.info('HTTP server closed');

        try {
          // Close database connection
          await disconnectDatabase();
          logger.info('Database connection closed');

          // Close Redis connection
          await closeRedisConnection();
          logger.info('Redis connection closed');

          logger.info('Graceful shutdown completed');
          process.exit(0);
        } catch (error) {
          logger.error('Error during graceful shutdown', { error });
          process.exit(1);
        }
      });

      // Force shutdown after timeout
      setTimeout(() => {
        logger.error('Forced shutdown due to timeout');
        process.exit(1);
      }, 30000); // 30 seconds timeout
    };

    // Listen for shutdown signals
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    // ========================================================================
    // UNHANDLED ERRORS
    // ========================================================================

    process.on('unhandledRejection', (reason: Error) => {
      logger.error('Unhandled Promise Rejection', {
        error: reason.message,
        stack: reason.stack,
      });
    });

    process.on('uncaughtException', (error: Error) => {
      logger.error('Uncaught Exception', {
        error: error.message,
        stack: error.stack,
      });

      // Exit with failure - let process manager restart
      process.exit(1);
    });

  } catch (error) {
    logger.error('Failed to start server', { error });
    process.exit(1);
  }
}

// Start the server
startServer();
