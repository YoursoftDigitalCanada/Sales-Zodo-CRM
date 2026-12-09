// The messaging guard: every WhatsApp or SMS the AI Sales Rep sends passes checkMessage() first, and so does the
// opt-out confirmation, a person's manual reply and the "send a test" button (each with its own purpose).
// It answers "go" (with the number and the lead's time zone), "not now" (with the time to retry), "skip" (this
// step cannot happen for this lead; the plan moves on) or "blocked" (the lead asked for no contact at all).

import { prisma } from '../../config/database';
import { TooManyRequestsError } from '../../common/errors/HttpErrors';
import { consumeLimit, readUsage } from '../ai-agent/agent-limits';
import { inWindow, nextWindowStart, resolveTimeZone, startOfLocalDayIn } from './ai-rep.guard';
import { channelReady, MessagingChannel, MESSAGING_MAX_FAILURES } from './messaging/messaging-connection';
import { leadMessageNumbers, pickMessageNumber } from './messaging/messaging-lead';
import { SMS_OPT_OUT_LINE } from './messaging/messaging-keywords';
import { whatsappWindowOpen } from './messaging/twilio-messaging';

const MINUTE = 60_000;
const RETRY_DISABLED_MINUTES = 15;
const RETRY_PAUSED_CHANNEL_MINUTES = 15;
export const SMS_MAX_CHARS = 300;
export const WHATSAPP_MAX_CHARS = 600;
/** Test messages an admin may send an hour (per tenant). */
export const MAX_TESTS_PER_HOUR = 5;
/** A person's own messages: a hard cap per lead per day, separate from the AI's per-lead limit. */
export const MANUAL_PER_LEAD_DAILY_CAP = 30;
const MANUAL_PER_LEAD_DAILY_FLOOR = 10;

/** The most manual messages one lead may get in a day: 30, or less for a tenant that keeps the AI on a tight limit (never under 10). */
export const manualCapPerLead = (settings: Pick<MessageGuardSettings, 'maxMessagesPerLeadPerDay'>): number =>
  Math.min(MANUAL_PER_LEAD_DAILY_CAP, Math.max(MANUAL_PER_LEAD_DAILY_FLOOR, settings.maxMessagesPerLeadPerDay * 5));
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** PLAN: a step of the plan. ANSWER: the AI answers a lead's message. MANUAL: a person types a reply. */
export type MessagePurpose = 'PLAN' | 'ANSWER' | 'MANUAL' | 'OPT_OUT_CONFIRMATION' | 'TEST';

export interface MessageGuardSettings {
  enabled: boolean;
  paused: boolean;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  smsIndiaDltConfirmed: boolean;
  requireMessagingConsent: boolean;
  messageStart: string;
  messageEnd: string;
  sendDays: number[];
  maxMessagesPerLeadPerDay: number;
  maxMessagesPerDay: number;
  /** false = read the tenant's daily usage without counting a send against it (a pre-check). Default true. */
  consumeTenantLimit?: boolean;
}

export interface MessageGuardLead {
  id: string;
  phone?: string | null;
  mobileNo?: string | null;
  country?: string | null;
  timezone?: string | null;
  doNotContact?: boolean | null;
  smsConsent?: boolean | null;
  whatsappConsent?: boolean | null;
}

export interface MessageRequest {
  channel: MessagingChannel;
  purpose: MessagePurpose;
  /** The text about to go out (checked for length and the opt-out line). Not needed for a WhatsApp template. */
  body?: string;
  /** A WhatsApp template (not free-form): no length rule, no 24-hour window rule. */
  template?: boolean;
  /** For TEST and OPT_OUT_CONFIRMATION: the exact number to write to (otherwise chosen from the lead). */
  to?: string;
  /** Numbers not to choose (the provider already refused them in this step). */
  exclude?: string[];
}

export type MessageGuardResult =
  | { ok: true; to: string; timeZone: string }
  | { ok: false; retryAt: Date }
  /** The message cannot happen for this lead: the step is skipped with this reason (not a failure). */
  | { ok: false; skip: true; reason: string }
  | { ok: false; block: 'STOP'; reason: string; outcome?: string };

export const channelLabel = (c: MessagingChannel): string => (c === 'SMS' ? 'SMS' : 'WhatsApp');

/** No lead rules, only the channel and the number. */
const isDirect = (purpose: MessagePurpose): boolean => purpose === 'OPT_OUT_CONFIRMATION' || purpose === 'TEST';

const windowOf = (s: MessageGuardSettings, purpose: MessagePurpose) => ({
  sendDays: purpose === 'PLAN' ? s.sendDays : ALL_DAYS, // plan steps only on send days; answers every day
  quietStart: s.messageStart,
  quietEnd: s.messageEnd,
});

