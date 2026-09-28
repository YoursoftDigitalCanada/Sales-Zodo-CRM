const mockEventEmit = jest.fn();
const mockActivityLog = jest.fn();
const mockCancelReminder = jest.fn();
const mockNotifyCreate = jest.fn();
const mockOutboxEnqueue = jest.fn();

const quoteState: any = {};
const proposalViewState: any = {};
let transactionTail = Promise.resolve();

const transactionClient = {
  $queryRaw: jest.fn(),
  quote: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  file: {
    create: jest.fn(),
  },
  proposal: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
};

const mockPrisma = {
  $transaction: jest.fn(),
  quote: {
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  employee: { findUnique: jest.fn() },
  user: { findUnique: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
};

const mockFs = {
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
  rmSync: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/quotes/quotes.repository', () => ({
  quotesRepository: { update: jest.fn(), findById: jest.fn() },
}));
jest.mock('../../src/modules/quotes/quote-schema-compat', () => ({
  buildQuoteSelect: jest.fn(async (select) => select),
  stripUnsupportedQuoteSignatureFields: jest.fn(async (data) => data),
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: jest.fn() },
}));
jest.mock('../../src/modules/quotes/quote-signature-reminder.service', () => ({
  quoteSignatureReminderService: {
    cancelReminder: mockCancelReminder,
    scheduleReminder: jest.fn(),
  },
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: jest.fn().mockResolvedValue(false),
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
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: mockNotifyCreate },
}));
jest.mock('../../src/modules/quotes/quote-contract-pdf', () => ({
  generateQuoteContractPdfBuffer: jest.fn(() => ({
    buffer: Buffer.from('signed proposal'),
    fileName: 'proposal.pdf',
  })),
}));
jest.mock('fs', () => ({ __esModule: true, default: mockFs }));

import { createPublicLinkToken } from '../../src/common/security/public-link-token';
import { quotesService } from '../../src/modules/quotes/quotes.service';

function resetQuote() {
  Object.assign(quoteState, {
    id: 'quote-1',
    tenantId: 'tenant-1',
    quoteNumber: 'PR-2026-0001',
    status: 'SENT',
    publicToken: '',
    issueDate: new Date('2026-05-01T00:00:00.000Z'),
    validUntil: new Date('2026-06-01T00:00:00.000Z'),
    currency: 'CAD',
    subtotal: 100,
    taxRate: 13,
    taxAmount: 13,
    discountAmount: 0,
    total: 113,
    notes: 'CRM implementation',
    terms: 'Net 30',
    clientId: 'client-1',
    leadId: null,
    createdById: null,
    contractVersion: 1,
    contractSnapshot: null,
    auditTrail: {},
    signedAt: null,
    signedBy: null,
    signedPdfFileId: null,
    firstViewedAt: new Date('2026-05-02T00:00:00.000Z'),
    lastViewedAt: new Date('2026-05-02T00:00:00.000Z'),
    viewCount: 1,
    client: {
      clientName: 'Jane Buyer',
      companyName: 'Buyer Co',
      primaryEmail: 'jane@example.com',
      primaryPhone: '+14165550123',
      streetAddress: '100 Main St',
      city: 'Toronto',
      province: 'ON',
      postalCode: 'M5V 1A1',
      country: 'Canada',
    },
    lead: null,
    items: [{ description: 'CRM setup', quantity: 1, unitPrice: 100, total: 100 }],
    roofEstimate: null,
    projects: [],
  });
  Object.assign(proposalViewState, { status: 'SENT', viewCount: 0, lastViewedAt: null });
}

