// The guard: every AI Sales Rep email passes through check() before it is sent.
// It decides "go", "not now" (with the time to retry) or "blocked" (pause/stop).

import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { TooManyRequestsError } from '../../common/errors/HttpErrors';
import { consumeLimit, readUsage } from '../ai-agent/agent-limits';
import { isPersonalEmail, outreachService } from '../ai-agent/outreach.service';
import { mailboxRepository } from '../emails/mailbox.repository';
import { notificationsService } from '../notifications/notifications.service';

export interface GuardSettings {
  enabled: boolean;
  paused: boolean;
  quietStart: string;
  quietEnd: string;
  sendDays: number[];
  maxPerLeadPerDay: number;
  maxPerTenantPerDay: number;
  allowPersonalEmails: boolean;
  /**
   * false = check everything, but only read the tenant's daily usage without
   * counting a send against it (a pre-check before an email is written, which
   * may become a draft or fail). A limit that is already used up still says
   * "not now". Default true: call it that way right before sending.
   */
  consumeTenantLimit?: boolean;
}

export interface GuardEnrollment {
  id: string;
  tenantId: string;
  ownerUserId: string;
}

export interface GuardLead {
  id: string;
  email?: string | null;
  timezone?: string | null;
  doNotContact?: boolean | null;
}

export type GuardResult =
  | { ok: true }
  | { ok: false; retryAt: Date }
  | { ok: false; block: 'PAUSE' | 'STOP'; reason: string; outcome?: string };

const MINUTE = 60_000;
const RETRY_DISABLED_MINUTES = 15;
const MAX_RANDOM_OFFSET_MINUTES = 40;

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Returns the zone if Intl knows it, else null. */
export function validTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone || !timeZone.trim()) return null;
  const name = timeZone.trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return name;
  } catch {
    return null;
  }
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** The wall-clock parts of `date` in `timeZone` (an invalid zone falls back to UTC). */
export function localParts(date: Date, timeZone: string): LocalParts {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const out: Record<string, string> = {};
  for (const part of formatter(zone).formatToParts(date)) out[part.type] = part.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour) % 24,
    minute: Number(out.minute),
    weekday: WEEKDAYS[out.weekday] ?? 0,
  };
}

