const mockIdempotencyKeys = new Map<string, any>();
let mockActiveRules: any[] = [];
let mockRunSequence = 0;

const mockDb = {
  salesAutomationRule: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
  },
  salesAutomationRun: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  automationIdempotencyKey: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  tenant: { findUnique: jest.fn() },
  project: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  notification: { findFirst: jest.fn() },
  invoice: { findFirst: jest.fn() },
  task: { findFirst: jest.fn(), create: jest.fn() },
  lead: { findFirst: jest.fn(), update: jest.fn() },
  salesReminderSchedule: {
    findFirst: jest.fn(),
    upsert: jest.fn(),
    updateMany: jest.fn(),
  },
};

const mockNotificationCreate = jest.fn();
const mockScoreLead = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: jest.fn(), emit: jest.fn() },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: mockNotificationCreate },
}));
jest.mock('../../src/modules/accounting-engine', () => ({
  bookkeepingService: {
    syncInvoicePayment: jest.fn(),
    syncExpense: jest.fn(),
    createInvoicePaymentReversal: jest.fn(),
    voidSourceTransaction: jest.fn(),
  },
}));
jest.mock('../../src/modules/invoices/invoices.service', () => ({ invoicesService: {} }));
jest.mock('../../src/modules/proposals/proposals.service', () => ({ proposalsService: {} }));
jest.mock('../../src/modules/contracts/contracts.service', () => ({ contractsService: {} }));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({ tenantMailerService: {} }));
jest.mock('../../src/modules/leads/lead-automation.service', () => ({
  leadAutomationService: { scoreAndSave: mockScoreLead },
}));
jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: { progressTo: jest.fn() },
}));

import { salesAutomationService } from '../../src/modules/automation/sales-automation.service';
import { automationOrchestratorService } from '../../src/modules/automation/automation-orchestrator.service';

