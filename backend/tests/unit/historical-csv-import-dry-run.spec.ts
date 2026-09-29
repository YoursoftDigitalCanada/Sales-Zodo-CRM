const mockPrisma: any = { $disconnect: jest.fn() };
jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));

import { summarizeHistoricalCsvImports } from '../../src/modules/accounting-engine/scripts/historical-csv-import-dry-run';

function reader(rows: any[], accounts: any[], categories: any[], rawRows: any[] = []) {
  const client: any = {
    tenant: { findUnique: jest.fn(async ({ where }: any) => where.id === 'tenant-1' ? { id: where.id } : null) },
    bookkeepingTransaction: {
      findMany: jest.fn(async ({ where, take }: any) => rows
        .filter((row) => row.tenantId === where.tenantId && row.sourceType === where.sourceType
          && row.journalEntryId === where.journalEntryId && where.status.in.includes(row.status)
          && (!where.id?.gt || row.id > where.id.gt))
        .sort((a, b) => a.id.localeCompare(b.id)).slice(0, take)),
      create: jest.fn(), update: jest.fn(), updateMany: jest.fn(),
    },
    bookkeepingAccount: {
      findMany: jest.fn(async ({ where }: any) => accounts.filter((account) =>
        account.tenantId === where.tenantId && where.id.in.includes(account.id))),
      create: jest.fn(), update: jest.fn(), updateMany: jest.fn(),
    },
    bookkeepingCategory: {
      findMany: jest.fn(async ({ where }: any) => categories.filter((category) =>
        category.tenantId === where.tenantId && where.id.in.includes(category.id))),
      create: jest.fn(), update: jest.fn(),
    },
    rawTransaction: {
      findMany: jest.fn(async ({ where }: any) => rawRows.filter((raw) =>
        raw.tenantId === where.tenantId && where.id.in.includes(raw.id))),
      create: jest.fn(), update: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  return client;
}

const row = (id: string, accountId: string | null, categoryId: string | null, type: string, amount: string,
  metadata: Record<string, unknown> = {}, status = 'POSTED', tenantId = 'tenant-1') => ({
  id, tenantId, sourceType: 'CSV_IMPORT', journalEntryId: null, status, accountId, categoryId,
  type, amount, currency: 'CAD', metadata,
  description: 'Private customer name', reference: 'Private reference',
});

describe('historical CSV import dry-run summary', () => {
  it('groups bank and card imports by fixed reasons without PII or writes', async () => {
    const client = reader([
      row('1', 'bank', 'sales', 'INCOME', '0.10', { provider: 'BANK', customer: 'Private customer' }),
      row('2', 'card', null, 'INCOME', '0.20', { provider: 'CREDIT_CARD', accountNumber: '1234' }),
      row('3', 'card', 'expense', 'CREDIT_CARD_PAYMENT', '0.30', { provider: 'CREDIT_CARD' }, 'PENDING'),
      { ...row('4', 'card', 'expense', 'EXPENSE', '0.40', { provider: 'CREDIT_CARD' }), rawTransactionId: 'raw-card-credit' },
      row('5', 'bank', 'sales', 'INCOME', '99.00', {}, 'POSTED', 'tenant-2'),
      { ...row('6', 'bank', 'sales', 'INCOME', '88.00'), journalEntryId: 'linked' },
    ], [
      { id: 'bank', tenantId: 'tenant-1', type: 'ASSET', subtype: 'CHECKING', isBankAccount: true, isActive: true, currency: 'CAD' },
      { id: 'card', tenantId: 'tenant-1', type: 'LIABILITY', subtype: 'CREDIT_CARD', isBankAccount: false, isActive: true, currency: 'CAD' },
      { id: 'revenue', tenantId: 'tenant-1', type: 'INCOME', isBankAccount: false, isActive: true, currency: 'CAD' },
      { id: 'expenses', tenantId: 'tenant-1', type: 'EXPENSE', isBankAccount: false, isActive: true, currency: 'CAD' },
    ], [
      { id: 'sales', tenantId: 'tenant-1', type: 'INCOME', accountId: 'revenue', isActive: true },
      { id: 'expense', tenantId: 'tenant-1', type: 'EXPENSE', accountId: 'expenses', isActive: true },
    ], [{ id: 'raw-card-credit', tenantId: 'tenant-1', normalizedData: {
      type: 'CREDIT', description: 'Private payment description', reference: 'Private reference',
    } }]);

    const summary = await summarizeHistoricalCsvImports('tenant-1', client);
    expect(summary.byAccountClass.ASSET_BANK).toMatchObject({
      count: 1, totalsByCurrency: { CAD: '0.10' },
      byReason: { UNLINKED_POSTED_IMPORT: { count: 1, totalsByCurrency: { CAD: '0.10' } } },
    });
    expect(summary.byAccountClass.LIABILITY_CREDIT_CARD).toMatchObject({
      count: 3, totalsByCurrency: { CAD: '0.90' },
      byReason: {
        CARD_LIABILITY_REQUIRES_REVIEW: { count: 3, totalsByCurrency: { CAD: '0.90' } },
        AMBIGUOUS_CARD_CREDIT_OR_PAYMENT: { count: 3, totalsByCurrency: { CAD: '0.90' } },
        UNMAPPED_CATEGORY: { count: 1, totalsByCurrency: { CAD: '0.20' } },
        PENDING_IMPORT: { count: 1, totalsByCurrency: { CAD: '0.30' } },
      },
    });
    expect(JSON.stringify(summary)).not.toMatch(/tenant-1|Private|1234|"accountId"|"categoryId"|"description"|"reference"/);
    for (const model of [client.bookkeepingTransaction, client.bookkeepingAccount, client.bookkeepingCategory, client.rawTransaction]) {
      expect(model.create).not.toHaveBeenCalled();
      expect(model.update).not.toHaveBeenCalled();
    }
    expect(client.$transaction).not.toHaveBeenCalled();
    expect(client.bookkeepingTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', sourceType: 'CSV_IMPORT', journalEntryId: null }),
    }));
    expect(client.bookkeepingCategory.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1' }) }));
    expect(client.bookkeepingAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1' }) }));
    expect(client.rawTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1' }) }));
  });

  it('pages at 100 rows and never merges currencies or invalid amounts', async () => {
    const rows = Array.from({ length: 101 }, (_, index) => ({
      ...row(String(index).padStart(3, '0'), 'bank', null, 'EXPENSE', index === 100 ? '-1.00' : '0.01'),
      currency: index === 99 ? 'USD' : 'CAD',
    }));
    const client = reader(rows, [
      { id: 'bank', tenantId: 'tenant-1', type: 'ASSET', subtype: 'CHECKING', isBankAccount: true, isActive: true, currency: 'CAD' },
    ], []);
    const summary = await summarizeHistoricalCsvImports('tenant-1', client);
    expect(client.bookkeepingTransaction.findMany).toHaveBeenCalledTimes(2);
    expect(client.bookkeepingTransaction.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { gt: '099' }, tenantId: 'tenant-1' }),
    }));
    expect(summary.byAccountClass.ASSET_BANK).toMatchObject({
      count: 101, totalsByCurrency: { CAD: '0.99', USD: '0.01' },
      byReason: { INVALID_AMOUNT: { count: 1, totalsByCurrency: {} }, UNMAPPED_CATEGORY: { count: 101 } },
    });
    expect(summary.byAccountClass.ASSET_BANK.byReason.INACTIVE_OR_WRONG_CURRENCY_ACCOUNT).toMatchObject({
      count: 1, totalsByCurrency: { USD: '0.01' },
    });
  });

  it('requires an existing tenant and never broadens scope', async () => {
    const client = reader([], [], []);
    await expect(summarizeHistoricalCsvImports('', client)).rejects.toThrow('tenant ID');
    await expect(summarizeHistoricalCsvImports('tenant-2', client)).rejects.toThrow('Tenant not found');
    expect(client.bookkeepingTransaction.findMany).not.toHaveBeenCalled();
  });

  it('recognizes a legacy card liability by name when subtype and provider were never saved', async () => {
    const client = reader([
      row('legacy', 'card', null, 'INCOME', '50.00'),
    ], [
      { id: 'card', tenantId: 'tenant-1', name: 'MasterCard *2533', type: 'LIABILITY',
        subtype: null, isBankAccount: false, isSystem: false, isActive: true, currency: 'CAD' },
    ], []);
    const summary = await summarizeHistoricalCsvImports('tenant-1', client);
    expect(summary.byAccountClass.LIABILITY_CREDIT_CARD).toMatchObject({
      count: 1,
      byReason: { AMBIGUOUS_CARD_CREDIT_OR_PAYMENT: { count: 1 } },
    });
    expect(JSON.stringify(summary)).not.toContain('MasterCard');
  });
});
