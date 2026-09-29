import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { ledgerMoney } from '../ledger/ledger-money';

type Reader = Pick<typeof prisma, 'tenant' | 'bookkeepingTransaction' | 'bookkeepingCategory' | 'bookkeepingAccount' | 'rawTransaction'>;
type AccountClass = 'ASSET_BANK' | 'LIABILITY_CREDIT_CARD' | 'OTHER_ACCOUNT' | 'MISSING_ACCOUNT';
type Reason =
  | 'UNLINKED_POSTED_IMPORT'
  | 'PENDING_IMPORT'
  | 'RECONCILED_IMPORT'
  | 'CARD_LIABILITY_REQUIRES_REVIEW'
  | 'AMBIGUOUS_CARD_CREDIT_OR_PAYMENT'
  | 'UNMAPPED_CATEGORY'
  | 'INVALID_BANK_CATEGORY_MAPPING'
  | 'PROVIDER_ACCOUNT_CONFLICT'
  | 'MISSING_ACCOUNT'
  | 'UNSUPPORTED_ACCOUNT_CLASS'
  | 'INACTIVE_OR_WRONG_CURRENCY_ACCOUNT'
  | 'UNSUPPORTED_BANK_TRANSACTION_TYPE'
  | 'INVALID_AMOUNT';

type Amounts = { count: number; totalsByCurrency: Record<string, string> };
type ClassSummary = Amounts & { byReason: Partial<Record<Reason, Amounts>> };

function currencyOf(value: string | null): string {
  const currency = String(value || 'CAD').toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : 'UNKNOWN';
}

function add(target: Amounts, currency: string, amount: Prisma.Decimal | null) {
  target.count += 1;
  if (amount) {
    target.totalsByCurrency[currency] = new Prisma.Decimal(target.totalsByCurrency[currency] || '0')
      .plus(amount).toFixed(2);
  }
}

function emptyClass(): ClassSummary {
  return { count: 0, totalsByCurrency: {}, byReason: {} };
}

