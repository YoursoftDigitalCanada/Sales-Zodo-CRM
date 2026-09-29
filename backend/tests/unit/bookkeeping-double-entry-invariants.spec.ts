const mockAccounts = new Map<string, any>();
const mockCategories = new Map<string, any>();
const mockTransactions = new Map<string, any>();
const mockJournals = new Map<string, any>();

const mockDb: any = {
  $transaction: jest.fn(),
  bookkeepingAccount: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn(), upsert: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn() },
  invoicePayment: { findFirst: jest.fn() },
  bookkeepingTransaction: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn(), createMany: jest.fn() },
  bookkeepingJournalEntry: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn(), findMany: jest.fn() },
  bookkeepingReconciliation: { findFirst: jest.fn() },
  bookkeepingRecurringRule: { findMany: jest.fn(), update: jest.fn() },
  bookkeepingTransfer: { create: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

const account = (id: string, type: string, tenantId = 'tenant-1') => ({
  id, tenantId, type, currency: 'CAD', isActive: true, currentBalance: 0, openingBalance: 0,
});

describe('bookkeeping double-entry invariants', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccounts.clear();
    mockCategories.clear();
    mockTransactions.clear();
    mockJournals.clear();
    mockAccounts.set('bank', account('bank', 'ASSET'));
    mockAccounts.set('revenue', account('revenue', 'INCOME'));
    mockAccounts.set('expense', account('expense', 'EXPENSE'));
    mockAccounts.set('bank-2', account('bank-2', 'ASSET'));
    mockCategories.set('sales', { id: 'sales', tenantId: 'tenant-1', type: 'INCOME', accountId: 'revenue' });
    mockCategories.set('software', { id: 'software', tenantId: 'tenant-1', type: 'EXPENSE', accountId: 'expense' });

    mockDb.$transaction.mockImplementation((work: (client: any) => Promise<any>) => work(mockDb));
    mockDb.bookkeepingAccount.findFirst.mockImplementation(({ where }: any) => {
      const found = mockAccounts.get(where.id);
      return Promise.resolve(found?.tenantId === where.tenantId && (where.isActive === undefined || found.isActive === where.isActive) ? found : null);
    });
    mockDb.bookkeepingAccount.create.mockImplementation(({ data }: any) => {
      const created = { id: `account-${mockAccounts.size + 1}`, isActive: true, ...data };
      mockAccounts.set(created.id, created);
      return Promise.resolve(created);
    });
    mockDb.bookkeepingAccount.updateMany.mockImplementation(({ where, data }: any) => {
      const found = mockAccounts.get(where.id);
      if (!found || found.tenantId !== where.tenantId || (where.isActive && !found.isActive)) return Promise.resolve({ count: 0 });
      found.currentBalance = Number(found.currentBalance) + Number(data.currentBalance.increment || 0) - Number(data.currentBalance.decrement || 0);
      return Promise.resolve({ count: 1 });
    });
    mockDb.bookkeepingAccount.upsert.mockImplementation(({ where, create }: any) => {
      const existing = [...mockAccounts.values()].find((row) => row.tenantId === where.tenantId_name.tenantId && row.name === where.tenantId_name.name);
      if (existing) return Promise.resolve(existing);
      const created = { id: `clearing-${mockAccounts.size}`, isActive: true, ...create };
      mockAccounts.set(created.id, created);
      return Promise.resolve(created);
    });
    mockDb.bookkeepingCategory.findFirst.mockImplementation(({ where }: any) => {
      const found = mockCategories.get(where.id);
      return Promise.resolve(found?.tenantId === where.tenantId ? found : null);
    });
    mockDb.bookkeepingTransaction.findFirst.mockImplementation(({ where }: any) => {
      const rows = [...mockTransactions.values()];
      return Promise.resolve(rows.find((row) => row.tenantId === where.tenantId
        && (where.id === undefined || row.id === where.id)
        && (where.sourceType === undefined || row.sourceType === where.sourceType)
        && (where.sourceId === undefined || row.sourceId === where.sourceId)
        && (where.isReconciled === undefined || row.isReconciled === where.isReconciled)) || null);
    });
    mockDb.bookkeepingTransaction.count.mockImplementation(({ where }: any) => Promise.resolve(
      [...mockTransactions.values()].filter((row) => row.tenantId === where.tenantId).length,
    ));
    mockDb.bookkeepingTransaction.create.mockImplementation(({ data }: any) => {
      const row = { id: `tx-${mockTransactions.size + 1}`, ...data };
      mockTransactions.set(row.id, row);
      return Promise.resolve(row);
    });
    mockDb.bookkeepingTransaction.update.mockImplementation(({ where, data }: any) => {
      const row = mockTransactions.get(where.id);
      if (!row || (where.tenantId && row.tenantId !== where.tenantId)) throw new Error('Cross-tenant transaction update');
      Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
      return Promise.resolve(row);
    });
    mockDb.bookkeepingJournalEntry.create.mockImplementation(({ data }: any) => {
      const entry = { id: `journal-${mockJournals.size + 1}`, ...data, lines: data.lines.create };
      mockJournals.set(entry.id, entry);
      return Promise.resolve(entry);
    });
    mockDb.bookkeepingJournalEntry.findFirst.mockImplementation(({ where }: any) => {
      const entry = mockJournals.get(where.id);
      return Promise.resolve(entry?.tenantId === where.tenantId
        && (where.sourceType === undefined || entry.sourceType === where.sourceType)
        && (where.sourceId === undefined || entry.sourceId === where.sourceId) ? entry : null);
    });
    mockDb.bookkeepingJournalEntry.updateMany.mockImplementation(({ where, data }: any) => {
      const entry = mockJournals.get(where.id);
      if (!entry || entry.tenantId !== where.tenantId || entry.status !== where.status) return Promise.resolve({ count: 0 });
      Object.assign(entry, data);
      return Promise.resolve({ count: 1 });
    });
    mockDb.bookkeepingReconciliation.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([]);
    mockDb.bookkeepingRecurringRule.update.mockResolvedValue({});
    mockDb.invoicePayment.findFirst.mockResolvedValue({ id: 'payment-1', tenantId: 'tenant-1' });
    mockDb.bookkeepingTransfer.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'transfer-1', ...data }));
    mockDb.bookkeepingTransaction.createMany.mockResolvedValue({ count: 2 });
  });

  it.each([
    ['INCOME', 'sales', 1, 'revenue'],
    ['EXPENSE', 'software', -1, 'expense'],
  ])('atomically posts mapped %s to two tenant-owned accounts', async (type, categoryId, cashSign, counterpart) => {
    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId, type, description: 'Mapped posting', amount: 80,
      currency: 'CAD', transactionDate: '2026-09-28',
    });

    const journal = mockJournals.get(posted.journalEntryId);
    expect(journal).toEqual(expect.objectContaining({
      tenantId: 'tenant-1', sourceType: 'BOOKKEEPING_TRANSACTION', sourceId: posted.id, status: 'POSTED',
    }));
    expect(journal.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ tenantId: 'tenant-1', accountId: 'bank' }),
      expect.objectContaining({ tenantId: 'tenant-1', accountId: counterpart }),
    ]));
    expect(journal.lines.reduce((sum: number, line: any) => sum + Number(line.debit) - Number(line.credit), 0)).toBe(0);
    expect(mockAccounts.get('bank').currentBalance).toBe(cashSign * 80);
    expect(mockAccounts.get(counterpart).currentBalance).toBe(80);
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    for (const [args] of mockDb.bookkeepingAccount.updateMany.mock.calls) expect(args.where.tenantId).toBe('tenant-1');
  });

  it('voids the old linked journal before replacing a posting, and prevents independent voiding', async () => {
    const original = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Receipt', amount: 80,
      transactionDate: '2026-09-28',
    });
    const originalJournalId = original.journalEntryId;
    await expect(bookkeepingService.voidJournalEntry(originalJournalId, 'tenant-1'))
      .rejects.toThrow('cannot be voided independently');

    const updated = await bookkeepingService.updateTransaction(original.id, 'tenant-1', { amount: 120 });
    const replacementJournalId = updated.journalEntryId;
    expect(mockJournals.get(originalJournalId).status).toBe('VOID');
    expect(replacementJournalId).not.toBe(originalJournalId);
    expect(mockAccounts.get('bank').currentBalance).toBe(120);
    expect(mockAccounts.get('revenue').currentBalance).toBe(120);

    await bookkeepingService.voidTransaction(original.id, 'tenant-1');
    expect(mockJournals.get(replacementJournalId).status).toBe('VOID');
    expect(mockAccounts.get('bank').currentBalance).toBe(0);
    expect(mockAccounts.get('revenue').currentBalance).toBe(0);
  });

  it.each(['INCOME', 'EXPENSE'])('requires a mapped category for a new manual %s posting', async (type) => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type, description: 'Unmapped manual posting', amount: 40,
      transactionDate: '2026-09-28',
    })).rejects.toThrow('category mapped');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('posts a manual expense refund as cash debit and expense credit', async () => {
    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'software', type: 'REFUND', description: 'Supplier refund',
      amount: 80, transactionDate: '2026-09-28',
    });
    const lines = mockJournals.get(posted.journalEntryId).lines;
    expect(lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: 'bank', debit: '80.00', credit: '0.00' }),
      expect.objectContaining({ accountId: 'expense', debit: '0.00', credit: '80.00' }),
    ]));
    expect(mockAccounts.get('bank').currentBalance).toBe(80);
    expect(mockAccounts.get('expense').currentBalance).toBe(-80);
  });

  it('rejects a manual refund without an expense category and a manual adjustment without a journal', async () => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'REFUND', description: 'Wrong refund offset',
      amount: 80, transactionDate: '2026-09-28',
    })).rejects.toThrow('Category account cannot produce a balanced posting');
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'ADJUSTMENT', description: 'Unsupported adjustment',
      amount: 80, transactionDate: '2026-09-28',
    })).rejects.toThrow('balanced journal entry');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('posts a new credit-card charge as expense debit and card-liability credit', async () => {
    mockAccounts.set('card', { ...account('card', 'LIABILITY'), name: 'Business Visa', subtype: 'CREDIT_CARD', isSystem: false });
    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'card', categoryId: 'software', type: 'EXPENSE', description: 'Software charge',
      amount: 80, transactionDate: '2026-09-28', sourceType: 'CSV_IMPORT', sourceId: 'card-row-1',
    });

    expect(mockJournals.get(posted.journalEntryId).lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: 'expense', debit: '80.00', credit: '0.00' }),
      expect.objectContaining({ accountId: 'card', debit: '0.00', credit: '80.00' }),
    ]));
    expect(mockAccounts.get('card').currentBalance).toBe(80);
    expect(mockAccounts.get('expense').currentBalance).toBe(80);
  });

  it('does not turn a card payment or credit into sales income', async () => {
    mockAccounts.set('card', { ...account('card', 'LIABILITY'), name: 'Business Visa', subtype: 'CREDIT_CARD', isSystem: false });
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'card', categoryId: 'sales', type: 'INCOME', description: 'Card payment',
      amount: 80, transactionDate: '2026-09-28', sourceType: 'CSV_IMPORT', sourceId: 'card-row-2',
    })).rejects.toThrow('Category account cannot produce a balanced posting');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not treat an arbitrary liability account as a credit card', async () => {
    mockAccounts.set('payables', { ...account('payables', 'LIABILITY'), name: 'Accounts Payable', isSystem: true });
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'payables', categoryId: 'software', type: 'EXPENSE', description: 'Unapproved posting',
      amount: 80, transactionDate: '2026-09-28', sourceType: 'CSV_IMPORT', sourceId: 'card-row-3',
    })).rejects.toThrow('Category account cannot produce a balanced posting');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('rejects a credit-card account owned by another tenant', async () => {
    mockAccounts.set('foreign-card', {
      ...account('foreign-card', 'LIABILITY', 'tenant-2'), name: 'Business Visa', subtype: 'CREDIT_CARD', isSystem: false,
    });
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'foreign-card', categoryId: 'software', type: 'EXPENSE', description: 'Cross-tenant charge',
      amount: 80, transactionDate: '2026-09-28', sourceType: 'CSV_IMPORT', sourceId: 'card-row-4',
    })).rejects.toThrow('Account does not belong to this tenant');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('requires a journal when a pending manual income entry is first posted', async () => {
    const pending = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Pending receipt',
      amount: 40, transactionDate: '2026-09-28', status: 'PENDING',
    });
    expect(pending.journalEntryId).toBeUndefined();
    expect(mockAccounts.get('bank').currentBalance).toBe(0);

    const posted = await bookkeepingService.updateTransaction(pending.id, 'tenant-1', { status: 'POSTED' });
    expect(mockJournals.get(posted.journalEntryId).lines).toHaveLength(2);
    expect(mockAccounts.get('bank').currentBalance).toBe(40);
    expect(mockAccounts.get('revenue').currentBalance).toBe(40);
  });

  it('rejects a pending manual expense without a category on first posting', async () => {
    const pending = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'EXPENSE', description: 'Pending expense', amount: 40,
      transactionDate: '2026-09-28', status: 'PENDING',
    });
    await expect(bookkeepingService.updateTransaction(pending.id, 'tenant-1', { status: 'POSTED' }))
      .rejects.toThrow('category mapped');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('reverses both sides when a new manual expense is voided', async () => {
    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'software', type: 'EXPENSE', description: 'Office spend',
      amount: 40, transactionDate: '2026-09-28',
    });
    const journalId = posted.journalEntryId;
    await bookkeepingService.voidTransaction(posted.id, 'tenant-1');
    expect(mockJournals.get(journalId).status).toBe('VOID');
    expect(mockAccounts.get('bank').currentBalance).toBe(0);
    expect(mockAccounts.get('expense').currentBalance).toBe(0);
  });

  it('posts, updates, and voids a mapped recurring expense through balanced journals', async () => {
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([{
      id: 'rule-1', tenantId: 'tenant-1', type: 'EXPENSE', name: 'Subscription', amount: '40.00',
      currency: 'CAD', accountId: 'bank', categoryId: 'software', frequency: 'MONTHLY',
      nextRunAt: new Date('2026-09-01T00:00:00.000Z'),
    }]);
    expect(await bookkeepingService.runDueRecurringRules('tenant-1')).toEqual({ created: 1 });
    const original = [...mockTransactions.values()][0];
    const originalJournalId = original.journalEntryId;
    expect(original.sourceType).toBe('RECURRING_RULE');
    expect(mockJournals.get(originalJournalId).lines).toHaveLength(2);
    expect(mockAccounts.get('bank').currentBalance).toBe(-40);
    expect(mockAccounts.get('expense').currentBalance).toBe(40);

    const updated = await bookkeepingService.updateTransaction(original.id, 'tenant-1', { amount: '50.00' });
    const replacementJournalId = updated.journalEntryId;
    expect(mockJournals.get(originalJournalId).status).toBe('VOID');
    expect(mockAccounts.get('bank').currentBalance).toBe(-50);
    expect(mockAccounts.get('expense').currentBalance).toBe(50);
    await bookkeepingService.voidTransaction(updated.id, 'tenant-1');
    expect(mockJournals.get(replacementJournalId).status).toBe('VOID');
    expect(mockAccounts.get('bank').currentBalance).toBe(0);
    expect(mockAccounts.get('expense').currentBalance).toBe(0);
  });

  it('does not advance an unmapped recurring rule or create a single-sided entry', async () => {
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([{
      id: 'rule-1', tenantId: 'tenant-1', type: 'INCOME', name: 'Subscription', amount: '40.00',
      currency: 'CAD', accountId: null, categoryId: null, frequency: 'MONTHLY',
      nextRunAt: new Date('2026-09-01T00:00:00.000Z'),
    }]);
    await expect(bookkeepingService.runDueRecurringRules('tenant-1'))
      .rejects.toThrow('requires an account and mapped category');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingRecurringRule.update).not.toHaveBeenCalled();
  });

  it('leaves an existing historical recurring entry untouched when advancing its rule', async () => {
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([{
      id: 'rule-1', tenantId: 'tenant-1', type: 'INCOME', name: 'Old subscription', amount: '40.00',
      currency: 'CAD', accountId: null, categoryId: null, frequency: 'MONTHLY',
      nextRunAt: new Date('2026-09-01T00:00:00.000Z'),
    }]);
    mockTransactions.set('legacy-1', {
      id: 'legacy-1', tenantId: 'tenant-1', sourceType: 'RECURRING_RULE',
      sourceId: 'rule-1:2026-09-01', type: 'INCOME', status: 'POSTED',
      amount: '40.00', journalEntryId: null,
    });

    expect(await bookkeepingService.runDueRecurringRules('tenant-1')).toEqual({ created: 0 });
    expect(mockDb.bookkeepingRecurringRule.update).toHaveBeenCalledTimes(1);
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('rejects cross-tenant and cross-currency recurring mappings before balance changes', async () => {
    mockAccounts.set('foreign-bank', account('foreign-bank', 'ASSET', 'tenant-2'));
    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([{
      id: 'rule-1', tenantId: 'tenant-1', type: 'INCOME', name: 'Subscription', amount: '40.00',
      currency: 'CAD', accountId: 'foreign-bank', categoryId: 'sales', frequency: 'MONTHLY',
      nextRunAt: new Date('2026-09-01T00:00:00.000Z'),
    }]);
    await expect(bookkeepingService.runDueRecurringRules('tenant-1'))
      .rejects.toThrow('Account does not belong to this tenant');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingRecurringRule.update).not.toHaveBeenCalled();

    mockDb.bookkeepingRecurringRule.findMany.mockResolvedValue([{
      id: 'rule-2', tenantId: 'tenant-1', type: 'INCOME', name: 'Subscription', amount: '40.00',
      currency: 'CAD', accountId: 'bank', categoryId: 'sales', frequency: 'MONTHLY',
      nextRunAt: new Date('2026-09-01T00:00:00.000Z'),
    }]);
    mockAccounts.get('revenue').currency = 'USD';
    await expect(bookkeepingService.runDueRecurringRules('tenant-1'))
      .rejects.toThrow('balanced posting in this currency');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingRecurringRule.update).not.toHaveBeenCalled();
  });

  it('rejects a category owned by another tenant before creating a posting', async () => {
    mockCategories.set('foreign', { id: 'foreign', tenantId: 'tenant-2', type: 'INCOME', accountId: 'revenue' });
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'foreign', type: 'INCOME', description: 'Wrong tenant',
      amount: 50, transactionDate: '2026-09-28',
    })).rejects.toThrow('Category does not belong to this tenant');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not silently backfill a historical single-sided posting during an edit', async () => {
    mockAccounts.get('bank').currentBalance = 80;
    mockTransactions.set('legacy-1', {
      id: 'legacy-1', tenantId: 'tenant-1', accountId: 'bank', categoryId: 'sales',
      type: 'INCOME', amount: 80, status: 'POSTED', description: 'Historical receipt',
      transactionDate: new Date('2026-09-28'), currency: 'CAD', journalEntryId: null,
    });

    await bookkeepingService.updateTransaction('legacy-1', 'tenant-1', { amount: 120 });

    expect(mockAccounts.get('bank').currentBalance).toBe(120);
    expect(mockAccounts.get('revenue').currentBalance).toBe(0);
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('fails closed when a mapped category is in another currency', async () => {
    mockAccounts.get('revenue').currency = 'USD';
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Mixed currencies',
      amount: 50, currency: 'CAD', transactionDate: '2026-09-28',
    })).rejects.toThrow('balanced posting in this currency');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not allow a new payment source to fall back to a single-sided balance', async () => {
    mockCategories.set('unmapped', { id: 'unmapped', tenantId: 'tenant-1', type: 'INCOME', accountId: null });
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'unmapped', type: 'INCOME', sourceType: 'INVOICE_PAYMENT',
      sourceId: 'payment-1', description: 'Unmapped receipt', amount: '80.00', transactionDate: '2026-09-28',
    })).rejects.toThrow('balanced posting');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a directly posted CSV income row without a mapped category', async () => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'INCOME', sourceType: 'CSV_IMPORT', sourceId: 'row-1',
      description: 'Bank deposit', amount: '40.00', transactionDate: '2026-09-28',
    })).rejects.toThrow('category mapped');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not let an unsupported CSV posting type fall back to one-sided cash', async () => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'OWNER_DRAW', sourceType: 'CSV_IMPORT', sourceId: 'row-2',
      description: 'Owner draw', amount: '40.00', transactionDate: '2026-09-28',
    })).rejects.toThrow('category mapped');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('imports an unmapped CSV expense as pending without changing balances', async () => {
    const result = await bookkeepingService.importTransactions('tenant-1', {
      transactions: [{ accountId: 'bank', type: 'EXPENSE', description: 'Unmapped spend',
        amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' }],
    });
    const imported = [...mockTransactions.values()][0];
    expect(result).toEqual(expect.objectContaining({ createdCount: 1, needsReviewCount: 1 }));
    expect(imported).toEqual(expect.objectContaining({
      sourceType: 'CSV_IMPORT', status: 'PENDING',
      metadata: expect.objectContaining({ syncStatus: 'needs_review', postingIssue: expect.any(String) }),
    }));
    expect(imported.journalEntryId).toBeUndefined();
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('imports a mapped CSV income with a balanced tenant-scoped journal', async () => {
    const result = await bookkeepingService.importTransactions('tenant-1', {
      transactions: [{ accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Mapped deposit',
        amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' }],
    });
    const imported = [...mockTransactions.values()][0];
    const journal = mockJournals.get(imported.journalEntryId);
    expect(result).toEqual(expect.objectContaining({ createdCount: 1, needsReviewCount: 0 }));
    expect(imported.status).toBe('POSTED');
    expect(journal.lines).toEqual([
      { tenantId: 'tenant-1', accountId: 'bank', debit: '40.00', credit: '0.00' },
      { tenantId: 'tenant-1', accountId: 'revenue', debit: '0.00', credit: '40.00' },
    ]);
    expect(mockAccounts.get('bank').currentBalance).toBe(40);
    expect(mockAccounts.get('revenue').currentBalance).toBe(40);
  });

  it('imports a mapped card charge but holds a card credit for classification', async () => {
    mockAccounts.set('card', { ...account('card', 'LIABILITY'), name: 'Business Visa', subtype: 'CREDIT_CARD', isSystem: false });
    const result = await bookkeepingService.importTransactions('tenant-1', {
      transactions: [
        { accountId: 'card', categoryId: 'software', type: 'EXPENSE', description: 'Card charge',
          amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' },
        { accountId: 'card', categoryId: 'sales', type: 'INCOME', description: 'Card credit',
          amount: '20.00', currency: 'CAD', transactionDate: '2026-09-28' },
      ],
    });
    const rows = [...mockTransactions.values()];
    expect(result).toEqual(expect.objectContaining({ createdCount: 2, needsReviewCount: 1 }));
    expect(rows[0]).toEqual(expect.objectContaining({ status: 'POSTED', journalEntryId: expect.any(String) }));
    expect(rows[1].status).toBe('PENDING');
    expect(rows[1].journalEntryId).toBeUndefined();
    expect(mockAccounts.get('card').currentBalance).toBe(40);
    expect(mockAccounts.get('expense').currentBalance).toBe(40);
    expect(mockAccounts.get('revenue').currentBalance).toBe(0);
  });

  it('promotes a pending CSV row through a balanced journal after mapping', async () => {
    const row = { accountId: 'bank', type: 'INCOME', description: 'Deposit needing review',
      amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' };
    await bookkeepingService.importTransactions('tenant-1', { transactions: [row] });
    expect([...mockTransactions.values()][0].status).toBe('PENDING');

    const result = await bookkeepingService.importTransactions('tenant-1', {
      duplicateStrategy: 'REPLACE', transactions: [{ ...row, categoryId: 'sales' }],
    });
    const imported = [...mockTransactions.values()][0];
    expect(result).toEqual(expect.objectContaining({ replacedCount: 1, needsReviewCount: 0 }));
    expect(imported.status).toBe('POSTED');
    expect(mockJournals.get(imported.journalEntryId).lines).toHaveLength(2);
    expect(mockAccounts.get('bank').currentBalance).toBe(40);
  });

  it('rejects a cross-tenant CSV category and keeps a wrong-currency row pending', async () => {
    mockCategories.set('foreign', { id: 'foreign', tenantId: 'tenant-2', type: 'INCOME', accountId: 'revenue' });
    const row = { accountId: 'bank', categoryId: 'foreign', type: 'INCOME', description: 'Deposit',
      amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' };
    await expect(bookkeepingService.importTransactions('tenant-1', { transactions: [row] }))
      .rejects.toThrow('Category does not belong to this tenant');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();

    const result = await bookkeepingService.importTransactions('tenant-1', {
      transactions: [{ ...row, categoryId: 'sales', currency: 'USD' }],
    });
    expect(result.needsReviewCount).toBe(1);
    expect([...mockTransactions.values()][0].status).toBe('PENDING');
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('does not replace a historical posted single-sided CSV row', async () => {
    const row = { accountId: 'bank', type: 'INCOME', description: 'Historical deposit',
      amount: '40.00', currency: 'CAD', transactionDate: '2026-09-28' };
    await bookkeepingService.importTransactions('tenant-1', { transactions: [row] });
    const historical = [...mockTransactions.values()][0];
    historical.status = 'POSTED';
    mockAccounts.get('bank').currentBalance = 40;

    await expect(bookkeepingService.importTransactions('tenant-1', {
      duplicateStrategy: 'REPLACE', transactions: [{ ...row, categoryId: 'sales' }],
    })).rejects.toThrow('Historical single-sided imports cannot be replaced');
    expect(historical.journalEntryId).toBeUndefined();
    expect(mockAccounts.get('bank').currentBalance).toBe(40);
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('requires imported transfer direction and applies an OUT leg as a decrease', async () => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'TRANSFER', sourceType: 'CSV_IMPORT', description: 'Transfer',
      amount: 25, transactionDate: '2026-09-28',
    })).rejects.toThrow('require an IN or OUT direction');
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();

    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', type: 'TRANSFER', sourceType: 'CSV_IMPORT', description: 'Transfer',
      amount: 25, transactionDate: '2026-09-28', metadata: { transferDirection: 'OUT' },
    });
    expect(mockAccounts.get('bank').currentBalance).toBe(-25);
    const clearing = [...mockAccounts.values()].find((row) => row.name === 'Transfer Clearing (CAD)');
    expect(clearing).toEqual(expect.objectContaining({ tenantId: 'tenant-1', type: 'ASSET', currentBalance: 25 }));
    expect(mockJournals.get(posted.journalEntryId).lines.reduce((sum: number, line: any) => sum + Number(line.debit) - Number(line.credit), 0)).toBe(0);
    expect(mockDb.bookkeepingAccount.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId_name: { tenantId: 'tenant-1', name: 'Transfer Clearing (CAD)' } },
    }));
  });

  it('rejects fractional cents and malformed journal lines before any balance update', async () => {
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Fractional cent',
      amount: 0.001, transactionDate: '2026-09-28',
    })).rejects.toThrow('cent precision');
    await expect(bookkeepingService.createJournalEntry('tenant-1', {
      description: 'Invalid line', entryDate: '2026-09-28',
      lines: [
        { accountId: 'bank', debit: 100, credit: 100 },
        { accountId: 'revenue', debit: 100, credit: 100 },
      ],
    })).rejects.toThrow('one positive');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('records a balanced direct transfer without exposing its journal to financial reports', async () => {
    await bookkeepingService.createTransfer('tenant-1', {
      fromAccountId: 'bank', toAccountId: 'bank-2', amount: 40,
      currency: 'CAD', transferDate: '2026-09-28',
    });
    const journal = [...mockJournals.values()][0];
    expect(journal.sourceType).toBe('BOOKKEEPING_TRANSFER');
    expect(journal.lines).toEqual([
      { tenantId: 'tenant-1', accountId: 'bank', debit: 0, credit: '40.00' },
      { tenantId: 'tenant-1', accountId: 'bank-2', debit: '40.00', credit: 0 },
    ]);
    expect(mockAccounts.get('bank').currentBalance).toBe(-40);
    expect(mockAccounts.get('bank-2').currentBalance).toBe(40);

    await (bookkeepingService as any).reportJournals('tenant-1');
    expect(mockDb.bookkeepingJournalEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', OR: expect.arrayContaining([{ sourceType: null }]) }),
    }));
  });

  it('rejects backdated postings inside a reconciled period', async () => {
    mockDb.bookkeepingReconciliation.findFirst.mockImplementation(({ where }: any) => Promise.resolve(
      where.tenantId === 'tenant-1' && where.accountId === 'bank'
        && where.statementDate?.gte <= new Date('2026-09-30')
        ? { id: 'closed-1', status: 'RECONCILED' } : null,
    ));
    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Backdated',
      amount: 20, transactionDate: '2026-09-28',
    })).rejects.toThrow('reconciled statement period');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a later timestamp on the same UTC statement date', async () => {
    const closedDate = new Date('2026-09-28T00:00:00.000Z');
    mockDb.bookkeepingReconciliation.findFirst.mockImplementation(({ where }: any) => Promise.resolve(
      where.tenantId === 'tenant-1' && where.accountId === 'bank'
        && where.statementDate?.gte <= closedDate
        ? { id: 'closed-1', status: 'RECONCILED' } : null,
    ));

    await expect(bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', description: 'Same-day late receipt',
      amount: 20, transactionDate: '2026-09-28T18:00:00.000Z',
    })).rejects.toThrow('reconciled statement period');

    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
  });

  it('keeps large cent amounts exact in source rows, journal lines, and balance writes', async () => {
    const posted = await bookkeepingService.createTransaction('tenant-1', {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', sourceType: 'IMPORT', sourceId: 'large-1',
      description: 'Large receipt', amount: '9007199254740.13', transactionDate: '2026-09-28',
    });
    expect(posted.amount).toBe('9007199254740.13');
    expect(mockJournals.get(posted.journalEntryId).lines).toEqual([
      { tenantId: 'tenant-1', accountId: 'bank', debit: '9007199254740.13', credit: '0.00' },
      { tenantId: 'tenant-1', accountId: 'revenue', debit: '0.00', credit: '9007199254740.13' },
    ]);
    expect(mockDb.bookkeepingAccount.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { currentBalance: { increment: '9007199254740.13' } },
    }));
  });

  it('rejects a source replay with different money but accepts an identical replay', async () => {
    const data = {
      accountId: 'bank', categoryId: 'sales', type: 'INCOME', sourceType: 'IMPORT', sourceId: 'row-1',
      description: 'Receipt', amount: '10.01', transactionDate: '2026-09-28',
    };
    const first = await bookkeepingService.createTransaction('tenant-1', data);
    expect(await bookkeepingService.createTransaction('tenant-1', data)).toBe(first);
    await expect(bookkeepingService.createTransaction('tenant-1', { ...data, amount: '10.02' }))
      .rejects.toThrow('source already has a different transaction');
    expect(mockDb.bookkeepingTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('posts a new opening balance as a dated asset/equity journal', async () => {
    const created = await bookkeepingService.createAccount('tenant-1', {
      name: 'New Checking', type: 'ASSET', currency: 'CAD', isBankAccount: true,
      openingBalance: '1250.25', openingBalanceDate: '2026-09-15',
    });
    const opening = [...mockJournals.values()][0];
    expect(opening).toEqual(expect.objectContaining({
      tenantId: 'tenant-1', sourceType: 'BOOKKEEPING_OPENING', sourceId: created.id,
      entryDate: new Date('2026-09-15'), status: 'POSTED',
    }));
    expect(opening.lines).toEqual([
      { tenantId: 'tenant-1', accountId: created.id, debit: '1250.25', credit: '0.00' },
      { tenantId: 'tenant-1', accountId: expect.any(String), debit: '0.00', credit: '1250.25' },
    ]);
    expect(mockAccounts.get(created.id).currentBalance).toBe(1250.25);
    expect(mockAccounts.get(opening.lines[1].accountId).currentBalance).toBe(1250.25);
    await expect(bookkeepingService.createAccount('tenant-1', {
      name: 'Undated', type: 'ASSET', openingBalance: '1.00',
    })).rejects.toThrow('needs an effective date');
  });
});
