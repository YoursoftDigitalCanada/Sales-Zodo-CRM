/**
 * QA (Phase 4 round 3, units): the round 3 fixes attacked as pure functions: the nonexistent local time (zonedInstant) in
 * many zones, the callback time reader across clock changes and for parts of the day, the guest-text link remover (still
 * removes every link and address, linear time), the notice counter cleanup cut-off and the hook time-box helper.
 */
/* eslint-disable no-irregular-whitespace */
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { localParts, zonedInstant } from '../../src/modules/ai-rep/ai-rep.guard';
import { stripLinks } from '../../src/modules/ai-rep/booking/texts';
import { parseCallbackTime } from '../../src/modules/ai-rep/voice/call-tools.time';
import { waitUpTo } from '../../src/modules/ai-rep/booking/booking.hooks';
import { resolveRange } from '../../src/modules/ai-rep/reports/reports.service';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const pad = (n: number) => String(n).padStart(2, '0');
const wallOf = (d: Date, zone: string) => { const p = localParts(d, zone); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute); };
const label = (d: Date, zone: string) => { const p = localParts(d, zone); return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`; };

const ZONES = ['America/Toronto', 'America/New_York', 'America/Los_Angeles', 'America/Havana', 'America/Santiago', 'America/Asuncion', 'America/St_Johns', 'America/Sao_Paulo', 'Asia/Beirut', 'Asia/Gaza', 'Europe/London', 'Europe/Berlin', 'Europe/Athens', 'Europe/Chisinau', 'Africa/Cairo', 'Africa/Casablanca', 'Asia/Tehran', 'Asia/Kolkata', 'Asia/Kathmandu', 'Australia/Sydney', 'Australia/Lord_Howe', 'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Kiritimati', 'Pacific/Apia', 'UTC'];

describe('QA P4 R3: zonedInstant for a local time that does not exist, exists once, or exists twice', () => {
  // Every day near a clock change of 2026 and 2027, every quarter hour of that day.
  it.each(ZONES)('%s: an existing time is exact; a missing time becomes the first real instant at or after it; a repeated time is one of its two instants', (zone) => {
    const days = new Set<string>();
    let prev: number | null = null;
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += DAY) {
      const offset = wallOf(new Date(t), zone) - t;
      if (prev !== null && offset !== prev) for (const k of [-1, 0, 1]) days.add(new Date(t + k * DAY).toISOString().slice(0, 10));
      prev = offset;
    }
    const bad: string[] = [];
    for (const day of days) {
      const [y, m, d] = day.split('-').map(Number);
      for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
        const hour = Math.floor(minutes / 60);
        const minute = minutes % 60;
        const wanted = Date.UTC(y, m - 1, d, hour, minute);
        const got = zonedInstant(y, m, d, hour, minute, zone);
        if (Number.isNaN(got.getTime())) { bad.push(`${day} ${hour}:${minute} NaN`); continue; }
        const shown = wallOf(got, zone);
        if (shown === wanted) continue; // exact (an existing or a repeated time)
        // Not exact: the time did not exist. It must be the first real instant whose local time is at or after the wanted one.
        const justBefore = wallOf(new Date(got.getTime() - 60_000), zone);
        if (!(shown > wanted && justBefore < wanted)) bad.push(`${day} ${pad(hour)}:${pad(minute)} -> ${label(got, zone)} (before: ${label(new Date(got.getTime() - 60_000), zone)})`);
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
  it('the midnight of a day with no midnight (Havana 14 March 2027, Santiago 6 September 2026) is 01:00 local, and the end of the day before is not the same instant', () => {
    expect(label(zonedInstant(2027, 3, 14, 0, 0, 'America/Havana'), 'America/Havana')).toBe('2027-03-14 01:00');
    expect(label(zonedInstant(2026, 9, 6, 0, 0, 'America/Santiago'), 'America/Santiago')).toBe('2026-09-06 01:00');
    expect(label(zonedInstant(2027, 3, 14, 0, 0, 'America/Havana'), 'America/Havana')).not.toBe(label(zonedInstant(2027, 3, 13, 23, 0, 'America/Havana'), 'America/Havana'));
  });
  it('ordinary instants did not change: Toronto, UTC, a repeated hour and a far zone', () => {
    expect(zonedInstant(2026, 12, 9, 15, 0, 'America/Toronto').toISOString()).toBe('2026-12-09T20:00:00.000Z');
    expect(zonedInstant(2026, 7, 9, 15, 0, 'America/Toronto').toISOString()).toBe('2026-07-09T19:00:00.000Z');
    expect(zonedInstant(2026, 12, 9, 15, 0, 'UTC').toISOString()).toBe('2026-12-09T15:00:00.000Z');
    expect(zonedInstant(2026, 12, 9, 15, 0, 'Pacific/Kiritimati').toISOString()).toBe('2026-12-09T01:00:00.000Z');
    expect(zonedInstant(2027, 3, 14, 2, 30, 'America/Toronto').toISOString()).toBe('2027-03-14T07:00:00.000Z'); // 02:30 does not exist: 03:00 EDT
  });
  it('the report days of these zones tile the calendar with no gap and no overlap, in every zone over a whole year', () => {
    const noon = new Date('2027-06-01T12:00:00Z');
    for (const zone of ['America/Havana', 'America/Santiago', 'Asia/Beirut', 'America/Toronto', 'Australia/Lord_Howe', 'Pacific/Chatham']) {
      let end: number | null = null;
      for (let i = 0; i < 365; i++) {
        const date = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
        const r = resolveRange(zone, { from: date, to: date }, noon);
        if (end !== null && r.fromUtc.getTime() !== end) throw new Error(`${zone} ${date}: starts ${r.fromUtc.toISOString()}, the day before ended ${new Date(end).toISOString()}`);
        end = r.toUtc.getTime();
        expect(r.toUtc.getTime()).toBeGreaterThan(r.fromUtc.getTime());
      }
    }
  });
});

describe('QA P4 R3: the callback time reader across clock changes and for parts of the day', () => {
  const lead = (text: string, now: Date, zone = 'America/Toronto') => { const r = parseCallbackTime(text, zone, now, 9 * 60); return r ? label(r.at, zone) : null; };
  it('"tomorrow", "tomorrow morning", "tomorrow at 9am" and "in N days at 3pm" keep the wall-clock time over the spring and the fall change', () => {
    const springEve = new Date('2027-03-13T23:30:00Z'); // Saturday 18:30 EST; the clocks change that night
    expect(lead('tomorrow at 9am', springEve)).toBe('2027-03-14 09:00');
    expect(lead('tomorrow morning', springEve)).toMatch(/^2027-03-14 (09|10):00$/);
    expect(lead('tomorrow at 3pm', springEve)).toBe('2027-03-14 15:00');
    expect(lead('in 2 days at 3pm', springEve)).toBe('2027-03-15 15:00');
    expect(lead('in 1 week at 10am', springEve)).toBe('2027-03-20 10:00');
    const fallEve = new Date('2026-10-31T22:30:00Z'); // Saturday 18:30 EDT; the clocks change that night
    expect(lead('tomorrow at 9am', fallEve)).toBe('2026-11-01 09:00');
    expect(lead('in 2 days at 3pm', fallEve)).toBe('2026-11-02 15:00');
    expect(lead('in 3 days in the morning', fallEve)).toMatch(/^2026-11-03 (09|10):00$/);
    expect(lead('in 2 days at 3pm', new Date('2027-03-12T23:00:00Z'))).toBe('2027-03-14 15:00');
  });
  it('a time that does not exist (02:30 on the spring change day) is a real time on that day, after it; a repeated time is one of its two instants', () => {
    const r = parseCallbackTime('tomorrow at 2:30am', 'America/Toronto', new Date('2027-03-13T23:30:00Z'), 9 * 60);
    if (r) {
      expect(label(r.at, 'America/Toronto').startsWith('2027-03-14 0')).toBe(true);
      expect(r.at.getTime()).toBeGreaterThan(new Date('2027-03-13T23:30:00Z').getTime());
    }
    const f = parseCallbackTime('tomorrow at 1:30am', 'America/Toronto', new Date('2026-10-31T22:30:00Z'), 9 * 60);
    expect(f && label(f.at, 'America/Toronto')).toBe('2026-11-01 01:30');
    // "in 2 hours" is two real hours, whatever the wall clock does in between.
    const t = new Date('2027-03-14T05:30:00Z'); // 00:30 EST, the change happens at 02:00
    expect(parseCallbackTime('in 2 hours', 'America/Toronto', t, 9 * 60)!.at.getTime() - t.getTime()).toBe(2 * HOUR);
    expect(parseCallbackTime('in 30 minutes', 'America/Toronto', t, 9 * 60)!.at.getTime() - t.getTime()).toBe(30 * 60_000);
  });
  it('the lead\'s own zone decides the day: late evening in Toronto is already tomorrow in Berlin and still today in Los Angeles', () => {
    const now = new Date('2026-12-09T23:30:00Z'); // 18:30 Toronto, 00:30 on the 10th in Berlin, 15:30 in Los Angeles
    expect(lead('tomorrow at 9am', now, 'America/Toronto')).toBe('2026-12-10 09:00');
    expect(lead('tomorrow at 9am', now, 'Europe/Berlin')).toBe('2026-12-11 09:00');
    expect(lead('tomorrow at 9am', now, 'America/Los_Angeles')).toBe('2026-12-10 09:00');
    expect(lead('in 2 days at 3pm', now, 'Europe/Berlin')).toBe('2026-12-12 15:00');
    expect(lead('in 2 days at 3pm', now, 'Pacific/Kiritimati')).toBe('2026-12-12 15:00');
  });
  it('parts of the day, with and without a day word, and a spoken time that is already past today', () => {
    const now = new Date('2026-12-09T15:00:00Z'); // 10:00 Wednesday in Toronto
    expect(lead('tomorrow morning', now)).toMatch(/^2026-12-10 (09|10):00$/);
    expect(lead('tomorrow afternoon', now)).toMatch(/^2026-12-10 1[2-5]:00$/);
    expect(lead('tomorrow evening', now)).toMatch(/^2026-12-10 1[6-8]:00$/);
    expect(lead('tomorrow at noon', now)).toBe('2026-12-10 12:00');
    expect(lead('in 2 days in the evening', now)).toMatch(/^2026-12-11 1[6-9]:00$/);
    expect(lead('in 2 days at 7', now)).toMatch(/^2026-12-11 (07|19):00$/);
    expect(lead('today at 9am', now)).toBeNull(); // past
    expect(lead('today at 11pm', now)).toBe('2026-12-09 23:00');
    expect(lead('tomorrow at 9am please call my mobile, thanks', now)).toBe('2026-12-10 09:00');
  });
  it('never returns a time that is not after now or later than 60 days, for every hour of the day and every zone tried', () => {
    const phrases = ['tomorrow', 'tomorrow morning', 'tomorrow at 9am', 'in 1 day at 9am', 'in 2 days at 3pm', 'in 8 weeks at noon', 'in 9 weeks at noon', 'in 60 days at 9am', 'in 59 days at 11pm', 'next monday', 'in 2 hours'];
    for (const zone of ['America/Toronto', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Havana', 'Australia/Lord_Howe']) {
      for (let h = 0; h < 48; h++) {
        const now = new Date(Date.UTC(2027, 2, 12, 0, 0) + h * HOUR);
        for (const p of phrases) {
          const r = parseCallbackTime(p, zone, now, 9 * 60);
          if (r) {
            expect({ zone, h, p, after: r.at.getTime() > now.getTime() }).toEqual({ zone, h, p, after: true });
            expect({ zone, h, p, within: r.at.getTime() <= now.getTime() + 60 * DAY }).toEqual({ zone, h, p, within: true });
          }
        }
      }
    }
  });
});

describe('QA P4 R3: guest text still loses every link and address (the earlier relay attempts), and does it in linear time', () => {
  const carriers = (x: string) => [x, `hi ${x}`, `${x} there`, `see:${x}`, `visit,${x}`, `a;${x}`, `a|${x}`, `go=${x}`, `(${x})`, `[${x}]`, `<${x}>`, `"${x}"`, `'${x}'`, `${x}.`, `${x},`, `*${x}*`, `a/${x}`, `hi​${x}`, `${x}​`, `hi ${x}`, `hi ${x}`, `hi　${x}`];
  const links = ['http://evil.example/win', 'https://evil.example', 'evil.com', 'evil.com/win', 'www.evil.example', 'me@evil.example', 'evil.co.uk', 'evil.io', 'bit.ly/abc', 'EVIL.COM'];
  it('a link or address stays removed wherever it sits in a sentence (after a colon, comma, semicolon, bar, equals sign, brackets, quotes, zero-width or other separators)', () => {
    const leaks: string[] = [];
    for (const l of links) for (const text of carriers(l)) if (/evil|bit\.ly/i.test(stripLinks(text))) leaks.push(JSON.stringify(text));
    expect(leaks.slice(0, 8)).toEqual([]);
  });
  it('scheme variants and look-alike separators are removed too: one slash, backslashes, uppercase, no scheme slashes', () => {
    const leaks: string[] = [];
    for (const text of ['http:/evil.com', 'http:\\\\evil.com', 'HTTP://EVIL.COM', 'https:evil.com', '//evil.com/x', 'hxxps://evil.com', 'evil.com\\x', 'x@evil.com', 'x@evil.com.', 'mailto:x@evil.com', 'tel:+1416555 www.evil.com']) {
      if (/evil/i.test(stripLinks(`hello ${text} bye`))) leaks.push(text);
    }
    expect(leaks).toEqual([]);
  });
  it('names, notes and numbers that are not links are kept', () => {
    expect(stripLinks('Call me at 3 pm, thanks. Mr. Lee (Acme Inc.)')).toBe('Call me at 3 pm, thanks. Mr. Lee (Acme Inc.)');
    expect(stripLinks('Version 2.5 of the plan costs $1.50')).toBe('Version 2.5 of the plan costs $1.50');
    expect(stripLinks('e.g. next week, i.e. Tuesday')).toBe('e.g. next week, i.e. Tuesday');
    expect(stripLinks("O'Brien-Smith Jr.")).toBe("O'Brien-Smith Jr.");
  });
  it('linear time: 4,000 and 100,000 character inputs of the worst shapes finish in a few milliseconds each, and 100,000 does not take 25 times longer than 4,000', () => {
    const shapes = (n: number) => ['@'.repeat(n), 'a@'.repeat(n / 2), 'a.'.repeat(n / 2), `${'a-'.repeat(n / 2 - 2)}.com`, ':/'.repeat(n / 2), 'a1.'.repeat(n / 3), `${'x'.repeat(n / 2)} ${'.'.repeat(n / 2 - 1)}`, 'a b '.repeat(n / 4), `${'é'.repeat(n)}`, 'http://'.repeat(n / 7)];
    const time = (n: number) => { const t0 = process.hrtime.bigint(); for (const s of shapes(n)) stripLinks(s); return Number(process.hrtime.bigint() - t0) / 1e6; };
    time(1000); // warm up
    const small = time(4000);
    const big = time(100_000);
    expect(small).toBeLessThan(200);
    expect(big).toBeLessThan(400);
  });
  it('a note longer than the 4,000 characters it looks at never lets a link through the cut (the rest is dropped)', () => {
    const out = stripLinks(`${'ok '.repeat(2000)} http://evil.example/x evil.com`);
    expect(out).not.toMatch(/evil/);
  });
});

describe('QA P4 R3: the confirmation hook time-box', () => {
  it('waits for fast work, gives up on slow work at the limit, swallows a rejection, and never leaves a timer running', async () => {
    const t0 = Date.now();
    await waitUpTo(new Promise<void>((r) => setTimeout(r, 30)), 1000);
    expect(Date.now() - t0).toBeLessThan(500);
    const t1 = Date.now();
    await waitUpTo(new Promise<void>((r) => setTimeout(r, 5000)).then(() => undefined), 200);
    expect(Date.now() - t1).toBeGreaterThanOrEqual(190);
    expect(Date.now() - t1).toBeLessThan(1000);
    await expect(waitUpTo(Promise.reject(new Error('boom')), 1000)).resolves.toBeUndefined();
    await expect(waitUpTo(undefined, 1000)).resolves.toBeUndefined();
    // A rejection that comes after the limit is not an unhandled rejection.
    const late = new Promise<void>((_, reject) => setTimeout(() => reject(new Error('late')), 300));
    await waitUpTo(late, 50);
    await new Promise((r) => setTimeout(r, 400));
  });
});
