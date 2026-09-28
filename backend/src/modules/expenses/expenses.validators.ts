import { z } from 'zod';
import { Currency, ExpenseCategory, ExpenseStatus, PaymentMethod } from '@prisma/client';

const expenseDate = z.string().trim().min(1, 'Payment date is required').refine(
    (value) => !Number.isNaN(new Date(value).getTime()),
    'Enter a valid payment date',
);

const editableExpenseStatus = z.enum([
    ExpenseStatus.DRAFT,
    ExpenseStatus.PENDING_APPROVAL,
]);

const expenseBody = z.object({
    title: z.string().trim().min(1, 'Title is required').max(200),
    description: z.string().trim().max(2000).optional().nullable(),
    category: z.nativeEnum(ExpenseCategory),
    amount: z.coerce.number().finite().positive('Amount must be greater than zero'),
    currency: z.nativeEnum(Currency).default(Currency.CAD),
    paymentMethod: z.nativeEnum(PaymentMethod),
    paymentDate: expenseDate,
    vendor: z.string().trim().max(200).optional().nullable(),
    receiptNumber: z.string().trim().max(120).optional().nullable(),
    status: editableExpenseStatus.default(ExpenseStatus.DRAFT),
    isReimbursable: z.boolean().default(false),
    budgetId: z.string().uuid().optional().nullable(),
});

export const createExpenseSchema = z.object({
    body: expenseBody,
});

export const updateExpenseSchema = z.object({
    body: expenseBody.partial(),
});

export const expenseQuerySchema = z.object({
    query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        search: z.string().optional(),
        status: z.nativeEnum(ExpenseStatus).optional(),
        category: z.nativeEnum(ExpenseCategory).optional(),
        sortBy: z.enum(['paymentDate', 'amount', 'category', 'status']).default('paymentDate'),
        sortOrder: z.enum(['asc', 'desc']).default('desc'),
    }),
});

export const expenseIdSchema = z.object({
    params: z.object({ id: z.string().uuid() }),
});
