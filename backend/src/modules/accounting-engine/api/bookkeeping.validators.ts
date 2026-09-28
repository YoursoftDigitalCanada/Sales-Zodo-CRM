import { z } from 'zod';
import {
  BOOKKEEPING_ACCOUNT_TYPES,
  BOOKKEEPING_CATEGORY_TYPES,
  BOOKKEEPING_JOURNAL_STATUSES,
  BOOKKEEPING_RECURRING_FREQUENCIES,
  BOOKKEEPING_TRANSACTION_TYPES,
} from '../api/bookkeeping.dto';
import { ledgerMoney } from '../ledger/ledger-money';

const uuid = z.string().uuid();
const optionalUuid = uuid.optional().nullable();
const moneyInput = z.union([z.number().finite(), z.string().trim().regex(/^-?\d+(?:\.\d{1,2})?$/)]);
const money = moneyInput.refine((value) => {
  try { ledgerMoney(value); return true; } catch { return false; }
}, 'Enter a valid cent-precision amount');
export const positiveMoney = money.refine((value) => {
  try { return ledgerMoney(value).greaterThan(0); } catch { return false; }
}, 'Amount must be greater than zero');
const isValidDateValue = (value: string) => {
  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T| )/);
  if (isoDate) {
    const [, year, month, day] = isoDate.map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (!(parsed.getUTCFullYear() === year
      && parsed.getUTCMonth() === month - 1
      && parsed.getUTCDate() === day)) return false;
  }
  return !Number.isNaN(Date.parse(value));
};
export const dateString = z.string().trim().min(1).refine(isValidDateValue, 'Enter a valid date');
const jsonObject = z.record(z.any()).default({});
const directTransactionStatus = z.enum(['PENDING', 'POSTED']);
const emptyStringAsUndefined = (value: unknown) => (
  typeof value === 'string' && value.trim() === '' ? undefined : value
);
const optionalQueryUuid = z.preprocess(emptyStringAsUndefined, uuid.optional());
const optionalQueryDate = z.preprocess(emptyStringAsUndefined, dateString.optional());
const optionalText = (max: number) =>
  z.preprocess(
    (value) => {
      if (typeof value !== 'string') return value;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    z.string().max(max).optional().nullable()
  );
const optionalEmail = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  },
  z.string().email('Enter a valid email address').optional().nullable()
);

export const idSchema = z.object({ params: z.object({ id: uuid }) });

export const listQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(5000).default(50),
    search: z.string().trim().max(200).optional(),
    type: z.string().optional(),
    status: z.string().optional(),
    accountId: optionalQueryUuid,
    categoryId: optionalQueryUuid,
    vendorId: optionalQueryUuid,
    sourceType: z.string().optional(),
    dateFrom: optionalQueryDate,
    dateTo: optionalQueryDate,
    sortBy: z.enum([
      'createdAt', 'updatedAt', 'name', 'code', 'type', 'status', 'transactionDate',
      'amount', 'entryDate', 'statementDate', 'nextRunAt', 'transferDate',
    ]).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
});

export const reportQuerySchema = z.object({
  query: z.object({
    dateFrom: optionalQueryDate,
    dateTo: optionalQueryDate,
    accountId: optionalQueryUuid,
    categoryId: optionalQueryUuid,
    vendorId: optionalQueryUuid,
  }).refine((query) => {
    if (!query.dateFrom || !query.dateTo) return true;
    return new Date(query.dateFrom).getTime() <= new Date(query.dateTo).getTime();
  }, { message: 'dateFrom must be before or equal to dateTo', path: ['dateTo'] }),
});

export const createAccountSchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    code: z.string().max(40).optional().nullable(),
    type: z.enum(BOOKKEEPING_ACCOUNT_TYPES),
    subtype: z.string().max(100).optional().nullable(),
    currency: z.string().length(3).default('CAD'),
    openingBalance: money.default(0),
    openingBalanceDate: dateString.optional(),
    institutionName: z.string().max(160).optional().nullable(),
    accountNumberLast4: z.string().max(8).optional().nullable(),
    isBankAccount: z.boolean().default(false),
  }),
});

export const updateAccountSchema = z.object({ body: createAccountSchema.shape.body.partial().extend({ isActive: z.boolean().optional() }) });

