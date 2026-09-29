import { prisma } from '../../../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../../../common/errors/HttpErrors';
import { ErrorCodes } from '../../../common/errors/errorCodes';
import { activityLogger } from '../../../common/services/activity-logger.service';
import { bookkeepingRepository } from './bookkeeping.repository';
import { serializeMoney, toDate, toNumber } from '../api/bookkeeping.dto';
import { importTransactionDate } from '../api/bookkeeping.import.dto';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { ledgerMoney, ledgerMoneyString } from './ledger-money';

const DEFAULT_ACCOUNTS = [
  ['Cash', '1000', 'ASSET', 'Cash on hand', true],
  ['Bank Account', '1010', 'ASSET', 'Operating bank account', true],
  ['Accounts Receivable', '1200', 'ASSET', 'Customer receivables', false],
  ['Accounts Payable', '2000', 'LIABILITY', 'Vendor payables', false],
  ['Sales Revenue', '4000', 'INCOME', 'Sales revenue', false],
  ['Service Revenue', '4010', 'INCOME', 'Service revenue', false],
  ['Tax Collected', '2100', 'LIABILITY', 'Sales tax collected', false],
  ['Tax Paid', '1300', 'ASSET', 'Input tax credits', false],
  ['Cost of Goods Sold', '5000', 'EXPENSE', 'Direct costs', false],
  ['Office Expenses', '6100', 'EXPENSE', 'Office expenses', false],
  ['Software', '6110', 'EXPENSE', 'Software tools', false],
  ['Marketing', '6120', 'EXPENSE', 'Marketing spend', false],
  ['Travel', '6130', 'EXPENSE', 'Travel costs', false],
  ['Meals', '6140', 'EXPENSE', 'Meals and entertainment', false],
  ['Rent', '6150', 'EXPENSE', 'Rent', false],
  ['Utilities', '6160', 'EXPENSE', 'Utilities', false],
  ['Owner Equity', '3000', 'EQUITY', 'Owner equity', false],
] as const;

const DEFAULT_CATEGORIES = [
  ['Sales', 'INCOME', '#0EA5E9'],
  ['Services', 'INCOME', '#2563EB'],
  ['Subscriptions', 'INCOME', '#16A34A'],
  ['Other Income', 'INCOME', '#64748B'],
  ['Materials', 'EXPENSE', '#F97316'],
  ['Labor', 'EXPENSE', '#EF4444'],
  ['Software', 'EXPENSE', '#7C3AED'],
  ['Marketing', 'EXPENSE', '#EC4899'],
  ['Travel', 'EXPENSE', '#14B8A6'],
  ['Meals', 'EXPENSE', '#F59E0B'],
  ['Office Supplies', 'EXPENSE', '#64748B'],
  ['Rent', 'EXPENSE', '#8B5CF6'],
  ['Utilities', 'EXPENSE', '#06B6D4'],
  ['Insurance', 'EXPENSE', '#10B981'],
  ['Taxes', 'EXPENSE', '#DC2626'],
  ['Other Expense', 'EXPENSE', '#475569'],
] as const;

const DEFAULT_CATEGORY_ACCOUNT_NAMES: Record<string, string> = {
  Sales: 'Sales Revenue',
  Services: 'Service Revenue',
  Subscriptions: 'Sales Revenue',
  'Other Income': 'Sales Revenue',
  Materials: 'Cost of Goods Sold',
  Labor: 'Cost of Goods Sold',
  Software: 'Software',
  Marketing: 'Marketing',
  Travel: 'Travel',
  Meals: 'Meals',
  'Office Supplies': 'Office Expenses',
  Rent: 'Rent',
  Utilities: 'Utilities',
  Insurance: 'Office Expenses',
  Taxes: 'Tax Paid',
  'Other Expense': 'Office Expenses',
};

const TRANSACTION_JOURNAL_SOURCE = 'BOOKKEEPING_TRANSACTION';
const TRANSFER_JOURNAL_SOURCE = 'BOOKKEEPING_TRANSFER';
const OPENING_JOURNAL_SOURCE = 'BOOKKEEPING_OPENING';
const RESERVED_JOURNAL_SOURCES = [TRANSACTION_JOURNAL_SOURCE, TRANSFER_JOURNAL_SOURCE, OPENING_JOURNAL_SOURCE];
const BALANCED_SOURCE_TYPES = new Set(['INVOICE_PAYMENT', 'EXPENSE']);
const CSV_IMPORT_REVIEW_REASON = 'Map this transaction to a same-currency income or expense account; credit-card payments, refunds, and rewards need explicit review before posting';

type HistoricalBackfillApproval = {
  transactionId: string;
  fingerprint: string;
  offsetAccountId: string;
  effectiveDate: string;
  reviewedBy: string;
  evidenceReference: string;
};

type HistoricalBackfillAssessment = {
  transactionId: string;
  status: 'READY_FOR_REVIEW' | 'NEEDS_REVIEW' | 'ALREADY_APPLIED' | 'ALREADY_BALANCED';
  reasons: string[];
  fingerprint: string | null;
  effectiveDate: string;
  amount: string;
  currency: string;
  cashAccountId: string | null;
  offsetAccountId: string | null;
  proposedLines: Array<{ accountId: string; debit: string; credit: string }>;
  cashBalance: string | null;
  offsetBalance: string | null;
  sourceHash: string;
};

function historicalSourceHash(record: Record<string, any>) {
  const { historicalBackfill: _historicalBackfill, ...metadata } = record.metadata || {};
  return createHash('sha256').update(JSON.stringify({
    tenantId: record.tenantId, id: record.id, accountId: record.accountId,
    categoryId: record.categoryId, type: record.type, sourceType: record.sourceType,
    sourceId: record.sourceId, amount: ledgerMoney(record.amount).toFixed(2),
    currency: String(record.currency || 'CAD').toUpperCase(),
    transactionDate: toDate(record.transactionDate).toISOString(),
    status: record.status, isReconciled: record.isReconciled, metadata,
  })).digest('hex');
}

function requiresBalancedJournal(sourceType: string | null | undefined, type: string) {
  if (BALANCED_SOURCE_TYPES.has(sourceType || '') || sourceType === 'CSV_IMPORT') return true;
  return (sourceType === 'MANUAL' || sourceType === 'RECURRING_RULE' || !sourceType)
    && (type === 'INCOME' || type === 'EXPENSE' || type === 'REFUND');
}

function db(client?: any): any {
  return client || prisma as any;
}

function isDebitIncrease(type: string) {
  return type === 'ASSET' || type === 'EXPENSE';
}

function isCreditCardLiability(account: Record<string, any>) {
  if (account.type !== 'LIABILITY' || account.isSystem) return false;
  const subtype = String(account.subtype || '').toUpperCase().replace(/[\s-]+/g, '_');
  const name = `${account.name || ''} ${account.institutionName || ''}`.toLowerCase();
  return subtype === 'CREDIT_CARD' || /credit card|mastercard|visa|amex/.test(name);
}

function applyJournalAmount(accountType: string, debit: Prisma.Decimal, credit: Prisma.Decimal) {
  return isDebitIncrease(accountType) ? debit.minus(credit) : credit.minus(debit);
}

function addMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function utcDayStart(value: Date) {
  const date = toDate(value);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function nextUtcDay(value: Date) {
  const date = utcDayStart(value);
  date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

function csvEscape(value: unknown) {
  const raw = value === null || value === undefined ? '' : String(value);
  const str = typeof value === 'string' && /^[\t\r ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${str.replace(/"/g, '""')}"`;
}

function withSyncStatus(metadata: Record<string, any> | null | undefined, syncStatus: 'synced' | 'failed' | 'needs_review' | 'voided' | 'reversed') {
  return { ...(metadata || {}), syncStatus };
}

function isReconciled(tx: Record<string, any> | null | undefined) {
  return Boolean(tx && (tx.status === 'RECONCILED' || tx.isReconciled));
}

function isUniqueConstraintError(error: unknown) {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2002');
}

function isTransactionWriteConflict(error: unknown) {
  return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
}

function comparableValue(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === 'object' && typeof (value as any).toFixed === 'function') return (value as any).toFixed();
  return value;
}

function jsonComparable(value: unknown): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(jsonComparable).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, nested]) => `${JSON.stringify(key)}:${jsonComparable(nested)}`)
    .join(',')}}`;
}

function transactionDataMatches(existing: Record<string, any>, data: Record<string, any>) {
  const fields = [
    'transactionNumber', 'accountId', 'categoryId', 'vendorId', 'type', 'sourceType', 'sourceId',
    'description', 'currency', 'paymentMethod', 'reference', 'clientId', 'projectId', 'invoiceId',
    'expenseId', 'fileId', 'status', 'isReconciled', 'reconciledAt',
  ];
  for (const field of fields) {
    if (data[field] === undefined) continue;
    if (field === 'status' && existing.status === 'RECONCILED' && data.status === 'POSTED') continue;
    if (comparableValue(existing[field]) !== comparableValue(data[field])) return false;
  }
  if (data.amount !== undefined && !ledgerMoney(existing.amount).equals(ledgerMoney(data.amount))) return false;
  if (data.transactionDate !== undefined && toDate(existing.transactionDate).getTime() !== toDate(data.transactionDate).getTime()) return false;
  if (data.metadata !== undefined && jsonComparable(existing.metadata) !== jsonComparable(data.metadata)) return false;
  return true;
}

function reconciledSourceIdentityMatches(existing: Record<string, any>, data: Record<string, any>) {
  const fields = [
    'accountId', 'categoryId', 'vendorId', 'type', 'sourceType', 'sourceId', 'currency',
    'paymentMethod', 'reference', 'clientId', 'projectId', 'invoiceId', 'expenseId', 'fileId',
  ];
  if (fields.some((field) => data[field] !== undefined && existing[field] !== undefined && comparableValue(existing[field]) !== comparableValue(data[field]))) return false;
  return existing.transactionDate === undefined
    || toDate(existing.transactionDate).getTime() === toDate(data.transactionDate).getTime();
}

export class BookkeepingService {
  async setup(tenantId: string, actorUserId?: string) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const currency = String((tenant?.settings as any)?.currency || 'CAD').toUpperCase();

    for (const [name, code, type, subtype, isBankAccount] of DEFAULT_ACCOUNTS) {
      const existing = await db().bookkeepingAccount.findFirst({ where: { tenantId, name } });
      if (!existing) {
        await db().bookkeepingAccount.create({
          data: {
            tenantId,
            name,
            code,
            type,
            subtype,
            currency,
            isBankAccount,
            isSystem: true,
            openingBalance: 0,
            currentBalance: 0,
          },
        });
      }
    }

    for (const [name, type, color] of DEFAULT_CATEGORIES) {
      const existing = await db().bookkeepingCategory.findFirst({ where: { tenantId, name } });
      if (!existing) {
        const account = await db().bookkeepingAccount.findFirst({ where: { tenantId, name: DEFAULT_CATEGORY_ACCOUNT_NAMES[name] || name } });
        await db().bookkeepingCategory.create({ data: { tenantId, name, type, color, accountId: account?.id, isSystem: true } });
      }
    }

    const [accounts, categories] = await Promise.all([
      db().bookkeepingAccount.count({ where: { tenantId } }),
      db().bookkeepingCategory.count({ where: { tenantId } }),
    ]);
    activityLogger.log({ tenantId, entityType: 'Bookkeeping', entityId: tenantId, action: 'CREATE', module: 'bookkeeping', description: 'Initialized bookkeeping defaults', userId: actorUserId });
    return { accounts, categories };
  }

  async sync(tenantId: string, actorUserId?: string) {
    await this.setup(tenantId, actorUserId);
    const payments = await db().invoicePayment.findMany({ where: { tenantId }, include: { invoice: true } });
    const expenses = await db().expense.findMany({ where: { tenantId } });
    let paymentCount = 0;
    let expenseCount = 0;
    for (const payment of payments) {
      await this.syncInvoicePayment(tenantId, payment.id);
      paymentCount += 1;
    }
    for (const expense of expenses) {
      await this.syncExpense(tenantId, expense.id);
      expenseCount += 1;
    }
    activityLogger.log({ tenantId, entityType: 'Bookkeeping', entityId: tenantId, action: 'UPDATE', module: 'bookkeeping', description: `Synced ${paymentCount} payments and ${expenseCount} expenses`, userId: actorUserId });
    return { payments: paymentCount, expenses: expenseCount };
  }

  async listAccounts(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingAccount', tenantId, query, ['name', 'code', 'subtype', 'institutionName']);
  }

  async createAccount(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const openingBalance = ledgerMoney(data.openingBalance ?? 0);
    if (!openingBalance.isZero() && (!data.openingBalanceDate || !['ASSET', 'LIABILITY'].includes(data.type))) {
      throw new BadRequestError('A nonzero asset or liability opening balance needs an effective date', ErrorCodes.INVALID_INPUT);
    }
    if (data.openingBalanceDate && !importTransactionDate.safeParse(data.openingBalanceDate).success) {
      throw new BadRequestError('Opening balance effective date is invalid', ErrorCodes.INVALID_INPUT);
    }
    const openingDate = data.openingBalanceDate ? toDate(data.openingBalanceDate) : null;
    const { openingBalanceDate: _openingBalanceDate, ...accountData } = data;
    const created = await this.withLedgerTransaction(undefined, async (database) => {
      const account = await database.bookkeepingAccount.create({
        data: { ...accountData, tenantId, openingBalance: openingBalance.toFixed(2), currentBalance: '0.00' },
      });
      if (openingBalance.isZero()) return account;
      const currency = String(account.currency || 'CAD').toUpperCase();
      const equity = await database.bookkeepingAccount.upsert({
        where: { tenantId_name: { tenantId, name: `Opening Balance Equity (${currency})` } },
        create: {
          tenantId, name: `Opening Balance Equity (${currency})`, type: 'EQUITY', currency,
          isSystem: true, openingBalance: '0.00', currentBalance: '0.00',
        },
        update: {},
      });
      if (!equity.isActive || equity.type !== 'EQUITY' || String(equity.currency || 'CAD').toUpperCase() !== currency) {
        throw new BadRequestError('Opening balance equity account is misconfigured', ErrorCodes.INVALID_INPUT);
      }
      const debitToAccount = (account.type === 'ASSET') === openingBalance.greaterThan(0);
      const amount = openingBalance.abs().toFixed(2);
      const entry = await database.bookkeepingJournalEntry.create({
        data: {
          tenantId,
          entryNumber: `AJ-${randomUUID()}`,
          description: `Opening balance for ${account.name}`,
          entryDate: openingDate,
          sourceType: OPENING_JOURNAL_SOURCE,
          sourceId: account.id,
          status: 'POSTED',
          postedAt: new Date(),
          createdById: actorUserId || null,
          lines: { create: [
            { tenantId, accountId: account.id, debit: debitToAccount ? amount : '0.00', credit: debitToAccount ? '0.00' : amount },
            { tenantId, accountId: equity.id, debit: debitToAccount ? '0.00' : amount, credit: debitToAccount ? amount : '0.00' },
          ] },
        },
        include: { lines: true },
      });
      this.assertBalanced(entry.lines);
      await this.applyJournal(entry, 1, database);
      return database.bookkeepingAccount.findFirst({ where: { id: account.id, tenantId } });
    });
    activityLogger.log({ tenantId, entityType: 'BookkeepingAccount', entityId: created.id, action: 'CREATE', module: 'bookkeeping', description: `Created bookkeeping account "${created.name}"`, userId: actorUserId });
    return created;
  }

  async getAccount(id: string, tenantId: string) {
    const record = await bookkeepingRepository.findById('bookkeepingAccount', id, tenantId);
    if (!record) throw new NotFoundError('Bookkeeping account not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return record;
  }

  async updateAccount(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const allowed = ['name', 'code', 'type', 'subtype', 'currency', 'openingBalance', 'institutionName', 'accountNumberLast4', 'isBankAccount', 'isActive'];
    const changes = Object.fromEntries(allowed.filter((field) => data[field] !== undefined).map((field) => [field, data[field]]));
    const updated = await this.withLedgerTransaction(undefined, async (database) => {
      const existing = await database.bookkeepingAccount.findFirst({ where: { id, tenantId } });
      if (!existing) throw new NotFoundError('Bookkeeping account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const classificationChanged = (changes.type !== undefined && changes.type !== existing.type)
        || (changes.currency !== undefined && changes.currency !== existing.currency)
        || (changes.isBankAccount !== undefined && changes.isBankAccount !== existing.isBankAccount);
      if (classificationChanged) {
        const [transactionCount, journalLineCount, transferCount] = await Promise.all([
          database.bookkeepingTransaction.count({ where: { tenantId, accountId: id } }),
          database.bookkeepingJournalLine.count({ where: { tenantId, accountId: id } }),
          database.bookkeepingTransfer.count({ where: { tenantId, OR: [{ fromAccountId: id }, { toAccountId: id }] } }),
        ]);
        if (transactionCount || journalLineCount || transferCount || toNumber(existing.openingBalance) !== 0 || toNumber(existing.currentBalance) !== 0) {
          throw new BadRequestError('Account type, currency, and cash classification cannot change after financial activity', ErrorCodes.INVALID_INPUT);
        }
      }
      if (changes.openingBalance !== undefined) {
        const nextOpening = ledgerMoney(changes.openingBalance);
        if (!nextOpening.equals(ledgerMoney(existing.openingBalance))) {
          throw new BadRequestError('Opening balances cannot be edited; post a dated adjusting journal', ErrorCodes.INVALID_INPUT);
        }
        changes.openingBalance = nextOpening.toFixed(2);
      }
      const claim = await database.bookkeepingAccount.updateMany({
        where: { id, tenantId, openingBalance: existing.openingBalance },
        data: changes,
      });
      if (claim.count !== 1) throw new ConflictError('Account changed while updating its opening balance');
      return database.bookkeepingAccount.findFirst({ where: { id, tenantId } });
    });
    activityLogger.log({ tenantId, entityType: 'BookkeepingAccount', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated bookkeeping account', userId: actorUserId });
    return updated;
  }

  async deleteAccount(id: string, tenantId: string, actorUserId?: string) {
    const account = await this.getAccount(id, tenantId);
    const txCount = await db().bookkeepingTransaction.count({ where: { tenantId, accountId: id } });
    const lineCount = await db().bookkeepingJournalLine.count({ where: { tenantId, accountId: id } });
    if (account.isSystem && (txCount > 0 || lineCount > 0)) throw new BadRequestError('System accounts with activity cannot be deleted', ErrorCodes.INVALID_INPUT);
    const result = await bookkeepingRepository.deactivate('bookkeepingAccount', id, tenantId);
    activityLogger.log({ tenantId, entityType: 'BookkeepingAccount', entityId: id, action: 'DELETE', module: 'bookkeeping', description: 'Deactivated bookkeeping account', userId: actorUserId });
    return result;
  }

  async listCategories(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingCategory', tenantId, query, ['name']);
  }

  async createCategory(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    if (data.accountId) await this.getAccount(data.accountId, tenantId);
    const created = await bookkeepingRepository.create('bookkeepingCategory', { tenantId, ...data });
    activityLogger.log({ tenantId, entityType: 'BookkeepingCategory', entityId: created.id, action: 'CREATE', module: 'bookkeeping', description: `Created category "${created.name}"`, userId: actorUserId });
    return created;
  }

  async updateCategory(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const existing = await bookkeepingRepository.findById('bookkeepingCategory', id, tenantId);
    if (!existing) throw new NotFoundError('Bookkeeping category not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (data.accountId) await this.getAccount(data.accountId, tenantId);
    const updated = await bookkeepingRepository.update('bookkeepingCategory', id, tenantId, data);
    activityLogger.log({ tenantId, entityType: 'BookkeepingCategory', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated category', userId: actorUserId });
    return updated;
  }

  async deleteCategory(id: string, tenantId: string) {
    const existing = await bookkeepingRepository.findById('bookkeepingCategory', id, tenantId);
    if (!existing) throw new NotFoundError('Bookkeeping category not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return bookkeepingRepository.deactivate('bookkeepingCategory', id, tenantId);
  }

  async listVendors(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingVendor', tenantId, query, ['name', 'email', 'phone', 'website']);
  }

  async createVendor(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const created = await bookkeepingRepository.create('bookkeepingVendor', { tenantId, ...data });
    activityLogger.log({ tenantId, entityType: 'BookkeepingVendor', entityId: created.id, action: 'CREATE', module: 'bookkeeping', description: `Created vendor "${created.name}"`, userId: actorUserId });
    return created;
  }

  async getVendor(id: string, tenantId: string) {
    const vendor = await bookkeepingRepository.findById('bookkeepingVendor', id, tenantId);
    if (!vendor) throw new NotFoundError('Vendor not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return vendor;
  }

  async updateVendor(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    await this.getVendor(id, tenantId);
    const updated = await bookkeepingRepository.update('bookkeepingVendor', id, tenantId, data);
    activityLogger.log({ tenantId, entityType: 'BookkeepingVendor', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated vendor', userId: actorUserId });
    return updated;
  }

  async deleteVendor(id: string, tenantId: string, actorUserId?: string) {
    await this.getVendor(id, tenantId);
    const deleted = await bookkeepingRepository.deactivate('bookkeepingVendor', id, tenantId);
    activityLogger.log({ tenantId, entityType: 'BookkeepingVendor', entityId: id, action: 'DELETE', module: 'bookkeeping', description: 'Deactivated vendor', userId: actorUserId });
    return deleted;
  }

  async listTransactions(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingTransaction', tenantId, query, ['transactionNumber', 'description', 'reference']);
  }

  async getTransaction(id: string, tenantId: string) {
    const record = await bookkeepingRepository.findById('bookkeepingTransaction', id, tenantId);
    if (!record) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return record;
  }

  private async validateTransactionLinks(tenantId: string, data: Record<string, any>, client?: Prisma.TransactionClient) {
    const database = db(client);
    if (data.accountId) {
      const account = await database.bookkeepingAccount.findFirst({ where: { id: data.accountId, tenantId } });
      if (!account) throw new BadRequestError('Account does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.categoryId) {
      const category = await database.bookkeepingCategory.findFirst({ where: { id: data.categoryId, tenantId } });
      if (!category) throw new BadRequestError('Category does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.vendorId) {
      const vendor = await database.bookkeepingVendor.findFirst({ where: { id: data.vendorId, tenantId } });
      if (!vendor) throw new BadRequestError('Vendor does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.fileId) {
      const file = await database.file.findFirst({ where: { id: data.fileId, tenantId, deletedAt: null } });
      if (!file) throw new BadRequestError('Receipt file does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.invoiceId) {
      const invoice = await database.invoice.findFirst({ where: { id: data.invoiceId, tenantId } });
      if (!invoice) throw new BadRequestError('Invoice does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.paymentId || data.sourceType === 'INVOICE_PAYMENT') {
      const paymentId = data.paymentId || data.sourceId;
      if (paymentId) {
        const payment = await database.invoicePayment.findFirst({ where: { id: paymentId, tenantId } });
        if (!payment) throw new BadRequestError('Invoice payment does not belong to this tenant', ErrorCodes.INVALID_INPUT);
      }
    }
    if (data.expenseId) {
      const expense = await database.expense.findFirst({ where: { id: data.expenseId, tenantId } });
      if (!expense) throw new BadRequestError('Expense does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.sourceType === 'EXPENSE' && data.sourceId && data.sourceId !== data.expenseId) {
      const expense = await database.expense.findFirst({ where: { id: data.sourceId, tenantId } });
      if (!expense) throw new BadRequestError('Expense does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.clientId) {
      const linkedClient = await database.client.findFirst({ where: { id: data.clientId, tenantId } });
      if (!linkedClient) throw new BadRequestError('Client does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.companyId) {
      const company = await database.client.findFirst({ where: { id: data.companyId, tenantId } });
      if (!company) throw new BadRequestError('Company/account does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.contactId) {
      const contact = await database.contact.findFirst({ where: { id: data.contactId, tenantId } });
      if (!contact) throw new BadRequestError('Contact does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
    if (data.projectId) {
      const project = await database.project.findFirst({ where: { id: data.projectId, tenantId } });
      if (!project) throw new BadRequestError('Deal/project does not belong to this tenant', ErrorCodes.INVALID_INPUT);
    }
  }

  private async withLedgerTransaction<T>(client: Prisma.TransactionClient | undefined, work: (database: any) => Promise<T>): Promise<T> {
    if (client) return work(client);
    const transaction = (prisma as any).$transaction;
    if (typeof transaction !== 'function') return work(db());
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await transaction.call(prisma, work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        if (!isTransactionWriteConflict(error) || attempt === maxAttempts) throw error;
      }
    }
    throw new Error('Unable to complete bookkeeping transaction');
  }

  async createTransaction(tenantId: string, data: Record<string, any>, actorUserId?: string, client?: Prisma.TransactionClient) {
    const amount = ledgerMoneyString(data.amount, true);
    const sourceType = data.sourceType || 'MANUAL';
    const sourceId = data.sourceId || null;
    if (sourceType === 'MANUAL' && data.type === 'ADJUSTMENT') {
      throw new BadRequestError('Use a balanced journal entry for manual adjustments', ErrorCodes.INVALID_INPUT);
    }
    let created = false;

    const execute = async (database: any) => {
      created = false;
      await this.validateTransactionLinks(tenantId, data, database);
      if (sourceType && sourceId && data.skipSourceIdempotency !== true) {
        const existing = await database.bookkeepingTransaction.findFirst({ where: { tenantId, sourceType, sourceId } });
        if (existing) {
          if (!transactionDataMatches(existing, { ...data, amount, sourceType, sourceId })) {
            throw new ConflictError('Bookkeeping source already has a different transaction');
          }
          return existing;
        }
      }
      if (data.type === 'TRANSFER' && !['IN', 'OUT'].includes(data.metadata?.transferDirection)) {
        throw new BadRequestError('Imported transfers require an IN or OUT direction', ErrorCodes.INVALID_INPUT);
      }

      const transactionNumber = data.transactionNumber || await this.nextNumber(tenantId, 'BT', database);
      let record = await database.bookkeepingTransaction.create({
        data: {
          tenantId,
          transactionNumber,
          type: data.type,
          sourceType,
          sourceId,
          description: data.description,
          amount,
          currency: data.currency || 'CAD',
          transactionDate: toDate(data.transactionDate),
          paymentMethod: data.paymentMethod || null,
          reference: data.reference || null,
          status: data.status || 'POSTED',
          accountId: data.accountId || null,
          categoryId: data.categoryId || null,
          vendorId: data.vendorId || null,
          clientId: data.clientId || null,
          projectId: data.projectId || null,
          invoiceId: data.invoiceId || null,
          expenseId: data.expenseId || null,
          fileId: data.fileId || null,
          metadata: data.metadata || {},
          createdById: actorUserId || null,
        },
      });
      if (record.status === 'POSTED') {
        const requireJournal = requiresBalancedJournal(sourceType, record.type) || data.requireJournal === true;
        if (requireJournal && !record.accountId) {
          throw new BadRequestError('A posted source needs a mapped cash account and balanced journal', ErrorCodes.INVALID_INPUT);
        }
        if (record.accountId) record = await this.postTransactionBalance(record, database, requireJournal);
      }
      created = true;
      return record;
    };

    let record: any;
    try {
      record = await this.withLedgerTransaction(client, execute);
    } catch (error) {
      if (client || !sourceId || !isUniqueConstraintError(error)) throw error;
      record = await db().bookkeepingTransaction.findFirst({ where: { tenantId, sourceType, sourceId } });
      if (!record) throw error;
      if (!transactionDataMatches(record, { ...data, amount, sourceType, sourceId })) {
        throw new ConflictError('Bookkeeping source already has a different transaction');
      }
    }

    if (created && !client) {
      activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: record.id, action: 'CREATE', module: 'bookkeeping', description: `Posted ${record.type.toLowerCase()} transaction "${record.description}"`, userId: actorUserId, metadata: { amount } });
    }
    return record;
  }

  async updateTransaction(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string, client?: Prisma.TransactionClient) {
    let changed = false;
    const updated = await this.withLedgerTransaction(client, async (database) => {
      changed = false;
      const existing = await database.bookkeepingTransaction.findFirst({ where: { id, tenantId } });
      if (!existing) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (existing.type === 'TRANSFER' && existing.sourceType === 'TRANSFER') {
        throw new BadRequestError('Transfer ledger legs cannot be edited individually', ErrorCodes.INVALID_INPUT);
      }
      if (existing.status === 'VOID') throw new BadRequestError('Void transactions cannot be edited', ErrorCodes.INVALID_INPUT);
      if (isReconciled(existing)) throw new BadRequestError('Unreconcile this transaction before editing or voiding it.', ErrorCodes.INVALID_INPUT);
      await this.validateTransactionLinks(tenantId, data, database);
      if (transactionDataMatches(existing, data)) return existing;
      const wasJournaled = Boolean(existing.journalEntryId);
      const wasPosted = existing.status === 'POSTED';
      const originalType = existing.type;
      const originalSourceType = existing.sourceType;

      const updateData = {
        transactionNumber: data.transactionNumber,
        accountId: data.accountId,
        categoryId: data.categoryId,
        vendorId: data.vendorId,
        type: data.type,
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        description: data.description,
        amount: data.amount !== undefined ? ledgerMoneyString(data.amount, true) : undefined,
        currency: data.currency,
        transactionDate: data.transactionDate ? toDate(data.transactionDate) : undefined,
        paymentMethod: data.paymentMethod,
        reference: data.reference,
        clientId: data.clientId,
        projectId: data.projectId,
        invoiceId: data.invoiceId,
        expenseId: data.expenseId,
        fileId: data.fileId,
        status: data.status,
        isReconciled: data.isReconciled,
        reconciledAt: data.reconciledAt,
        metadata: data.metadata,
        journalEntryId: wasJournaled ? null : undefined,
      };
      if (existing.status === 'POSTED' && existing.accountId) await this.reverseTransactionBalance(existing, database);
      const next = await database.bookkeepingTransaction.update({ where: { id }, data: updateData });
      if (next.type === 'TRANSFER' && next.sourceType !== 'TRANSFER'
        && !['IN', 'OUT'].includes(next.metadata?.transferDirection)
        && (existing.type !== 'TRANSFER' || existing.metadata?.transferDirection)) {
        throw new BadRequestError('Transfer direction is required', ErrorCodes.INVALID_INPUT);
      }
      const requireJournal = wasJournaled || (requiresBalancedJournal(next.sourceType, next.type)
        && (!wasPosted || originalType !== next.type || originalSourceType !== next.sourceType));
      if (next.status === 'POSTED' && !next.accountId
        && requireJournal) {
        throw new BadRequestError('A balanced posting requires its cash account', ErrorCodes.INVALID_INPUT);
      }
      let posted = next;
      if (next.status === 'POSTED' && next.accountId) {
        if (requireJournal) {
          posted = await this.postTransactionBalance(next, database, true);
        }
        else await this.applyTransactionBalance(next, 1, database);
      }
      changed = true;
      return posted;
    });
    if (changed && !client) activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated bookkeeping transaction', userId: actorUserId });
    return updated;
  }

  async voidTransaction(id: string, tenantId: string, actorUserId?: string, client?: Prisma.TransactionClient) {
    let changed = false;
    const updated = await this.withLedgerTransaction(client, async (database) => {
      changed = false;
      const existing = await database.bookkeepingTransaction.findFirst({ where: { id, tenantId } });
      if (!existing) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (existing.type === 'TRANSFER' && existing.sourceType === 'TRANSFER') {
        throw new BadRequestError('Transfer ledger legs cannot be voided individually', ErrorCodes.INVALID_INPUT);
      }
      if (isReconciled(existing)) throw new BadRequestError('Unreconcile this transaction before editing or voiding it.', ErrorCodes.INVALID_INPUT);
      if (existing.status === 'VOID') return existing;
      if (existing.status === 'POSTED' && existing.accountId) await this.reverseTransactionBalance(existing, database);
      changed = true;
      return database.bookkeepingTransaction.update({ where: { id }, data: { status: 'VOID', isReconciled: false, journalEntryId: existing.journalEntryId ? null : undefined, metadata: withSyncStatus(existing.metadata, 'voided') } });
    });
    if (changed && !client) activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: id, action: 'STATUS_CHANGE', module: 'bookkeeping', description: 'Voided bookkeeping transaction', userId: actorUserId });
    return updated;
  }

  async voidSourceTransaction(tenantId: string, sourceType: string, sourceId: string, actorUserId?: string, client?: Prisma.TransactionClient) {
    const existing = await db(client).bookkeepingTransaction.findFirst({ where: { tenantId, sourceType, sourceId } });
    if (!existing) return null;
    if (isReconciled(existing)) {
      if (sourceType === 'INVOICE_PAYMENT') {
        return this.syncPaymentReversalTarget(tenantId, existing, existing.amount, 'VOIDED', actorUserId, client);
      }
      return this.syncSourceCorrectionTarget(tenantId, existing, 0, 'VOIDED', actorUserId, client);
    }
    if (sourceType === 'INVOICE_PAYMENT') {
      await this.syncPaymentReversalTarget(tenantId, existing, 0, 'REFUND_REDUCED', actorUserId, client);
    } else if (sourceType === 'EXPENSE') {
      await this.syncSourceCorrectionTarget(tenantId, existing, existing.amount, 'EXPENSE_REDUCED', actorUserId, client);
    }
    return this.voidTransaction(existing.id, tenantId, actorUserId, client);
  }

  private async reverseOrVoidSourceTransaction(tenantId: string, sourceType: string, sourceId: string, amount: unknown, reason: string, actorUserId?: string, client?: Prisma.TransactionClient) {
    const existing = await db(client).bookkeepingTransaction.findFirst({ where: { tenantId, sourceType, sourceId } });
    if (!existing) return null;
    if (isReconciled(existing)) {
      return this.syncPaymentReversalTarget(tenantId, existing, amount, reason, actorUserId, client);
    }
    await this.syncPaymentReversalTarget(tenantId, existing, 0, 'REFUND_REDUCED', actorUserId, client);
    return this.voidTransaction(existing.id, tenantId, actorUserId, client);
  }

  private async syncPaymentReversalTarget(
    tenantId: string,
    original: Record<string, any>,
    targetAmount: unknown,
    reason: string,
    actorUserId?: string,
    client?: Prisma.TransactionClient,
    effectiveDate?: Date,
  ) {
    const target = ledgerMoney(targetAmount);
    if (target.lessThan(0) || target.greaterThan(ledgerMoney(original.amount, true))) {
      throw new BadRequestError('Payment reversal cannot exceed the original receipt', ErrorCodes.INVALID_INPUT);
    }
    const sourcePrefix = `${original.sourceId}:`;
    const corrections = await db(client).bookkeepingTransaction.findMany({
      where: {
        tenantId,
        sourceType: 'INVOICE_PAYMENT_REVERSAL',
        sourceId: { startsWith: sourcePrefix },
      },
      orderBy: { createdAt: 'asc' },
    });
    const current = corrections.reduce((sum: Prisma.Decimal, correction: any) => {
      if (correction.status === 'VOID') return sum;
      return sum.plus(correction.type === 'REFUND' ? ledgerMoney(correction.amount) : correction.type === 'INCOME' ? ledgerMoney(correction.amount).negated() : 0);
    }, ledgerMoney(0));
    const delta = target.minus(current);
    if (delta.isZero()) return corrections[corrections.length - 1] || original;

    const correctionReason = delta.greaterThan(0) ? reason : 'REFUND_REDUCED';
    const amount = delta.abs().toFixed(2);
    const baseSourceId = `${original.sourceId}:${correctionReason}:${amount}`;
    const sameKey = await db(client).bookkeepingTransaction.findFirst({
      where: { tenantId, sourceType: 'INVOICE_PAYMENT_REVERSAL', sourceId: baseSourceId },
    });
    const sourceId = sameKey
      ? `${baseSourceId}:v${corrections.length + 1}`
      : baseSourceId;

    return this.createTransaction(tenantId, {
      accountId: original.accountId || null,
      categoryId: original.categoryId || null,
      type: delta.greaterThan(0) ? 'REFUND' : 'INCOME',
      sourceType: 'INVOICE_PAYMENT_REVERSAL',
      sourceId,
      description: `Payment ${correctionReason.toLowerCase().replace(/_/g, ' ')} for ${original.description || original.sourceId}`,
      amount,
      currency: original.currency || 'CAD',
      transactionDate: effectiveDate || new Date(),
      paymentMethod: original.paymentMethod || null,
      reference: original.reference || null,
      clientId: original.clientId || null,
      projectId: original.projectId || null,
      invoiceId: original.invoiceId || null,
      status: 'POSTED',
      metadata: withSyncStatus({
        originalTransactionId: original.id,
        originalSourceType: original.sourceType,
        originalSourceId: original.sourceId,
        reason: correctionReason,
        previousReversalAmount: current.toFixed(2),
        targetReversalAmount: target.toFixed(2),
      }, 'reversed'),
      requireJournal: Boolean(original.journalEntryId),
      skipSourceIdempotency: true,
    }, actorUserId, client);
  }

  private async syncSourceCorrectionTarget(
    tenantId: string,
    original: Record<string, any>,
    targetAmount: unknown,
    reason: string,
    actorUserId?: string,
    client?: Prisma.TransactionClient,
  ) {
    const sourceType = `${original.sourceType || 'SOURCE'}_REVERSAL`;
    const sourcePrefix = `${original.sourceId || original.id}:`;
    const corrections = await db(client).bookkeepingTransaction.findMany({
      where: { tenantId, sourceType, sourceId: { startsWith: sourcePrefix } },
      orderBy: { createdAt: 'asc' },
    });
    const originalImpact = original.status === 'VOID' ? ledgerMoney(0) : ledgerMoney(original.amount);
    const current = corrections.reduce((sum: Prisma.Decimal, correction: any) => {
      if (correction.status === 'VOID') return sum;
      if (correction.type === 'EXPENSE') return sum.plus(ledgerMoney(correction.amount));
      if (correction.type === 'ADJUSTMENT') return sum.minus(ledgerMoney(correction.amount));
      return sum;
    }, originalImpact);
    const target = ledgerMoney(targetAmount);
    if (target.lessThan(0)) throw new BadRequestError('Expense correction cannot be negative', ErrorCodes.INVALID_INPUT);
    const delta = target.minus(current);
    if (delta.isZero()) return corrections[corrections.length - 1] || original;

    const correctionReason = delta.greaterThan(0) ? 'EXPENSE_INCREASED' : target.isZero() ? reason : 'EXPENSE_REDUCED';
    const amount = delta.abs().toFixed(2);
    const baseSourceId = `${original.sourceId || original.id}:${correctionReason}:${amount}`;
    const sameKey = await db(client).bookkeepingTransaction.findFirst({ where: { tenantId, sourceType, sourceId: baseSourceId } });
    const sourceId = sameKey
      ? `${baseSourceId}:v${corrections.length + 1}`
      : baseSourceId;
    const type = delta.greaterThan(0) ? 'EXPENSE' : 'ADJUSTMENT';
    return this.createTransaction(tenantId, {
      accountId: original.accountId || null,
      categoryId: original.categoryId || null,
      vendorId: original.vendorId || null,
      type,
      sourceType,
      sourceId,
      description: `Expense ${correctionReason.toLowerCase().replace(/_/g, ' ')} correction for ${original.description || original.sourceId || original.id}`,
      amount,
      currency: original.currency || 'CAD',
      transactionDate: new Date(),
      paymentMethod: original.paymentMethod || null,
      reference: original.reference || null,
      clientId: original.clientId || null,
      projectId: original.projectId || null,
      invoiceId: original.invoiceId || null,
      expenseId: target.isZero() ? null : (original.expenseId || null),
      fileId: original.fileId || null,
      status: 'POSTED',
      metadata: withSyncStatus({
        originalTransactionId: original.id,
        originalSourceType: original.sourceType,
        originalSourceId: original.sourceId,
        reason: correctionReason,
        previousEffectiveAmount: current.toFixed(2),
        targetEffectiveAmount: target.toFixed(2),
      }, 'reversed'),
      requireJournal: Boolean(original.journalEntryId),
      skipSourceIdempotency: true,
    }, actorUserId, client);
  }

  async attachReceipt(id: string, tenantId: string, fileId: string, actorUserId?: string) {
    await this.validateTransactionLinks(tenantId, { fileId });
    const updated = await this.updateTransaction(id, tenantId, { fileId }, actorUserId);
    activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Attached receipt to transaction', userId: actorUserId, metadata: { fileId } });
    return updated;
  }

  async reconcileTransaction(id: string, tenantId: string, actorUserId?: string) {
    const existing = await this.getTransaction(id, tenantId);
    if (isReconciled(existing)) return existing;
    if (existing.status !== 'POSTED') throw new BadRequestError('Only posted transactions can be reconciled', ErrorCodes.INVALID_INPUT);
    throw new BadRequestError('Complete a balanced statement reconciliation to reconcile transactions', ErrorCodes.INVALID_INPUT);
  }

  async unreconcileTransaction(id: string, tenantId: string) {
    const existing = await this.getTransaction(id, tenantId);
    if (existing.status === 'POSTED' && !existing.isReconciled) return existing;
    if (existing.status !== 'RECONCILED' || !existing.isReconciled) {
      throw new BadRequestError('Only reconciled transactions can be unreconciled', ErrorCodes.INVALID_INPUT);
    }
    const closed = await db().bookkeepingReconciliation.findFirst({
      where: { tenantId, accountId: existing.accountId, status: 'RECONCILED', statementDate: { gte: existing.transactionDate } },
      select: { id: true },
    });
    if (closed) throw new BadRequestError('A completed statement period cannot be unreconciled transaction by transaction', ErrorCodes.INVALID_INPUT);
    const result = await db().bookkeepingTransaction.updateMany({
      where: { id, tenantId, status: 'RECONCILED', isReconciled: true },
      data: { status: 'POSTED', isReconciled: false, reconciledAt: null },
    });
    if (result.count !== 1) throw new ConflictError('Transaction changed while unreconciling');
    return this.getTransaction(id, tenantId);
  }

  private async applyTransactionBalance(tx: Record<string, any>, direction: 1 | -1, client?: Prisma.TransactionClient) {
    if (!tx.tenantId) throw new BadRequestError('Transaction is missing its tenant', ErrorCodes.INVALID_INPUT);
    await this.assertPostingPeriodOpen(tx.tenantId, tx.accountId, tx.transactionDate, db(client));
    const transferDirection = tx.metadata?.transferDirection;
    // Historical imported transfers had no direction and increased their account.
    // Keep that reversal behavior; new imports must carry an explicit direction.
    const amount = ledgerMoney(tx.amount, true);
    const impact = tx.type === 'TRANSFER'
      ? amount.times(transferDirection === 'OUT' ? -1 : 1)
      : amount.times(Math.sign(this.cashInImpact(tx) - this.cashOutImpact(tx)));
    if (impact.isZero()) throw new BadRequestError('This transaction type requires a balanced journal entry', ErrorCodes.INVALID_INPUT);
    const signedAmount = impact.times(direction);
    const changed = await db(client).bookkeepingAccount.updateMany({
      where: { id: tx.accountId, tenantId: tx.tenantId },
      data: { currentBalance: signedAmount.greaterThanOrEqualTo(0) ? { increment: signedAmount.toFixed(2) } : { decrement: signedAmount.abs().toFixed(2) } },
    });
    if (changed.count !== 1) throw new NotFoundError('Bookkeeping account not found for this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
  }

  private async assertPostingPeriodOpen(tenantId: string, accountId: string, postingDate: Date, database: any) {
    const closed = await database.bookkeepingReconciliation.findFirst({
      where: { tenantId, accountId, status: 'RECONCILED', statementDate: { gte: utcDayStart(postingDate) } },
      select: { id: true, status: true },
    });
    if (closed?.status === 'RECONCILED') {
      throw new BadRequestError('Posting date falls in a reconciled statement period', ErrorCodes.INVALID_INPUT);
    }
  }

  private async postTransactionBalance(tx: Record<string, any>, database: any, requireJournal = false) {
    if (tx.type === 'TRANSFER') return this.postImportedTransferBalance(tx, database);
    const category = tx.categoryId
      ? await database.bookkeepingCategory.findFirst({ where: { id: tx.categoryId, tenantId: tx.tenantId, isActive: true } })
      : null;
    const amount = ledgerMoney(tx.amount, true);
    const income = amount.times(Math.sign(this.incomeImpact(tx)));
    const expense = amount.times(Math.sign(this.expenseImpact(tx)));
    const cash = amount.times(Math.sign(this.cashInImpact(tx) - this.cashOutImpact(tx)));
    const mapped = Boolean(category?.accountId && !cash.isZero() && (income.isZero() !== expense.isZero()));
    if (!mapped) {
      if (requireJournal) throw new BadRequestError('A balanced posting requires a category mapped to an active income or expense account', ErrorCodes.INVALID_INPUT);
      await this.applyTransactionBalance(tx, 1, database);
      return tx;
    }
    const cashAccount = await database.bookkeepingAccount.findFirst({ where: { id: tx.accountId, tenantId: tx.tenantId, isActive: true } });
    const offsetAccount = await database.bookkeepingAccount.findFirst({ where: { id: category.accountId, tenantId: tx.tenantId, isActive: true } });
    const offsetType = !income.isZero() ? 'INCOME' : 'EXPENSE';
    const validFundingAccount = cashAccount?.type === 'ASSET'
      || (offsetType === 'EXPENSE' && cashAccount && isCreditCardLiability(cashAccount));
    if (!cashAccount || !offsetAccount || cashAccount.id === offsetAccount.id
      || !validFundingAccount || offsetAccount.type !== offsetType
      || (category.type && category.type !== offsetType)
      || String(cashAccount.currency || 'CAD').toUpperCase() !== String(tx.currency || 'CAD').toUpperCase()
      || String(offsetAccount.currency || 'CAD').toUpperCase() !== String(tx.currency || 'CAD').toUpperCase()
      || !income.minus(expense).equals(cash)) {
      throw new BadRequestError('Category account cannot produce a balanced posting in this currency', ErrorCodes.INVALID_INPUT);
    }
    return this.createLinkedJournal(tx, database, cashAccount, offsetAccount, cash);
  }

  private async postImportedTransferBalance(tx: Record<string, any>, database: any) {
    if (!['IN', 'OUT'].includes(tx.metadata?.transferDirection)) {
      throw new BadRequestError('Transfer direction is required', ErrorCodes.INVALID_INPUT);
    }
    const currency = String(tx.currency || 'CAD').toUpperCase();
    const cashAccount = await database.bookkeepingAccount.findFirst({ where: { id: tx.accountId, tenantId: tx.tenantId, isActive: true } });
    if (!cashAccount || cashAccount.type !== 'ASSET' || String(cashAccount.currency || 'CAD').toUpperCase() !== currency) {
      throw new BadRequestError('Transfer account must be an active asset in the transfer currency', ErrorCodes.INVALID_INPUT);
    }
    const name = `Transfer Clearing (${currency})`;
    const clearing = await database.bookkeepingAccount.upsert({
      where: { tenantId_name: { tenantId: tx.tenantId, name } },
      create: { tenantId: tx.tenantId, name, type: 'ASSET', currency, isSystem: true, isBankAccount: false, openingBalance: 0, currentBalance: 0 },
      update: {},
    });
    if (clearing.id === cashAccount.id || clearing.type !== 'ASSET' || clearing.isBankAccount
      || String(clearing.currency || 'CAD').toUpperCase() !== currency || !clearing.isActive) {
      throw new BadRequestError('Transfer clearing account is misconfigured', ErrorCodes.INVALID_INPUT);
    }
    const cash = ledgerMoney(tx.amount, true).times(tx.metadata?.transferDirection === 'IN' ? 1 : -1);
    return this.createLinkedJournal(tx, database, cashAccount, clearing, cash);
  }

  private async createLinkedJournal(tx: Record<string, any>, database: any, cashAccount: any, offsetAccount: any, cash: Prisma.Decimal) {
    const amount = cash.abs().toFixed(2);
    const lines = [
      { tenantId: tx.tenantId, accountId: cashAccount.id, debit: cash.greaterThan(0) ? amount : '0.00', credit: cash.lessThan(0) ? amount : '0.00' },
      { tenantId: tx.tenantId, accountId: offsetAccount.id, debit: cash.lessThan(0) ? amount : '0.00', credit: cash.greaterThan(0) ? amount : '0.00' },
    ];
    this.assertBalanced(lines);
    const entry = await database.bookkeepingJournalEntry.create({
      data: {
        tenantId: tx.tenantId,
        entryNumber: `AJ-${randomUUID()}`,
        description: tx.description,
        entryDate: tx.transactionDate,
        sourceType: TRANSACTION_JOURNAL_SOURCE,
        sourceId: tx.id,
        status: 'POSTED',
        postedAt: new Date(),
        createdById: tx.createdById || null,
        lines: { create: lines },
      },
      include: { lines: true },
    });
    await this.applyJournal(entry, 1, database);
    return database.bookkeepingTransaction.update({ where: { id: tx.id, tenantId: tx.tenantId }, data: { journalEntryId: entry.id } });
  }

  private async reverseTransactionBalance(tx: Record<string, any>, database: any) {
    if (!tx.journalEntryId) return this.applyTransactionBalance(tx, -1, database);
    const entry = await database.bookkeepingJournalEntry.findFirst({
      where: { id: tx.journalEntryId, tenantId: tx.tenantId, sourceType: TRANSACTION_JOURNAL_SOURCE, sourceId: tx.id },
      include: { lines: true },
    });
    if (!entry || entry.status !== 'POSTED') throw new ConflictError('Linked journal is missing or no longer posted');
    const claim = await database.bookkeepingJournalEntry.updateMany({
      where: { id: entry.id, tenantId: tx.tenantId, status: 'POSTED' }, data: { status: 'VOID' },
    });
    if (claim.count !== 1) throw new ConflictError('Linked journal changed while reversing');
    await this.applyJournal(entry, -1, database);
  }

  private historicalCashImpact(tx: Record<string, any>): Prisma.Decimal | null {
    const amount = ledgerMoney(tx.amount, true);
    if (tx.type === 'INCOME' || tx.type === 'CASHBACK' || tx.type === 'OWNER_CONTRIBUTION' || tx.type === 'LOAN_PRINCIPAL') return amount;
    if (['EXPENSE', 'PAYROLL', 'TAX_PAYMENT', 'OWNER_DRAW', 'LOAN_PAYMENT', 'CREDIT_CARD_PAYMENT'].includes(tx.type)) return amount.negated();
    if (tx.type === 'REFUND') return this.isIncomeRefund(tx) ? amount.negated() : amount;
    if (tx.type === 'ADJUSTMENT' && tx.metadata?.originalSourceType === 'EXPENSE') return amount;
    if (tx.type === 'TRANSFER' && tx.sourceType !== 'TRANSFER') return amount.times(tx.metadata?.transferDirection === 'OUT' ? -1 : 1);
    return null;
  }

  private matchesHistoricalJournal(record: Record<string, any>, offsetAccountId: string, lines: any[], tenantId: string) {
    if (lines.length !== 2 || !['INCOME', 'EXPENSE'].includes(record.type)) return false;
    try { this.assertBalanced(lines); } catch { return false; }
    const value = ledgerMoney(record.amount).toFixed(2);
    const expected = record.type === 'INCOME'
      ? [{ accountId: record.accountId, debit: value, credit: '0.00' }, { accountId: offsetAccountId, debit: '0.00', credit: value }]
      : [{ accountId: record.accountId, debit: '0.00', credit: value }, { accountId: offsetAccountId, debit: value, credit: '0.00' }];
    return new Set(lines.map((line) => line.accountId)).size === expected.length
      && lines.every((line) => {
        const match = expected.find((candidate) => candidate.accountId === line.accountId);
        return line.tenantId === tenantId && Boolean(match)
          && ledgerMoney(line.debit).toFixed(2) === match!.debit
          && ledgerMoney(line.credit).toFixed(2) === match!.credit;
      });
  }

  private async historicalAccountParity(tenantId: string, account: Record<string, any>, database: any) {
    const [transactions, journals] = await Promise.all([
      database.bookkeepingTransaction.findMany({
        where: { tenantId, accountId: account.id, status: { in: ['POSTED', 'RECONCILED'] } },
      }),
      database.bookkeepingJournalEntry.findMany({
        where: { tenantId, status: 'POSTED', lines: { some: { tenantId, accountId: account.id } } },
        include: { lines: true },
      }),
    ]);
    const opening = ledgerMoney(account.openingBalance);
    const openingJournals = journals.filter((entry: any) => entry.sourceType === OPENING_JOURNAL_SOURCE && entry.sourceId === account.id);
    if ((!opening.isZero() && openingJournals.length !== 1) || (opening.isZero() && openingJournals.length > 0)) {
      return { reason: 'UNDATED_OR_INCONSISTENT_OPENING', expected: null, openingDate: null };
    }
    if (openingJournals.length === 1) {
      const openingImpact = openingJournals[0].lines
        .filter((line: any) => line.accountId === account.id && line.tenantId === tenantId)
        .reduce((sum: Prisma.Decimal, line: any) => sum.plus(applyJournalAmount(account.type, ledgerMoney(line.debit), ledgerMoney(line.credit))), ledgerMoney(0));
      if (!openingImpact.equals(opening)) return { reason: 'INCONSISTENT_OPENING_JOURNAL', expected: null, openingDate: null };
    }
    let expected = openingJournals.length ? ledgerMoney(0) : opening;
    for (const entry of journals) {
      try { this.assertBalanced(entry.lines); } catch { return { reason: 'UNBALANCED_EXISTING_JOURNAL', expected: null, openingDate: null }; }
      for (const line of entry.lines) {
        if (line.accountId !== account.id || line.tenantId !== tenantId) continue;
        expected = expected.plus(applyJournalAmount(account.type, ledgerMoney(line.debit), ledgerMoney(line.credit)));
      }
    }
    for (const transaction of transactions) {
      if (transaction.journalEntryId) {
        if (!journals.some((entry: any) => entry.id === transaction.journalEntryId)) {
          return { reason: 'MISSING_LINKED_JOURNAL', expected: null, openingDate: null };
        }
        continue;
      }
      if (transaction.sourceType === 'TRANSFER' && transaction.type === 'TRANSFER') {
        const transferId = String(transaction.sourceId || '').replace(/:(in|out)$/, '');
        if (!journals.some((entry: any) => entry.sourceType === TRANSFER_JOURNAL_SOURCE && entry.sourceId === transferId)) {
          return { reason: 'UNVERIFIABLE_TRANSFER', expected: null, openingDate: null };
        }
        continue;
      }
      const impact = this.historicalCashImpact(transaction);
      if (!impact) return { reason: 'UNVERIFIABLE_ACTIVITY', expected: null, openingDate: null };
      expected = expected.plus(impact);
    }
    if (!expected.equals(ledgerMoney(account.currentBalance))) {
      return { reason: 'ACCOUNT_BALANCE_MISMATCH', expected: expected.toFixed(2), openingDate: openingJournals[0]?.entryDate?.toISOString() || null };
    }
    return { reason: null, expected: expected.toFixed(2), openingDate: openingJournals[0]?.entryDate?.toISOString() || null };
  }

  private async assessHistoricalTransaction(tenantId: string, transactionId: string, database: any): Promise<HistoricalBackfillAssessment> {
    const record = await database.bookkeepingTransaction.findFirst({ where: { id: transactionId, tenantId } });
    if (!record) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const amount = ledgerMoney(record.amount);
    const sourceHash = historicalSourceHash(record);
    const assessment: HistoricalBackfillAssessment = {
      transactionId, status: 'NEEDS_REVIEW', reasons: [], fingerprint: null,
      effectiveDate: toDate(record.transactionDate).toISOString(), amount: amount.toFixed(2),
      currency: String(record.currency || 'CAD').toUpperCase(), cashAccountId: record.accountId || null,
      offsetAccountId: null, proposedLines: [], cashBalance: null, offsetBalance: null, sourceHash,
    };
    if (record.journalEntryId) {
      assessment.status = record.metadata?.historicalBackfill?.status === 'APPLIED'
        && record.metadata.historicalBackfill.journalEntryId === record.journalEntryId ? 'ALREADY_APPLIED' : 'NEEDS_REVIEW';
      assessment.reasons.push(assessment.status === 'ALREADY_APPLIED' ? 'BACKFILL_ALREADY_APPLIED' : 'EXISTING_JOURNAL');
      return assessment;
    }
    if (record.type === 'TRANSFER' && record.sourceType === 'TRANSFER') {
      const transferId = String(record.sourceId || '').replace(/:(in|out)$/, '');
      const transferJournal = await database.bookkeepingJournalEntry.findFirst({
        where: { tenantId, sourceType: TRANSFER_JOURNAL_SOURCE, sourceId: transferId, status: 'POSTED' },
        select: { id: true },
      });
      if (transferJournal) assessment.status = 'ALREADY_BALANCED';
      assessment.reasons.push(transferJournal ? 'TRANSFER_JOURNAL_PRESENT' : 'MISSING_TRANSFER_JOURNAL');
      return assessment;
    }
    if (record.status !== 'POSTED' || isReconciled(record)) assessment.reasons.push('RECONCILED_OR_NOT_POSTED');
    if (!['INCOME', 'EXPENSE'].includes(record.type) || !amount.greaterThan(0)) assessment.reasons.push('AMBIGUOUS_TRANSACTION_TYPE');
    if (!record.accountId || !record.categoryId) assessment.reasons.push('MISSING_ACCOUNT_OR_CATEGORY');
    if (record.metadata?.historicalBackfill?.status === 'APPLIED') assessment.reasons.push('INCONSISTENT_BACKFILL_MARKER');
    const [cashAccount, category] = await Promise.all([
      record.accountId ? database.bookkeepingAccount.findFirst({ where: { id: record.accountId, tenantId } }) : null,
      record.categoryId ? database.bookkeepingCategory.findFirst({ where: { id: record.categoryId, tenantId } }) : null,
    ]);
    const offsetAccount = category?.accountId
      ? await database.bookkeepingAccount.findFirst({ where: { id: category.accountId, tenantId } }) : null;
    assessment.offsetAccountId = offsetAccount?.id || null;
    if (!cashAccount || !offsetAccount || !category?.isActive || !cashAccount.isActive || !offsetAccount.isActive
      || cashAccount.id === offsetAccount.id || cashAccount.type !== 'ASSET'
      || offsetAccount.type !== record.type || category.type !== record.type
      || String(cashAccount.currency || 'CAD').toUpperCase() !== assessment.currency
      || String(offsetAccount.currency || 'CAD').toUpperCase() !== assessment.currency) {
      assessment.reasons.push('INVALID_OR_CHANGED_CATEGORY_MAPPING');
    }
    if (assessment.reasons.length) return assessment;
    const postedJournal = await database.bookkeepingJournalEntry.findFirst({
      where: { tenantId, sourceType: TRANSACTION_JOURNAL_SOURCE, sourceId: transactionId, status: 'POSTED' },
      select: { id: true },
    });
    if (postedJournal) assessment.reasons.push('ORPHAN_POSTED_JOURNAL');
    for (const account of [cashAccount, offsetAccount]) {
      const closed = await database.bookkeepingReconciliation.findFirst({
        where: { tenantId, accountId: account.id, status: 'RECONCILED', statementDate: { gte: record.transactionDate } },
        select: { id: true },
      });
      if (closed) assessment.reasons.push('CLOSED_POSTING_PERIOD');
    }
    if (assessment.reasons.length) return assessment;
    const [cashParity, offsetParity] = await Promise.all([
      this.historicalAccountParity(tenantId, cashAccount, database),
      this.historicalAccountParity(tenantId, offsetAccount, database),
    ]);
    if (cashParity.reason) assessment.reasons.push(`CASH_${cashParity.reason}`);
    if (offsetParity.reason) assessment.reasons.push(`OFFSET_${offsetParity.reason}`);
    assessment.cashBalance = ledgerMoney(cashAccount.currentBalance).toFixed(2);
    assessment.offsetBalance = ledgerMoney(offsetAccount.currentBalance).toFixed(2);
    if (assessment.reasons.length) return assessment;
    const value = amount.toFixed(2);
    assessment.proposedLines = record.type === 'INCOME'
      ? [{ accountId: cashAccount.id, debit: value, credit: '0.00' }, { accountId: offsetAccount.id, debit: '0.00', credit: value }]
      : [{ accountId: cashAccount.id, debit: '0.00', credit: value }, { accountId: offsetAccount.id, debit: value, credit: '0.00' }];
    this.assertBalanced(assessment.proposedLines);
    assessment.fingerprint = createHash('sha256').update(JSON.stringify({
      sourceHash, offsetAccountId: offsetAccount.id, categoryType: category.type,
      cashBalance: assessment.cashBalance, offsetBalance: assessment.offsetBalance,
      cashOpeningDate: cashParity.openingDate, offsetOpeningDate: offsetParity.openingDate,
      proposedLines: assessment.proposedLines,
    })).digest('hex');
    assessment.status = 'READY_FOR_REVIEW';
    return assessment;
  }

  async auditHistoricalTransaction(tenantId: string, transactionId: string) {
    return this.assessHistoricalTransaction(tenantId, transactionId, db());
  }

  async inventoryHistoricalTransactions(tenantId: string, afterId?: string, requestedLimit = 50) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const records = await db().bookkeepingTransaction.findMany({
      where: { tenantId, status: { in: ['POSTED', 'RECONCILED'] }, journalEntryId: null, ...(afterId ? { id: { gt: afterId } } : {}) },
      select: { id: true }, orderBy: { id: 'asc' }, take: limit,
    });
    const items = [];
    for (const record of records) items.push(await this.auditHistoricalTransaction(tenantId, record.id));
    return { items, nextCursor: records.length === limit ? records[records.length - 1].id : null };
  }

  async inventoryHistoricalLinkedTransactions(tenantId: string, afterId?: string, requestedLimit = 50) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const records = await db().bookkeepingTransaction.findMany({
      where: { tenantId, status: { in: ['POSTED', 'RECONCILED'] }, journalEntryId: { not: null },
        ...(afterId ? { id: { gt: afterId } } : {}) },
      orderBy: { id: 'asc' }, take: limit,
    });
    const items = [];
    for (const record of records) {
      const reasons: string[] = [];
      const entry = await db().bookkeepingJournalEntry.findFirst({
        where: { id: record.journalEntryId, tenantId }, include: { lines: true },
      });
      if (!entry || entry.status !== 'POSTED' || entry.sourceType !== TRANSACTION_JOURNAL_SOURCE
        || entry.sourceId !== record.id) {
        reasons.push('MISSING_OR_WRONG_LINKED_JOURNAL');
      } else {
        if (toDate(entry.entryDate).getTime() !== toDate(record.transactionDate).getTime()) {
          reasons.push('LINKED_JOURNAL_DATE_MISMATCH');
        }
        const account = record.accountId
          ? await db().bookkeepingAccount.findFirst({ where: { id: record.accountId, tenantId } }) : null;
        if (!account || account.type !== 'ASSET'
          || String(account.currency || 'CAD').toUpperCase() !== String(record.currency || 'CAD').toUpperCase()) {
          reasons.push('INVALID_LINKED_CASH_ACCOUNT');
        }
        let cashMatches = false;
        try {
          const cash = this.historicalCashImpact(record);
          const cashLine = entry.lines.find((line: any) => line.accountId === record.accountId);
          cashMatches = Boolean(cash && cashLine
            && ledgerMoney(cashLine.debit).minus(ledgerMoney(cashLine.credit)).equals(cash));
        } catch { /* Invalid historical money is reported for review below. */ }
        if (!cashMatches) {
          reasons.push('LINKED_JOURNAL_AMOUNT_MISMATCH');
        }
        if (entry.lines.length !== 2 || new Set(entry.lines.map((line: any) => line.accountId)).size !== 2) {
          reasons.push('UNEXPECTED_LINKED_JOURNAL_LINES');
        }
      }
      items.push({ transactionId: record.id, journalEntryId: record.journalEntryId,
        status: reasons.length ? 'NEEDS_REVIEW' : 'VALID_LINK', reasons });
    }
    return { items, nextCursor: records.length === limit ? records[records.length - 1].id : null };
  }

  async inventoryHistoricalPostedJournals(tenantId: string, afterId?: string, requestedLimit = 50) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const records = await db().bookkeepingJournalEntry.findMany({
      where: { tenantId, status: 'POSTED', ...(afterId ? { id: { gt: afterId } } : {}) },
      include: { lines: true }, orderBy: { id: 'asc' }, take: limit,
    });
    const items = [];
    for (const entry of records) {
      const reasons: string[] = [];
      try { this.assertBalanced(entry.lines); } catch { reasons.push('UNBALANCED_JOURNAL'); }
      const accountIds = [...new Set<string>(entry.lines.map((line: any) => String(line.accountId)))];
      const accounts = await db().bookkeepingAccount.findMany({ where: { tenantId, id: { in: accountIds } } });
      const accountById = new Map<string, any>(accounts.map((account: any) => [String(account.id), account]));
      const currencies = new Set<string>();
      for (const line of entry.lines) {
        if (line.tenantId !== tenantId || !accountById.has(String(line.accountId))) {
          reasons.push('CROSS_TENANT_OR_MISSING_JOURNAL_ACCOUNT');
        } else {
          currencies.add(String(accountById.get(String(line.accountId)).currency || 'CAD').toUpperCase());
        }
      }
      if (currencies.size > 1) reasons.push('MIXED_CURRENCY_JOURNAL');
      if (entry.sourceType === TRANSACTION_JOURNAL_SOURCE) {
        const source = entry.sourceId
          ? await db().bookkeepingTransaction.findFirst({ where: { id: entry.sourceId, tenantId } }) : null;
        if (!source || source.journalEntryId !== entry.id || !['POSTED', 'RECONCILED'].includes(source.status)) {
          reasons.push('ORPHAN_OR_WRONG_JOURNAL_SOURCE');
        }
      }
      items.push({ journalEntryId: entry.id, status: reasons.length ? 'NEEDS_REVIEW' : 'VALID_JOURNAL',
        reasons: [...new Set(reasons)] });
    }
    return { items, nextCursor: records.length === limit ? records[records.length - 1].id : null };
  }

  async inventoryHistoricalAccountParity(tenantId: string, afterId?: string, requestedLimit = 50) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const accounts = await db().bookkeepingAccount.findMany({
      where: { tenantId, ...(afterId ? { id: { gt: afterId } } : {}) },
      orderBy: { id: 'asc' }, take: limit,
    });
    const items = [];
    for (const account of accounts) {
      let parity: { reason: string | null; expected: string | null };
      try { parity = await this.historicalAccountParity(tenantId, account, db()); } catch {
        parity = { reason: 'ACCOUNT_PARITY_UNAVAILABLE', expected: null };
      }
      items.push({ accountId: account.id, currentBalance: ledgerMoney(account.currentBalance).toFixed(2),
        expectedBalance: parity.expected, status: parity.reason ? 'NEEDS_REVIEW' : 'MATCHED',
        reasons: parity.reason ? [parity.reason] : [] });
    }
    return { items, nextCursor: accounts.length === limit ? accounts[accounts.length - 1].id : null };
  }

  async inventoryHistoricalOpenings(tenantId: string, afterId?: string, requestedLimit = 50) {
    const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
    const accounts = await db().bookkeepingAccount.findMany({
      where: { tenantId, openingBalance: { not: 0 }, ...(afterId ? { id: { gt: afterId } } : {}) },
      orderBy: { id: 'asc' }, take: limit,
    });
    const items = [];
    for (const account of accounts) {
      const entries = await db().bookkeepingJournalEntry.findMany({
        where: { tenantId, sourceType: OPENING_JOURNAL_SOURCE, sourceId: account.id, status: 'POSTED' }, include: { lines: true },
      });
      const opening = ledgerMoney(account.openingBalance);
      const impact = entries.length === 1 ? entries[0].lines
        .filter((line: any) => line.tenantId === tenantId && line.accountId === account.id)
        .reduce((sum: Prisma.Decimal, line: any) => sum.plus(applyJournalAmount(account.type, ledgerMoney(line.debit), ledgerMoney(line.credit))), ledgerMoney(0)) : null;
      const dated = entries.length === 1 && impact?.equals(opening);
      items.push({ accountId: account.id, currency: String(account.currency || 'CAD').toUpperCase(),
        openingBalance: opening.toFixed(2), status: dated ? 'DATED' : 'NEEDS_REVIEW',
        effectiveDate: dated ? entries[0].entryDate.toISOString() : null,
        reason: dated ? null : 'Opening balance lacks one matching posted dated journal; original effective date and equity source are unproven' });
    }
    return { items, nextCursor: accounts.length === limit ? accounts[accounts.length - 1].id : null };
  }

  async applyHistoricalTransactionBackfill(tenantId: string, approval: HistoricalBackfillApproval) {
    if (!approval.transactionId || !approval.fingerprint || !approval.offsetAccountId || !approval.effectiveDate
      || !approval.reviewedBy?.trim() || !approval.evidenceReference?.trim()) {
      throw new BadRequestError('Backfill needs a reviewed dry-run fingerprint, effective date, and evidence reference', ErrorCodes.INVALID_INPUT);
    }
    const result = await this.withLedgerTransaction(undefined, async (database) => {
      const record = await database.bookkeepingTransaction.findFirst({ where: { id: approval.transactionId, tenantId } });
      if (!record) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const previous = record.metadata?.historicalBackfill;
      if (previous?.status === 'APPLIED' && record.journalEntryId === previous.journalEntryId) {
        if (previous.fingerprint !== approval.fingerprint || previous.offsetAccountId !== approval.offsetAccountId
          || previous.effectiveDate !== toDate(approval.effectiveDate).toISOString()
          || previous.reviewedBy !== approval.reviewedBy.trim() || previous.evidenceReference !== approval.evidenceReference.trim()) {
          throw new ConflictError('Historical backfill was already applied with different approval');
        }
        const linked = await database.bookkeepingJournalEntry.findFirst({
          where: { id: previous.journalEntryId, tenantId, sourceType: TRANSACTION_JOURNAL_SOURCE,
            sourceId: record.id, status: 'POSTED' },
          include: { lines: true },
        });
        if (historicalSourceHash(record) !== previous.sourceHash || !linked
          || toDate(linked.entryDate).toISOString() !== previous.effectiveDate
          || !this.matchesHistoricalJournal(record, previous.offsetAccountId, linked.lines, tenantId)) {
          throw new ConflictError('Previously applied historical backfill changed after approval');
        }
        return { record, changed: false };
      }
      const assessment = await this.assessHistoricalTransaction(tenantId, approval.transactionId, database);
      if (assessment.status !== 'READY_FOR_REVIEW' || !assessment.fingerprint) {
        throw new BadRequestError(`Historical transaction needs review: ${assessment.reasons.join(', ')}`, ErrorCodes.INVALID_INPUT);
      }
      if (assessment.fingerprint !== approval.fingerprint || assessment.offsetAccountId !== approval.offsetAccountId) {
        throw new ConflictError('Historical backfill dry run is stale or offset account changed');
      }
      if (toDate(approval.effectiveDate).getTime() !== toDate(record.transactionDate).getTime()) {
        throw new BadRequestError('Historical journal effective date must match the reviewed transaction date', ErrorCodes.INVALID_INPUT);
      }
      await this.reverseTransactionBalance(record, database);
      const posted = await this.postTransactionBalance(record, database, true);
      if (!posted.journalEntryId) throw new ConflictError('Historical journal was not linked');
      const cashAccount = await database.bookkeepingAccount.findFirst({ where: { id: record.accountId, tenantId } });
      const offsetAccount = await database.bookkeepingAccount.findFirst({ where: { id: approval.offsetAccountId, tenantId } });
      if (!cashAccount || !offsetAccount
        || !ledgerMoney(cashAccount.currentBalance).equals(ledgerMoney(assessment.cashBalance))
        || !ledgerMoney(offsetAccount.currentBalance).equals(ledgerMoney(assessment.offsetBalance).plus(ledgerMoney(record.amount)))) {
        throw new ConflictError('Backfill did not preserve cash and post the exact offset');
      }
      const marker = {
        status: 'APPLIED', journalEntryId: posted.journalEntryId, fingerprint: assessment.fingerprint,
        sourceHash: assessment.sourceHash, offsetAccountId: approval.offsetAccountId,
        currency: assessment.currency,
        effectiveDate: assessment.effectiveDate, reviewedBy: approval.reviewedBy.trim(),
        evidenceReference: approval.evidenceReference.trim(), appliedAt: new Date().toISOString(),
      };
      const updated = await database.bookkeepingTransaction.update({
        where: { id: record.id, tenantId }, data: { metadata: { ...(record.metadata || {}), historicalBackfill: marker } },
      });
      return { record: updated, changed: true };
    });
    if (result.changed) activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: approval.transactionId,
      action: 'UPDATE', module: 'bookkeeping', description: 'Applied reviewed historical balanced-journal backfill',
      userId: approval.reviewedBy, metadata: { evidenceReference: approval.evidenceReference } });
    return result.record;
  }

  async rollbackHistoricalTransactionBackfill(tenantId: string, transactionId: string, journalEntryId: string, reviewedBy: string, evidenceReference: string) {
    if (!transactionId || !journalEntryId || !reviewedBy?.trim() || !evidenceReference?.trim()) {
      throw new BadRequestError('Rollback needs the backfill journal and a reviewed evidence reference', ErrorCodes.INVALID_INPUT);
    }
    const result = await this.withLedgerTransaction(undefined, async (database) => {
      const record = await database.bookkeepingTransaction.findFirst({ where: { id: transactionId, tenantId } });
      if (!record) throw new NotFoundError('Bookkeeping transaction not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const marker = record.metadata?.historicalBackfill;
      if (marker?.status === 'ROLLED_BACK' && marker.journalEntryId === journalEntryId && !record.journalEntryId) {
        return { record, changed: false };
      }
      if (marker?.status !== 'APPLIED' || marker.journalEntryId !== journalEntryId || record.journalEntryId !== journalEntryId) {
        throw new BadRequestError('Transaction has no matching active historical backfill', ErrorCodes.INVALID_INPUT);
      }
      if (record.status !== 'POSTED' || isReconciled(record)) {
        throw new BadRequestError('Reconciled or changed backfills require a new accounting review', ErrorCodes.INVALID_INPUT);
      }
      if (historicalSourceHash(record) !== marker.sourceHash) {
        throw new ConflictError('Historical transaction changed after the backfill');
      }
      const entry = await database.bookkeepingJournalEntry.findFirst({
        where: { id: journalEntryId, tenantId, sourceType: TRANSACTION_JOURNAL_SOURCE, sourceId: transactionId }, include: { lines: true },
      });
      if (!entry || entry.status !== 'POSTED' || toDate(entry.entryDate).toISOString() !== marker.effectiveDate
        || !this.matchesHistoricalJournal(record, marker.offsetAccountId, entry.lines, tenantId)) {
        throw new ConflictError('Backfill journal lines changed after approval');
      }
      const beforeCash = await database.bookkeepingAccount.findFirst({ where: { id: record.accountId, tenantId } });
      const beforeOffset = await database.bookkeepingAccount.findFirst({ where: { id: marker.offsetAccountId, tenantId } });
      const approvedCurrency = String(marker.currency || record.currency || 'CAD').toUpperCase();
      if (!beforeCash || !beforeOffset || beforeCash.type !== 'ASSET' || beforeOffset.type !== record.type
        || String(beforeCash.currency || 'CAD').toUpperCase() !== approvedCurrency
        || String(beforeOffset.currency || 'CAD').toUpperCase() !== approvedCurrency) {
        throw new ConflictError('Backfill accounts changed after approval');
      }
      await this.reverseTransactionBalance(record, database);
      await this.applyTransactionBalance(record, 1, database);
      const afterCash = await database.bookkeepingAccount.findFirst({ where: { id: record.accountId, tenantId } });
      const afterOffset = await database.bookkeepingAccount.findFirst({ where: { id: marker.offsetAccountId, tenantId } });
      if (!ledgerMoney(afterCash.currentBalance).equals(ledgerMoney(beforeCash.currentBalance))
        || !ledgerMoney(afterOffset.currentBalance).equals(ledgerMoney(beforeOffset.currentBalance).minus(ledgerMoney(record.amount)))) {
        throw new ConflictError('Rollback did not preserve cash and reverse the exact offset');
      }
      const updated = await database.bookkeepingTransaction.update({
        where: { id: transactionId, tenantId }, data: {
          journalEntryId: null,
          metadata: { ...(record.metadata || {}), historicalBackfill: {
            ...marker, status: 'ROLLED_BACK', rolledBackAt: new Date().toISOString(),
            rolledBackBy: reviewedBy.trim(), rollbackEvidenceReference: evidenceReference.trim(),
          } },
        },
      });
      return { record: updated, changed: true };
    });
    if (result.changed) activityLogger.log({ tenantId, entityType: 'BookkeepingTransaction', entityId: transactionId,
      action: 'UPDATE', module: 'bookkeeping', description: 'Rolled back reviewed historical backfill',
      userId: reviewedBy, metadata: { evidenceReference } });
    return result.record;
  }

  async createTransfer(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    if (data.fromAccountId === data.toAccountId) throw new BadRequestError('Transfer accounts must be different', ErrorCodes.INVALID_INPUT);
    const fromAccount = await this.getAccount(data.fromAccountId, tenantId);
    const toAccount = await this.getAccount(data.toAccountId, tenantId);
    if (fromAccount.type !== 'ASSET' || toAccount.type !== 'ASSET') {
      throw new BadRequestError('Transfers require two asset accounts; use a journal entry for liabilities or equity', ErrorCodes.INVALID_INPUT);
    }
    const currency = String(data.currency || 'CAD').toUpperCase();
    if ((fromAccount.currency && fromAccount.currency !== currency) || (toAccount.currency && toAccount.currency !== currency)) {
      throw new BadRequestError('Transfers between different currencies require an exchange entry', ErrorCodes.INVALID_INPUT);
    }
    const amount = ledgerMoneyString(data.amount, true);
    const transfer = await this.withLedgerTransaction(undefined, async (tx: any) => {
      await this.assertPostingPeriodOpen(tenantId, data.fromAccountId, toDate(data.transferDate), tx);
      await this.assertPostingPeriodOpen(tenantId, data.toAccountId, toDate(data.transferDate), tx);
      const created = await tx.bookkeepingTransfer.create({ data: { ...data, tenantId, currency, amount, transferDate: toDate(data.transferDate), createdById: actorUserId || null } });
      const from = await tx.bookkeepingAccount.updateMany({ where: { id: data.fromAccountId, tenantId, isActive: true }, data: { currentBalance: { decrement: amount } } });
      const to = await tx.bookkeepingAccount.updateMany({ where: { id: data.toAccountId, tenantId, isActive: true }, data: { currentBalance: { increment: amount } } });
      if (from.count !== 1 || to.count !== 1) throw new ConflictError('Transfer account changed or is no longer active');
      await tx.bookkeepingTransaction.createMany({ data: [
        { tenantId, transactionNumber: await this.nextNumber(tenantId, 'BT', tx), accountId: data.fromAccountId, type: 'TRANSFER', sourceType: 'TRANSFER', sourceId: `${created.id}:out`, description: `Transfer to account`, amount, currency, transactionDate: toDate(data.transferDate), reference: data.reference || null, status: 'POSTED', createdById: actorUserId || null },
        { tenantId, transactionNumber: await this.nextNumber(tenantId, 'BT', tx), accountId: data.toAccountId, type: 'TRANSFER', sourceType: 'TRANSFER', sourceId: `${created.id}:in`, description: `Transfer from account`, amount, currency, transactionDate: toDate(data.transferDate), reference: data.reference || null, status: 'POSTED', createdById: actorUserId || null },
      ] });
      await tx.bookkeepingJournalEntry.create({
        data: {
          tenantId,
          entryNumber: `AJ-${randomUUID()}`,
          description: 'Account transfer',
          entryDate: toDate(data.transferDate),
          sourceType: TRANSFER_JOURNAL_SOURCE,
          sourceId: created.id,
          status: 'POSTED',
          postedAt: new Date(),
          createdById: actorUserId || null,
          lines: { create: [
            { tenantId, accountId: data.fromAccountId, debit: 0, credit: amount },
            { tenantId, accountId: data.toAccountId, debit: amount, credit: 0 },
          ] },
        },
      });
      return created;
    });
    activityLogger.log({ tenantId, entityType: 'BookkeepingTransfer', entityId: transfer.id, action: 'CREATE', module: 'bookkeeping', description: 'Created bookkeeping transfer', userId: actorUserId, metadata: { amount } });
    return transfer;
  }

  async listTransfers(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingTransfer', tenantId, query, ['reference', 'notes']);
  }

  async listJournalEntries(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingJournalEntry', tenantId, query, ['entryNumber', 'description']);
  }

  async getJournalEntry(id: string, tenantId: string) {
    const entry = await db().bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } });
    if (!entry) throw new NotFoundError('Journal entry not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return entry;
  }

  async createJournalEntry(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    if (RESERVED_JOURNAL_SOURCES.includes(data.sourceType)) {
      throw new BadRequestError('This journal source is reserved for ledger postings', ErrorCodes.INVALID_INPUT);
    }
    this.assertBalanced(data.lines || []);
    for (const line of data.lines || []) await this.getAccount(line.accountId, tenantId);
    if (data.status === 'VOID') throw new BadRequestError('A new journal entry cannot be voided', ErrorCodes.INVALID_INPUT);
    const entry = await db().bookkeepingJournalEntry.create({
      data: {
        tenantId,
        entryNumber: await this.nextNumber(tenantId, 'JE'),
        description: data.description,
        entryDate: toDate(data.entryDate),
        sourceType: data.sourceType || null,
        sourceId: data.sourceId || null,
        status: 'DRAFT',
        createdById: actorUserId || null,
        lines: { create: data.lines.map((line: any) => ({ tenantId, accountId: line.accountId, debit: ledgerMoneyString(line.debit ?? 0), credit: ledgerMoneyString(line.credit ?? 0), description: line.description || null })) },
      },
      include: { lines: true },
    });
    return data.status === 'POSTED' ? this.postJournalEntry(entry.id, tenantId, actorUserId) : entry;
  }

  async updateJournalEntry(id: string, tenantId: string, data: Record<string, any>) {
    const existing = await this.getJournalEntry(id, tenantId);
    if (RESERVED_JOURNAL_SOURCES.includes(existing.sourceType) || RESERVED_JOURNAL_SOURCES.includes(data.sourceType)) {
      throw new BadRequestError('Linked posting journals cannot be edited independently', ErrorCodes.INVALID_INPUT);
    }
    if (existing.status !== 'DRAFT') throw new BadRequestError('Only draft journal entries can be edited', ErrorCodes.INVALID_INPUT);
    if (data.status && data.status !== 'DRAFT') {
      throw new BadRequestError('Use the post or void action to change journal status', ErrorCodes.INVALID_INPUT);
    }
    if (data.lines) this.assertBalanced(data.lines);
    return db().$transaction(async (tx: any) => {
      const updated = await tx.bookkeepingJournalEntry.updateMany({ where: { id, tenantId, status: 'DRAFT' }, data: { description: data.description, entryDate: data.entryDate ? toDate(data.entryDate) : undefined, sourceType: data.sourceType, sourceId: data.sourceId } });
      if (updated.count !== 1) throw new ConflictError('Journal entry changed while it was being edited');
      if (data.lines) {
        await tx.bookkeepingJournalLine.deleteMany({ where: { journalEntryId: id, tenantId } });
        await tx.bookkeepingJournalLine.createMany({ data: data.lines.map((line: any) => ({ tenantId, journalEntryId: id, accountId: line.accountId, debit: ledgerMoneyString(line.debit ?? 0), credit: ledgerMoneyString(line.credit ?? 0), description: line.description || null })) });
      }
      return tx.bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } });
    });
  }

  async postJournalEntry(id: string, tenantId: string, actorUserId?: string) {
    const result = await db().$transaction(async (tx: any) => {
      const entry = await tx.bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } });
      if (!entry) throw new NotFoundError('Journal entry not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (entry.status === 'POSTED') return { entry, changed: false };
      if (RESERVED_JOURNAL_SOURCES.includes(entry.sourceType)) {
        throw new BadRequestError('Linked posting journals cannot be posted independently', ErrorCodes.INVALID_INPUT);
      }
      if (entry.status !== 'DRAFT') throw new BadRequestError('Voided journal entries cannot be posted', ErrorCodes.INVALID_INPUT);
      this.assertBalanced(entry.lines);
      const claim = await tx.bookkeepingJournalEntry.updateMany({ where: { id, tenantId, status: 'DRAFT' }, data: { status: 'POSTED', postedAt: new Date() } });
      if (claim.count !== 1) throw new ConflictError('Journal entry was already posted or changed');
      await this.applyJournal(entry, 1, tx);
      return { entry: await tx.bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } }), changed: true };
    });
    if (result.changed) activityLogger.log({ tenantId, entityType: 'BookkeepingJournalEntry', entityId: id, action: 'STATUS_CHANGE', module: 'bookkeeping', description: 'Posted journal entry', userId: actorUserId });
    return result.entry;
  }

  async voidJournalEntry(id: string, tenantId: string, actorUserId?: string) {
    const result = await db().$transaction(async (tx: any) => {
      const entry = await tx.bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } });
      if (!entry) throw new NotFoundError('Journal entry not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (RESERVED_JOURNAL_SOURCES.includes(entry.sourceType)) {
        throw new BadRequestError('Linked posting journals cannot be voided independently', ErrorCodes.INVALID_INPUT);
      }
      if (entry.status === 'VOID') return { entry, changed: false };
      const claim = await tx.bookkeepingJournalEntry.updateMany({ where: { id, tenantId, status: entry.status }, data: { status: 'VOID' } });
      if (claim.count !== 1) throw new ConflictError('Journal entry changed while it was being voided');
      if (entry.status === 'POSTED') await this.applyJournal(entry, -1, tx);
      return { entry: await tx.bookkeepingJournalEntry.findFirst({ where: { id, tenantId }, include: { lines: true } }), changed: true };
    });
    if (result.changed) activityLogger.log({ tenantId, entityType: 'BookkeepingJournalEntry', entityId: id, action: 'STATUS_CHANGE', module: 'bookkeeping', description: 'Voided journal entry', userId: actorUserId });
    return result.entry;
  }

  private assertBalanced(lines: any[]) {
    if (lines.length < 2 || lines.some((line) => {
      const debit = ledgerMoney(line.debit ?? 0);
      const credit = ledgerMoney(line.credit ?? 0);
      return debit.lessThan(0) || credit.lessThan(0) || (debit.greaterThan(0) === credit.greaterThan(0));
    })) throw new BadRequestError('Journal lines need one positive, cent-precision debit or credit', ErrorCodes.INVALID_INPUT);
    const debit = lines.reduce((sum, line) => sum.plus(ledgerMoney(line.debit ?? 0)), ledgerMoney(0));
    const credit = lines.reduce((sum, line) => sum.plus(ledgerMoney(line.credit ?? 0)), ledgerMoney(0));
    if (!debit.greaterThan(0) || !debit.equals(credit)) throw new BadRequestError('Journal entry must balance before posting', ErrorCodes.INVALID_INPUT);
  }

  private async applyJournal(entry: any, direction: 1 | -1, tx: any) {
    for (const line of entry.lines || []) {
      await this.assertPostingPeriodOpen(entry.tenantId, line.accountId, entry.entryDate, tx);
      const accountWhere = { id: line.accountId, tenantId: entry.tenantId, ...(direction === 1 ? { isActive: true } : {}) };
      const account = await tx.bookkeepingAccount.findFirst({ where: accountWhere });
      if (!account) throw new NotFoundError('Journal account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const delta = applyJournalAmount(account.type, ledgerMoney(line.debit ?? 0), ledgerMoney(line.credit ?? 0)).times(direction);
      const balanceUpdate = await tx.bookkeepingAccount.updateMany({
        where: accountWhere,
        data: { currentBalance: delta.greaterThanOrEqualTo(0) ? { increment: delta.toFixed(2) } : { decrement: delta.abs().toFixed(2) } },
      });
      if (balanceUpdate.count !== 1) throw new ConflictError('Journal account changed while posting');
    }
  }

  async listReconciliations(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingReconciliation', tenantId, query, ['notes']);
  }

  async getReconciliation(id: string, tenantId: string) {
    const record = await bookkeepingRepository.findById('bookkeepingReconciliation', id, tenantId);
    if (!record) throw new NotFoundError('Reconciliation not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return record;
  }

  async createReconciliation(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const account = await this.getAccount(data.accountId, tenantId);
    const statementDate = toDate(data.statementDate);
    const selectedIds = Array.isArray(data.transactionIds) ? data.transactionIds : [];
    if (new Set(selectedIds).size !== selectedIds.length) throw new BadRequestError('Reconciliation includes duplicate transactions', ErrorCodes.INVALID_INPUT);
    const selected = selectedIds.length ? await db().bookkeepingTransaction.findMany({ where: { tenantId, id: { in: selectedIds }, accountId: data.accountId, transactionDate: { lt: nextUtcDay(statementDate) }, status: 'POSTED', isReconciled: false } }) : [];
    if (selected.length !== selectedIds.length) throw new BadRequestError('Reconciliation includes invalid transactions', ErrorCodes.INVALID_INPUT);
    const systemEndingBalance = ledgerMoney(account.currentBalance);
    const statementEndingBalance = ledgerMoney(data.statementEndingBalance);
    const difference = statementEndingBalance.minus(systemEndingBalance);
    const created = await db().bookkeepingReconciliation.create({ data: { tenantId, accountId: data.accountId, statementDate, statementStartingBalance: ledgerMoneyString(data.statementStartingBalance ?? 0), statementEndingBalance: statementEndingBalance.toFixed(2), systemEndingBalance: systemEndingBalance.toFixed(2), difference: difference.toFixed(2), status: 'DRAFT', notes: data.notes || null, metadata: { transactionIds: selectedIds } } });
    activityLogger.log({ tenantId, entityType: 'BookkeepingReconciliation', entityId: created.id, action: 'CREATE', module: 'bookkeeping', description: 'Created account reconciliation draft', userId: actorUserId, metadata: { accountId: data.accountId, difference } });
    return created;
  }

  async updateReconciliation(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const existing = await this.getReconciliation(id, tenantId);
    if (existing.status !== 'DRAFT') throw new BadRequestError('Completed or voided reconciliations cannot be edited', ErrorCodes.INVALID_INPUT);
    if (data.status && data.status !== 'DRAFT') throw new BadRequestError('Use the complete or void action to change reconciliation status', ErrorCodes.INVALID_INPUT);
    const accountId = data.accountId ?? existing.accountId;
    const account = await this.getAccount(accountId, tenantId);
    const selectedIds = data.transactionIds ?? (Array.isArray(existing.metadata?.transactionIds) ? existing.metadata.transactionIds : []);
    if (new Set(selectedIds).size !== selectedIds.length) throw new BadRequestError('Reconciliation includes duplicate transactions', ErrorCodes.INVALID_INPUT);
    const statementDate = data.statementDate ? toDate(data.statementDate) : existing.statementDate;
    const selected = selectedIds.length ? await db().bookkeepingTransaction.findMany({ where: { tenantId, id: { in: selectedIds }, accountId, transactionDate: { lt: nextUtcDay(statementDate) }, status: 'POSTED', isReconciled: false }, select: { id: true } }) : [];
    if (selected.length !== selectedIds.length) throw new BadRequestError('Reconciliation includes invalid transactions', ErrorCodes.INVALID_INPUT);
    const systemEndingBalance = ledgerMoney(account.currentBalance);
    const statementEndingBalance = ledgerMoney(data.statementEndingBalance === undefined ? existing.statementEndingBalance : data.statementEndingBalance);
    const result = await db().bookkeepingReconciliation.updateMany({
      where: { id, tenantId, status: 'DRAFT' },
      data: {
        accountId,
        statementDate,
        statementStartingBalance: data.statementStartingBalance === undefined ? existing.statementStartingBalance : ledgerMoneyString(data.statementStartingBalance),
        statementEndingBalance: statementEndingBalance.toFixed(2),
        systemEndingBalance: systemEndingBalance.toFixed(2),
        difference: statementEndingBalance.minus(systemEndingBalance).toFixed(2),
        notes: data.notes === undefined ? existing.notes : data.notes,
        metadata: { ...(existing.metadata || {}), transactionIds: selectedIds },
      },
    });
    if (result.count !== 1) throw new ConflictError('Reconciliation changed while editing');
    const updated = await this.getReconciliation(id, tenantId);
    activityLogger.log({ tenantId, entityType: 'BookkeepingReconciliation', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated account reconciliation', userId: actorUserId });
    return updated;
  }

  async deleteReconciliation(id: string, tenantId: string, actorUserId?: string) {
    const existing = await this.getReconciliation(id, tenantId);
    if (existing.status === 'RECONCILED') {
      throw new BadRequestError('Completed reconciliations cannot be voided.', ErrorCodes.INVALID_INPUT);
    }
    const updated = await db().bookkeepingReconciliation.update({ where: { id }, data: { status: 'VOID' } });
    activityLogger.log({ tenantId, entityType: 'BookkeepingReconciliation', entityId: id, action: 'DELETE', module: 'bookkeeping', description: 'Voided account reconciliation', userId: actorUserId });
    return updated;
  }

  async completeReconciliation(id: string, tenantId: string, actorUserId?: string) {
    let changed = false;
    const updated = await this.withLedgerTransaction(undefined, async (database) => {
      changed = false;
      const reconciliation = await database.bookkeepingReconciliation.findFirst({ where: { id, tenantId } });
      if (!reconciliation) throw new NotFoundError('Reconciliation not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (reconciliation.status === 'RECONCILED') return reconciliation;
      if (reconciliation.status !== 'DRAFT') throw new BadRequestError('Only draft reconciliations can be completed', ErrorCodes.INVALID_INPUT);
      const ids = Array.isArray(reconciliation.metadata?.transactionIds) ? reconciliation.metadata.transactionIds : [];
      if (new Set(ids).size !== ids.length) throw new BadRequestError('Reconciliation includes duplicate transactions', ErrorCodes.INVALID_INPUT);
      const account = await database.bookkeepingAccount.findFirst({ where: { id: reconciliation.accountId, tenantId } });
      if (!account) throw new NotFoundError('Bookkeeping account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const futureTransactionCount = await database.bookkeepingTransaction.count({
        where: {
          tenantId, accountId: reconciliation.accountId,
          status: { in: ['POSTED', 'RECONCILED'] },
          transactionDate: { gte: nextUtcDay(reconciliation.statementDate) },
        },
      });
      const futureJournal = await database.bookkeepingJournalEntry.findFirst({
        where: {
          tenantId, status: 'POSTED', entryDate: { gte: nextUtcDay(reconciliation.statementDate) },
          lines: { some: { tenantId, accountId: reconciliation.accountId } },
        },
        select: { id: true },
      });
      if (futureTransactionCount || futureJournal) {
        throw new BadRequestError('Cannot close a statement before later account activity without an as-of balance', ErrorCodes.INVALID_INPUT);
      }
      if (!ledgerMoney(reconciliation.statementEndingBalance).equals(ledgerMoney(account.currentBalance))) {
        throw new BadRequestError('Reconciliation difference must be zero against the current account balance', ErrorCodes.INVALID_INPUT);
      }
      const selected = ids.length
        ? await database.bookkeepingTransaction.findMany({ where: { tenantId, id: { in: ids }, accountId: reconciliation.accountId, transactionDate: { lt: nextUtcDay(reconciliation.statementDate) }, status: 'POSTED', isReconciled: false }, select: { id: true } })
        : [];
      if (selected.length !== ids.length) throw new BadRequestError('Reconciliation includes invalid transactions', ErrorCodes.INVALID_INPUT);
      const reconciledAt = new Date();
      const claimed = await database.bookkeepingReconciliation.updateMany({ where: { id, tenantId, status: 'DRAFT' }, data: { status: 'RECONCILED', systemEndingBalance: ledgerMoneyString(account.currentBalance), difference: '0.00', reconciledAt, reconciledById: actorUserId || null } });
      if (claimed.count !== 1) throw new ConflictError('Reconciliation was already completed or changed');
      if (ids.length) {
        const marked = await database.bookkeepingTransaction.updateMany({ where: { tenantId, id: { in: ids }, accountId: reconciliation.accountId, status: 'POSTED', isReconciled: false }, data: { isReconciled: true, status: 'RECONCILED', reconciledAt } });
        if (marked.count !== ids.length) throw new ConflictError('A selected transaction changed while reconciling');
      }
      changed = true;
      return database.bookkeepingReconciliation.findFirst({ where: { id, tenantId } });
    });
    if (changed) activityLogger.log({ tenantId, entityType: 'BookkeepingReconciliation', entityId: id, action: 'STATUS_CHANGE', module: 'bookkeeping', description: 'Completed account reconciliation', userId: actorUserId });
    return updated;
  }

  async listRecurringRules(tenantId: string, query: Record<string, any>) {
    return bookkeepingRepository.list('bookkeepingRecurringRule', tenantId, query, ['name', 'description']);
  }

  async createRecurringRule(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    await this.validateTransactionLinks(tenantId, data);
    const created = await db().bookkeepingRecurringRule.create({ data: { tenantId, ...data, amount: ledgerMoneyString(data.amount, true), nextRunAt: toDate(data.nextRunAt), endAt: data.endAt ? toDate(data.endAt) : null, createdById: actorUserId || null } });
    activityLogger.log({ tenantId, entityType: 'BookkeepingRecurringRule', entityId: created.id, action: 'CREATE', module: 'bookkeeping', description: `Created recurring ${created.type.toLowerCase()} rule "${created.name}"`, userId: actorUserId });
    return created;
  }

  async updateRecurringRule(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const existing = await bookkeepingRepository.findById('bookkeepingRecurringRule', id, tenantId);
    if (!existing) throw new NotFoundError('Recurring rule not found', ErrorCodes.RESOURCE_NOT_FOUND);
    await this.validateTransactionLinks(tenantId, data);
    const updated = await db().bookkeepingRecurringRule.update({ where: { id }, data: { ...data, amount: data.amount !== undefined ? ledgerMoneyString(data.amount, true) : undefined, nextRunAt: data.nextRunAt ? toDate(data.nextRunAt) : undefined, endAt: data.endAt ? toDate(data.endAt) : undefined } });
    activityLogger.log({ tenantId, entityType: 'BookkeepingRecurringRule', entityId: id, action: 'UPDATE', module: 'bookkeeping', description: 'Updated recurring rule', userId: actorUserId });
    return updated;
  }

  async deleteRecurringRule(id: string, tenantId: string, actorUserId?: string) {
    const existing = await bookkeepingRepository.findById('bookkeepingRecurringRule', id, tenantId);
    if (!existing) throw new NotFoundError('Recurring rule not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const updated = await db().bookkeepingRecurringRule.update({ where: { id }, data: { isActive: false } });
    activityLogger.log({ tenantId, entityType: 'BookkeepingRecurringRule', entityId: id, action: 'DELETE', module: 'bookkeeping', description: 'Deactivated recurring rule', userId: actorUserId });
    return updated;
  }

  async runDueRecurringRules(tenantId: string, actorUserId?: string) {
    const now = new Date();
    const rules = await db().bookkeepingRecurringRule.findMany({ where: { tenantId, isActive: true, nextRunAt: { lte: now }, OR: [{ endAt: null }, { endAt: { gte: now } }] } });
    const created = [];
    for (const rule of rules) {
      const scheduledFor = new Date(rule.nextRunAt);
      const sourceId = `${rule.id}:${scheduledFor.toISOString().slice(0, 10)}`;
      const existing = await db().bookkeepingTransaction.findFirst({ where: { tenantId, sourceType: 'RECURRING_RULE', sourceId } });
      if (!existing) {
        if (!rule.accountId || !rule.categoryId) {
          throw new BadRequestError('Recurring rule requires an account and mapped category before posting', ErrorCodes.INVALID_INPUT);
        }
        created.push(await this.createTransaction(tenantId, {
          accountId: rule.accountId,
          categoryId: rule.categoryId,
          vendorId: rule.vendorId,
          clientId: rule.clientId,
          projectId: rule.projectId,
          type: rule.type,
          description: rule.description || rule.name,
          amount: rule.amount,
          currency: rule.currency,
          transactionDate: scheduledFor.toISOString(),
          sourceType: 'RECURRING_RULE',
          sourceId,
          metadata: { recurringRuleId: rule.id, scheduledFor: scheduledFor.toISOString() },
        }, actorUserId));
      }
      const months = rule.frequency === 'WEEKLY' ? 0 : rule.frequency === 'QUARTERLY' ? 3 : rule.frequency === 'YEARLY' ? 12 : 1;
      const nextRunAt = rule.frequency === 'WEEKLY' ? new Date(scheduledFor.getTime() + 7 * 86400000) : addMonths(scheduledFor, months);
      await db().bookkeepingRecurringRule.update({ where: { id: rule.id }, data: { lastRunAt: now, nextRunAt } });
    }
    return { created: created.length };
  }

  async dashboard(tenantId: string, query: Record<string, any> = {}) {
    await this.setupIfEmpty(tenantId);
    let from = new Date(0);
    let to = new Date(2100, 0, 1);
    
    if (query.dateFrom) from = new Date(query.dateFrom);
    if (query.dateTo) {
      to = new Date(query.dateTo);
      to.setUTCHours(23, 59, 59, 999);
    }
    
    // The ledger is the reporting source of truth. Invoice payments are already
    // synchronized into bookkeeping transactions and must not be counted twice.
    const transactions: any[] = await this.reportTransactions(tenantId, from, to);
    const [accounts, journals, unpaidInvoices, overdueInvoices, pendingExpenses, recentTransactions, unlinkedPostedTransactions] = await Promise.all([
      db().bookkeepingAccount.findMany({ where: { tenantId } }),
      this.reportJournals(tenantId, from, to),
      prisma.invoice.count({ where: { tenantId, status: { in: ['SENT', 'OVERDUE', 'PARTIALLY_PAID'] } as any } }),
      prisma.invoice.count({ where: { tenantId, dueDate: { lt: new Date() }, status: { notIn: ['PAID', 'CANCELLED'] } as any } }),
      prisma.expense.count({ where: { tenantId, status: { in: ['DRAFT', 'PENDING_APPROVAL'] } as any } }),
      db().bookkeepingTransaction.findMany({ where: { tenantId }, orderBy: { transactionDate: 'desc' }, take: 8 }),
      db().bookkeepingTransaction.count({ where: {
        tenantId, status: { in: ['POSTED', 'RECONCILED'] }, journalEntryId: null, type: { not: 'TRANSFER' },
      } }),
    ]);
    const before = new Date(from.getTime() - 1);
    const [priorTransactions, priorJournals] = from.getTime() > 0
      ? await Promise.all([
        this.reportTransactions(tenantId, undefined, before),
        this.reportJournals(tenantId, undefined, before),
      ])
      : [[], []];
    const currency = this.assertReportCurrency(tenantId, accounts, [...priorTransactions, ...transactions], [...priorJournals, ...journals], true);
    const journalEffects = this.journalEffects(tenantId, journals, accounts);
    const income = transactions.reduce((sum: number, tx: any) => sum + this.incomeImpact(tx), 0)
      + journalEffects.income.reduce((sum, row) => sum + row.amount, 0);
    const expenses = transactions.reduce((sum: number, tx: any) => sum + this.expenseImpact(tx), 0)
      + journalEffects.expenses.reduce((sum, row) => sum + row.amount, 0);
    const movements = this.cashMovements([...priorTransactions, ...transactions], [...priorJournals, ...journals], accounts, tenantId);
    const cashBalance = (await this.legacyCashOpeningBalance(tenantId, accounts, to)).toNumber()
      + movements.reduce((sum, movement) => sum + movement.moneyIn - movement.moneyOut, 0);
    const trendRows = this.withJournalProfitLossRows(transactions, journalEffects);
    return {
      totals: {
        currency,
        totalIncome: serializeMoney(income),
        totalExpenses: serializeMoney(expenses),
        netProfit: serializeMoney(income - expenses),
        cashBankBalance: serializeMoney(cashBalance),
        unpaidInvoices,
        overdueInvoices,
        pendingExpenses,
      },
      monthlyIncomeTrend: this.monthlyTrend(trendRows, 'INCOME'),
      monthlyExpenseTrend: this.monthlyTrend(trendRows, 'EXPENSE'),
      recentTransactions,
      topExpenseCategories: await this.topCategories(tenantId, 'EXPENSE', from, to),
      topCustomersByIncome: await this.topCustomersByIncome(tenantId, from, to),
      topVendorsBySpend: await this.topVendorsBySpend(tenantId, from, to),
      importStats: await this.getImportStats(tenantId),
      accountingReview: { unlinkedPostedTransactions },
    };
  }

  async profitLoss(tenantId: string, query: Record<string, any>) {
    const { from, to } = this.dateRange(query);
    const [transactions, journals, accounts] = await Promise.all([
      this.reportTransactions(tenantId, from, to),
      this.reportJournals(tenantId, from, to),
      db().bookkeepingAccount.findMany({ where: { tenantId } }),
    ]);
    const currency = this.assertReportCurrency(tenantId, accounts, transactions, journals);
    const journalEffects = this.journalEffects(tenantId, journals, accounts);
    const incomeRows = transactions.filter((tx: any) => this.incomeImpact(tx) !== 0);
    const expenseRows = transactions.filter((tx: any) => this.expenseImpact(tx) !== 0);
    const incomeTotal = incomeRows.reduce((sum: number, tx: any) => sum + this.incomeImpact(tx), 0)
      + journalEffects.income.reduce((sum, row) => sum + row.amount, 0);
    const expenseTotal = expenseRows.reduce((sum: number, tx: any) => sum + this.expenseImpact(tx), 0)
      + journalEffects.expenses.reduce((sum, row) => sum + row.amount, 0);
    const [incomeCategories, expenseCategories] = await Promise.all([
      this.groupByCategory(tenantId, incomeRows, (tx) => this.incomeImpact(tx)),
      this.groupByCategory(tenantId, expenseRows, (tx) => this.expenseImpact(tx)),
    ]);
    const directCostAccountIds = new Set<string>(accounts
      .filter((account: any) => this.isDirectCostAccount(account))
      .map((account: any) => String(account.id)));
    const expenseCategoryIds = expenseRows.map((tx: any) => tx.categoryId).filter(Boolean);
    const expenseCategoriesWithAccounts = expenseCategoryIds.length
      ? await db().bookkeepingCategory.findMany({ where: { tenantId, id: { in: expenseCategoryIds } } })
      : [];
    const directCostCategoryIds = new Set<string>(expenseCategoriesWithAccounts
      .filter((category: any) => category.accountId && directCostAccountIds.has(String(category.accountId)))
      .map((category: any) => String(category.id)));
    const costOfGoodsSold = expenseRows.reduce((sum: number, tx: any) => sum + (
      directCostCategoryIds.has(String(tx.categoryId)) || directCostAccountIds.has(String(tx.accountId))
        ? this.expenseImpact(tx)
        : 0
    ), 0) + journalEffects.expenses.reduce((sum, row) => sum + (directCostAccountIds.has(row.accountId) ? row.amount : 0), 0);
    return {
      dateFrom: from,
      dateTo: to,
      currency,
      income: this.mergeReportGroups(incomeCategories, journalEffects.income),
      expenses: this.mergeReportGroups(expenseCategories, journalEffects.expenses),
      costOfGoodsSold: serializeMoney(costOfGoodsSold),
      grossProfit: serializeMoney(incomeTotal - costOfGoodsSold),
      netProfit: serializeMoney(incomeTotal - expenseTotal),
      totals: { income: serializeMoney(incomeTotal), expenses: serializeMoney(expenseTotal) },
      openingBalancesExcluded: true,
    };
  }

  async cashFlow(tenantId: string, query: Record<string, any>) {
    const { from, to } = this.dateRange(query);
    const before = new Date(from.getTime() - 1);
    const [transactions, priorTransactions, journals, priorJournals, accounts] = await Promise.all([
      this.reportTransactions(tenantId, from, to),
      this.reportTransactions(tenantId, undefined, before),
      this.reportJournals(tenantId, from, to),
      this.reportJournals(tenantId, undefined, before),
      db().bookkeepingAccount.findMany({ where: { tenantId } }),
    ]);
    const currency = this.assertReportCurrency(tenantId, accounts, [...transactions, ...priorTransactions], [...journals, ...priorJournals], true);
    const movements = this.cashMovements(transactions, journals, accounts, tenantId);
    const priorMovements = this.cashMovements(priorTransactions, priorJournals, accounts, tenantId);
    const openingBalance = (await this.legacyCashOpeningBalance(tenantId, accounts, to)).toNumber()
      + priorMovements.reduce((sum, movement) => sum + movement.moneyIn - movement.moneyOut, 0);
    const moneyIn = movements.reduce((sum, movement) => sum + movement.moneyIn, 0);
    const moneyOut = movements.reduce((sum, movement) => sum + movement.moneyOut, 0);
    const netCashMovement = serializeMoney(moneyIn - moneyOut);
    return {
      currency,
      moneyIn: serializeMoney(moneyIn),
      moneyOut: serializeMoney(moneyOut),
      netCashMovement,
      openingBalance: serializeMoney(openingBalance),
      closingBalance: serializeMoney(openingBalance + netCashMovement),
      byMonth: this.cashFlowTrend(movements),
    };
  }

  async taxSummary(tenantId: string, query: Record<string, any>) {
    const { from, to } = this.dateRange(query);
    const [invoiceAgg, expenseAgg, taxExpenseTransactions, taxCategories] = await Promise.all([
      prisma.invoice.aggregate({ where: { tenantId, issueDate: { gte: from, lte: to }, status: { notIn: ['DRAFT', 'CANCELLED'] } as any }, _sum: { taxAmount: true, subtotal: true } }),
      prisma.expense.aggregate({ where: { tenantId, paymentDate: { gte: from, lte: to }, status: { in: ['APPROVED', 'REIMBURSED'] } as any }, _sum: { amount: true } }),
      this.reportTransactions(tenantId, from, to),
      db().bookkeepingCategory.findMany({ where: { tenantId, name: 'Taxes', type: 'EXPENSE', isActive: true } }),
    ]);
    const taxCollected = toNumber(invoiceAgg._sum.taxAmount);
    const taxCategoryIds = new Set<string>(taxCategories.map((category: any) => String(category.id)));
    const taxPaid = taxExpenseTransactions
      .filter((tx: any) => tx.type === 'EXPENSE' && tx.categoryId && taxCategoryIds.has(String(tx.categoryId)))
      .reduce((sum: number, tx: any) => sum + toNumber(tx.amount), 0);
    return {
      taxCollected: serializeMoney(taxCollected),
      taxPaid: serializeMoney(taxPaid),
      netTaxEstimate: serializeMoney(taxCollected - taxPaid),
      taxableSales: serializeMoney(invoiceAgg._sum.subtotal),
      expenseBase: serializeMoney(expenseAgg._sum.amount),
    };
  }

  async balanceSheet(tenantId: string) {
    const [accounts, transactions, journals] = await Promise.all([
      db().bookkeepingAccount.findMany({ where: { tenantId } }),
      this.reportTransactions(tenantId),
      this.reportJournals(tenantId),
    ]);
    const currency = this.assertReportCurrency(tenantId, accounts, transactions, journals, true);
    const journalEffects = this.journalEffects(tenantId, journals, accounts);
    const currentEarnings = serializeMoney(
      transactions.reduce((sum: number, tx: any) => sum + this.incomeImpact(tx) - this.expenseImpact(tx), 0)
      + journalEffects.income.reduce((sum, row) => sum + row.amount, 0)
      - journalEffects.expenses.reduce((sum, row) => sum + row.amount, 0),
    );
    const summarize = (type: string) => {
      const rows = accounts.filter((a: any) => a.type === type);
      return { total: serializeMoney(rows.reduce((sum: number, a: any) => sum + toNumber(a.currentBalance), 0)), accounts: rows };
    };
    const asset = summarize('ASSET');
    const liability = summarize('LIABILITY');
    const contributedEquity = summarize('EQUITY');
    const equity = { ...contributedEquity, contributedEquity: contributedEquity.total, currentEarnings, total: serializeMoney(contributedEquity.total + currentEarnings) };
    const difference = serializeMoney(asset.total - liability.total - equity.total);
    return { currency, asset, liability, equity, difference, isBalanced: difference === 0 };
  }

  async transactionsCsv(tenantId: string, query: Record<string, any>) {
    const { from, to } = this.dateRange(query);
    const rows: any[] = await this.reportTransactions(tenantId, from, to);
    return [['Date', 'Number', 'Type', 'Description', 'Amount', 'Currency', 'Status', 'Source'].join(',')]
      .concat(rows.map((tx: any) => [tx.transactionDate?.toISOString?.() || tx.transactionDate, tx.transactionNumber, tx.type, tx.description, tx.amount, tx.currency, tx.status, tx.sourceType].map(csvEscape).join(',')))
      .join('\n');
  }

  async profitLossCsv(tenantId: string, query: Record<string, any>) {
    const report = await this.profitLoss(tenantId, query);
    const rows = [['Section', 'Category', 'Amount']];
    report.income.forEach((item: any) => rows.push(['Income', item.name, String(item.total)]));
    report.expenses.forEach((item: any) => rows.push(['Expense', item.name, String(item.total)]));
    rows.push(['Total', 'Net Profit', String(report.netProfit)]);
    return rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  }

  async syncInvoicePayment(tenantId: string, paymentId: string, client?: Prisma.TransactionClient): Promise<Record<string, any> | null> {
    if (!client) {
      await this.setupIfEmpty(tenantId);
      return this.withLedgerTransaction(undefined, (database) => this.syncInvoicePayment(tenantId, paymentId, database));
    }
    const database = db(client);
    const payment = await database.invoicePayment.findFirst({ where: { id: paymentId, tenantId }, include: { invoice: { include: { items: true } } } });
    if (!payment) return this.voidSourceTransaction(tenantId, 'INVOICE_PAYMENT', paymentId, undefined, client);
    const account = await this.defaultAccount(tenantId, 'Bank Account', database);
    const category = await this.defaultCategory(tenantId, this.invoiceIncomeCategoryName(payment), 'INCOME', database)
      || await this.defaultCategory(tenantId, 'Sales', 'INCOME', database);
    const existing = await database.bookkeepingTransaction.findFirst({ where: { tenantId, sourceType: 'INVOICE_PAYMENT', sourceId: payment.id } });
    const paymentStatus = String(payment.status || '').toUpperCase();
    const refundAmount = ledgerMoney(payment.refundAmount ?? 0);
    const voidedPayment = ['FAILED', 'VOID', 'VOIDED', 'CANCELLED', 'CANCELED'].includes(paymentStatus);
    if (paymentStatus === 'PARTIALLY_REFUNDED'
      && (refundAmount.lessThanOrEqualTo(0) || refundAmount.greaterThan(ledgerMoney(payment.amount, true)))) {
      throw new BadRequestError('Payment reversal cannot exceed the original receipt and must be positive', ErrorCodes.INVALID_INPUT);
    }
    if (voidedPayment) {
      if (existing) {
        return this.reverseOrVoidSourceTransaction(tenantId, 'INVOICE_PAYMENT', payment.id, payment.amount, paymentStatus, undefined, client);
      }
      return null;
    }
    if (paymentStatus === 'REFUNDED') {
      if (!existing) await this.createTransaction(tenantId, this.invoicePaymentTransactionData(payment, account, category), undefined, client);
      return this.createInvoicePaymentReversal(tenantId, payment.id, payment.amount, 'REFUNDED', undefined, client);
    }
    if (paymentStatus === 'PARTIALLY_REFUNDED') {
      if (!existing) await this.createTransaction(tenantId, this.invoicePaymentTransactionData(payment, account, category), undefined, client);
      return this.createInvoicePaymentReversal(tenantId, payment.id, refundAmount, 'PARTIALLY_REFUNDED', undefined, client);
    }
    const data = this.invoicePaymentTransactionData(payment, account, category);
    if (existing) {
      await this.syncPaymentReversalTarget(tenantId, existing, 0, 'REFUND_REDUCED', undefined, client);
      if (transactionDataMatches(existing, data)) return existing;
      if (isReconciled(existing)) {
        throw new BadRequestError('Reconciled payment transactions cannot be changed; post a correction instead.', ErrorCodes.INVALID_INPUT);
      }
      return this.updateTransaction(existing.id, tenantId, data, undefined, client);
    }
    return this.createTransaction(tenantId, data, undefined, client);
  }

  private invoicePaymentTransactionData(payment: Record<string, any>, account: Record<string, any> | null, category: Record<string, any> | null) {
    return {
      accountId: account?.id || null,
      categoryId: category?.id || null,
      type: 'INCOME',
      sourceType: 'INVOICE_PAYMENT',
      sourceId: payment.id,
      description: `Invoice payment ${payment.invoice?.invoiceNumber || payment.paymentNumber || payment.reference || payment.id}`,
      amount: payment.amount,
      currency: payment.invoice?.currency || 'CAD',
      transactionDate: payment.paymentDate,
      paymentMethod: payment.paymentMethod,
      reference: payment.reference || payment.paymentNumber || null,
      clientId: payment.clientId || payment.invoice?.clientId || null,
      projectId: payment.projectId || payment.invoice?.projectId || null,
      invoiceId: payment.invoiceId,
      status: 'POSTED',
      metadata: withSyncStatus({
        paymentId: payment.id,
        paymentStatus: payment.status || 'SUCCESSFUL',
        invoiceNumber: payment.invoice?.invoiceNumber || null,
        proposalId: payment.invoice?.quoteId || null,
        contractId: payment.invoice?.contractId || null,
      }, 'synced'),
      skipSourceIdempotency: true,
    };
  }

  async createInvoicePaymentReversal(tenantId: string, paymentId: string, amount: unknown, reason = 'REFUNDED', actorUserId?: string, client?: Prisma.TransactionClient): Promise<Record<string, any> | null> {
    if (!client) {
      await this.setupIfEmpty(tenantId);
      return this.withLedgerTransaction(undefined, (database) => this.createInvoicePaymentReversal(tenantId, paymentId, amount, reason, actorUserId, database));
    }
    const database = db(client);
    const payment = await database.invoicePayment.findFirst({ where: { id: paymentId, tenantId }, include: { invoice: { include: { items: true } } } });
    if (!payment) throw new NotFoundError('Invoice payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const reversalAmount = ledgerMoney(amount);
    if (reversalAmount.lessThan(0) || reversalAmount.greaterThan(ledgerMoney(payment.amount, true))) {
      throw new BadRequestError('Payment reversal cannot exceed the original receipt', ErrorCodes.INVALID_INPUT);
    }
    const original = await database.bookkeepingTransaction.findFirst({ where: { tenantId, sourceType: 'INVOICE_PAYMENT', sourceId: payment.id } });
    if (!original) {
      const account = await this.defaultAccount(tenantId, 'Bank Account', database);
      const category = await this.defaultCategory(tenantId, this.invoiceIncomeCategoryName(payment), 'INCOME', database)
        || await this.defaultCategory(tenantId, 'Sales', 'INCOME', database);
      const created = await this.createTransaction(tenantId, this.invoicePaymentTransactionData(payment, account, category), actorUserId, client);
      return this.syncPaymentReversalTarget(tenantId, created, amount, reason, actorUserId, client);
    }
    return this.syncPaymentReversalTarget(tenantId, original, amount, reason, actorUserId, client);
  }

  async syncExpense(tenantId: string, expenseId: string, client?: Prisma.TransactionClient): Promise<Record<string, any> | null> {
    if (!client) {
      await this.setupIfEmpty(tenantId);
      return this.withLedgerTransaction(undefined, (database) => this.syncExpense(tenantId, expenseId, database));
    }
    const database = db(client);
    const expense = await database.expense.findFirst({ where: { id: expenseId, tenantId } });
    if (!expense) return this.voidSourceTransaction(tenantId, 'EXPENSE', expenseId, undefined, client);
    const account = await this.defaultAccount(tenantId, 'Bank Account', database);
    const categoryName = this.expenseCategoryName(String(expense.category || 'Other Expense'));
    const category = await this.defaultCategory(tenantId, categoryName, 'EXPENSE', database) || await this.defaultCategory(tenantId, 'Other Expense', 'EXPENSE', database);
    const vendor = expense.vendor ? await this.findOrCreateVendor(tenantId, expense.vendor, database) : null;
    const existing = await database.bookkeepingTransaction.findFirst({ where: { tenantId, sourceType: 'EXPENSE', sourceId: expense.id } });
    const expenseStatus = String(expense.status || '').toUpperCase();
    const shouldVoid = ['REJECTED', 'VOID', 'VOIDED', 'DELETED', 'CANCELLED', 'CANCELED'].includes(expenseStatus);
    const posted = ['APPROVED', 'PAID', 'REIMBURSED', 'POSTED'].includes(expenseStatus);
    const data = {
      accountId: account?.id || null,
      categoryId: category?.id || null,
      vendorId: vendor?.id || null,
      type: 'EXPENSE',
      sourceType: 'EXPENSE',
      sourceId: expense.id,
      description: expense.description || expense.title,
      amount: expense.amount,
      currency: expense.currency || 'CAD',
      transactionDate: expense.paymentDate,
      paymentMethod: expense.paymentMethod,
      reference: expense.receiptNumber || null,
      expenseId: expense.id,
      status: shouldVoid ? 'VOID' : posted ? 'POSTED' : 'PENDING',
      metadata: withSyncStatus({
        expenseId: expense.id,
        expenseStatus: expense.status || null,
        expenseTitle: expense.title,
        vendor: expense.vendor || null,
        receiptNumber: expense.receiptNumber || null,
        isReimbursable: Boolean(expense.isReimbursable),
      }, shouldVoid ? 'voided' : posted ? 'synced' : 'needs_review'),
      skipSourceIdempotency: true,
    };
    if (existing) {
      if (shouldVoid) return this.voidSourceTransaction(tenantId, 'EXPENSE', expense.id, undefined, client);
      if (isReconciled(existing)) {
        if (!reconciledSourceIdentityMatches(existing, data)) {
          throw new BadRequestError('Reconciled expense transactions cannot change account, category, vendor, currency, payment date, or payment reference.', ErrorCodes.INVALID_INPUT);
        }
        return this.syncSourceCorrectionTarget(tenantId, existing, posted ? expense.amount : 0, 'EXPENSE_REDUCED', undefined, client);
      }
      if (transactionDataMatches(existing, data)) return existing;
      return this.updateTransaction(existing.id, tenantId, data, undefined, client);
    }
    if (shouldVoid) return null;
    return this.createTransaction(tenantId, data, undefined, client);
  }

  async setupIfEmpty(tenantId: string) {
    const count = await db().bookkeepingAccount.count({ where: { tenantId } });
    if (count === 0) await this.setup(tenantId);
  }

  private async nextNumber(tenantId: string, prefix: string, client?: Prisma.TransactionClient) {
    const database = db(client);
    const count = prefix === 'JE'
      ? await database.bookkeepingJournalEntry.count({ where: { tenantId } }).catch(() => 0)
      : await database.bookkeepingTransaction.count({ where: { tenantId } }).catch(() => 0);
    const entropy = randomUUID().replace(/-/g, '').slice(0, 8);
    return `${prefix}-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}-${entropy}`;
  }

  private async defaultAccount(tenantId: string, name: string, client?: Prisma.TransactionClient) {
    return db(client).bookkeepingAccount.findFirst({ where: { tenantId, name, isActive: true } });
  }

  private async defaultCategory(tenantId: string, name: string, type: string, client?: Prisma.TransactionClient) {
    return db(client).bookkeepingCategory.findFirst({ where: { tenantId, name, type, isActive: true } });
  }

  private async findOrCreateVendor(tenantId: string, name: string, client?: Prisma.TransactionClient) {
    const database = db(client);
    if (typeof database.bookkeepingVendor.upsert === 'function') {
      return database.bookkeepingVendor.upsert({
        where: { tenantId_name: { tenantId, name } },
        update: {},
        create: { tenantId, name, isActive: true },
      });
    }
    const existing = await database.bookkeepingVendor.findFirst({ where: { tenantId, name } });
    return existing || database.bookkeepingVendor.create({ data: { tenantId, name, isActive: true } });
  }

  private expenseCategoryName(value: string) {
    const normalized = value.replace(/_/g, ' ').toLowerCase();
    if (normalized.includes('software')) return 'Software';
    if (normalized.includes('marketing')) return 'Marketing';
    if (normalized.includes('travel')) return 'Travel';
    if (normalized.includes('meal')) return 'Meals';
    if (normalized.includes('rent')) return 'Rent';
    if (normalized.includes('util')) return 'Utilities';
    if (normalized.includes('insurance')) return 'Insurance';
    if (normalized.includes('office')) return 'Office Supplies';
    if (normalized.includes('labor')) return 'Labor';
    if (normalized.includes('salar')) return 'Labor';
    if (normalized.includes('material')) return 'Materials';
    return 'Other Expense';
  }

  private invoiceIncomeCategoryName(payment: Record<string, any>) {
    if (payment.subscriptionId) return 'Subscriptions';
    const descriptions = Array.isArray(payment.invoice?.items)
      ? payment.invoice.items.map((item: any) => String(item.description || '')).join(' ').toLowerCase()
      : '';
    if (descriptions.includes('subscription') || descriptions.includes('monthly') || descriptions.includes('recurring')) return 'Subscriptions';
    if (descriptions.includes('service') || descriptions.includes('consult') || descriptions.includes('support') || descriptions.includes('implementation')) return 'Services';
    return 'Sales';
  }

  private dateRange(query: Record<string, any>) {
    const now = new Date();
    const from = query.dateFrom ? new Date(query.dateFrom) : new Date(now.getFullYear(), 0, 1);
    const to = query.dateTo ? new Date(query.dateTo) : now;
    if (query.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(String(query.dateTo))) {
      to.setUTCHours(23, 59, 59, 999);
    }
    return { from, to };
  }

  private reportTransactions(tenantId: string, from?: Date, to?: Date): Promise<any[]> {
    return db().bookkeepingTransaction.findMany({
      where: {
        tenantId,
        ...(from || to ? { transactionDate: { ...(from && { gte: from }), ...(to && { lte: to }) } } : {}),
        status: { in: ['POSTED', 'RECONCILED'] },
      },
      orderBy: { transactionDate: 'asc' },
    });
  }

  private reportJournals(tenantId: string, from?: Date, to?: Date): Promise<any[]> {
    return db().bookkeepingJournalEntry.findMany({
      where: {
        tenantId,
        status: 'POSTED',
        OR: [
          { sourceType: null },
          { sourceType: { notIn: [TRANSACTION_JOURNAL_SOURCE, TRANSFER_JOURNAL_SOURCE] } },
        ],
        ...(from || to ? { entryDate: { ...(from && { gte: from }), ...(to && { lte: to }) } } : {}),
      },
      include: { lines: true },
      orderBy: { entryDate: 'asc' },
    });
  }

  private async legacyCashOpeningBalance(tenantId: string, accounts: any[], asOf: Date): Promise<Prisma.Decimal> {
    const entries = await db().bookkeepingJournalEntry.findMany({
      where: { tenantId, sourceType: OPENING_JOURNAL_SOURCE, status: 'POSTED' },
      select: { sourceId: true },
    });
    const datedAccountIds = new Set(entries.map((entry: any) => String(entry.sourceId)));
    return accounts.filter((account: any) => this.isCashAccount(account)
      && !datedAccountIds.has(String(account.id))
      && (!account.createdAt || new Date(account.createdAt).getTime() <= asOf.getTime()))
      .reduce((sum: Prisma.Decimal, account: any) => sum.plus(ledgerMoney(account.openingBalance)), ledgerMoney(0));
  }

  private isCashAccount(account: any) {
    return account.type === 'ASSET' && (account.isBankAccount
      || ['CHECKING', 'SAVINGS', 'CASH'].includes(String(account.subtype || '').toUpperCase())
      || ['Cash', 'Bank Account'].includes(account.name));
  }

  private isDirectCostAccount(account: any) {
    return account.type === 'EXPENSE' && (
      String(account.code || '').startsWith('5')
      || /cost of goods sold|direct costs?/i.test(`${account.name || ''} ${account.subtype || ''}`)
    );
  }

  private assertReportCurrency(tenantId: string, accounts: any[], transactions: any[], journals: any[], includeBalances = false) {
    const accountById = new Map<string, any>(accounts.map((account: any) => [String(account.id), account]));
    const currencies = new Set<string>();
    const currencyOf = (value: unknown) => String(value || 'CAD').toUpperCase();
    if (includeBalances) {
      for (const account of accounts) {
        if (toNumber(account.openingBalance) !== 0 || toNumber(account.currentBalance) !== 0) currencies.add(currencyOf(account.currency));
      }
    }
    for (const tx of transactions) {
      if (toNumber(tx.amount) === 0) continue;
      const currency = currencyOf(tx.currency);
      const account = tx.accountId ? accountById.get(String(tx.accountId)) : null;
      if (tx.accountId && !account) {
        throw new BadRequestError('Posted transaction references an account outside this tenant', ErrorCodes.INVALID_INPUT);
      }
      if (account && currencyOf(account.currency) !== currency) {
        throw new BadRequestError('Transaction currency does not match its account currency', ErrorCodes.INVALID_INPUT);
      }
      currencies.add(currency);
    }
    for (const entry of journals) {
      for (const line of entry.lines || []) {
        if (line.tenantId && line.tenantId !== tenantId) throw new BadRequestError('Journal line belongs to another tenant', ErrorCodes.INVALID_INPUT);
        const account = accountById.get(String(line.accountId));
        if (!account) throw new BadRequestError('Posted journal references an account outside this tenant', ErrorCodes.INVALID_INPUT);
        if (toNumber(line.debit) !== 0 || toNumber(line.credit) !== 0) currencies.add(currencyOf(account.currency));
      }
    }
    if (currencies.size > 1) {
      throw new BadRequestError('Mixed-currency reports require recorded exchange conversions', ErrorCodes.INVALID_INPUT);
    }
    return currencies.values().next().value || currencyOf(accounts[0]?.currency);
  }

  private journalEffects(tenantId: string, journals: any[], accounts: any[]) {
    const accountById = new Map<string, any>(accounts.map((account: any) => [String(account.id), account]));
    const income: Array<{ accountId: string; name: string; amount: number; date: Date }> = [];
    const expenses: Array<{ accountId: string; name: string; amount: number; date: Date }> = [];
    for (const entry of journals) {
      for (const line of entry.lines || []) {
        if (line.tenantId && line.tenantId !== tenantId) throw new BadRequestError('Journal line belongs to another tenant', ErrorCodes.INVALID_INPUT);
        const account = accountById.get(String(line.accountId));
        if (!account) throw new BadRequestError('Posted journal references an account outside this tenant', ErrorCodes.INVALID_INPUT);
        const amount = account.type === 'INCOME'
          ? serializeMoney(toNumber(line.credit) - toNumber(line.debit))
          : account.type === 'EXPENSE'
            ? serializeMoney(toNumber(line.debit) - toNumber(line.credit))
            : 0;
        if (amount === 0) continue;
        const row = { accountId: String(account.id), name: String(account.name), amount, date: new Date(entry.entryDate) };
        if (account.type === 'INCOME') income.push(row);
        if (account.type === 'EXPENSE') expenses.push(row);
      }
    }
    return { income, expenses };
  }

  private mergeReportGroups(groups: Array<{ name: string; total: number }>, journalRows: Array<{ name: string; amount: number }>) {
    const totals = new Map<string, number>(groups.map((group) => [group.name, group.total]));
    for (const row of journalRows) totals.set(row.name, (totals.get(row.name) || 0) + row.amount);
    return Array.from(totals.entries()).map(([name, total]) => ({ name, total: serializeMoney(total) }));
  }

  private withJournalProfitLossRows(transactions: any[], effects: ReturnType<BookkeepingService['journalEffects']>) {
    return transactions.concat(
      effects.income.map((row) => ({ type: 'INCOME', amount: row.amount, status: 'POSTED', transactionDate: row.date })),
      effects.expenses.map((row) => ({ type: 'EXPENSE', amount: row.amount, status: 'POSTED', transactionDate: row.date })),
    );
  }

  private cashMovements(transactions: any[], journals: any[], accounts: any[], tenantId: string) {
    const cashAccountIds = new Set<string>(accounts.filter((account: any) => this.isCashAccount(account)).map((account: any) => String(account.id)));
    const cashTransferLegs = new Map<string, Set<string>>();
    for (const tx of transactions) {
      if (tx.type !== 'TRANSFER' || tx.sourceType !== 'TRANSFER' || !tx.sourceId) continue;
      const match = String(tx.sourceId).match(/^(.*):(in|out)$/);
      if (!match) continue;
      const legs = cashTransferLegs.get(match[1]) || new Set<string>();
      if (cashAccountIds.has(String(tx.accountId))) legs.add(match[2]);
      cashTransferLegs.set(match[1], legs);
    }

    const movements: Array<{ date: Date; moneyIn: number; moneyOut: number }> = [];
    for (const tx of transactions) {
      if (!cashAccountIds.has(String(tx.accountId))) continue;
      let moneyIn = this.cashInImpact(tx);
      let moneyOut = this.cashOutImpact(tx);
      if (tx.type === 'TRANSFER' && tx.sourceType === 'TRANSFER') {
        const match = String(tx.sourceId || '').match(/^(.*):(in|out)$/);
        if (!match) throw new BadRequestError('Transfer ledger leg has no direction', ErrorCodes.INVALID_INPUT);
        const legs = cashTransferLegs.get(match[1]);
        if (legs?.has('in') && legs.has('out')) continue;
        moneyIn = match[2] === 'in' ? toNumber(tx.amount) : 0;
        moneyOut = match[2] === 'out' ? toNumber(tx.amount) : 0;
      } else if (tx.type === 'TRANSFER' && ['IN', 'OUT'].includes(tx.metadata?.transferDirection)) {
        moneyIn = tx.metadata.transferDirection === 'IN' ? toNumber(tx.amount) : 0;
        moneyOut = tx.metadata.transferDirection === 'OUT' ? toNumber(tx.amount) : 0;
      }
      if (moneyIn || moneyOut) movements.push({ date: new Date(tx.transactionDate), moneyIn, moneyOut });
    }

    const accountById = new Map<string, any>(accounts.map((account: any) => [String(account.id), account]));
    for (const entry of journals) {
      let cashDelta = 0;
      for (const line of entry.lines || []) {
        if (line.tenantId && line.tenantId !== tenantId) throw new BadRequestError('Journal line belongs to another tenant', ErrorCodes.INVALID_INPUT);
        const account = accountById.get(String(line.accountId));
        if (!account) throw new BadRequestError('Posted journal references an account outside this tenant', ErrorCodes.INVALID_INPUT);
        if (cashAccountIds.has(String(line.accountId))) cashDelta += toNumber(line.debit) - toNumber(line.credit);
      }
      cashDelta = serializeMoney(cashDelta);
      if (cashDelta) movements.push({ date: new Date(entry.entryDate), moneyIn: Math.max(cashDelta, 0), moneyOut: Math.max(-cashDelta, 0) });
    }
    return movements;
  }

  private monthlyTrend(transactions: any[], type: string) {
    const map = new Map<string, number>();
    transactions.filter((tx: any) => type === 'INCOME' ? this.incomeImpact(tx) !== 0 : this.expenseImpact(tx) !== 0).forEach((tx: any) => {
      const date = new Date(tx.transactionDate);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      map.set(key, (map.get(key) || 0) + (type === 'INCOME' ? this.incomeImpact(tx) : this.expenseImpact(tx)));
    });
    return Array.from(map.entries()).map(([month, total]) => ({ month, total: serializeMoney(total) }));
  }

  private cashFlowTrend(movements: Array<{ date: Date; moneyIn: number; moneyOut: number }>) {
    const map = new Map<string, { in: number; out: number }>();
    movements.forEach((movement) => {
      const date = movement.date;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      const current = map.get(key) || { in: 0, out: 0 };
      current.in += movement.moneyIn;
      current.out += movement.moneyOut;
      map.set(key, current);
    });
    return Array.from(map.entries()).map(([month, value]) => ({ month, moneyIn: serializeMoney(value.in), moneyOut: serializeMoney(value.out), net: serializeMoney(value.in - value.out) }));
  }

  private async groupByCategory(tenantId: string, transactions: any[], amountFor: (tx: any) => number = (tx) => toNumber(tx.amount)) {
    const categories = await db().bookkeepingCategory.findMany({ where: { tenantId, id: { in: transactions.map((tx: any) => tx.categoryId).filter(Boolean) } } });
    const names = new Map<string, string>(categories.map((category: any) => [String(category.id), String(category.name)]));
    const map = new Map<string, number>();
    transactions.forEach((tx: any) => {
      const name = names.get(tx.categoryId) || 'Uncategorized';
      map.set(name, (map.get(name) || 0) + amountFor(tx));
    });
    return Array.from(map.entries()).map(([name, total]) => ({ name, total: serializeMoney(total) }));
  }

  private async topCategories(tenantId: string, type: string, from: Date, to: Date) {
    const [transactions, journals, accounts] = await Promise.all([
      this.reportTransactions(tenantId, from, to),
      this.reportJournals(tenantId, from, to),
      db().bookkeepingAccount.findMany({ where: { tenantId } }),
    ]);
    const categories = await this.groupByCategory(
      tenantId,
      transactions.filter((tx: any) => type === 'INCOME' ? this.incomeImpact(tx) !== 0 : this.expenseImpact(tx) !== 0),
      (tx) => type === 'INCOME' ? this.incomeImpact(tx) : this.expenseImpact(tx),
    );
    const effects = this.journalEffects(tenantId, journals, accounts);
    return this.mergeReportGroups(categories, type === 'INCOME' ? effects.income : effects.expenses);
  }

  private async topCustomersByIncome(tenantId: string, from: Date, to: Date) {
    const rows = await this.reportTransactions(tenantId, from, to);
    const clientIds = rows.filter((tx: any) => this.incomeImpact(tx) !== 0 && tx.clientId).map((tx: any) => tx.clientId);
    const clients = await prisma.client.findMany({ where: { tenantId, id: { in: clientIds } }, select: { id: true, clientName: true, companyName: true } });
    const names = new Map<string, string>(clients.map((client: any) => [String(client.id), String(client.companyName || client.clientName || 'Unknown')]));
    const map = new Map<string, number>();
    rows.filter((tx: any) => this.incomeImpact(tx) !== 0 && tx.clientId).forEach((tx: any) => map.set(names.get(tx.clientId) || 'Unknown', (map.get(names.get(tx.clientId) || 'Unknown') || 0) + this.incomeImpact(tx)));
    return Array.from(map.entries()).map(([name, total]) => ({ name, total: serializeMoney(total) })).sort((a, b) => b.total - a.total).slice(0, 5);
  }

  private async topVendorsBySpend(tenantId: string, from: Date, to: Date) {
    const rows = await this.reportTransactions(tenantId, from, to);
    const vendorIds = rows.filter((tx: any) => tx.type === 'EXPENSE' && tx.vendorId).map((tx: any) => tx.vendorId);
    const vendors = await db().bookkeepingVendor.findMany({ where: { tenantId, id: { in: vendorIds } } });
    const names = new Map<string, string>(vendors.map((vendor: any) => [String(vendor.id), String(vendor.name)]));
    const map = new Map<string, number>();
    rows.filter((tx: any) => tx.type === 'EXPENSE' && tx.vendorId).forEach((tx: any) => map.set(names.get(tx.vendorId) || 'Unknown', (map.get(names.get(tx.vendorId) || 'Unknown') || 0) + toNumber(tx.amount)));
    return Array.from(map.entries()).map(([name, total]) => ({ name, total: serializeMoney(total) })).sort((a, b) => b.total - a.total).slice(0, 5);
  }

  private isIncomeRefund(tx: any) {
    if (tx.type !== 'REFUND') return false;
    const originalSourceType = String(tx.metadata?.originalSourceType || '');
    const sourceType = String(tx.sourceType || '');
    return originalSourceType === 'INVOICE_PAYMENT'
      || sourceType === 'INVOICE_PAYMENT_REVERSAL'
      || sourceType.startsWith('INVOICE_PAYMENT_');
  }

  private incomeImpact(tx: any) {
    if (tx.status === 'VOID') return 0;
    if (tx.type === 'INCOME') return toNumber(tx.amount);
    if (this.isIncomeRefund(tx)) return -toNumber(tx.amount);
    return 0;
  }

  private expenseImpact(tx: any) {
    if (tx.status === 'VOID') return 0;
    if (tx.type === 'EXPENSE' || tx.type === 'PAYROLL' || tx.type === 'TAX_PAYMENT') return toNumber(tx.amount);
    if ((tx.type === 'REFUND' && !this.isIncomeRefund(tx)) || tx.type === 'CASHBACK') return -toNumber(tx.amount);
    if (tx.type === 'ADJUSTMENT' && tx.metadata?.originalSourceType === 'EXPENSE') return -toNumber(tx.amount);
    return 0;
  }

  private cashInImpact(tx: any) {
    if (tx.status === 'VOID') return 0;
    if (tx.type === 'INCOME' || (tx.type === 'REFUND' && !this.isIncomeRefund(tx)) || tx.type === 'CASHBACK' || tx.type === 'OWNER_CONTRIBUTION' || tx.type === 'LOAN_PRINCIPAL') return toNumber(tx.amount);
    if (tx.type === 'ADJUSTMENT' && tx.metadata?.originalSourceType === 'EXPENSE') return toNumber(tx.amount);
    return 0;
  }

  private cashOutImpact(tx: any) {
    if (tx.status === 'VOID') return 0;
    if (tx.type === 'EXPENSE' || this.isIncomeRefund(tx) || tx.type === 'PAYROLL' || tx.type === 'TAX_PAYMENT' || tx.type === 'OWNER_DRAW' || tx.type === 'LOAN_PAYMENT' || tx.type === 'CREDIT_CARD_PAYMENT') return toNumber(tx.amount);
    return 0;
  }

  private async canPostImportedRow(tenantId: string, row: Record<string, any>, database: any): Promise<boolean> {
    if (!row.accountId || !row.categoryId) return false;
    const [cashAccount, category] = await Promise.all([
      database.bookkeepingAccount.findFirst({ where: { id: row.accountId, tenantId, isActive: true } }),
      database.bookkeepingCategory.findFirst({ where: { id: row.categoryId, tenantId, isActive: true } }),
    ]);
    if (!cashAccount || !category?.accountId) return false;
    const offsetAccount = await database.bookkeepingAccount.findFirst({ where: { id: category.accountId, tenantId, isActive: true } });
    const currency = String(row.currency || 'CAD').toUpperCase();
    const validFundingAccount = cashAccount.type === 'ASSET'
      || (row.type === 'EXPENSE' && isCreditCardLiability(cashAccount));
    return validFundingAccount && category.type === row.type
      && offsetAccount?.type === row.type && cashAccount.id !== offsetAccount.id
      && String(cashAccount.currency || 'CAD').toUpperCase() === currency
      && String(offsetAccount.currency || 'CAD').toUpperCase() === currency;
  }

  async importTransactions(tenantId: string, payload: any, actorUserId?: string) {
    const { accountsToCreate = [], vendorsToCreate = [], categoriesToCreate = [], transactions = [] } = payload;
    const strategy = payload.duplicateStrategy || 'SKIP';
    if (!['SKIP', 'REPLACE', 'IMPORT_ALL'].includes(strategy)) {
      throw new BadRequestError('Invalid duplicate strategy', ErrorCodes.INVALID_INPUT);
    }

    const result = await this.withLedgerTransaction(undefined, async (database) => {
      const mappedAccounts: Record<string, string> = {};
      const mappedVendors: Record<string, string> = {};
      const mappedCategories: Record<string, string> = {};
      const counts = { createdCount: 0, skippedCount: 0, replacedCount: 0, needsReviewCount: 0, newAccounts: 0, newVendors: 0, newCategories: 0 };

      for (const account of accountsToCreate) {
        let existing = await database.bookkeepingAccount.findFirst({ where: { tenantId, name: account.name } });
        if (!existing) {
          existing = await database.bookkeepingAccount.create({
            data: { tenantId, name: account.name, type: account.type, isBankAccount: account.isBankAccount || false, openingBalance: 0, currentBalance: 0 },
          });
          counts.newAccounts += 1;
        }
        mappedAccounts[account.tempId] = existing.id;
      }

      for (const vendor of vendorsToCreate) {
        let existing = await database.bookkeepingVendor.findFirst({ where: { tenantId, name: vendor.name } });
        if (!existing) {
          existing = await database.bookkeepingVendor.create({ data: { tenantId, name: vendor.name } });
          counts.newVendors += 1;
        }
        mappedVendors[vendor.tempId] = existing.id;
      }

      for (const category of categoriesToCreate) {
        let existing = await database.bookkeepingCategory.findFirst({ where: { tenantId, name: category.name, type: category.type } });
        if (!existing) {
          existing = await database.bookkeepingCategory.create({ data: { tenantId, name: category.name, type: category.type } });
          counts.newCategories += 1;
        }
        mappedCategories[category.tempId] = existing.id;
      }

      const occurrences = new Map<string, number>();
      for (const row of transactions) {
        const accountId = mappedAccounts[row.accountId] || row.accountId;
        const vendorId = mappedVendors[row.vendorId] || row.vendorId || null;
        const categoryId = mappedCategories[row.categoryId] || row.categoryId || null;
        if (!accountId) throw new BadRequestError('An imported transaction needs an account', ErrorCodes.INVALID_INPUT);
        if (!importTransactionDate.safeParse(row.transactionDate).success) {
          throw new BadRequestError('Imported transactions need a positive amount and valid date', ErrorCodes.INVALID_INPUT);
        }
        const importAmount = ledgerMoneyString(row.amount, true);

        const fingerprint = createHash('sha256').update(JSON.stringify([
          accountId, row.type, String(row.currency || 'CAD').toUpperCase(),
          importAmount, new Date(row.transactionDate).toISOString().slice(0, 10),
          String(row.description).trim().toLowerCase(), String(row.reference || '').trim().toLowerCase(),
        ])).digest('hex');
        const occurrence = (occurrences.get(fingerprint) || 0) + 1;
        occurrences.set(fingerprint, occurrence);
        const sourceId = strategy === 'IMPORT_ALL' ? `${fingerprint}:${randomUUID()}` : `${fingerprint}:${occurrence}`;
        const existing = strategy === 'IMPORT_ALL' ? null : await database.bookkeepingTransaction.findFirst({
          where: { tenantId, sourceType: 'CSV_IMPORT', sourceId },
        });
        if (existing && strategy === 'SKIP') {
          counts.skippedCount += 1;
          continue;
        }
        const postingReady = await this.canPostImportedRow(tenantId, { accountId, categoryId, currency: row.currency, type: row.type }, database);
        const data = {
          description: row.description,
          amount: importAmount,
          currency: row.currency || 'CAD',
          transactionDate: row.transactionDate,
          type: row.type,
          accountId,
          categoryId,
          vendorId,
          reference: row.reference || null,
          paymentMethod: row.paymentMethod || null,
          status: postingReady ? 'POSTED' : 'PENDING',
          sourceType: 'CSV_IMPORT',
          sourceId,
          metadata: {
            importFingerprint: fingerprint,
            importOccurrence: occurrence,
            syncStatus: postingReady ? 'synced' : 'needs_review',
            ...(!postingReady ? { postingIssue: CSV_IMPORT_REVIEW_REASON } : {}),
          },
        };
        if (existing && strategy === 'REPLACE') {
          if (existing.status === 'POSTED' && !existing.journalEntryId) {
            throw new BadRequestError('Historical single-sided imports cannot be replaced; preserve the old row and import a mapped correction', ErrorCodes.INVALID_INPUT);
          }
          if (existing.status === 'POSTED' && !postingReady) {
            throw new BadRequestError('A posted import cannot be replaced with an unmapped pending row', ErrorCodes.INVALID_INPUT);
          }
          await this.updateTransaction(existing.id, tenantId, data, actorUserId, database);
          counts.replacedCount += 1;
          if (!postingReady) counts.needsReviewCount += 1;
          continue;
        }
        await this.createTransaction(tenantId, data, actorUserId, database);
        counts.createdCount += 1;
        if (!postingReady) counts.needsReviewCount += 1;
      }

      return counts;
    });

    activityLogger.log({ tenantId, entityType: 'BookkeepingImport', entityId: tenantId, action: 'CREATE', module: 'bookkeeping', description: 'Imported bookkeeping transactions', userId: actorUserId, metadata: result });
    return { success: true, ...result };
  }


  async deleteTransaction(id: string, tenantId: string, actorUserId?: string) {
    let existing: any;
    await this.withLedgerTransaction(undefined, async (database) => {
      existing = await database.bookkeepingTransaction.findUnique({ where: { id, tenantId } });
      if (!existing) throw new Error('Transaction not found');
      if (isReconciled(existing)) {
        throw new BadRequestError('Unreconcile this transaction before deleting it.', ErrorCodes.INVALID_INPUT);
      }
      if (existing.sourceType && existing.sourceType !== 'MANUAL') {
        throw new BadRequestError('Synced transactions cannot be deleted. Void the transaction or update its source record instead.', ErrorCodes.INVALID_INPUT);
      }

      if (existing.accountId && existing.status === 'POSTED') await this.reverseTransactionBalance(existing, database);
      await database.bookkeepingTransaction.delete({ where: { id, tenantId } });
    });
    activityLogger.log({
      tenantId,
      entityType: 'BookkeepingTransaction',
      entityId: id,
      action: 'DELETE',
      module: 'bookkeeping',
      description: `Deleted manual bookkeeping transaction "${existing.description}"`,
      userId: actorUserId,
      metadata: { amount: serializeMoney(existing.amount), type: existing.type },
    });
    return { success: true };
  }

  async bulkDeleteTransactions(ids: string[], tenantId: string, actorUserId?: string) {
    let deletedCount = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    for (const id of ids) {
      try {
        await this.deleteTransaction(id, tenantId, actorUserId);
        deletedCount++;
      } catch (err: any) {
        skipped.push({ id, reason: err?.message || 'Delete failed' });
      }
    }
    return { success: skipped.length === 0, deletedCount, skippedCount: skipped.length, skipped };
  }

  private async getImportStats(tenantId: string) {
    try {
      const [activeSessions, totalRawTxs, rawStatusCounts, importedFiles, transferCount] = await Promise.all([
        db().importSession.count({ where: { tenantId, status: { in: ['DRAFT', 'PROCESSING', 'REVIEW'] } } }).catch(() => 0),
        db().rawTransaction.count({ where: { tenantId } }).catch(() => 0),
        db().rawTransaction.groupBy({ by: ['status'], where: { tenantId }, _count: true }).catch(() => []),
        db().uploadedFile.count({ where: { tenantId } }).catch(() => 0),
        db().bookkeepingTransaction.count({ where: { tenantId, isTransfer: true } }).catch(() => 0),
      ]);

      const statusMap: Record<string, number> = {};
      for (const s of rawStatusCounts) statusMap[s.status] = s._count;

      const categorized = (statusMap['CATEGORIZED'] || 0) + (statusMap['MATCHED'] || 0) + (statusMap['FINALIZED'] || 0);
      const aiCategorizedPercent = totalRawTxs > 0 ? Math.round((categorized / totalRawTxs) * 100) : 0;

      return {
        pendingMatches: statusMap['PENDING_MATCH'] || statusMap['MATCHED'] || 0,
        internalTransfers: transferCount,
        aiCategorizedPercent,
        needsReview: statusMap['NEEDS_REVIEW'] || 0,
        duplicateTransactions: statusMap['SKIPPED'] || 0,
        creditCardRepayments: 0, // will be computed from transfer data in future
        importedFiles,
        activeSessions,
      };
    } catch {
      return {
        pendingMatches: 0, internalTransfers: 0, aiCategorizedPercent: 0,
        needsReview: 0, duplicateTransactions: 0, creditCardRepayments: 0,
        importedFiles: 0, activeSessions: 0,
      };
    }
  }
}

export const bookkeepingService = new BookkeepingService();
