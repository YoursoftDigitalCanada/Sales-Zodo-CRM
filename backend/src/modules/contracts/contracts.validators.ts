import { z } from 'zod';
import { contractDesignSchema, contractPlainText } from './contract-design.schema';

// ── Create Contract ─────────────────────────────────────────────────────

export const createContractSchema = z.object({
    contractNumber: z.string().optional(),
    title: z.string().min(1, 'Title is required'),
    description: z.string().nullable().optional(),
    kind: z.enum(['SALES', 'CONTRACTOR']).default('SALES'),
    clientId: z.string().uuid('Client ID must be a valid UUID').nullable().optional(),
    contactId: z.string().uuid().nullable().optional(),
    quoteId: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    value: z.number().min(0, 'Value must be non-negative').optional(),
    showValue: z.boolean().optional(),
    currency: z.string().optional(),
    startDate: z.string().min(1, 'Start date is required'),
    endDate: z.string().min(1, 'End date is required'),
    terms: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    design: contractDesignSchema.nullable().optional(),
}).superRefine((data, ctx) => {
    if (data.showValue !== false && data.value === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'Enter a contract value or turn off Include contract value.' });
    }
    if (data.kind === 'SALES' && !data.clientId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['clientId'], message: 'Select a company for a sales contract.' });
    }
    if (data.kind === 'CONTRACTOR') {
        if (!data.contactId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contactId'], message: 'Select a contractor contact.' });
        if (data.clientId || data.quoteId || data.projectId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['kind'], message: 'Contractor agreements cannot be linked to a company, deal, or proposal.' });
    }
});

// ── Update Contract ─────────────────────────────────────────────────────

export const updateContractSchema = z.object({
    contractNumber: z.string().optional(),
    title: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    kind: z.enum(['SALES', 'CONTRACTOR']).optional(),
    clientId: z.string().uuid().nullable().optional(),
    contactId: z.string().uuid().nullable().optional(),
    quoteId: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid().nullable().optional(),
    value: z.number().min(0).optional(),
    showValue: z.boolean().optional(),
    currency: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    status: z.enum(['DRAFT', 'SENT', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED']).optional(),
    terms: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    design: contractDesignSchema.nullable().optional(),
});

export const createContractTemplateSchema = z.object({
    name: contractPlainText(120),
    kind: z.enum(['SALES', 'CONTRACTOR']).optional(),
    description: contractPlainText(1_000).nullable().optional(),
    design: contractDesignSchema,
}).strict();

export const updateContractTemplateSchema = createContractTemplateSchema.partial().refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one template field',
);

export const contractTemplateQuerySchema = z.object({
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().min(1).max(100).optional().default(100),
    search: z.string().trim().max(120).optional(),
});

// ── Query ───────────────────────────────────────────────────────────────

export const contractQuerySchema = z.object({
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().min(1).max(200).optional().default(20),
    search: z.string().optional(),
    status: z.enum(['DRAFT', 'SENT', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED']).optional(),
    kind: z.enum(['SALES', 'CONTRACTOR']).optional(),
    clientId: z.string().uuid().optional(),
    sortBy: z.enum(['contractNumber', 'title', 'startDate', 'endDate', 'value', 'createdAt']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
});

// ── Status Update ───────────────────────────────────────────────────────

export const updateContractStatusSchema = z.object({
    status: z.enum(['DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED', 'EXPIRED']),
});

export const sendContractSchema = z.object({
    recipientEmail: z.string().trim().email('Enter a valid contractor email'),
    ownerEmail: z.string().trim().email('Enter a valid company Owner email'),
    requestId: z.string().uuid('Request ID must be a valid UUID').optional(),
});

export const prepareReadyPdfSchema = z.object({
    recipientName: z.string().trim().min(2).max(200),
    recipientEmail: z.string().trim().email(),
    side: z.enum(['left', 'right']),
});

export const resendOwnerContractSchema = z.object({
    requestId: z.string().uuid('Request ID must be a valid UUID').optional(),
});
