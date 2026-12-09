// Availability settings: when a user takes meetings. One row per user, off until the user (or an admin) switches it on.
// The booking link token is random (192 bits) and is the only way the public page finds the row.

import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { config } from '../../../config';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { agentConfig } from '../../ai-agent/agent-config';
import { validTimeZone } from '../ai-rep.guard';
import { stripControl } from '../ai-rep.text';
import type { AvailabilityRules } from './slots';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');
const title = z.string().max(400).transform((v) => stripControl(v).replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(80));

export const availabilityUpdateSchema = z
  .object({
    enabled: z.boolean(),
    timezone: z.string().trim().max(80).refine((v) => validTimeZone(v) !== null, { message: 'must be a time zone such as America/Toronto' }),
    workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    startTime: hhmm,
    endTime: hhmm,
    meetingMinutes: z.number().int().min(10).max(180),
    bufferMinutes: z.number().int().min(0).max(120),
    minNoticeHours: z.number().int().min(0).max(336),
    maxDaysAhead: z.number().int().min(1).max(60),
    meetingTitle: title,
  })
  .partial()
  .strict();

export type AvailabilityUpdate = z.infer<typeof availabilityUpdateSchema>;
export type AvailabilityRow = Prisma.AiRepAvailabilityGetPayload<Record<string, never>>;

const newToken = (): string => randomBytes(24).toString('base64url');
/** A token that can be a real one (the shape only; the database decides). Rejects junk before it reaches a query. */
export const looksLikeToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{32}$/.test(value);

const numberList = (raw: unknown, fallback: number[]): number[] => (Array.isArray(raw) && raw.every((v) => typeof v === 'number') ? (raw as number[]) : fallback);

export function rulesOf(row: AvailabilityRow): AvailabilityRules {
  return {
    timezone: validTimeZone(row.timezone) ?? 'UTC',
    workingDays: numberList(row.workingDays, [1, 2, 3, 4, 5]),
    startTime: row.startTime,
    endTime: row.endTime,
    meetingMinutes: row.meetingMinutes,
    bufferMinutes: row.bufferMinutes,
    minNoticeHours: row.minNoticeHours,
    maxDaysAhead: row.maxDaysAhead,
  };
}

export const bookingUrl = (token: string): string => `${String(config.frontend.url || '').replace(/\/+$/, '')}/book/${token}`;
export const manageUrl = (token: string): string => `${String(config.frontend.url || '').replace(/\/+$/, '')}/book/manage/${token}`;

/** The user's availability row; created switched off (the tenant's timezone, a fresh link token) when missing. */
export async function getAvailability(tenantId: string, userId: string): Promise<AvailabilityRow> {
  const existing = await prisma.aiRepAvailability.findUnique({ where: { tenantId_userId: { tenantId, userId } } });
  if (existing) return existing;
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId }, select: { timezone: true } }).catch(() => null);
  try {
    return await prisma.aiRepAvailability.create({
      data: { tenantId, userId, timezone: validTimeZone(settings?.timezone) ?? 'UTC', bookingToken: newToken() },
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      const row = await prisma.aiRepAvailability.findUnique({ where: { tenantId_userId: { tenantId, userId } } });
      if (row) return row;
    }
    throw error;
  }
}

export async function updateAvailability(tenantId: string, userId: string, input: unknown): Promise<AvailabilityRow> {
  const parsed = availabilityUpdateSchema.safeParse(input);
  if (!parsed.success) throw new BadRequestError(parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  const patch = parsed.data;
  const current = await getAvailability(tenantId, userId);
  const merged = { startTime: current.startTime, endTime: current.endTime, workingDays: numberList(current.workingDays, []), ...patch };
  if (merged.startTime >= merged.endTime) throw new BadRequestError('startTime: must be earlier than endTime');
  if (new Set(merged.workingDays).size !== merged.workingDays.length) throw new BadRequestError('workingDays: must not repeat a day');
  const data: Prisma.AiRepAvailabilityUpdateInput = { ...patch };
  if (patch.workingDays) data.workingDays = [...patch.workingDays].sort((a, b) => a - b);
  const updated = await prisma.aiRepAvailability.updateMany({ where: { id: current.id, tenantId }, data: data as Prisma.AiRepAvailabilityUpdateManyMutationInput });
  if (updated.count === 0) throw new BadRequestError('The availability could not be saved');
  return getAvailability(tenantId, userId);
}

/** A new link token: the old link stops working at once. */
export async function regenerateToken(tenantId: string, userId: string): Promise<AvailabilityRow> {
  const current = await getAvailability(tenantId, userId);
  await prisma.aiRepAvailability.updateMany({ where: { id: current.id, tenantId }, data: { bookingToken: newToken() } });
  return getAvailability(tenantId, userId);
}

/** The enabled availability behind a public link token, or null. Never throws for a bad token. */
export async function findByToken(token: unknown): Promise<AvailabilityRow | null> {
  if (!looksLikeToken(token)) return null;
  const row = await prisma.aiRepAvailability.findUnique({ where: { bookingToken: token } });
  return row && row.enabled ? row : null;
}

// ---- The lead reference carried by a link: signed, bound to the tenant and to this availability --------------------

const refKey = (): string => createHmac('sha256', agentConfig.unsubscribeSecret).update('ai-rep-booking-ref-v1').digest('hex');
const refSignature = (payload: string): string => createHmac('sha256', refKey()).update(payload).digest('base64url').slice(0, 22);

export function makeLeadRef(tenantId: string, availabilityId: string, leadId: string): string {
  const payload = Buffer.from(leadId).toString('base64url');
  return `${payload}.${refSignature(`${tenantId}|${availabilityId}|${leadId}`)}`;
}

/** The lead id inside a reference, only when the signature matches this tenant and availability. */
export function readLeadRef(ref: unknown, tenantId: string, availabilityId: string): string | null {
  if (typeof ref !== 'string' || ref.length > 200) return null;
  const [payload, signature] = ref.split('.');
  if (!payload || !signature) return null;
  const leadId = Buffer.from(payload, 'base64url').toString('utf8');
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return null;
  const expected = Buffer.from(refSignature(`${tenantId}|${availabilityId}|${leadId}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return leadId;
}

export const newManageToken = newToken;
