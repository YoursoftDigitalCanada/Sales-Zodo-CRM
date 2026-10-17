const mockDb: any = {
  $transaction: jest.fn(),
  invoice: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  invoiceItem: { findMany: jest.fn(), deleteMany: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), count: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { invoicesRepository } from '../../src/modules/invoices/invoices.repository';
import { paymentRequestFingerprint } from '../../src/modules/invoices/payment-idempotency';

describe('invoice repository financial records', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDb.$transaction.mockImplementation((work: (tx: any) => Promise<any>) => work(mockDb));
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', projectId: null,
      status: 'DRAFT', total: '0.30', amountPaid: '0.00', amountDue: '0.30', paidAt: null,
    });
    mockDb.invoicePayment.findMany.mockResolvedValue([]);
    mockDb.invoicePayment.findFirst.mockResolvedValue(null);
    mockDb.invoicePayment.count.mockResolvedValue(0);
    mockDb.invoice.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'invoice-1', ...data }));
    mockDb.invoice.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 'invoice-1', ...data }));
    mockDb.invoicePayment.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'payment-1', status: 'SUCCESSFUL', ...data }));
  });

  it('stores line totals and invoice totals at cent precision with a capped discount', async () => {
    await invoicesRepository.create('tenant-1', {
      invoiceNumber: 'INV-1', clientId: 'client-1', issueDate: '2026-09-01T00:00:00.000Z', dueDate: '2026-10-01T00:00:00.000Z',
      taxRate: 13, discountAmount: 0.01,
      items: [
        { description: 'One', quantity: 1, unitPrice: 0.1 },
        { description: 'Two', quantity: 1, unitPrice: 0.2 },
        { description: 'Free', quantity: 1, unitPrice: 10, amount: 0 },
      ],
    } as any);

    const data = mockDb.invoice.create.mock.calls[0][0].data;
    expect(data.items.create.map((item: any) => item.amount)).toEqual(['0.10', '0.20', '0.00']);
    expect(data).toEqual(expect.objectContaining({
      subtotal: '0.30', discountAmount: '0.01', taxAmount: '0.04', total: '0.33', amountDue: '0.33',
    }));
  });

  it('allows a second equal payment with the same free-form reference when balance remains', async () => {
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', status: 'PARTIALLY_PAID',
      total: '20.00', amountPaid: '10.00', amountDue: '10.00',
    });
    mockDb.invoicePayment.findMany.mockResolvedValue([{
      amount: '10.00', paymentMethod: 'BANK_TRANSFER', reference: 'BANK-1',
      refundAmount: '0.00', status: 'SUCCESSFUL',
    }]);
    const onRecorded = jest.fn();

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 10, paymentMethod: 'BANK_TRANSFER', reference: ' BANK-1 ',
    } as any, onRecorded);

    expect(mockDb.invoicePayment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', invoiceId: 'invoice-1', reference: 'BANK-1', amount: '10.00' }),
    }));
    expect(mockDb.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amountPaid: '20.00', amountDue: '0.00' }),
    }));
    expect(onRecorded).toHaveBeenCalledTimes(1);
  });

  it('allows an equal installment without a reference when balance remains', async () => {
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', status: 'PARTIALLY_PAID', total: '10.00',
    });
    mockDb.invoicePayment.findMany.mockResolvedValue([{ amount: '5.00', refundAmount: '0.00', status: 'SUCCESSFUL' }]);

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', { amount: 5, paymentMethod: 'CASH' } as any);

    expect(mockDb.invoicePayment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amount: '5.00', reference: null }),
    }));
  });

  it('still rejects a repeated-looking payment when it would exceed the actual balance', async () => {
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', status: 'PAID', total: '10.00',
    });
    mockDb.invoicePayment.findMany.mockResolvedValue([{ amount: '10.00', refundAmount: '0.00', status: 'SUCCESSFUL' }]);

    await expect(invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 10, paymentMethod: 'BANK_TRANSFER', reference: 'BANK-1',
    } as any)).rejects.toThrow('Payment cannot exceed invoice balance');
    expect(mockDb.invoicePayment.create).not.toHaveBeenCalled();
  });

  it('returns the original payment for an exact tenant-scoped key before checking the paid balance', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    const request = { amount: 10, paymentMethod: 'BANK_TRANSFER', reference: 'BANK-1' };
    const prior = {
      id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: '10.00',
      idempotencyKey: key, requestFingerprint: paymentRequestFingerprint('invoice-1', request),
    };
    mockDb.invoicePayment.findFirst.mockResolvedValue(prior);
    mockDb.invoice.findFirst.mockResolvedValue({ id: 'invoice-1', tenantId: 'tenant-1', status: 'PAID', amountDue: '0.00' });
    const onRecorded = jest.fn();

    const result = await invoicesRepository.recordPayment('invoice-1', 'tenant-1', request as any, onRecorded, key);

    expect((result as any).recordedPayment).toBe(prior);
    expect((result as any).paymentWasCreated).toBe(false);
    expect(mockDb.invoicePayment.findFirst).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', idempotencyKey: key } });
    expect(mockDb.invoicePayment.findMany).not.toHaveBeenCalled();
    expect(mockDb.invoicePayment.create).not.toHaveBeenCalled();
    expect(onRecorded).not.toHaveBeenCalled();
  });

  it('returns 409 when a tenant reuses a key with changed payment details', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', requestFingerprint: 'different',
    });

    await expect(invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 10, paymentMethod: 'BANK_TRANSFER',
    } as any, undefined, key)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockDb.invoicePayment.create).not.toHaveBeenCalled();
  });

  it('recovers the committed winner of a concurrent same-key insert', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    const request = { amount: 10, paymentMethod: 'CASH' };
    const prior = {
      id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1',
      requestFingerprint: paymentRequestFingerprint('invoice-1', request),
    };
    mockDb.$transaction.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    mockDb.invoicePayment.findFirst.mockResolvedValue(prior);

    const result = await invoicesRepository.recordPayment('invoice-1', 'tenant-1', request as any, undefined, key);

    expect((result as any).recordedPayment).toBe(prior);
    expect((result as any).paymentWasCreated).toBe(false);
    expect(mockDb.invoicePayment.findFirst).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', idempotencyKey: key } });
  });

  it('does not reuse a key across invoices in the same tenant', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-2',
      requestFingerprint: paymentRequestFingerprint('invoice-2', { amount: 10, paymentMethod: 'CASH' }),
    });

    await expect(invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 10, paymentMethod: 'CASH',
    } as any, undefined, key)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockDb.invoicePayment.create).not.toHaveBeenCalled();
  });

  it('allows the same key for another tenant', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    mockDb.invoicePayment.findFirst.mockImplementation(({ where }: any) => Promise.resolve(
      where.tenantId === 'tenant-1' ? { id: 'other-tenant-payment' } : null,
    ));
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-2', clientId: 'client-2', total: '10.00', status: 'SENT',
    });

    await invoicesRepository.recordPayment('invoice-1', 'tenant-2', {
      amount: 10, paymentMethod: 'CASH',
    } as any, undefined, key);

    expect(mockDb.invoicePayment.findFirst).toHaveBeenCalledWith({ where: { tenantId: 'tenant-2', idempotencyKey: key } });
    expect(mockDb.invoicePayment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-2', idempotencyKey: key }),
    }));
  });

  it('allows equal installments with distinct keys while balance remains', async () => {
    const firstKey = '11111111-1111-4111-8111-111111111111';
    const secondKey = '22222222-2222-4222-8222-222222222222';
    mockDb.invoice.findFirst.mockResolvedValue({
      id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', total: '20.00', status: 'SENT',
    });
    const request = { amount: 10, paymentMethod: 'CASH' } as any;

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', request, undefined, firstKey);
    mockDb.invoicePayment.findMany.mockResolvedValue([{ amount: '10.00', refundAmount: '0.00', status: 'SUCCESSFUL' }]);
    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', request, undefined, secondKey);

    expect(mockDb.invoicePayment.create).toHaveBeenCalledTimes(2);
    expect(mockDb.invoicePayment.create.mock.calls.map(([call]: any[]) => call.data.idempotencyKey)).toEqual([firstKey, secondKey]);
  });

  it('stores the key and fingerprint only when a key is supplied', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 0.2, paymentMethod: 'CASH',
    } as any, undefined, key);

    expect(mockDb.invoicePayment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ idempotencyKey: key, requestFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) }),
    }));

    jest.clearAllMocks();
    mockDb.$transaction.mockImplementation((work: (tx: any) => Promise<any>) => work(mockDb));
    mockDb.invoice.findFirst.mockResolvedValue({ id: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1', total: '1.00' });
    mockDb.invoicePayment.findMany.mockResolvedValue([]);
    mockDb.invoicePayment.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'payment-2', ...data }));
    mockDb.invoice.update.mockImplementation(({ data }: any) => Promise.resolve({ id: 'invoice-1', ...data }));

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', { amount: 0.2, paymentMethod: 'CASH' } as any);
    expect(mockDb.invoicePayment.findFirst).not.toHaveBeenCalled();
    expect(mockDb.invoicePayment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ idempotencyKey: null, requestFingerprint: null }),
    }));
  });

  it('uses decimal arithmetic for installments and the remaining balance', async () => {
    mockDb.invoicePayment.findMany.mockResolvedValue([
      { amount: '0.10', refundAmount: '0.00', status: 'SUCCESSFUL' },
    ]);

    await invoicesRepository.recordPayment('invoice-1', 'tenant-1', {
      amount: 0.2, paymentMethod: 'CASH',
    } as any);

    expect(mockDb.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ amountPaid: '0.30', amountDue: '0.00', status: 'PAID' }),
    }));
  });
});
