import { z } from 'zod';

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

export const demoLeadSyncSchema = z.object({
  body: z.object({
    requestId: z.string().uuid(),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(255),
    phone: optionalText(40),
    companyName: z.string().trim().min(1).max(255),
    role: z.string().trim().min(1).max(100),
    teamSize: z.string().trim().min(1).max(100),
    crmInterest: z.string().trim().min(1).max(100),
    source: optionalText(120),
    notes: optionalText(5000),
    timezone: z.string().trim().min(1).max(100),
    requestStatus: z.enum(['NEW', 'SCHEDULED']),
    scheduledStart: z.string().datetime().optional().nullable(),
    scheduledEnd: z.string().datetime().optional().nullable(),
    meetingLocation: optionalText(500),
    marketingConsent: z.boolean(),
    smsConsent: z.boolean(),
    whatsappConsent: z.boolean(),
    sourcePage: optionalText(500),
    utmSource: optionalText(255),
    utmMedium: optionalText(255),
    utmCampaign: optionalText(255),
  }).strict(),
}).passthrough();

export type DemoLeadSyncInput = z.infer<typeof demoLeadSyncSchema>['body'];
