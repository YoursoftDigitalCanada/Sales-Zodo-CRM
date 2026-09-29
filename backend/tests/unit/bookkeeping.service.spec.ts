const mockDb = {
  $transaction: jest.fn(),
  tenant: { findUnique: jest.fn() },
  file: { findFirst: jest.fn() },
  invoice: { findFirst: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), update: jest.fn(), findMany: jest.fn() },
  expense: { findFirst: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
  client: { findFirst: jest.fn(), findMany: jest.fn() },
  project: { findFirst: jest.fn() },
  bookkeepingAccount: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn(), create: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  bookkeepingVendor: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  bookkeepingTransaction: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), delete: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  bookkeepingTransfer: { create: jest.fn(), count: jest.fn() },
  bookkeepingJournalEntry: { count: jest.fn(), create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  bookkeepingJournalLine: { count: jest.fn() },
  bookkeepingReconciliation: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  bookkeepingRecurringRule: { create: jest.fn(), update: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

function mockBalancedSource(type: 'INCOME' | 'EXPENSE') {
  const bank = { id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET', currency: 'CAD', isActive: true };
  const offset = { id: 'offset-1', tenantId: 'tenant-1', name: type === 'INCOME' ? 'Sales Revenue' : 'Software', type, currency: 'CAD', isActive: true };
  const category = { id: 'category-1', tenantId: 'tenant-1', name: type === 'INCOME' ? 'Sales' : 'Software', type, accountId: offset.id };
  let sourceRecord: any = null;
  mockDb.bookkeepingAccount.findFirst.mockImplementation(({ where }: any) => Promise.resolve(where.id === offset.id ? offset : bank));
  mockDb.bookkeepingCategory.findFirst.mockResolvedValue(category);
  mockDb.bookkeepingTransaction.findFirst.mockImplementation(({ where }: any) => Promise.resolve(
    sourceRecord && (where.id === sourceRecord.id || (where.sourceType === sourceRecord.sourceType && where.sourceId === sourceRecord.sourceId))
      ? sourceRecord : null,
  ));
  mockDb.bookkeepingTransaction.create.mockImplementation(({ data }: any) => {
    sourceRecord = { id: 'tx-1', ...data };
    return Promise.resolve(sourceRecord);
  });
  mockDb.bookkeepingTransaction.update.mockImplementation(({ data }: any) => {
    sourceRecord = { ...sourceRecord, ...data };
    return Promise.resolve(sourceRecord);
  });
  mockDb.bookkeepingJournalEntry.create.mockImplementation(({ data }: any) => Promise.resolve({
    id: 'journal-1', ...data, lines: data.lines.create,
  }));
}

describe('BookkeepingService', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDb.$transaction.mockImplementation((work: any) => Array.isArray(work) ? Promise.all(work) : work(mockDb));
    mockDb.tenant.findUnique.mockResolvedValue({ id: 'tenant-1', settings: { currency: 'CAD' } });
    mockDb.bookkeepingAccount.count.mockResolvedValue(0);
    mockDb.bookkeepingAccount.findMany.mockResolvedValue([]);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingAccount.create.mockImplementation(({ data }) => Promise.resolve({ id: `acct-${data.name}`, ...data }));
    mockDb.bookkeepingAccount.update.mockResolvedValue({});
    mockDb.bookkeepingAccount.updateMany.mockResolvedValue({ count: 1 });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingCategory.findMany.mockResolvedValue([]);
    mockDb.bookkeepingCategory.create.mockImplementation(({ data }) => Promise.resolve({ id: `cat-${data.name}`, ...data }));
    mockDb.bookkeepingCategory.count.mockResolvedValue(0);
    mockDb.bookkeepingVendor.findFirst.mockResolvedValue({ id: 'vendor-1', tenantId: 'tenant-1', name: 'Vendor One' });
    mockDb.bookkeepingVendor.create.mockImplementation(({ data }) => Promise.resolve({ id: 'vendor-1', ...data }));
    mockDb.bookkeepingVendor.update.mockImplementation(({ data }) => Promise.resolve({ id: 'vendor-1', tenantId: 'tenant-1', ...data }));
    mockDb.bookkeepingVendor.findMany.mockResolvedValue([]);
    mockDb.bookkeepingVendor.count.mockResolvedValue(0);
    mockDb.bookkeepingTransaction.count.mockResolvedValue(0);
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([]);
    mockDb.bookkeepingTransaction.findUnique.mockResolvedValue(null);
    mockDb.bookkeepingTransaction.create.mockImplementation(({ data }) => Promise.resolve({ id: 'tx-1', ...data }));
    (mockDb.bookkeepingTransaction as any).createMany = jest.fn().mockResolvedValue({ count: 2 });
    mockDb.bookkeepingTransaction.update.mockImplementation(({ data }) => Promise.resolve({ id: 'tx-1', tenantId: 'tenant-1', ...data }));
    mockDb.bookkeepingTransaction.updateMany.mockResolvedValue({ count: 1 });
    mockDb.bookkeepingTransaction.delete.mockResolvedValue({});
    mockDb.bookkeepingTransfer.create.mockImplementation(({ data }) => Promise.resolve({ id: 'transfer-1', ...data }));
    mockDb.bookkeepingTransfer.count.mockResolvedValue(0);
    mockDb.bookkeepingJournalLine.count.mockResolvedValue(0);
    mockDb.bookkeepingJournalEntry.updateMany.mockResolvedValue({ count: 1 });
    mockDb.bookkeepingJournalEntry.findMany.mockResolvedValue([]);
    mockDb.bookkeepingReconciliation.create.mockImplementation(({ data }) => Promise.resolve({ id: 'rec-1', ...data }));
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue({ id: 'rec-1', tenantId: 'tenant-1', accountId: 'account-1', difference: 0, metadata: { transactionIds: [] } });
    mockDb.bookkeepingReconciliation.update.mockImplementation(({ data }) => Promise.resolve({ id: 'rec-1', tenantId: 'tenant-1', ...data }));
    mockDb.bookkeepingReconciliation.updateMany.mockResolvedValue({ count: 1 });
    mockDb.bookkeepingRecurringRule.create.mockImplementation(({ data }) => Promise.resolve({ id: 'rule-1', ...data }));
    mockDb.bookkeepingRecurringRule.findFirst.mockResolvedValue({ id: 'rule-1', tenantId: 'tenant-1' });
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([]);
    mockDb.bookkeepingRecurringRule.update.mockImplementation(({ data }) => Promise.resolve({ id: 'rule-1', tenantId: 'tenant-1', ...data }));
    mockDb.invoice.findFirst.mockResolvedValue({ id: 'invoice-1', tenantId: 'tenant-1', currency: 'CAD' });
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1',
      tenantId: 'tenant-1',
      invoiceId: 'invoice-1',
      amount: 250,
      status: 'SUCCESSFUL',
      paymentDate: new Date('2026-05-22T00:00:00.000Z'),
      paymentMethod: 'CARD',
      paymentNumber: 'PAY-1',
      reference: 'ref-1',
      invoice: { id: 'invoice-1', tenantId: 'tenant-1', currency: 'CAD' },
    });
    mockDb.invoicePayment.update.mockImplementation(({ data }) => Promise.resolve({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, ...data }));
    mockDb.invoicePayment.findMany.mockResolvedValue([]);
    mockDb.expense.findFirst.mockResolvedValue({
      id: 'expense-1',
      tenantId: 'tenant-1',
      title: 'Software subscription',
      category: 'SOFTWARE',
      amount: 75,
      currency: 'CAD',
      paymentDate: new Date('2026-05-22T00:00:00.000Z'),
      paymentMethod: 'CARD',
      vendor: 'Vendor One',
      receiptNumber: 'R-1',
      status: 'APPROVED',
    });
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1', tenantId: 'tenant-1' });
    mockDb.project.findFirst.mockResolvedValue({ id: 'project-1', tenantId: 'tenant-1' });
  });

  it('sets up default accounts and categories under the current tenant', async () => {
    await bookkeepingService.setup('tenant-1', 'user-1');

    expect(mockDb.bookkeepingAccount.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', name: 'Bank Account', currency: 'CAD' }),
    }));
    expect(mockDb.bookkeepingCategory.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', name: 'Subscriptions', type: 'INCOME' }),
    }));
    expect(mockDb.bookkeepingAccount.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', name: 'Service Revenue' },
    });
    expect(mockDb.bookkeepingAccount.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', name: 'Office Expenses' },
    });
  });

  it('rejects an undated change to a historical opening balance', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', openingBalance: 100, currentBalance: 150 });

    await expect(bookkeepingService.updateAccount('account-1', 'tenant-1', {
      openingBalance: 200,
      tenantId: 'tenant-other',
    })).rejects.toThrow('Opening balances cannot be edited');

    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not reclassify an account after posted activity', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'account-1', tenantId: 'tenant-1', type: 'ASSET', currency: 'CAD',
      isBankAccount: true, openingBalance: 0, currentBalance: 0,
    });
    mockDb.bookkeepingTransaction.count.mockResolvedValue(1);

    await expect(bookkeepingService.updateAccount('account-1', 'tenant-1', { isBankAccount: false }))
      .rejects.toThrow('Account type, currency, and cash classification cannot change after financial activity');

    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', accountId: 'account-1' } });
  });

  it('imports a CSV row once per tenant and reports skipped duplicates accurately', async () => {
    const stored = new Map<string, any>();
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', type: 'ASSET' });
    mockDb.bookkeepingTransaction.findFirst.mockImplementation(({ where }: any) => Promise.resolve(stored.get(`${where.tenantId}:${where.sourceId}`) || null));
    mockDb.bookkeepingTransaction.create.mockImplementation(({ data }: any) => {
      const record = { id: `tx-${stored.size + 1}`, ...data };
      stored.set(`${data.tenantId}:${data.sourceId}`, record);
      return Promise.resolve(record);
    });
    const payload = { transactions: [{ description: 'Customer deposit', amount: 125, transactionDate: '2026-05-01', type: 'INCOME', accountId: 'account-1' }] };

    const first = await bookkeepingService.importTransactions('tenant-1', payload, 'user-1');
    const repeated = await bookkeepingService.importTransactions('tenant-1', payload, 'user-1');
    const anotherTenant = await bookkeepingService.importTransactions('tenant-2', payload, 'user-2');

    expect(first).toEqual(expect.objectContaining({ createdCount: 1, skippedCount: 0, needsReviewCount: 1 }));
    expect(repeated).toEqual(expect.objectContaining({ createdCount: 0, skippedCount: 1 }));
    expect(anotherTenant).toEqual(expect.objectContaining({ createdCount: 1, skippedCount: 0, needsReviewCount: 1 }));
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledTimes(2);
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.create.mock.calls[0][0].data).toEqual(expect.objectContaining({
      tenantId: 'tenant-1', sourceType: 'CSV_IMPORT', sourceId: expect.any(String), status: 'PENDING',
      metadata: expect.objectContaining({ syncStatus: 'needs_review', postingIssue: expect.any(String) }),
    }));
  });

  it('keeps repeated identical CSV rows distinct and rejects a missing tenant account', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', type: 'ASSET' });
    const row = { description: 'Monthly fee', amount: 10, transactionDate: '2026-05-01', type: 'EXPENSE', accountId: 'account-1' };
    const imported = await bookkeepingService.importTransactions('tenant-1', { transactions: [row, row] });
    expect(imported.createdCount).toBe(2);
    const [first, second] = mockDb.bookkeepingTransaction.create.mock.calls.map(([args]: any[]) => args.data.sourceId);
    expect(first).not.toBe(second);

    mockDb.bookkeepingAccount.findFirst.mockResolvedValue(null);
    await expect(bookkeepingService.importTransactions('tenant-1', { transactions: [row] })).rejects.toThrow('Account does not belong to this tenant');
  });

  it('rejects an impossible CSV date before creating a ledger transaction', async () => {
    await expect(bookkeepingService.importTransactions('tenant-1', {
      transactions: [{ description: 'Invalid calendar day', amount: 25, transactionDate: '2026-02-31T00:00:00.000Z', type: 'INCOME', accountId: 'account-1' }],
    })).rejects.toThrow('Imported transactions need a positive amount and valid date');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
  });

  it('does not replace a reconciled imported transaction', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', type: 'ASSET' });
    mockDb.bookkeepingTransaction.findFirst.mockImplementation(({ where }: any) => Promise.resolve({
      id: 'existing-1', tenantId: where.tenantId, sourceType: 'CSV_IMPORT', sourceId: where.sourceId,
      accountId: 'account-1', status: 'RECONCILED', isReconciled: true,
    }));
    await expect(bookkeepingService.importTransactions('tenant-1', {
      duplicateStrategy: 'REPLACE',
      transactions: [{ description: 'Deposit', amount: 50, transactionDate: '2026-05-01', type: 'INCOME', accountId: 'account-1' }],
    })).rejects.toThrow('Unreconcile this transaction before editing or voiding it.');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
  });

  it('hydrates payment ledger data from the linked invoice automatically', () => {
    const data = (bookkeepingService as any).invoicePaymentTransactionData({
      id: 'payment-1',
      amount: 250,
      status: 'SUCCESSFUL',
      paymentDate: new Date('2026-05-22T00:00:00.000Z'),
      invoiceId: 'invoice-1',
      invoice: {
        invoiceNumber: 'INV-100',
        currency: 'CAD',
        clientId: 'client-from-invoice',
        projectId: 'deal-from-invoice',
        quoteId: 'proposal-1',
        contractId: 'contract-1',
      },
    }, { id: 'account-1' }, { id: 'category-1' });

    expect(data).toEqual(expect.objectContaining({
      description: 'Invoice payment INV-100',
      clientId: 'client-from-invoice',
      projectId: 'deal-from-invoice',
      invoiceId: 'invoice-1',
      metadata: expect.objectContaining({
        syncStatus: 'synced',
        invoiceNumber: 'INV-100',
        proposalId: 'proposal-1',
        contractId: 'contract-1',
      }),
    }));
  });

  it('creates a posted income transaction and increases the selected account balance', async () => {
    mockBalancedSource('INCOME');

    await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'account-1',
      categoryId: 'category-1',
      type: 'INCOME',
      description: 'Invoice payment',
      amount: 250,
      currency: 'CAD',
      transactionDate: '2026-05-22',
      status: 'POSTED',
    }, 'user-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', amount: '250.00', sourceType: 'MANUAL' }),
    }));
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'account-1', tenantId: 'tenant-1' }),
      data: { currentBalance: { increment: '250.00' } },
    }));
    expect(mockDb.bookkeepingJournalEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ lines: { create: expect.arrayContaining([
        expect.objectContaining({ accountId: 'account-1', debit: '250.00' }),
        expect.objectContaining({ accountId: 'offset-1', credit: '250.00' }),
      ]) } }),
    }));
  });

  it('rejects unbalanced journal entries before posting', async () => {
    await expect(bookkeepingService.createJournalEntry('tenant-1', {
      description: 'Bad entry',
      entryDate: '2026-05-22',
      lines: [
        { accountId: 'account-1', debit: 100, credit: 0 },
        { accountId: 'account-2', debit: 0, credit: 50 },
      ],
    })).rejects.toThrow('Journal entry must balance');
  });

  it('posts journal balances and status in the same tenant-scoped transaction', async () => {
    const entry = {
      id: 'journal-1', tenantId: 'tenant-1', status: 'DRAFT',
      lines: [
        { accountId: 'asset-1', debit: 100, credit: 0 },
        { accountId: 'income-1', debit: 0, credit: 100 },
      ],
    };
    mockDb.bookkeepingJournalEntry.findFirst.mockResolvedValue(entry);
    mockDb.bookkeepingAccount.findFirst
      .mockResolvedValueOnce({ id: 'asset-1', tenantId: 'tenant-1', type: 'ASSET' })
      .mockResolvedValueOnce({ id: 'income-1', tenantId: 'tenant-1', type: 'INCOME' });

    await bookkeepingService.postJournalEntry('journal-1', 'tenant-1', 'user-1');

    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(mockDb.bookkeepingJournalEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'journal-1', tenantId: 'tenant-1', status: 'DRAFT' },
      data: { status: 'POSTED', postedAt: expect.any(Date) },
    });
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'asset-1', tenantId: 'tenant-1', isActive: true },
      data: { currentBalance: { increment: '100.00' } },
    });
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'income-1', tenantId: 'tenant-1', isActive: true },
      data: { currentBalance: { increment: '100.00' } },
    });
  });

  it('does not post a journal twice or allow status bypass through edit', async () => {
    mockDb.bookkeepingJournalEntry.findFirst.mockResolvedValue({ id: 'journal-1', tenantId: 'tenant-1', status: 'POSTED', lines: [] });
    await bookkeepingService.postJournalEntry('journal-1', 'tenant-1');
    expect(mockDb.bookkeepingJournalEntry.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();

    mockDb.bookkeepingJournalEntry.findFirst.mockResolvedValue({ id: 'journal-1', tenantId: 'tenant-1', status: 'DRAFT', lines: [] });
    await expect(bookkeepingService.updateJournalEntry('journal-1', 'tenant-1', { status: 'POSTED' }))
      .rejects.toThrow('Use the post or void action');
  });

  it('blocks a concurrent journal claim before changing balances', async () => {
    mockDb.bookkeepingJournalEntry.findFirst.mockResolvedValue({
      id: 'journal-1', tenantId: 'tenant-1', status: 'DRAFT',
      lines: [{ accountId: 'asset-1', debit: 100, credit: 0 }, { accountId: 'income-1', debit: 0, credit: 100 }],
    });
    mockDb.bookkeepingJournalEntry.updateMany.mockResolvedValue({ count: 0 });

    await expect(bookkeepingService.postJournalEntry('journal-1', 'tenant-1'))
      .rejects.toThrow('already posted or changed');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('reverses a posted journal against inactive accounts without crossing tenants', async () => {
    mockDb.bookkeepingJournalEntry.findFirst.mockResolvedValue({
      id: 'journal-1', tenantId: 'tenant-1', status: 'POSTED',
      lines: [{ accountId: 'asset-1', debit: 100, credit: 0 }, { accountId: 'income-1', debit: 0, credit: 100 }],
    });
    mockDb.bookkeepingAccount.findFirst
      .mockResolvedValueOnce({ id: 'asset-1', tenantId: 'tenant-1', type: 'ASSET', isActive: false })
      .mockResolvedValueOnce({ id: 'income-1', tenantId: 'tenant-1', type: 'INCOME', isActive: false });

    await bookkeepingService.voidJournalEntry('journal-1', 'tenant-1');

    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenCalledWith({
      where: { id: 'asset-1', tenantId: 'tenant-1' },
      data: { currentBalance: { decrement: '100.00' } },
    });
    expect(mockDb.bookkeepingJournalEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'journal-1', tenantId: 'tenant-1', status: 'POSTED' },
      data: { status: 'VOID' },
    });
  });

  it('rejects transactions linked to a client from another tenant', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.client.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'account-1',
      clientId: 'client-other',
      type: 'INCOME',
      description: 'Cross tenant client',
      amount: 100,
      transactionDate: '2026-05-22',
    })).rejects.toThrow('Client does not belong to this tenant');
  });

  it('blocks voiding reconciled transactions until they are unreconciled', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({
      id: 'tx-1',
      tenantId: 'tenant-1',
      status: 'RECONCILED',
      isReconciled: true,
      accountId: 'account-1',
    });

    await expect(bookkeepingService.voidTransaction('tx-1', 'tenant-1')).rejects.toThrow('Unreconcile this transaction');
    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalled();
  });

  it('blocks deleting reconciled transactions until they are unreconciled', async () => {
    mockDb.bookkeepingTransaction.findUnique.mockResolvedValue({
      id: 'tx-1',
      tenantId: 'tenant-1',
      status: 'RECONCILED',
      isReconciled: true,
      accountId: 'account-1',
      sourceType: 'MANUAL',
    });

    await expect(bookkeepingService.deleteTransaction('tx-1', 'tenant-1')).rejects.toThrow('Unreconcile this transaction');
    expect(mockDb.bookkeepingTransaction.delete).not.toHaveBeenCalled();
  });

  it('blocks permanent deletion of source-synced transactions', async () => {
    mockDb.bookkeepingTransaction.findUnique.mockResolvedValue({
      id: 'tx-1',
      tenantId: 'tenant-1',
      status: 'POSTED',
      isReconciled: false,
      sourceType: 'INVOICE_PAYMENT',
      sourceId: 'payment-1',
    });

    await expect(bookkeepingService.deleteTransaction('tx-1', 'tenant-1')).rejects.toThrow('Synced transactions cannot be deleted');
    expect(mockDb.bookkeepingTransaction.delete).not.toHaveBeenCalled();
  });

  it('syncs the same invoice payment into only one bookkeeping transaction', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockBalancedSource('INCOME');

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');
    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledTimes(1);
    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledTimes(1);
    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({
        skipSourceIdempotency: expect.anything(),
      }),
    }));
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        sourceType: 'INVOICE_PAYMENT',
        sourceId: 'payment-1',
      }),
    }));
  });

  it('keeps vendors tenant-scoped', async () => {
    mockDb.bookkeepingVendor.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.getVendor('vendor-other', 'tenant-1')).rejects.toThrow('Vendor not found');
    expect(mockDb.bookkeepingVendor.findFirst).toHaveBeenCalledWith({ where: { id: 'vendor-other', tenantId: 'tenant-1' } });
  });

  it('calculates reconciliation difference from statement and account balances', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', currentBalance: 1000 });

    await bookkeepingService.createReconciliation('tenant-1', {
      accountId: 'account-1',
      statementDate: '2026-05-23',
      statementStartingBalance: 900,
      statementEndingBalance: 975,
      transactionIds: [],
    }, 'user-1');

    expect(mockDb.bookkeepingReconciliation.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        accountId: 'account-1',
        systemEndingBalance: '1000.00',
        difference: '-25.00',
        metadata: { transactionIds: [] },
      }),
    }));
  });

  it('blocks cross-tenant reconciliation transaction ids', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', currentBalance: 1000 });
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([]);

    await expect(bookkeepingService.createReconciliation('tenant-1', {
      accountId: 'account-1',
      statementDate: '2026-05-23',
      statementEndingBalance: 1000,
      transactionIds: ['tx-other'],
    })).rejects.toThrow('Reconciliation includes invalid transactions');
  });

  it.each(['PENDING', 'VOID', 'NEEDS_REVIEW'])('does not reconcile a %s transaction into reported income', async (status) => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({ id: 'tx-1', tenantId: 'tenant-1', status, isReconciled: false });

    await expect(bookkeepingService.reconcileTransaction('tx-1', 'tenant-1'))
      .rejects.toThrow('Only posted transactions can be reconciled');
    expect(mockDb.bookkeepingTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('requires statement completion instead of directly marking a posted transaction reconciled', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({ id: 'tx-1', tenantId: 'tenant-1', status: 'POSTED', isReconciled: false });

    await expect(bookkeepingService.reconcileTransaction('tx-1', 'tenant-1'))
      .rejects.toThrow('Complete a balanced statement reconciliation');
    expect(mockDb.bookkeepingTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('cannot unreconcile an unposted transaction', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({ id: 'tx-1', tenantId: 'tenant-1', status: 'PENDING', isReconciled: false });
    await expect(bookkeepingService.unreconcileTransaction('tx-1', 'tenant-1'))
      .rejects.toThrow('Only reconciled transactions can be unreconciled');
  });

  it('does not reopen a transaction inside a completed statement period', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({
      id: 'tx-1', tenantId: 'tenant-1', accountId: 'account-1', status: 'RECONCILED',
      isReconciled: true, transactionDate: new Date('2026-05-20'),
    });
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue({ id: 'closed-1' });

    await expect(bookkeepingService.unreconcileTransaction('tx-1', 'tenant-1'))
      .rejects.toThrow('completed statement period');
    expect(mockDb.bookkeepingTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('rejects pending rows in a reconciliation draft', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', currentBalance: 1000 });
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([]);
    await expect(bookkeepingService.createReconciliation('tenant-1', {
      accountId: 'account-1', statementDate: '2026-05-23', statementEndingBalance: 1000, transactionIds: ['pending-tx'],
    })).rejects.toThrow('Reconciliation includes invalid transactions');
    expect(mockDb.bookkeepingTransaction.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', id: { in: ['pending-tx'] }, accountId: 'account-1', transactionDate: { lt: new Date('2026-05-24') }, status: 'POSTED', isReconciled: false },
    });
  });

  it('cannot complete a reconciliation after its account balance changes', async () => {
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue({
      id: 'rec-1', tenantId: 'tenant-1', accountId: 'account-1', status: 'DRAFT',
      statementEndingBalance: 1000, difference: 0, metadata: { transactionIds: [] },
    });
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', currentBalance: 900 });

    await expect(bookkeepingService.completeReconciliation('rec-1', 'tenant-1'))
      .rejects.toThrow('current account balance');
    expect(mockDb.bookkeepingTransaction.updateMany).not.toHaveBeenCalled();
  });

  it('cannot close a past statement using a balance that includes later activity', async () => {
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue({
      id: 'rec-1', tenantId: 'tenant-1', accountId: 'account-1', status: 'DRAFT',
      statementDate: new Date('2026-05-23'), statementEndingBalance: '1000.00', metadata: { transactionIds: [] },
    });
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', currentBalance: '1000.00' });
    mockDb.bookkeepingTransaction.count.mockResolvedValue(1);

    await expect(bookkeepingService.completeReconciliation('rec-1', 'tenant-1'))
      .rejects.toThrow('later account activity');
    expect(mockDb.bookkeepingReconciliation.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ transactionDate: { gte: new Date('2026-05-24') } }),
    });
  });

  it('prevents direct completed status in reconciliation edits', async () => {
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue({ id: 'rec-1', tenantId: 'tenant-1', status: 'DRAFT', accountId: 'account-1' });
    await expect(bookkeepingService.updateReconciliation('rec-1', 'tenant-1', { status: 'RECONCILED' }))
      .rejects.toThrow('Use the complete or void action');
    expect(mockDb.bookkeepingReconciliation.updateMany).not.toHaveBeenCalled();
  });

  it('creates a due recurring transaction once for the same scheduled run', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockBalancedSource('EXPENSE');
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([
      {
        id: 'rule-1',
        tenantId: 'tenant-1',
        type: 'EXPENSE',
        name: 'Software subscription',
        amount: 50,
        currency: 'CAD',
        accountId: 'account-1',
        categoryId: 'category-1',
        frequency: 'MONTHLY',
        nextRunAt: new Date('2026-05-01T00:00:00.000Z'),
        endAt: null,
        isActive: true,
      },
    ]);
    await bookkeepingService.runDueRecurringRules('tenant-1', 'user-1');
    await bookkeepingService.runDueRecurringRules('tenant-1', 'user-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledTimes(1);
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        sourceType: 'RECURRING_RULE',
        sourceId: 'rule-1:2026-05-01',
      }),
    }));
  });

  it('rejects receipt files from another tenant', async () => {
    mockDb.file.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.attachReceipt('tx-1', 'tenant-1', 'file-other')).rejects.toThrow('Receipt file does not belong to this tenant');
    expect(mockDb.file.findFirst).toHaveBeenCalledWith({ where: { id: 'file-other', tenantId: 'tenant-1', deletedAt: null } });
  });

  it('exports transactions using the current tenant scope', async () => {
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([{ transactionDate: new Date('2026-05-23T00:00:00.000Z'), transactionNumber: 'BT-1', type: 'INCOME', description: 'Payment', amount: 100, currency: 'CAD', status: 'POSTED', sourceType: 'MANUAL' }]);

    const csv = await bookkeepingService.transactionsCsv('tenant-1', { dateFrom: '2026-05-01', dateTo: '2026-05-31' });

    expect(mockDb.bookkeepingTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1' }),
    }));
    expect(csv).toContain('BT-1');
    const where = mockDb.bookkeepingTransaction.findMany.mock.calls[0][0].where;
    expect(where.transactionDate.lte.toISOString()).toBe('2026-05-31T23:59:59.999Z');
  });

  it('creates transfer ledger rows with distinct transaction numbers inside the same database transaction', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', type: 'ASSET' });

    await bookkeepingService.createTransfer('tenant-1', {
      fromAccountId: 'account-1',
      toAccountId: 'account-2',
      amount: 25,
      currency: 'CAD',
      transferDate: '2026-09-28',
    });

    const rows = (mockDb.bookkeepingTransaction as any).createMany.mock.calls[0][0].data;
    expect(rows[0].transactionNumber).not.toBe(rows[1].transactionNumber);
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'account-1', tenantId: 'tenant-1', isActive: true },
      data: { currentBalance: { decrement: '25.00' } },
    });
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'account-2', tenantId: 'tenant-1', isActive: true },
      data: { currentBalance: { increment: '25.00' } },
    });
  });

  it('rejects transfers to liabilities and between different currencies', async () => {
    mockDb.bookkeepingAccount.findFirst
      .mockResolvedValueOnce({ id: 'asset-1', type: 'ASSET', currency: 'CAD' })
      .mockResolvedValueOnce({ id: 'liability-1', type: 'LIABILITY', currency: 'CAD' });
    const transfer = { fromAccountId: 'asset-1', toAccountId: 'liability-1', amount: 25, currency: 'CAD', transferDate: '2026-09-28' };

    await expect(bookkeepingService.createTransfer('tenant-1', transfer)).rejects.toThrow('Transfers require two asset accounts');

    mockDb.bookkeepingAccount.findFirst
      .mockResolvedValueOnce({ id: 'asset-1', type: 'ASSET', currency: 'CAD' })
      .mockResolvedValueOnce({ id: 'asset-2', type: 'ASSET', currency: 'USD' });
    await expect(bookkeepingService.createTransfer('tenant-1', { ...transfer, toAccountId: 'asset-2' }))
      .rejects.toThrow('Transfers between different currencies require an exchange entry');
    expect(mockDb.bookkeepingTransfer.create).not.toHaveBeenCalled();
  });

  it('keeps transfer writes tenant-scoped and aborts if a destination account cannot be claimed', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', type: 'ASSET', currency: 'CAD' });
    mockDb.bookkeepingAccount.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await expect(bookkeepingService.createTransfer('tenant-1', {
      tenantId: 'tenant-other',
      fromAccountId: 'account-1', toAccountId: 'account-2', amount: 25,
      currency: 'CAD', transferDate: '2026-09-28',
    })).rejects.toThrow('Transfer account changed or is no longer active');

    expect(mockDb.bookkeepingTransfer.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1' }),
    }));
    expect((mockDb.bookkeepingTransaction as any).createMany).not.toHaveBeenCalled();
  });

  it('neutralizes spreadsheet formulas in transaction CSV exports', async () => {
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([{
      transactionDate: new Date('2026-09-28T00:00:00.000Z'),
      transactionNumber: 'BT-1',
      type: 'INCOME',
      description: '=HYPERLINK("https://example.invalid")',
      amount: 100,
      currency: 'CAD',
      status: 'POSTED',
      sourceType: 'MANUAL',
    }]);

    const csv = await bookkeepingService.transactionsCsv('tenant-1', {});

    expect(csv).toContain(`"'=HYPERLINK(""https://example.invalid"")"`);
  });

  it('derives tax summary from issued invoices and posted tax-category expenses', async () => {
    mockDb.invoice.aggregate.mockResolvedValue({ _sum: { taxAmount: 130, subtotal: 1000 } });
    mockDb.expense.aggregate.mockResolvedValue({ _sum: { amount: 400 } });
    mockDb.bookkeepingCategory.findMany.mockResolvedValue([{ id: 'tax-category', name: 'Taxes', type: 'EXPENSE' }]);
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([
      { type: 'EXPENSE', categoryId: 'tax-category', amount: 45, status: 'POSTED', transactionDate: new Date('2026-05-22T00:00:00.000Z') },
      { type: 'EXPENSE', categoryId: 'other-category', amount: 25, status: 'POSTED', transactionDate: new Date('2026-05-22T00:00:00.000Z') },
    ]);

    const report = await bookkeepingService.taxSummary('tenant-1', { dateFrom: '2026-05-01', dateTo: '2026-05-31' });

    expect(mockDb.invoice.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', status: { notIn: ['DRAFT', 'CANCELLED'] } }),
    }));
    expect(report).toEqual(expect.objectContaining({
      taxCollected: 130,
      taxPaid: 45,
      netTaxEstimate: 85,
      taxableSales: 1000,
      expenseBase: 400,
    }));
  });

  it('failed payment voids the source bookkeeping transaction when unreconciled', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, status: 'FAILED', invoice: { currency: 'CAD' } });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 });

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith({ where: { id: 'tx-1' }, data: { status: 'VOID', isReconciled: false, metadata: { syncStatus: 'voided' } } });
  });

  it('refunded payment creates a refund reversal transaction', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, status: 'REFUNDED', refundAmount: 250, invoice: { currency: 'CAD' } });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce(null);

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        type: 'REFUND',
        sourceType: 'INVOICE_PAYMENT_REVERSAL',
        sourceId: 'payment-1:REFUNDED:250.00',
        amount: '250.00',
      }),
    }));
  });

  it('partial refund creates a reversal for only the refunded amount', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, status: 'PARTIALLY_REFUNDED', refundAmount: 75, invoice: { currency: 'CAD' } });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce(null);

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'REFUND', sourceId: 'payment-1:PARTIALLY_REFUNDED:75.00', amount: '75.00' }),
    }));
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rejects a refund larger than its original receipt', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', tenantId: 'tenant-1', amount: '100.00', refundAmount: '100.01',
      status: 'PARTIALLY_REFUNDED', invoice: { currency: 'CAD' },
    });
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({
      id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1',
      status: 'POSTED', amount: '100.00',
    });

    await expect(bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1'))
      .rejects.toThrow('cannot exceed the original receipt');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
  });

  it('rejects an over-refunded new payment before posting its original receipt', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', tenantId: 'tenant-1', amount: '100.00', refundAmount: '100.01',
      status: 'PARTIALLY_REFUNDED', invoice: { currency: 'CAD' },
    });
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1'))
      .rejects.toThrow('cannot exceed the original receipt');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });

  it('profit and loss subtracts payment refunds from income', async () => {
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([
      { type: 'INCOME', amount: 250, status: 'POSTED', categoryId: 'category-1', transactionDate: new Date('2026-05-22T00:00:00.000Z') },
      { type: 'REFUND', sourceType: 'INVOICE_PAYMENT_REVERSAL', amount: 75, status: 'POSTED', categoryId: 'category-1', transactionDate: new Date('2026-05-23T00:00:00.000Z') },
      { type: 'EXPENSE', amount: 40, status: 'POSTED', categoryId: 'category-2', transactionDate: new Date('2026-05-24T00:00:00.000Z') },
    ]);
    mockDb.bookkeepingCategory.findMany
      .mockResolvedValueOnce([{ id: 'category-1', name: 'Subscriptions' }])
      .mockResolvedValueOnce([{ id: 'category-2', name: 'Software' }]);

    const report = await bookkeepingService.profitLoss('tenant-1', { dateFrom: '2026-05-01', dateTo: '2026-05-31' });

    expect(report.totals.income).toBe(175);
    expect(report.totals.expenses).toBe(40);
    expect(report.netProfit).toBe(135);
    expect(report.income).toEqual([{ name: 'Subscriptions', total: 175 }]);
  });

  it('reports only posted or reconciled transactions, excluding pending expenses', async () => {
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([]);
    await bookkeepingService.profitLoss('tenant-1', { dateFrom: '2026-05-01', dateTo: '2026-05-31' });
    expect(mockDb.bookkeepingTransaction.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        transactionDate: { gte: expect.any(Date), lte: expect.any(Date) },
        status: { in: ['POSTED', 'RECONCILED'] },
      },
      orderBy: { transactionDate: 'asc' },
    });
  });

  it('returns balance sheet asset and liability keys consumed by the CRM', async () => {
    mockDb.bookkeepingAccount.findMany.mockResolvedValue([
      { id: 'bank-1', type: 'ASSET', currentBalance: 5000 },
      { id: 'liability-1', type: 'LIABILITY', currentBalance: 250 },
      { id: 'equity-1', type: 'EQUITY', currentBalance: 100 },
    ]);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');
    expect(sheet.asset.total).toBe(5000);
    expect(sheet.liability.total).toBe(250);
    expect(sheet.equity.total).toBe(100);
    expect(sheet.difference).toBe(4650);
    expect(sheet.isBalanced).toBe(false);
    expect(mockDb.bookkeepingAccount.findMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
  });

  it('voided payment voids source bookkeeping transaction', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, status: 'VOIDED', invoice: { currency: 'CAD' } });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'POSTED', accountId: null, amount: 250 });

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith({ where: { id: 'tx-1' }, data: { status: 'VOID', isReconciled: false, metadata: { syncStatus: 'voided' } } });
  });

  it('reconciled failed payment creates reversal instead of silently mutating the reconciled transaction', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1', invoiceId: 'invoice-1', amount: 250, status: 'FAILED', invoice: { currency: 'CAD' } });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'RECONCILED', isReconciled: true, accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'INVOICE_PAYMENT', sourceId: 'payment-1', status: 'RECONCILED', isReconciled: true, accountId: 'account-1', amount: 250, currency: 'CAD', description: 'Invoice payment', invoiceId: 'invoice-1' })
      .mockResolvedValueOnce(null);

    await bookkeepingService.syncInvoicePayment('tenant-1', 'payment-1');

    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalledWith({ where: { id: 'tx-1' }, data: expect.objectContaining({ status: 'VOID' }) });
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ type: 'REFUND', sourceType: 'INVOICE_PAYMENT_REVERSAL', sourceId: 'payment-1:FAILED:250.00' }),
    }));
  });

  it('approved expense creates a synced expense transaction once', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockBalancedSource('EXPENSE');

    await bookkeepingService.syncExpense('tenant-1', 'expense-1');
    await bookkeepingService.syncExpense('tenant-1', 'expense-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledTimes(1);
    expect(mockDb.$transaction).toHaveBeenCalledTimes(2);
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        type: 'EXPENSE',
        sourceType: 'EXPENSE',
        sourceId: 'expense-1',
        amount: '75.00',
        status: 'POSTED',
        metadata: expect.objectContaining({ syncStatus: 'synced' }),
      }),
    }));
  });

  it('draft expense creates a pending needs-review transaction', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.expense.findFirst.mockResolvedValueOnce({
      id: 'expense-1',
      tenantId: 'tenant-1',
      title: 'Draft expense',
      category: 'SOFTWARE',
      amount: 75,
      currency: 'CAD',
      paymentDate: new Date('2026-05-22T00:00:00.000Z'),
      paymentMethod: 'CARD',
      status: 'DRAFT',
    });
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE' });
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);

    await bookkeepingService.syncExpense('tenant-1', 'expense-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'PENDING', metadata: expect.objectContaining({ syncStatus: 'needs_review' }) }),
    }));
  });

  it('updated expense updates unreconciled source transaction safely', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE' });
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValueOnce({
      id: 'tx-1',
      tenantId: 'tenant-1',
      type: 'EXPENSE',
      sourceType: 'EXPENSE',
      sourceId: 'expense-1',
      status: 'POSTED',
      accountId: 'account-1',
      amount: 50,
    }).mockResolvedValueOnce({
      id: 'tx-1',
      tenantId: 'tenant-1',
      type: 'EXPENSE',
      sourceType: 'EXPENSE',
      sourceId: 'expense-1',
      status: 'POSTED',
      accountId: 'account-1',
      amount: 50,
    });
    mockDb.bookkeepingTransaction.update.mockImplementation(({ data }) => Promise.resolve({ id: 'tx-1', tenantId: 'tenant-1', ...data, type: data.type || 'EXPENSE' }));

    await bookkeepingService.syncExpense('tenant-1', 'expense-1');

    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'tx-1' },
      data: expect.objectContaining({ amount: '75.00', metadata: expect.objectContaining({ syncStatus: 'synced' }) }),
    }));
  });

  it('deleted expense reverses safely when source transaction is reconciled', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.expense.findFirst.mockResolvedValueOnce(null);
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'EXPENSE', sourceId: 'expense-1', status: 'RECONCILED', isReconciled: true, accountId: 'account-1', amount: 75, currency: 'CAD', description: 'Software subscription', expenseId: 'expense-1' })
      .mockResolvedValueOnce(null);

    await bookkeepingService.syncExpense('tenant-1', 'expense-1');

    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalledWith({ where: { id: 'tx-1' }, data: expect.objectContaining({ status: 'VOID' }) });
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        type: 'ADJUSTMENT',
        sourceType: 'EXPENSE_REVERSAL',
        sourceId: 'expense-1:VOIDED:75.00',
        metadata: expect.objectContaining({ syncStatus: 'reversed' }),
      }),
    }));
  });

  it('reconciled expense increase creates an additional expense adjustment instead of increasing cash', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({ id: 'account-1', tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET' });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'category-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE' });
    mockDb.expense.findFirst.mockResolvedValueOnce({
      id: 'expense-1',
      tenantId: 'tenant-1',
      title: 'Software subscription',
      category: 'SOFTWARE',
      amount: 125,
      currency: 'CAD',
      paymentDate: new Date('2026-05-22T00:00:00.000Z'),
      paymentMethod: 'CARD',
      vendor: 'Vendor One',
      receiptNumber: 'R-1',
      status: 'APPROVED',
    });
    mockDb.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'tx-1', tenantId: 'tenant-1', sourceType: 'EXPENSE', sourceId: 'expense-1', status: 'RECONCILED', isReconciled: true, accountId: 'account-1', amount: 75, currency: 'CAD', description: 'Software subscription', expenseId: 'expense-1' })
      .mockResolvedValueOnce(null);

    await bookkeepingService.syncExpense('tenant-1', 'expense-1');

    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        type: 'EXPENSE',
        sourceType: 'EXPENSE_REVERSAL',
        sourceId: 'expense-1:EXPENSE_INCREASED:50.00',
        amount: '50.00',
        metadata: expect.objectContaining({ syncStatus: 'reversed' }),
      }),
    }));
  });

  it('profit and loss subtracts reconciled expense reduction adjustments from expenses', async () => {
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([
      { type: 'EXPENSE', amount: 100, status: 'POSTED', categoryId: 'category-1', transactionDate: new Date('2026-05-22T00:00:00.000Z') },
      { type: 'ADJUSTMENT', amount: 25, status: 'POSTED', categoryId: 'category-1', metadata: { originalSourceType: 'EXPENSE' }, transactionDate: new Date('2026-05-23T00:00:00.000Z') },
    ]);
    mockDb.bookkeepingCategory.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'category-1', name: 'Software' }]);

    const report = await bookkeepingService.profitLoss('tenant-1', { dateFrom: '2026-05-01', dateTo: '2026-05-31' });

    expect(report.totals.expenses).toBe(75);
    expect(report.netProfit).toBe(-75);
    expect(report.expenses).toEqual([{ name: 'Software', total: 75 }]);
  });

  it('source idempotency prevents duplicate active bookkeeping entries', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValueOnce({
      id: 'tx-existing', tenantId: 'tenant-1', sourceType: 'CUSTOM_SOURCE', sourceId: 'source-1',
      status: 'POSTED', type: 'INCOME', description: 'Idempotent source', amount: '100.00',
      transactionDate: new Date('2026-05-22'),
    });

    const result = await bookkeepingService.createTransaction('tenant-1', {
      type: 'INCOME',
      sourceType: 'CUSTOM_SOURCE',
      sourceId: 'source-1',
      description: 'Idempotent source',
      amount: 100,
      transactionDate: '2026-05-22',
    });

    expect(result.id).toBe('tx-existing');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
  });

  it('payment reversal lookup is tenant-scoped', async () => {
    mockDb.invoicePayment.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.createInvoicePaymentReversal('tenant-1', 'payment-other', 50)).rejects.toThrow('Invoice payment not found');
    expect(mockDb.invoicePayment.findFirst).toHaveBeenCalledWith({ where: { id: 'payment-other', tenantId: 'tenant-1' }, include: { invoice: { include: { items: true } } } });
  });

  it('rejects an oversized direct reversal before posting a missing source receipt', async () => {
    mockDb.bookkeepingAccount.count.mockResolvedValue(1);
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', tenantId: 'tenant-1', amount: '100.00', invoice: { currency: 'CAD' },
    });
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);

    await expect(bookkeepingService.createInvoicePaymentReversal('tenant-1', 'payment-1', '100.01'))
      .rejects.toThrow('cannot exceed the original receipt');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });
});