describe('quote-backed public proposal signing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetQuote();
    transactionTail = Promise.resolve();

    mockPrisma.tenantSettings.findUnique.mockResolvedValue({
      tenant: { name: 'Acme Sales', logo: null },
      integrations: { companyName: 'Acme Sales', companyEmail: 'sales@example.com' },
    });
    mockOutboxEnqueue.mockResolvedValue(undefined);
    transactionClient.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    transactionClient.quote.findFirst.mockImplementation(async () => ({ ...quoteState }));
    transactionClient.quote.update.mockImplementation(async ({ data }: any) => {
      const { viewCount, ...rest } = data;
      Object.assign(quoteState, rest);
      if (viewCount?.increment) quoteState.viewCount += viewCount.increment;
      return { id: quoteState.id };
    });
    transactionClient.file.create.mockResolvedValue({ id: 'signed-file-1' });
    transactionClient.proposal.findFirst.mockResolvedValue(null);
    transactionClient.proposal.findMany.mockResolvedValue([]);
    transactionClient.proposal.create.mockImplementation(async ({ data }: any) => ({ id: 'proposal-1', ...data }));
    transactionClient.proposal.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (where.status && where.status !== proposalViewState.status) return { count: 0 };
      const { viewCount, ...rest } = data;
      Object.assign(proposalViewState, rest);
      if (viewCount?.increment) proposalViewState.viewCount += viewCount.increment;
      return { count: 1 };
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

  it('serializes two workers and creates one signed file and one event', async () => {
    const token = createPublicLinkToken({
      resourceType: 'quote',
      entityId: 'quote-1',
      tenantId: 'tenant-1',
    });
    quoteState.publicToken = token;

    const payload = {
      signedByName: 'Jane Buyer',
      signatureType: 'typed',
      signatureData: 'Jane Buyer',
      agreeToTerms: true,
    };
    const [first, second] = await Promise.all([
      quotesService.respondToQuote(token, 'sign', payload),
      quotesService.respondToQuote(token, 'sign', payload),
    ]);

    expect(first.status).toBe('SIGNED');
    expect(second.status).toBe('SIGNED');
    expect(transactionClient.file.create).toHaveBeenCalledTimes(1);
    expect(transactionClient.quote.update).toHaveBeenCalledTimes(1);
    expect(mockEventEmit).not.toHaveBeenCalled();
    expect(mockOutboxEnqueue).toHaveBeenCalledTimes(1);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(transactionClient, 'proposal.accepted', expect.objectContaining({
      tenantId: 'tenant-1', quoteId: 'quote-1', proposalId: 'proposal-1',
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.accepted:proposal-1' });
    expect(transactionClient.proposal.create).toHaveBeenCalledTimes(1);
    expect(transactionClient.proposal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ signatureData: 'Jane Buyer' }),
    }));
    expect(mockActivityLog).toHaveBeenCalledTimes(1);
    expect(mockCancelReminder).toHaveBeenCalledTimes(2);
  });

  it('rolls back a public decline when its durable event cannot be enqueued', async () => {
    const token = createPublicLinkToken({ resourceType: 'quote', entityId: 'quote-1', tenantId: 'tenant-1' });
    quoteState.publicToken = token;
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));
    mockPrisma.$transaction.mockImplementation(async (callback: (tx: any) => Promise<any>) => {
      const before = { ...quoteState };
      try {
        return await callback(transactionClient);
      } catch (error) {
        Object.assign(quoteState, before);
        throw error;
      }
    });

    await expect(quotesService.respondToQuote(token, 'reject')).rejects.toThrow('outbox unavailable');

    expect(quoteState.status).toBe('SENT');
    expect(mockEventEmit).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalled();
  });

  it('rejects a token bound to a different public resource before database access', async () => {
    const proposalToken = createPublicLinkToken({
      resourceType: 'proposal',
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
    });

    await expect(quotesService.getByPublicToken(proposalToken)).rejects.toThrow(
      'Proposal not found or link has expired',
    );
    expect(mockPrisma.quote.findFirst).not.toHaveBeenCalled();
  });

  it('tracks concurrent Quote-link views on both records without reopening a terminal status', async () => {
    const token = createPublicLinkToken({ resourceType: 'quote', entityId: 'quote-1', tenantId: 'tenant-1' });
    quoteState.publicToken = token;
    quoteState.firstViewedAt = null;
    quoteState.viewCount = 0;

    const [first, second] = await Promise.all([
      quotesService.getByPublicToken(token),
      quotesService.getByPublicToken(token),
    ]);

    expect(first.status).toBe('VIEWED');
    expect(second.status).toBe('VIEWED');
    expect(quoteState.viewCount).toBe(2);
    expect(proposalViewState).toEqual(expect.objectContaining({ status: 'VIEWED', viewCount: 2 }));
    expect(transactionClient.proposal.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', quoteId: 'quote-1' },
    }));
    expect(mockActivityLog).toHaveBeenCalledTimes(1);

    quoteState.status = 'SIGNED';
    await quotesService.getByPublicToken(token);
    expect(quoteState.status).toBe('SIGNED');
    expect(proposalViewState.status).toBe('VIEWED');
    expect(quoteState.viewCount).toBe(3);
    expect(proposalViewState.viewCount).toBe(3);
    expect(mockActivityLog).toHaveBeenCalledTimes(1);
  });

  it('enqueues the first Sales view with the Quote and mirror updates', async () => {
    const token = createPublicLinkToken({ resourceType: 'quote', entityId: 'quote-1', tenantId: 'tenant-1' });
    quoteState.publicToken = token;
    quoteState.firstViewedAt = null;
    quoteState.viewCount = 0;
    transactionClient.proposal.findFirst.mockResolvedValue({
      id: 'proposal-1', leadId: null, projectId: 'deal-1', clientId: 'client-1', contactId: null, viewCount: 0,
    });

    await quotesService.getByPublicToken(token);

    expect(mockOutboxEnqueue).toHaveBeenCalledWith(transactionClient, 'proposal.viewed', expect.objectContaining({
      tenantId: 'tenant-1', proposalId: 'proposal-1', viewCount: 1,
    }), { entityType: 'Proposal', entityId: 'proposal-1', dedupeKey: 'proposal.viewed:proposal-1:first' });
    expect(mockEventEmit).not.toHaveBeenCalled();
  });

  it('keeps existing Quote links usable without a Proposal mirror', async () => {
    const token = createPublicLinkToken({ resourceType: 'quote', entityId: 'quote-1', tenantId: 'tenant-1' });
    quoteState.publicToken = token;
    transactionClient.proposal.updateMany.mockResolvedValue({ count: 0 });

    const payload = await quotesService.getByPublicToken(token);

    expect(payload.quoteNumber).toBe(quoteState.quoteNumber);
    expect(payload.status).toBe('VIEWED');
  });

  it('does not modify Proposal records for a legacy roofing tenant', async () => {
    const token = createPublicLinkToken({ resourceType: 'quote', entityId: 'quote-1', tenantId: 'tenant-1' });
    quoteState.publicToken = token;
    const { isLegacyRoofingAutomationEnabled } = require('../../src/modules/automation/legacy-automation.guard');
    isLegacyRoofingAutomationEnabled.mockResolvedValueOnce(true);

    await quotesService.getByPublicToken(token);

    expect(transactionClient.proposal.updateMany).not.toHaveBeenCalled();
  });
});
