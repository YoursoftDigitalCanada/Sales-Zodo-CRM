import { z } from 'zod';
import {
    CANADIAN_PHONE_VALIDATION_MESSAGE,
    CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE,
    EMAIL_VALIDATION_MESSAGE,
    PERSON_NAME_VALIDATION_MESSAGE,
    isValidCanadianPhoneNumber,
    isValidCanadianPostalCode,
    isValidEmailAddress,
    isValidPersonName,
} from '@contracts/contact';

/**
 * Postal codes are checked for the organization's country: Canadian format for Canada (or no
 * country, the default), ZIP / ZIP+4 for the United States, length only elsewhere.
 */
const isCanada = (country?: string | null) => !country || /^(ca|can|canada)$/i.test(country.trim());
const isUnitedStates = (country?: string | null) =>
    !!country && /^(us|usa|united states( of america)?)$/i.test(country.trim());

export function postalCodeIssue(postalCode?: string | null, country?: string | null): string | null {
    const value = postalCode?.trim();
    if (!value) return null;
    if (isCanada(country)) {
        return isValidCanadianPostalCode(value) ? null : CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE;
    }
    if (isUnitedStates(country)) {
        return /^\d{5}(-\d{4})?$/.test(value) ? null : 'Enter a valid US ZIP code (12345 or 12345-6789)';
    }
    return null;
}

const checkPostalCode = (
    data: { postalCode?: string | null; country?: string | null },
    ctx: z.RefinementCtx,
) => {
    const issue = postalCodeIssue(data.postalCode, data.country);
    if (issue) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['postalCode'], message: issue });
    }
};

// ============================================================================
// CLIENTS - Add New Client
// ============================================================================

const createClientBodySchema = z.object({
        // 1️⃣ Basic Information
        clientLogo: z.string().url().optional().nullable(),
        clientName: z.string().trim().min(1).max(255),
        companyName: z.string().max(255).optional().nullable(),
        clientType: z.enum(['BUSINESS', 'INDIVIDUAL']).default('BUSINESS'),
        primaryEmail: z.string().trim().refine(isValidEmailAddress, EMAIL_VALIDATION_MESSAGE),
        primaryPhone: z.string().trim().min(1).max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE),
        status: z.enum(['ACTIVE', 'INACTIVE', 'CHURNED', 'PROSPECT']).default('ACTIVE'),
        lifecycleStage: z.enum(['PROSPECT', 'NEW_CUSTOMER', 'ONBOARDING', 'ACTIVE', 'AT_RISK', 'CHURNED', 'RE_ENGAGED', 'VIP']).default('PROSPECT'),
        assignedOwner: z.string().uuid().optional().nullable(),
        website: z.string().trim().max(255).optional().nullable(),
        noOfEmployees: z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']).default('1-10'),
        annualRevenue: z.number().min(0).optional().nullable(),
        exchangeRate: z.number().positive().optional().nullable(),
        industry: z.string().max(100).optional().nullable(),
        territory: z.string().max(100).optional().nullable(),
        organizationAddress: z.string().max(500).optional().nullable(),

        // 2️⃣ Business & Tax Details
        gstHstNumber: z.string().max(50).optional().nullable(),
        pstQstNumber: z.string().max(50).optional().nullable(),
        businessStructure: z.string().max(100).optional().nullable(),
        corpRegistrationNumber: z.string().max(100).optional().nullable(),

        // 3️⃣ Billing Address
        streetAddress: z.string().max(255).optional().nullable(),
        suite: z.string().max(50).optional().nullable(),
        city: z.string().max(100).optional().nullable(),
        province: z.string().max(100).optional().nullable(),
        postalCode: z.string().trim().max(20).optional().nullable(), // format checked per country below
        country: z.string().max(100).optional().nullable(),

        // 4️⃣ Internal Notes
        internalNotes: z.string().optional().nullable(),

        // 5️⃣ Primary Contact
        contactName: z.string().trim().max(255).refine(isValidPersonName, `Contact name ${PERSON_NAME_VALIDATION_MESSAGE}`).optional().nullable(),
        position: z.string().max(100).optional().nullable(),
        directPhone: z.string().trim().max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE).optional().nullable(),

        // 6️⃣ Financial Settings
        creditLimit: z.number().min(0).optional().nullable(),
        paymentTerms: z.string().max(50).optional().nullable(),
        currency: z.string().length(3).default('CAD'),

        // 7️⃣ Categorization
        leadSource: z.string().max(100).optional().nullable(),
        clientCategory: z.string().max(100).optional().nullable(),
        tags: z.array(z.string()).default([]),

        // 8️⃣ Sales account preferences
        preferredContactMethod: z.string().max(50).optional().nullable(),
        bestTimeToContact: z.string().max(50).optional().nullable(),

        // 9️⃣ Secondary Contact
        secondaryPhone: z.string().trim().max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE).optional().nullable(),
    })
    .superRefine((value, ctx) => {
        checkPostalCode(value, ctx);
        if (value.clientType === 'INDIVIDUAL' && !isValidPersonName(value.clientName)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['clientName'],
                message: `Client name ${PERSON_NAME_VALIDATION_MESSAGE}`,
            });
        }
    });

