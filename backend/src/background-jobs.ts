import { logger } from './common/utils/logger';
import { imapPoller } from './common/services/imap-poller.service';
import { emailScheduler } from './common/services/email-scheduler.service';
import { invoiceReminderService } from './modules/invoices/invoice-reminder.service';
import { invoiceRecurringService } from './modules/invoices/invoice-recurring.service';
import { automationService } from './modules/automation/automation.service';
import { leadSourceSyncScheduler } from './modules/lead-sources/lead-source-sync.scheduler';
import { billingService } from './modules/billing/billing.service';
import { engagementService } from './modules/engagement/engagement.service';
import { salesAIService } from './modules/sales-ai/sales-ai.service';
import { lifecycleCronService } from './common/services/lifecycle-cron.service';
import { domainEventOutbox } from './common/events/domain-event-outbox.service';
import { contractsService } from './modules/contracts/contracts.service';
import { briefingNotifier } from './modules/ai-agent/briefing-notifier';
import { aiRepWorker } from './modules/ai-rep/ai-rep.worker';
import { aiRepService } from './modules/ai-rep/ai-rep.service';

/**
 * BACKGROUND_JOBS=all  (default) — this process also runs the pollers and schedulers,
 *                       exactly as before.
 * BACKGROUND_JOBS=none — web process only: event handlers stay registered (transient
 *                       events fire inside requests), but mailbox polling, scheduled
 *                       sends, the event outbox, automations and crons are left to a
 *                       separate `node dist/worker.js` process so they never compete
 *                       with page requests for CPU or database connections.
 */
export function backgroundJobsEnabled(): boolean {
    return (process.env.BACKGROUND_JOBS || 'all').toLowerCase() !== 'none';
}

/** Event handlers: needed wherever events are emitted or the outbox is drained. */
export function registerEventHandlers(): void {
    automationService.initialize();
    contractsService.initializeSigningHandlers();
    billingService.initializeProposalAcceptedHandler();
    engagementService.initializeAutomation();
    salesAIService.initializeAutomation();
    aiRepService.initializeAutomation();
    if (!backgroundJobsEnabled()) {
        // initialize() also starts the renewal monitor and sales scheduler; the worker owns those.
        automationService.stop();
    }
}

export function startBackgroundJobs(): void {
    if (!backgroundJobsEnabled()) {
        logger.info('Background jobs disabled in this process (BACKGROUND_JOBS=none); run the worker process.');
        return;
    }
    domainEventOutbox.start();
    lifecycleCronService.start();
    leadSourceSyncScheduler.start();
    // Check for incoming emails every 2 minutes.
    imapPoller.start(2 * 60 * 1000);
    emailScheduler.start(60 * 1000);
    briefingNotifier.start();
    aiRepWorker.start();
    // Recurring invoices: hourly timer in this process, no queue.
    invoiceRecurringService.start();
    // SalesAutomation owns invoice reminder scheduling and atomic delivery.
    // Keep the legacy polling engine opt-in for older deployments only.
    if (process.env.ENABLE_LEGACY_INVOICE_REMINDERS === 'true') {
        invoiceReminderService.start();
    }
}

export function stopBackgroundJobs(): void {
    imapPoller.stop();
    emailScheduler.stop();
    briefingNotifier.stop();
    aiRepWorker.stop();
    invoiceReminderService.stop();
    invoiceRecurringService.stop();
    lifecycleCronService.stop();
    leadSourceSyncScheduler.stop();
    automationService.stop();
    domainEventOutbox.stop();
}
