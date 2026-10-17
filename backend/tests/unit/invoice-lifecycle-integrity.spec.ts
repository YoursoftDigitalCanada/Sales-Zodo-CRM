const tx = {
  invoice: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    deleteMany: jest.fn(),
  },
  invoiceItem: {
    findMany: jest.fn(),
    deleteMany: jest.fn(),
  },
  invoicePayment: {
    count: jest.fn(),
  },
};

const mockPrisma = { $transaction: jest.fn() };
jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));

import { invoicesRepository } from '../../src/modules/invoices/invoices.repository';

const draft = {
  id: 'invoice-1',
  tenantId: 'tenant-1',
  status: 'DRAFT',
  sentAt: null,
  viewedAt: null,
  paidAt: null,
  amountPaid: 0,
  clientId: 'client-1',
  currency: 'CAD',
  issueDate: new Date('2026-09-01T00:00:00.000Z'),
  dueDate: new Date('2026-10-01T00:00:00.000Z'),
  taxRate: 0,
  discountAmount: 0,
};

describe('invoice lifecycle repository integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (work: (client: typeof tx) => Promise<unknown>) => work(tx));
    tx.invoice.findFirst.mockResolvedValue(draft);
    tx.invoice.create.mockResolvedValue({ ...draft, invoiceNumber: 'INV-1', items: [] });
    tx.invoice.update.mockResolvedValue({ ...draft, items: [] });
    tx.invoice.deleteMany.mockResolvedValue({ count: 1 });
    tx.invoicePayment.count.mockResolvedValue(0);
    tx.invoiceItem.deleteMany.mockResolvedValue({ count: 1 });
  });

  it('replaces item rows and updates totals in one serializable transaction', async () => {
    await invoicesRepository.update('invoice-1', 'tenant-1', {
      items: [{ itemName: 'Service', quantity: 2, unitPrice: 40, amount: 80 }],
    } as any);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(tx.invoice.findFirst).toHaveBeenCalledWith({ where: { id: 'invoice-1', tenantId: 'tenant-1' } });
    expect(tx.invoiceItem.deleteMany).toHaveBeenCalledWith({ where: { invoiceId: 'invoice-1', tenantId: 'tenant-1' } });
    expect(tx.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'invoice-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({
        subtotal: '80.00',
        total: '80.00',
        amountDue: '80.00',
        items: { create: [expect.objectContaining({ tenantId: 'tenant-1', itemName: 'Service', amount: '80.00' })] },
      }),
    }));
  });

  it('enqueues invoice creation within the same transaction as the invoice', async () => {
    const onCreated = jest.fn().mockResolvedValue(undefined);
    await invoicesRepository.create('tenant-1', {
      invoiceNumber: 'INV-1', issueDate: '2026-09-01', dueDate: '2026-10-01', items: [{ description: 'Service', quantity: 1, unitPrice: 25 }],
    } as any, onCreated);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(tx.invoice.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tenantId: 'tenant-1' }) }));
    expect(onCreated).toHaveBeenCalledWith(tx, expect.objectContaining({ id: 'invoice-1' }));
  });

  it('stores the internal tenant-scoped automation key in the invoice insert', async () => {
    await invoicesRepository.create('tenant-1', {
      invoiceNumber: 'INV-1', issueDate: '2026-09-01', dueDate: '2026-10-01', items: [{ description: 'Service', quantity: 1, unitPrice: 25 }],
    } as any, jest.fn(), 'contract-invoice:contract-1');

    expect(tx.invoice.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        automationKey: 'contract-invoice:contract-1',
      }),
    }));
  });

  it('aborts invoice status update when durable event enqueue fails', async () => {
    const enqueue = jest.fn().mockRejectedValue(new Error('outbox unavailable'));
    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { status: 'SENT' } as any, enqueue))
      .rejects.toThrow('outbox unavailable');
    expect(enqueue).toHaveBeenCalledWith(tx, expect.objectContaining({ id: 'invoice-1' }), draft);
  });

  it('rolls back item deletion when the invoice update fails', async () => {
    let persistedItems = ['original'];
    mockPrisma.$transaction.mockImplementationOnce(async (work: (client: typeof tx) => Promise<unknown>) => {
      const stagedItems = [...persistedItems];
      tx.invoiceItem.deleteMany.mockImplementationOnce(async () => { stagedItems.length = 0; return { count: 1 }; });
      tx.invoice.update.mockRejectedValueOnce(new Error('invoice update failed'));
      const result = await work(tx);
      persistedItems = stagedItems;
      return result;
    });

    await expect(invoicesRepository.update('invoice-1', 'tenant-1', {
      items: [{ itemName: 'Replacement', quantity: 1, unitPrice: 10, amount: 10 }],
    } as any)).rejects.toThrow('invoice update failed');

    expect(tx.invoiceItem.deleteMany).toHaveBeenCalledTimes(1);
    expect(persistedItems).toEqual(['original']);
  });

  it('cannot change invoice amounts after any payment record, including a failed one', async () => {
    tx.invoicePayment.count.mockResolvedValue(1);

    await expect(invoicesRepository.update('invoice-1', 'tenant-1', {
      items: [{ itemName: 'Changed', quantity: 1, unitPrice: 10, amount: 10 }],
    } as any)).rejects.toThrow('Invoices with payments cannot change amounts or status');
    expect(tx.invoiceItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it('cannot change currency or billing ownership after a payment record', async () => {
    tx.invoicePayment.count.mockResolvedValue(1);

    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { currency: 'USD' } as any))
      .rejects.toThrow('Invoices with payments cannot change amounts or status');
    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { clientId: 'client-2' } as any))
      .rejects.toThrow('Invoices with payments cannot change amounts or status');
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it('rejects invalid issue and due dates before changing an invoice', async () => {
    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { dueDate: '2026-08-31T00:00:00.000Z' } as any))
      .rejects.toThrow('Invoice due date must be on or after the issue date');
    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { issueDate: 'not-a-date' } as any))
      .rejects.toThrow('Invoice due date must be on or after the issue date');
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it('rejects a new invoice due before its issue date', async () => {
    await expect(invoicesRepository.create('tenant-1', {
      invoiceNumber: 'INV-2', issueDate: '2026-09-02T00:00:00.000Z', dueDate: '2026-09-01T00:00:00.000Z',
      items: [{ description: 'Service', quantity: 1, unitPrice: 25 }],
    } as any)).rejects.toThrow('Invoice due date must be on or after the issue date');
    expect(tx.invoice.create).not.toHaveBeenCalled();
  });

  it('cannot move an issued invoice back to draft through the repository', async () => {
    tx.invoice.findFirst.mockResolvedValue({ ...draft, status: 'SENT' });

    await expect(invoicesRepository.update('invoice-1', 'tenant-1', { status: 'DRAFT' } as any))
      .rejects.toThrow('Issued invoices cannot return to draft');
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });

  it('cannot delete a paid or issued invoice', async () => {
    tx.invoice.findFirst.mockResolvedValue({ ...draft, status: 'SENT' });

    await expect(invoicesRepository.delete('invoice-1', 'tenant-1'))
      .rejects.toThrow('Only draft invoices without payments can be deleted');
    expect(tx.invoiceItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.invoice.deleteMany).not.toHaveBeenCalled();
  });

  it('cannot delete a draft invoice with payment history', async () => {
    tx.invoicePayment.count.mockResolvedValue(1);

    await expect(invoicesRepository.delete('invoice-1', 'tenant-1'))
      .rejects.toThrow('Only draft invoices without payments can be deleted');
    expect(tx.invoiceItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.invoice.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes only a payment-free draft, with a conditional write against races', async () => {
    await invoicesRepository.delete('invoice-1', 'tenant-1');

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(tx.invoicePayment.count).toHaveBeenCalledWith({ where: { invoiceId: 'invoice-1', tenantId: 'tenant-1' } });
    expect(tx.invoice.deleteMany).toHaveBeenCalledWith({
      where: {
        id: 'invoice-1', tenantId: 'tenant-1', status: 'DRAFT',
        sentAt: null, viewedAt: null, paidAt: null,
        payments: { none: {} },
      },
    });
  });

  it('aborts deletion if the conditional write no longer matches', async () => {
    tx.invoice.deleteMany.mockResolvedValue({ count: 0 });

    await expect(invoicesRepository.delete('invoice-1', 'tenant-1'))
      .rejects.toThrow('Only draft invoices without payments can be deleted');
  });
});
