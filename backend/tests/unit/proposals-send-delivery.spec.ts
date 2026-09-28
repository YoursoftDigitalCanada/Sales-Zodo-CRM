const mockRepository = {
  findById: jest.fn(),
  update: jest.fn(),
};

const mockEventEmit = jest.fn();
const mockActivityLog = jest.fn();
const mockMailerSend = jest.fn();
const mockSmsSend = jest.fn();
const mockLegacyEnabled = jest.fn();
const mockOutboxEnqueue = jest.fn();
const mockIdempotencyStates = new Map<string, 'STARTED' | 'COMPLETED' | 'FAILED'>();

const mockPrisma = {
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  proposal: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  quote: { updateMany: jest.fn(), findFirst: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
  roofEstimate: { findFirst: jest.fn() },
};

const mockBuildKey = jest.fn((tenantId: string, eventName: string, entityType: string, entityId: string, actionType: string) => (
  `${tenantId}:${eventName}:${entityType}:${entityId}:${actionType}`
));

const mockRunOnce = jest.fn(async (_tenantId: string, key: string, _meta: unknown, fn: () => Promise<unknown>) => {
  const status = mockIdempotencyStates.get(key);
  if (status === 'COMPLETED') return { executed: false, skippedReason: 'duplicate' };
  if (status === 'STARTED') return { executed: false, skippedReason: 'in_progress' };

  mockIdempotencyStates.set(key, 'STARTED');
  try {
    const result = await fn();
    mockIdempotencyStates.set(key, 'COMPLETED');
    return { executed: true, result };
  } catch (error) {
    mockIdempotencyStates.set(key, 'FAILED');
    throw error;
  }
});

jest.mock('../../src/modules/proposals/proposals.repository', () => ({
  proposalsRepository: mockRepository,
}));
jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn().mockImplementation(() => mockPrisma),
}));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: mockEventEmit },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: mockOutboxEnqueue },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: mockActivityLog },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: mockMailerSend },
}));
jest.mock('../../src/common/services/sms.service', () => ({
  smsService: { sendSmsDetailed: mockSmsSend },
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: mockLegacyEnabled,
}));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  automationIdempotencyService: {
    buildKey: mockBuildKey,
    runOnce: mockRunOnce,
  },
}));
jest.mock('../../src/modules/documents/documents.service', () => ({
  documentsService: {},
}));
jest.mock('../../src/modules/files/files.service', () => ({
  filesService: {},
}));

import { ProposalsService } from '../../src/modules/proposals/proposals.service';

