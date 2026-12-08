// AI Sales Rep settings and business knowledge: validation, storage, readiness.

import { z } from 'zod';
import { prisma } from '../../config/database';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { AI_REP_MODES, AiRepKnowledge } from './ai-rep.types';

const text = (max: number) => z.string().trim().max(max);
const nonEmpty = (max: number) => z.string().trim().min(1).max(max);

export const knowledgeSchema = z
  .object({
    pitch: text(600).default(''),
    products: z
      .array(
        z
          .object({
            name: nonEmpty(80),
            description: text(500).default(''),
            idealFor: text(300).optional(),
            price: text(120).optional(),
            benefits: z.array(nonEmpty(160)).max(6).optional(),
          })
          .strict(),
      )
      .max(20)
      .default([]),
    offers: z.array(nonEmpty(240)).max(5).optional(),
    faqs: z.array(z.object({ question: nonEmpty(300), answer: nonEmpty(1000) }).strict()).max(40).optional(),
    objections: z.array(z.object({ objection: nonEmpty(300), answer: nonEmpty(1000) }).strict()).max(20).optional(),
    callToAction: text(160).default(''),
    bookingLink: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => (v ? v : undefined))
      .refine((v) => v === undefined || /^https:\/\/[^\s]+$/i.test(v), { message: 'must be an https link' }),
    tone: z.enum(['friendly', 'formal']).optional(),
    neverSay: z.array(nonEmpty(200)).max(15).optional(),
  })
  .strict();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');

const settingsFields = {
  enabled: z.boolean(),
  paused: z.boolean(),
  mode: z.enum(AI_REP_MODES),
  autoAssignNewLeads: z.boolean(),
  knowledge: knowledgeSchema,
  emailSteps: z.number().int().min(1).max(6),
  stepGapDays: z.array(z.number().int().min(0).max(60)).min(1).max(6),
  quietStart: hhmm,
  quietEnd: hhmm,
  sendDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  maxPerLeadPerDay: z.number().int().min(1).max(10),
  maxPerTenantPerDay: z.number().int().min(1).max(1000),
  allowPersonalEmails: z.boolean(),
};

/** Cross-field rules, applied to the complete (merged) settings. */
function crossChecks(s: { emailSteps: number; stepGapDays: number[]; quietStart: string; quietEnd: string; sendDays: number[] }, ctx: z.RefinementCtx) {
  if (s.stepGapDays.length !== s.emailSteps) {
    ctx.addIssue({ code: 'custom', path: ['stepGapDays'], message: 'must have one value per email' });
  }
  if (s.stepGapDays[0] !== 0) ctx.addIssue({ code: 'custom', path: ['stepGapDays'], message: 'first value must be 0' });
  for (let i = 1; i < s.stepGapDays.length; i++) {
    if (s.stepGapDays[i] <= s.stepGapDays[i - 1]) {
      ctx.addIssue({ code: 'custom', path: ['stepGapDays'], message: 'must be ascending' });
      break;
    }
  }
  if (s.quietStart >= s.quietEnd) ctx.addIssue({ code: 'custom', path: ['quietStart'], message: 'must be earlier than quietEnd' });
  if (new Set(s.sendDays).size !== s.sendDays.length) ctx.addIssue({ code: 'custom', path: ['sendDays'], message: 'must not repeat a day' });
}

export const settingsSchema = z.object(settingsFields).strict().superRefine(crossChecks);
export const settingsUpdateSchema = z.object(settingsFields).partial().strict();

export type AiRepSettingsValues = z.infer<typeof settingsSchema>;
export type AiRepSettingsUpdate = z.infer<typeof settingsUpdateSchema>;

const issueText = (error: z.ZodError) => error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');

export const DEFAULT_SETTINGS = {
  enabled: false,
  paused: false,
  mode: 'APPROVE_FIRST',
  autoAssignNewLeads: false,
  knowledge: {},
  emailSteps: 4,
  stepGapDays: [0, 3, 7, 12],
  quietStart: '09:00',
  quietEnd: '18:00',
  sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1,
  maxPerTenantPerDay: 100,
  allowPersonalEmails: false,
} as const;

