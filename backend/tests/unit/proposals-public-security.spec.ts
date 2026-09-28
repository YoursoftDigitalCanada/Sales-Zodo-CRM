const mockRepository = {
  findById: jest.fn(),
  findByPublicToken: jest.fn(),
  update: jest.fn(),
};

const mockEventEmit = jest.fn();
const mockActivityLog = jest.fn();
const mockMailerSend = jest.fn();
const mockOutboxEnqueue = jest.fn();

const proposalState: any = {};
let signedContractId: string | null = null;
let transactionTail = Promise.resolve();

const transactionClient = {
  $queryRaw: jest.fn(),
  quote: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  lead: { findFirst: jest.fn() },
  proposal: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  signedContract: {
    findFirst: jest.fn(),
    create: jest.fn(),
  },
};

const mockPrisma = {
  $transaction: jest.fn(),
  proposal: { findFirst: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
  lead: { findFirst: jest.fn(), findUnique: jest.fn() },
};

jest.mock('../../src/modules/proposals/proposals.repository', () => ({
  proposalsRepository: mockRepository,
}));
jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn().mockImplementation(() => mockPrisma),
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: mockActivityLog },
}));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: mockEventEmit },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: mockOutboxEnqueue },
}));
jest.mock('../../src/modules/documents/documents.service', () => ({
  documentsService: {},
}));
jest.mock('../../src/modules/files/files.service', () => ({
  filesService: {},
}));
jest.mock('../../src/modules/proposals/proposal-pdf', () => ({
  buildGenericProposalScope: jest.fn(() => 'Generic scope'),
  generateProposalPdfBuffer: jest.fn(),
}));
jest.mock('../../src/modules/quotes/quote-schema-compat', () => ({
  stripUnsupportedQuoteSignatureFields: jest.fn(async (data) => data),
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: jest.fn().mockResolvedValue(false),
}));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  automationIdempotencyService: {
    buildKey: jest.fn((...parts: string[]) => parts.join(':')),
    runOnce: jest.fn(async (_tenantId: string, _key: string, _meta: unknown, fn: () => Promise<unknown>) => ({
      executed: true,
      result: await fn(),
    })),
  },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: mockMailerSend },
}));
jest.mock('../../src/common/services/sms.service', () => ({
  smsService: { sendSmsDetailed: jest.fn() },
}));

import {
  createPublicLinkToken,
  verifyPublicLinkToken,
} from '../../src/common/security/public-link-token';
import { ProposalsService } from '../../src/modules/proposals/proposals.service';

function resetProposal() {
  Object.assign(proposalState, {
    id: 'proposal-1',
    tenantId: 'tenant-1',
    proposalNumber: 'PR-2026-0001',
    status: 'SENT',
    publicToken: '',
    leadId: 'lead-1',
    clientId: null,
    contactId: null,
    projectId: 'deal-1',
    quoteId: 'quote-1',
    scopeOfWork: 'CRM implementation',
    customMessageToClient: null,
    termsAndConditions: 'Net 30',
    signedAt: null,
    signedByName: null,
    signatureData: null,
    viewCount: 0,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    lead: {
      firstName: 'Jane',
      lastName: 'Buyer',
      companyName: 'Buyer Co',
      email: 'jane@example.com',
      phone: '+14165550123',
      propertyAddress: null,
    },
    client: null,
    contact: null,
    quote: {
      quoteNumber: 'Q-1',
      issueDate: new Date('2026-05-01T00:00:00.000Z'),
      validUntil: new Date('2026-06-01T00:00:00.000Z'),
      currency: 'CAD',
      subtotal: 100,
      taxRate: 13,
      taxAmount: 13,
      discountAmount: 0,
      total: 113,
      notes: null,
      terms: 'Net 30',
      clientId: null,
      items: [{ description: 'CRM setup', quantity: 1, unitPrice: 100, total: 100 }],
    },
  });
}

