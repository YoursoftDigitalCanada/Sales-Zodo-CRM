// Booking: the one place a meeting is created, moved or cancelled.
//
// Double-booking protection has two layers. (1) Every change for one owner runs inside a transaction that first takes a
// Postgres advisory lock on that owner, then reads the owner's busy time and checks the slot against the working hours,
// buffers and notice: two people asking for the same time are made to queue, and the second finds it taken. (2) The
// table itself refuses two BOOKED meetings of the same owner that overlap (exclusion constraint
// ai_rep_meeting_no_overlap), so even a code path that forgot the lock cannot create a double booking.

import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { notificationsService } from '../../notifications/notifications.service';
import { logEvent } from '../ai-rep.events';
import { stripControl } from '../ai-rep.text';
import { validTimeZone } from '../ai-rep.guard';
import { AvailabilityRow, getAvailability, newManageToken, rulesOf } from './availability';
import { computeSlots, formatSlot, pickOffers, Slot } from './slots';
import { giveBackNotice, MAX_BOOKINGS_PER_ADDRESS_PER_DAY, MAX_BOOKINGS_PER_LINK_PER_DAY, normalizeEmail, takeNotice } from './limits';
import { plausibleStart } from './start-time';
import { stripLinks } from './texts';
import { employeeIdOf, loadBusy } from './slots.service';

export const MEETING_SOURCES = ['LINK', 'EMAIL', 'SMS', 'WHATSAPP', 'OWNER', 'CALL'] as const;
export type MeetingSource = (typeof MEETING_SOURCES)[number];
export type MeetingChannel = 'EMAIL' | 'SMS' | 'WHATSAPP';
export type MeetingRow = Prisma.AiRepMeetingGetPayload<Record<string, never>>;

/** A guest may hold at most this many upcoming meetings with one owner (one person cannot take the whole calendar). */
export const MAX_OPEN_PER_GUEST = 3;
/** Bookings through one link in an hour, whoever makes them. */
export const MAX_LINK_BOOKINGS_PER_HOUR = 30;
const LOCK_TIMEOUT_MS = 10_000;
const MAX_ALTERNATIVES = 3;
const QUALIFY_FROM = ['NEW', 'CONTACTED', 'NO_RESPONSE'];

export interface Guest {
  name: string;
  email?: string | null;
  phone?: string | null;
  timezone?: string | null;
  note?: string | null;
}

export interface BookParams {
  tenantId: string;
  ownerUserId: string;
  startsAt: Date;
  guest: Guest;
  leadId?: string | null;
  source: MeetingSource;
  channel?: MeetingChannel | null;
  now?: Date;
  /** Saves the enrollment's change (the engine passes its lease-checked save); default writes it directly. */
  saveEnrollment?: (data: Prisma.AiRepEnrollmentUpdateManyMutationInput) => Promise<void>;
}

export type BookResult =
  | { status: 'booked'; meeting: MeetingRow }
  /** The time is not free (any more): up to three other options, in the guest's timezone where known. */
  | { status: 'taken'; alternatives: Slot[] }
  | { status: 'refused'; reason: string };

class SlotTaken extends Error {}
class TooManyOpen extends Error {
  constructor(readonly via: 'link' | 'call' = 'link') {
    super('too many open meetings');
  }
}

const isOverlapError = (error: unknown): boolean => {
  const text = `${(error as { message?: string })?.message ?? ''} ${(error as { meta?: { message?: string } })?.meta?.message ?? ''}`;
  return /ai_rep_meeting_no_overlap|23P01|exclusion constraint/i.test(text);
};

const clean = (value: unknown, max: number): string => stripControl(String(value ?? '')).replace(/\s+/g, ' ').trim().slice(0, max);
/** Text a guest typed: no control characters and nothing link-like, so it cannot carry a link into a message or the owner's calendar. */
const cleanGuest = (value: unknown, max: number): string => clean(stripLinks(clean(value, max * 2)), max);

/** The advisory lock key of one owner: held until the transaction ends. */
async function lockOwner(tx: Prisma.TransactionClient, tenantId: string, userId: string): Promise<void> {
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ai-rep-meeting:${tenantId}:${userId}`}, 0))`);
}

