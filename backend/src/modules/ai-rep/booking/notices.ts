// Messages about a meeting that already exists: the confirmation, a new time, a cancellation, and the 24-hour and
// 1-hour reminders. All of them go through send.ts (the guards). A sweep from the worker catches everything the
// immediate hooks missed (a restart, a closed sending window, a failed send), so a booked meeting is always confirmed
// and reminded once, never twice: each message has a claim on the meeting row (confirmedAt, reminder24SentAt,
// reminder1SentAt) and, on SMS and WhatsApp, an idempotency key.
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { guardSettings } from '../ai-rep.engine';
import { logEvent } from '../ai-rep.events';
import { validTimeZone } from '../ai-rep.guard';
import { messageGuardSettings } from '../ai-rep.message-engine';
import { getSettings } from '../ai-rep.settings';
import { bookingUrl, getAvailability, manageUrl } from './availability';
import { setMeetingHooks } from './booking.hooks';
import { MeetingRow, ownerName } from './booking.service';
import { Sent, sendToGuest } from './send';
import { addressKey, giveBackNotice, MAX_NOTICES_PER_ADDRESS_PER_DAY, takeNotice } from './limits';
import { cancellationText, confirmationText, reminderText, TextChannel, TextContext, TextOut } from './texts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export type NoticeKind = 'CONFIRMATION' | 'MOVED' | 'CANCELLED' | 'REMINDER_24' | 'REMINDER_1';
/** A reminder is not worth sending once the meeting is this close (or past), and a 24 h one not once the 1 h one is due. */
const REMINDER_24_MIN_LEAD_MS = 2 * HOUR;
/** No 24 hour reminder for a meeting that was booked less than this far ahead. */
const REMINDER_24_MIN_BOOKED_AHEAD_MS = 20 * HOUR;
const SWEEP_BATCH = 100;

const channelOf = (m: MeetingRow): TextChannel => (m.channel === 'SMS' || m.channel === 'WHATSAPP' ? m.channel : 'EMAIL');

export async function sendNotice(meeting: MeetingRow, kind: NoticeKind, now: Date = new Date()): Promise<Sent> {
  // Everything the message needs is read at once (the confirmation is sent right after the guest's request).
  const leadSelect = { id: true, firstName: true, lastName: true, email: true, phone: true, mobileNo: true, country: true, timezone: true, doNotContact: true, smsConsent: true, whatsappConsent: true } as const;
  const [settings, lead, availability, tenant, host] = await Promise.all([
    getSettings(meeting.tenantId),
    meeting.leadId ? prisma.lead.findFirst({ where: { id: meeting.leadId, tenantId: meeting.tenantId }, select: leadSelect }) : Promise.resolve(null),
    getAvailability(meeting.tenantId, meeting.ownerUserId),
    prisma.tenant.findUnique({ where: { id: meeting.tenantId }, select: { name: true } }),
    ownerName(meeting.tenantId, meeting.ownerUserId),
  ]);
  const email = guardSettings(settings);
  const guards = {
    // The guest asked for the meeting, so the notices about it do not need the AI rep switched on; a pause-all still
    // holds the reminders (a confirmation or cancellation answers the guest's own action).
    // A notice about a meeting the guest asked for is not AI outreach: it does not use the tenant's daily AI allowance (its own caps are below).
    email: { ...email, enabled: true, paused: kind.startsWith('REMINDER') ? settings.paused : false, skipTenantLimit: true },
    message: messageGuardSettings(settings),
  };
  const timeZone = validTimeZone(meeting.guestTimezone) ?? validTimeZone(lead?.timezone) ?? availability.timezone;
  const ctx: TextContext = { guestName: meeting.guestName, host, business: tenant?.name || '', title: availability.meetingTitle, timeZone };
  const manage = manageUrl(meeting.manageToken);
  const build = (channel: TextChannel): TextOut => {
    switch (kind) {
      case 'CONFIRMATION': return confirmationText(ctx, meeting.startsAt, manage, channel);
      case 'MOVED': return confirmationText(ctx, meeting.startsAt, manage, channel, true);
      case 'CANCELLED': return cancellationText(ctx, meeting.startsAt, availability.enabled ? bookingUrl(availability.bookingToken) : null, channel);
      case 'REMINDER_24': return reminderText(ctx, meeting.startsAt, manage, channel, 24, now);
      default: return reminderText(ctx, meeting.startsAt, manage, channel, 1, now);
    }
  };
  const key = `meeting:${meeting.id}:${kind}:${meeting.startsAt.getTime()}`;
  const base = { tenantId: meeting.tenantId, ownerUserId: meeting.ownerUserId, ownerEmployeeId: meeting.ownerEmployeeId, lead, guestEmail: meeting.guestEmail, guestTimezone: timeZone, guards, now };
  const channel = channelOf(meeting);
  /** Email goes out under a daily cap per recipient address: nobody can be sent a stream of messages about meetings. */
  const deliver = async (via: TextChannel, idempotencyKey: string): Promise<Sent> => {
    if (via !== 'EMAIL') return sendToGuest({ ...base, channel: via, text: build(via), idempotencyKey });
    const to = (lead?.email || meeting.guestEmail || '').trim();
    // The place is taken first (atomic, so concurrent sends cannot both pass) and given back when nothing went out.
    const key = to ? addressKey(to) : null;
    if (key && !(await takeNotice(meeting.tenantId, 'ADDRESS', key, MAX_NOTICES_PER_ADDRESS_PER_DAY, now))) {
      return { status: 'blocked', reason: 'Too many messages to this address today' };
    }
    let result: Sent;
    try {
      result = await sendToGuest({ ...base, channel: via, text: build(via), idempotencyKey });
    } catch (error) {
      if (key) await giveBackNotice(meeting.tenantId, 'ADDRESS', key, now).catch(() => undefined);
      throw error;
    }
    if (result.status !== 'sent' && key) await giveBackNotice(meeting.tenantId, 'ADDRESS', key, now).catch(() => undefined);
    return result;
  };
  let sent = await deliver(channel, key);
  // The lead's phone channel is closed to us (no consent, opted out, limit): the guest's email still gets the notice.
  if (channel !== 'EMAIL' && (sent.status === 'blocked' || sent.status === 'failed') && (lead?.email || meeting.guestEmail)) {
    sent = await deliver('EMAIL', `${key}:email`);
  }
  if (sent.status === 'sent') {
    if (kind === 'CONFIRMATION' || kind === 'MOVED') await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId }, data: { confirmedAt: now, confirmSentAt: now } });
    if (kind.startsWith('REMINDER') && meeting.enrollmentId) {
      const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { id: meeting.enrollmentId, tenantId: meeting.tenantId } });
      if (enrollment) await logEvent(enrollment, 'MEETING_REMINDER', `Reminder sent to ${meeting.guestName} for the meeting`, { channel, metadata: { meetingId: meeting.id, kind } }).catch(() => undefined);
    }
  }
  return sent;
}