describe('public Proposal links', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetProposal();
    signedContractId = null;
    transactionTail = Promise.resolve();

    mockPrisma.tenantSettings.findUnique.mockResolvedValue({
      tenant: { name: 'Acme Sales', logo: '/uploads/tenant-1/settings/logo.png' },
      integrations: { companyName: 'Acme Sales', companyEmail: 'sales@example.com' },
    });
    mockPrisma.lead.findFirst.mockResolvedValue({
      firstName: 'Jane',
      lastName: 'Buyer',
      email: 'jane@example.com',
      phone: '+14165550123',
      assignedToId: 'employee-1',
      assignedTo: { userId: 'user-1' },
    });
    mockMailerSend.mockResolvedValue({ sent: true });
    mockOutboxEnqueue.mockResolvedValue(undefined);
    transactionClient.$queryRaw.mockResolvedValue([{ id: 'proposal-1' }]);
    transactionClient.quote.updateMany.mockResolvedValue({ count: 1 });
    transactionClient.quote.findFirst.mockResolvedValue({ status: 'SENT', firstViewedAt: null, clientId: null });
    transactionClient.quote.update.mockResolvedValue({ id: 'quote-1' });
    transactionClient.lead.findFirst.mockResolvedValue({
      firstName: 'Jane', lastName: 'Buyer', email: 'jane@example.com', phone: '+14165550123',
      assignedToId: 'employee-1', assignedTo: { userId: 'user-1' },
    });
    mockPrisma.proposal.findFirst.mockImplementation(async () => ({ quoteId: proposalState.quoteId }));
    transactionClient.proposal.findFirst.mockImplementation(async () => ({ ...proposalState }));
    transactionClient.proposal.update.mockImplementation(async ({ data }: any) => {
      const { viewCount, ...rest } = data;
      Object.assign(proposalState, rest);
      if (viewCount?.increment) proposalState.viewCount += viewCount.increment;
      return { ...proposalState };
    });
    transactionClient.signedContract.findFirst.mockImplementation(async () => (
      signedContractId ? { id: signedContractId } : null
    ));
    transactionClient.signedContract.create.mockImplementation(async () => {
      signedContractId = 'signed-contract-1';
      return { id: signedContractId };
    });
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<any>) => {
      const previous = transactionTail;
      let release!: () => void;
      transactionTail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      try {
        return await callback(transactionClient);
      } finally {
        release();
      }
    });
  });

  it('validates signature and tenant/entity binding before returning a public DTO', async () => {
    const service = new ProposalsService();
    const validToken = createPublicLinkToken({
      resourceType: 'proposal',
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
    });
    proposalState.publicToken = validToken;
    mockRepository.findByPublicToken.mockResolvedValue({ ...proposalState });

    const payload = await service.getByPublicToken(validToken);

    expect(mockRepository.findByPublicToken).toHaveBeenCalledWith(validToken, 'tenant-1', 'proposal-1');
    expect(payload).toEqual(expect.objectContaining({
      quoteNumber: 'PR-2026-0001',
      company: expect.objectContaining({ companyName: 'Acme Sales' }),
      client: expect.objectContaining({ email: 'jane@example.com' }),
    }));
    expect(payload).not.toHaveProperty('tenantId');
    expect(payload).not.toHaveProperty('publicToken');
    expect(payload).not.toHaveProperty('signatureData');

    const forged = `${validToken.slice(0, -1)}x`;
    await expect(service.getByPublicToken(forged)).rejects.toThrow('Proposal not found or link has expired');
    expect(mockRepository.findByPublicToken).toHaveBeenCalledTimes(1);
  });

  it('creates the canonical frontend link with a bound signed token', async () => {
    const service = new ProposalsService();
    proposalState.status = 'GENERATED';
    mockRepository.findById.mockResolvedValue({ ...proposalState, status: 'GENERATED' });
    mockRepository.update.mockImplementation(async (_id: string, _tenantId: string, data: any) => ({
      ...proposalState,
      ...data,
    }));
    mockPrisma.lead.findUnique.mockResolvedValue({
      firstName: 'Jane',
      lastName: 'Buyer',
      email: 'jane@example.com',
      phone: '+14165550123',
      propertyAddress: null,
      assignedToId: 'employee-1',
      assignedTo: { userId: 'user-1' },
    });
    jest.spyOn(service, 'generatePdf').mockResolvedValue({
      buffer: Buffer.from('proposal-pdf'),
      fileName: 'PR-2026-0001.pdf',
    });

    const result = await service.sendProposal('proposal-1', 'tenant-1', 'email', 'employee-1');
    const token = result.proposalLink.replace('/proposal/sign/', '');

    expect(result.proposalLink).toMatch(/^\/proposal\/sign\//);
    expect(result.proposalLink).not.toContain('/proposal-view/');
    expect(verifyPublicLinkToken(token, 'proposal')).toEqual(expect.objectContaining({
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
    }));
  });

  it('serializes concurrent acceptance and creates downstream records once', async () => {
    const service = new ProposalsService();
    const token = createPublicLinkToken({
      resourceType: 'proposal',
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
    });
    proposalState.publicToken = token;

    const [first, second] = await Promise.all([
      service.signProposal(token, { signedByName: 'Jane Buyer', signatureData: 'Jane Buyer' }),
      service.signProposal(token, { signedByName: 'Jane Buyer', signatureData: 'Jane Buyer' }),
    ]);

    expect(first.status).toBe('ACCEPTED');
    expect(second.status).toBe('ACCEPTED');
    expect(transactionClient.signedContract.create).toHaveBeenCalledTimes(1);
    expect(transactionClient.quote.updateMany).toHaveBeenCalledTimes(1);
    expect(transactionClient.quote.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'quote-1', tenantId: 'tenant-1' }),
      data: expect.objectContaining({ status: 'SIGNED', isContract: true, signatureData: 'Jane Buyer' }),
    }));
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(transactionClient, 'proposal.accepted', expect.objectContaining({
      tenantId: 'tenant-1',
      proposalId: 'proposal-1',
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.accepted:proposal-1' });
    expect(mockEventEmit).not.toHaveBeenCalledWith('proposal.accepted', expect.anything());
    expect(mockActivityLog).toHaveBeenCalledTimes(1);
  });

  it('declines the linked Quote once within the same tenant', async () => {
    const service = new ProposalsService();
    const token = createPublicLinkToken({ resourceType: 'proposal', entityId: 'proposal-1', tenantId: 'tenant-1' });
    proposalState.publicToken = token;

    await service.declineProposal(token);
    await service.declineProposal(token);

    expect(transactionClient.quote.updateMany).toHaveBeenCalledTimes(1);
    expect(transactionClient.quote.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'quote-1', tenantId: 'tenant-1' }),
      data: expect.objectContaining({ status: 'REJECTED' }),
    }));
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(transactionClient, 'proposal.declined', expect.objectContaining({
      tenantId: 'tenant-1', proposalId: 'proposal-1', quoteId: 'quote-1',
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.declined:proposal-1' });
    expect(mockEventEmit).not.toHaveBeenCalledWith('proposal.declined', expect.anything());
  });

  it('updates both Sales records and enqueues only the first Proposal-link view', async () => {
    const service = new ProposalsService();
    const token = createPublicLinkToken({ resourceType: 'proposal', entityId: 'proposal-1', tenantId: 'tenant-1' });
    proposalState.publicToken = token;

    await service.trackView(token);
    await service.trackView(token);

    expect(proposalState.status).toBe('VIEWED');
    expect(proposalState.viewCount).toBe(2);
    expect(transactionClient.quote.update).toHaveBeenCalledTimes(2);
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(transactionClient, 'proposal.viewed', expect.objectContaining({
      tenantId: 'tenant-1', proposalId: 'proposal-1', viewCount: 1,
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.viewed:proposal-1:first' });
    expect(mockEventEmit).not.toHaveBeenCalled();
  });

  it('rolls back a public Proposal decline when enqueue fails', async () => {
    const service = new ProposalsService();
    const token = createPublicLinkToken({ resourceType: 'proposal', entityId: 'proposal-1', tenantId: 'tenant-1' });
    proposalState.publicToken = token;
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<any>) => {
      const before = { ...proposalState };
      try {
        return await callback(transactionClient);
      } catch (error) {
        Object.assign(proposalState, before);
        throw error;
      }
    });

    await expect(service.declineProposal(token)).rejects.toThrow('outbox unavailable');

    expect(proposalState.status).toBe('SENT');
    expect(mockEventEmit).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalled();
  });
});
