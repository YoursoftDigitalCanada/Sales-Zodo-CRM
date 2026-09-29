const mockDb = {
  quote: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  project: { findMany: jest.fn(), findFirst: jest.fn(), findFirstOrThrow: jest.fn(), update: jest.fn() },
  contact: { findFirst: jest.fn() },
  contactDeal: { create: jest.fn() },
  file: { updateMany: jest.fn() },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { projectsRepository } from '../../src/modules/projects/projects.repository';

const quote = (overrides: Record<string, unknown> = {}) => ({
  id: 'quote-1', tenantId: 'tenant-1', quoteNumber: 'QT-001', status: 'SIGNED',
  clientId: 'client-1', leadId: 'lead-1', notes: null, total: 100,
  client: { clientName: 'Example Company' }, lead: null, items: [],
  signedPdfFileId: null, proposals: [], ...overrides,
});

describe('transactional proposal-to-Deal conversion', () => {
  let deals: Array<{ id: string; quoteId: string | null; clientId: string | null; leadId: string | null; deletedAt: Date | null }>;
  let createSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    deals = [];
    mockDb.$queryRaw.mockResolvedValue([{ id: 'quote-1' }]);
    mockDb.quote.findFirst.mockResolvedValue(quote());
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.contact.findFirst.mockResolvedValue(null);
    mockDb.project.findMany.mockImplementation(async () => deals.map(({ id, deletedAt }) => ({ id, deletedAt })));
    mockDb.project.findFirstOrThrow.mockImplementation(async ({ where }) => deals.find((deal) => deal.id === where.id));
    mockDb.project.findFirst.mockResolvedValue(null);
    mockDb.project.update.mockImplementation(async ({ where, data }) => {
      const deal = deals.find((item) => item.id === where.id);
      if (!deal || deal.quoteId !== where.quoteId) throw new Error('Concurrent Deal link change');
      deal.quoteId = data.quoteId;
      return deal;
    });
    let tail = Promise.resolve();
    mockDb.$transaction.mockImplementation(async (work) => {
      const previous = tail;
      let release!: () => void;
      tail = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const snapshot = deals.map((deal) => ({ ...deal }));
      try { return await work(mockDb); }
      catch (error) { deals = snapshot; throw error; }
      finally { release(); }
    });
    createSpy = jest.spyOn(projectsRepository, 'create').mockImplementation(async () => {
      const deal = { id: `deal-${deals.length + 1}`, quoteId: 'quote-1', clientId: 'client-1', leadId: 'lead-1', deletedAt: null };
      deals.push(deal);
      return deal as any;
    });
  });

  afterEach(() => createSpy.mockRestore());

  it('replays concurrent conversion against the Quote lock without a second Deal or event', async () => {
    const onCreated = jest.fn().mockResolvedValue(undefined);
    const [first, second] = await Promise.all([
      projectsRepository.createFromQuote('tenant-1', 'quote-1', 'user-1', onCreated),
      projectsRepository.createFromQuote('tenant-1', 'quote-1', 'user-1', onCreated),
    ]);

    expect(first?.id).toBe('deal-1');
    expect(second?.id).toBe('deal-1');
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith(mockDb, expect.objectContaining({ id: 'deal-1' }));
    expect(mockDb.quote.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'quote-1', tenantId: 'tenant-1' },
    }));
  });

  it('rolls the new Deal back when durable event enqueue fails', async () => {
    const onCreated = jest.fn().mockRejectedValue(new Error('outbox unavailable'));
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1', 'user-1', onCreated))
      .rejects.toThrow('outbox unavailable');
    expect(deals).toHaveLength(0);
  });

  it('adopts the tenant-owned mirrored Deal instead of creating another one', async () => {
    mockDb.quote.findFirst.mockResolvedValue(quote({ proposals: [{ id: 'proposal-1', projectId: 'deal-1' }] }));
    deals.push({ id: 'deal-1', quoteId: null, clientId: 'client-1', leadId: 'lead-1', deletedAt: null });
    mockDb.project.findMany.mockResolvedValue([]);
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', quoteId: null, clientId: 'client-1', leadId: 'lead-1' });
    const onCreated = jest.fn();

    const result = await projectsRepository.createFromQuote('tenant-1', 'quote-1', 'user-1', onCreated);

    expect(result?.id).toBe('deal-1');
    expect(mockDb.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null },
    }));
    expect(mockDb.project.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null, quoteId: null },
      data: { quoteId: 'quote-1' },
    }));
    expect(createSpy).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('refuses a conflicting or cross-tenant mirrored Deal', async () => {
    mockDb.quote.findFirst.mockResolvedValue(quote({ proposals: [{ id: 'proposal-1', projectId: 'foreign-deal' }] }));
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('linked Deal is missing');
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('does not adopt a same-tenant Deal from another organization', async () => {
    deals.push({ id: 'deal-1', quoteId: 'quote-1', clientId: 'client-2', leadId: 'lead-1', deletedAt: null });
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('linked Deal belongs to a different organization');

    deals = [];
    mockDb.project.findMany.mockResolvedValue([]);
    mockDb.quote.findFirst.mockResolvedValue(quote({ proposals: [{ id: 'proposal-1', projectId: 'deal-2' }] }));
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-2', quoteId: null, clientId: 'client-2', leadId: 'lead-1' });
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('linked Deal belongs to a different organization');
    expect(mockDb.project.update).not.toHaveBeenCalled();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('rejects a Proposal organization outside this tenant before creating a Deal', async () => {
    mockDb.client.findFirst.mockResolvedValue(null);
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('Proposal organization does not belong to this tenant');
    expect(mockDb.client.findFirst).toHaveBeenCalledWith({
      where: { id: 'client-1', tenantId: 'tenant-1' }, select: { id: true },
    });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('keeps the tenant-owned Proposal Contact on a newly converted Deal', async () => {
    mockDb.quote.findFirst.mockResolvedValue(quote({
      proposals: [{ id: 'proposal-1', projectId: null, contactId: 'contact-1' }],
    }));
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });

    await projectsRepository.createFromQuote('tenant-1', 'quote-1');

    expect(mockDb.contact.findFirst).toHaveBeenCalledWith({
      where: { id: 'contact-1', tenantId: 'tenant-1' },
      select: { id: true, companyId: true },
    });
    expect(createSpy).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      clientId: 'client-1', contactId: 'contact-1', quoteId: 'quote-1',
    }), undefined, mockDb);
    expect(mockDb.contactDeal.create).toHaveBeenCalledWith({
      data: { tenantId: 'tenant-1', contactId: 'contact-1', dealId: 'deal-1', role: 'Decision Maker', isPrimary: true },
    });
  });

  it('rejects a Proposal Contact from another tenant or organization', async () => {
    mockDb.quote.findFirst.mockResolvedValue(quote({
      proposals: [{ id: 'proposal-1', projectId: null, contactId: 'foreign-contact' }],
    }));

    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('Proposal Contact is missing');
    mockDb.contact.findFirst.mockResolvedValue({ id: 'foreign-contact', companyId: 'client-2' });
    await expect(projectsRepository.createFromQuote('tenant-1', 'quote-1'))
      .rejects.toThrow('different organization');
    expect(createSpy).not.toHaveBeenCalled();
    expect(mockDb.contactDeal.create).not.toHaveBeenCalled();
  });
});
