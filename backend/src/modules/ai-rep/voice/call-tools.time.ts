// Reads a time the way a person said it on the phone ("tomorrow at 3pm", "next Tuesday morning", "in 2 hours",
// "2026-12-14 15:30"), in the lead's timezone. No model: fixed rules only, so a tool answers in milliseconds.
// Anything it does not understand returns null and the AI asks the person again.

import { localParts, validTimeZone, zonedInstant } from '../ai-rep.guard';

const DAY = 86_400_000;
const WEEKDAYS: Record<string, number> = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
const PARTS_OF_DAY: Record<string, [number, number]> = { morning: [10, 0], noon: [12, 0], midday: [12, 0], afternoon: [14, 0], evening: [17, 0] };
/** Furthest ahead a callback may be (the plan would be stuck waiting otherwise). */
export const MAX_CALLBACK_DAYS = 60;

export interface ParsedTime {
  at: Date;
  /** The words were a date with no time of day: the caller's default time was used. */
  defaulted: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "3pm", "3:30 pm", "15:30", "at 9" -> minutes since midnight; null when there is none. */
function clockOf(text: string): number | null {
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?![\d:])/.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const mer = m[3] ? m[3][0] : '';
  if (minute > 59) return null;
  if (mer) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (mer === 'p' ? 12 : 0);
  } else if (!m[2] && !/\bat\b/.test(text.slice(Math.max(0, m.index - 4), m.index + 4))) {
    return null; // a bare number with no "at", no minutes and no am/pm is not a clock time
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

function addDays(year: number, month: number, day: number, offset: number) {
  const d = new Date(Date.UTC(year, month - 1, day + offset));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

/**
 * Turns the words into one instant after `now` and within MAX_CALLBACK_DAYS. `defaultMinutes` is the time of day used
 * when only a day is said (the start of the calling hours).
 */
export function parseCallbackTime(input: string, timeZone: string, now: Date, defaultMinutes = 10 * 60): ParsedTime | null {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const text = String(input ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!text || /\b(yesterday|ago|last|before)\b/.test(text)) return null;
  const limit = now.getTime() + MAX_CALLBACK_DAYS * DAY;
  const accept = (at: Date, defaulted: boolean): ParsedTime | null => (at.getTime() > now.getTime() && at.getTime() <= limit ? { at, defaulted } : null);

  // 1. A full date and time with an offset, or without one (then in the lead's zone).
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[t ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (iso) {
    const [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    if (iso[4] === undefined) return accept(zonedInstant(y, mo, d, Math.floor(defaultMinutes / 60), defaultMinutes % 60, zone), true);
    const h = Number(iso[4]);
    const mi = Number(iso[5]);
    if (h > 23 || mi > 59) return null;
    if (iso[6]) {
      const parsed = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T${pad(h)}:${pad(mi)}:00${iso[6] === 'z' ? 'Z' : iso[6].includes(':') ? iso[6] : `${iso[6].slice(0, 3)}:${iso[6].slice(3)}`}`);
      return Number.isNaN(parsed.getTime()) ? null : accept(parsed, false);
    }
    return accept(zonedInstant(y, mo, d, h, mi, zone), false);
  }

  // 2. "in 2 hours", "in 30 minutes", "in 3 days".
  const rel = /\bin\s+(an?|\d{1,3})\s*(minute|min|hour|hr|day|week)s?\b/.exec(text);
  if (rel) {
    const n = rel[1].startsWith('a') ? 1 : Number(rel[1]);
    const unit = rel[2];
    const ms = unit.startsWith('min') ? 60_000 : unit.startsWith('h') ? 3_600_000 : unit === 'day' ? DAY : 7 * DAY;
    if (!n) return null;
    if (unit === 'day' || unit === 'week') {
      // "in 3 days at 3pm": the day moves, the stated time of day stays (in the lead's zone).
      const rest = text.replace(rel[0], ' ').replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, ' ');
      const said = clockOf(rest);
      const partWord = /\b(morning|noon|midday|afternoon|evening)\b/.exec(rest);
      let minutesOfDay: number | null = said;
      if (said !== null && !/(am|pm|a\.m\.|p\.m\.)/.test(rest) && said < 12 * 60 && partWord && ['afternoon', 'evening'].includes(partWord[1])) minutesOfDay = said + 12 * 60;
      if (minutesOfDay === null && partWord) minutesOfDay = PARTS_OF_DAY[partWord[1]][0] * 60 + PARTS_OF_DAY[partWord[1]][1];
      if (minutesOfDay !== null) {
        const local = localParts(now, zone);
        const d = addDays(local.year, local.month, local.day, n * (unit === 'day' ? 1 : 7));
        return accept(zonedInstant(d.year, d.month, d.day, Math.floor(minutesOfDay / 60), minutesOfDay % 60, zone), false);
      }
    }
    return accept(new Date(now.getTime() + n * ms), false);
  }

  // 3. A day word, then an optional time of day.
  const today = localParts(now, zone);
  let offset: number | null = null;
  if (/\bday after tomorrow\b/.test(text)) offset = 2;
  else if (/\btomorrow\b/.test(text)) offset = 1;
  else if (/\b(today|tonight|this (morning|afternoon|evening))\b/.test(text)) offset = 0;
  else {
    const named = /\b(?:(next|this|on)\s+)?(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/.exec(text);
    if (named) {
      const target = WEEKDAYS[named[2]];
      let diff = (target - today.weekday + 7) % 7;
      if (named[1] === 'next' && diff === 0) diff = 7;
      offset = diff;
    }
  }

  let minutes: number | null = null;
  const part = /\b(morning|noon|midday|afternoon|evening)\b/.exec(text);
  const tonight = /\btonight\b/.test(text);
  const clock = clockOf(text.replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, ' '));
  if (clock !== null) {
    minutes = clock;
    // "3" with "afternoon/evening/tonight" and no am/pm is read as pm.
    if (!/(am|pm|a\.m\.|p\.m\.)/.test(text) && minutes < 12 * 60 && ((part && ['afternoon', 'evening'].includes(part[1])) || tonight)) minutes += 12 * 60;
  } else if (/\d{1,2}:\d{2}|\b\d{1,2}\s*(am|pm)\b/.test(text)) {
    return null; // something that looks like a clock time but is not one ("14:75", "13pm")
  } else if (part) {
    minutes = PARTS_OF_DAY[part[1]][0] * 60 + PARTS_OF_DAY[part[1]][1];
  } else if (tonight) {
    minutes = 18 * 60;
  }

  if (offset === null) {
    // Only a clock time ("at 3pm"): today if that is still ahead, otherwise tomorrow.
    if (minutes === null) return null;
    const d0 = zonedInstant(today.year, today.month, today.day, Math.floor(minutes / 60), minutes % 60, zone);
    if (d0.getTime() > now.getTime() + 60_000) return accept(d0, false);
    const d1 = addDays(today.year, today.month, today.day, 1);
    return accept(zonedInstant(d1.year, d1.month, d1.day, Math.floor(minutes / 60), minutes % 60, zone), false);
  }
  const date = addDays(today.year, today.month, today.day, offset);
  const at = minutes ?? defaultMinutes;
  let result = zonedInstant(date.year, date.month, date.day, Math.floor(at / 60), at % 60, zone);
  // "Monday" said on a Monday morning with a time already gone means the next Monday.
  if (result.getTime() <= now.getTime() && offset === 0 && WEEKDAYS[(/(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)/.exec(text) ?? [''])[0]] !== undefined) {
    const next = addDays(today.year, today.month, today.day, 7);
    result = zonedInstant(next.year, next.month, next.day, Math.floor(at / 60), at % 60, zone);
  }
  return accept(result, minutes === null);
}

export interface LocalDay {
  year: number;
  month: number;
  day: number;
}

/** A day as said ("2026-12-14", "tomorrow", "next Tuesday"), in the zone; null when it is not recognised or not within MAX_CALLBACK_DAYS. */
export function parseDay(input: string, timeZone: string, now: Date): LocalDay | null {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const text = String(input ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!text) return null;
  const today = localParts(now, zone);
  const todayMs = Date.UTC(today.year, today.month - 1, today.day);
  const within = (d: LocalDay) => {
    const diff = (Date.UTC(d.year, d.month - 1, d.day) - todayMs) / DAY;
    return diff >= 0 && diff <= MAX_CALLBACK_DAYS ? d : null;
  };
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) {
    const [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const check = new Date(Date.UTC(y, mo - 1, d));
    return check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? within({ year: y, month: mo, day: d }) : null;
  }
  let offset: number | null = null;
  if (/\bday after tomorrow\b/.test(text)) offset = 2;
  else if (/\btomorrow\b/.test(text)) offset = 1;
  else if (/\b(today|tonight)\b/.test(text)) offset = 0;
  else {
    const named = /\b(?:(next|this|on)\s+)?(sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat)\b/.exec(text);
    if (named) {
      let diff = (WEEKDAYS[named[2]] - today.weekday + 7) % 7;
      if (named[1] === 'next' && diff === 0) diff = 7;
      offset = diff;
    }
  }
  if (offset === null) return null;
  const d = addDays(today.year, today.month, today.day, offset);
  return within({ year: d.year, month: d.month, day: d.day });
}