describe('SalesAutomation durability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIdempotencyKeys.clear();
    mockRunSequence = 0;
    mockActiveRules = [];

    mockDb.tenant.findUnique.mockImplementation(({ where }) => Promise.resolve(
      where.id === 'missing-tenant' ? null : { id: where.id, settings: {} },
    ));
    mockDb.invoice.findFirst.mockResolvedValue({ id: 'invoice-1', tenantId: 'tenant-1', status: 'SENT', amountDue: 100 });
    mockDb.salesAutomationRule.findFirst.mockResolvedValue({ id: 'seeded-rule' });
    mockDb.salesAutomationRule.findMany.mockImplementation(() => Promise.resolve(mockActiveRules));
    mockDb.salesAutomationRun.findFirst.mockResolvedValue(null);
    mockDb.salesAutomationRun.create.mockImplementation(({ data }) => Promise.resolve({ id: `run-${++mockRunSequence}`, ...data }));
    mockDb.salesAutomationRun.update.mockImplementation(({ data }) => Promise.resolve(data));
    mockDb.notification.findFirst.mockResolvedValue(null);
    mockDb.task.findFirst.mockResolvedValue(null);
    mockDb.task.create.mockImplementation(({ data }) => Promise.resolve({ id: 'task-1', ...data }));
    mockDb.salesReminderSchedule.findFirst.mockResolvedValue(null);
    mockDb.salesReminderSchedule.upsert.mockImplementation(({ create, update }) => Promise.resolve({ id: 'reminder-1', ...create, ...update }));
    mockDb.salesReminderSchedule.updateMany.mockResolvedValue({ count: 1 });

    mockDb.automationIdempotencyKey.findFirst.mockImplementation(({ where }) => {
      if (!where.tenantId || !where.key) return Promise.resolve(null);
      return Promise.resolve(mockIdempotencyKeys.get(`${where.tenantId}:${where.key}`) || null);
    });
    mockDb.automationIdempotencyKey.create.mockImplementation(({ data }) => {
      const mapKey = `${data.tenantId}:${data.key}`;
      if (mockIdempotencyKeys.has(mapKey)) {
        return Promise.reject(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
      }
      const row = { id: mapKey, retryCount: 0, createdAt: new Date(), updatedAt: new Date(), ...data };
      mockIdempotencyKeys.set(mapKey, row);
      return Promise.resolve(row);
    });
    mockDb.automationIdempotencyKey.update.mockImplementation(({ where, data }) => {
      const identity = where.tenantId_key;
      const mapKey = `${identity.tenantId}:${identity.key}`;
      const row = { ...(mockIdempotencyKeys.get(mapKey) || {}), ...data, updatedAt: new Date() };
      mockIdempotencyKeys.set(mapKey, row);
      return Promise.resolve(row);
    });
    mockDb.automationIdempotencyKey.updateMany.mockResolvedValue({ count: 1 });
  });

  it('runs only the actions selected by a saved rule', async () => {
    mockActiveRules = [{ id: 'rule-task-only', conditions: {}, actions: ['create_followup_task'], runOncePerEntity: false }];

    await salesAutomationService.executeTrigger('lead.created', 'Lead', 'lead-1', {
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      leadName: 'Focused Lead',
      ownerId: 'employee-1',
      ownerUserId: 'user-1',
      email: 'lead@example.com',
    });

    expect(mockDb.task.create).toHaveBeenCalledTimes(1);
    expect(mockNotificationCreate).not.toHaveBeenCalled();
    expect(mockScoreLead).not.toHaveBeenCalled();
    expect(mockDb.lead.findFirst).not.toHaveBeenCalled();
  });

  it('keeps repeated immutable event side effects idempotent', async () => {
    mockActiveRules = [{ id: 'rule-followup', conditions: {}, actions: ['create_followup_task', 'notify_owner'], runOncePerEntity: false }];
    const event = {
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      leadName: 'Repeated Lead',
      ownerId: 'employee-1',
      ownerUserId: 'user-1',
    };

    await salesAutomationService.executeTrigger('lead.created', 'Lead', 'lead-1', event);
    await salesAutomationService.executeTrigger('lead.created', 'Lead', 'lead-1', event);

    expect(mockDb.task.create).toHaveBeenCalledTimes(1);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
  });

  it('allows reminders to be cancelled and rescheduled repeatedly', async () => {
    const firstDate = new Date('2026-10-01T09:00:00.000Z');
    const secondDate = new Date('2026-10-03T09:00:00.000Z');

    await salesAutomationService.scheduleReminder('tenant-1', 'Invoice', 'invoice-1', 'invoice.due.today', firstDate, 'EMAIL', { version: 1 });
    await salesAutomationService.cancelEntityReminders('tenant-1', 'Invoice', 'invoice-1');
    await salesAutomationService.scheduleReminder('tenant-1', 'Invoice', 'invoice-1', 'invoice.due.today', secondDate, 'EMAIL', { version: 2 });
    await salesAutomationService.cancelEntityReminders('tenant-1', 'Invoice', 'invoice-1');

    expect(mockDb.salesReminderSchedule.upsert).toHaveBeenCalledTimes(2);
    expect(mockDb.salesReminderSchedule.upsert).toHaveBeenLastCalledWith(expect.objectContaining({
      update: expect.objectContaining({ scheduledFor: secondDate, payload: { version: 2 }, status: 'SCHEDULED' }),
    }));
    expect(mockDb.salesReminderSchedule.updateMany).toHaveBeenCalledTimes(2);
    expect(mockDb.automationIdempotencyKey.create).not.toHaveBeenCalled();
  });

  it('isolates missing tenants and disabled action modules', async () => {
    mockActiveRules = [{ id: 'rule-task', conditions: {}, actions: ['create_followup_task'], runOncePerEntity: false }];

    await salesAutomationService.executeTrigger('lead.created', 'Lead', 'lead-1', {
      tenantId: 'missing-tenant',
      leadId: 'lead-1',
    });
    expect(mockDb.salesAutomationRule.findMany).not.toHaveBeenCalled();

    mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', settings: { enabledModules: ['automation'] } });
    await salesAutomationService.executeTrigger('lead.created', 'Lead', 'lead-1', {
      tenantId: 'tenant-1',
      leadId: 'lead-1',
      leadName: 'Module Isolated',
    });

    expect(mockDb.task.create).not.toHaveBeenCalled();
    expect(mockDb.salesAutomationRun.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'SKIPPED', output: expect.objectContaining({ reason: 'module_disabled', module: 'tasks' }) }),
    }));
  });

  it('resolves action module names through tenant module aliases and core modules', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 'tenant-1',
      settings: { enabledModules: ['automation', 'letterbox', 'files', 'finance', 'projects'] },
    });
    const emailEffect = jest.fn().mockResolvedValue({ id: 'email-1' });
    const documentEffect = jest.fn().mockResolvedValue({ id: 'file-1' });
    const notificationEffect = jest.fn().mockResolvedValue({ id: 'notification-1' });
    const dealEffect = jest.fn().mockResolvedValue({ id: 'deal-1' });

    await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'proposal.sent', entityType: 'Proposal', entityId: 'proposal-1', actionType: 'email', module: 'emails',
    }, emailEffect);
    await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'proposal.sent', entityType: 'Proposal', entityId: 'proposal-1', actionType: 'document', module: 'documents',
    }, documentEffect);
    await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'proposal.sent', entityType: 'Proposal', entityId: 'proposal-1', actionType: 'notification', module: 'notifications',
    }, notificationEffect);
    await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'proposal.sent', entityType: 'Proposal', entityId: 'proposal-1', actionType: 'deal-stage', module: 'deals',
    }, dealEffect);

    expect(emailEffect).toHaveBeenCalledTimes(1);
    expect(documentEffect).toHaveBeenCalledTimes(1);
    expect(notificationEffect).toHaveBeenCalledTimes(1);
    expect(dealEffect).toHaveBeenCalledTimes(1);
  });

  it('does not enable optional automation when tenant module settings are missing', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', settings: {} });
    const roofingEffect = jest.fn();
    const salesEffect = jest.fn().mockResolvedValue({ id: 'task-1' });

    const roofing = await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'lead.created', entityType: 'Lead', entityId: 'lead-1',
      actionType: 'inspection', module: 'roofing-automation',
    }, roofingEffect);
    const sales = await automationOrchestratorService.runSideEffect({
      tenantId: 'tenant-1', eventName: 'lead.created', entityType: 'Lead', entityId: 'lead-1',
      actionType: 'followup', module: 'tasks',
    }, salesEffect);

    expect(roofing).toEqual({ executed: false, skippedReason: 'module_disabled' });
    expect(roofingEffect).not.toHaveBeenCalled();
    expect(salesEffect).toHaveBeenCalledTimes(1);
    expect(sales.executed).toBe(true);
  });

  function setUpOnboardingRows() {
    const tasks: any[] = [];
    const reminders: any[] = [];
    mockDb.project.findFirst.mockImplementation(({ where }) => Promise.resolve(
      where.tenantId === 'tenant-1' && where.id === 'deal-1'
        ? { id: 'deal-1', clientId: 'client-1', name: 'Acme', dealOwnerId: 'employee-1' }
        : null,
    ));
    mockDb.client.findFirst.mockImplementation(({ where }) => Promise.resolve(
      where.tenantId === 'tenant-1' && where.id === 'client-1'
        ? { id: 'client-1', clientName: 'Acme', assignedOwnerId: 'employee-1', assignedOwner: { userId: 'user-1' } }
        : null,
    ));
    mockDb.task.findFirst.mockImplementation(({ where }) => Promise.resolve(tasks.find((task) =>
      task.tenantId === where.tenantId && task.referenceDoctype === where.referenceDoctype && task.referenceDocname === where.referenceDocname,
    ) || null));
    mockDb.task.create.mockImplementation(({ data }) => {
      const task = { id: `task-${tasks.length + 1}`, ...data };
      tasks.push(task);
      return Promise.resolve(task);
    });
    mockDb.salesReminderSchedule.findFirst.mockImplementation(({ where }) => Promise.resolve(reminders.find((reminder) =>
      reminder.tenantId === where.tenantId && reminder.entityType === where.entityType && reminder.entityId === where.entityId
        && reminder.reminderType === where.reminderType && reminder.channel === where.channel,
    ) || null));
    mockDb.salesReminderSchedule.upsert.mockImplementation(({ create, update }) => {
      const existing = reminders.find((reminder) =>
        reminder.tenantId === create.tenantId && reminder.entityType === create.entityType && reminder.entityId === create.entityId
          && reminder.reminderType === create.reminderType && reminder.channel === create.channel,
      );
      if (existing) {
        Object.assign(existing, update);
        return Promise.resolve(existing);
      }
      const reminder = { id: `reminder-${reminders.length + 1}`, ...create };
      reminders.push(reminder);
      return Promise.resolve(reminder);
    });
    return { tasks, reminders };
  }

  const onboardingEvent = {
    tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', ownerUserId: 'user-1',
  };

  it('repairs failure after task creation without creating another task or reminder', async () => {
    const { tasks, reminders } = setUpOnboardingRows();
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    mockDb.salesReminderSchedule.upsert.mockRejectedValueOnce(new Error('reminder write failed'));

    await expect(salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true))
      .rejects.toThrow('Sales CRM automation rule(s) failed');
    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(0);
    expect(mockNotificationCreate).not.toHaveBeenCalled();
    expect(mockIdempotencyKeys.get('tenant-1:tenant-1:onboarding.started:Customer:client-1:onboarding-task')?.status).toBe('COMPLETED');
    expect(mockIdempotencyKeys.get('tenant-1:tenant-1:onboarding.started:Customer:client-1:onboarding-followup-reminder')?.status).toBe('FAILED');

    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);
    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);

    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);
    expect(mockDb.salesReminderSchedule.upsert).toHaveBeenCalledTimes(2);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
    const { domainEventOutbox } = require('../../src/common/events/domain-event-outbox.service');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'onboarding.started', expect.objectContaining({
      tenantId: 'tenant-1', clientId: 'client-1', customerId: 'client-1',
    }), { entityType: 'Customer', entityId: 'client-1', dedupeKey: 'onboarding.started:client-1' });
  });

  it('retries the durable onboarding handoff without duplicating completed effects', async () => {
    const { tasks, reminders } = setUpOnboardingRows();
    const { domainEventOutbox } = require('../../src/common/events/domain-event-outbox.service');
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    domainEventOutbox.enqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true))
      .rejects.toThrow('Sales CRM automation rule(s) failed');
    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);

    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);
    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(2);
  });

  it('does not reactivate an existing reminder after a later effect fails', async () => {
    const { tasks, reminders } = setUpOnboardingRows();
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    mockNotificationCreate.mockRejectedValueOnce(new Error('notification write failed')).mockResolvedValue({ id: 'notification-1' });

    await expect(salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true))
      .rejects.toThrow('Sales CRM automation rule(s) failed');
    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);
    reminders[0].status = 'CANCELLED';

    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);

    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);
    expect(reminders[0].status).toBe('CANCELLED');
    expect(mockDb.salesReminderSchedule.upsert).toHaveBeenCalledTimes(1);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(2);
  });

  it('recovers a notification that persisted before its create call errored', async () => {
    const { tasks, reminders } = setUpOnboardingRows();
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    let persistedNotification: any = null;
    mockDb.notification.findFirst.mockImplementation(({ where }) => Promise.resolve(
      persistedNotification?.tenantId === where.tenantId && persistedNotification?.userId === where.userId
        && persistedNotification?.actionUrl === where.actionUrl ? persistedNotification : null,
    ));
    mockNotificationCreate.mockImplementationOnce((data) => {
      persistedNotification = { id: 'notification-1', ...data };
      return Promise.reject(new Error('notification response lost'));
    });

    await expect(salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true))
      .rejects.toThrow('Sales CRM automation rule(s) failed');
    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);

    expect(tasks).toHaveLength(1);
    expect(reminders).toHaveLength(1);
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
    expect(mockNotificationCreate).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', userId: 'user-1', metadata: expect.objectContaining({ automation: true }),
    }));
  });

  it('rejects a cross-tenant customer before any onboarding side effect', async () => {
    setUpOnboardingRows();
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    mockDb.client.findFirst.mockResolvedValue(null);

    await expect(salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true))
      .rejects.toThrow('Sales CRM automation rule(s) failed');

    expect(mockDb.client.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', id: 'client-1' } }));
    expect(mockDb.task.create).not.toHaveBeenCalled();
    expect(mockDb.salesReminderSchedule.upsert).not.toHaveBeenCalled();
    expect(mockNotificationCreate).not.toHaveBeenCalled();
    expect(mockIdempotencyKeys.size).toBe(0);
  });

  it('keeps the task-module gate over the whole onboarding path', async () => {
    setUpOnboardingRows();
    mockActiveRules = [{ id: 'onboarding-rule', conditions: {}, actions: ['start_customer_onboarding'], runOncePerEntity: false }];
    mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', settings: { enabledModules: ['automation'] } });

    await salesAutomationService.executeTrigger('deal.won', 'Deal', 'deal-1', onboardingEvent, true);

    const { clientLifecycleService } = require('../../src/common/services/client-lifecycle.service');
    expect(clientLifecycleService.progressTo).not.toHaveBeenCalled();
    expect(mockDb.task.create).not.toHaveBeenCalled();
    expect(mockDb.salesReminderSchedule.upsert).not.toHaveBeenCalled();
    expect(mockNotificationCreate).not.toHaveBeenCalled();
  });
});
