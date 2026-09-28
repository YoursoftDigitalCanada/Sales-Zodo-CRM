const mockPrisma = {
  $transaction: jest.fn(),
  quote: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  project: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  contactDeal: { findFirst: jest.fn() },
  employee: {
    findUnique: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
  },
  tenantSettings: {
    findUnique: jest.fn(),
  },
  roofEstimate: {
    findFirst: jest.fn(),
  },
  roofEstimateSettings: {
    findUnique: jest.fn(),
  },
};
const mockTransaction = {
  $queryRaw: jest.fn(),
  quote: { findFirst: jest.fn(), update: jest.fn() },
  project: mockPrisma.project,
  client: mockPrisma.client,
  lead: mockPrisma.lead,
  contact: mockPrisma.contact,
  contactDeal: mockPrisma.contactDeal,
  proposal: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
};

const mockRepositoryUpdate = jest.fn();
const mockRepositoryCreate = jest.fn();
const mockRepositoryFindById = jest.fn();
const mockMailerSend = jest.fn();
const mockScheduleReminder = jest.fn();
const mockCancelReminder = jest.fn();
const mockLegacyGuard = jest.fn();
const mockOutboxEnqueue = jest.fn();
const mockRunOnce = jest.fn(async (_tenantId, _key, _meta, callback) => ({ executed: true, result: await callback() }));

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/quotes/quotes.repository', () => ({
  quotesRepository: {
    create: mockRepositoryCreate,
    update: mockRepositoryUpdate,
    findById: mockRepositoryFindById,
  },
}));
jest.mock('../../src/modules/quotes/quote-schema-compat', () => ({
  buildQuoteSelect: jest.fn(async (select) => select),
  stripUnsupportedQuoteSignatureFields: jest.fn(async (data) => data),
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: mockMailerSend },
}));
jest.mock('../../src/modules/quotes/quote-signature-reminder.service', () => ({
  quoteSignatureReminderService: {
    cancelReminder: mockCancelReminder,
    scheduleReminder: mockScheduleReminder,
  },
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: mockLegacyGuard,
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: mockOutboxEnqueue },
}));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  automationIdempotencyService: {
    buildKey: jest.fn((...parts: string[]) => parts.join(':')),
    runOnce: mockRunOnce,
  },
}));
jest.mock('../../src/modules/files/files.repository', () => ({
  filesRepository: { create: jest.fn() },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: jest.fn() },
}));

import { quotesService } from '../../src/modules/quotes/quotes.service';

const forbiddenSalesTerms = /roof|roofing|shingles|underlayment|flashing|decking|inspection|insurance claim|job site/i;

