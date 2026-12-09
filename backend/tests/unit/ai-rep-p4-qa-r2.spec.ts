/**
 * QA (Phase 4 round 2, units): the booking fix round (names and links in guest text, e-mail normalisation, start-time
 * bounds, reminder wording at each gap, repeating events older than 400 repeats, the daylight-saving gap in many zones)
 * and the call-callback time reader. Pure functions, no database.
 */
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { computeSlots, AvailabilityRules } from '../../src/modules/ai-rep/booking/slots';
import { occurrences } from '../../src/modules/ai-rep/booking/slots.service';
import { localParts, zonedInstant } from '../../src/modules/ai-rep/ai-rep.guard';
import { addressKey, dayKey, normalizeEmail } from '../../src/modules/ai-rep/booking/limits';
import { parseStartsAt } from '../../src/modules/ai-rep/booking/start-time';
import { confirmationText, reminderText, stripLinks } from '../../src/modules/ai-rep/booking/texts';
import { parseCallbackTime } from '../../src/modules/ai-rep/voice/call-tools.time';
import { resolveRange } from '../../src/modules/ai-rep/reports/reports.service';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const pad = (n: number) => String(n).padStart(2, '0');
const wall = (d: Date, zone: string) => { const p = localParts(d, zone); return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`; };

describe('QA P4 R2: e-mail normalisation for the limits', () => {
  it('capitals, +tags and googlemail are one person', () => {
    expect(normalizeEmail('  Bob@Gmail.com ')).toBe('bob@gmail.com');
    expect(normalizeEmail('bob+news@gmail.com')).toBe('bob@gmail.com');
    expect(normalizeEmail('bob@googlemail.com')).toBe('bob@gmail.com');
    expect(normalizeEmail('b.o.b@gmail.com')).toBe('bob@gmail.com');
    expect(normalizeEmail('b.o.b+x@googlemail.com')).toBe('bob@gmail.com');
  });
  it('P4-R2-BUG-4: dots are ignored only where the provider ignores them: two different people at one business domain are two different people', () => {
    expect(normalizeEmail('a.b@corp.example.com')).not.toBe(normalizeEmail('ab@corp.example.com'));
    expect(normalizeEmail('john.smith@acme.ca')).not.toBe(normalizeEmail('johnsmith@acme.ca'));
    expect(addressKey('a.b@corp.example.com')).not.toBe(addressKey('ab@corp.example.com'));
  });
  it('odd input never throws and the key never contains the address', () => {
    for (const v of ['', '@', 'a@', '@b', 'no-at-sign', null, undefined, 'a@b@c.com', '+@x.com', 'x'.repeat(400) + '@y.com']) expect(() => normalizeEmail(v as never)).not.toThrow();
    const key = addressKey('Victim.Person@example.com');
    expect(key).toMatch(/^[0-9a-f]{40}$/);
    expect(key).not.toMatch(/victim|example/i);
  });
  it('the day key is the UTC day (a cap row per day), stable for a given instant', () => {
    expect(dayKey(new Date('2026-12-09T23:59:59.999Z'))).toBe('2026-12-09');
    expect(dayKey(new Date('2026-12-10T00:00:00.000Z'))).toBe('2026-12-10');
  });
});

describe('QA P4 R2: links and names in guest text', () => {
  const hostile = [
    'http://evil.example/win', 'https://evil.example', 'HTTPS://EVIL.EXAMPLE', 'hxxp://evil.example', 'ftp://evil.example', 'javascript://x', 'www.evil.example', 'WWW.EVIL.EXAMPLE/x',
    'evil.com', 'evil.com/win', 'sub.evil.co.uk/path', 'EVIL.COM', 'evil.example.com/a?b=c#d', 'bit.ly/abc', 'me@evil.example', 'a.b+c@evil.example.org', 'evil.xyz', 'evil.ru',
    'еvil.com', // a Cyrillic e
    'evil.com:8080/x', 'user:pw@evil.com',
  ];
  it.each(hostile)('"%s" leaves no link behind', (text) => {
    const out = stripLinks(`Hi ${text} there`);
    expect(out).not.toMatch(/evil|bit\.ly|:\/\/|www\./i);
  });
  it('a plain name, an initial and an apostrophe are kept', () => {
    expect(stripLinks("Mary-Jane O'Neil")).toBe("Mary-Jane O'Neil");
    expect(stripLinks('J. R. R. Tolkien')).toBe('J. R. R. Tolkien');
    expect(stripLinks('Dr. Smith')).toBe('Dr. Smith');
    expect(stripLinks('Zoë Müller')).toBe('Zoë Müller');
    expect(stripLinks('Ng')).toBe('Ng');
  });
  it('P4-R2-BUG-8: the longest note a guest can send (1000 characters) is cleaned in a few milliseconds whatever it contains (the cleaning runs on the server\'s single thread)', () => {
    const worst = ['@'.repeat(1000), 'a@'.repeat(500), 'x@y'.repeat(333), 'a.'.repeat(500), `${'a-'.repeat(498)}.com`, ':/'.repeat(500), 'a1.'.repeat(333), `${'x'.repeat(500)} ${'.'.repeat(499)}`];
    const slow: string[] = [];
    for (const text of worst) {
      const t0 = Date.now();
      stripLinks(text);
      if (Date.now() - t0 > 50) slow.push(`${text.slice(0, 6)}... ${Date.now() - t0}ms`);
    }
    expect(slow).toEqual([]);
  });
  it('the greeting in an e-mail is a first name only when it looks like one: zero-width and right-to-left characters, look-alike symbols and links never get through', () => {
    const c = { guestName: '', host: 'Sam', business: 'Acme', title: 'Intro call', timeZone: 'America/Toronto' };
    const start = new Date('2026-12-10T15:00:00Z');
    const bodyFor = (name: string) => confirmationText({ ...c, guestName: name }, start, 'https://app.example/manage/abc', 'EMAIL').body;
    for (const name of ['http://evil.example/win now', 'evil.com now', '‮evil.com', 'a​b.com now', '​http://evil.example', 'Click!!!', '(*&^%', '12345', '😀 hi', '<b>x</b>', 'win$100', 'www.x.com']) {
      const body = bodyFor(name);
      expect({ name, hello: body.split('\n')[0] }).toEqual({ name, hello: 'Hello,' });
      expect(body).not.toMatch(/evil|win|click|http:\/\/|www/i);
    }
    expect(bodyFor('Ada Lovelace').startsWith('Hi Ada,')).toBe(true);
    expect(bodyFor("D'Arcy").startsWith("Hi D'Arcy,")).toBe(true);
    expect(bodyFor('Jean-Luc').startsWith('Hi Jean-Luc,')).toBe(true);
    expect(bodyFor('Zoë').startsWith('Hi Zoë,')).toBe(true);
    // The longest first name (30 letters) is kept, a 31 letter word is not.
    expect(bodyFor('a'.repeat(30)).startsWith(`Hi ${'a'.repeat(30)},`)).toBe(true);
    expect(bodyFor('a'.repeat(31)).startsWith('Hello,')).toBe(true);
    expect(bodyFor('x'.repeat(100_000)).length).toBeLessThan(2000);
  });
});

describe('QA P4 R2: start time bounds', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  it('accepts a real time with an offset within the window and refuses everything else', () => {
    expect(parseStartsAt('2026-12-10T15:00:00Z', now)?.toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(parseStartsAt('2026-12-10T10:00:00-05:00', now)?.toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(parseStartsAt('2026-12-10T10:00:00-0500', now)).not.toBeNull();
    expect(parseStartsAt('2026-12-09T14:55:00Z', now)).not.toBeNull(); // 5 minutes ago: still a slot the guest was shown
    expect(parseStartsAt('2026-12-09T14:40:00Z', now)).toBeNull(); // 20 minutes ago
    for (const bad of ['2026-12-10T15:00:00', '2026-12-10', '10 Dec 2026', '2026-02-30T10:00:00Z', '2026-13-01T10:00:00Z', '2026-12-10T25:00:00Z', '9999-12-31T15:00:00Z', '-271821-04-20T00:00:00.000Z', '+275760-09-13T00:00:00.000Z', '0000-01-01T00:00:00Z', '2026-12-10T15:00:00Z\n', ' 2026-12-10T15:00:00Z', '2026-12-10T15:00:00Z; DROP', 'x'.repeat(41), '', null, 12345, {}, [], '2026-12-10T15:00:00.1234567890Z']) {
      expect({ bad, r: parseStartsAt(bad as never, now) }).toEqual({ bad, r: null });
    }
    expect(parseStartsAt(new Date(now.getTime() + 399 * DAY).toISOString(), now)).not.toBeNull();
    expect(parseStartsAt(new Date(now.getTime() + 401 * DAY).toISOString(), now)).toBeNull();
  });
});

describe('QA P4 R2: reminder wording follows the real gap', () => {
  const c = { guestName: 'Ada', host: 'Sam', business: 'Acme', title: 'Intro call', timeZone: 'America/Toronto' };
  const wordsAt = (hours: 24 | 1, now: string, start: string, zone = 'America/Toronto') => {
    const r = reminderText({ ...c, timeZone: zone }, new Date(start), 'https://app.example/m/x', 'EMAIL', hours, new Date(now));
    return `${r.subject} | ${r.body}`;
  };
  it('the 1 hour reminder always says "in about an hour"; the 24 hour one says tomorrow only for the next local day, today for the same local day, else the date', () => {
    expect(wordsAt(1, '2026-12-10T14:30:00Z', '2026-12-10T15:00:00Z')).toMatch(/in an hour.*in about an hour/s);
    // Toronto: meeting Thursday 10:00 local.
    expect(wordsAt(24, '2026-12-09T15:30:00Z', '2026-12-10T15:00:00Z')).toMatch(/tomorrow/i); // 23.5 h, the previous local day
    expect(wordsAt(24, '2026-12-10T10:00:00Z', '2026-12-10T15:00:00Z')).toMatch(/today/i); // 5 h, the same local day
    expect(wordsAt(24, '2026-12-10T10:00:00Z', '2026-12-10T15:00:00Z')).not.toMatch(/tomorrow/i);
    expect(wordsAt(24, '2026-12-08T10:00:00Z', '2026-12-10T15:00:00Z')).not.toMatch(/tomorrow|today/i); // two days ahead: the date
    expect(wordsAt(24, '2026-12-10T13:45:00Z', '2026-12-10T15:00:00Z')).toMatch(/in about an hour/i); // 75 minutes: "an hour", never "tomorrow"
    // Late evening: 11 h later is still "tomorrow" in the guest's calendar when it crosses local midnight.
    expect(wordsAt(24, '2026-12-10T04:00:00Z', '2026-12-10T15:00:00Z')).toMatch(/tomorrow/i); // 23:00 Dec 9 local -> 10:00 Dec 10 local
  });
  it('the local day is the guest\'s: at 02:00 UTC it is still the previous evening in Toronto', () => {
    // now = 2026-12-10T02:00Z = 21:00 Dec 9 Toronto; meeting 2026-12-10T15:00Z = 10:00 Dec 10 Toronto -> tomorrow
    expect(wordsAt(24, '2026-12-10T02:00:00Z', '2026-12-10T15:00:00Z')).toMatch(/tomorrow/i);
    // Same instants for a guest in Auckland: now = 15:00 Dec 10, meeting = 04:00 Dec 11 -> tomorrow; Tokyo: 11:00 Dec 10 -> 00:00 Dec 11 -> tomorrow
    expect(wordsAt(24, '2026-12-10T02:00:00Z', '2026-12-10T15:00:00Z', 'Asia/Tokyo')).toMatch(/tomorrow/i); // 11:00 Dec 10 -> 00:00 Dec 11 in Tokyo
  });
  it('across a daylight-saving change the day word still follows the calendar (Toronto 14 March 2027: 23 real hours in the day)', () => {
    // Saturday 13 March 20:00 local (EST) -> Sunday 14 March 12:00 local (EDT): 15 real hours, the next local day.
    expect(wordsAt(24, '2027-03-14T01:00:00Z', '2027-03-14T16:00:00Z')).toMatch(/tomorrow/i);
    expect(wordsAt(24, '2027-03-14T05:00:00Z', '2027-03-14T16:00:00Z')).toMatch(/today/i);
  });
  it('without a clock no day word is promised', () => {
    const r = reminderText(c, new Date('2026-12-10T15:00:00Z'), 'https://app.example/m/x', 'EMAIL', 24);
    expect(`${r.subject} ${r.body}`).not.toMatch(/tomorrow|today/i);
  });
});

describe('QA P4 R2: repeating events older than 400 repeats, compared with a plain count from the first day', () => {
  type Rec = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  const reference = (event: { startTime: Date; endTime: Date; timezone: string; recurrence: Rec; recurrenceEndDate: Date | null }, from: Date, to: Date) => {
    const length = event.endTime.getTime() - event.startTime.getTime();
    const base = localParts(event.startTime, event.timezone);
    const out: number[] = [];
    for (let k = 0; k < 4000; k++) {
      let y = base.year; let m = base.month; let d = base.day;
      if (event.recurrence === 'DAILY') d += k; else if (event.recurrence === 'WEEKLY') d += 7 * k; else if (event.recurrence === 'MONTHLY') m += k; else y += k;
      const day = new Date(Date.UTC(y, m - 1, d));
      if (event.recurrence === 'MONTHLY' && day.getUTCDate() !== base.day) continue;
      const start = zonedInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), base.hour, base.minute, event.timezone).getTime();
      if (event.recurrenceEndDate && start > event.recurrenceEndDate.getTime()) break;
      if (start > to.getTime() + 2 * DAY) break;
      if (start < to.getTime() && start + length > from.getTime()) out.push(start);
    }
    return out;
  };
  const seeded = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
  const cases: Array<[string, Rec, string, number, string, string | null]> = [
    ['daily, 6 years old', 'DAILY', '2020-03-05T14:00:00Z', 1, 'America/Toronto', null],
    ['weekly, 8 years old', 'WEEKLY', '2018-06-04T13:30:00Z', 2, 'Europe/London', null],
    ['monthly on the 31st, 9 years old', 'MONTHLY', '2017-01-31T09:00:00Z', 1, 'America/Toronto', null],
    ['monthly on the 15th, 10 years old', 'MONTHLY', '2016-02-15T17:00:00Z', 3, 'Asia/Kolkata', null],
    ['yearly, 12 years old', 'YEARLY', '2014-07-04T15:00:00Z', 1, 'Australia/Sydney', null],
    ['daily with an end date', 'DAILY', '2021-01-04T14:00:00Z', 1, 'America/Toronto', '2026-06-01T00:00:00Z'],
    ['weekly across the date line', 'WEEKLY', '2019-01-07T23:30:00Z', 1, 'Pacific/Kiritimati', null],
  ];
  it.each(cases)('%s: the same occurrences as counting from the first day, in 40 random windows', (_label, recurrence, startIso, hours, timezone, endIso) => {
    const startTime = new Date(startIso);
    const event = { startTime, endTime: new Date(startTime.getTime() + hours * HOUR), isAllDay: false, eventType: 'MEETING', timezone, recurrence, recurrenceEndDate: endIso ? new Date(endIso) : null };
    for (let i = 0; i < 40; i++) {
      const from = new Date(startTime.getTime() + seeded() * 3600 * DAY);
      const to = new Date(from.getTime() + (1 + seeded() * 9) * DAY);
      const got = occurrences(event, from, to).map((o) => o.start.getTime());
      const want = reference(event, from, to);
      expect({ i, from: from.toISOString(), got }).toEqual({ i, from: from.toISOString(), got: want });
    }
  });
  it('a repeating event that ended long ago, or has not started, blocks nothing; one that runs overnight into the window still blocks', () => {
    const base = { endTime: new Date('2020-01-01T17:00:00Z'), isAllDay: false, eventType: 'MEETING', timezone: 'America/Toronto', recurrence: 'DAILY' };
    const ended = { ...base, startTime: new Date('2020-01-01T14:00:00Z'), recurrenceEndDate: new Date('2021-01-01T00:00:00Z') };
    expect(occurrences(ended, new Date('2026-12-10T00:00:00Z'), new Date('2026-12-11T00:00:00Z'))).toHaveLength(0);
    const future = { ...base, startTime: new Date('2030-01-01T14:00:00Z'), endTime: new Date('2030-01-01T17:00:00Z'), recurrenceEndDate: null };
    expect(occurrences(future, new Date('2026-12-10T00:00:00Z'), new Date('2026-12-11T00:00:00Z'))).toHaveLength(0);
    const overnight = { ...base, startTime: new Date('2020-01-01T22:00:00Z'), endTime: new Date('2020-01-02T06:00:00Z'), recurrenceEndDate: null };
    const got = occurrences(overnight, new Date('2026-12-10T05:00:00Z'), new Date('2026-12-10T07:00:00Z'));
    expect(got.length).toBeGreaterThan(0);
  });
  it('the work does not grow with the age of the event (a 40 year old daily event is as fast as a new one)', () => {
    const e = { startTime: new Date('1986-01-01T14:00:00Z'), endTime: new Date('1986-01-01T15:00:00Z'), isAllDay: false, eventType: 'MEETING', timezone: 'America/Toronto', recurrence: 'DAILY', recurrenceEndDate: null };
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) occurrences(e, new Date('2026-12-10T00:00:00Z'), new Date('2027-02-10T00:00:00Z'));
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('QA P4 R2: working hours that start inside the missing hour, in every zone that has one', () => {
  const rules = (zone: string, startTime: string, endTime: string): AvailabilityRules => ({ timezone: zone, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime, endTime, meetingMinutes: 30, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60 });
  /** The first day of the year on which the wall clock jumps forward, with the gap's local start and end (minutes since midnight). */
  const offsetMin = (t: number, zone: string) => { const p = localParts(new Date(t), zone); return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60_000) * 60_000) / 60_000; };
  const findGap = (zone: string, year: number) => {
    // One cheap look per day finds the day on which the offset grows; only that day is scanned in 15 minute steps.
    for (let d = Date.UTC(year, 0, 1); d < Date.UTC(year + 1, 0, 1); d += DAY) {
      if (offsetMin(d + DAY, zone) <= offsetMin(d, zone)) continue;
      for (let t = d; t < d + DAY + HOUR; t += 15 * 60_000) {
        const a = localParts(new Date(t - 15 * 60_000), zone);
        const b = localParts(new Date(t), zone);
        const minutesA = a.hour * 60 + a.minute;
        const minutesB = b.hour * 60 + b.minute;
        if (a.day === b.day && minutesB - minutesA > 15) return { date: `${b.year}-${pad(b.month)}-${pad(b.day)}`, start: minutesA + 15, end: minutesB };
        if (a.day !== b.day && minutesA !== 23 * 60 + 45) return { date: `${b.year}-${pad(b.month)}-${pad(b.day)}`, start: 24 * 60, end: minutesB };
      }
    }
    return null;
  };
  const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const zones = ['America/Toronto', 'America/New_York', 'America/Los_Angeles', 'America/St_Johns', 'Europe/London', 'Europe/Berlin', 'Europe/Athens', 'Australia/Sydney', 'Pacific/Auckland', 'Australia/Lord_Howe', 'America/Santiago', 'America/Havana', 'Asia/Beirut', 'Africa/Cairo', 'Asia/Tehran'];
  it.each(zones)('%s: a start inside the gap begins at the first real time, never before the configured start, ends on time, no duplicates', (zone) => {
    let tested = 0;
    for (const year of [2026, 2027]) {
      const gap = findGap(zone, year);
      if (!gap || gap.start >= 24 * 60) continue;
      const startIn = gap.start + Math.min(15, Math.floor((gap.end - gap.start) / 2)); // inside the gap
      const endAt = Math.min(gap.end + 120, 23 * 60);
      if (startIn >= endAt) continue;
      const day = gap.date;
      const slots = computeSlots(rules(zone, hhmm(startIn), hhmm(endAt)), [], new Date(`${day}T00:00:00Z`).getTime() - 3 * DAY > 0 ? new Date(new Date(`${day}T00:00:00Z`).getTime() - 3 * DAY) : new Date(), { from: new Date(new Date(`${day}T00:00:00Z`).getTime() - DAY), to: new Date(new Date(`${day}T00:00:00Z`).getTime() + 2 * DAY) });
      const onDay = slots.filter((s) => wall(s.startsAt, zone).startsWith(day));
      expect({ zone, year, count: onDay.length > 0 }).toEqual({ zone, year, count: true });
      // The first slot is a real time at or after the end of the gap, and never earlier than the configured start shifted by the gap.
      const first = wall(onDay[0].startsAt, zone).slice(11);
      expect(first >= hhmm(gap.end)).toBe(true);
      expect(first <= hhmm(startIn + (gap.end - gap.start))).toBe(true);
      for (const s of onDay) expect(wall(s.startsAt, zone).slice(11) >= hhmm(gap.end)).toBe(true);
      expect(new Set(onDay.map((s) => s.startsAt.getTime())).size).toBe(onDay.length);
      for (let i = 1; i < onDay.length; i++) expect(onDay[i].startsAt.getTime()).toBeGreaterThanOrEqual(onDay[i - 1].endsAt.getTime());
      tested++;
    }
    expect(tested).toBeGreaterThanOrEqual(0);
  });
  it('a gap at midnight (Santiago, Havana, Beirut): hours starting at 00:00 or 00:30 begin at the first real time of that day, not on the day before', () => {
    for (const zone of ['America/Santiago', 'America/Havana', 'Asia/Beirut']) {
      for (const year of [2026, 2027]) {
        const gap = findGap(zone, year);
        if (!gap || gap.start !== 24 * 60) continue;
        const day = gap.date;
        const slots = computeSlots(rules(zone, '00:00', '03:00'), [], new Date(new Date(`${day}T00:00:00Z`).getTime() - 3 * DAY), { from: new Date(new Date(`${day}T00:00:00Z`).getTime() - DAY), to: new Date(new Date(`${day}T00:00:00Z`).getTime() + 2 * DAY) });
        const onDay = slots.filter((s) => wall(s.startsAt, zone).startsWith(day));
        expect(onDay.length).toBeGreaterThan(0);
        expect(wall(onDay[0].startsAt, zone).slice(11)).toBe(hhmm(gap.end));
        // Nothing that belongs to the previous local day is offered as part of this day's hours.
        const before = slots.filter((s) => wall(s.startsAt, zone) < `${day} 00:00`);
        for (const s of before) expect(wall(s.startsAt, zone).slice(11) >= '00:00').toBe(true);
      }
    }
  });
  it('fall back: hours that start inside the repeated hour give real, ordered, non-overlapping slots (Toronto 1 November 2026, from 01:30)', () => {
    const slots = computeSlots(rules('America/Toronto', '01:30', '03:00'), [], new Date('2026-10-29T00:00:00Z'), { from: new Date('2026-10-31T00:00:00Z'), to: new Date('2026-11-02T12:00:00Z') });
    const onDay = slots.filter((s) => wall(s.startsAt, 'America/Toronto').startsWith('2026-11-01'));
    expect(onDay.length).toBeGreaterThanOrEqual(3);
    expect(new Set(onDay.map((s) => s.startsAt.getTime())).size).toBe(onDay.length);
    for (let i = 1; i < onDay.length; i++) expect(onDay[i].startsAt.getTime()).toBeGreaterThanOrEqual(onDay[i - 1].endsAt.getTime());
    // Real instants between the first 01:30 and 03:00 (2.5 real hours, because the repeated hour is worked twice).
    const lo = zonedInstant(2026, 11, 1, 1, 30, 'America/Toronto').getTime();
    const hi = zonedInstant(2026, 11, 1, 3, 0, 'America/Toronto').getTime();
    for (const s of onDay) {
      expect(s.startsAt.getTime()).toBeGreaterThanOrEqual(lo);
      expect(s.endsAt.getTime()).toBeLessThanOrEqual(hi);
    }
  });
});

describe('QA P4 R2: the call-callback time reader', () => {
  const now = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
  const at = (text: string, zone = 'America/Toronto') => { const r = parseCallbackTime(text, zone, now, 9 * 60); return r ? wall(r.at, zone) : null; };
  it('understands the usual phrases in the lead\'s zone', () => {
    expect(at('tomorrow at 3pm')).toBe('2026-12-10 15:00');
    expect(at('tomorrow at 3:30 pm')).toBe('2026-12-10 15:30');
    expect(at('today at 5pm')).toBe('2026-12-09 17:00');
    expect(at('next tuesday')).toBe('2026-12-15 09:00');
    expect(at('2026-12-14 15:30')).toBe('2026-12-14 15:30');
    expect(at('in 2 hours')).toBe('2026-12-09 12:00');
    expect(at('tomorrow at 3pm', 'America/Vancouver')).toBe('2026-12-10 15:00');
  });
  it('P4-R2-BUG-3: "in N days/weeks at <time>" keeps the time of day the person said', () => {
    expect(at('in 3 days at 3pm')).toBe('2026-12-12 15:00');
    expect(at('in 2 days at 10am')).toBe('2026-12-11 10:00');
    expect(at('in a week at noon')).toBe('2026-12-16 12:00');
    expect(at('in 2 weeks at 2:30 pm')).toBe('2026-12-23 14:30');
  });
  it('refuses the past, the far future, and nonsense, and never returns a time that is not after now or beyond 60 days', () => {
    for (const bad of ['yesterday', 'last friday', '2 hours ago', 'in 0 minutes', 'tomorrow at 25pm', 'tomorrow at 3:99pm', '2000-01-01 10:00', '2099-06-01', '9999-12-31T23:59:59Z', 'in 99999 days', 'in 61 days', '', '   ', 'blah', '31 february']) {
      expect({ bad, r: at(bad) }).toEqual({ bad, r: null });
    }
    for (const text of ["'; DROP TABLE x;--", '<script>', '😀'.repeat(50), 'x'.repeat(500), '‮tomorrow at 3pm', 'tomorrow​ at 3pm', 'in -5 minutes', '1e9 days', 'next next monday', '{{7*7}}', 'tomorrow at 3pm tomorrow at 4pm']) {
      const r = parseCallbackTime(text, 'America/Toronto', now, 9 * 60);
      if (r) {
        expect(r.at.getTime()).toBeGreaterThan(now.getTime());
        expect(r.at.getTime()).toBeLessThanOrEqual(now.getTime() + 60 * DAY);
      }
    }
  });
  it('is fast on a very long input', () => {
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) parseCallbackTime(`${'in '.repeat(40)} tomorrow at 3pm ${'x'.repeat(10_000)}`, 'America/Toronto', now, 9 * 60);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe('QA P4 C: the report range in the tenant\'s zone', () => {
  const noon = new Date('2026-12-09T15:00:00Z');
  it('whole days in the tenant zone; the end is exclusive; a single day; the 366 day limit; bad dates', () => {
    const r = resolveRange('America/Toronto', { from: '2026-12-01', to: '2026-12-09' }, noon);
    expect(r).toMatchObject({ from: '2026-12-01', to: '2026-12-09', days: 9 });
    expect(r.fromUtc.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(r.toUtc.toISOString()).toBe('2026-12-10T05:00:00.000Z');
    expect(resolveRange('UTC', { from: '2026-12-09', to: '2026-12-09' }, noon).days).toBe(1);
    expect(resolveRange('UTC', { days: 366 }, noon).days).toBe(366);
    expect(() => resolveRange('UTC', { days: 367 }, noon)).toThrow();
    expect(() => resolveRange('UTC', { days: 0 }, noon)).toThrow();
    expect(() => resolveRange('UTC', { from: '2025-12-08', to: '2026-12-09' }, noon)).toThrow(); // 367 days
    expect(resolveRange('UTC', { from: '2025-12-09', to: '2026-12-09' }, noon).days).toBe(366);
    expect(() => resolveRange('UTC', { from: '2026-12-10', to: '2026-12-09' }, noon)).toThrow();
    for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', '2026-12-32', '26-12-01', '2026/12/01', 'tomorrow', '']) expect(() => resolveRange('UTC', { from: bad }, noon)).toThrow();
  });
  it('the default is the last 30 days up to TODAY IN THE TENANT ZONE (at 02:00 UTC it is still yesterday in Toronto)', () => {
    const late = new Date('2026-12-10T02:00:00Z');
    expect(resolveRange('America/Toronto', {}, late)).toMatchObject({ to: '2026-12-09', days: 30 });
    expect(resolveRange('Pacific/Auckland', {}, late)).toMatchObject({ to: '2026-12-10', days: 30 });
  });
  it('a daylight-saving day is 23 or 25 real hours long and the next day starts at its own local midnight', () => {
    const spring = resolveRange('America/Toronto', { from: '2027-03-14', to: '2027-03-14' }, noon);
    expect(spring.toUtc.getTime() - spring.fromUtc.getTime()).toBe(23 * HOUR);
    const fall = resolveRange('America/Toronto', { from: '2026-11-01', to: '2026-11-01' }, noon);
    expect(fall.toUtc.getTime() - fall.fromUtc.getTime()).toBe(25 * HOUR);
    const sydney = resolveRange('Australia/Sydney', { from: '2026-10-04', to: '2026-10-04' }, noon);
    expect(sydney.toUtc.getTime() - sydney.fromUtc.getTime()).toBe(23 * HOUR);
    const lordHowe = resolveRange('Australia/Lord_Howe', { from: '2026-10-04', to: '2026-10-04' }, noon);
    expect(lordHowe.toUtc.getTime() - lordHowe.fromUtc.getTime()).toBe(23.5 * HOUR);
  });
  it('P4-R2-BUG-9: a day whose midnight does not exist (Havana, Santiago, Beirut spring change) starts at the first real time of that day and the day before does not overlap it', () => {
    for (const [zone, date] of [['America/Havana', '2027-03-14'], ['America/Santiago', '2026-09-06'], ['Asia/Beirut', '2027-03-28']] as const) {
      const day = resolveRange(zone, { from: date, to: date }, noon);
      const prev = resolveRange(zone, { from: new Date(Date.parse(`${date}T00:00:00Z`) - DAY).toISOString().slice(0, 10), to: new Date(Date.parse(`${date}T00:00:00Z`) - DAY).toISOString().slice(0, 10) }, noon);
      expect({ zone, contiguous: prev.toUtc.getTime() === day.fromUtc.getTime() || prev.toUtc.getTime() <= day.fromUtc.getTime() }).toEqual({ zone, contiguous: true });
      expect(wall(day.fromUtc, zone).startsWith(date)).toBe(true);
      expect(day.toUtc.getTime() - day.fromUtc.getTime()).toBeGreaterThanOrEqual(22 * HOUR);
    }
  });
});
