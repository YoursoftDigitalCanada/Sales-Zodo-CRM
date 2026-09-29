import { DomainEventOutboxService } from '../../src/common/events/domain-event-outbox.service';
import { eventBus } from '../../src/common/events/event-bus';
import { prisma } from '../../src/config/database';

jest.mock('../../src/config/database', () => ({
  prisma: {
    $transaction: jest.fn(),
    auditLog: { create: jest.fn() },
    automationIdempotencyKey: { findFirst: jest.fn() },
    domainEventOutbox: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { dispatchDurable: jest.fn(), listenerCount: jest.fn(() => 1) },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { error: jest.fn(), debug: jest.fn() },
}));

const table = prisma.domainEventOutbox as any;
const dispatch = eventBus.dispatchDurable as jest.Mock;

function row(overrides: Record<string, any> = {}) {
  return {
    id: 'event-1',
    tenantId: 'tenant-a',
    dedupeKey: 'payment.received:payment-1',
    eventName: 'payment.received',
    entityType: 'InvoicePayment',
    entityId: 'payment-1',
    payload: { tenantId: 'tenant-a', paymentId: 'payment-1', invoiceId: 'invoice-1' },
    deliveredHandlerKeys: [],
    status: 'PENDING',
    attemptCount: 0,
    maxAttempts: 5,
    nextAttemptAt: new Date(0),
    processingStartedAt: null,
    claimToken: null,
    claimedBy: null,
    deliveredAt: null,
    lastError: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

describe('transactional domain-event outbox', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dispatch.mockResolvedValue(undefined);
    (prisma.$transaction as jest.Mock).mockImplementation(async (callback) => callback(prisma));
    (prisma.auditLog.create as jest.Mock).mockResolvedValue({ id: 'audit-1' });
    (prisma.automationIdempotencyKey.findFirst as jest.Mock).mockResolvedValue(null);
  });

  it('writes a tenant-scoped idempotent event through the caller transaction', async () => {
    const tx = { domainEventOutbox: { upsert: jest.fn().mockResolvedValue(row()) } } as any;
    await new DomainEventOutboxService().enqueue(tx, 'payment.received', row().payload as any, {
      entityType: 'InvoicePayment', entityId: 'payment-1', dedupeKey: 'payment.received:payment-1',
    });
    expect(tx.domainEventOutbox.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_dedupeKey: { tenantId: 'tenant-a', dedupeKey: 'payment.received:payment-1' } },
      create: expect.objectContaining({ tenantId: 'tenant-a', entityId: 'payment-1' }),
      update: {},
    }));
    expect(table.updateMany).not.toHaveBeenCalled();
  });

  it('fails startup before workers run when the outbox migration is missing', async () => {
    table.findFirst.mockRejectedValueOnce(new Error('column does not exist'));
    await expect(new DomainEventOutboxService().assertReady())
      .rejects.toThrow('apply database migrations before starting the backend');
    table.findFirst.mockResolvedValueOnce(null);
    await expect(new DomainEventOutboxService().assertReady()).resolves.toBeUndefined();
    expect(table.findFirst).toHaveBeenCalledWith({ select: { id: true, deliveredHandlerKeys: true } });
  });

  it('propagates an enqueue failure so the source transaction can roll back', async () => {
    const tx = { domainEventOutbox: { upsert: jest.fn().mockRejectedValue(new Error('database unavailable')) } } as any;
    await expect(new DomainEventOutboxService().enqueue(tx, 'payment.received', row().payload as any, {
      entityType: 'InvoicePayment', entityId: 'payment-1', dedupeKey: 'payment.received:payment-1',
    })).rejects.toThrow('database unavailable');
  });

  it('lets only one of two workers claim and deliver the same event', async () => {
    table.findMany.mockResolvedValue([row()] as any);
    let claimed = false;
    table.updateMany.mockImplementation(async ({ data }: any) => {
      if (data.status === 'PROCESSING') {
        if (claimed) return { count: 0 };
        claimed = true;
      }
      return { count: 1 };
    });

    const [first, second] = await Promise.all([
      new DomainEventOutboxService().processDue(),
      new DomainEventOutboxService().processDue(),
    ]);
    expect(first + second).toBe(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'event-1', tenantId: 'tenant-a', claimToken: expect.any(String) }),
      data: expect.objectContaining({ status: 'DELIVERED' }),
    }));
  });

  it('records a failed handler and schedules retry without marking delivery', async () => {
    table.findMany.mockResolvedValue([row()] as any);
    table.updateMany.mockResolvedValue({ count: 1 } as any);
    dispatch.mockRejectedValue(new Error('mailer unavailable'));

    await new DomainEventOutboxService().processDue();
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a' }),
      data: expect.objectContaining({ status: 'FAILED', lastError: 'mailer unavailable' }),
    }));
    expect(table.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'DELIVERED' }),
    }));
  });

  it('moves an event at its retry limit out of the due queue and allows repair', async () => {
    table.findMany.mockResolvedValue([row({ attemptCount: 4, maxAttempts: 5 })] as any);
    table.updateMany.mockResolvedValue({ count: 1 } as any);
    dispatch.mockRejectedValueOnce(new Error('provider unavailable'));

    await new DomainEventOutboxService().processDue();
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'EXHAUSTED', lastError: 'provider unavailable' }),
    }));

    table.findFirst = jest.fn().mockResolvedValue({ id: 'event-1', status: 'EXHAUSTED' });
    await expect(new DomainEventOutboxService().retryFailed('tenant-a', 'event-1', 'admin-a'))
      .resolves.toEqual({ id: 'event-1', status: 'PENDING' });
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1', tenantId: 'tenant-a', status: 'EXHAUSTED', claimToken: null },
      data: expect.objectContaining({ status: 'PENDING', attemptCount: 0 }),
    }));
  });

  it('does not exhaust a final-attempt claim whose lease was renewed after the due scan', async () => {
    const active = row({
      status: 'PROCESSING', attemptCount: 5, maxAttempts: 5,
      processingStartedAt: new Date(0), claimToken: 'active-token',
    });
    table.findMany.mockResolvedValue([active]);
    table.updateMany.mockImplementation(async ({ where }: any) => ({
      count: where.processingStartedAt?.lte ? 0 : 1,
    }));

    await new DomainEventOutboxService().processDue();

    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: active.id, tenantId: active.tenantId, status: 'PROCESSING',
        attemptCount: 5, claimToken: 'active-token', processingStartedAt: { lte: expect.any(Date) },
      }),
      data: expect.objectContaining({ status: 'EXHAUSTED' }),
    }));
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('reclaims a stale processing event with a new claim token', async () => {
    table.findMany.mockResolvedValue([row({
      status: 'PROCESSING', attemptCount: 1, processingStartedAt: new Date(0), claimToken: 'dead-worker',
    })] as any);
    table.updateMany.mockResolvedValue({ count: 1 } as any);

    await new DomainEventOutboxService().processDue();
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', status: 'PROCESSING', processingStartedAt: expect.any(Object) }),
      data: expect.objectContaining({ claimToken: expect.not.stringMatching(/^dead-worker$/), attemptCount: { increment: 1 } }),
    }));
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('does not silently deliver an event when no handler is registered', async () => {
    table.findMany.mockResolvedValue([row()] as any);
    table.updateMany.mockResolvedValue({ count: 1 } as any);
    dispatch.mockRejectedValueOnce(new Error('No handler registered for payment.received'));

    await new DomainEventOutboxService().processDue();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED', lastError: 'No handler registered for payment.received' }),
    }));
  });

  it('persists each handler acknowledgement under the event claim', async () => {
    table.findMany.mockResolvedValue([row()] as any);
    table.updateMany.mockResolvedValue({ count: 1 } as any);
    dispatch.mockImplementation(async (_name: string, _payload: unknown, completed: Set<string>, acknowledge: (key: string) => Promise<void>) => {
      await acknowledge('sales-automation.payment-received');
      completed.add('sales-automation.payment-received');
    });

    await new DomainEventOutboxService().processDue();
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', status: 'PROCESSING', claimToken: expect.any(String) }),
      data: { deliveredHandlerKeys: ['sales-automation.payment-received'] },
    }));
  });

  it('retries only a failed event owned by the tenant', async () => {
    table.findFirst = jest.fn().mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'event-1', status: 'DELIVERED' })
      .mockResolvedValueOnce({ id: 'event-1', status: 'FAILED' });
    table.updateMany.mockResolvedValue({ count: 1 } as any);
    const service = new DomainEventOutboxService();

    await expect(service.retryFailed('tenant-b', 'event-1', 'admin-a')).rejects.toThrow('Automation event not found');
    await expect(service.retryFailed('tenant-a', 'event-1', 'admin-a')).rejects.toThrow('Only failed automation events');
    await expect(service.retryFailed('tenant-a', 'event-1', 'admin-a')).resolves.toEqual({ id: 'event-1', status: 'PENDING' });
    expect(table.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'event-1', tenantId: 'tenant-a', status: 'FAILED', claimToken: null },
    }));
    expect(prisma.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 'tenant-a', userId: 'admin-a', entityId: 'event-1',
      oldValues: { status: 'FAILED' }, newValues: { status: 'PENDING' },
    }) });
  });
});
