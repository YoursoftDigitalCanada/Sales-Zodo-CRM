import { Prisma } from '@prisma/client';

const mockDb: any = {
  $transaction: jest.fn(),
  bookkeepingTransaction: { findMany: jest.fn() },
  bookkeepingJournalEntry: { findMany: jest.fn() },
  bookkeepingAccount: { findMany: jest.fn() },
  bookkeepingCategory: { findMany: jest.fn() },
};
jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

function freshTenant() {
  const accounts = new Map<string, any>([
    ['bank', { id: 'bank', tenantId: 'tenant-1', name: 'Operating account', type: 'ASSET',
      subtype: 'CHECKING', isBankAccount: true, isActive: true, currency: 'CAD', currentBalance: '0.00' }],
    ['card', { id: 'card', tenantId: 'tenant-1', name: 'Card liability', type: 'LIABILITY',
      subtype: 'CREDIT_CARD', isBankAccount: false, isActive: true, currency: 'CAD', currentBalance: '0.00' }],
    ['expense-account', { id: 'expense-account', tenantId: 'tenant-1', name: 'Supplies', type: 'EXPENSE',
      isBankAccount: false, isActive: true, currency: 'CAD', currentBalance: '0.00' }],
  ]);
  const categories = new Map<string, any>([
    ['supplies', { id: 'supplies', tenantId: 'tenant-1', name: 'Supplies', type: 'EXPENSE',
      isActive: true, accountId: 'expense-account' }],
  ]);
  const transactions = new Map<string, any>();
  const journals = new Map<string, any>();
  const client: any = {
    bookkeepingAccount: {
      findFirst: jest.fn(async ({ where }: any) => {
        const account = accounts.get(where.id);
        return account?.tenantId === where.tenantId && (where.isActive === undefined || account.isActive === where.isActive)
          ? account : null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const account = accounts.get(where.id);
        if (!account || account.tenantId !== where.tenantId || (where.isActive && !account.isActive)) return { count: 0 };
        account.currentBalance = new Prisma.Decimal(account.currentBalance)
          .plus(data.currentBalance.increment || 0).minus(data.currentBalance.decrement || 0).toFixed(2);
        return { count: 1 };
      }),
    },
    bookkeepingCategory: {
      findFirst: jest.fn(async ({ where }: any) => {
        const category = categories.get(where.id);
        return category?.tenantId === where.tenantId && (where.isActive === undefined || category.isActive === where.isActive)
          ? category : null;
      }),
    },
    bookkeepingTransaction: {
      findFirst: jest.fn(async ({ where }: any) => [...transactions.values()].find((transaction) =>
        transaction.tenantId === where.tenantId && transaction.sourceType === where.sourceType
        && transaction.sourceId === where.sourceId) || null),
      create: jest.fn(async ({ data }: any) => {
        const transaction = { id: `tx-${transactions.size + 1}`, journalEntryId: null, ...data };
        transactions.set(transaction.id, transaction);
        return transaction;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const transaction = transactions.get(where.id);
        Object.assign(transaction, data);
        return transaction;
      }),
    },
    bookkeepingJournalEntry: {
      create: jest.fn(async ({ data }: any) => {
        const entry = { ...data, id: `journal-${journals.size + 1}`, lines: data.lines.create };
        journals.set(entry.id, entry);
        return entry;
      }),
    },
    bookkeepingReconciliation: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  mockDb.$transaction.mockImplementation(async (work: (database: any) => Promise<unknown>) => {
    const snapshot = [accounts, transactions, journals].map((map) => structuredClone([...map.entries()]));
    try { return await work(client); } catch (error) {
      [accounts, transactions, journals].forEach((map, index) => {
        map.clear();
        snapshot[index].forEach(([key, value]) => map.set(key, value));
      });
      throw error;
    }
  });
  return { client, accounts, transactions, journals, categories };
}

function expenseImport(accountId: string) {
  return {
    accountId, categoryId: 'supplies', sourceType: 'CSV_IMPORT', sourceId: `new-${accountId}-purchase`,
    transactionNumber: `BT-new-${accountId}`, type: 'EXPENSE', amount: '12.34', currency: 'CAD',
    transactionDate: '2026-09-28', description: 'New purchase', status: 'POSTED',
    metadata: { provider: accountId === 'card' ? 'CREDIT_CARD' : 'BANK' },
  };
}

async function balanceSheetFor(accounts: Map<string, any>, transactions: Map<string, any>) {
  mockDb.bookkeepingAccount.findMany.mockResolvedValue([...accounts.values()]);
  mockDb.bookkeepingTransaction.findMany.mockResolvedValue([...transactions.values()]);
  mockDb.bookkeepingJournalEntry.findMany.mockResolvedValue([]);
  return bookkeepingService.balanceSheet('tenant-1');
}

describe('fresh tenant CSV bookkeeping', () => {
  beforeEach(() => jest.clearAllMocks());

  it('posts a bank expense with a balanced journal and matching account changes', async () => {
    const { accounts, transactions, journals } = freshTenant();
    const posted = await bookkeepingService.createTransaction('tenant-1', expenseImport('bank'));
    const entry = journals.get(posted.journalEntryId);
    expect(entry).toMatchObject({ status: 'POSTED', sourceType: 'BOOKKEEPING_TRANSACTION', sourceId: posted.id });
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 'bank', debit: '0.00', credit: '12.34' }),
      expect.objectContaining({ accountId: 'expense-account', debit: '12.34', credit: '0.00' }),
    ]);
    expect(accounts.get('bank').currentBalance).toBe('-12.34');
    expect(accounts.get('expense-account').currentBalance).toBe('12.34');
    expect(await balanceSheetFor(accounts, transactions)).toMatchObject({ isBalanced: true, difference: 0 });
  });

  it('posts a card purchase as balanced expense debit and liability credit', async () => {
    const { accounts, transactions, journals } = freshTenant();
    const posted = await bookkeepingService.createTransaction('tenant-1', expenseImport('card'));
    const entry = journals.get(posted.journalEntryId);
    expect(entry.lines).toEqual([
      expect.objectContaining({ accountId: 'card', debit: '0.00', credit: '12.34' }),
      expect.objectContaining({ accountId: 'expense-account', debit: '12.34', credit: '0.00' }),
    ]);
    expect(accounts.get('card').currentBalance).toBe('12.34');
    expect(accounts.get('expense-account').currentBalance).toBe('12.34');
    expect(await balanceSheetFor(accounts, transactions)).toMatchObject({ isBalanced: true, difference: 0 });
  });

  it('does not commit a fresh card payment credit mis-typed as INCOME', async () => {
    const { accounts, categories, transactions, journals } = freshTenant();
    accounts.set('revenue-account', { id: 'revenue-account', tenantId: 'tenant-1', name: 'Revenue',
      type: 'INCOME', isBankAccount: false, isActive: true, currency: 'CAD', currentBalance: '0.00' });
    categories.set('sales', { id: 'sales', tenantId: 'tenant-1', name: 'Sales', type: 'INCOME',
      isActive: true, accountId: 'revenue-account' });

    await expect(bookkeepingService.createTransaction('tenant-1', {
      ...expenseImport('card'), sourceId: 'new-card-payment-credit', type: 'INCOME',
      categoryId: 'sales', amount: '50.00', description: 'Card payment credit',
    })).rejects.toThrow();
    expect(transactions.size).toBe(0);
    expect(journals.size).toBe(0);
    expect(accounts.get('card').currentBalance).toBe('0.00');
    expect(accounts.get('revenue-account').currentBalance).toBe('0.00');
  });

  it('currently counts a posted card credit typed INCOME as revenue in profit/loss', async () => {
    const { accounts, categories } = freshTenant();
    mockDb.bookkeepingAccount.findMany.mockResolvedValue([...accounts.values()]);
    mockDb.bookkeepingTransaction.findMany.mockResolvedValue([{
      id: 'new-card-payment-credit', tenantId: 'tenant-1', accountId: 'card', categoryId: null,
      type: 'INCOME', sourceType: 'CSV_IMPORT', status: 'POSTED', amount: '50.00', currency: 'CAD',
      transactionDate: new Date('2026-09-28T00:00:00.000Z'), metadata: { provider: 'CREDIT_CARD' },
    }]);
    mockDb.bookkeepingJournalEntry.findMany.mockResolvedValue([]);
    mockDb.bookkeepingCategory.findMany.mockImplementation(async ({ where }: any) =>
      [...categories.values()].filter((category) => category.tenantId === where.tenantId
        && where.id.in.includes(category.id)));

    const report = await bookkeepingService.profitLoss('tenant-1', {
      dateFrom: '2026-09-01', dateTo: '2026-09-30',
    });
    expect(report.totals).toEqual({ income: 50, expenses: 0 });
    expect(report.netProfit).toBe(50);
  });
});