describe('Deal to proposal creation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLegacyGuard.mockResolvedValue(false);
    mockPrisma.$transaction.mockImplementation((callback: (tx: typeof mockTransaction) => Promise<unknown>) => callback(mockTransaction));
    mockPrisma.project.findFirst.mockResolvedValue({
      id: 'deal-1', name: 'CRM rollout', clientId: 'client-1', leadId: null, contactId: 'contact-1',
    });
    mockPrisma.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockPrisma.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockTransaction.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockOutboxEnqueue.mockResolvedValue(undefined);
    mockTransaction.proposal.findFirst.mockResolvedValue(null);
    mockTransaction.proposal.findMany.mockResolvedValue([]);
    mockTransaction.proposal.create.mockImplementation(async ({ data }: any) => ({ id: 'proposal-1', ...data }));
    mockRepositoryCreate.mockImplementation(async (_tenantId, data) => ({
      id: 'quote-1', tenantId: 'tenant-1', quoteNumber: 'QT-00001', status: 'DRAFT',
      clientId: data.clientId, leadId: data.leadId, client: { id: 'client-1', clientName: 'Acme' },
      lead: null, items: [{ description: 'CRM setup', quantity: 1, unitPrice: 500, total: 500, sortOrder: 0 }],
      issueDate: new Date(), validUntil: new Date(), currency: 'CAD', subtotal: 500,
      taxRate: 0, taxAmount: 0, discountAmount: 0, total: 500,
      notes: null, terms: null, sourceEventId: null, roofEstimateId: null,
      createdAt: new Date(), updatedAt: new Date(), sentAt: null, acceptedAt: null,
      publicToken: null, isContract: false, contractVersion: 0, viewCount: 0,
      firstViewedAt: null, lastViewedAt: null, signedAt: null, signedBy: null,
      signatureType: null, signedPdfFileId: null, rejectedAt: null,
    }));
  });

  it('persists one canonical tenant-scoped Proposal linked to the Deal, organization, and contact', async () => {
    const result = await quotesService.create('tenant-1', {
      dealId: 'deal-1', contactId: 'contact-1', title: 'CRM rollout proposal',
      validUntil: '2026-12-01', items: [{ description: 'CRM setup', quantity: 1, unitPrice: 500, total: 500 }],
    });

    expect(result.proposalId).toBe('proposal-1');
    expect(result.linkedProjectId).toBe('deal-1');
    expect(mockRepositoryCreate).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      clientId: 'client-1', leadId: null,
    }), undefined, mockTransaction);
    expect(mockTransaction.proposal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1', quoteId: 'quote-1', projectId: 'deal-1',
        clientId: 'client-1', contactId: 'contact-1',
      }),
    }));
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockTransaction, 'proposal.created', expect.objectContaining({
      tenantId: 'tenant-1', proposalId: 'proposal-1', dealId: 'deal-1',
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.created:proposal-1' });
    const { eventBus } = require('../../src/common/events/event-bus');
    expect(eventBus.emit).not.toHaveBeenCalled();
  });

  it('rejects a foreign Deal before creating a Quote or mirror', async () => {
    mockTransaction.project.findFirst.mockResolvedValue(null);

    await expect(quotesService.create('tenant-1', {
      dealId: 'foreign-deal', validUntil: '2026-12-01',
      items: [{ description: 'CRM setup', quantity: 1, unitPrice: 500, total: 500 }],
    })).rejects.toThrow('Deal not found for this workspace');

    expect(mockRepositoryCreate).not.toHaveBeenCalled();
    expect(mockTransaction.proposal.create).not.toHaveBeenCalled();
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
  });

  it('rolls back creation when the durable event cannot be enqueued', async () => {
    let committed = false;
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: typeof mockTransaction) => Promise<unknown>) => {
      const result = await callback(mockTransaction);
      committed = true;
      return result;
    });
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(quotesService.create('tenant-1', {
      dealId: 'deal-1', validUntil: '2026-12-01',
      items: [{ description: 'CRM setup', quantity: 1, unitPrice: 500, total: 500 }],
    })).rejects.toThrow('outbox unavailable');

    expect(committed).toBe(false);
    expect(mockTransaction.proposal.create).toHaveBeenCalledTimes(1);
    const { eventBus } = require('../../src/common/events/event-bus');
    expect(eventBus.emit).not.toHaveBeenCalled();
  });
});