export const createCategorySchema = z.object({
  body: z.object({
    name: z.string().min(1).max(120),
    type: z.enum(BOOKKEEPING_CATEGORY_TYPES),
    accountId: optionalUuid,
    color: z.string().max(32).optional().nullable(),
  }),
});

export const updateCategorySchema = z.object({ body: createCategorySchema.shape.body.partial().extend({ isActive: z.boolean().optional() }) });

export const createVendorSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name is required').max(180),
    email: optionalEmail,
    phone: optionalText(40),
    website: optionalText(255),
    address: optionalText(500),
    taxId: optionalText(80),
    notes: optionalText(2000),
  }),
});

export const updateVendorSchema = z.object({ body: createVendorSchema.shape.body.partial().extend({ isActive: z.boolean().optional() }) });

export const createTransactionSchema = z.object({
  body: z.object({
    accountId: optionalUuid,
    categoryId: optionalUuid,
    vendorId: optionalUuid,
    type: z.enum(BOOKKEEPING_TRANSACTION_TYPES),
    description: z.string().min(1).max(500),
    amount: positiveMoney,
    currency: z.string().length(3).default('CAD'),
    transactionDate: dateString,
    paymentMethod: z.string().max(60).optional().nullable(),
    reference: z.string().max(120).optional().nullable(),
    clientId: optionalUuid,
    projectId: optionalUuid,
    invoiceId: optionalUuid,
    expenseId: optionalUuid,
    fileId: optionalUuid,
    status: directTransactionStatus.default('POSTED'),
    metadata: jsonObject.optional(),
  }),
});

export const updateTransactionSchema = z.object({ body: createTransactionSchema.shape.body.partial() });

export const attachReceiptSchema = z.object({ body: z.object({ fileId: uuid }) });
export const reconcileTransactionSchema = z.object({ body: z.object({ reconciliationId: optionalUuid }).optional().default({}) });

export const createTransferSchema = z.object({
  body: z.object({
    fromAccountId: uuid,
    toAccountId: uuid,
    amount: positiveMoney,
    currency: z.string().length(3).default('CAD'),
    transferDate: dateString,
    reference: z.string().max(120).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
  }),
});

const journalLine = z.object({
  accountId: uuid,
  debit: money.default(0),
  credit: money.default(0),
  description: z.string().max(500).optional().nullable(),
});

export const createJournalEntrySchema = z.object({
  body: z.object({
    description: z.string().min(1).max(500),
    entryDate: dateString,
    sourceType: z.string().max(80).optional().nullable(),
    sourceId: z.string().max(120).optional().nullable(),
    status: z.enum(BOOKKEEPING_JOURNAL_STATUSES).default('DRAFT'),
    lines: z.array(journalLine).min(2),
  }),
});

export const updateJournalEntrySchema = z.object({ body: createJournalEntrySchema.shape.body.partial() });

export const createReconciliationSchema = z.object({
  body: z.object({
    accountId: uuid,
    statementDate: dateString,
    statementStartingBalance: money.default(0),
    statementEndingBalance: money,
    notes: z.string().max(2000).optional().nullable(),
    transactionIds: z.array(uuid).optional().default([]),
  }),
});

export const updateReconciliationSchema = z.object({
  body: createReconciliationSchema.shape.body.partial().extend({ status: z.never().optional() }),
});

export const createRecurringRuleSchema = z.object({
  body: z.object({
    type: z.enum(['INCOME', 'EXPENSE']),
    name: z.string().min(1).max(160),
    description: z.string().max(500).optional().nullable(),
    amount: positiveMoney,
    currency: z.string().length(3).default('CAD'),
    accountId: optionalUuid,
    categoryId: optionalUuid,
    vendorId: optionalUuid,
    clientId: optionalUuid,
    projectId: optionalUuid,
    frequency: z.enum(BOOKKEEPING_RECURRING_FREQUENCIES),
    nextRunAt: dateString,
    endAt: dateString.optional().nullable(),
    metadata: jsonObject.optional(),
  }),
});

export const updateRecurringRuleSchema = z.object({ body: createRecurringRuleSchema.shape.body.partial().extend({ isActive: z.boolean().optional() }) });
