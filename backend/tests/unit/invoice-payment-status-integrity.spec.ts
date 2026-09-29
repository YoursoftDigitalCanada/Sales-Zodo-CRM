const transactionClient = {
  client: { updateMany: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), update: jest.fn(), findMany: jest.fn() },
  invoice: { findFirst: jest.fn(), update: jest.fn() },
};
const mockPrisma = {
  $transaction: jest.fn(),
  tenantSettings: { findUnique: jest.fn() },
};
const mockRepository = {
  findById: jest.fn(),
};
const mockBookkeeping = {
  setupIfEmpty: jest.fn(),
  syncInvoicePayment: jest.fn(),
  createInvoicePaymentReversal: jest.fn(),
};
const mockEventBus = { emit: jest.fn() };
const mockOutbox = { enqueue: jest.fn() };

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/invoices/invoices.repository', () => ({ invoicesRepository: mockRepository }));
jest.mock('../../src/modules/accounting-engine', () => ({ bookkeepingService: mockBookkeeping }));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: mockEventBus }));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({ domainEventOutbox: mockOutbox }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));
jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: { progressTo: jest.fn(), reinforceEngagement: jest.fn() },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({ tenantMailerService: {} }));
jest.mock('../../src/modules/communication-logs/communication-log.service', () => ({ communicationLogService: { createSafe: jest.fn() } }));

import { invoicesService } from '../../src/modules/invoices/invoices.service';

const invoice = {
  id: 'invoice-1', tenantId: 'tenant-1', invoiceNumber: 'INV-1', status: 'PAID', clientId: 'client-1',
  contactId: null, quoteId: null, projectId: null, contractId: null, total: 500, amountPaid: 500, amountDue: 0,
  currency: 'CAD', paidAt: new Date('2026-09-01T00:00:00.000Z'), items: [], payments: [], client: null,
};
const payment = {
  id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', clientId: 'client-1', amount: 500,
  refundAmount: 0, status: 'SUCCESSFUL', refundedAt: null, voidedAt: null, notes: null, invoice,
};

describe('invoice payment status transaction integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (work: (client: typeof transactionClient) => Promise<unknown>) => work(transactionClient));
    mockBookkeeping.setupIfEmpty.mockResolvedValue(undefined);
    mockBookkeeping.createInvoicePaymentReversal.mockResolvedValue({ id: 'reversal-1' });
    mockPrisma.tenantSettings.findUnique.mockResolvedValue({ tenant: { name: 'Acme', logo: null }, integrations: {} });
    transactionClient.invoicePayment.findFirst.mockResolvedValue(payment);
    transactionClient.client.updateMany.mockResolvedValue({ count: 1 });
    transactionClient.invoicePayment.update.mockResolvedValue({
      ...payment,
      status: 'PARTIALLY_REFUNDED',
      refundAmount: 125,
      refundedAt: new Date('2026-09-02T00:00:00.000Z'),
      updatedAt: new Date('2026-09-02T00:00:00.000Z'),
    });
    transactionClient.invoicePayment.findMany.mockResolvedValue([{
      ...payment,
      status: 'PARTIALLY_REFUNDED',
      refundAmount: 125,
    }]);
    transactionClient.invoice.findFirst.mockResolvedValue(invoice);
    transactionClient.invoice.update.mockResolvedValue({ ...invoice, status: 'PARTIALLY_PAID', amountPaid: 375, amountDue: 125 });
    mockRepository.findById.mockResolvedValue({ ...invoice, status: 'PARTIALLY_PAID', amountPaid: 375, amountDue: 125 });
  });

  it('updates payment, invoice totals, and refund bookkeeping through the same transaction client', async () => {
    await invoicesService.updatePaymentStatus(
      'invoice-1',
      'payment-1',
      'tenant-1',
      { status: 'PARTIALLY_REFUNDED', refundAmount: 125 },
      'user-1',
    );

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(transactionClient.invoicePayment.update).toHaveBeenCalled();
    expect(transactionClient.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amountPaid: '375.00', amountDue: '125.00', status: 'PARTIALLY_PAID' }),
    }));
    expect(transactionClient.client.updateMany).toHaveBeenCalledWith({
      where: { id: 'client-1', tenantId: 'tenant-1' },
      data: { totalRevenue: { increment: '-125.00' } },
    });
    expect(mockBookkeeping.createInvoicePaymentReversal).toHaveBeenCalledWith(
      'tenant-1', 'payment-1', 125, 'PARTIALLY_REFUNDED', 'user-1', transactionClient,
    );
    expect(mockOutbox.enqueue).toHaveBeenCalledWith(transactionClient, 'payment.partiallyRefunded',
      expect.objectContaining({ paymentId: 'payment-1' }),
      expect.objectContaining({ entityType: 'InvoicePayment', entityId: 'payment-1' }),
    );
  });

  it('does not emit a refund event when bookkeeping aborts the transaction', async () => {
    mockBookkeeping.createInvoicePaymentReversal.mockRejectedValue(new Error('ledger correction failed'));

    await expect(invoicesService.updatePaymentStatus(
      'invoice-1',
      'payment-1',
      'tenant-1',
      { status: 'PARTIALLY_REFUNDED', refundAmount: 125 },
      'user-1',
    )).rejects.toThrow('ledger correction failed');

    expect(mockEventBus.emit).not.toHaveBeenCalled();
    expect(mockOutbox.enqueue).not.toHaveBeenCalled();
  });
});
