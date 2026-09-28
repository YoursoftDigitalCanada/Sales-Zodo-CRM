import { z } from 'zod';
import { dateString, positiveMoney } from './bookkeeping.validators';

export const importTransactionDate = dateString.refine(
    (value) => /^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(value),
    'Use an ISO transaction date',
);

export const importBookkeepingPayloadSchema = z.object({
    body: z.object({
        accountsToCreate: z.array(z.object({
            tempId: z.string(),
            name: z.string().trim().min(1),
            type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']),
            isBankAccount: z.boolean().optional(),
        })).optional().default([]),
        vendorsToCreate: z.array(z.object({
            tempId: z.string(),
            name: z.string().trim().min(1),
        })).optional().default([]),
        categoriesToCreate: z.array(z.object({
            tempId: z.string(),
            name: z.string().trim().min(1),
            type: z.enum(['INCOME', 'EXPENSE']),
        })).optional().default([]),
        transactions: z.array(z.object({
            description: z.string().trim().min(1),
            amount: positiveMoney,
            currency: z.string().trim().length(3).optional().default('CAD'),
            transactionDate: importTransactionDate,
            type: z.enum(['INCOME', 'EXPENSE']),
            accountId: z.string().min(1),
            categoryId: z.string().optional().nullable(),
            vendorId: z.string().optional().nullable(),
            reference: z.string().optional().nullable(),
            paymentMethod: z.string().optional().nullable(),
            status: z.literal('POSTED').optional().default('POSTED'),
            sourceType: z.literal('CSV_IMPORT').optional().default('CSV_IMPORT'),
        })),
        duplicateStrategy: z.enum(['SKIP', 'REPLACE', 'IMPORT_ALL']).default('SKIP'),
        duplicateTransactionIds: z.array(z.string()).optional().default([]),
    }),
});

export type ImportBookkeepingPayload = z.infer<typeof importBookkeepingPayloadSchema>['body'];
