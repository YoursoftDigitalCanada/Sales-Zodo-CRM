const mockDb = {
  bookkeepingAccount: { findMany: jest.fn(), count: jest.fn() },
  bookkeepingCategory: { findMany: jest.fn() },
  bookkeepingTransaction: { findMany: jest.fn(), count: jest.fn() },
  bookkeepingJournalEntry: { findMany: jest.fn() },
  bookkeepingVendor: { findMany: jest.fn() },
  client: { findMany: jest.fn() },
  invoice: { count: jest.fn() },
  expense: { count: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

const date = (day: string) => new Date(`${day}T12:00:00.000Z`);
const bank = (currentBalance: number, openingBalance = 0, id = 'bank-1') => ({
  id, tenantId: 'tenant-1', name: 'Bank Account', type: 'ASSET', isBankAccount: true,
  currentBalance, openingBalance, currency: 'CAD',
});
const equity = (currentBalance: number) => ({
  id: 'equity-1', tenantId: 'tenant-1', name: 'Owner Equity', type: 'EQUITY',
  currentBalance, openingBalance: currentBalance, currency: 'CAD',
});
const transaction = (type: string, amount: number, day = '2026-05-15', extra: Record<string, any> = {}) => ({
  id: `${type}-${day}-${amount}`, tenantId: 'tenant-1', accountId: 'bank-1',
  type, amount, status: 'POSTED', transactionDate: date(day), ...extra,
});

function inRange(value: Date, range?: { gte?: Date; lte?: Date }) {
  return (!range?.gte || value >= range.gte) && (!range?.lte || value <= range.lte);
}

function loadLedger(accounts: any[], transactions: any[] = [], journals: any[] = []) {
  mockDb.bookkeepingAccount.findMany.mockImplementation(({ where }) => Promise.resolve(
    accounts.filter((account) => account.tenantId === where.tenantId),
  ));
  mockDb.bookkeepingTransaction.findMany.mockImplementation(({ where }) => Promise.resolve(
    transactions.filter((row) => row.tenantId === where.tenantId
      && (!where.status || where.status.in.includes(row.status))
      && inRange(row.transactionDate, where.transactionDate)),
  ));
  mockDb.bookkeepingTransaction.count.mockImplementation(({ where }) => Promise.resolve(
    transactions.filter((row) => row.tenantId === where.tenantId
      && where.status.in.includes(row.status) && !row.journalEntryId && row.type !== where.type.not).length,
  ));
  mockDb.bookkeepingJournalEntry.findMany.mockImplementation(({ where }) => Promise.resolve(
    journals.filter((entry) => entry.tenantId === where.tenantId
      && entry.status === where.status
      && (!where.sourceType || entry.sourceType === where.sourceType)
      && (!where.OR || !['BOOKKEEPING_TRANSACTION', 'BOOKKEEPING_TRANSFER'].includes(entry.sourceType))
      && inRange(entry.entryDate, where.entryDate)),
  ));
  mockDb.bookkeepingCategory.findMany.mockResolvedValue([]);
  mockDb.bookkeepingAccount.count.mockResolvedValue(accounts.length);
  mockDb.bookkeepingVendor.findMany.mockResolvedValue([]);
  mockDb.client.findMany.mockResolvedValue([]);
  mockDb.invoice.count.mockResolvedValue(0);
  mockDb.expense.count.mockResolvedValue(0);
}

const may = { dateFrom: '2026-05-01', dateTo: '2026-05-31' };

describe('bookkeeping report accounting', () => {
  beforeEach(() => jest.clearAllMocks());

  it('recognizes a $5k payment as current earnings, not fictitious contributed equity', async () => {
    loadLedger([bank(5000)], [transaction('INCOME', 5000, '2026-05-15', { sourceType: 'INVOICE_PAYMENT' })]);

    const sheet = await bookkeepingService.balanceSheet('tenant-1');
    const profitLoss = await bookkeepingService.profitLoss('tenant-1', may);
    const cash = await bookkeepingService.cashFlow('tenant-1', may);

    expect(sheet.asset.total).toBe(5000);
    expect(sheet.equity).toEqual(expect.objectContaining({ contributedEquity: 0, currentEarnings: 5000, total: 5000 }));
    expect(sheet.difference).toBe(0);
    expect(sheet.isBalanced).toBe(true);
    expect(profitLoss.totals.income).toBe(5000);
    expect(cash).toEqual(expect.objectContaining({ openingBalance: 0, moneyIn: 5000, moneyOut: 0, closingBalance: 5000 }));
  });

  it('subtracts a posted expense from earnings and bank cash', async () => {
    loadLedger([bank(4000)], [
      transaction('INCOME', 5000, '2026-05-15'),
      transaction('EXPENSE', 1000, '2026-05-16'),
    ]);

    const sheet = await bookkeepingService.balanceSheet('tenant-1');
    const profitLoss = await bookkeepingService.profitLoss('tenant-1', may);
    const cash = await bookkeepingService.cashFlow('tenant-1', may);

    expect(profitLoss.totals).toEqual({ income: 5000, expenses: 1000 });
    expect(profitLoss.netProfit).toBe(4000);
    expect(sheet.equity.currentEarnings).toBe(4000);
    expect(sheet.isBalanced).toBe(true);
    expect(cash).toEqual(expect.objectContaining({ moneyIn: 5000, moneyOut: 1000, netCashMovement: 4000 }));
  });

  it('subtracts direct costs from gross profit without treating opening balances as revenue', async () => {
    const costAccount = {
      id: 'cogs-1', tenantId: 'tenant-1', name: 'Cost of Goods Sold', code: '5000',
      type: 'EXPENSE', currentBalance: 0, openingBalance: 0,
    };
    loadLedger([bank(4000), costAccount], [
      transaction('INCOME', 5000, '2026-05-15'),
      transaction('EXPENSE', 1000, '2026-05-16', { categoryId: 'materials-1' }),
    ]);
    mockDb.bookkeepingCategory.findMany.mockImplementation(({ where }) => Promise.resolve(
      where.id.in.includes('materials-1')
        ? [{ id: 'materials-1', name: 'Materials', accountId: 'cogs-1' }]
        : [],
    ));

    const report = await bookkeepingService.profitLoss('tenant-1', may);

    expect(report.costOfGoodsSold).toBe(1000);
    expect(report.grossProfit).toBe(4000);
    expect(report.netProfit).toBe(4000);
  });

  it('excludes both sides of an internal bank transfer from external cash flow', async () => {
    loadLedger([bank(4000, 5000), { ...bank(1000, 0, 'bank-2'), name: 'Savings Bank' }, equity(5000)], [
      transaction('TRANSFER', 1000, '2026-05-15', { sourceType: 'TRANSFER', sourceId: 'transfer-1:out' }),
      transaction('TRANSFER', 1000, '2026-05-15', { sourceType: 'TRANSFER', sourceId: 'transfer-1:in', accountId: 'bank-2' }),
    ]);

    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(cash).toEqual(expect.objectContaining({ openingBalance: 5000, moneyIn: 0, moneyOut: 0, netCashMovement: 0, closingBalance: 5000 }));
    expect(sheet.asset.total).toBe(5000);
    expect(sheet.equity.currentEarnings).toBe(0);
    expect(sheet.isBalanced).toBe(true);
  });

  it('does not treat non-cash receivables as collected cash', async () => {
    const receivable = { id: 'ar-1', tenantId: 'tenant-1', name: 'Accounts Receivable', type: 'ASSET', isBankAccount: false, currentBalance: 1000, openingBalance: 0 };
    loadLedger([receivable], [transaction('INCOME', 1000, '2026-05-15', { accountId: 'ar-1' })]);

    const profitLoss = await bookkeepingService.profitLoss('tenant-1', may);
    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(profitLoss.totals.income).toBe(1000);
    expect(cash.moneyIn).toBe(0);
    expect(cash.closingBalance).toBe(0);
    expect(sheet.isBalanced).toBe(true);
  });

  it('counts an imported checking account as cash even if its bank flag was not set', async () => {
    const checking = { ...bank(100), name: 'Operating Chequing', subtype: 'CHECKING', isBankAccount: false };
    loadLedger([checking], [transaction('INCOME', 100)]);

    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    expect(cash.moneyIn).toBe(100);
    expect(cash.closingBalance).toBe(100);
  });

  it('includes posted journal income, expense, and cash legs but excludes void journals', async () => {
    const incomeAccount = { id: 'income-1', tenantId: 'tenant-1', name: 'Service Revenue', type: 'INCOME', currentBalance: 1200, openingBalance: 0 };
    const expenseAccount = { id: 'expense-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE', currentBalance: 200, openingBalance: 0 };
    const journals = [
      {
        tenantId: 'tenant-1', status: 'POSTED', entryDate: date('2026-05-15'), lines: [
          { tenantId: 'tenant-1', accountId: 'bank-1', debit: 1200, credit: 0 },
          { tenantId: 'tenant-1', accountId: 'income-1', debit: 0, credit: 1200 },
        ],
      },
      {
        tenantId: 'tenant-1', status: 'POSTED', entryDate: date('2026-05-16'), lines: [
          { tenantId: 'tenant-1', accountId: 'expense-1', debit: 200, credit: 0 },
          { tenantId: 'tenant-1', accountId: 'bank-1', debit: 0, credit: 200 },
        ],
      },
      {
        tenantId: 'tenant-1', status: 'VOID', entryDate: date('2026-05-17'), lines: [
          { tenantId: 'tenant-1', accountId: 'bank-1', debit: 999, credit: 0 },
          { tenantId: 'tenant-1', accountId: 'income-1', debit: 0, credit: 999 },
        ],
      },
    ];
    loadLedger([bank(1000), incomeAccount, expenseAccount], [], journals);

    const profitLoss = await bookkeepingService.profitLoss('tenant-1', may);
    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(profitLoss.totals).toEqual({ income: 1200, expenses: 200 });
    expect(profitLoss.income).toContainEqual({ name: 'Service Revenue', total: 1200 });
    expect(profitLoss.expenses).toContainEqual({ name: 'Software', total: 200 });
    expect(cash).toEqual(expect.objectContaining({ moneyIn: 1200, moneyOut: 200, closingBalance: 1000 }));
    expect(sheet.equity.currentEarnings).toBe(1000);
    expect(sheet.isBalanced).toBe(true);
  });

  it('nets cash legs of a journal transfer between two bank accounts', async () => {
    loadLedger([bank(900, 1000), { ...bank(100, 0, 'bank-2'), name: 'Savings Bank' }, equity(1000)], [], [{
      tenantId: 'tenant-1', status: 'POSTED', entryDate: date('2026-05-15'), lines: [
        { tenantId: 'tenant-1', accountId: 'bank-1', debit: 0, credit: 100 },
        { tenantId: 'tenant-1', accountId: 'bank-2', debit: 100, credit: 0 },
      ],
    }]);

    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(cash).toEqual(expect.objectContaining({ openingBalance: 1000, moneyIn: 0, moneyOut: 0, closingBalance: 1000 }));
    expect(sheet.isBalanced).toBe(true);
  });

  it('carries opening cash and prior activity forward without counting them as period income', async () => {
    loadLedger([bank(650, 500), equity(500)], [
      transaction('INCOME', 100, '2026-04-15'),
      transaction('INCOME', 50, '2026-05-15'),
    ]);

    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const profitLoss = await bookkeepingService.profitLoss('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(cash).toEqual(expect.objectContaining({ openingBalance: 600, moneyIn: 50, closingBalance: 650 }));
    expect(profitLoss.totals.income).toBe(50);
    expect(profitLoss.openingBalancesExcluded).toBe(true);
    expect(sheet.equity).toEqual(expect.objectContaining({ contributedEquity: 500, currentEarnings: 150, total: 650 }));
    expect(sheet.isBalanced).toBe(true);
  });

  it('applies a dated opening balance only from its journal effective date', async () => {
    loadLedger([bank(1250.25, 1250.25), { ...equity(1250.25), openingBalance: 0 }], [], [{
      tenantId: 'tenant-1', status: 'POSTED', sourceType: 'BOOKKEEPING_OPENING', sourceId: 'bank-1',
      entryDate: date('2026-05-15'), lines: [
        { tenantId: 'tenant-1', accountId: 'bank-1', debit: '1250.25', credit: '0.00' },
        { tenantId: 'tenant-1', accountId: 'equity-1', debit: '0.00', credit: '1250.25' },
      ],
    }]);

    const april = await bookkeepingService.cashFlow('tenant-1', { dateFrom: '2026-04-01', dateTo: '2026-04-30' });
    const mayReport = await bookkeepingService.cashFlow('tenant-1', may);
    const june = await bookkeepingService.cashFlow('tenant-1', { dateFrom: '2026-06-01', dateTo: '2026-06-30' });
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(april).toEqual(expect.objectContaining({ openingBalance: 0, moneyIn: 0, closingBalance: 0 }));
    expect(mayReport).toEqual(expect.objectContaining({ openingBalance: 0, moneyIn: 1250.25, closingBalance: 1250.25 }));
    expect(june).toEqual(expect.objectContaining({ openingBalance: 1250.25, moneyIn: 0, closingBalance: 1250.25 }));
    expect(sheet.isBalanced).toBe(true);
  });

  it('shows period earnings but as-of closing cash on the dashboard', async () => {
    loadLedger([bank(650, 500), equity(500)], [
      transaction('INCOME', 100, '2026-04-15'),
      transaction('INCOME', 50, '2026-05-15'),
    ]);

    const dashboard = await bookkeepingService.dashboard('tenant-1', may);

    expect(dashboard.totals).toEqual(expect.objectContaining({ totalIncome: 50, cashBankBalance: 650, currency: 'CAD' }));
    expect(dashboard.monthlyIncomeTrend).toEqual([{ month: '2026-05', total: 50 }]);
    expect(dashboard.accountingReview.unlinkedPostedTransactions).toBe(2);
    expect(mockDb.bookkeepingTransaction.count).toHaveBeenCalledWith({ where: {
      tenantId: 'tenant-1', status: { in: ['POSTED', 'RECONCILED'] }, journalEntryId: null,
      type: { not: 'TRANSFER' },
    } });
  });

  it('does not warn a fresh tenant whose posted transactions have linked journals', async () => {
    loadLedger([bank(50)], [transaction('INCOME', 50, '2026-05-15', { journalEntryId: 'journal-1' })]);
    const dashboard = await bookkeepingService.dashboard('tenant-1', may);
    expect(dashboard.accountingReview.unlinkedPostedTransactions).toBe(0);
  });

  it('does not conceal an unmatched opening bank balance', async () => {
    loadLedger([bank(500, 500)]);

    const cash = await bookkeepingService.cashFlow('tenant-1', may);
    const sheet = await bookkeepingService.balanceSheet('tenant-1');

    expect(cash).toEqual(expect.objectContaining({ openingBalance: 500, moneyIn: 0, closingBalance: 500 }));
    expect(sheet.equity.total).toBe(0);
    expect(sheet.difference).toBe(500);
    expect(sheet.isBalanced).toBe(false);
  });

  it('keeps every account, transaction, and journal query tenant-scoped', async () => {
    loadLedger(
      [bank(50), { ...bank(9999, 0, 'other-bank'), tenantId: 'tenant-2' }],
      [transaction('INCOME', 50), { ...transaction('INCOME', 9999), tenantId: 'tenant-2' }],
      [{ tenantId: 'tenant-2', status: 'POSTED', entryDate: date('2026-05-15'), lines: [{ tenantId: 'tenant-2', accountId: 'other-bank', debit: 9999, credit: 0 }] }],
    );

    const sheet = await bookkeepingService.balanceSheet('tenant-1');
    const cash = await bookkeepingService.cashFlow('tenant-1', may);

    expect(sheet.asset.total).toBe(50);
    expect(sheet.isBalanced).toBe(true);
    expect(cash.moneyIn).toBe(50);
    for (const [args] of mockDb.bookkeepingAccount.findMany.mock.calls) expect(args.where.tenantId).toBe('tenant-1');
    for (const [args] of mockDb.bookkeepingTransaction.findMany.mock.calls) expect(args.where.tenantId).toBe('tenant-1');
    for (const [args] of mockDb.bookkeepingJournalEntry.findMany.mock.calls) expect(args.where.tenantId).toBe('tenant-1');
  });

  it('rejects a posted journal containing a line owned by another tenant', async () => {
    loadLedger([bank(0)], [], [{
      tenantId: 'tenant-1', status: 'POSTED', entryDate: date('2026-05-15'),
      lines: [{ tenantId: 'tenant-2', accountId: 'bank-1', debit: 100, credit: 0 }],
    }]);

    await expect(bookkeepingService.profitLoss('tenant-1', may)).rejects.toThrow('Journal line belongs to another tenant');
  });

  it('rejects mixed-currency totals without exchange conversion', async () => {
    loadLedger([
      bank(50),
      { ...bank(25, 0, 'usd-bank'), currency: 'USD' },
    ], [
      transaction('INCOME', 50),
      transaction('INCOME', 25, '2026-05-16', { accountId: 'usd-bank', currency: 'USD' }),
    ]);

    await expect(bookkeepingService.profitLoss('tenant-1', may)).rejects.toThrow('Mixed-currency reports require recorded exchange conversions');
    await expect(bookkeepingService.cashFlow('tenant-1', may)).rejects.toThrow('Mixed-currency reports require recorded exchange conversions');
    await expect(bookkeepingService.balanceSheet('tenant-1')).rejects.toThrow('Mixed-currency reports require recorded exchange conversions');
  });

  it('uses the tenant account currency for an empty report', async () => {
    loadLedger([{ ...bank(0), currency: 'USD' }]);

    const report = await bookkeepingService.profitLoss('tenant-1', may);

    expect(report.currency).toBe('USD');
    expect(report.totals).toEqual({ income: 0, expenses: 0 });
  });

  it('rejects a posted transaction pointing to an account outside the tenant', async () => {
    loadLedger([bank(0)], [transaction('INCOME', 100, '2026-05-15', { accountId: 'foreign-account' })]);

    await expect(bookkeepingService.balanceSheet('tenant-1')).rejects.toThrow('Posted transaction references an account outside this tenant');
  });

  it('includes journal expenses in the dashboard expense breakdown', async () => {
    const software = { id: 'software-1', tenantId: 'tenant-1', name: 'Software', type: 'EXPENSE', currentBalance: 75, openingBalance: 0 };
    loadLedger([bank(-75), software], [], [{
      tenantId: 'tenant-1', status: 'POSTED', entryDate: date('2026-05-15'), lines: [
        { tenantId: 'tenant-1', accountId: 'software-1', debit: 75, credit: 0 },
        { tenantId: 'tenant-1', accountId: 'bank-1', debit: 0, credit: 75 },
      ],
    }]);

    const categories = await (bookkeepingService as any).topCategories('tenant-1', 'EXPENSE', date('2026-05-01'), date('2026-05-31'));

    expect(categories).toContainEqual({ name: 'Software', total: 75 });
  });
});
