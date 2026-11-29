const mockProjectsRepository = {
  create: jest.fn(),
  createFromQuote: jest.fn(),
  findById: jest.fn(),
  findMany: jest.fn(),
  update: jest.fn(),
  recalculateFinancials: jest.fn(),
};

const mockDb = {
  client: { findFirst: jest.fn(), update: jest.fn() },
  contact: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
  contactDeal: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  lead: { findFirst: jest.fn(), update: jest.fn() },
  employee: { findFirst: jest.fn() },
  leadSource: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  proposal: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  pricingPlan: { findFirst: jest.fn() },
  invoice: { findFirst: jest.fn(), create: jest.fn() },
  customerSubscription: { upsert: jest.fn() },
  project: { update: jest.fn() },
  task: { findFirst: jest.fn(), create: jest.fn() },
  calendarEvent: { findFirst: jest.fn(), create: jest.fn() },
  email: { findFirst: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(),
};

const mockEventBus = { emit: jest.fn() };
const mockDomainEventOutbox = { enqueue: jest.fn() };
const mockActivityLogger = { log: jest.fn() };
const mockLiveInvoiceSyncService = { syncProjectInvoiceDraft: jest.fn() };
const mockIsLegacyRoofingAutomationEnabled = jest.fn();
const mockAutomationIdempotencyService = {
  buildKey: jest.fn((tenantId: string, eventName: string, entityType: string, entityId: string, actionType: string) =>
    `${tenantId}:${eventName}:${entityType}:${entityId}:${actionType}`),
  getByKey: jest.fn(),
  runOnce: jest.fn(async (_tenantId: string, _key: string, _metadata: unknown, action: () => Promise<unknown>): Promise<{ executed: boolean; result?: unknown; skippedReason?: string }> => ({
    executed: true,
    result: await action(),
  })),
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/projects/projects.repository', () => ({
  projectsRepository: mockProjectsRepository,
}));
jest.mock('../../src/modules/projects/live-invoice-sync.service', () => ({
  liveInvoiceSyncService: mockLiveInvoiceSyncService,
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: mockIsLegacyRoofingAutomationEnabled,
}));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  automationIdempotencyService: mockAutomationIdempotencyService,
}));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: mockEventBus }));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({ domainEventOutbox: mockDomainEventOutbox }));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: mockActivityLogger,
}));

import { projectsService } from '../../src/modules/projects/projects.service';

const dealReadAccess = {
  permissions: ['projects.view', 'clients.view', 'contacts.view', 'leads.view', 'quotes.view', 'tasks.view', 'emails.view', 'invoices.view', 'payments.view', 'subscriptions.view'],
  enabledModules: ['projects', 'clients', 'leads', 'finance', 'tasks', 'letterbox'],
  isSystemAdmin: false,
};

function dealRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'deal-1',
    tenantId: 'tenant-1',
    name: 'Acme expansion',
    organizationName: 'Acme Software',
    clientId: 'client-1',
    contactId: 'contact-1',
    leadId: 'lead-1',
    dealOwnerId: 'employee-1',
    sourceId: 'source-1',
    dealStatus: 'Qualification',
    expectedDealValue: 10000,
    dealValue: 10000,
    contractValue: 10000,
    expectedClosureDate: new Date('2026-06-15T00:00:00.000Z'),
    status: 'ACTIVE',
    updatedAt: new Date('2026-09-28T12:00:00.000Z'),
    projectTasks: [],
    contacts: [{ contactId: 'contact-1', contact: { id: 'contact-1', contactName: 'Ava Buyer', email: 'ava@example.test' }, isPrimary: true }],
    ...overrides,
  } as any;
}