async function alternativesFor(availability: AvailabilityRow, tenantId: string, userId: string, tz: string | null | undefined, now: Date, excludeMeetingId?: string | null): Promise<Slot[]> {
  const rules = rulesOf(availability);
  const horizon = new Date(now.getTime() + (rules.maxDaysAhead + 1) * 86_400_000);
  const busy = await loadBusy(prisma, { tenantId, userId, from: now, to: horizon, excludeMeetingId });
  const slots = computeSlots(rules, busy, now, { from: now, to: horizon });
  return pickOffers(slots, { leadTimeZone: validTimeZone(tz) ?? rules.timezone, count: MAX_ALTERNATIVES });
}

export async function ownerName(tenantId: string, userId: string): Promise<string> {
  const employee = await prisma.employee.findFirst({ where: { tenantId, userId }, select: { user: { select: { firstName: true, lastName: true } } } }).catch(() => null);
  return [employee?.user?.firstName, employee?.user?.lastName].filter(Boolean).join(' ').trim() || 'your contact';
}

export async function bookMeeting(p: BookParams): Promise<BookResult> {
  const now = p.now ?? new Date();
  const startsAt = new Date(p.startsAt);
  // Absurd times are refused before anything is read (a date at the edge of the calendar would break the arithmetic below).
  if (!plausibleStart(startsAt, now)) return { status: 'refused', reason: 'That time is not valid' };
  const availability = await getAvailability(p.tenantId, p.ownerUserId);
  if (p.source !== 'OWNER' && !availability.enabled) return { status: 'refused', reason: 'Booking is not switched on' };
  const rules = rulesOf(availability);
  const endsAt = new Date(startsAt.getTime() + rules.meetingMinutes * 60_000);

  const lead = p.leadId
    ? await prisma.lead.findFirst({ where: { id: p.leadId, tenantId: p.tenantId }, select: { id: true, firstName: true, lastName: true, email: true, phone: true, mobileNo: true, timezone: true, companyName: true } })
    : null;
  if (p.leadId && !lead) return { status: 'refused', reason: 'The lead was not found' };
  const fromGuest = p.source === 'LINK';
  const name = (fromGuest ? cleanGuest(p.guest.name, 120) : clean(p.guest.name, 120)) || [lead?.firstName, lead?.lastName].filter(Boolean).join(' ') || 'Guest';
  const email = clean(p.guest.email ?? lead?.email, 254).toLowerCase() || null;
  const phone = (fromGuest ? cleanGuest(p.guest.phone ?? lead?.mobileNo ?? lead?.phone, 40) : clean(p.guest.phone ?? lead?.mobileNo ?? lead?.phone, 40)) || null;
  const guestTimezone = validTimeZone(p.guest.timezone) ?? validTimeZone(lead?.timezone) ?? null;
  const note = (fromGuest ? cleanGuest(p.guest.note, 1000) : clean(p.guest.note, 1000)) || null;

  // Abuse limits for the public link (a person's own booking of a lead, or the owner's, is not limited here).
  if (p.source === 'LINK') {
    const lastHour = await prisma.aiRepMeeting.count({ where: { tenantId: p.tenantId, ownerUserId: p.ownerUserId, source: 'LINK', createdAt: { gte: new Date(now.getTime() - 3_600_000) } } });
    if (lastHour >= MAX_LINK_BOOKINGS_PER_HOUR) return { status: 'refused', reason: 'Too many bookings just now. Please try again later.' };
    if (email) {
      // The same person however the address is written; the three-open limit is checked again inside the owner lock.
      const dayStart = new Date(now.getTime() - 24 * 3_600_000);
      const sameDay = await prisma.aiRepMeeting.findMany({ where: { tenantId: p.tenantId, source: 'LINK', createdAt: { gte: dayStart }, guestEmail: { not: null } }, select: { guestEmail: true }, take: 2000 });
      const key = normalizeEmail(email);
      if (sameDay.filter((m) => normalizeEmail(m.guestEmail) === key).length >= MAX_BOOKINGS_PER_ADDRESS_PER_DAY) {
        return { status: 'refused', reason: 'There have been a lot of bookings for this email address today. Please try again tomorrow.' };
      }
    }
    // One link only takes so many bookings in a day: each one is followed by messages from the owner's mailbox.
    if (!(await takeNotice(p.tenantId, 'LINK', availability.id, MAX_BOOKINGS_PER_LINK_PER_DAY, now))) {
      return { status: 'refused', reason: 'This booking link has reached its limit for today. Please try again tomorrow.' };
    }
  }

  // The place under the link's daily cap is used only by a booking that happens: it is given back when the time was taken or refused.
  const linkPlace = p.source === 'LINK';
  const giveBackLinkPlace = () => (linkPlace ? giveBackNotice(p.tenantId, 'LINK', availability.id, now).catch(() => undefined) : Promise.resolve());
  const ownerEmployeeId = await employeeIdOf(prisma, p.tenantId, p.ownerUserId).catch(async (e) => { await giveBackLinkPlace(); throw e; });
  let meeting: MeetingRow;
  try {
    meeting = await prisma.$transaction(
      async (tx) => {
        await lockOwner(tx, p.tenantId, p.ownerUserId);
        if (p.source === 'LINK' && email) {
          // Inside the lock, so ten bookings at the same moment cannot all pass the check. Compared as the same person.
          const key = normalizeEmail(email);
          const open = await tx.aiRepMeeting.findMany({ where: { tenantId: p.tenantId, ownerUserId: p.ownerUserId, status: 'BOOKED', startsAt: { gt: now }, guestEmail: { not: null } }, select: { guestEmail: true }, take: 2000 });
          if (open.filter((m) => normalizeEmail(m.guestEmail) === key).length >= MAX_OPEN_PER_GUEST) throw new TooManyOpen();
        }
        if (p.source === 'CALL' && lead) {
          // The AI booking from a call: the same limit for the lead, checked inside the lock too.
          const open = await tx.aiRepMeeting.count({ where: { tenantId: p.tenantId, ownerUserId: p.ownerUserId, leadId: lead.id, status: 'BOOKED', startsAt: { gt: now } } });
          if (open >= MAX_OPEN_PER_GUEST) throw new TooManyOpen('call');
        }
        const busy = await loadBusy(tx, { tenantId: p.tenantId, userId: p.ownerUserId, from: startsAt, to: endsAt });
        const free = computeSlots(rules, busy, now, { from: startsAt, to: startsAt });
        if (!free.some((s) => s.startsAt.getTime() === startsAt.getTime())) throw new SlotTaken();
        const event = await tx.calendarEvent.create({
          data: {
            tenantId: p.tenantId,
            title: `${availability.meetingTitle}: ${name}`.slice(0, 200),
            description: [`Booked through the AI Sales Rep (${p.source.toLowerCase()}).`, email ? `Email: ${email}` : '', phone ? `Phone: ${phone}` : '', note ? `Note: ${note}` : ''].filter(Boolean).join('\n'),
            eventType: 'MEETING',
            status: 'SCHEDULED',
            category: 'meeting',
            startTime: startsAt,
            endTime: endsAt,
            timezone: rules.timezone,
            reminderMinutes: 60,
            createdById: ownerEmployeeId,
            leadId: lead?.id ?? null,
          },
        });
        return tx.aiRepMeeting.create({
          data: {
            tenantId: p.tenantId,
            ownerUserId: p.ownerUserId,
            ownerEmployeeId,
            leadId: lead?.id ?? null,
            calendarEventId: event.id,
            startsAt,
            endsAt,
            source: p.source,
            channel: p.channel ?? (email ? 'EMAIL' : null),
            guestName: name,
            guestEmail: email,
            guestPhone: phone,
            guestTimezone,
            note,
            manageToken: newManageToken(),
          },
        });
      },
      { timeout: LOCK_TIMEOUT_MS, maxWait: LOCK_TIMEOUT_MS },
    );
  } catch (error) {
    await giveBackLinkPlace();
    if (error instanceof TooManyOpen && error.via === 'call') return { status: 'refused', reason: 'There are already upcoming meetings booked. Say that someone will follow up.' };
    if (error instanceof TooManyOpen) return { status: 'refused', reason: `You already have ${MAX_OPEN_PER_GUEST} upcoming meetings. Change one of them instead.` };
    if (error instanceof SlotTaken || isOverlapError(error)) {
      return { status: 'taken', alternatives: await alternativesFor(availability, p.tenantId, p.ownerUserId, guestTimezone, now) };
    }
    throw error;
  }

  await afterBooked(meeting, lead, p.saveEnrollment, now);
  return { status: 'booked', meeting };
}

