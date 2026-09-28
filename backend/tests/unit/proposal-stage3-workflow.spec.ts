const mockEventBus = { on: jest.fn(), emit: jest.fn() };
const mockDb = {
  lead: { findFirst: jest.fn(), updateMany: jest.fn() },
  proposal: { findFirst: jest.fn() },
  folder: { findFirst: jest.fn() },
};
const mockTaskCreate = jest.fn();
const mockNotificationCreate = jest.fn();
const mockFolderCreate = jest.fn();
const mockLegacyEnabled = jest.fn();
const completedKeys = new Set<string>();
const mockIdempotency = {
  buildKey: jest.fn((tenantId, eventName, entityType, entityId, actionType) =>
    [tenantId, eventName, entityType, entityId, actionType].join(':')),
  runOnce: jest.fn(async (_tenantId, key, _meta, effect) => {
    if (completedKeys.has(key)) return { executed: false, skippedReason: 'duplicate' };
    completedKeys.add(key);
    return { executed: true, result: await effect() };
  }),
};

jest.mock('../../src/common/events/event-bus', () => ({ eventBus: mockEventBus }));
jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: mockTaskCreate } }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: mockNotificationCreate } }));
jest.mock('../../src/modules/folders/folders.service', () => ({ foldersService: { create: mockFolderCreate } }));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({ automationIdempotencyService: mockIdempotency }));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({ isLegacyRoofingAutomationEnabled: mockLegacyEnabled }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { Stage3WorkflowService } from '../../src/modules/proposals/stage3-workflow.service';

const event = {
  tenantId: 'QA-20260928-agent4-tenant',
  leadId: 'QA-20260928-agent4-lead',
  leadName: 'QA Agent Four Buyer',
  proposalId: 'QA-20260928-agent4-proposal',
  quoteId: 'QA-20260928-agent4-quote',
  quoteNumber: 'PR-QA-4',
  estimateId: '',
  total: 1250,
  ownerId: 'QA-20260928-agent4-employee',
  ownerUserId: 'QA-20260928-agent4-user',
};

describe('Stage3 proposal workflow isolation and idempotency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    completedKeys.clear();
    mockLegacyEnabled.mockResolvedValue(true);
    mockDb.lead.findFirst.mockResolvedValue({ id: event.leadId, status: 'QUALIFIED' });
    mockDb.proposal.findFirst.mockResolvedValue({ id: event.proposalId });
    mockDb.lead.updateMany.mockResolvedValue({ count: 1 });
    mockDb.folder.findFirst.mockImplementation(({ where }) => {
      if (where.name === 'Leads') return Promise.resolve({ id: 'QA-20260928-agent4-leads-folder' });
      if (where.name === event.leadName) return Promise.resolve({ id: 'QA-20260928-agent4-lead-folder' });
      if (where.name === 'Proposals') return Promise.resolve({ id: 'QA-20260928-agent4-proposals-folder' });
      return Promise.resolve(null);
    });
    mockTaskCreate.mockResolvedValue({ id: 'QA-20260928-agent4-task' });
    mockNotificationCreate.mockResolvedValue({ id: 'QA-20260928-agent4-notification' });
  });

  it('rejects cross-tenant or mismatched proposal events before creating side effects', async () => {
    mockDb.proposal.findFirst.mockResolvedValue(null);

    await (new Stage3WorkflowService() as any).handleProposalGenerated(event);

    expect(mockDb.proposal.findFirst).toHaveBeenCalledWith({
      where: {
        id: event.proposalId,
        tenantId: event.tenantId,
        leadId: event.leadId,
        quoteId: event.quoteId,
      },
      select: { id: true },
    });
    expect(mockTaskCreate).not.toHaveBeenCalled();
    expect(mockNotificationCreate).not.toHaveBeenCalled();
    expect(mockDb.lead.updateMany).not.toHaveBeenCalled();
  });

  it('creates each side effect once when the same event is handled repeatedly', async () => {
    const service = new Stage3WorkflowService();

    await (service as any).handleProposalGenerated(event);
    await (service as any).handleProposalGenerated(event);

    expect(mockTaskCreate).toHaveBeenCalledTimes(1);
    expect(mockTaskCreate).toHaveBeenCalledWith(event.tenantId, expect.objectContaining({
      leadId: event.leadId,
      referenceDoctype: 'Proposal',
      referenceDocname: event.proposalId,
    }));
    expect(mockNotificationCreate).toHaveBeenCalledTimes(1);
    expect(mockNotificationCreate).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: event.tenantId,
      actionUrl: `/proposals?quoteId=${event.quoteId}`,
    }));
    expect(mockDb.lead.updateMany).toHaveBeenCalledTimes(1);
    expect(mockDb.lead.updateMany).toHaveBeenCalledWith({
      where: {
        id: event.leadId,
        tenantId: event.tenantId,
        status: 'QUALIFIED',
      },
      data: { status: 'PROPOSAL' },
    });
  });

  it('skips the legacy generation workflow for Sales tenants', async () => {
    mockLegacyEnabled.mockResolvedValue(false);

    await (new Stage3WorkflowService() as any).handleProposalGenerated(event);

    expect(mockDb.proposal.findFirst).not.toHaveBeenCalled();
    expect(mockTaskCreate).not.toHaveBeenCalled();
    expect(mockNotificationCreate).not.toHaveBeenCalled();
  });
});
