const tx = {
  invoice: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  invoicePayment: {
    findMany: jest.fn(),
    create: jest.fn(),
  },
};

const mockPrisma = {
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));

import { invoicesRepository } from '../../src/modules/invoices/invoices.repository';

describe('invoice payment transaction integrity', () => {
  const invoice = {
    id: 'invoice-1',
    tenantId: 'tenant-1',
    clientId: 'client-1',
    projectId: 'project-1',
    total: 1000,
    amountPaid: 200,
    amountDue: 800,
    paidAt: null,
  };
  const createdPayment = {
    id: 'payment-new',
    invoiceId: 'invoice-1',
    tenantId: 'tenant-1',
    amount: 300,
    status: 'SUCCESSFUL',
    paymentDate: new Date('2026-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (work: (client: typeof tx) => Promise<unknown>) => work(tx));
    tx.invoice.findFirst.mockResolvedValue(invoice);
    tx.invoicePayment.findMany.mockResolvedValue([{ amount: 200, refundAmount: 0, status: 'SUCCESSFUL' }]);
    tx.invoicePayment.create.mockResolvedValue(createdPayment);
    tx.invoice.update.mockResolvedValue({
      ...invoice,
      amountPaid: 500,
      amountDue: 500,
      status: 'PARTIALLY_PAID',
      payments: [{ id: 'newer-by-date' }, createdPayment],
    });
  });

  it('reads the balance, creates the payment, and updates the invoice in one serializable transaction', async () => {
    const onRecorded = jest.fn().mockResolvedValue(undefined);

    const result = await invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 300,
      paymentMethod: 'BANK_TRANSFER',
      paymentDate: '2026-01-01T00:00:00.000Z',
    }, onRecorded);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(tx.invoice.findFirst).toHaveBeenCalledWith({ where: { id: 'invoice-1', tenantId: 'tenant-1' } });
    expect(tx.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'invoice-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({ amountPaid: '500.00', amountDue: '500.00', status: 'PARTIALLY_PAID' }),
    }));
    expect(onRecorded).toHaveBeenCalledWith(
      tx, createdPayment, expect.objectContaining({ id: 'invoice-1', status: 'PARTIALLY_PAID' }), invoice,
    );
    expect((result as any).recordedPayment).toBe(createdPayment);
  });

  it('rejects an overpayment from payment rows read inside the transaction', async () => {
    tx.invoicePayment.findMany.mockResolvedValue([{ amount: 900, refundAmount: 0, status: 'SUCCESSFUL' }]);

    await expect(invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 101,
      paymentMethod: 'OTHER',
    })).rejects.toThrow('Payment cannot exceed invoice balance');

    expect(tx.invoicePayment.create).not.toHaveBeenCalled();
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it('rejects payment on a cancelled invoice before reading or creating payment rows', async () => {
    tx.invoice.findFirst.mockResolvedValue({ ...invoice, status: 'CANCELLED' });
    const onRecorded = jest.fn();

    await expect(invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 300,
      paymentMethod: 'BANK_TRANSFER',
    }, onRecorded)).rejects.toThrow('Cancelled invoices cannot accept payments');

    expect(tx.invoicePayment.findMany).not.toHaveBeenCalled();
    expect(tx.invoicePayment.create).not.toHaveBeenCalled();
    expect(tx.invoice.update).not.toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it('retries a serializable write conflict before committing a payment', async () => {
    mockPrisma.$transaction
      .mockRejectedValueOnce(Object.assign(new Error('write conflict'), { code: 'P2034' }))
      .mockImplementationOnce(async (work: (client: typeof tx) => Promise<unknown>) => work(tx));

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 300,
      paymentMethod: 'OTHER',
    });

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
    expect(tx.invoicePayment.create).toHaveBeenCalledTimes(1);
  });
});