type LeadFacts = { id: string; firstName: string; lastName: string } | null;

/** Everything that follows a booking: the lead, the enrollment, the timeline, the owner's notice. Each part is best effort: the meeting stands. */
async function afterBooked(meeting: MeetingRow, lead: LeadFacts, saveEnrollment: BookParams['saveEnrollment'], now: Date): Promise<void> {
  const when = formatSlot(meeting.startsAt, (await getAvailability(meeting.tenantId, meeting.ownerUserId)).timezone);
  const guest = meeting.guestName;
  let enrollment: Prisma.AiRepEnrollmentGetPayload<Record<string, never>> | null = null;
  try {
    if (lead) {
      enrollment = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: meeting.tenantId, leadId: lead.id } });
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: meeting.tenantId, status: { in: QUALIFY_FROM as never } }, data: { status: 'QUALIFIED' } });
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: meeting.tenantId }, data: { temperature: 'HOT' } });
    }
    if (enrollment) {
      await prisma.aiRepMeeting.updateMany({ where: { id: meeting.id, tenantId: meeting.tenantId }, data: { enrollmentId: enrollment.id } });
      if (enrollment.status !== 'COMPLETED' && enrollment.status !== 'STOPPED') {
        const patch: Prisma.AiRepEnrollmentUpdateManyMutationInput = {
          status: 'COMPLETED',
          outcome: 'MEETING_BOOKED',
          stopReason: null,
          endedAt: now,
          nextActionAt: null,
          messageDueAt: null,
          offeredSlots: Prisma.DbNull,
          offerChannel: null,
          bookingAttempts: 0,
          pendingDraft: Prisma.DbNull,
        };
        if (saveEnrollment) await saveEnrollment(patch);
        else await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: meeting.tenantId, status: { notIn: ['COMPLETED', 'STOPPED'] } }, data: { ...patch, leaseUntil: null } });
      }
      await logEvent(enrollment, 'MEETING_BOOKED', `Meeting booked with ${guest} for ${when}`, { channel: meeting.source === 'LINK' || meeting.source === 'OWNER' ? undefined : meeting.source, metadata: { meetingId: meeting.id, startsAt: meeting.startsAt.toISOString(), source: meeting.source } });
    } else if (lead) {
      await prisma.leadActivity.create({ data: { leadId: lead.id, type: 'AI_REP', title: `Meeting booked with ${guest} for ${when}`, metadata: { eventType: 'MEETING_BOOKED', meetingId: meeting.id, source: meeting.source } as Prisma.InputJsonValue } });
    }
  } catch (error) {
    logger.warn('[AI Rep] after-booking updates failed', { meetingId: meeting.id, error: (error as Error).message });
  }
  try {
    await notificationsService.create({
      userId: meeting.ownerUserId,
      tenantId: meeting.tenantId,
      title: `Meeting booked: ${guest}`,
      message: `${guest} booked ${when}.`,
      type: 'INFO',
      actionUrl: meeting.leadId ? `/leads/${meeting.leadId}` : '/booking-pages',
      actionLabel: meeting.leadId ? 'Open lead' : 'Open meetings',
      metadata: { source: 'ai-rep', meetingId: meeting.id },
    });
  } catch (error) {
    logger.warn('[AI Rep] meeting notification failed', { meetingId: meeting.id, error: (error as Error).message });
  }
}

