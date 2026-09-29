const mockActivityLog = jest.fn();
const mockEventOn = jest.fn();
const mockEventEmit = jest.fn();
const mockOutboxEnqueue = jest.fn();
const mockBookkeepingSetup = jest.fn();
const mockBookkeepingSync = jest.fn();
const mockCanonicalRecordPayment = jest.fn();

const mockTx = {
  client: {
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  },
  contact: { findFirst: jest.fn() },
  project: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn() },
  proposal: { findFirst: jest.fn() },
  employee: { findFirst: jest.fn() },
  pricingPlan: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), upsert: jest.fn() },
  customerSubscription: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    aggregate: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
  },
  invoice: { findFirst: jest.fn(), findMany: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), updateMany: jest.fn() },
  task: { findFirst: jest.fn(), create: jest.fn() },
};

const mockPrisma = {
  ...mockTx,
  tenant: { findFirst: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), findMany: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: mockActivityLog },
}));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: mockEventOn, emit: mockEventEmit },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: mockOutboxEnqueue },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('../../src/modules/accounting-engine', () => ({
  bookkeepingService: {
    setupIfEmpty: mockBookkeepingSetup,
    syncInvoicePayment: mockBookkeepingSync,
  },
}));
jest.mock('../../src/modules/invoices/invoices.repository', () => ({
  invoicesRepository: { recordPayment: mockCanonicalRecordPayment },
}));

import { BillingService } from '../../src/modules/billing/billing.service';

