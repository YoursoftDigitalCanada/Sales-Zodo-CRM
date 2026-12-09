// One place that sends a meeting message to a guest, on any channel, through the existing guards:
//   EMAIL: the email guard (check), then the owner's mailbox with the usual footer.
//   SMS / WHATSAPP: sendGuarded (consent, opt-out, quiet hours, limits, the provider's rules, one message per key).
// It does not know about the engine, so the engine can use it without a cycle.
import { logger } from '../../../common/utils/logger';
import { buildOutreachBody } from '../../ai-agent/outreach.service';
import { emailsService } from '../../emails/emails.service';
import { check, GuardSettings, ownerMailboxReady } from '../ai-rep.guard';
import type { MessageGuardSettings } from '../ai-rep.message-guard';
import { sendGuarded, wentOut } from '../messaging/messaging-send';
import type { TextChannel, TextOut } from './texts';

export interface Guards {
  email: GuardSettings;
  message: MessageGuardSettings;
}

export interface GuestLead {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  mobileNo?: string | null;
  country?: string | null;
  timezone?: string | null;
  doNotContact?: boolean | null;
  smsConsent?: boolean | null;
  whatsappConsent?: boolean | null;
}

export type Sent = { status: 'sent' } | { status: 'not_now'; retryAt: Date } | { status: 'blocked'; reason: string } | { status: 'failed'; reason: string };

export interface SendParams {
  tenantId: string;
  ownerUserId: string;
  ownerEmployeeId?: string | null;
  /** The lead, when the guest is one (consent, opt-out and the timeline then apply to them). */
  lead: GuestLead | null;
  /** The enrollment's lease is checked inside a message send; leave out after the enrollment is finished. */
  enrollment?: { id: string; tenantId: string; leadId: string } | null;
  channel: TextChannel;
  /** The guest's email for the EMAIL channel when there is no lead. */
  guestEmail?: string | null;
  guestTimezone?: string | null;
  text: TextOut;
  idempotencyKey: string;
  guards: Guards;
  now: Date;
}

async function sendEmailTo(p: SendParams): Promise<Sent> {
  const to = ((p.lead?.email || p.guestEmail) ?? '').trim();
  if (!to) return { status: 'failed', reason: 'No email address' };
  // Checked here first: the guard's own "mailbox missing" notice says the AI rep is paused, which is not true of a meeting notice.
  if (!(await ownerMailboxReady(p.tenantId, p.ownerUserId))) return { status: 'blocked', reason: 'The owner has no connected email mailbox' };
  const guardLead = { id: p.lead?.id ?? `guest:${p.idempotencyKey}`, email: to, timezone: p.lead?.timezone ?? p.guestTimezone ?? null, doNotContact: p.lead?.doNotContact ?? false };
  const guardEnrollment = { id: p.enrollment?.id ?? `guest:${p.idempotencyKey}`, tenantId: p.tenantId, ownerUserId: p.ownerUserId };
  // The guest gave this address (or the lead is already in the rep's care), so a personal address is fine; every other
  // rule still holds: do-not-email list, the owner's mailbox, the sending window, the daily limits.
  const verdict = await check({ ...p.guards.email, allowPersonalEmails: true }, guardEnrollment, guardLead, p.now);
  if (!verdict.ok) {
    if ('retryAt' in verdict) return { status: 'not_now', retryAt: verdict.retryAt };
    return { status: 'blocked', reason: verdict.reason };
  }
  try {
    const body = buildOutreachBody(p.tenantId, to, p.text.body);
    const name = [p.lead?.firstName, p.lead?.lastName].filter(Boolean).join(' ') || undefined;
    await emailsService.sendEmail(
      p.tenantId,
      p.ownerUserId,
      { toAddresses: [{ email: to, name }], subject: p.text.subject, bodyText: body.bodyText, bodyHtml: body.bodyHtml, ...(p.lead ? { leadId: p.lead.id } : {}) },
      { employeeId: p.ownerEmployeeId ?? undefined, userId: p.ownerUserId },
    );
    return { status: 'sent' };
  } catch (error) {
    logger.warn('[AI Rep] meeting email failed', { error: (error as Error).message });
    return { status: 'failed', reason: 'The email could not be sent' };
  }
}

export async function sendToGuest(p: SendParams): Promise<Sent> {
  if (p.channel === 'EMAIL') return sendEmailTo(p);
  if (!p.lead) return { status: 'failed', reason: 'Messages need a lead with consent' };
  const result = await sendGuarded({
    tenantId: p.tenantId,
    settings: p.guards.message,
    lead: p.lead,
    enrollment: p.enrollment ?? null,
    channel: p.channel,
    purpose: 'ANSWER',
    body: p.text.body,
    idempotencyKey: p.idempotencyKey,
    now: p.now,
  });
  if (wentOut(result)) return { status: 'sent' };
  if (result.status === 'not_now') return { status: 'not_now', retryAt: result.retryAt };
  if (result.status === 'block') return { status: 'blocked', reason: result.reason };
  if (result.status === 'skip') return { status: 'failed', reason: result.reason };
  return { status: 'failed', reason: 'reason' in result ? result.reason : 'The message was not sent' };
}