/** What is still missing before the AI Sales Rep can be switched on. */
export function knowledgeMissing(knowledge: unknown): string[] {
  const k = (knowledge && typeof knowledge === 'object' ? knowledge : {}) as Partial<AiRepKnowledge>;
  const missing: string[] = [];
  if (!k.pitch || !String(k.pitch).trim()) missing.push('pitch');
  if (!k.callToAction || !String(k.callToAction).trim()) missing.push('call to action');
  const products = Array.isArray(k.products) ? k.products.filter((p) => p && String(p.name || '').trim()) : [];
  if (products.length === 0) missing.push('at least one product');
  return missing;
}

export function knowledgeReady(knowledge: unknown): boolean {
  return knowledgeMissing(knowledge).length === 0;
}

function normaliseKnowledge(raw: unknown): AiRepKnowledge {
  const parsed = knowledgeSchema.safeParse(raw ?? {});
  // Stored data was validated on save; if it was edited by hand and no longer
  // parses, treat it as empty rather than failing every request.
  return (parsed.success ? parsed.data : knowledgeSchema.parse({})) as AiRepKnowledge;
}

function present<T extends { knowledge: unknown }>(row: T) {
  const knowledge = normaliseKnowledge(row.knowledge);
  return { ...row, knowledge };
}

/** Returns the tenant's settings, creating the default (switched off) row if missing. */
export async function getSettings(tenantId: string) {
  const existing = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
  if (existing) return present(existing);
  try {
    return present(await prisma.aiRepSettings.create({ data: { tenantId } }));
  } catch (error: any) {
    if (error?.code === 'P2002') {
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      if (row) return present(row);
    }
    throw error;
  }
}

export async function updateSettings(tenantId: string, userId: string | null, input: unknown) {
  const parsedInput = settingsUpdateSchema.safeParse(input);
  if (!parsedInput.success) throw new BadRequestError(issueText(parsedInput.error));
  const patch = parsedInput.data;

  const current = await getSettings(tenantId);
  const merged = {
    enabled: current.enabled,
    paused: current.paused,
    mode: current.mode,
    autoAssignNewLeads: current.autoAssignNewLeads,
    knowledge: current.knowledge,
    emailSteps: current.emailSteps,
    stepGapDays: current.stepGapDays,
    quietStart: current.quietStart,
    quietEnd: current.quietEnd,
    sendDays: current.sendDays,
    maxPerLeadPerDay: current.maxPerLeadPerDay,
    maxPerTenantPerDay: current.maxPerTenantPerDay,
    allowPersonalEmails: current.allowPersonalEmails,
    ...patch,
  };
  const full = settingsSchema.safeParse(merged);
  if (!full.success) throw new BadRequestError(issueText(full.error));
  const next = full.data;

  if (next.enabled) {
    const missing = knowledgeMissing(next.knowledge);
    if (missing.length) {
      throw new BadRequestError(`Fill in the business knowledge before switching AI Sales Rep on. Still missing: ${missing.join(', ')}.`);
    }
  }

  const data = { ...next, sendDays: [...next.sendDays].sort((a, b) => a - b), updatedByUserId: userId };
  const saved = await prisma.aiRepSettings.update({ where: { tenantId }, data });
  return present(saved);
}

/** Products suggested from the tenant's active service catalogue (max 20). */
export async function suggestedProducts(tenantId: string) {
  const services = await prisma.service.findMany({
    where: { tenantId, isActive: true },
    orderBy: { name: 'asc' },
    take: 20,
    select: { name: true, description: true, basePrice: true },
  });
  return services
    .filter((s) => s.name && s.name.trim())
    .map((s) => ({
      name: s.name.trim().slice(0, 80),
      description: (s.description || '').trim().slice(0, 500),
      ...(s.basePrice != null ? { price: `from $${Number(s.basePrice).toLocaleString('en-US')}`.slice(0, 120) } : {}),
    }));
}