describe('BillingService production integrity', () => {
  const tenantId = 'tenant-a';
  const invoice = {
    id: 'invoice-a',
    tenantId,
    invoiceNumber: 'INV-100',
    clientId: 'client-a',
    projectId: 'deal-a',
    quoteId: 'quote-a',
    total: 500,
    amountPaid: 0,
    amountDue: 500,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx));
    mockBookkeepingSetup.mockResolvedValue(undefined);
    mockBookkeepingSync.mockResolvedValue({ id: 'ledger-a' });
    mockOutboxEnqueue.mockResolvedValue(undefined);
    mockTx.client.findFirst.mockResolvedValue({ id: 'client-a' });
    mockTx.client.updateMany.mockResolvedValue({ count: 1 });
    mockTx.contact.findFirst.mockResolvedValue({ id: 'contact-a', companyId: 'client-a' });
    mockTx.project.findFirst.mockResolvedValue({ id: 'deal-a', clientId: 'client-a' });
    mockTx.quote.findFirst.mockResolvedValue({ id: 'quote-a', clientId: 'client-a' });
    mockTx.proposal.findFirst.mockResolvedValue({ quoteId: 'quote-a' });
    mockTx.employee.findFirst.mockResolvedValue({ id: 'employee-a' });
    mockTx.pricingPlan.findFirst.mockResolvedValue({ id: 'plan-a', planName: 'Professional', isActive: true, monthlyPrice: 100, annualPrice: 1000, setupFee: 0 });
    mockPrisma.tenant.findFirst.mockResolvedValue({ settings: {} });
    mockTx.customerSubscription.findFirst.mockResolvedValue(null);
    mockTx.customerSubscription.findMany.mockResolvedValue([]);
    mockTx.customerSubscription.count.mockResolvedValue(0);
    mockTx.customerSubscription.aggregate.mockResolvedValue({ _sum: { mrr: null, arr: null } });
    mockTx.customerSubscription.updateMany.mockResolvedValue({ count: 1 });
    mockTx.invoice.findMany.mockResolvedValue([]);
    mockTx.invoice.findFirst.mockResolvedValue({ status: 'PARTIALLY_PAID' });
    mockPrisma.invoice.findFirst.mockResolvedValue(invoice);
  });

  it('blocks a subscription linked to an Account outside the tenant', async () => {
    mockTx.client.findFirst.mockResolvedValue(null);
    const service = new BillingService();

    await expect(service.createSubscription(tenantId, {
      clientId: 'foreign-client',
      planName: 'Professional',
    })).rejects.toThrow('Account not found');

    expect(mockTx.client.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-client', tenantId },
      select: { id: true },
    });
    expect(mockTx.customerSubscription.create).not.toHaveBeenCalled();
  });

  it('does not invent a recurring subscription from an accepted proposal by default', async () => {
    const service = new BillingService();
    const createSubscription = jest.spyOn(service, 'createSubscription').mockResolvedValue({} as any);
    service.initializeProposalAcceptedHandler();
    const handler = mockEventOn.mock.calls.find(([event]) => event === 'proposal.accepted')?.[1];

    await handler({ tenantId, proposalId: 'proposal-a', quoteId: 'quote-a', quoteNumber: 'QT-100', leadId: 'lead-a', total: 500 });

    expect(mockPrisma.tenant.findFirst).toHaveBeenCalledWith({ where: { id: tenantId }, select: { settings: true } });
    expect(createSubscription).not.toHaveBeenCalled();
    expect(mockTx.pricingPlan.findFirst).not.toHaveBeenCalled();
    expect(mockTx.project.findFirst).not.toHaveBeenCalled();
  });

  it('uses a tenant-selected active plan for explicitly enabled proposal subscriptions', async () => {
    mockPrisma.tenant.findFirst.mockResolvedValue({ settings: { billing: { autoCreateSubscriptionOnProposalAccepted: true, proposalAcceptedPricingPlanId: 'plan-a' } } });
    mockTx.project.findFirst.mockResolvedValue({ id: 'deal-a', clientId: 'client-a', contactId: 'contact-a' });
    const service = new BillingService();
    const createSubscription = jest.spyOn(service, 'createSubscription').mockResolvedValue({} as any);
    service.initializeProposalAcceptedHandler();
    const handler = mockEventOn.mock.calls.find(([event]) => event === 'proposal.accepted')?.[1];

    await handler({ tenantId, proposalId: 'proposal-a', quoteId: 'quote-a', quoteNumber: 'QT-100', leadId: 'lead-a', total: 500 });

    expect(mockTx.pricingPlan.findFirst).toHaveBeenCalledWith({ where: { id: 'plan-a', tenantId, isActive: true } });
    expect(createSubscription).toHaveBeenCalledWith(tenantId, expect.objectContaining({
      clientId: 'client-a', projectId: 'deal-a', pricingPlanId: 'plan-a', planName: 'Professional',
    }), undefined);
    expect(createSubscription.mock.calls[0][1]).not.toHaveProperty('mrr');
  });

  it('propagates an enabled proposal billing failure for durable retry', async () => {
    mockPrisma.tenant.findFirst.mockResolvedValue({ settings: { billing: { autoCreateSubscriptionOnProposalAccepted: true } } });
    new BillingService().initializeProposalAcceptedHandler();
    const handler = mockEventOn.mock.calls.find(([event]) => event === 'proposal.accepted')?.[1];

    await expect(handler({ tenantId, proposalId: 'proposal-a', quoteId: 'quote-a', quoteNumber: 'QT-100' }))
      .rejects.toThrow('requires a pricing plan');
    expect(mockActivityLog).toHaveBeenCalledWith(expect.objectContaining({
      tenantId, entityId: 'proposal-a', module: 'billing',
    }));
  });

  it('paginates tenant subscriptions while calculating totals across every matching record', async () => {
    mockTx.customerSubscription.findMany.mockResolvedValue([{ id: 'subscription-51', tenantId }]);
    mockTx.customerSubscription.count.mockResolvedValueOnce(51).mockResolvedValueOnce(4);
    mockTx.customerSubscription.aggregate.mockResolvedValue({ _sum: { mrr: 9000, arr: 108000 } });
    const result = await new BillingService().listSubscriptions(tenantId, { page: '2', limit: '50', search: 'Acme', status: 'ACTIVE' });

    expect(mockTx.customerSubscription.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId, status: 'ACTIVE', OR: expect.any(Array) }),
      skip: 50,
      take: 50,
    }));
    expect(mockTx.customerSubscription.aggregate).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId, status: 'ACTIVE', AND: [{ status: { notIn: ['CANCELLED', 'EXPIRED'] } }] }),
      _sum: { mrr: true, arr: true },
    });
    expect(result).toEqual({
      data: [{ id: 'subscription-51', tenantId }],
      totals: { count: 51, mrr: 9000, arr: 108000, renewals: 4 },
      pagination: { page: 2, limit: 50, totalPages: 2, hasNextPage: false },
    });
  });

  it('does not overwrite an existing pricing plan when creating one with the same name', async () => {
    const service = new BillingService();
    await expect(service.upsertPricingPlan(tenantId, { planName: 'Professional', monthlyPrice: 100 }))
      .rejects.toThrow('already exists');
    expect(mockTx.pricingPlan.create).not.toHaveBeenCalled();
    expect(mockTx.pricingPlan.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId }) }));
  });

  it('does not create invented pricing plans when listing an empty tenant catalog', async () => {
    mockTx.pricingPlan.findMany.mockResolvedValue([]);
    await expect(new BillingService().listPricingPlans(tenantId)).resolves.toEqual([]);
    expect(mockTx.pricingPlan.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId } }));
    expect(mockTx.pricingPlan.create).not.toHaveBeenCalled();
    expect(mockTx.pricingPlan.upsert).not.toHaveBeenCalled();
  });

  it('rejects invalid pricing amounts and seat counts before creating a plan', async () => {
    mockTx.pricingPlan.findFirst.mockResolvedValue(null);
    const service = new BillingService();
    await expect(service.upsertPricingPlan(tenantId, { planName: 'New', monthlyPrice: -1 }))
      .rejects.toThrow('Monthly price');
    await expect(service.upsertPricingPlan(tenantId, { planName: 'New', monthlyPrice: 10, seatLimit: 1.5 }))
      .rejects.toThrow('Seat limit');
    expect(mockTx.pricingPlan.create).not.toHaveBeenCalled();
  });

  it('rejects impossible subscription dates and fractional seat counts', async () => {
    const service = new BillingService();
    await expect(service.createSubscription(tenantId, {
      clientId: 'client-a', startDate: 'invalid-date', planName: 'Professional',
    })).rejects.toThrow('renewal date must be after a valid start date');
    await expect(service.createSubscription(tenantId, {
      clientId: 'client-a', startDate: '2026-09-01', renewalDate: '2026-08-01', planName: 'Professional',
    })).rejects.toThrow('renewal date must be after a valid start date');
    await expect(service.createSubscription(tenantId, {
      clientId: 'client-a', startDate: '2026-09-01', renewalDate: '2026-10-01', planName: 'Professional', seats: 1.5,
    })).rejects.toThrow('Seats must be a positive whole number');
    expect(mockTx.customerSubscription.create).not.toHaveBeenCalled();
  });

  it('rejects inactive pricing plans and seat counts beyond the selected plan', async () => {
    const service = new BillingService();
    mockTx.pricingPlan.findFirst.mockResolvedValue({
      id: 'plan-a', planName: 'Professional', isActive: false, seatLimit: 5,
      monthlyPrice: 100, annualPrice: 1000, setupFee: 0,
    });
    await expect(service.createSubscription(tenantId, { clientId: 'client-a', pricingPlanId: 'plan-a', seats: 2 }))
      .rejects.toThrow('Pricing plan is inactive');

    mockTx.pricingPlan.findFirst.mockResolvedValue({
      id: 'plan-a', planName: 'Professional', isActive: true, seatLimit: 5,
      monthlyPrice: 100, annualPrice: 1000, setupFee: 0,
    });
    await expect(service.createSubscription(tenantId, { clientId: 'client-a', pricingPlanId: 'plan-a', seats: 6 }))
      .rejects.toThrow('Seats exceed the pricing plan limit');

    expect(mockTx.customerSubscription.create).not.toHaveBeenCalled();
  });

  it('blocks a cross-tenant Deal during subscription update before mutation', async () => {
    mockTx.customerSubscription.findFirst.mockResolvedValue({
      id: 'subscription-a',
      tenantId,
      clientId: 'client-a',
      projectId: null,
      contactId: null,
      quoteId: null,
      pricingPlanId: null,
      ownerId: null,
      billingCycle: 'MONTHLY',
      mrr: 100,
      arr: 1200,
      seats: 1,
      setupFee: 0,
      discountAmount: 0,
      taxRate: 0,
      startDate: new Date('2026-01-01'),
      renewalDate: new Date('2026-02-01'),
    });
    mockTx.project.findFirst.mockResolvedValue(null);
    const service = new BillingService();

    await expect(service.updateSubscription('subscription-a', tenantId, {
      projectId: 'foreign-deal',
    })).rejects.toThrow('Deal not found');

    expect(mockTx.project.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-deal', tenantId },
      select: { id: true, clientId: true },
    });
    expect(mockTx.customerSubscription.updateMany).not.toHaveBeenCalled();
  });

  it('qualifies status mutations by both subscription id and tenant id', async () => {
    mockTx.customerSubscription.updateMany.mockResolvedValue({ count: 0 });
    const service = new BillingService();

    await expect(service.setSubscriptionStatus('foreign-subscription', tenantId, 'PAUSED'))
      .rejects.toThrow('Subscription not found');

    expect(mockTx.customerSubscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'foreign-subscription', tenantId },
    }));
  });

  it('records payment, revenue, subscription activation, and bookkeeping through one canonical transaction callback', async () => {
    const payment = { id: 'payment-a', amount: 500, paymentDate: new Date('2026-09-28T00:00:00.000Z') };
    const subscription = { id: 'subscription-a', activatedAt: null };
    mockTx.customerSubscription.findFirst.mockResolvedValue(subscription);
    mockTx.invoice.findFirst
      .mockResolvedValueOnce(invoice)
      .mockResolvedValueOnce({ status: 'PAID' });
    mockCanonicalRecordPayment.mockImplementation(async (_id, _tenant, _data, onRecorded) => {
      await onRecorded(mockTx, payment);
      return { ...invoice, status: 'PAID', amountPaid: 500, amountDue: 0, recordedPayment: payment };
    });
    const service = new BillingService();

    const result = await service.recordPayment(tenantId, {
      invoiceId: invoice.id,
      amount: 500,
      paymentMethod: 'BANK_TRANSFER',
    }, 'actor-a');

    expect(mockCanonicalRecordPayment).toHaveBeenCalledWith(
      invoice.id,
      tenantId,
      expect.objectContaining({ amount: 500, paymentMethod: 'BANK_TRANSFER' }),
      expect.any(Function),
      undefined,
    );
    expect(mockTx.client.updateMany).toHaveBeenCalledWith({
      where: { id: invoice.clientId, tenantId },
      data: { status: 'ACTIVE', totalRevenue: { increment: 500 } },
    });
    expect(mockTx.customerSubscription.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: subscription.id, tenantId },
      data: expect.objectContaining({ status: 'ACTIVE' }),
    }));
    expect(mockBookkeepingSync).toHaveBeenCalledWith(tenantId, payment.id, mockTx);
    expect(result).toEqual({
      payment,
      invoice: expect.objectContaining({ id: invoice.id, status: 'PAID', amountDue: 0 }),
    });
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockTx, 'payment.received', expect.objectContaining({
      tenantId,
      paymentId: payment.id,
      invoiceId: invoice.id,
    }), { entityType: 'InvoicePayment', entityId: payment.id, dedupeKey: `payment.received:${payment.id}` });
    expect(mockEventEmit).not.toHaveBeenCalledWith('payment.received', expect.anything());
  });

  it('returns an exact keyed replay after full payment without repeating revenue or bookkeeping', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    const payment = { id: 'payment-a', amount: 500 };
    mockPrisma.invoice.findFirst.mockResolvedValue({ ...invoice, status: 'PAID', amountPaid: 500, amountDue: 0 });
    mockCanonicalRecordPayment.mockResolvedValue({
      ...invoice, status: 'PAID', amountPaid: 500, amountDue: 0,
      recordedPayment: payment, paymentWasCreated: false,
    });

    const result = await new BillingService().recordPayment(tenantId, {
      invoiceId: invoice.id, amount: 500, paymentMethod: 'BANK_TRANSFER',
    }, 'actor-a', key);

    expect(mockCanonicalRecordPayment).toHaveBeenCalledWith(
      invoice.id, tenantId, expect.objectContaining({ amount: 500 }), expect.any(Function), key,
    );
    expect(result.payment).toBe(payment);
    expect(mockTx.client.updateMany).not.toHaveBeenCalled();
    expect(mockBookkeepingSync).not.toHaveBeenCalled();
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalledWith(expect.objectContaining({ entityType: 'InvoicePayment', action: 'CREATE' }));
  });

  it('does not emit or log payment success when transactional bookkeeping fails', async () => {
    const payment = { id: 'payment-a', amount: 100 };
    mockBookkeepingSync.mockRejectedValue(new Error('ledger unavailable'));
    mockCanonicalRecordPayment.mockImplementation(async (_id, _tenant, _data, onRecorded) => {
      await onRecorded(mockTx, payment);
      return { ...invoice, recordedPayment: payment };
    });
    const service = new BillingService();

    await expect(service.recordPayment(tenantId, {
      invoiceId: invoice.id,
      amount: 100,
      paymentMethod: 'CASH',
    })).rejects.toThrow('ledger unavailable');

    expect(mockEventEmit).not.toHaveBeenCalledWith('payment.received', expect.anything());
    expect(mockOutboxEnqueue).not.toHaveBeenCalled();
    expect(mockActivityLog).not.toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'InvoicePayment',
      action: 'CREATE',
    }));
  });

  it('fails payment recording when its durable event cannot be enqueued', async () => {
    const payment = { id: 'payment-a', amount: 100 };
    mockOutboxEnqueue.mockRejectedValueOnce(new Error('outbox unavailable'));
    mockCanonicalRecordPayment.mockImplementation(async (_id, _tenant, _data, onRecorded) => {
      await onRecorded(mockTx, payment);
      return { ...invoice, recordedPayment: payment };
    });

    await expect(new BillingService().recordPayment(tenantId, {
      invoiceId: invoice.id,
      amount: 100,
      paymentMethod: 'BANK_TRANSFER',
    })).rejects.toThrow('outbox unavailable');
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockTx, 'payment.received', expect.objectContaining({
      tenantId, paymentId: payment.id,
    }), expect.any(Object));
    expect(mockActivityLog).not.toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'InvoicePayment', action: 'CREATE',
    }));
  });

  it('enqueues payment voiding in the same transaction as the reversal', async () => {
    const payment = {
      id: 'payment-a', tenantId, invoiceId: invoice.id, clientId: invoice.clientId,
      paymentNumber: 'PMT-100', amount: 100, status: 'SUCCESSFUL', invoice,
    };
    mockTx.invoicePayment.findFirst.mockResolvedValue(payment);
    mockTx.invoicePayment.updateMany.mockResolvedValue({ count: 1 });
    const service = new BillingService();
    jest.spyOn(service as any, 'assertPaymentIsEditable').mockResolvedValue(undefined);
    jest.spyOn(service as any, 'recalculateInvoiceFromPayments').mockResolvedValue(undefined);
    jest.spyOn(service, 'getPayment').mockResolvedValue({ ...payment, status: 'VOIDED' } as any);

    await service.voidPayment(payment.id, tenantId, 'actor-a');

    expect(mockBookkeepingSync).toHaveBeenCalledWith(tenantId, payment.id, mockTx);
    expect(mockOutboxEnqueue).toHaveBeenCalledWith(mockTx, 'payment.voided', expect.objectContaining({
      tenantId, paymentId: payment.id, invoiceId: invoice.id, status: 'VOIDED',
    }), { entityType: 'InvoicePayment', entityId: payment.id, dedupeKey: `payment.voided:${payment.id}` });
    expect(mockEventEmit).not.toHaveBeenCalledWith('payment.voided', expect.anything());
  });
});