export const createClientSchema = z.object({
    body: createClientBodySchema,
});

const updateClientBodySchema = z.object({
        // 1️⃣ Basic Information
        clientLogo: z.string().url().optional().nullable(),
        clientName: z.string().trim().min(1).max(255).optional(),
        companyName: z.string().max(255).optional().nullable(),
        clientType: z.enum(['BUSINESS', 'INDIVIDUAL']).optional(),
        primaryEmail: z.string().trim().refine(isValidEmailAddress, EMAIL_VALIDATION_MESSAGE).optional(),
        primaryPhone: z.string().trim().min(1).max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE', 'CHURNED', 'PROSPECT']).optional(),
        lifecycleStage: z.enum(['PROSPECT', 'NEW_CUSTOMER', 'ONBOARDING', 'ACTIVE', 'AT_RISK', 'CHURNED', 'RE_ENGAGED', 'VIP']).optional(),
        assignedOwner: z.string().uuid().optional().nullable(),
        website: z.string().trim().max(255).optional().nullable(),
        noOfEmployees: z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']).optional().nullable(),
        annualRevenue: z.number().min(0).optional().nullable(),
        exchangeRate: z.number().positive().optional().nullable(),
        industry: z.string().max(100).optional().nullable(),
        territory: z.string().max(100).optional().nullable(),
        organizationAddress: z.string().max(500).optional().nullable(),

        // 2️⃣ Business & Tax Details
        gstHstNumber: z.string().max(50).optional().nullable(),
        pstQstNumber: z.string().max(50).optional().nullable(),
        businessStructure: z.string().max(100).optional().nullable(),
        corpRegistrationNumber: z.string().max(100).optional().nullable(),

        // 3️⃣ Billing Address
        streetAddress: z.string().max(255).optional().nullable(),
        suite: z.string().max(50).optional().nullable(),
        city: z.string().max(100).optional().nullable(),
        province: z.string().max(100).optional().nullable(),
        postalCode: z.string().trim().max(20).optional().nullable(), // format checked per country below
        country: z.string().max(100).optional().nullable(),

        // 4️⃣ Internal Notes
        internalNotes: z.string().optional().nullable(),

        // 5️⃣ Primary Contact
        contactName: z.string().trim().max(255).refine(isValidPersonName, `Contact name ${PERSON_NAME_VALIDATION_MESSAGE}`).optional().nullable(),
        position: z.string().max(100).optional().nullable(),
        directPhone: z.string().trim().max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE).optional().nullable(),

        // 6️⃣ Financial Settings
        creditLimit: z.number().min(0).optional().nullable(),
        paymentTerms: z.string().max(50).optional().nullable(),
        currency: z.string().length(3).optional(),

        // 7️⃣ Categorization
        leadSource: z.string().max(100).optional().nullable(),
        clientCategory: z.string().max(100).optional().nullable(),
        tags: z.array(z.string()).optional(),

        // 8️⃣ Sales account preferences
        preferredContactMethod: z.string().max(50).optional().nullable(),
        bestTimeToContact: z.string().max(50).optional().nullable(),

        // 9️⃣ Secondary Contact
        secondaryPhone: z.string().trim().max(30).refine(isValidCanadianPhoneNumber, CANADIAN_PHONE_VALIDATION_MESSAGE).optional().nullable(),
    })
    .superRefine((value, ctx) => {
        checkPostalCode(value, ctx);
        if (value.clientType === 'INDIVIDUAL' && value.clientName && !isValidPersonName(value.clientName)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['clientName'],
                message: `Client name ${PERSON_NAME_VALIDATION_MESSAGE}`,
            });
        }
    });

export const updateClientSchema = z.object({
    body: updateClientBodySchema,
});

export const clientQuerySchema = z.object({
    query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        search: z.string().optional(),
        clientType: z.enum(['BUSINESS', 'INDIVIDUAL']).optional(),
        status: z.enum(['ACTIVE', 'INACTIVE', 'CHURNED', 'PROSPECT']).optional(),
        assignedOwner: z.string().uuid().optional(),
        clientCategory: z.string().optional(),
        sortBy: z.enum(['clientName', 'createdAt', 'primaryEmail']).default('createdAt'),
        sortOrder: z.enum(['asc', 'desc']).default('desc'),
    }),
});

export const clientIdSchema = z.object({
    params: z.object({ id: z.string().uuid() }),
});