export interface MoveParams {
  tenantId: string;
  meetingId: string;
  startsAt: Date;
  by: 'GUEST' | 'OWNER';
  now?: Date;
}

export type MoveResult = { status: 'moved'; meeting: MeetingRow } | { status: 'taken'; alternatives: Slot[] } | { status: 'refused'; reason: string };

export const MAX_RESCHEDULES = 5;

/** Moves a BOOKED meeting to another free time (its own time counts as free). The confirmation and reminders are sent again. */
export async function rescheduleMeeting(p: MoveParams): Promise<MoveResult> {
  const now = p.now ?? new Date();
  if (!plausibleStart(new Date(p.startsAt), now)) return { status: 'refused', reason: 'That time is not valid' };
  const existing = await prisma.aiRepMeeting.findFirst({ where: { id: p.meetingId, tenantId: p.tenantId } });
  if (!existing) return { status: 'refused', reason: 'The meeting was not found' };
  if (existing.status !== 'BOOKED') return { status: 'refused', reason: 'This meeting was cancelled' };
  if (existing.startsAt.getTime() <= now.getTime()) return { status: 'refused', reason: 'This meeting has already started' };
  if (p.by === 'GUEST' && existing.rescheduledCount >= MAX_RESCHEDULES) return { status: 'refused', reason: 'This meeting has been moved too many times. Please contact us.' };
  const availability = await getAvailability(p.tenantId, existing.ownerUserId);
  if (p.by === 'GUEST' && !availability.enabled) return { status: 'refused', reason: 'Booking is not switched on' };
  const rules = rulesOf(availability);
  const startsAt = new Date(p.startsAt);
  if (Number.isNaN(startsAt.getTime())) return { status: 'refused', reason: 'That time is not valid' };
  const endsAt = new Date(startsAt.getTime() + rules.meetingMinutes * 60_000);
  let moved: MeetingRow;
  try {
    moved = await prisma.$transaction(
      async (tx) => {
        await lockOwner(tx, p.tenantId, existing.ownerUserId);
        const current = await tx.aiRepMeeting.findFirst({ where: { id: existing.id, tenantId: p.tenantId } });
        if (!current || current.status !== 'BOOKED') throw new Error('MEETING_GONE');
        const busy = await loadBusy(tx, { tenantId: p.tenantId, userId: existing.ownerUserId, from: startsAt, to: endsAt, excludeMeetingId: existing.id });
        const free = computeSlots(rules, busy, now, { from: startsAt, to: startsAt });
        if (!free.some((s) => s.startsAt.getTime() === startsAt.getTime())) throw new SlotTaken();
        if (current.calendarEventId) {
          await tx.calendarEvent.updateMany({ where: { id: current.calendarEventId, tenantId: p.tenantId }, data: { startTime: startsAt, endTime: endsAt, timezone: rules.timezone } });
        }
        return tx.aiRepMeeting.update({
          where: { id: existing.id },
          data: { startsAt, endsAt, rescheduledCount: { increment: 1 }, confirmedAt: null, confirmSentAt: null, confirmAttempts: 0, reminder24SentAt: null, reminder1SentAt: null },
        });
      },
      { timeout: LOCK_TIMEOUT_MS, maxWait: LOCK_TIMEOUT_MS },
    );
  } catch (error) {
    if ((error as Error)?.message === 'MEETING_GONE') return { status: 'refused', reason: 'This meeting was cancelled' };
    if (error instanceof SlotTaken || isOverlapError(error)) {
      return { status: 'taken', alternatives: await alternativesFor(availability, p.tenantId, existing.ownerUserId, existing.guestTimezone, now, existing.id) };
    }
    throw error;
  }
  const when = formatSlot(moved.startsAt, availability.timezone);
  try {
    await recordMeetingChange(moved, 'MEETING_RESCHEDULED', `Meeting with ${moved.guestName} moved to ${when}${p.by === 'GUEST' ? ' (by the guest)' : ''}`, now);
    if (p.by === 'GUEST') await notifyOwner(moved, `Meeting moved: ${moved.guestName}`, `${moved.guestName} moved the meeting to ${when}.`);
  } catch (error) {
    logger.warn('[AI Rep] reschedule follow-up failed', { meetingId: moved.id, error: (error as Error).message });
  }
  return { status: 'moved', meeting: moved };
}

