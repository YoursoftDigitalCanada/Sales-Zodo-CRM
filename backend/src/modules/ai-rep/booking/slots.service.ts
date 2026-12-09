// Free slots for one user, from the database: working hours minus the user's meetings and calendar events, minus buffers.
// `loadBusy` takes the Prisma client or a transaction, so booking can run the same read inside its lock.

import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { localParts, validTimeZone, zonedInstant } from '../ai-rep.guard';
import { AvailabilityRow, getAvailability, rulesOf } from './availability';
import { AvailabilityRules, BusyInterval, computeSlots, Slot } from './slots';

type Db = Prisma.TransactionClient | typeof prisma;

const DAY = 24 * 60 * 60_000;
/** Calendar event types that make a person busy (tasks and reminders do not). */
const BLOCKING_TYPES = ['MEETING', 'CALL', 'OUT_OF_OFFICE', 'OTHER'] as const;
/** An all-day event blocks the day only when it is a meeting or time out of office (a holiday marker does not). */
const ALL_DAY_BLOCKING = new Set(['MEETING', 'OUT_OF_OFFICE']);
const MAX_OCCURRENCES = 400;

/** The calendar owner of a user inside a tenant. */
export async function employeeIdOf(db: Db, tenantId: string, userId: string): Promise<string | null> {
  const employee = await db.employee.findFirst({ where: { tenantId, userId }, select: { id: true } });
  return employee?.id ?? null;
}

type EventRow = {
  startTime: Date;
  endTime: Date;
  isAllDay: boolean;
  eventType: string;
  timezone: string;
  recurrence: string;
  recurrenceEndDate: Date | null;
};

/** The number of repeats to skip: the last one that starts at least two days before the window (so one that runs into it is not missed). */
function firstRepeat(recurrence: string, start: Date, from: Date, base: { year: number; month: number }): number {
  const gapDays = Math.floor((from.getTime() - start.getTime()) / DAY) - 2;
  if (gapDays <= 0) return 0;
  if (recurrence === 'DAILY') return gapDays;
  if (recurrence === 'WEEKLY') return Math.floor(gapDays / 7);
  if (recurrence === 'MONTHLY') return Math.max(0, Math.floor(gapDays / 31) - 1);
  if (recurrence === 'YEARLY') return Math.max(0, Math.floor(gapDays / 366) - 1);
  void base;
  return 0;
}

/** The occurrences of one stored event that touch [from, to]. A repeating event is spread by its simple repeat (daily, weekly, monthly, yearly) at the same wall-clock time. */
export function occurrences(event: EventRow, from: Date, to: Date): BusyInterval[] {
  if (event.isAllDay && !ALL_DAY_BLOCKING.has(event.eventType)) return [];
  const length = event.endTime.getTime() - event.startTime.getTime();
  if (length < 0) return [];
  const touches = (s: number) => s < to.getTime() && s + Math.max(length, 0) > from.getTime();
  if (event.recurrence === 'NONE' || !event.recurrence) {
    return touches(event.startTime.getTime()) ? [{ start: event.startTime, end: event.endTime }] : [];
  }
  const zone = validTimeZone(event.timezone) ?? 'UTC';
  const base = localParts(event.startTime, zone);
  const until = event.recurrenceEndDate ? event.recurrenceEndDate.getTime() : Infinity;
  const out: BusyInterval[] = [];
  // A repeating event may be years old: jump to the first repeat that can reach the window instead of counting from the start.
  const firstK = firstRepeat(event.recurrence, event.startTime, from, base);
  for (let k = firstK; k < firstK + MAX_OCCURRENCES; k++) {
    let y = base.year;
    let m = base.month;
    let d = base.day;
    if (event.recurrence === 'DAILY') d += k;
    else if (event.recurrence === 'WEEKLY') d += 7 * k;
    else if (event.recurrence === 'MONTHLY') m += k;
    else if (event.recurrence === 'YEARLY') y += k;
    else return touches(event.startTime.getTime()) ? [{ start: event.startTime, end: event.endTime }] : [];
    const day = new Date(Date.UTC(y, m - 1, d));
    // A month without that day (the 31st) has no occurrence.
    if (event.recurrence === 'MONTHLY' && day.getUTCDate() !== base.day) continue;
    const start = zonedInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), base.hour, base.minute, zone).getTime();
    if (start > until || start >= to.getTime() + DAY) break;
    if (touches(start)) out.push({ start: new Date(start), end: new Date(start + length) });
  }
  return out;
}

