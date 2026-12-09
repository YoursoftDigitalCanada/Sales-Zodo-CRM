// The prices and warning levels behind the Results tab. Stored as one small JSON value on the AI Sales Rep settings
// row (column reportSettings); the owner enters the prices, nothing is guessed.

import { z } from 'zod';
import { prisma } from '../../../config/database';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { stripControl } from '../ai-rep.text';

export const DEFAULT_WARN = { email: 0.02, message: 0.03 } as const;

const money = z.number().finite().min(0).max(100_000);
const rate = z.number().finite().min(0.001).max(1);

export const reportSettingsSchema = z
  .object({
    currency: z.string().transform((v) => stripControl(v).trim().toUpperCase()).pipe(z.string().regex(/^[A-Z]{3}$/, 'must be a 3-letter currency code such as USD')),
    prices: z
      .object({
        email: money.nullable(),
        callMinute: money.nullable(),
        sms: money.nullable(),
        whatsapp: money.nullable(),
      })
      .strict(),
    warn: z.object({ email: rate, message: rate }).strict(),
  })
  .strict();

export type ReportSettings = z.infer<typeof reportSettingsSchema>;

export const DEFAULT_REPORT_SETTINGS: ReportSettings = {
  currency: 'USD',
  prices: { email: null, callMinute: null, sms: null, whatsapp: null },
  warn: { email: DEFAULT_WARN.email, message: DEFAULT_WARN.message },
};

/** The stored value, or the defaults when nothing valid is stored (a hand-edited value never breaks a report). */
export function readReportSettings(raw: unknown): ReportSettings {
  const merged = raw && typeof raw === 'object' ? { ...DEFAULT_REPORT_SETTINGS, ...(raw as object) } : DEFAULT_REPORT_SETTINGS;
  const parsed = reportSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_REPORT_SETTINGS;
}

export async function getReportSettings(tenantId: string): Promise<ReportSettings> {
  const row = await prisma.aiRepSettings.findUnique({ where: { tenantId }, select: { reportSettings: true } });
  return readReportSettings(row?.reportSettings);
}

export async function saveReportSettings(tenantId: string, userId: string, input: unknown): Promise<ReportSettings> {
  const parsed = reportSettingsSchema.safeParse(input);
  if (!parsed.success) throw new BadRequestError(parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  await prisma.aiRepSettings.upsert({
    where: { tenantId },
    create: { tenantId, updatedByUserId: userId, reportSettings: parsed.data },
    update: { reportSettings: parsed.data },
  });
  return parsed.data;
}
