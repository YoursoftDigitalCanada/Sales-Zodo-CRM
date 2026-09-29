const rootDb: any = {
  $transaction: jest.fn(),
  bookkeepingTransaction: {
    findFirst: jest.fn(),
  },
  bookkeepingReconciliation: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
};

jest.mock('../../src/config/database', () => ({ prisma: rootDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

function ledgerClient() {
  return {
    file: { findFirst: jest.fn() },
    invoice: { findFirst: jest.fn() },
    invoicePayment: { findFirst: jest.fn() },
    expense: { findFirst: jest.fn() },
    client: { findFirst: jest.fn() },
    contact: { findFirst: jest.fn() },
    project: { findFirst: jest.fn() },
    bookkeepingAccount: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    bookkeepingCategory: { findFirst: jest.fn() },
    bookkeepingVendor: { findFirst: jest.fn(), create: jest.fn(), upsert: jest.fn() },
    bookkeepingTransaction: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
      findUnique: jest.fn(),
    },
    bookkeepingJournalEntry: { count: jest.fn() },
    bookkeepingReconciliation: { findFirst: jest.fn(), update: jest.fn() },
  };
}

describe('bookkeeping financial integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('recovers a concurrent source-key conflict without applying the account balance twice', async () => {
    const client = ledgerClient();
    client.bookkeepingTransaction.count.mockResolvedValue(0);
    client.bookkeepingTransaction.create.mockRejectedValue(Object.assign(new Error('duplicate'), { code: 'P2002' }));
    rootDb.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(client));
    rootDb.bookkeepingTransaction.findFirst.mockResolvedValue({
      id: 'existing-tx',
      tenantId: 'tenant-1',
      sourceType: 'SOURCE',
      sourceId: 'source-1',
      type: 'INCOME',
      description: 'One source',
      amount: '100.00',
      transactionDate: new Date('2026-09-01'),
      status: 'POSTED',
    });

    const result = await bookkeepingService.createTransaction('tenant-1', {
      type: 'INCOME',
      sourceType: 'SOURCE',
      sourceId: 'source-1',
      description: 'One source',
      amount: 100,
      transactionDate: '2026-09-01',
      skipSourceIdempotency: true,
    });

    expect(result.id).toBe('existing-tx');
    expect(client.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(rootDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
  });

  it('fails a posting when its tenant-scoped account balance cannot be updated', async () => {
    const client = ledgerClient();
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1' });
    client.bookkeepingAccount.updateMany.mockResolvedValue({ count: 0 });
    client.bookkeepingTransaction.count.mockResolvedValue(0);
    client.bookkeepingTransaction.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'tx-1', ...data }));
    rootDb.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(client));

    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'account-1', type: 'INCOME', sourceType: 'LEGACY_IMPORT', description: 'Imported payment', amount: 100,
      transactionDate: '2026-09-01',
    })).rejects.toThrow('Bookkeeping account not found for this tenant');

    expect(client.bookkeepingAccount.updateMany).toHaveBeenCalledWith({
      where: { id: 'account-1', tenantId: 'tenant-1' },
      data: { currentBalance: { increment: '100.00' } },
    });
  });

  it('uses the transaction client for both a ledger update and its balance correction', async () => {
    const client = ledgerClient();
    const original = {
      id: 'tx-1', tenantId: 'tenant-1', type: 'EXPENSE', status: 'POSTED', accountId: 'account-1',
      amount: 50, description: 'Hosting', currency: 'CAD', transactionDate: new Date('2026-09-01T00:00:00.000Z'),
    };
    client.bookkeepingTransaction.findFirst.mockResolvedValue(original);
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1' });
    client.bookkeepingTransaction.update.mockResolvedValue({ ...original, amount: 75 });
    rootDb.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(client));

    await bookkeepingService.updateTransaction('tx-1', 'tenant-1', {
      accountId: 'account-1',
      amount: 75,
    });

    expect(client.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'tx-1' } }));
    expect(client.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'account-1', tenantId: 'tenant-1' },
      data: { currentBalance: { increment: '50.00' } },
    });
    expect(client.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'account-1', tenantId: 'tenant-1' },
      data: { currentBalance: { decrement: '75.00' } },
    });
  });

  it.each([
    ['payment refund', 'REFUND', 'INVOICE_PAYMENT_REVERSAL', { originalSourceType: 'INVOICE_PAYMENT' }, 'decrement'],
    ['expense correction', 'ADJUSTMENT', 'EXPENSE_REVERSAL', { originalSourceType: 'EXPENSE' }, 'increment'],
    ['payroll', 'PAYROLL', 'MANUAL', {}, 'decrement'],
    ['owner draw', 'OWNER_DRAW', 'MANUAL', {}, 'decrement'],
    ['cashback', 'CASHBACK', 'MANUAL', {}, 'increment'],
  ])('posts %s to the account in the correct direction', async (_name, type, sourceType, metadata, operation) => {
    const client = ledgerClient();
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1' });
    client.bookkeepingTransaction.count.mockResolvedValue(0);
    client.bookkeepingTransaction.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'tx-1', ...data }));
    rootDb.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(client));

    await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'account-1', type, sourceType, metadata, description: 'Ledger entry',
      amount: 75, transactionDate: '2026-09-01',
    });

    expect(client.bookkeepingAccount.updateMany).toHaveBeenCalledWith({
      where: { id: 'account-1', tenantId: 'tenant-1' },
      data: { currentBalance: { [operation]: '75.00' } },
    });
  });

  it('does not let a transfer ledger leg be edited or voided alone', async () => {
    const client = ledgerClient();
    client.bookkeepingTransaction.findFirst.mockResolvedValue({
      id: 'leg-1', tenantId: 'tenant-1', type: 'TRANSFER', sourceType: 'TRANSFER',
      sourceId: 'transfer-1:out', accountId: 'account-1', status: 'POSTED', amount: 100,
    });
    rootDb.$transaction.mockImplementation(async (work: (tx: any) => Promise<unknown>) => work(client));

    await expect(bookkeepingService.updateTransaction('leg-1', 'tenant-1', { amount: 50 }))
      .rejects.toThrow('Transfer ledger legs cannot be edited individually');
    await expect(bookkeepingService.voidTransaction('leg-1', 'tenant-1'))
      .rejects.toThrow('Transfer ledger legs cannot be voided individually');
    expect(client.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(client.bookkeepingTransaction.update).not.toHaveBeenCalled();
  });

  it('posts only the delta when a reconciled expense correction is revised', async () => {
    const client = ledgerClient();
    const expense = {
      id: 'expense-1', tenantId: 'tenant-1', title: 'Hosting', description: 'Hosting', category: 'SOFTWARE',
      amount: 100, currency: 'CAD', paymentDate: new Date('2026-09-01T00:00:00.000Z'), paymentMethod: 'CREDIT_CARD',
      vendor: null, receiptNumber: null, status: 'APPROVED', isReimbursable: false,
    };
    const original = {
      id: 'tx-original', tenantId: 'tenant-1', sourceType: 'EXPENSE', sourceId: 'expense-1', type: 'EXPENSE',
      status: 'RECONCILED', isReconciled: true, accountId: 'account-1', categoryId: 'category-1', vendorId: null,
      amount: 75, currency: 'CAD', transactionDate: expense.paymentDate, paymentMethod: 'CREDIT_CARD', reference: null,
      clientId: null, projectId: null, invoiceId: null, expenseId: 'expense-1', fileId: null, description: 'Hosting',
    };
    client.expense.findFirst.mockResolvedValue(expense);
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account' });
    client.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE' });
    client.bookkeepingTransaction.findFirst.mockResolvedValueOnce(original).mockResolvedValueOnce(null);
    client.bookkeepingTransaction.findMany.mockResolvedValue([
      { id: 'increase-1', type: 'EXPENSE', amount: 50, status: 'POSTED' },
    ]);
    client.bookkeepingTransaction.count.mockResolvedValue(2);
    client.bookkeepingTransaction.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'correction-2', ...data }));

    await bookkeepingService.syncExpense('tenant-1', 'expense-1', client as any);

    expect(client.bookkeepingTransaction.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'tx-original' } }));
    expect(client.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        type: 'ADJUSTMENT',
        sourceType: 'EXPENSE_REVERSAL',
        sourceId: 'expense-1:EXPENSE_REDUCED:25.00',
        amount: '25.00',
      }),
    }));
  });

  it('offsets a reconciled expense that has become non-posted without editing its original row', async () => {
    const client = ledgerClient();
    const date = new Date('2026-09-01T00:00:00.000Z');
    client.expense.findFirst.mockResolvedValue({
      id: 'expense-1', tenantId: 'tenant-1', title: 'Hosting', category: 'SOFTWARE',
      amount: 75, currency: 'CAD', paymentDate: date, paymentMethod: 'CREDIT_CARD',
      vendor: null, receiptNumber: null, status: 'PENDING_APPROVAL',
    });
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account' });
    client.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE' });
    client.bookkeepingTransaction.findFirst.mockResolvedValueOnce({
      id: 'tx-original', tenantId: 'tenant-1', sourceType: 'EXPENSE', sourceId: 'expense-1', type: 'EXPENSE',
      status: 'RECONCILED', isReconciled: true, accountId: 'account-1', categoryId: 'category-1', vendorId: null,
      amount: 75, currency: 'CAD', transactionDate: date, paymentMethod: 'CREDIT_CARD', reference: null,
      clientId: null, projectId: null, invoiceId: null, expenseId: 'expense-1', fileId: null,
    }).mockResolvedValueOnce(null);
    client.bookkeepingTransaction.findMany.mockResolvedValue([]);
    client.bookkeepingTransaction.count.mockResolvedValue(1);
    client.bookkeepingTransaction.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'correction-1', ...data }));

    await bookkeepingService.syncExpense('tenant-1', 'expense-1', client as any);

    expect(client.bookkeepingTransaction.update).not.toHaveBeenCalled();
    expect(client.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sourceType: 'EXPENSE_REVERSAL', type: 'ADJUSTMENT', amount: '75.00' }),
    }));
  });

  it('removes a deleted reconciled expense with a correction that does not relink the deleted source', async () => {
    const client = ledgerClient();
    const original = {
      id: 'tx-original', tenantId: 'tenant-1', sourceType: 'EXPENSE', sourceId: 'expense-1', type: 'EXPENSE',
      status: 'RECONCILED', isReconciled: true, accountId: 'account-1', categoryId: 'category-1', vendorId: null,
      amount: 75, currency: 'CAD', transactionDate: new Date('2026-09-01T00:00:00.000Z'), paymentMethod: 'CREDIT_CARD',
      reference: null, expenseId: 'expense-1', description: 'Hosting',
    };
    client.expense.findFirst.mockResolvedValue(null);
    client.bookkeepingTransaction.findFirst.mockResolvedValueOnce(original).mockResolvedValueOnce(null);
    client.bookkeepingTransaction.findMany.mockResolvedValue([]);
    client.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1' });
    client.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1' });
    client.bookkeepingTransaction.count.mockResolvedValue(1);
    client.bookkeepingTransaction.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'delete-correction', ...data }));

    await bookkeepingService.syncExpense('tenant-1', 'expense-1', client as any);

    expect(client.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        sourceId: 'expense-1:VOIDED:75.00',
        type: 'ADJUSTMENT',
        expenseId: null,
      }),
    }));
    expect(client.expense.findFirst).toHaveBeenCalledTimes(1);
  });

  it('refuses to edit or void a completed reconciliation', async () => {
    rootDb.bookkeepingReconciliation.findFirst.mockResolvedValue({ id: 'rec-1', tenantId: 'tenant-1', status: 'RECONCILED' });

    await expect(bookkeepingService.updateReconciliation('rec-1', 'tenant-1', { notes: 'changed' })).rejects.toThrow('cannot be edited');
    await expect(bookkeepingService.deleteReconciliation('rec-1', 'tenant-1')).rejects.toThrow('cannot be voided');

    expect(rootDb.bookkeepingReconciliation.update).not.toHaveBeenCalled();
  });
});
