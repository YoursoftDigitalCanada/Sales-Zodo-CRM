// Limits that keep the booking page and the confirmation messages from being used against other people.
//  - One person may hold a few upcoming meetings, however they write their address (capitals, +tag, dots at gmail).
//  - Messages about meetings: a cap per recipient address per day and a cap per booking link per day, counted atomically.
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';

/** Notices (confirmation, move, cancellation, reminders) one address may be sent in a day, from every booking link of a business. */
export const MAX_NOTICES_PER_ADDRESS_PER_DAY = 4;
/** Public bookings one link takes in a day (the hourly limit is separate). */
export const MAX_BOOKINGS_PER_LINK_PER_DAY = 150;
/** Public bookings from one address in a day, counting cancelled ones (booking and cancelling again and again). */
export const MAX_BOOKINGS_PER_ADDRESS_PER_DAY = 12;

/** The same person's address however it is written: lower case, no +tag, no dots in the name part at gmail, googlemail = gmail. */
export function normalizeEmail(value: string | null | undefined): string {
  const text = String(value ?? '').trim().toLowerCase();
  const at = text.lastIndexOf('@');
  if (at < 1) return text;
  let local = text.slice(0, at);
  let domain = text.slice(at + 1);
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, ''); // only gmail ignores dots; elsewhere j.smith and jsmith are different people
  return `${local}@${domain}`;
}

export const addressKey = (email: string): string => createHash('sha256').update(normalizeEmail(email)).digest('hex').slice(0, 40);
export const dayKey = (now: Date): string => now.toISOString().slice(0, 10);

type Scope = 'ADDRESS' | 'LINK';

/** Takes one place under the cap for today: true when there was room (and it is now used), false when the cap is reached. Atomic. */
export async function takeNotice(tenantId: string, scope: Scope, key: string, cap: number, now: Date = new Date()): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    INSERT INTO "AiRepNoticeCap" ("tenantId", "scope", "key", "day", "count", "updatedAt")
    VALUES (${tenantId}, ${scope}, ${key}, ${dayKey(now)}, 1, ${now})
    ON CONFLICT ("tenantId", "scope", "key", "day")
    DO UPDATE SET "count" = "AiRepNoticeCap"."count" + 1, "updatedAt" = ${now}
    WHERE "AiRepNoticeCap"."count" < ${cap}
    RETURNING "count"`);
  return rows.length > 0;
}

/** Gives one place back (a send that did not go out). Never below zero. */
export async function giveBackNotice(tenantId: string, scope: Scope, key: string, now: Date = new Date()): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`UPDATE "AiRepNoticeCap" SET "count" = GREATEST("count" - 1, 0) WHERE "tenantId" = ${tenantId} AND "scope" = ${scope} AND "key" = ${key} AND "day" = ${dayKey(now)}`);
}

/** How many have been taken today (for a refusal that must not consume one). */
export async function noticesToday(tenantId: string, scope: Scope, key: string, now: Date = new Date()): Promise<number> {
  const row = await prisma.aiRepNoticeCap.findUnique({ where: { tenantId_scope_key_day: { tenantId, scope, key, day: dayKey(now) } }, select: { count: true } });
  return row?.count ?? 0;
}

/** Maintenance: the daily counters are only needed for the day they count; older rows are removed (two days are kept for clock differences). */
export async function purgeNoticeCaps(now: Date = new Date()): Promise<number> {
  const cutoff = dayKey(new Date(now.getTime() - 2 * 86_400_000));
  const result = await prisma.aiRepNoticeCap.deleteMany({ where: { day: { lt: cutoff } } });
  return result.count;
}