describe('Sales CRM proposal delivery', () => {
  let proposalState: Record<string, any>;
  let service: ProposalsService;

  const sentStatusUpdates = () => mockRepository.update.mock.calls
    .filter(([, , data]) => data?.status === 'SENT');

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation((callback: (tx: typeof mockPrisma) => Promise<unknown>) => callback(mockPrisma));
    mockPrisma.$queryRaw.mockResolvedValue([{ id: 'locked' }]);
    mockPrisma.quote.updateMany.mockResolvedValue({ count: 1 });
    mockOutboxEnqueue.mockResolvedValue(undefined);
    mockIdempotencyStates.clear();
    proposalState = {
      id: 'proposal-1',
      tenantId: 'tenant-1',
      proposalNumber: 'PR-1001',
      status: 'GENERATED',
      publicToken: null,
      deliveryMethod: null,
      leadId: 'lead-1',
      quoteId: 'quote-1',
      projectId: 'deal-1',
      clientId: 'client-1',
      contactId: 'contact-1',
      roofEstimateId: null,
      pdfUrl: null,
      quote: {
        quoteNumber: 'Q-1001',
        clientId: 'client-1',
        total: 1500,
      },
    };

    mockRepository.findById.mockImplementation(async () => ({ ...proposalState }));
    mockPrisma.proposal.findFirst.mockImplementation(async () => ({ status: proposalState.status }));
    mockRepository.update.mockImplementation(async (_id: string, _tenantId: string, data: Record<string, unknown>) => {
      Object.assign(proposalState, data);
      return { ...proposalState };
    });
    mockPrisma.lead.findFirst.mockResolvedValue({
      firstName: 'Jamie',
      lastName: 'Buyer',
      email: 'jamie@example.com',
      phone: '+14165550123',
      propertyAddress: null,
      assignedToId: 'employee-1',
      assignedTo: { userId: 'user-1' },
    });
    mockPrisma.contact.findFirst.mockResolvedValue(null);
    mockPrisma.client.findFirst.mockResolvedValue(null);
    mockPrisma.tenantSettings.findUnique.mockResolvedValue({
      tenant: { name: 'Acme Software', logo: null },
      integrations: { companyName: 'Acme Software' },
    });
    mockLegacyEnabled.mockResolvedValue(false);
    mockMailerSend.mockResolvedValue({ sent: true, messageId: 'mail-1' });
    mockSmsSend.mockResolvedValue({ sent: true, sid: 'sms-1' });

    service = new ProposalsService();
    jest.spyOn(service, 'generatePdf').mockResolvedValue({
      buffer: Buffer.from('proposal-pdf'),
      fileName: 'PR-1001.pdf',
    });
  });

  it('does not mark the proposal SENT when SMTP delivery fails', async () => {
    mockMailerSend.mockResolvedValueOnce({ sent: false, error: 'smtp rejected' });

    await expect(service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1'))
      .rejects.toThrow('Proposal email delivery failed. smtp rejected');

    expect(mockPrisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'lead-1', tenantId: 'tenant-1' },
    }));
    expect(sentStatusUpdates()).toHaveLength(0);
    expect(mockPrisma.quote.updateMany).not.toHaveBeenCalled();
    expect(proposalState.status).toBe('GENERATED');
    expect(mockEventEmit).not.toHaveBeenCalledWith('proposal.sent', expect.anything());
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalled();
  });

  it('marks SENT once after successful mail and treats a repeated request as idempotent', async () => {
    const first = await service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1');
    const second = await service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1');

    expect(first).toEqual(expect.objectContaining({ success: true, status: 'SENT' }));
    expect(second).toEqual(expect.objectContaining({ success: true, status: 'SENT', alreadySent: true }));
    expect(second.proposalLink).toBe(first.proposalLink);
    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(sentStatusUpdates()).toHaveLength(1);
    expect(mockPrisma.quote.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'quote-1', tenantId: 'tenant-1' }),
      data: expect.objectContaining({ status: 'SENT' }),
    }));
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockPrisma, 'proposal.sent', expect.objectContaining({
      tenantId: 'tenant-1',
      proposalId: 'proposal-1',
      emailAlreadySent: true,
      smsAlreadySent: false,
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.sent:proposal-1' });
    expect(mockEventEmit).not.toHaveBeenCalledWith('proposal.sent', expect.anything());
  });

  it('does not mark SENT on Twilio failure and retries only the missing SMS side effect', async () => {
    mockSmsSend
      .mockResolvedValueOnce({ sent: false, error: 'twilio unavailable' })
      .mockResolvedValueOnce({ sent: true, sid: 'sms-retry' });

    await expect(service.sendProposal('proposal-1', 'tenant-1', 'email_sms', 'employee-1'))
      .rejects.toThrow('Proposal SMS delivery failed. twilio unavailable');

    const tokenSentByEmail = proposalState.publicToken;
    expect(tokenSentByEmail).toEqual(expect.any(String));
    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(mockSmsSend).toHaveBeenCalledTimes(1);
    expect(sentStatusUpdates()).toHaveLength(0);
    expect(proposalState.status).toBe('GENERATED');
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();

    const retry = await service.sendProposal('proposal-1', 'tenant-1', 'email_sms', 'employee-1');

    expect(retry).toEqual(expect.objectContaining({ success: true, status: 'SENT' }));
    expect(retry.proposalLink).toBe(`/proposal/sign/${tokenSentByEmail}`);
    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect((service.generatePdf as jest.Mock)).toHaveBeenCalledTimes(1);
    expect(mockSmsSend).toHaveBeenCalledTimes(2);
    expect(sentStatusUpdates()).toHaveLength(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockPrisma, 'proposal.sent', expect.objectContaining({
      publicToken: tokenSentByEmail,
      emailAlreadySent: true,
      smsAlreadySent: true,
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.sent:proposal-1' });
  });

  it('does not commit SENT or enqueue success when the linked Quote is terminal', async () => {
    mockPrisma.quote.updateMany.mockResolvedValueOnce({ count: 0 });
    let committed = false;
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: typeof mockPrisma) => Promise<unknown>) => {
      const result = await callback(mockPrisma);
      committed = true;
      return result;
    });

    await expect(service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1'))
      .rejects.toThrow('linked quote changed status');

    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(committed).toBe(false);
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
  });

  it('sends a Deal proposal to its tenant-owned Contact without requiring a Lead', async () => {
    proposalState.leadId = null;
    mockPrisma.contact.findFirst.mockResolvedValue({
      contactName: 'Morgan Buyer', email: 'morgan@example.com', mobilePhone: null, officePhone: null,
    });
    mockPrisma.client.findFirst.mockResolvedValue({
      clientName: 'Buyer Company', companyName: 'Buyer Company', primaryEmail: null, primaryPhone: null,
    });

    await service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1');

    expect(mockPrisma.contact.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'contact-1', tenantId: 'tenant-1' },
    }));
    expect(mockMailerSend).toHaveBeenCalledWith(expect.objectContaining({ to: 'morgan@example.com' }));
    expect(mockPrisma.quote.updateMany).toHaveBeenCalledTimes(1);
  });
});