/** Milliseconds the zone is ahead of UTC at this instant. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const p = localParts(new Date(instant), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(instant / MINUTE) * MINUTE;
}

/** The instant at which the wall clock in `timeZone` reads y-m-d h:mi. */
function zonedInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = wall - zoneOffsetMs(wall, timeZone);
  instant = wall - zoneOffsetMs(instant, timeZone); // settle across a DST change
  return new Date(instant);
}

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Calendar date `offset` days after y-m-d, with its weekday. */
function addCalendarDays(year: number, month: number, day: number, offset: number) {
  const d = new Date(Date.UTC(year, month - 1, day + offset));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

function sendDaySet(settings: Pick<GuardSettings, 'sendDays'>): Set<number> {
  const days = (settings.sendDays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  return new Set(days.length ? days : [1, 2, 3, 4, 5]);
}

/** Is `date` inside the sending window (allowed weekday, between quietStart and quietEnd)? */
export function inWindow(settings: Pick<GuardSettings, 'sendDays' | 'quietStart' | 'quietEnd'>, timeZone: string, date: Date): boolean {
  const p = localParts(date, timeZone);
  if (!sendDaySet(settings).has(p.weekday)) return false;
  const minutes = p.hour * 60 + p.minute;
  return minutes >= minutesOf(settings.quietStart) && minutes < minutesOf(settings.quietEnd);
}

/** The first window start, on an allowed weekday, strictly after `from`. */
export function nextWindowStart(
  settings: Pick<GuardSettings, 'sendDays' | 'quietStart'>,
  timeZone: string,
  from: Date,
): Date {
  const days = sendDaySet(settings);
  const start = localParts(from, timeZone);
  const startMinutes = minutesOf(settings.quietStart);
  for (let offset = 0; offset <= 14; offset++) {
    const d = addCalendarDays(start.year, start.month, start.day, offset);
    if (!days.has(d.weekday)) continue;
    const candidate = zonedInstant(d.year, d.month, d.day, Math.floor(startMinutes / 60), startMinutes % 60, timeZone);
    if (candidate.getTime() > from.getTime()) return candidate;
  }
  return new Date(from.getTime() + 24 * 60 * MINUTE);
}

/**
 * `date` plus `days` working days (days listed in `sendDays`), keeping the
 * wall-clock time of day in `timeZone`.
 */
export function addWorkingDays(
  date: Date,
  days: number,
  settings: Pick<GuardSettings, 'sendDays'>,
  timeZone: string,
): Date {
  if (days <= 0) return new Date(date.getTime());
  const allowed = sendDaySet(settings);
  const p = localParts(date, timeZone);
  let counted = 0;
  let offset = 0;
  let target = { year: p.year, month: p.month, day: p.day };
  while (counted < days && offset < 366) {
    offset++;
    const d = addCalendarDays(p.year, p.month, p.day, offset);
    if (allowed.has(d.weekday)) {
      counted++;
      target = { year: d.year, month: d.month, day: d.day };
    }
  }
  return zonedInstant(target.year, target.month, target.day, p.hour, p.minute, timeZone);
}

function startOfLocalDay(date: Date, timeZone: string): Date {
  const p = localParts(date, timeZone);
  return zonedInstant(p.year, p.month, p.day, 0, 0, timeZone);
}

/** Lead's zone, else the tenant's, else UTC. An invalid name falls through to the next. */
export async function resolveTimeZone(tenantId: string, lead: Pick<GuardLead, 'timezone'>): Promise<string> {
  const fromLead = validTimeZone(lead.timezone);
  if (fromLead) return fromLead;
  try {
    const row = await prisma.tenantSettings.findUnique({ where: { tenantId }, select: { timezone: true } });
    return validTimeZone(row?.timezone) ?? 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The owner's mailbox is ready when it belongs to the enrollment's tenant and has full SMTP details. */
async function ownerMailboxReady(tenantId: string, userId: string): Promise<boolean> {
  try {
    const config = await mailboxRepository.getRuntimeConfig(userId);
    return Boolean(config?.tenantId === tenantId && config.smtp?.host && config.smtp.user && config.smtp.pass);
  } catch {
    return false;
  }
}

// Owners already told that their mailbox is missing ("tenantId:userId"). The key
// is cleared once the mailbox is seen connected again, so a later disconnect is
// reported again. In memory only: a restart may send one more notice.
const MAX_MAILBOX_NOTICES = 5_000;
const mailboxNotified = new Set<string>();

const ownerKey = (enrollment: GuardEnrollment): string => `${enrollment.tenantId}:${enrollment.ownerUserId}`;

function clearMailboxNotice(enrollment: GuardEnrollment): void {
  mailboxNotified.delete(ownerKey(enrollment));
}

/** Notifies the owner once while their mailbox stays missing (not once per lead or per check). */
async function notifyMailboxMissing(enrollment: GuardEnrollment): Promise<void> {
  const key = ownerKey(enrollment);
  if (mailboxNotified.has(key)) return;
  if (mailboxNotified.size >= MAX_MAILBOX_NOTICES) {
    const oldest = mailboxNotified.values().next().value;
    if (oldest !== undefined) mailboxNotified.delete(oldest);
  }
  mailboxNotified.add(key); // mark first so concurrent checks do not notify twice
  try {
    await notificationsService.create({
      userId: enrollment.ownerUserId,
      tenantId: enrollment.tenantId,
      title: 'AI Sales Rep paused: mailbox not connected',
      message: 'Connect your email mailbox so the AI Sales Rep can send from it, then resume the lead.',
      type: 'WARNING',
      actionUrl: '/settings/email',
      actionLabel: 'Open email settings',
      metadata: { source: 'ai-rep', enrollmentId: enrollment.id },
    });
  } catch (error) {
    mailboxNotified.delete(key); // let a later check try again
    logger.warn('[AI Rep] mailbox notification failed', { enrollmentId: enrollment.id, error: (error as Error).message });
  }
}

/**
 * Random 0-40 whole minutes so emails do not all leave at the window start,
 * capped below the window length so the retry still lands inside the window.
 */
function jitterMs(settings: Pick<GuardSettings, 'quietStart' | 'quietEnd'>): number {
  const windowMinutes = minutesOf(settings.quietEnd) - minutesOf(settings.quietStart);
  const maxOffset = Math.max(0, Math.min(MAX_RANDOM_OFFSET_MINUTES, windowMinutes - 1));
  return Math.floor(Math.random() * (maxOffset + 1)) * MINUTE;
}

/** The next window start plus jitter. */
function nextRetryAt(settings: GuardSettings, timeZone: string, now: Date): Date {
  return new Date(nextWindowStart(settings, timeZone, now).getTime() + jitterMs(settings));
}

export async function check(
  settings: GuardSettings,
  enrollment: GuardEnrollment,
  lead: GuardLead,
  now: Date = new Date(),
): Promise<GuardResult> {
  // 1. Switched on and not paused.
  if (!settings.enabled || settings.paused) {
    return { ok: false, retryAt: new Date(now.getTime() + RETRY_DISABLED_MINUTES * MINUTE) };
  }

  // 2. Lead asked not to be contacted.
  if (lead.doNotContact) {
    return { ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' };
  }

  // 3. Address on the do-not-email list (a missing address is the engine's UNREACHABLE case).
  const email = (lead.email || '').trim();
  if (email && (await outreachService.isSuppressed(enrollment.tenantId, email))) {
    return { ok: false, block: 'STOP', reason: 'Email address is on the do-not-email list', outcome: 'OPTED_OUT' };
  }

  // 4. Personal addresses.
  if (email && !settings.allowPersonalEmails && isPersonalEmail(email)) {
    return {
      ok: false,
      block: 'STOP',
      reason: 'Personal email address: AI outreach is off for these',
      outcome: 'UNREACHABLE',
    };
  }

  // 5. Owner mailbox.
  if (!(await ownerMailboxReady(enrollment.tenantId, enrollment.ownerUserId))) {
    await notifyMailboxMissing(enrollment);
    return { ok: false, block: 'PAUSE', reason: 'The lead owner has no connected email mailbox' };
  }
  clearMailboxNotice(enrollment);

  // 6. Sending window in the lead's local time.
  const timeZone = await resolveTimeZone(enrollment.tenantId, lead);
  if (!inWindow(settings, timeZone, now)) {
    return { ok: false, retryAt: nextRetryAt(settings, timeZone, now) };
  }

  // 7. Per-lead daily limit (since local midnight).
  const sentToday = await prisma.aiRepEvent.count({
    where: {
      enrollmentId: enrollment.id,
      tenantId: enrollment.tenantId,
      type: { in: ['EMAIL_SENT', 'AUTO_REPLIED'] },
      createdAt: { gte: startOfLocalDay(now, timeZone) },
    },
  });
  if (sentToday >= settings.maxPerLeadPerDay) {
    return { ok: false, retryAt: nextRetryAt(settings, timeZone, now) };
  }

  // 8. Per-tenant daily limit. Consumed only when a send is about to happen;
  // the pre-check only reads it, so no model call is paid for an email that
  // could not be sent today.
  const tenantScope = `ai-rep:${enrollment.tenantId}`;
  if (settings.consumeTenantLimit === false) {
    const used = await readUsage('emails', tenantScope);
    if (used >= settings.maxPerTenantPerDay) {
      return { ok: false, retryAt: new Date(nextWindowStart(settings, timeZone, now).getTime() + jitterMs(settings)) };
    }
    return { ok: true };
  }
  try {
    await consumeLimit('emails', tenantScope, settings.maxPerTenantPerDay);
  } catch (error) {
    if (error instanceof TooManyRequestsError || (error as { statusCode?: number })?.statusCode === 429) {
      return { ok: false, retryAt: nextRetryAt(settings, timeZone, now) };
    }
    throw error;
  }

  return { ok: true };
}

export const aiRepGuard = { check };
