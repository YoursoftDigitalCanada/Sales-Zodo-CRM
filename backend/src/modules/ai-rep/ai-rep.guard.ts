// The guard: every AI Sales Rep email passes through check() before it is sent.
// It decides "go", "not now" (with the time to retry) or "blocked" (pause/stop).

import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { TooManyRequestsError } from '../../common/errors/HttpErrors';
import { consumeLimit, readUsage, recordUsage } from '../ai-agent/agent-limits';
import { isPersonalEmail, outreachService } from '../ai-agent/outreach.service';
import { mailboxRepository } from '../emails/mailbox.repository';
import { notificationsService } from '../notifications/notifications.service';
import { leadCallNumber, singleZoneForCountry, toE164 } from './voice/phone';

/** Source of a suppression row written when the platform said this business's Twilio account may not call that number. */
export const DESTINATION_BLOCKED_SOURCE = 'destination-not-allowed';
import { connectionHealthy } from './voice/voice-connection';

/** Automatic answers to one lead per day, next to the outreach limit the owner sets. */
export const MAX_ANSWERS_PER_LEAD_PER_DAY = 4;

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
  /** A notice about a meeting the guest asked for (not AI outreach): it neither uses nor waits for the tenant's daily AI allowance. */
  skipTenantLimit?: boolean;
  /**
   * An answer to an email the lead just wrote, not outreach: the outreach limit per lead does not hold it back (the first
   * email of the day would otherwise block every answer). Answers have their own daily limit instead.
   */
  answeringLead?: boolean;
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
export function zonedInstant(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  let instant = wall - zoneOffsetMs(wall, timeZone);
  instant = wall - zoneOffsetMs(instant, timeZone); // settle across a DST change
  const back = localParts(new Date(instant), timeZone);
  if (Date.UTC(back.year, back.month - 1, back.day, back.hour, back.minute) !== wall) {
    // That wall-clock time does not exist (the clocks jumped over it, for example midnight in Havana or Santiago): the first real instant at or after it.
    const step = 15 * 60_000;
    let t = instant - 4 * 3_600_000;
    for (let i = 0; i < 40; i++, t += step) {
      const p = localParts(new Date(t), timeZone);
      if (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) >= wall) return new Date(t);
    }
  }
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

/** `date`'s calendar day in `timeZone` at the wall-clock time `hhmm`. */
export function withLocalTime(date: Date, hhmm: string, timeZone: string): Date {
  const p = localParts(date, timeZone);
  const m = minutesOf(hhmm);
  return zonedInstant(p.year, p.month, p.day, Math.floor(m / 60), m % 60, timeZone);
}

export function startOfLocalDayIn(date: Date, timeZone: string): Date {
  return startOfLocalDay(date, timeZone);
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
export async function ownerMailboxReady(tenantId: string, userId: string): Promise<boolean> {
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
      type: { in: settings.answeringLead ? ['AUTO_REPLIED'] : ['EMAIL_SENT', 'AUTO_REPLIED'] },
      createdAt: { gte: startOfLocalDay(now, timeZone) },
    },
  });
  if (sentToday >= (settings.answeringLead ? MAX_ANSWERS_PER_LEAD_PER_DAY : settings.maxPerLeadPerDay)) {
    return { ok: false, retryAt: nextRetryAt(settings, timeZone, now) };
  }

  // 8. Per-tenant daily limit. Consumed only when a send is about to happen;
  // the pre-check only reads it, so no model call is paid for an email that
  // could not be sent today.
  const tenantScope = `ai-rep:${enrollment.tenantId}`;
  if (settings.skipTenantLimit) return { ok: true };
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

// ---------------------------------------------------------------------------
// Calls (Phase 2). Every AI call passes checkCall() before it is placed.
// ---------------------------------------------------------------------------

export interface CallGuardSettings {
  enabled: boolean;
  paused: boolean;
  callsEnabled: boolean;
  callStart: string;
  callEnd: string;
  callDays: number[];
  maxCallAttempts: number;
  maxCallsPerDay: number;
  voiceAgentId?: string | null;
  /** false = read the tenant's daily usage without counting a call against it. Default true. */
  consumeTenantLimit?: boolean;
  /** The lead asked for this call: the gap since the last call does not hold it back. */
  askedByLead?: boolean;
}