/** Newest inbound WhatsApp message of this lead to this tenant: opens the 24-hour window. */
export async function lastInboundAt(tenantId: string, leadId: string, channel: MessagingChannel): Promise<Date | null> {
  const row = await prisma.aiRepMessage.findFirst({
    where: { tenantId, leadId, channel, direction: 'INBOUND' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

/** Newest inbound message on this channel from this number (a sender that matches no lead): opens the WhatsApp window for the answer to it. */
export async function lastInboundFromNumber(tenantId: string, channel: MessagingChannel, number: string): Promise<Date | null> {
  const row = await prisma.aiRepMessage.findFirst({
    where: { tenantId, channel, direction: 'INBOUND', fromNumber: number },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return row?.createdAt ?? null;
}

export async function suppressedNumbers(tenantId: string, channel: MessagingChannel, numbers: string[]): Promise<Set<string>> {
  if (!numbers.length) return new Set();
  const rows = await prisma.aiRepSuppression.findMany({ where: { tenantId, channel, value: { in: numbers } }, select: { value: true } });
  return new Set(rows.map((r) => r.value));
}

/**
 * Steps 1 to 7: can this channel carry a message to this lead at all (switched on, consent, number, opt-out list,
 * connection)? No text rules, hours or limits: those depend on the moment and on the text.
 */
export async function preflight(
  settings: MessageGuardSettings,
  tenantId: string,
  lead: MessageGuardLead | null,
  request: MessageRequest,
  now: Date = new Date(),
): Promise<{ ok: true; to: string } | Exclude<MessageGuardResult, { ok: true }>> {
  const { channel, purpose } = request;
  const label = channelLabel(channel);
  const direct = isDirect(purpose);

  // 1. The AI Sales Rep is on and not paused (a person's own messages are not the AI's, so a pause-all does not hold them).
  if (purpose !== 'MANUAL' && purpose !== 'TEST' && purpose !== 'OPT_OUT_CONFIRMATION' && (!settings.enabled || settings.paused)) {
    return { ok: false, retryAt: new Date(now.getTime() + RETRY_DISABLED_MINUTES * MINUTE) };
  }

  // 2. The channel is switched on (a test only needs the connection).
  if (purpose !== 'TEST' && !(channel === 'SMS' ? settings.smsEnabled : settings.whatsappEnabled)) {
    return { ok: false, skip: true, reason: `${label} is switched off` };
  }

  // 3. The lead asked not to be contacted at all.
  if (!direct && lead?.doNotContact) {
    return { ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' };
  }

  // 4. A number that can take messages: valid, and not on this channel's opt-out list.
  const numbers = request.to ? [request.to] : lead ? leadMessageNumbers(lead) : [];
  if (!numbers.length) {
    const hasRaw = Boolean((lead?.phone || '').trim() || (lead?.mobileNo || '').trim());
    return { ok: false, skip: true, reason: hasRaw ? 'The phone number cannot be messaged (check its country code)' : 'Lead has no phone number' };
  }
  const suppressed = await suppressedNumbers(tenantId, channel, numbers);
  const to = request.purpose === 'OPT_OUT_CONFIRMATION' ? numbers[0] : pickMessageNumber(numbers, new Set([...suppressed, ...(request.exclude ?? [])]));
  if (!to) {
    const refused = numbers.some((n) => !suppressed.has(n));
    return { ok: false, skip: true, reason: refused ? `The provider refused every number of this lead on ${label}` : `The number is on the ${label} do-not-message list` };
  }

  // 5. SMS to India needs the owner's DLT confirmation.
  if (channel === 'SMS' && to.startsWith('+91') && !settings.smsIndiaDltConfirmed) {
    return { ok: false, skip: true, reason: 'SMS to Indian numbers is off until DLT registration is confirmed in the settings' };
  }

  // 6. Consent for this channel (the strictest rule is the default; a person's own manual reply to a lead who wrote first is allowed).
  if (!direct && settings.requireMessagingConsent) {
    const consent = channel === 'SMS' ? lead?.smsConsent : lead?.whatsappConsent;
    let allowed = Boolean(consent);
    if (!allowed && purpose === 'MANUAL' && lead) allowed = (await lastInboundAt(tenantId, lead.id, channel)) !== null;
    if (!allowed) return { ok: false, skip: true, reason: `No recorded ${label} consent for this lead` };
  }

  // 7. The connection: set up, a sender, and not paused by repeated provider errors (it recovers by itself).
  const ready = await channelReady(tenantId, channel);
  if (!ready.ok) {
    if (ready.paused) return { ok: false, retryAt: new Date(now.getTime() + RETRY_PAUSED_CHANNEL_MINUTES * MINUTE) };
    return { ok: false, skip: true, reason: ready.reason };
  }
  return { ok: true, to };
}

export async function checkMessage(
  settings: MessageGuardSettings,
  tenantId: string,
  lead: MessageGuardLead | null,
  request: MessageRequest,
  now: Date = new Date(),
): Promise<MessageGuardResult> {
  const { channel, purpose } = request;
  const direct = isDirect(purpose);
  const pre = await preflight(settings, tenantId, lead, request, now);
  if (!pre.ok) return pre;
  const to = pre.to;

  // 8. The text: length, the opt-out line on the first SMS, and free-form WhatsApp only inside the 24-hour window.
  const body = request.body ?? '';
  if (!request.template) {
    if (!body.trim()) return { ok: false, skip: true, reason: 'The message is empty' };
    const max = channel === 'SMS' ? SMS_MAX_CHARS : WHATSAPP_MAX_CHARS;
    if (body.length > max) return { ok: false, skip: true, reason: `The message is longer than ${max} characters` };
    if (channel === 'SMS' && purpose === 'PLAN' && !body.trim().endsWith(SMS_OPT_OUT_LINE)) {
      return { ok: false, skip: true, reason: 'A first-contact SMS must end with the opt-out line' };
    }
  }
  if (channel === 'WHATSAPP' && !request.template && lead && !direct) {
    if (!whatsappWindowOpen(await lastInboundAt(tenantId, lead.id, 'WHATSAPP'), now)) {
      return { ok: false, skip: true, reason: 'The 24-hour WhatsApp window is closed: only an approved template can be sent' };
    }
  }

  // 9. Messaging hours in the lead's local time (a person's reply, a test and the opt-out confirmation are not held back).
  const timeZone = await resolveTimeZone(tenantId, lead ?? {});
  if (purpose === 'PLAN' || purpose === 'ANSWER') {
    const window = windowOf(settings, purpose);
    if (!inWindow(window, timeZone, now)) return { ok: false, retryAt: nextWindowStart(window, timeZone, now) };
  }

  // 10. Per-lead daily maximum (plan messages only: direct answers are not counted). Read here; the send itself
  // reserves its place atomically (see reserveAttempt in messaging-send.ts), so runs at the same time cannot pass it.
  if (purpose === 'PLAN' && lead) {
    const sentToday = await planMessagesToday(tenantId, lead.id, timeZone, now);
    if (sentToday >= settings.maxMessagesPerLeadPerDay) {
      return { ok: false, retryAt: nextWindowStart(windowOf(settings, purpose), timeZone, now) };
    }
  }

  // 10b. A person's own messages do not count against the AI's per-lead limit but have a hard cap of their own.
  if (purpose === 'MANUAL' && lead) {
    const cap = manualCapPerLead(settings);
    if ((await planMessagesToday(tenantId, lead.id, timeZone, now, 'MANUAL')) >= cap) {
      return { ok: false, skip: true, reason: `The limit of ${cap} messages a day to one lead has been reached. Try again tomorrow.` };
    }
  }

  // 11. Per-tenant daily maximum for both channels (AI and manual messages), counted only when a message is about to go.
  if (purpose === 'PLAN' || purpose === 'ANSWER' || purpose === 'MANUAL') {
    const scope = `ai-rep:${tenantId}`;
    if (settings.consumeTenantLimit === false) {
      if ((await readUsage('messages', scope)) >= settings.maxMessagesPerDay) {
        return { ok: false, retryAt: nextWindowStart(windowOf(settings, purpose), timeZone, now) };
      }
      return { ok: true, to, timeZone };
    }
    try {
      await consumeLimit('messages', scope, settings.maxMessagesPerDay);
    } catch (error) {
      if (error instanceof TooManyRequestsError || (error as { statusCode?: number })?.statusCode === 429) {
        return { ok: false, retryAt: nextWindowStart(windowOf(settings, purpose), timeZone, now) };
      }
      throw error;
    }
  }
  return { ok: true, to, timeZone };
}

/** Outbound messages of one kind (plan messages by default) to this lead since the lead's local midnight (a refused send does not count). */
export async function planMessagesToday(tenantId: string, leadId: string, timeZone: string, now: Date, kind: 'PLAN' | 'MANUAL' = 'PLAN'): Promise<number> {
  return prisma.aiRepMessage.count({
    where: {
      tenantId,
      leadId,
      direction: 'OUTBOUND',
      kind,
      status: { not: 'FAILED' },
      createdAt: { gte: startOfLocalDayIn(now, timeZone) },
    },
  });
}

export const MESSAGING_PAUSE_AFTER = MESSAGING_MAX_FAILURES;