export async function loadBusy(db: Db, p: { tenantId: string; userId: string; from: Date; to: Date; excludeMeetingId?: string | null }): Promise<BusyInterval[]> {
  const employeeId = await employeeIdOf(db, p.tenantId, p.userId);
  const lo = new Date(p.from.getTime() - DAY);
  const hi = new Date(p.to.getTime() + DAY);
  const meetings = await db.aiRepMeeting.findMany({
    where: { tenantId: p.tenantId, ownerUserId: p.userId, status: 'BOOKED', startsAt: { lt: p.to }, endsAt: { gt: p.from }, ...(p.excludeMeetingId ? { id: { not: p.excludeMeetingId } } : {}) },
    select: { startsAt: true, endsAt: true, calendarEventId: true },
    take: 500,
  });
  const ownEvents = new Set(meetings.map((m) => m.calendarEventId).filter((id): id is string => Boolean(id)));
  if (p.excludeMeetingId) {
    const excluded = await calendarEventOf(db, p.tenantId, p.excludeMeetingId);
    if (excluded) ownEvents.add(excluded); // the meeting being moved frees its own time
  }
  const busy: BusyInterval[] = meetings.map((m) => ({ start: m.startsAt, end: m.endsAt }));
  if (!employeeId) return busy;
  const events = await db.calendarEvent.findMany({
    where: {
      tenantId: p.tenantId,
      status: { not: 'CANCELLED' },
      eventType: { in: [...BLOCKING_TYPES] },
      OR: [{ createdById: employeeId }, { attendees: { some: { employeeId, tenantId: p.tenantId, status: { not: 'declined' } } } }],
      // Not yet started before the window's end; repeating events may have started long ago.
      startTime: { lt: hi },
      AND: [{ OR: [{ recurrence: { not: 'NONE' } }, { endTime: { gt: lo } }] }],
    },
    select: { id: true, startTime: true, endTime: true, isAllDay: true, eventType: true, timezone: true, recurrence: true, recurrenceEndDate: true },
    take: 1000,
  });
  for (const event of events) {
    // The calendar event of a meeting this module wrote is the same busy time as the meeting row (a rescheduled one is not busy any more).
    if (ownEvents.has(event.id)) continue;
    busy.push(...occurrences(event, lo, hi));
  }
  return busy;
}

async function calendarEventOf(db: Db, tenantId: string, meetingId: string): Promise<string | null> {
  const row = await db.aiRepMeeting.findFirst({ where: { id: meetingId, tenantId }, select: { calendarEventId: true } });
  return row?.calendarEventId ?? null;
}

export interface FreeSlotQuery {
  tenantId: string;
  userId: string;
  now?: Date;
  from?: Date;
  to?: Date;
  excludeMeetingId?: string | null;
  /** Use a row already read (the public page and the engine have it). */
  availability?: AvailabilityRow;
}

export async function getFreeSlots(q: FreeSlotQuery): Promise<{ availability: AvailabilityRow; rules: AvailabilityRules; slots: Slot[] }> {
  const now = q.now ?? new Date();
  const availability = q.availability ?? (await getAvailability(q.tenantId, q.userId));
  const rules = rulesOf(availability);
  const horizon = new Date(now.getTime() + (Math.min(rules.maxDaysAhead, 62) + 1) * DAY);
  const from = q.from ?? now;
  const to = q.to ?? horizon;
  const busy = await loadBusy(prisma, { tenantId: q.tenantId, userId: q.userId, from, to, excludeMeetingId: q.excludeMeetingId });
  return { availability, rules, slots: computeSlots(rules, busy, now, { from, to }) };
}