export interface CallGuardEnrollment extends GuardEnrollment {
  callAttempts: number;
  phoneBad?: boolean | null;
}

export interface CallGuardLead {
  id: string;
  phone?: string | null;
  mobileNo?: string | null;
  country?: string | null;
  timezone?: string | null;
  doNotContact?: boolean | null;
}

export type CallGuardResult =
  | { ok: true; to: string; timeZone: string }
  | { ok: false; retryAt: Date }
  /** The call step cannot happen for this lead: the plan skips it (not a failure). */
  | { ok: false; skip: true; reason: string }
  | { ok: false; block: 'STOP'; reason: string; outcome?: string };

const MIN_CALL_GAP_WORKING_DAYS = 1;
export const CONNECTION_NOT_READY = 'The AI calling connection is not ready';

const REGION_ZONE = /^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?$/;

/**
 * A timezone that may decide calling hours: an IANA region name ("America/Toronto") that Intl knows.
 * Fixed-offset or legacy aliases ("EST", "UTC", "GMT+5", "Etc/GMT+5", "US/Eastern") do not follow daylight
 * saving or name a place, so they count as "no timezone".
 */
export function validRegionZone(timeZone: string | null | undefined): string | null {
  const name = (timeZone ?? '').trim();
  if (!REGION_ZONE.test(name)) return null;
  return validTimeZone(name);
}

/** The lead's own timezone (a region name), else the one zone of a single-zone country. Never the tenant's. */
export function callTimeZone(lead: Pick<CallGuardLead, 'timezone' | 'country'>): string | null {
  return validRegionZone(lead.timezone) ?? singleZoneForCountry(lead.country);
}

const callWindow = (s: CallGuardSettings) => ({ sendDays: s.callDays, quietStart: s.callStart, quietEnd: s.callEnd });

