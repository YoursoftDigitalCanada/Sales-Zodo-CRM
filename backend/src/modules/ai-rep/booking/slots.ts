// Free meeting slots: a pure calculation (no database). Working hours are wall-clock times in the owner's timezone, so a
// slot at 09:00 stays at 09:00 local across a daylight-saving change (the instant moves by an hour). A slot is free when
// nothing busy touches it or its buffer, it is at least the notice away, and it is within the booking horizon.

import { localParts, validTimeZone, zonedInstant } from '../ai-rep.guard';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Never look further than this many calendar days, whatever the settings say. */
const HARD_MAX_DAYS = 62;

export interface AvailabilityRules {
  timezone: string;
  /** 0 = Sunday */
  workingDays: number[];
  startTime: string; // HH:MM, owner's local time
  endTime: string;
  meetingMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
}

export interface BusyInterval {
  start: Date;
  end: Date;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Slots in [from, to] (default: from now to the horizon), oldest first. */
export function computeSlots(rules: AvailabilityRules, busy: BusyInterval[], now: Date, window: { from?: Date; to?: Date } = {}): Slot[] {
  const zone = validTimeZone(rules.timezone) ?? 'UTC';
  const length = rules.meetingMinutes * MINUTE;
  const buffer = Math.max(0, rules.bufferMinutes) * MINUTE;
  if (!(length > 0)) return [];
  const startMin = minutesOf(rules.startTime);
  const endMin = minutesOf(rules.endTime);
  if (!(endMin > startMin)) return [];
  const days = new Set(rules.workingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  if (!days.size) return [];

  const earliest = new Date(now.getTime() + Math.max(0, rules.minNoticeHours) * HOUR);
  const horizon = new Date(now.getTime() + Math.min(Math.max(rules.maxDaysAhead, 0), HARD_MAX_DAYS) * DAY);
  const lower = new Date(Math.max(earliest.getTime(), window.from?.getTime() ?? -Infinity));
  const upper = new Date(Math.min(horizon.getTime(), window.to?.getTime() ?? Infinity));
  if (upper.getTime() < lower.getTime()) return []; // equal is a window of one instant: a slot starting exactly then counts

  // Busy intervals widened by the buffer on both sides: a slot may not touch them.
  const blocked = busy
    .map((b) => ({ s: b.start.getTime() - buffer, e: b.end.getTime() + buffer }))
    .filter((b) => b.e > b.s)
    .sort((a, b) => a.s - b.s);

  const out: Slot[] = [];
  const first = localParts(new Date(lower.getTime() - DAY), zone); // one day back: the local date of `lower` may differ by zone
  for (let offset = 0; offset <= HARD_MAX_DAYS + 3; offset++) {
    const d = new Date(Date.UTC(first.year, first.month - 1, first.day + offset));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    if (!days.has(d.getUTCDay())) continue;
    let dayStart = zonedInstant(year, month, day, Math.floor(startMin / 60), startMin % 60, zone).getTime();
    // Working hours that start inside the hour the clocks skip (02:30 on the spring change): the first real time after the gap, never before the configured start.
    for (let i = 0; i < 8; i++) {
      const w = localParts(new Date(dayStart), zone);
      if (w.day === day && w.month === month && w.hour * 60 + w.minute >= startMin) break;
      dayStart += 15 * MINUTE;
    }
    const dayEnd = zonedInstant(year, month, day, Math.floor(endMin / 60), endMin % 60, zone).getTime();
    if (dayStart > upper.getTime() + DAY) break;
    if (dayEnd <= dayStart) continue;
    for (let t = dayStart; t + length <= dayEnd; t += length) {
      if (t < lower.getTime()) continue;
      if (t > upper.getTime()) break;
      const end = t + length;
      if (blocked.some((b) => b.s < end && b.e > t)) continue;
      out.push({ startsAt: new Date(t), endsAt: new Date(end) });
    }
  }
  return out;
}

export interface OfferOptions {
  /** The lead's timezone: only times between `dayStart` and `dayEnd` there are offered. */
  leadTimeZone: string;
  count?: number;
  dayStart?: string;
  dayEnd?: string;
  /** Slots offered before (and not taken): not offered again. */
  exclude?: Date[];
}

/**
 * Up to `count` slots to offer: on different days where possible, alternating morning and afternoon (in the lead's
 * local time), earliest first. Deterministic.
 */
export function pickOffers(slots: Slot[], opts: OfferOptions): Slot[] {
  const count = opts.count ?? 3;
  const zone = validTimeZone(opts.leadTimeZone) ?? 'UTC';
  const lo = minutesOf(opts.dayStart ?? '08:00');
  const hi = minutesOf(opts.dayEnd ?? '19:00');
  const skip = new Set((opts.exclude ?? []).map((d) => d.getTime()));
  const byDay = new Map<string, Array<Slot & { minute: number }>>();
  for (const s of slots) {
    if (skip.has(s.startsAt.getTime())) continue;
    const p = localParts(s.startsAt, zone);
    const minute = p.hour * 60 + p.minute;
    const endMinute = minute + Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / MINUTE);
    if (minute < lo || endMinute > hi) continue;
    const key = `${p.year}-${p.month}-${p.day}`;
    const list = byDay.get(key) ?? [];
    list.push({ ...s, minute });
    byDay.set(key, list);
  }
  const days = [...byDay.values()];
  const chosen: Slot[] = [];
  days.slice(0, count).forEach((list, i) => {
    const wantMorning = i % 2 === 0;
    const pick = list.find((s) => (s.minute < 12 * 60) === wantMorning) ?? list[0];
    chosen.push({ startsAt: pick.startsAt, endsAt: pick.endsAt });
  });
  // Fewer days than wanted: more times on the days that have them, at least two hours from one already chosen.
  for (const list of days) {
    for (const s of list) {
      if (chosen.length >= count) break;
      if (chosen.every((c) => Math.abs(c.startsAt.getTime() - s.startsAt.getTime()) >= 2 * HOUR)) chosen.push({ startsAt: s.startsAt, endsAt: s.endsAt });
    }
  }
  return chosen.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** A time written for a person, in a zone: "Thursday 10 December, 2:00 pm". */
export function formatSlot(date: Date, timeZone: string): string {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(date).replace(' AM', ' am').replace(' PM', ' pm');
  return `${day}, ${time}`;
}

/** The short name of the zone at that instant: "EST", "GMT+5:30". */
export function zoneLabel(date: Date, timeZone: string): string {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(date).find((p) => p.type === 'timeZoneName')?.value ?? zone;
}