describe('Quotes-backed proposal send path', () => {
  let publicToken: string | null;
  beforeEach(() => {
    jest.clearAllMocks();
    publicToken = null;
    mockPrisma.$transaction.mockImplementation((callback: (tx: typeof mockTransaction) => Promise<unknown>) => callback(mockTransaction));
    mockTransaction.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockTransaction.quote.findFirst.mockImplementation(async () => ({ status: 'DRAFT', publicToken }));
    mockTransaction.quote.update.mockImplementation(async ({ data }) => {
      publicToken = data.publicToken;
      return { id: 'quote-1' };
    });
    mockTransaction.proposal.findFirst.mockResolvedValue(null);
    mockTransaction.proposal.create.mockImplementation(async ({ data }: any) => ({ id: 'proposal-1', ...data }));
    mockLegacyGuard.mockResolvedValue(false);
    mockOutboxEnqueue.mockResolvedValue(undefined);
    mockPrisma.employee.findUnique.mockResolvedValue({ userId: 'user-1' });
    mockPrisma.tenantSettings.findUnique.mockResolvedValue({
      tenant: { name: 'Acme Sales', logo: null },
      integrations: { companyName: 'Acme Sales', companyEmail: 'sales@example.com' },
    });
    mockPrisma.quote.findFirst.mockResolvedValue({
      id: 'quote-1',
      tenantId: 'tenant-1',
      quoteNumber: 'PR-2026-0001',
      status: 'DRAFT',
      issueDate: new Date('2026-05-01T00:00:00.000Z'),
      validUntil: new Date('2026-06-01T00:00:00.000Z'),
      currency: 'CAD',
      subtotal: 1000,
      taxRate: 0,
      taxAmount: 0,
      discountAmount: 0,
      total: 1000,
      notes: 'CRM implementation and onboarding',
      terms: 'Net 30',
      clientId: 'client-1',
      leadId: null,
      roofEstimateId: 'legacy-roof-estimate-1',
      createdById: 'employee-1',
      contractVersion: 0,
      client: {
        id: 'client-1',
        clientName: 'Acme Buyer',
        companyName: 'Acme Buyer Co',
        primaryEmail: 'buyer@example.com',
        primaryPhone: null,
        streetAddress: '100 Main St',
        city: 'Toronto',
        province: 'ON',
        postalCode: 'M5V 1A1',
        country: 'Canada',
      },
      lead: null,
      items: [
        { description: 'Sales CRM implementation', quantity: 1, unitPrice: 1000, total: 1000, sortOrder: 0 },
      ],
      roofEstimate: {
        id: 'legacy-roof-estimate-1',
        address: 'Hidden legacy address',
        roofAreaSqft: 1234,
        roofType: 'Hidden legacy type',
        takeoffs: [],
      },
      projects: [],
    });
    mockRepositoryUpdate.mockImplementation((_id, _tenantId, data) => Promise.resolve({
      ...mockPrisma.quote.findFirst.mock.results[0]?.value,
      id: 'quote-1',
      tenantId: 'tenant-1',
      quoteNumber: 'PR-2026-0001',
      status: data.status || 'SENT',
      client: { id: 'client-1', clientName: 'Acme Buyer' },
      leadId: null,
      items: [{ description: 'Sales CRM implementation', quantity: 1, unitPrice: 1000, total: 1000, sortOrder: 0 }],
      total: 1000,
      publicToken: data.publicToken,
      sentAt: data.sentAt,
      contractVersion: data.contractVersion,
    }));
    mockMailerSend.mockResolvedValue({ sent: true });
  });

  it('sends generic Sales CRM proposal email copy and skips legacy roof attachments', async () => {
    await quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1');

    expect(mockLegacyGuard).toHaveBeenCalledWith('tenant-1');
    expect(mockPrisma.roofEstimate.findFirst).not.toHaveBeenCalled();
    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(mockMailerSend).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      to: 'buyer@example.com',
      subject: 'Proposal PR-2026-0001 ready for signature',
      html: expect.not.stringMatching(forbiddenSalesTerms),
      text: expect.not.stringMatching(forbiddenSalesTerms),
      attachments: undefined,
    }));
    expect(mockScheduleReminder).not.toHaveBeenCalled();
    expect(mockCancelReminder).not.toHaveBeenCalled();
    expect(mockMailerSend.mock.invocationCallOrder[0]).toBeLessThan(mockRepositoryUpdate.mock.invocationCallOrder[0]);
    expect(mockTransaction.quote.update.mock.invocationCallOrder[0]).toBeLessThan(mockMailerSend.mock.invocationCallOrder[0]);
    expect(mockTransaction.proposal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', quoteId: 'quote-1', status: 'SENT' }),
    }));
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockTransaction, 'proposal.sent', expect.objectContaining({
      proposalId: 'proposal-1', emailAlreadySent: true, quoteId: 'quote-1',
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.sent:proposal-1:v1' });
    expect(mockMailerSend.mock.invocationCallOrder[0]).toBeLessThan(mockOutboxEnqueue.mock.invocationCallOrder[0]);
  });

  it('keeps the proposal unsent when tenant SMTP delivery fails', async () => {
    mockMailerSend.mockResolvedValue({ sent: false, error: 'smtp rejected' });

    await expect(quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1'))
      .rejects.toThrow('smtp rejected');

    expect(mockRepositoryUpdate).not.toHaveBeenCalled();
    expect(publicToken).toEqual(expect.any(String));
    expect(mockScheduleReminder).not.toHaveBeenCalled();
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
  });

  it('does not commit SENT when enqueue fails after SMTP success', async () => {
    let committed = 0;
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: typeof mockTransaction) => Promise<unknown>) => {
      const result = await callback(mockTransaction);
      committed += 1;
      return result;
    });
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1'))
      .rejects.toThrow('outbox unavailable');

    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(committed).toBe(1);
    expect(mockScheduleReminder).not.toHaveBeenCalled();
    const { eventBus } = require('../../src/common/events/event-bus');
    expect(eventBus.emit).not.toHaveBeenCalledWith('proposal.sent', expect.anything());
  });

  it('delivers a Deal-linked proposal to the tenant-owned contact', async () => {
    const original = await mockPrisma.quote.findFirst();
    mockPrisma.quote.findFirst.mockResolvedValue({
      ...original,
      proposals: [{
        id: 'proposal-1', projectId: 'deal-1', contactId: 'contact-1',
        contact: {
          tenantId: 'tenant-1', contactName: 'Jane Buyer', email: 'jane@example.com',
          mobilePhone: null, officePhone: null,
        },
      }],
    });

    await quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1');

    expect(mockMailerSend).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', to: 'jane@example.com',
      subject: expect.not.stringMatching(forbiddenSalesTerms),
    }));
    expect(mockScheduleReminder).not.toHaveBeenCalled();
  });

  it('reuses the delivered email and public link when status enqueue is retried', async () => {
    const completed = new Set<string>();
    mockRunOnce.mockImplementation(async (_tenantId, key, _meta, callback) => {
      if (completed.has(key)) return { executed: false, skippedReason: 'duplicate', result: undefined };
      const result = await callback();
      completed.add(key);
      return { executed: true, result };
    });
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1'))
      .rejects.toThrow('outbox unavailable');
    const firstToken = publicToken;
    await quotesService.sendQuote('quote-1', 'tenant-1', 'employee-1');

    expect(publicToken).toBe(firstToken);
    expect(mockTransaction.quote.update).toHaveBeenCalledTimes(1);
    expect(mockMailerSend).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(2);
  });
});