export async function checkCall(
  settings: CallGuardSettings,
  enrollment: CallGuardEnrollment,
  lead: CallGuardLead,
  now: Date = new Date(),
): Promise<CallGuardResult> {
  // 1. The AI Sales Rep is on and not paused (same as email: look again soon).
  if (!settings.enabled || settings.paused) {
    return { ok: false, retryAt: new Date(now.getTime() + RETRY_DISABLED_MINUTES * MINUTE) };
  }

  // 2. Calls are switched on and the platform connection is healthy.
  if (!settings.callsEnabled) return { ok: false, skip: true, reason: 'Calls are switched off' };
  if (!settings.voiceAgentId) return { ok: false, skip: true, reason: 'No voice agent is chosen for calls' };
  if (!(await connectionHealthy(enrollment.tenantId))) {
    // The engine postpones this one instead of skipping when the connection is only paused (see call-engine applyGuard).
    return { ok: false, skip: true, reason: CONNECTION_NOT_READY };
  }

  // 3. Lead asked not to be contacted at all.
  if (lead.doNotContact) {
    return { ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' };
  }

  // 4. A usable phone number (phone, then mobileNo), normalised with the lead's country.
  const first = leadCallNumber(lead);
  if (!first) {
    const hasRaw = Boolean((lead.phone || '').trim() || (lead.mobileNo || '').trim());
    return { ok: false, skip: true, reason: hasRaw ? 'The phone number cannot be dialled (check its country code)' : 'Lead has no phone number' };
  }

  // 5. Not on the phone suppression list, not a number already found to be wrong.
  if (enrollment.phoneBad) return { ok: false, skip: true, reason: 'The phone number was marked wrong' };
  let phone = first;
  let suppressed = await prisma.aiRepSuppression.findUnique({
    where: { tenantId_channel_value: { tenantId: enrollment.tenantId, channel: 'PHONE', value: phone.number } },
    select: { id: true, source: true },
  });
  // A number this business's Twilio is not allowed to call is only skipped as a number: the lead's other number is tried.
  if (suppressed?.source === DESTINATION_BLOCKED_SOURCE) {
    const otherField = phone.field === 'phone' ? 'mobileNo' : 'phone';
    const other = toE164(lead[otherField], lead.country);
    if (other && other !== phone.number) {
      const otherSuppressed = await prisma.aiRepSuppression.findUnique({
        where: { tenantId_channel_value: { tenantId: enrollment.tenantId, channel: 'PHONE', value: other } },
        select: { id: true, source: true },
      });
      phone = { number: other, field: otherField };
      suppressed = otherSuppressed;
    }
  }
  if (suppressed) return { ok: false, skip: true, reason: suppressed.source === DESTINATION_BLOCKED_SOURCE ? 'The calling account is not allowed to call this number' : 'The phone number is on the do-not-call list' };

  // 6. A known timezone: without a local time the call is skipped.
  const timeZone = callTimeZone(lead);
  if (!timeZone) return { ok: false, skip: true, reason: 'The lead has no known timezone or single-timezone country' };

  // 7. Attempts so far.
  if ((enrollment.callAttempts ?? 0) >= settings.maxCallAttempts) {
    return { ok: false, skip: true, reason: `Reached the maximum of ${settings.maxCallAttempts} call attempts` };
  }

  // 8. Calling hours and days in the lead's local time.
  if (!inWindow(callWindow(settings), timeZone, now)) {
    return { ok: false, retryAt: nextWindowStart(callWindow(settings), timeZone, now) };
  }

  // 9. Minimum gap since the last call to this lead (one working day).
  const last = await prisma.aiRepCall.findFirst({
    // A failed or cancelled call never reached the lead, so it does not start a gap (a failed call is retried after 30 minutes).
    where: { tenantId: enrollment.tenantId, leadId: lead.id, status: { notIn: ['FAILED', 'CANCELLED'] } },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true, salesOutcome: true },
  });
  // A callback the lead asked for is not held back by the gap.
  if (last && !settings.askedByLead && last.salesOutcome !== 'CALLBACK_REQUESTED') {
    // Calendar based: the gap is one working DAY, so the next call may start when the calling window
    // opens on the next working day (not at the same clock time as the last call, which would undo the
    // "other half of the day" retry time chosen after a no-answer).
    const nextDay = addWorkingDays(last.startedAt, MIN_CALL_GAP_WORKING_DAYS, { sendDays: settings.callDays }, timeZone);
    const earliest = withLocalTime(nextDay, settings.callStart, timeZone);
    if (now.getTime() < earliest.getTime()) {
      const retryAt = inWindow(callWindow(settings), timeZone, earliest)
        ? earliest
        : nextWindowStart(callWindow(settings), timeZone, earliest);
      return { ok: false, retryAt };
    }
  }

  // 10. Per-tenant daily maximum. Counted only when a call is about to be placed.
  const scope = `ai-rep:${enrollment.tenantId}`;
  if (settings.consumeTenantLimit === false) {
    if ((await readUsage('calls', scope)) >= settings.maxCallsPerDay) {
      return { ok: false, retryAt: nextWindowStart(callWindow(settings), timeZone, now) };
    }
    return { ok: true, to: phone.number, timeZone };
  }
  try {
    await consumeLimit('calls', scope, settings.maxCallsPerDay);
  } catch (error) {
    if (error instanceof TooManyRequestsError || (error as { statusCode?: number })?.statusCode === 429) {
      return { ok: false, retryAt: nextWindowStart(callWindow(settings), timeZone, now) };
    }
    throw error;
  }
  return { ok: true, to: phone.number, timeZone };
}

/** Gives back a call slot that was counted by checkCall but never used (the platform refused or failed). */
export async function releaseCallSlot(tenantId: string): Promise<void> {
  try {
    await recordUsage('calls', `ai-rep:${tenantId}`, -1);
  } catch (error) {
    logger.warn('[AI Rep] could not release call slot', { error: (error as Error).message });
  }
}

export const aiRepGuard = { check, checkCall };