export type CancelResult = { status: 'cancelled'; meeting: MeetingRow; changed: boolean } | { status: 'refused'; reason: string };

/** Cancels a meeting (idempotent: cancelling a cancelled meeting changes nothing). */
export async function cancelMeeting(p: { tenantId: string; meetingId: string; by: 'GUEST' | 'OWNER'; now?: Date }): Promise<CancelResult> {
  const now = p.now ?? new Date();
  const existing = await prisma.aiRepMeeting.findFirst({ where: { id: p.meetingId, tenantId: p.tenantId } });
  if (!existing) return { status: 'refused', reason: 'The meeting was not found' };
  if (existing.status === 'CANCELLED') return { status: 'cancelled', meeting: existing, changed: false };
  const res = await prisma.aiRepMeeting.updateMany({ where: { id: existing.id, tenantId: p.tenantId, status: 'BOOKED' }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: p.by } });
  const meeting = (await prisma.aiRepMeeting.findFirst({ where: { id: existing.id, tenantId: p.tenantId } })) ?? existing;
  if (res.count === 0) return { status: 'cancelled', meeting, changed: false };
  try {
    if (meeting.calendarEventId) await prisma.calendarEvent.updateMany({ where: { id: meeting.calendarEventId, tenantId: p.tenantId }, data: { status: 'CANCELLED' } });
    const zone = (await getAvailability(p.tenantId, meeting.ownerUserId)).timezone;
    const when = formatSlot(meeting.startsAt, zone);
    await recordMeetingChange(meeting, 'MEETING_CANCELLED', `Meeting with ${meeting.guestName} on ${when} was cancelled${p.by === 'GUEST' ? ' by the guest' : ''}`, now);
    if (p.by === 'GUEST') await notifyOwner(meeting, `Meeting cancelled: ${meeting.guestName}`, `${meeting.guestName} cancelled the meeting on ${when}.`);
  } catch (error) {
    logger.warn('[AI Rep] cancel follow-up failed', { meetingId: meeting.id, error: (error as Error).message });
  }
  return { status: 'cancelled', meeting, changed: true };
}