export async function summarizeHistoricalCsvImports(tenantId: string, reader: Reader = prisma) {
  if (!tenantId?.trim()) throw new Error('A tenant ID is required');
  const tenant = await reader.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) throw new Error('Tenant not found');

  const byAccountClass: Record<AccountClass, ClassSummary> = {
    ASSET_BANK: emptyClass(),
    LIABILITY_CREDIT_CARD: emptyClass(),
    OTHER_ACCOUNT: emptyClass(),
    MISSING_ACCOUNT: emptyClass(),
  };
  let cursor: string | undefined;
  let hasMore = true;
  while (hasMore) {
    const rows = await reader.bookkeepingTransaction.findMany({
      where: {
        tenantId, sourceType: 'CSV_IMPORT', journalEntryId: null,
        status: { in: ['PENDING', 'POSTED', 'RECONCILED'] },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, accountId: true, categoryId: true, rawTransactionId: true, type: true, status: true,
        amount: true, currency: true, metadata: true },
      orderBy: { id: 'asc' }, take: 100,
    });
    if (!rows.length) break;

    const categoryIds = [...new Set(rows.map((row) => row.categoryId).filter((id): id is string => Boolean(id)))];
    const categories = categoryIds.length ? await reader.bookkeepingCategory.findMany({
      where: { tenantId, id: { in: categoryIds } },
      select: { id: true, accountId: true, type: true, isActive: true },
    }) : [];
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const accountIds = [...new Set([
      ...rows.map((row) => row.accountId), ...categories.map((category) => category.accountId),
    ].filter((id): id is string => Boolean(id)))];
    const accounts = accountIds.length ? await reader.bookkeepingAccount.findMany({
      where: { tenantId, id: { in: accountIds } },
      select: { id: true, name: true, institutionName: true, type: true, subtype: true, isBankAccount: true,
        isSystem: true, isActive: true, currency: true },
    }) : [];
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const rawIds = [...new Set(rows.map((row) => row.rawTransactionId).filter((id): id is string => Boolean(id)))];
    const rawRows = rawIds.length ? await reader.rawTransaction.findMany({
      where: { tenantId, id: { in: rawIds } }, select: { id: true, normalizedData: true },
    }) : [];
    const rawById = new Map(rawRows.map((raw) => [raw.id, raw]));

    for (const row of rows) {
      const account = row.accountId ? accountById.get(row.accountId) : null;
      const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? row.metadata as Record<string, unknown> : {};
      const provider = typeof metadata.provider === 'string' ? metadata.provider.toUpperCase() : null;
      const raw = row.rawTransactionId ? rawById.get(row.rawTransactionId) : null;
      const normalized = raw?.normalizedData && typeof raw.normalizedData === 'object'
        && !Array.isArray(raw.normalizedData) ? raw.normalizedData as Record<string, unknown> : {};
      const accountName = `${account?.name || ''} ${account?.institutionName || ''}`.toLowerCase();
      const cardLiability = account?.type === 'LIABILITY' && !account.isSystem
        && (String(account.subtype || '').toUpperCase().replace(/[\s-]+/g, '_') === 'CREDIT_CARD'
          || provider === 'CREDIT_CARD' || /credit card|mastercard|visa|amex/.test(accountName));
      const accountClass: AccountClass = !account ? 'MISSING_ACCOUNT'
        : account.type === 'ASSET' && account.isBankAccount ? 'ASSET_BANK'
          : cardLiability ? 'LIABILITY_CREDIT_CARD' : 'OTHER_ACCOUNT';
      const currency = currencyOf(row.currency);
      let amount: Prisma.Decimal | null = null;
      try {
        const parsed = ledgerMoney(row.amount, true);
        amount = parsed;
      } catch { /* Count invalid amounts without adding them to monetary totals. */ }

      const reasons = new Set<Reason>();
      reasons.add(row.status === 'PENDING' ? 'PENDING_IMPORT'
        : row.status === 'RECONCILED' ? 'RECONCILED_IMPORT' : 'UNLINKED_POSTED_IMPORT');
      if (!amount) reasons.add('INVALID_AMOUNT');
      if (!account) reasons.add('MISSING_ACCOUNT');
      else {
        if (!account.isActive || currencyOf(account.currency) !== currency) {
          reasons.add('INACTIVE_OR_WRONG_CURRENCY_ACCOUNT');
        }
        if ((provider === 'CREDIT_CARD' && accountClass === 'ASSET_BANK')
          || (provider === 'BANK' && accountClass === 'LIABILITY_CREDIT_CARD')) {
          reasons.add('PROVIDER_ACCOUNT_CONFLICT');
        }
      }
      if (accountClass === 'LIABILITY_CREDIT_CARD') {
        reasons.add('CARD_LIABILITY_REQUIRES_REVIEW');
        if (normalized.type === 'CREDIT'
          || ['INCOME', 'REFUND', 'CASHBACK', 'CREDIT_CARD_PAYMENT', 'TRANSFER'].includes(row.type)) {
          reasons.add('AMBIGUOUS_CARD_CREDIT_OR_PAYMENT');
        }
      } else if (accountClass === 'OTHER_ACCOUNT') {
        reasons.add('UNSUPPORTED_ACCOUNT_CLASS');
      } else if (accountClass === 'ASSET_BANK' && !['INCOME', 'EXPENSE'].includes(row.type)) {
        reasons.add('UNSUPPORTED_BANK_TRANSACTION_TYPE');
      }

      const category = row.categoryId ? categoryById.get(row.categoryId) : null;
      const offset = category?.accountId ? accountById.get(category.accountId) : null;
      if (!category || !category.isActive || !category.accountId || !offset || !offset.isActive) {
        reasons.add('UNMAPPED_CATEGORY');
      } else if (accountClass === 'ASSET_BANK' && ['INCOME', 'EXPENSE'].includes(row.type)) {
        if (category.type !== row.type || offset.type !== row.type || offset.id === account?.id
          || currencyOf(offset.currency) !== currency) reasons.add('INVALID_BANK_CATEGORY_MAPPING');
      }

      const bucket = byAccountClass[accountClass];
      add(bucket, currency, amount);
      for (const reason of reasons) {
        const reasonBucket = bucket.byReason[reason] ||= { count: 0, totalsByCurrency: {} };
        add(reasonBucket, currency, amount);
      }
    }
    hasMore = rows.length === 100;
    cursor = rows[rows.length - 1].id;
  }

  return { kind: 'historicalCsvImportDryRun', readOnly: true,
    scope: 'unlinked CSV_IMPORT PENDING/POSTED/RECONCILED; reason totals may overlap', byAccountClass };
}

if (require.main === module) {
  const tenantId = process.argv[2];
  if (!tenantId || process.argv.length !== 3) {
    console.error('Usage: historical-csv-import-dry-run <tenant-id>');
    process.exitCode = 1;
  } else {
    summarizeHistoricalCsvImports(tenantId)
      .then((summary) => console.log(JSON.stringify(summary)))
      .catch(() => {
        console.error('Historical CSV import dry-run failed');
        process.exitCode = 1;
      })
      .finally(async () => { await prisma.$disconnect(); });
  }
}