describe('Sales CRM deal pipeline hardening', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDomainEventOutbox.enqueue.mockReset();
    mockAutomationIdempotencyService.runOnce.mockReset();
    mockAutomationIdempotencyService.runOnce.mockImplementation(async (_tenantId, _key, _metadata, action) => ({
      executed: true, result: await action(),
    }));
    mockAutomationIdempotencyService.getByKey.mockReset();
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockDb.contact.findMany.mockResolvedValue([]);
    mockDb.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    mockDb.employee.findFirst.mockResolvedValue({ id: 'employee-1' });
    mockDb.leadSource.findFirst.mockResolvedValue({ id: 'source-1' });
    mockDb.quote.findFirst.mockResolvedValue(null);
    mockDb.quote.create.mockResolvedValue({ id: 'quote-1', quoteNumber: 'QT-2026-0001' });
    mockDb.proposal.findFirst.mockResolvedValue(null);
    mockDb.proposal.create.mockResolvedValue({ id: 'proposal-1', proposalNumber: 'PR-2026-0001' });
    mockDb.pricingPlan.findFirst.mockResolvedValue(null);
    mockDb.invoice.findFirst.mockResolvedValue(null);
    mockDb.invoice.create.mockResolvedValue({ id: 'invoice-1' });
    mockDb.customerSubscription.upsert.mockResolvedValue({ id: 'subscription-1' });
    mockDb.project.update.mockResolvedValue(dealRecord());
    mockDb.task.findFirst.mockResolvedValue(null);
    mockDb.task.create.mockResolvedValue({ id: 'task-1' });
    mockDb.calendarEvent.findFirst.mockResolvedValue(null);
    mockDb.calendarEvent.create.mockResolvedValue({ id: 'event-1', startTime: new Date('2026-06-15T10:00:00.000Z') });
    mockDb.email.findFirst.mockResolvedValue(null);
    mockDb.email.create.mockResolvedValue({ id: 'email-1' });
    mockDb.contactDeal.findFirst.mockResolvedValue({ id: 'contact-deal-1', isPrimary: true, role: 'Decision Maker' });
    mockDb.$transaction.mockImplementation(async (work) => work(mockDb));
    mockDomainEventOutbox.enqueue.mockResolvedValue(undefined);

    mockProjectsRepository.create.mockResolvedValue(dealRecord());
    mockProjectsRepository.createFromQuote.mockResolvedValue(dealRecord({ quoteId: 'quote-1' }));
    mockProjectsRepository.update.mockResolvedValue(dealRecord({ dealStatus: 'Proposal Sent' }));
    mockProjectsRepository.findById.mockResolvedValue(dealRecord());
    mockProjectsRepository.findMany.mockResolvedValue({ data: [dealRecord()], total: 1 });
    mockProjectsRepository.recalculateFinancials.mockResolvedValue({});
    mockLiveInvoiceSyncService.syncProjectInvoiceDraft.mockResolvedValue({});
    mockIsLegacyRoofingAutomationEnabled.mockResolvedValue(false);
  });

  it('creates a tenant-scoped deal and durably enqueues a Sales CRM deal.created event', async () => {
    const deal = await projectsService.createDeal('tenant-1', {
      name: 'Acme expansion',
      clientId: 'client-1',
      contactId: 'contact-1',
      leadId: 'lead-1',
      dealOwnerId: 'employee-1',
      sourceId: 'source-1',
      expectedDealValue: 10000,
      dealStatus: 'Qualification',
    }, 'user-1');

    expect(deal.id).toBe('deal-1');
    expect(mockDb.client.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'client-1', tenantId: 'tenant-1' } }));
    expect(mockDb.contact.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'contact-1', tenantId: 'tenant-1' } }));
    expect(mockProjectsRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      name: 'Acme expansion',
      dealStatus: 'Qualification',
      projectType: 'OTHER',
    }), 'user-1', mockDb);
    expect(mockDomainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'deal.created', expect.objectContaining({
      tenantId: 'tenant-1',
      dealId: 'deal-1',
      stageName: 'Qualification',
    }), { entityType: 'Deal', entityId: 'deal-1', dedupeKey: 'deal.created:deal-1' });
    expect(mockEventBus.emit).not.toHaveBeenCalled();
  });

  it('does not create a legacy draft invoice when Sales lead qualification creates a deal', async () => {
    await projectsService.createDeal('tenant-sales', {
      name: 'QA-20260928-agent3-software-deal',
      leadId: 'lead-1',
      clientId: 'client-1',
      contactId: 'contact-1',
      dealStatus: 'Qualification',
      expectedDealValue: 12500,
    }, 'user-1');

    expect(mockProjectsRepository.recalculateFinancials).toHaveBeenCalledWith('deal-1', 'tenant-sales');
    expect(mockLiveInvoiceSyncService.syncProjectInvoiceDraft).not.toHaveBeenCalled();
    expect(mockIsLegacyRoofingAutomationEnabled).not.toHaveBeenCalled();
  });

  it('keeps Sales deal reads, updates, and stage transitions free of legacy invoice sync', async () => {
    await projectsService.getDealById('deal-1', 'tenant-sales', dealReadAccess);
    await projectsService.updateDeal('deal-1', 'tenant-sales', {
      name: 'QA-20260928-agent3-updated-deal',
    }, 'user-1');
    await projectsService.moveDealStage('deal-1', 'tenant-sales', 'Qualification', {}, 'user-1');

    expect(mockLiveInvoiceSyncService.syncProjectInvoiceDraft).not.toHaveBeenCalled();
    expect(mockIsLegacyRoofingAutomationEnabled).not.toHaveBeenCalled();
  });

  it('serializes related email sizes after stage automation creates a draft', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({
      emails: [{ id: 'email-1', subject: 'Demo confirmation', size: 1024n }],
    }));

    const detail = await projectsService.getDealById('deal-1', 'tenant-1', dealReadAccess);

    expect((detail as any).emails[0].size).toBe('1024');
    expect(() => JSON.stringify(detail)).not.toThrow();
  });

  it('does not disclose linked modules to a Deal-only role', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({
      tasks: [{ id: 'task-1', title: 'Private follow-up' }],
      emails: [{ id: 'email-1', subject: 'Private email', size: 1024n }],
      invoices: [{ id: 'invoice-1', total: 1000 }],
      payments: [{ id: 'payment-1', amount: 500 }],
      customerSubscriptions: [{ id: 'subscription-1' }],
      quote: { id: 'quote-1', total: 1000 },
      _count: { invoices: 1, payments: 1 },
    }));

    const detail = await projectsService.getDealById('deal-1', 'tenant-1', {
      permissions: ['projects.view'], enabledModules: dealReadAccess.enabledModules, isSystemAdmin: false,
    });

    for (const relation of ['tasks', 'emails', 'invoices', 'payments', 'customerSubscriptions', 'quote']) {
      expect(detail).not.toHaveProperty(relation);
    }
    expect((detail as any)._count).not.toHaveProperty('invoices');
    expect((detail as any)._count).not.toHaveProperty('payments');
  });

  it('allows legacy project invoice sync only when roofing automation is explicitly enabled', async () => {
    mockIsLegacyRoofingAutomationEnabled.mockResolvedValue(true);

    await projectsService.create('tenant-roofing', {
      name: 'QA-20260928-agent3-legacy-project',
    }, 'user-1');

    expect(mockIsLegacyRoofingAutomationEnabled).toHaveBeenCalledWith('tenant-roofing');
    expect(mockLiveInvoiceSyncService.syncProjectInvoiceDraft).toHaveBeenCalledWith(
      'tenant-roofing',
      'deal-1',
      undefined,
    );
  });

  it('rejects cross-tenant deal relationships before creating side effects', async () => {
    mockDb.client.findFirst.mockResolvedValueOnce(null);

    await expect(projectsService.createDeal('tenant-1', {
      name: 'Bad deal',
      clientId: 'other-client',
      contactId: 'contact-1',
    })).rejects.toThrow('Linked account does not belong to this tenant');

    expect(mockProjectsRepository.create).not.toHaveBeenCalled();
  });

  it('requires an explicit Contact when a Deal email matches multiple people', async () => {
    mockDb.contact.findMany.mockResolvedValue([
      { id: 'contact-1', companyId: 'client-1' },
      { id: 'contact-2', companyId: 'client-1' },
    ]);

    await expect(projectsService.createDeal('tenant-1', {
      name: 'Ambiguous buyer', clientId: 'client-1',
      email: 'buyer@example.test', phone: '+14165550100',
    })).rejects.toThrow('Multiple Contacts use this email address');

    expect(mockDb.contact.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', email: { equals: 'buyer@example.test', mode: 'insensitive' } },
      take: 2,
    });
    expect(mockDb.contact.create).not.toHaveBeenCalled();
    expect(mockProjectsRepository.create).not.toHaveBeenCalled();
    expect(mockDomainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('returns a Sales CRM-safe deal projection without legacy project fields', async () => {
    mockProjectsRepository.findMany.mockResolvedValue({
      total: 1,
      data: [dealRecord({
        roofType: 'Legacy value',
        jobSiteAddress: 'Legacy value',
        claimNumber: 'Legacy value',
        projectInspections: [{ id: 'inspection-1' }],
        projectTasks: [{ id: 'task-1', title: 'Follow up' }],
        _count: { projectInspections: 1, projectTasks: 1 },
      })],
    });

    const result = await projectsService.getDeals('tenant-1', { limit: 20 });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({ id: 'deal-1', projectTasks: [{ id: 'task-1', title: 'Follow up' }] });
    expect(result.data[0]).not.toHaveProperty('roofType');
    expect(result.data[0]).not.toHaveProperty('jobSiteAddress');
    expect(result.data[0]).not.toHaveProperty('claimNumber');
    expect(result.data[0]).not.toHaveProperty('projectInspections');
    expect((result.data[0] as any)._count).not.toHaveProperty('projectInspections');
  });

  it('keeps the proposal-to-deal Sales endpoint free of legacy project fields', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({
      quoteId: 'quote-1',
      roofType: 'Legacy value',
      projectInspections: [{ id: 'inspection-1' }],
    }));

    const deal = await projectsService.createDealFromQuote('tenant-1', 'quote-1', 'user-1');

    expect(deal).toMatchObject({ id: 'deal-1', quoteId: 'quote-1' });
    expect(deal).not.toHaveProperty('roofType');
    expect(deal).not.toHaveProperty('projectInspections');
  });

  it('requires a lost reason before marking a deal lost', async () => {
    mockProjectsRepository.findById.mockResolvedValueOnce(dealRecord({ lostReason: null }));

    await expect(projectsService.markDealLost('deal-1', 'tenant-1', {}, 'user-1'))
      .rejects.toThrow('Lost reason is required when a deal is marked Lost');
  });

  it('proposal stage automation schedules a follow-up without fabricating sent documents', async () => {
    let firstRead = true;
    mockProjectsRepository.findById.mockImplementation(async () => {
      if (firstRead) {
        firstRead = false;
        return dealRecord({ dealStatus: 'Qualification' });
      }
      return dealRecord({ dealStatus: 'Proposal Sent' });
    });

    await projectsService.moveDealStage('deal-1', 'tenant-1', 'Proposal Sent', {}, 'user-1');

    expect(mockDb.quote.create).not.toHaveBeenCalled();
    const event = mockDomainEventOutbox.enqueue.mock.calls.find((call) => call[1] === 'deal.stageChanged')?.[2];
    expect(event).toMatchObject({ tenantId: 'tenant-1', dealId: 'deal-1', newStageName: 'Proposal Sent' });
    await projectsService.processDealStageChange(event);

    expect(mockDb.quote.create).not.toHaveBeenCalled();
    expect(mockDb.quote.update).not.toHaveBeenCalled();
    expect(mockDb.proposal.create).not.toHaveBeenCalled();
    expect(mockDb.proposal.update).not.toHaveBeenCalled();
    expect(mockDb.project.update).not.toHaveBeenCalled();
    expect(mockDb.task.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        createdById: 'employee-1',
        title: expect.stringContaining('Follow up on proposal'),
        description: expect.stringContaining('Confirm proposal delivery'),
        referenceDoctype: 'DealAutomation',
        referenceDocname: 'deal-1:proposal-follow-up',
      }),
    }));
    expect(mockDb.employee.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        isActive: true,
        OR: [{ id: 'user-1' }, { userId: 'user-1' }],
      },
      select: { id: true },
    });

    mockDb.task.findFirst.mockResolvedValue({ id: 'task-1' });
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Proposal Sent' }));

    await projectsService.processDealStageChange(event);

    expect(mockDb.quote.create).not.toHaveBeenCalled();
    expect(mockDb.proposal.create).not.toHaveBeenCalled();
    expect(mockDb.task.create).toHaveBeenCalledTimes(1);
  });

  it('does not write a User ID into an Employee creator foreign key', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Proposal Sent', createdById: 'user-other' }));
    mockDb.employee.findFirst.mockResolvedValue(null);

    await projectsService.processDealStageChange({
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme',
      newStageName: 'Proposal Sent', changedById: 'user-other',
    });

    expect(mockDb.task.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ createdById: null }),
    }));
  });

  it('resolves the tenant employee creator for an automated demo meeting', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Demo Scheduled', createdById: 'user-1' }));

    await projectsService.processDealStageChange({
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme',
      newStageName: 'Demo Scheduled', changedById: 'user-1',
    });

    expect(mockDb.calendarEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ createdById: 'employee-1' }),
    }));
  });

  it('reuses a scheduled deal meeting instead of creating a duplicate demo', async () => {
    const booked = { id: 'meeting-1', startTime: new Date('2099-12-01T19:00:00Z'), endTime: new Date('2099-12-01T20:00:00Z') };
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Demo Scheduled' }));
    mockDb.calendarEvent.findFirst.mockResolvedValue(booked);

    await projectsService.processDealStageChange({
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme',
      newStageName: 'Demo Scheduled', changedById: 'user-1',
    });

    expect(mockDb.calendarEvent.create).not.toHaveBeenCalled();
    expect(mockDb.calendarEvent.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: expect.arrayContaining([{ referenceDoctype: 'Deal', referenceDocname: 'deal-1' }]) }),
    }));
    expect(mockDb.task.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ title: expect.stringContaining('Prepare demo') }),
    }));
  });

  it('does not mark an existing draft quote or proposal as sent on a stage change', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Proposal Sent', quoteId: 'quote-1' }));
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', status: 'DRAFT' });
    mockDb.proposal.findFirst.mockResolvedValue({ id: 'proposal-1', status: 'DRAFT' });

    await projectsService.processDealStageChange({
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme', newStageName: 'Proposal Sent',
    });

    expect(mockDb.quote.create).not.toHaveBeenCalled();
    expect(mockDb.quote.update).not.toHaveBeenCalled();
    expect(mockDb.proposal.create).not.toHaveBeenCalled();
    expect(mockDb.proposal.update).not.toHaveBeenCalled();
    expect(mockDb.task.create).toHaveBeenCalledTimes(1);
  });

  it('won automation updates lifecycle without duplicating sales tasks or inventing financial records', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({
      dealStatus: 'Won', quoteId: null, customFields: null,
      client: { id: 'client-1', internalNotes: 'Keep existing notes' },
    }));

    await projectsService.processDealWon({ tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1' });

    expect(mockDb.client.update).toHaveBeenCalledWith({
      where: { id_tenantId: { id: 'client-1', tenantId: 'tenant-1' } },
      data: {
        status: 'ACTIVE',
        lifecycleStage: 'ONBOARDING',
        nextFollowUp: expect.any(Date),
      },
    });
    expect(mockDb.lead.update).toHaveBeenCalledWith({
      where: { id_tenantId: { id: 'lead-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({
        status: 'WON', converted: true, convertedToClientId: 'client-1', convertedToDealId: 'deal-1',
      }),
    });
    expect(mockDb.project.update).toHaveBeenCalledWith({
      where: { id: 'deal-1' },
      data: { status: 'COMPLETED', closedDate: expect.any(Date) },
    });
    expect(mockDb.task.create).not.toHaveBeenCalled();
    expect(mockDb.pricingPlan.findFirst).not.toHaveBeenCalled();
    expect(mockDb.invoice.findFirst).not.toHaveBeenCalled();
    expect(mockDb.invoice.create).not.toHaveBeenCalled();
    expect(mockDb.customerSubscription.upsert).not.toHaveBeenCalled();
    const loggedEntityTypes = mockActivityLogger.log.mock.calls.map((call) => call[0].entityType);
    expect(loggedEntityTypes).not.toContain('Invoice');
    expect(loggedEntityTypes).not.toContain('CustomerSubscription');
  });

  it('a linked quote and pricing details do not authorize won-stage financial creation', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({
      dealStatus: 'Won',
      quoteId: 'quote-1',
      quote: { id: 'quote-1', status: 'SENT', items: [{ description: 'Real line item', quantity: 1, unitPrice: 10000 }] },
      customFields: { pricingPlanId: 'plan-1', billingCycle: 'ANNUAL' },
    }));
    mockDb.pricingPlan.findFirst.mockResolvedValue({ id: 'plan-1', planName: 'Professional', annualPrice: 10000 });

    await projectsService.processDealWon({ tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1' });

    expect(mockDb.client.update).toHaveBeenCalledTimes(1);
    expect(mockDb.task.create).not.toHaveBeenCalled();
    expect(mockDb.invoice.create).not.toHaveBeenCalled();
    expect(mockDb.customerSubscription.upsert).not.toHaveBeenCalled();
  });

  it('rolls back a deal update when its durable event cannot be recorded', async () => {
    let stored = dealRecord();
    mockDb.$transaction.mockImplementation(async (work) => {
      const before = stored;
      try {
        return await work(mockDb);
      } catch (error) {
        stored = before;
        throw error;
      }
    });
    mockProjectsRepository.findById.mockImplementation(async () => stored);
    mockProjectsRepository.update.mockImplementation(async (_id, _tenantId, changes) => {
      stored = { ...stored, ...changes, updatedAt: new Date(stored.updatedAt.getTime() + 1) };
      return stored;
    });
    mockDomainEventOutbox.enqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    const update = projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Negotiation' });
    await expect(update).rejects.toThrow('Deal automation event could not be recorded');
    await expect(update).rejects.toMatchObject({ statusCode: 503 });
    expect(stored.dealStatus).toBe('Qualification');
    expect(mockProjectsRepository.recalculateFinancials).not.toHaveBeenCalled();
    expect(mockDb.task.create).not.toHaveBeenCalled();
  });

  it('does not commit a newly created deal when the created event enqueue fails', async () => {
    let persisted = false;
    mockDb.$transaction.mockImplementation(async (work) => {
      const before = persisted;
      try {
        return await work(mockDb);
      } catch (error) {
        persisted = before;
        throw error;
      }
    });
    mockProjectsRepository.create.mockImplementation(async () => {
      persisted = true;
      return dealRecord();
    });
    mockDomainEventOutbox.enqueue.mockRejectedValueOnce(new Error('outbox unavailable'));

    const create = projectsService.createDeal('tenant-1', { name: 'New deal', clientId: 'client-1', contactId: 'contact-1' });
    await expect(create).rejects.toThrow('Deal automation event could not be recorded');
    await expect(create).rejects.toMatchObject({ statusCode: 503 });
    expect(persisted).toBe(false);
    expect(mockProjectsRepository.recalculateFinancials).not.toHaveBeenCalled();
    expect(mockDomainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'deal.created', expect.objectContaining({ tenantId: 'tenant-1' }), expect.anything());
  });

  it('does not enqueue the same stage event when the target stage is unchanged', async () => {
    const unchanged = dealRecord({ dealStatus: 'Negotiation' });
    mockProjectsRepository.findById.mockResolvedValue(unchanged);
    mockProjectsRepository.update.mockResolvedValue(unchanged);

    await projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Negotiation' });

    expect(mockDomainEventOutbox.enqueue).not.toHaveBeenCalled();
    expect(mockProjectsRepository.update).toHaveBeenCalledWith('deal-1', 'tenant-1', expect.objectContaining({ dealStatus: 'Negotiation' }), mockDb, unchanged.updatedAt);
  });

  it('gives each real stage cycle a distinct dedupe key', async () => {
    let stored = dealRecord();
    mockProjectsRepository.findById.mockImplementation(async () => stored);
    mockProjectsRepository.update.mockImplementation(async (_id, _tenantId, changes) => {
      stored = { ...stored, ...changes, updatedAt: new Date(stored.updatedAt.getTime() + 1) };
      return stored;
    });

    await projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Negotiation' });
    await projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Qualification' });
    await projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Negotiation' });

    const stageEvents = mockDomainEventOutbox.enqueue.mock.calls.filter((call) => call[1] === 'deal.stageChanged');
    expect(stageEvents).toHaveLength(3);
    expect(new Set(stageEvents.map((call) => call[3].dedupeKey)).size).toBe(3);
    expect(stageEvents.map((call) => call[2].newStageName)).toEqual(['Negotiation', 'Qualification', 'Negotiation']);
    expect(stageEvents.every((call) => call[2].tenantId === 'tenant-1')).toBe(true);
  });

  it('rejects a cross-tenant deal ID before writing or enqueuing', async () => {
    mockProjectsRepository.findById.mockResolvedValue(null);

    const update = projectsService.updateDeal('deal-other', 'tenant-1', { dealStatus: 'Won' });
    await expect(update).rejects.toThrow('Deal not found');
    await expect(update).rejects.toMatchObject({ statusCode: 404 });
    expect(mockProjectsRepository.findById).toHaveBeenCalledWith('deal-other', 'tenant-1', mockDb);
    expect(mockProjectsRepository.update).not.toHaveBeenCalled();
    expect(mockDomainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('does not enqueue when a stale source version loses the conditional update', async () => {
    mockProjectsRepository.update.mockRejectedValueOnce({ code: 'P2025' });

    const update = projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Negotiation' });
    await expect(update).rejects.toThrow('Deal changed while you were editing it');
    await expect(update).rejects.toMatchObject({ statusCode: 409 });
    expect(mockDomainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('records won, value, and owner changes from one tenant-scoped source mutation', async () => {
    mockProjectsRepository.update.mockResolvedValue(dealRecord({
      dealStatus: 'Won', dealValue: 12000, expectedDealValue: 12000, contractValue: 12000,
      dealOwnerId: 'employee-2', status: 'COMPLETED',
    }));

    await projectsService.updateDeal('deal-1', 'tenant-1', {
      dealStatus: 'Won', dealValue: 12000, dealOwnerId: 'employee-2', status: 'COMPLETED',
    });

    const names = mockDomainEventOutbox.enqueue.mock.calls.map((call) => call[1]);
    expect(names).toEqual(['deal.stageChanged', 'deal.won', 'deal.valueChanged', 'deal.ownerChanged']);
    expect(mockDomainEventOutbox.enqueue.mock.calls.every((call) => call[0] === mockDb && call[2].tenantId === 'tenant-1')).toBe(true);
    expect(mockAutomationIdempotencyService.runOnce).not.toHaveBeenCalled();
  });

  it('records a true change to zero Deal value', async () => {
    mockProjectsRepository.update.mockResolvedValue(dealRecord({ dealValue: 0, expectedDealValue: 10000, contractValue: 10000 }));

    await projectsService.updateDeal('deal-1', 'tenant-1', { dealValue: 0 });

    expect(mockDomainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'deal.valueChanged', expect.objectContaining({
      tenantId: 'tenant-1', previousValue: 10000, newValue: 0,
    }), expect.anything());
  });

  it('records a lost transition with its reason inside the transaction', async () => {
    mockProjectsRepository.update.mockResolvedValue(dealRecord({ dealStatus: 'Lost', lostReason: 'Budget', status: 'CANCELLED' }));

    await projectsService.updateDeal('deal-1', 'tenant-1', { dealStatus: 'Lost', lostReason: 'Budget', status: 'CANCELLED' });

    expect(mockDomainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'deal.lost', expect.objectContaining({
      tenantId: 'tenant-1', dealId: 'deal-1', lostReason: 'Budget',
    }), expect.objectContaining({ entityType: 'Deal', entityId: 'deal-1' }));
  });

  it('does not run a superseded stage workflow or read a Deal from another tenant', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Won' }));
    await projectsService.processDealStageChange({
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme', newStageName: 'Proposal Sent',
    });
    expect(mockAutomationIdempotencyService.runOnce).not.toHaveBeenCalled();
    expect(mockDb.quote.create).not.toHaveBeenCalled();

    mockProjectsRepository.findById.mockResolvedValueOnce(null);
    await projectsService.processDealStageChange({
      tenantId: 'tenant-other', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme', newStageName: 'Won',
    });
    expect(mockProjectsRepository.findById).toHaveBeenCalledWith('deal-1', 'tenant-other');
    expect(mockAutomationIdempotencyService.runOnce).not.toHaveBeenCalled();
  });

  it('keeps durable delivery pending while another stage workflow claim is active', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Negotiation' }));
    mockAutomationIdempotencyService.runOnce.mockResolvedValueOnce({ executed: false, skippedReason: 'in_progress' });
    mockAutomationIdempotencyService.getByKey.mockResolvedValueOnce({ status: 'PROCESSING' });
    const event = {
      tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Acme', newStageName: 'Negotiation',
    };

    await expect(projectsService.processDealStageChange(event)).rejects.toThrow('still pending');
    expect(mockAutomationIdempotencyService.getByKey).toHaveBeenCalledWith(
      'tenant-1', 'tenant-1:deal.stageChanged:Deal:deal-1:stage-workflow:negotiation',
    );

    mockAutomationIdempotencyService.runOnce.mockResolvedValueOnce({ executed: false, skippedReason: 'duplicate' });
    mockAutomationIdempotencyService.getByKey.mockResolvedValueOnce({ status: 'COMPLETED' });
    await expect(projectsService.processDealStageChange(event)).resolves.toBeUndefined();
  });

  it('routes a converted won Deal through the same durable stage claim', async () => {
    mockProjectsRepository.findById.mockResolvedValue(dealRecord({ dealStatus: 'Won' }));
    mockAutomationIdempotencyService.runOnce.mockResolvedValueOnce({ executed: false, skippedReason: 'duplicate' });
    mockAutomationIdempotencyService.getByKey.mockResolvedValueOnce({ status: 'COMPLETED' });

    await projectsService.processDealWon({ tenantId: 'tenant-1', dealId: 'deal-1', projectId: 'deal-1' });

    expect(mockAutomationIdempotencyService.runOnce).toHaveBeenCalledWith(
      'tenant-1', 'tenant-1:deal.stageChanged:Deal:deal-1:stage-workflow:won',
      expect.objectContaining({ actionType: 'stage-workflow:won' }), expect.any(Function),
    );
  });

  it('leaves legacy roofing Deal events to the legacy workflow', async () => {
    mockIsLegacyRoofingAutomationEnabled.mockResolvedValue(true);
    await projectsService.processDealStageChange({
      tenantId: 'tenant-roof', dealId: 'deal-1', projectId: 'deal-1', dealName: 'Roof job', newStageName: 'Won',
    });
    await projectsService.processDealWon({ tenantId: 'tenant-roof', dealId: 'deal-1', projectId: 'deal-1' });
    expect(mockProjectsRepository.findById).not.toHaveBeenCalled();
    expect(mockAutomationIdempotencyService.runOnce).not.toHaveBeenCalled();
  });
});