async function recordMeetingChange(meeting: MeetingRow, type: 'MEETING_CANCELLED' | 'MEETING_RESCHEDULED', summary: string, _now: Date): Promise<void> {
  const enrollment = meeting.enrollmentId ? await prisma.aiRepEnrollment.findFirst({ where: { id: meeting.enrollmentId, tenantId: meeting.tenantId } }) : null;
  if (enrollment) {
    await logEvent(enrollment, type, summary, { metadata: { meetingId: meeting.id, startsAt: meeting.startsAt.toISOString() } });
  } else if (meeting.leadId) {
    await prisma.leadActivity.create({ data: { leadId: meeting.leadId, type: 'AI_REP', title: summary, metadata: { eventType: type, meetingId: meeting.id } as Prisma.InputJsonValue } });
  }
}

async function notifyOwner(meeting: MeetingRow, title: string, message: string): Promise<void> {
  await notificationsService.create({
    userId: meeting.ownerUserId,
    tenantId: meeting.tenantId,
    title,
    message,
    type: 'INFO',
    actionUrl: meeting.leadId ? `/leads/${meeting.leadId}` : '/booking-pages',
    actionLabel: meeting.leadId ? 'Open lead' : 'Open meetings',
    metadata: { source: 'ai-rep', meetingId: meeting.id },
  });
}

/** The meeting behind a manage token (any status), or null. A malformed token never reaches the database. */
export async function findByManageToken(token: unknown): Promise<MeetingRow | null> {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  return prisma.aiRepMeeting.findUnique({ where: { manageToken: token } });
}

export interface MeetingFilter {
  tenantId: string;
  ownerUserId?: string;
  leadId?: string;
  from?: Date;
  to?: Date;
  /** Only meetings that start after this instant. */
  after?: Date;
  status?: 'BOOKED' | 'CANCELLED';
  /** Default oldest first; the newest first for a "past" list (so the limit never cuts off the most recent). */
  order?: 'asc' | 'desc';
  limit?: number;
}

export async function listMeetings(f: MeetingFilter): Promise<MeetingRow[]> {
  return prisma.aiRepMeeting.findMany({
    where: {
      tenantId: f.tenantId,
      ...(f.ownerUserId ? { ownerUserId: f.ownerUserId } : {}),
      ...(f.leadId ? { leadId: f.leadId } : {}),
      ...(f.status ? { status: f.status } : {}),
      ...(f.from || f.to || f.after ? { startsAt: { ...(f.from ? { gte: f.from } : {}), ...(f.after ? { gt: f.after } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
    },
    orderBy: { startsAt: f.order ?? 'asc' },
    take: Math.min(Math.max(f.limit ?? 50, 1), 200),
  });
}
