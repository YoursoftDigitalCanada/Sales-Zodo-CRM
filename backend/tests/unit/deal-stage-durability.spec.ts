const handlers: Record<string, Array<{ run: (event: any) => Promise<void> | void; key?: string }>> = {};
const mockProjectStage = jest.fn();
const mockProjectWon = jest.fn();
const mockLegacyGuard = jest.fn();
const mockNotificationCreate = jest.fn();
const mockCalendarCreate = jest.fn();
const mockLifecycleReinforce = jest.fn();
const mockActivityLog = jest.fn();
const mockDb = {
  client: { findUnique: jest.fn() },
  employee: { findMany: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: {
    on: jest.fn((event: string, run: (payload: any) => Promise<void> | void, key?: string) => {
      handlers[event] = handlers[event] || [];
      handlers[event].push({ run, key });
    }),
    emit: jest.fn(),
  },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../src/modules/projects/projects.service', () => ({
  projectsService: { processDealStageChange: mockProjectStage, processDealWon: mockProjectWon },
}));
jest.mock('../../src/modules/quotes/quotes.service', () => ({ quotesService: {} }));
jest.mock('../../src/modules/invoices/invoices.service', () => ({ invoicesService: {} }));
jest.mock('../../src/modules/leads/leads.service', () => ({ leadsService: {} }));
jest.mock('../../src/modules/files/files.service', () => ({ filesService: {} }));
jest.mock('../../src/modules/analytics/analytics.service', () => ({ analyticsService: {} }));
jest.mock('../../src/modules/analytics/analytics.repository', () => ({ analyticsRepository: {} }));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({ tenantMailerService: {} }));
jest.mock('../../src/common/services/sms.service', () => ({ smsService: {} }));
jest.mock('../../src/modules/communication-logs/communication-log.service', () => ({ communicationLogService: {} }));
jest.mock('../../src/modules/automation/sales-automation.service', () => ({
  salesAutomationService: { initialize: jest.fn(), stopScheduler: jest.fn() },
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: mockLegacyGuard,
  isLegacyRoofingDeploymentEnabled: jest.fn(() => false),
}));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  automationIdempotencyService: {
    buildKey: jest.fn((...parts: string[]) => parts.join(':')),
    runOnce: jest.fn(async (_tenantId: string, _key: string, _meta: unknown, action: () => Promise<unknown>) => ({
      executed: true, result: await action(),
    })),
  },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: mockNotificationCreate, sendPushNotification: jest.fn() },
}));
jest.mock('../../src/modules/calendar/calendar.service', () => ({
  calendarService: { create: mockCalendarCreate },
}));
jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: { reinforceEngagement: mockLifecycleReinforce },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: mockActivityLog },
}));

import { AutomationService } from '../../src/modules/automation/automation.service';

describe('durable Deal stage registration and legacy finance gates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(handlers).forEach((event) => delete handlers[event]);
    mockLegacyGuard.mockResolvedValue(false);
    mockDb.client.findUnique.mockResolvedValue({ clientName: 'Acme' });
    mockDb.employee.findMany.mockResolvedValue([{ userId: 'admin-1' }]);
    mockNotificationCreate.mockResolvedValue({ id: 'notification-1' });
    mockCalendarCreate.mockResolvedValue({ id: 'calendar-1' });
    mockLifecycleReinforce.mockResolvedValue(undefined);
  });

  it('registers one stable-key handler for each durable Deal workflow event', async () => {
    const service = new AutomationService();
    jest.spyOn(service as any, 'registerBuiltInNotifications').mockImplementation(() => undefined);
    jest.spyOn(service as any, 'registerNewEventHandlers').mockImplementation(() => undefined);
    jest.spyOn(service as any, 'activateHooks').mockImplementation(() => undefined);
    jest.spyOn(service as any, 'startCustomerRenewalMonitor').mockImplementation(() => undefined);

    service.initialize();
    service.initialize();

    expect(handlers['deal.stageChanged']).toHaveLength(1);
    expect(handlers['deal.stageChanged'][0].key).toBe('projects.deal-stage-workflow');
    expect(handlers['deal.won']).toHaveLength(1);
    expect(handlers['deal.won'][0].key).toBe('projects.deal-won-stage-workflow');
    const stage = { tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', newStageName: 'Won' };
    await handlers['deal.stageChanged'][0].run(stage);
    await handlers['deal.won'][0].run(stage);
    expect(mockProjectStage).toHaveBeenCalledWith(stage);
    expect(mockProjectWon).toHaveBeenCalledWith(stage);
  });

  it('skips legacy payment and expense effects for Sales CRM tenants', async () => {
    const service = new AutomationService();
    (service as any).registerNewEventHandlers();
    await handlers['payment.received'][0].run({ tenantId: 'tenant-sales', invoiceId: 'invoice-1', invoiceNumber: 'INV-1', clientId: 'client-1' });
    await handlers['expense.created'][0].run({ tenantId: 'tenant-sales', expenseId: 'expense-1', amount: 100 });

    expect(mockLegacyGuard).toHaveBeenCalledWith('tenant-sales');
    expect(handlers['payment.received'][0].key).toBe('legacy-automation.payment-received');
    expect(handlers['expense.created'][0].key).toBe('legacy-automation.expense-created');
    expect(mockDb.client.findUnique).not.toHaveBeenCalled();
    expect(mockDb.employee.findMany).not.toHaveBeenCalled();
    expect(mockLifecycleReinforce).not.toHaveBeenCalled();
    expect(mockCalendarCreate).not.toHaveBeenCalled();
    expect(mockNotificationCreate).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalled();
  });

  it('retains legacy finance handling for explicitly enabled roofing tenants', async () => {
    mockLegacyGuard.mockResolvedValue(true);
    const service = new AutomationService();
    (service as any).registerNewEventHandlers();
    await handlers['payment.received'][0].run({
      tenantId: 'tenant-roof', invoiceId: 'invoice-1', invoiceNumber: 'INV-1', clientId: 'client-1', amount: 100,
    });
    await handlers['expense.created'][0].run({ tenantId: 'tenant-roof', expenseId: 'expense-1', amount: 100 });

    expect(mockDb.client.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'client-1', tenantId: 'tenant-roof' },
    }));
    expect(mockLifecycleReinforce).toHaveBeenCalledWith('client-1', 'tenant-roof');
    expect(mockCalendarCreate).toHaveBeenCalled();
    expect(mockNotificationCreate).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-roof' }));
  });
});