/** A claim that was made but never completed is picked up again after this long, and given up after the longer one. */
const CLAIM_STALE_MS = 15 * MINUTE;
const CLAIM_GIVE_UP_MS = 2 * HOUR;
const MAX_CONFIRM_ATTEMPTS = 5;

/** Can this meeting's confirmation (or new-time notice) be claimed now? Not sent yet, not held by someone sending it, and not given up. */
function confirmOpen(m: { confirmSentAt: Date | null; confirmedAt: Date | null; confirmAttempts: number }, now: Date): boolean {
  if (m.confirmSentAt || m.confirmAttempts >= MAX_CONFIRM_ATTEMPTS) return false;
  if (!m.confirmedAt) return true;
  const age = now.getTime() - m.confirmedAt.getTime();
  return age >= CLAIM_STALE_MS && age <= CLAIM_GIVE_UP_MS; // an unfinished claim: retried, then given up
}

/**
 * Sends a confirmation or new-time notice exactly once between the request's hook and the worker sweep. The claim is
 * `confirmedAt` (atomic); "really sent" is `confirmSentAt`. A send that did not go out gives the claim back (so the next
 * sweep retries, up to a few times); one that cannot ever go out (no mailbox, blocked address) is given up; a claim whose
 * owner stopped is taken over after a while.
 */
async function confirmOnce(meeting: MeetingRow, kind: 'CONFIRMATION' | 'MOVED', now: Date): Promise<Sent | null> {
  const claim = await prisma.aiRepMeeting.updateMany({
    where: {
      id: meeting.id,
      tenantId: meeting.tenantId,
      status: 'BOOKED',
      confirmSentAt: null,
      confirmAttempts: { lt: MAX_CONFIRM_ATTEMPTS },
      OR: [{ confirmedAt: null }, { confirmedAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS), gt: new Date(now.getTime() - CLAIM_GIVE_UP_MS) } }],
    },
    data: { confirmedAt: now, confirmAttempts: { increment: 1 } },
  });
  if (claim.count !== 1) return null;
  const release = () => prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId, confirmedAt: now, confirmSentAt: null }, data: { confirmedAt: null } });
  let result: Sent;
  try {
    result = await sendNotice(meeting, kind, now);
  } catch (error) {
    await release().catch(() => undefined);
    throw error;
  }
  if (result.status === 'sent') return result;
  if (result.status === 'not_now') {
    // Postponed (sending hours, limits): not an attempt that counts.
    await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId, confirmedAt: now, confirmSentAt: null }, data: { confirmedAt: null, confirmAttempts: { decrement: 1 } } });
  } else if (result.status === 'failed') {
    const row = await prisma.aiRepMeeting.findFirst({ where: { id: meeting.id, tenantId: meeting.tenantId }, select: { confirmAttempts: true } });
    if ((row?.confirmAttempts ?? 0) >= MAX_CONFIRM_ATTEMPTS) await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId, confirmSentAt: null }, data: { confirmSentAt: now } }); // given up
    else await release();
  } else {
    await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId, confirmSentAt: null }, data: { confirmSentAt: now } }); // blocked: it cannot go out, do not retry
  }
  return result;
}

