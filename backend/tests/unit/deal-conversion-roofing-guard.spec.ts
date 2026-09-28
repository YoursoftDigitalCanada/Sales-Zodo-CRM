const leadFindFirst = jest.fn();
const transaction = jest.fn();
const roofingGuard = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findFirst: leadFindFirst },
    employee: { findMany: jest.fn() },
    $transaction: transaction,
  },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: jest.fn(), emit: jest.fn() },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: jest.fn() },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: roofingGuard,
}));

import { DealConversionService } from '../../src/modules/leads/deal-conversion.service';

function dealWonEvent(tenantId: string) {
  return {
    tenantId,
    dealId: 'deal-1',
    projectId: 'deal-1',
    leadId: 'lead-1',
    leadName: 'Ava Chen',
    total: 5000,
  } as any;
}

describe('legacy deal conversion tenant roofing guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    leadFindFirst.mockResolvedValue(null);
  });

  it('does not read or mutate lead data for a Sales CRM tenant', async () => {
    roofingGuard.mockResolvedValue(false);
    const service = new DealConversionService();

    await (service as any).handleDealWon(dealWonEvent('tenant-sales'));

    expect(roofingGuard).toHaveBeenCalledWith('tenant-sales');
    expect(leadFindFirst).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('evaluates each event tenant independently and scopes enabled-tenant lookup', async () => {
    roofingGuard.mockImplementation(async (tenantId: string) => tenantId === 'tenant-roof');
    const service = new DealConversionService();

    await (service as any).handleDealWon(dealWonEvent('tenant-sales'));
    await (service as any).handleDealWon(dealWonEvent('tenant-roof'));

    expect(roofingGuard).toHaveBeenNthCalledWith(1, 'tenant-sales');
    expect(roofingGuard).toHaveBeenNthCalledWith(2, 'tenant-roof');
    expect(leadFindFirst).toHaveBeenCalledTimes(1);
    expect(leadFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'lead-1', tenantId: 'tenant-roof' },
    }));
    expect(transaction).not.toHaveBeenCalled();
  });
});
