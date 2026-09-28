const mockOutboxEnqueue = jest.fn();
const mockActivityLog = jest.fn();
const mockLegacyEnabled = jest.fn();

const mockTransaction = {
  $queryRaw: jest.fn(),
  quote: { findFirst: jest.fn(), update: jest.fn() },
  proposal: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
  project: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  contactDeal: { findFirst: jest.fn() },
};
const mockPrisma = {
  $transaction: jest.fn(),
  quote: { findFirst: jest.fn() },
};
const mockRepository = { findById: jest.fn() };

jest.mock('@prisma/client', () => ({ PrismaClient: jest.fn().mockImplementation(() => mockPrisma) }));
jest.mock('../../src/modules/proposals/proposals.repository', () => ({ proposalsRepository: mockRepository }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: mockActivityLog } }));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: { emit: jest.fn() } }));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({ domainEventOutbox: { enqueue: mockOutboxEnqueue } }));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({ isLegacyRoofingAutomationEnabled: mockLegacyEnabled }));
jest.mock('../../src/modules/documents/documents.service', () => ({ documentsService: {} }));
jest.mock('../../src/modules/files/files.service', () => ({ filesService: {} }));

import { ProposalsService } from '../../src/modules/proposals/proposals.service';

describe('Sales Proposal create compatibility', () => {
  let proposal: Record<string, any>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockLegacyEnabled.mockResolvedValue(false);
    mockPrisma.$transaction.mockImplementation((fn: (tx: typeof mockTransaction) => Promise<unknown>) => fn(mockTransaction));
    mockPrisma.quote.findFirst.mockResolvedValue({
      id: 'quote-1', quoteNumber: 'QT-00001', status: 'DRAFT', clientId: null, leadId: null,
      terms: 'Net 30', total: 500, items: [], lead: null,
    });
    mockTransaction.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockTransaction.quote.findFirst.mockResolvedValue({
      id: 'quote-1', quoteNumber: 'QT-00001', status: 'DRAFT', clientId: null, leadId: null,
      terms: 'Net 30', total: 500,
    });
    mockTransaction.quote.update.mockResolvedValue({ id: 'quote-1' });
    mockTransaction.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: null, contactId: 'contact-1',
    });
    mockTransaction.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockTransaction.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockOutboxEnqueue.mockResolvedValue(undefined);
    proposal = {
      id: 'proposal-1', tenantId: 'tenant-1', proposalNumber: 'PR-QT-00001', quoteId: 'quote-1',
      status: 'DRAFT', clientId: null, leadId: null, projectId: null, contactId: null,
      scopeOfWork: 'Existing scope', customMessageToClient: null, termsAndConditions: 'Net 30',
      createdAt: new Date(), updatedAt: new Date(), sentAt: null,
    };
    mockTransaction.proposal.findFirst.mockImplementation(async () => ({ ...proposal }));
    mockTransaction.proposal.findMany.mockImplementation(async () => [{ ...proposal }]);
    mockTransaction.proposal.update.mockImplementation(async ({ data }: any) => {
      Object.assign(proposal, data);
      return { ...proposal };
    });
    mockRepository.findById.mockImplementation(async () => ({
      ...proposal, lead: null, project: proposal.projectId ? { name: 'CRM rollout' } : null,
      quote: { quoteNumber: 'QT-00001', total: 500 },
    }));
  });

  it('enriches the existing mirror without changing its ID or re-enqueuing creation', async () => {
    const service = new ProposalsService();

    const result = await service.create('tenant-1', { quoteId: 'quote-1', projectId: 'deal-1' });

    expect(result.id).toBe('proposal-1');
    expect(result.projectId).toBe('deal-1');
    expect(result.clientId).toBe('client-1');
    expect(result.contactId).toBe('contact-1');
    expect(result.scopeOfWork).toBe('Existing scope');
    expect(mockTransaction.proposal.create).not.toHaveBeenCalled();
    expect(mockTransaction.proposal.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'proposal-1', tenantId: 'tenant-1' },
    }));
    expect(mockTransaction.quote.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'quote-1', tenantId: 'tenant-1' } },
      data: { clientId: 'client-1', leadId: null },
    }));
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalled();
  });

  it('rejects conflicting Deal reassignment before touching the mirror', async () => {
    proposal.projectId = 'deal-other';

    await expect(new ProposalsService().create('tenant-1', { quoteId: 'quote-1', projectId: 'deal-1' }))
      .rejects.toThrow('already linked to a different deal');

    expect(mockTransaction.proposal.update).not.toHaveBeenCalled();
    expect(mockTransaction.quote.update).not.toHaveBeenCalled();
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
  });

  it('does not detach existing links when a repeat create carries null defaults', async () => {
    proposal.projectId = 'deal-1';
    proposal.contactId = 'contact-1';

    const result = await new ProposalsService().create('tenant-1', {
      quoteId: 'quote-1', projectId: null, contactId: null,
    });

    expect(result.projectId).toBe('deal-1');
    expect(result.contactId).toBe('contact-1');
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
  });
});
