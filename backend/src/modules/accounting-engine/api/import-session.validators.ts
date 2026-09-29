import { z } from 'zod';
import { IMPORT_SESSION_STATUSES, RAW_TRANSACTION_STATUSES } from './bookkeeping.dto';

const validDate = z.string().trim().refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid date');

export const createSessionSchema = z.object({
  body: z.object({
    name: z.string().max(200).optional(),
    notes: z.string().max(2000).optional(),
  }),
});

export const uploadFileSchema = z.object({
  body: z.object({
    fileContent: z.string().min(1, 'CSV content is required'),
    fileName: z.string().min(1, 'File name is required'),
    accountId: z.string().uuid().optional(),
    statementType: z.enum(['BANK', 'CREDIT_CARD']).optional(),
    bankInflowSide: z.enum(['DEBIT', 'CREDIT']).optional(),
    cardPurchaseSide: z.enum(['DEBIT', 'CREDIT']).optional(),
  }).strict().superRefine((body, context) => {
    if (body.statementType && !body.accountId) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['accountId'], message: 'Statement confirmation requires an account' });
    }
    if ((body.bankInflowSide || body.cardPurchaseSide) && !body.statementType) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['statementType'], message: 'Direction confirmation requires a statement type' });
    }
    if (body.bankInflowSide && body.statementType !== 'BANK') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['bankInflowSide'], message: 'Bank inflow side requires BANK statement type' });
    }
    if (body.cardPurchaseSide && body.statementType !== 'CREDIT_CARD') {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['cardPurchaseSide'], message: 'Card purchase side requires CREDIT_CARD statement type' });
    }
  }),
});

export const sessionIdSchema = z.object({
  params: z.object({
    sessionId: z.string().uuid(),
  }),
});

export const rawTxIdSchema = z.object({
  params: z.object({
    sessionId: z.string().uuid(),
    rawTxId: z.string().uuid(),
  }),
});

export const matchActionSchema = z.object({
  params: z.object({
    sessionId: z.string().uuid(),
    rawTxId: z.string().uuid(),
  }),
  body: z.object({
    matchedRawTxId: z.string().uuid(),
  }),
});

export const updateRawTxSchema = z.object({
  params: z.object({
    sessionId: z.string().uuid(),
    rawTxId: z.string().uuid(),
  }),
  body: z.object({
    category: z.string().max(100).optional(),
    vendor: z.string().max(200).optional(),
    transactionType: z.enum(['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND']).optional(),
    isTransfer: z.boolean().optional(),
    status: z.enum(['CATEGORIZED', 'NEEDS_REVIEW', 'SKIPPED']).optional(),
  }),
});

export const listRawTxQuerySchema = z.object({
  query: z.object({
    status: z.enum(RAW_TRANSACTION_STATUSES).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(5000).optional(),
    search: z.string().trim().max(200).optional(),
  }).optional(),
});

export const listSessionsQuerySchema = z.object({
  query: z.object({
    status: z.enum(IMPORT_SESSION_STATUSES).optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }).optional(),
});

export const statementExportSchema = z.object({
  params: z.object({ sessionId: z.string().uuid() }),
  query: z.object({
    format: z.enum(['csv', 'pdf']),
    mode: z.enum(['BANK', 'CREDIT_CARD']),
    search: z.string().max(200).optional(),
    type: z.string().max(40).optional(),
    dateFrom: validDate.optional(),
    dateTo: validDate.optional(),
    exactDate: validDate.optional(),
    month: z.union([z.literal('ALL'), z.string().regex(/^(0[1-9]|1[0-2])$/)]).optional(),
    year: z.union([z.literal('ALL'), z.string().regex(/^\d{4}$/)]).optional(),
  }),
});

export const auditLogQuerySchema = z.object({
  query: z.object({
    entityType: z.string().optional(),
    entityId: z.string().optional(),
    action: z.string().optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(200).optional(),
  }).optional(),
});