/** Hooks: fire and forget, never throw. A failure only means the sweep sends the notice a little later. */
const safe = (kind: NoticeKind) => async (meeting: MeetingRow): Promise<void> => {
  try {
    if (kind === 'MOVED') {
      // A move starts the reminders over for the new time.
      await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId }, data: { reminder24SentAt: null, reminder1SentAt: null } });
    }
    if (kind === 'CONFIRMATION' || kind === 'MOVED') {
      await confirmOnce(meeting, kind, new Date());
      return;
    }
    await sendNotice(meeting, kind);
  } catch (error) {
    logger.warn('[AI Rep] meeting notice failed', { meetingId: meeting.id, kind, error: (error as Error).message });
  }
};
setMeetingHooks({ booked: safe('CONFIRMATION'), moved: safe('MOVED'), cancelled: safe('CANCELLED') });

/**
 * The worker's sweep: confirmations that were not sent, and the reminders that are due. A row is claimed (its stamp
 * set) before sending, so two workers never send the same one; a send that is only postponed (sending hours, limits)
 * gives the claim back, and one that cannot ever go out keeps it so it is not retried forever.
 */
export async function sweepMeetings(now: Date = new Date(), scope: { tenantId?: string } = {}): Promise<number> {
  let sent = 0;
  const horizon = new Date(now.getTime() + 25 * HOUR);
  const rows = await prisma.aiRepMeeting.findMany({
    where: { ...(scope.tenantId ? { tenantId: scope.tenantId } : {}), status: 'BOOKED', startsAt: { gt: now, lte: new Date(now.getTime() + 40 * 24 * HOUR) }, OR: [{ confirmSentAt: null, confirmedAt: null }, { confirmSentAt: null, confirmedAt: { gt: new Date(now.getTime() - CLAIM_GIVE_UP_MS) } }, { startsAt: { lte: horizon } }] },
    orderBy: { startsAt: 'asc' },
    take: SWEEP_BATCH,
  });
  for (const meeting of rows) {
    try {
      const untilStart = meeting.startsAt.getTime() - now.getTime();
      let confirmedNow = false;
      if (confirmOpen(meeting, now) && now.getTime() - meeting.createdAt.getTime() > MINUTE) {
        const result = await confirmOnce(meeting, meeting.rescheduledCount > 0 ? 'MOVED' : 'CONFIRMATION', now);
        if (result?.status === 'sent') { sent++; confirmedNow = true; }
      }
      const due: Array<{ field: 'reminder24SentAt' | 'reminder1SentAt'; kind: NoticeKind }> = [];
      // The guest was told about the booking (or the move) at `told`: no reminder within 30 minutes of that, and none of the 24 hour kind
      // unless the meeting is about 20 hours or more after it. A moved meeting counts from the time of the move (its confirmation).
      const told = meeting.rescheduledCount > 0 ? meeting.confirmedAt ?? now : meeting.createdAt;
      const settled = !confirmedNow && now.getTime() - told.getTime() > 30 * MINUTE;
      if (!settled) { /* none yet */ } else if (untilStart <= HOUR && untilStart > 0) due.push({ field: 'reminder1SentAt', kind: 'REMINDER_1' });
      else if (untilStart <= 24 * HOUR && untilStart > REMINDER_24_MIN_LEAD_MS) {
        // A meeting made less than about 20 hours ahead gets no "24 hour" reminder (the guest was told moments ago); the 1 hour one still goes.
        const bookedAhead = meeting.startsAt.getTime() - told.getTime();
        if (bookedAhead >= REMINDER_24_MIN_BOOKED_AHEAD_MS) due.push({ field: 'reminder24SentAt', kind: 'REMINDER_24' });
        else if (!meeting.reminder24SentAt) await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, status: 'BOOKED', reminder24SentAt: null }, data: { reminder24SentAt: now } });
      }
      for (const { field, kind } of due) {
        if (meeting[field]) continue;
        const claim = await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, status: 'BOOKED', [field]: null }, data: { [field]: now } });
        if (claim.count !== 1) continue;
        const result = await sendNotice(meeting, kind, now);
        if (result.status === 'sent') sent++;
        else if (result.status === 'not_now') await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, [field]: now }, data: { [field]: null } });
      }
    } catch (error) {
      logger.warn('[AI Rep] meeting sweep failed for one meeting', { meetingId: meeting.id, error: (error as Error).message });
    }
  }
  return sent;
}
