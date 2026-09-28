import { Prisma } from '@prisma/client';

const mockAccounts = new Map<string, any>();
const mockCategories = new Map<string, any>();
const mockTransactions = new Map<string, any>();
const mockJournals = new Map<string, any>();
const mockReconciliations: any[] = [];

const copy = <T>(value: T): T => structuredClone(value);
const money = (value: unknown) => new Prisma.Decimal(String(value));
const account = (id: string, type: string, balance: string, tenantId = 'tenant-1', currency = 'CAD') => ({
  id, tenantId, type, currency, isActive: true, openingBalance: '0.00', currentBalance: balance,
});
const transaction = (id: string, amount: string, type = 'INCOME', tenantId = 'tenant-1') => ({
  id, tenantId, accountId: 'bank', categoryId: type === 'INCOME' ? 'sales' : 'software',
  sourceType: 'CSV_IMPORT', sourceId: `source-${id}`, type, amount, currency: 'CAD',
  transactionDate: new Date('2026-01-15T00:00:00.000Z'), status: 'POSTED', isReconciled: false,
  journalEntryId: null, description: 'Historical posting', metadata: {}, createdById: null,
});

const mockDb: any = {
  $transaction: jest.fn(),
  bookkeepingAccount: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn() },
  bookkeepingTransaction: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn() },
  bookkeepingJournalEntry: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  bookkeepingReconciliation: { findFirst: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { bookkeepingService } from '../../src/modules/accounting-engine/ledger/bookkeeping.service';

describe('reviewed historical accounting backfill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccounts.clear();
    mockCategories.clear();
    mockTransactions.clear();
    mockJournals.clear();
    mockReconciliations.length = 0;
    mockAccounts.set('bank', account('bank', 'ASSET', '0.30'));
    mockAccounts.set('revenue', account('revenue', 'INCOME', '0.00'));
    mockAccounts.set('expense', account('expense', 'EXPENSE', '0.00'));
    mockCategories.set('sales', { id: 'sales', tenantId: 'tenant-1', isActive: true, type: 'INCOME', accountId: 'revenue' });
    mockCategories.set('software', { id: 'software', tenantId: 'tenant-1', isActive: true, type: 'EXPENSE', accountId: 'expense' });
    mockTransactions.set('row-1', transaction('row-1', '0.10'));
    mockTransactions.set('row-2', transaction('row-2', '0.20'));

    mockDb.$transaction.mockImplementation(async (work: (client: any) => Promise<any>) => {
      const snapshots = [mockAccounts, mockTransactions, mockJournals].map((map) => copy([...map.entries()]));
      try { return await work(mockDb); } catch (error) {
        [mockAccounts, mockTransactions, mockJournals].forEach((map, index) => {
          map.clear();
          snapshots[index].forEach(([key, value]) => map.set(key, value));
        });
        throw error;
      }
    });
    mockDb.bookkeepingAccount.findFirst.mockImplementation(async ({ where }: any) => {
      const row = mockAccounts.get(where.id);
      return row?.tenantId === where.tenantId && (where.isActive === undefined || row.isActive === where.isActive) ? copy(row) : null;
    });
    mockDb.bookkeepingAccount.findMany.mockImplementation(async ({ where, take }: any) =>
      [...mockAccounts.values()].filter((row) => row.tenantId === where.tenantId
        && (!where.id?.gt || row.id > where.id.gt)
        && (!where.id?.in || where.id.in.includes(row.id))
        && (where.openingBalance?.not === undefined || !money(row.openingBalance).equals(where.openingBalance.not)))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, take).map(copy));
    mockDb.bookkeepingAccount.updateMany.mockImplementation(async ({ where, data }: any) => {
      const row = mockAccounts.get(where.id);
      if (!row || row.tenantId !== where.tenantId || (where.isActive && !row.isActive)) return { count: 0 };
      row.currentBalance = money(row.currentBalance)
        .plus(data.currentBalance.increment || 0).minus(data.currentBalance.decrement || 0).toFixed(2);
      return { count: 1 };
    });
    mockDb.bookkeepingCategory.findFirst.mockImplementation(async ({ where }: any) => {
      const row = mockCategories.get(where.id);
      return row?.tenantId === where.tenantId ? copy(row) : null;
    });
    mockDb.bookkeepingTransaction.findFirst.mockImplementation(async ({ where }: any) => {
      const row = mockTransactions.get(where.id);
      return row?.tenantId === where.tenantId ? copy(row) : null;
    });
    mockDb.bookkeepingTransaction.findMany.mockImplementation(async ({ where, take }: any) =>
      [...mockTransactions.values()].filter((row) => row.tenantId === where.tenantId
        && (!where.accountId || row.accountId === where.accountId)
        && (!where.id?.gt || row.id > where.id.gt)
        && (!where.status?.in || where.status.in.includes(row.status))
        && (where.journalEntryId === undefined || (where.journalEntryId !== null && typeof where.journalEntryId === 'object'
          ? row.journalEntryId !== where.journalEntryId.not
          : row.journalEntryId === where.journalEntryId)))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, take || 10000).map(copy));
    mockDb.bookkeepingTransaction.update.mockImplementation(async ({ where, data }: any) => {
      const row = mockTransactions.get(where.id);
      if (!row || row.tenantId !== where.tenantId) throw new Error('Cross-tenant transaction update');
      Object.assign(row, copy(data));
      return copy(row);
    });
    mockDb.bookkeepingJournalEntry.findFirst.mockImplementation(async ({ where }: any) => {
      const row = [...mockJournals.values()].find((entry) => entry.tenantId === where.tenantId
        && (!where.id || entry.id === where.id)
        && (!where.sourceType || entry.sourceType === where.sourceType)
        && (!where.sourceId || entry.sourceId === where.sourceId)
        && (!where.status || entry.status === where.status));
      return row ? copy(row) : null;
    });
    mockDb.bookkeepingJournalEntry.findMany.mockImplementation(async ({ where, take }: any) =>
      [...mockJournals.values()].filter((entry) => entry.tenantId === where.tenantId
        && (!where.id?.gt || entry.id > where.id.gt)
        && (!where.status || entry.status === where.status)
        && (!where.sourceType || entry.sourceType === where.sourceType)
        && (!where.sourceId || entry.sourceId === where.sourceId)
        && (!where.OR || !where.OR[1]?.sourceType?.notIn?.includes(entry.sourceType))
        && (!where.lines?.some || entry.lines.some((line: any) => line.tenantId === where.lines.some.tenantId
          && line.accountId === where.lines.some.accountId)))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, take).map(copy));
    mockDb.bookkeepingJournalEntry.create.mockImplementation(async ({ data }: any) => {
      const row = { ...data, id: `journal-${mockJournals.size + 1}`, lines: copy(data.lines.create) };
      mockJournals.set(row.id, row);
      return copy(row);
    });
    mockDb.bookkeepingJournalEntry.updateMany.mockImplementation(async ({ where, data }: any) => {
      const row = mockJournals.get(where.id);
      if (!row || row.tenantId !== where.tenantId || row.status !== where.status) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    });
    mockDb.bookkeepingReconciliation.findFirst.mockImplementation(async ({ where }: any) =>
      mockReconciliations.find((row) => row.tenantId === where.tenantId && row.accountId === where.accountId
        && row.status === where.status && row.statementDate >= where.statementDate.gte) || null);
  });

  const approval = (audit: any) => ({
    transactionId: audit.transactionId, fingerprint: audit.fingerprint,
    offsetAccountId: audit.offsetAccountId, effectiveDate: audit.effectiveDate,
    reviewedBy: 'accountant-1', evidenceReference: 'signed-bank-ledger-review-1',
  });

  it('applies an exact balanced journal once, preserves cash, and reverses it once', async () => {
    const before = await bookkeepingService.balanceSheet('tenant-1');
    expect(before).toMatchObject({ isBalanced: true, difference: 0 });
    expect(before.asset.total).toBe(0.30);
    expect(before.equity.currentEarnings).toBe(0.30);
    const inventory = await bookkeepingService.inventoryHistoricalTransactions('tenant-1', undefined, 1);
    expect(inventory.items).toHaveLength(1);
    expect(inventory.nextCursor).toBe('row-1');
    const audit = inventory.items[0];
    expect(audit).toMatchObject({ status: 'READY_FOR_REVIEW', amount: '0.10', cashBalance: '0.30', offsetBalance: '0.00' });
    expect(audit.proposedLines).toEqual([
      { accountId: 'bank', debit: '0.10', credit: '0.00' },
      { accountId: 'revenue', debit: '0.00', credit: '0.10' },
    ]);
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
    expect(mockAccounts.get('revenue').currentBalance).toBe('0.10');
    expect(mockJournals.get(applied.journalEntryId)).toMatchObject({
      sourceType: 'BOOKKEEPING_TRANSACTION', sourceId: 'row-1', status: 'POSTED',
      entryDate: new Date('2026-01-15T00:00:00.000Z'),
    });
    const after = await bookkeepingService.balanceSheet('tenant-1');
    expect(after).toMatchObject({ isBalanced: true, difference: 0 });
    expect(after.asset.total).toBe(before.asset.total);
    expect(after.equity.currentEarnings).toBe(before.equity.currentEarnings);
    const duplicate = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    expect(duplicate.journalEntryId).toBe(applied.journalEntryId);
    expect(mockJournals).toHaveProperty('size', 1);
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-2')).status).toBe('READY_FOR_REVIEW');
    mockJournals.get(applied.journalEntryId).lines.reverse();
    const rolledBack = await bookkeepingService.rollbackHistoricalTransactionBackfill(
      'tenant-1', 'row-1', applied.journalEntryId, 'accountant-1', 'rollback-review-1',
    );
    expect(rolledBack.journalEntryId).toBeNull();
    expect(rolledBack.metadata.historicalBackfill.status).toBe('ROLLED_BACK');
    expect(mockJournals.get(applied.journalEntryId).status).toBe('VOID');
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
    expect(mockAccounts.get('revenue').currentBalance).toBe('0.00');
    const restored = await bookkeepingService.balanceSheet('tenant-1');
    expect(restored).toMatchObject({ isBalanced: true, difference: 0 });
    expect(restored.asset.total).toBe(before.asset.total);
    expect(restored.equity.currentEarnings).toBe(before.equity.currentEarnings);
    await bookkeepingService.rollbackHistoricalTransactionBackfill('tenant-1', 'row-1', applied.journalEntryId, 'accountant-1', 'rollback-review-1');
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
  });

  it('keeps an expense journal balanced and preserves its negative cash balance', async () => {
    mockTransactions.clear();
    mockTransactions.set('expense-row', transaction('expense-row', '14.25', 'EXPENSE'));
    mockAccounts.get('bank').currentBalance = '-14.25';
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'expense-row');
    expect(audit.proposedLines).toEqual([
      { accountId: 'bank', debit: '0.00', credit: '14.25' },
      { accountId: 'expense', debit: '14.25', credit: '0.00' },
    ]);
    await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    expect(mockAccounts.get('bank').currentBalance).toBe('-14.25');
    expect(mockAccounts.get('expense').currentBalance).toBe('14.25');
  });

  it('fails closed for tenant and currency mismatches without changing balances', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-2', approval(audit))).rejects.toThrow('not found');
    mockAccounts.get('revenue').currency = 'USD';
    expect(await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).toMatchObject({
      status: 'NEEDS_REVIEW', reasons: ['INVALID_OR_CHANGED_CATEGORY_MAPPING'],
    });
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit))).rejects.toThrow('needs review');
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
    expect(mockJournals.size).toBe(0);
    mockAccounts.get('revenue').currency = 'CAD';
    mockCategories.get('sales').accountId = 'foreign-revenue';
    mockAccounts.set('foreign-revenue', account('foreign-revenue', 'INCOME', '0.00', 'tenant-2'));
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('INVALID_OR_CHANGED_CATEGORY_MAPPING');
  });

  it('rejects stale or redated approvals and atomically rolls back a posting error', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', {
      ...approval(audit), effectiveDate: '2026-01-16T00:00:00.000Z',
    })).rejects.toThrow('effective date');
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', {
      ...approval(audit), fingerprint: 'stale',
    })).rejects.toThrow('stale');
    mockDb.bookkeepingJournalEntry.create.mockRejectedValueOnce(new Error('journal write failed'));
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit))).rejects.toThrow('journal write failed');
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
    expect(mockAccounts.get('revenue').currentBalance).toBe('0.00');
    expect(mockTransactions.get('row-1').journalEntryId).toBeNull();
    expect(mockJournals.size).toBe(0);
  });

  it('routes reconciled, closed, unmapped, unbalanced, and undated opening rows to review', async () => {
    mockTransactions.get('row-1').isReconciled = true;
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('RECONCILED_OR_NOT_POSTED');
    mockTransactions.get('row-1').isReconciled = false;
    mockReconciliations.push({ tenantId: 'tenant-1', accountId: 'bank', status: 'RECONCILED', statementDate: new Date('2026-01-31') });
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('CLOSED_POSTING_PERIOD');
    mockReconciliations.length = 0;
    mockTransactions.get('row-1').categoryId = null;
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('MISSING_ACCOUNT_OR_CATEGORY');
    mockTransactions.get('row-1').categoryId = 'sales';
    mockAccounts.get('bank').currentBalance = '0.29';
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('CASH_ACCOUNT_BALANCE_MISMATCH');
    mockAccounts.get('bank').currentBalance = '100.30';
    mockAccounts.get('bank').openingBalance = '100.00';
    expect((await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1')).reasons).toContain('CASH_UNDATED_OR_INCONSISTENT_OPENING');
    const openings = await bookkeepingService.inventoryHistoricalOpenings('tenant-1');
    expect(openings.items).toEqual([expect.objectContaining({
      accountId: 'bank', status: 'NEEDS_REVIEW', effectiveDate: null,
    })]);
  });

  it('does not mutate a backfill after the row is reconciled', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    mockTransactions.get('row-1').isReconciled = true;
    await expect(bookkeepingService.rollbackHistoricalTransactionBackfill(
      'tenant-1', 'row-1', applied.journalEntryId, 'accountant-1', 'rollback-review-1',
    )).rejects.toThrow('Reconciled');
    expect(mockJournals.get(applied.journalEntryId).status).toBe('POSTED');
    expect(mockAccounts.get('revenue').currentBalance).toBe('0.10');
  });

  it('blocks rollback if an approved account currency changes', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    mockAccounts.get('revenue').currency = 'USD';
    await expect(bookkeepingService.rollbackHistoricalTransactionBackfill(
      'tenant-1', 'row-1', applied.journalEntryId, 'accountant-1', 'rollback-review-1',
    )).rejects.toThrow('accounts changed');
    expect(mockJournals.get(applied.journalEntryId).status).toBe('POSTED');
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
    expect(mockAccounts.get('revenue').currentBalance).toBe('0.10');
  });

  it('does not call a changed source or journal an idempotent success', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    mockTransactions.get('row-1').amount = '0.11';
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit)))
      .rejects.toThrow('changed after approval');
    mockTransactions.get('row-1').amount = '0.10';
    mockJournals.get(applied.journalEntryId).lines[1].credit = '0.09';
    await expect(bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit)))
      .rejects.toThrow('changed after approval');
    expect(mockJournals.size).toBe(1);
    expect(mockAccounts.get('bank').currentBalance).toBe('0.30');
  });

  it('keeps dry-run transaction and opening inventories tenant-scoped and read-only', async () => {
    mockTransactions.set('foreign-row', {
      ...transaction('foreign-row', '99.00', 'INCOME', 'tenant-2'), accountId: 'foreign-bank',
    });
    mockAccounts.set('foreign-bank', account('foreign-bank', 'ASSET', '99.00', 'tenant-2'));
    mockAccounts.get('bank').openingBalance = '10.00';
    const transactions = await bookkeepingService.inventoryHistoricalTransactions('tenant-1');
    const openings = await bookkeepingService.inventoryHistoricalOpenings('tenant-1');
    expect(transactions.items.map((item) => item.transactionId)).toEqual(['row-1', 'row-2']);
    expect(openings.items.map((item) => item.accountId)).toEqual(['bank']);
    expect(openings.items[0]).toMatchObject({ status: 'NEEDS_REVIEW', effectiveDate: null });
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('audits linked journals and every account balance even when the balance sheet appears balanced', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    jest.clearAllMocks();
    expect((await bookkeepingService.inventoryHistoricalLinkedTransactions('tenant-1')).items)
      .toEqual([{ transactionId: 'row-1', journalEntryId: applied.journalEntryId, status: 'VALID_LINK', reasons: [] }]);
    expect((await bookkeepingService.inventoryHistoricalPostedJournals('tenant-1')).items)
      .toEqual([{ journalEntryId: applied.journalEntryId, status: 'VALID_JOURNAL', reasons: [] }]);
    expect((await bookkeepingService.inventoryHistoricalAccountParity('tenant-1')).items)
      .toEqual(expect.arrayContaining([expect.objectContaining({ accountId: 'bank', status: 'MATCHED', expectedBalance: '0.30' })]));

    mockAccounts.get('bank').currentBalance = '0.29';
    const parity = await bookkeepingService.inventoryHistoricalAccountParity('tenant-1');
    expect(parity.items).toContainEqual(expect.objectContaining({
      accountId: 'bank', status: 'NEEDS_REVIEW', reasons: ['ACCOUNT_BALANCE_MISMATCH'],
      expectedBalance: '0.30', currentBalance: '0.29',
    }));
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('flags a malformed or cross-tenant linked journal and an orphan source without writing', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    const applied = await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    jest.clearAllMocks();
    mockJournals.get(applied.journalEntryId).lines[1].tenantId = 'tenant-2';
    let journals = await bookkeepingService.inventoryHistoricalPostedJournals('tenant-1');
    expect(journals.items[0]).toMatchObject({ status: 'NEEDS_REVIEW', reasons: ['CROSS_TENANT_OR_MISSING_JOURNAL_ACCOUNT'] });
    mockJournals.get(applied.journalEntryId).lines[1].tenantId = 'tenant-1';
    mockJournals.get(applied.journalEntryId).lines[0].debit = '0.09';
    const linked = await bookkeepingService.inventoryHistoricalLinkedTransactions('tenant-1');
    expect(linked.items[0]).toMatchObject({ status: 'NEEDS_REVIEW', reasons: ['LINKED_JOURNAL_AMOUNT_MISMATCH'] });
    journals = await bookkeepingService.inventoryHistoricalPostedJournals('tenant-1');
    expect(journals.items[0].reasons).toContain('UNBALANCED_JOURNAL');
    mockTransactions.get('row-1').journalEntryId = null;
    journals = await bookkeepingService.inventoryHistoricalPostedJournals('tenant-1');
    expect(journals.items[0].reasons).toContain('ORPHAN_OR_WRONG_JOURNAL_SOURCE');
    expect(mockDb.bookkeepingAccount.updateMany).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingJournalEntry.create).not.toHaveBeenCalled();
  });

  it('does not expose another tenant linked posting in audit pages', async () => {
    const audit = await bookkeepingService.auditHistoricalTransaction('tenant-1', 'row-1');
    await bookkeepingService.applyHistoricalTransactionBackfill('tenant-1', approval(audit));
    mockAccounts.set('foreign-bank', account('foreign-bank', 'ASSET', '99.00', 'tenant-2'));
    mockTransactions.set('foreign-row', {
      ...transaction('foreign-row', '99.00', 'INCOME', 'tenant-2'),
      accountId: 'foreign-bank', journalEntryId: 'foreign-journal',
    });
    mockJournals.set('foreign-journal', { id: 'foreign-journal', tenantId: 'tenant-2',
      status: 'POSTED', sourceType: 'BOOKKEEPING_TRANSACTION', sourceId: 'foreign-row',
      entryDate: new Date('2026-01-15'), lines: [
        { tenantId: 'tenant-2', accountId: 'foreign-bank', debit: '99.00', credit: '0.00' },
        { tenantId: 'tenant-2', accountId: 'foreign-revenue', debit: '0.00', credit: '99.00' },
      ],
    });
    expect((await bookkeepingService.inventoryHistoricalLinkedTransactions('tenant-1')).items)
      .toHaveLength(1);
    expect((await bookkeepingService.inventoryHistoricalPostedJournals('tenant-1')).items)
      .toHaveLength(1);
    expect((await bookkeepingService.inventoryHistoricalAccountParity('tenant-1')).items.map((item) => item.accountId))
      .not.toContain('foreign-bank');
  });
});