describe('Sales Quote lifecycle guards', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLegacyGuard.mockResolvedValue(false);
    mockRepositoryFindById.mockResolvedValue({
      id: 'quote-1', tenantId: 'tenant-1', status: 'DRAFT',
      clientId: 'client-1', leadId: null, proposals: [], projects: [],
    });
  });

  it('rejects direct status changes that bypass delivery or public signing', async () => {
    await expect(quotesService.update('quote-1', 'tenant-1', { status: 'SIGNED' }))
      .rejects.toThrow('Use the proposal send or signing workflow');
    await expect(quotesService.updateStatus('quote-1', 'tenant-1', 'ACCEPTED'))
      .rejects.toThrow('Use the proposal send or public response workflow');
    expect(mockRepositoryUpdate).not.toHaveBeenCalled();
  });

  it('rechecks signed status under the Quote lock before an edit', async () => {
    mockPrisma.$transaction.mockImplementation((callback: (tx: typeof mockTransaction) => Promise<unknown>) => callback(mockTransaction));
    mockTransaction.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockTransaction.quote.findFirst.mockResolvedValue({ status: 'SIGNED', proposals: [], projects: [] });

    await expect(quotesService.update('quote-1', 'tenant-1', { title: 'Stale edit' }))
      .rejects.toThrow('Signed contracts cannot be edited');

    expect(mockRepositoryUpdate).not.toHaveBeenCalled();
  });
});
