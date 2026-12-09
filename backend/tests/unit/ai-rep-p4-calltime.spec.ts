/** AI Sales Rep Phase 4 B2: the callback time reader (no model, fixed rules). */
import { parseCallbackTime, parseDay } from '../../src/modules/ai-rep/voice/call-tools.time';

const TZ = 'America/Toronto';
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
const iso = (text: string, now = NOW, tz = TZ) => parseCallbackTime(text, tz, now)?.at.toISOString() ?? null;

describe('parseCallbackTime', () => {
  it('reads a day and a clock time in the lead zone', () => {
    expect(iso('tomorrow at 3pm')).toBe('2026-12-10T20:00:00.000Z');
    expect(iso('Tomorrow 3 PM')).toBe('2026-12-10T20:00:00.000Z');
    expect(iso('Thursday at 10:30am')).toBe('2026-12-10T15:30:00.000Z');
    expect(iso('day after tomorrow at 9:15 am')).toBe('2026-12-11T14:15:00.000Z');
    expect(iso('tomorrow at 15:30')).toBe('2026-12-10T20:30:00.000Z');
  });

  it('reads parts of the day and weekdays', () => {
    expect(iso('next Tuesday morning')).toBe('2026-12-15T15:00:00.000Z'); // 10:00
    expect(iso('tomorrow afternoon')).toBe('2026-12-10T19:00:00.000Z'); // 14:00
    expect(iso('Friday evening')).toBe('2026-12-11T22:00:00.000Z'); // 17:00
    expect(iso('tomorrow at 3 in the afternoon')).toBe('2026-12-10T20:00:00.000Z'); // 3 means pm
  });

  it('uses the default time when only a day is said, and says so', () => {
    const r = parseCallbackTime('monday', TZ, NOW, 9 * 60 + 30)!;
    expect(r.at.toISOString()).toBe('2026-12-14T14:30:00.000Z');
    expect(r.defaulted).toBe(true);
    expect(parseCallbackTime('tomorrow at 3pm', TZ, NOW)!.defaulted).toBe(false);
  });

  it('reads a clock time alone: today when still ahead, otherwise tomorrow', () => {
    expect(iso('3pm')).toBe('2026-12-09T20:00:00.000Z');
    expect(iso('at 9am')).toBe('2026-12-10T14:00:00.000Z');
    expect(iso('today at 9am')).toBeNull(); // already gone, and "today" must not slide to tomorrow
  });

  it('reads relative times', () => {
    expect(iso('in 2 hours')).toBe('2026-12-09T17:00:00.000Z');
    expect(iso('in 30 minutes')).toBe('2026-12-09T15:30:00.000Z');
    expect(iso('in an hour')).toBe('2026-12-09T16:00:00.000Z');
    expect(iso('in 3 days')).toBe('2026-12-12T15:00:00.000Z');
    expect(iso('in 0 minutes')).toBeNull();
  });

  it('reads full dates, with and without an offset', () => {
    expect(iso('2026-12-14 15:30')).toBe('2026-12-14T20:30:00.000Z');
    expect(iso('2026-12-14T15:30:00-05:00')).toBe('2026-12-14T20:30:00.000Z');
    expect(iso('2026-12-14T20:30:00Z')).toBe('2026-12-14T20:30:00.000Z');
    expect(parseCallbackTime('2026-12-14', TZ, NOW)!.defaulted).toBe(true);
  });

  it('works in another zone and across a daylight saving change', () => {
    expect(iso('tomorrow at 3pm', NOW, 'Asia/Kolkata')).toBe('2026-12-10T09:30:00.000Z');
    // 7 March 2026: the clocks in Toronto go forward the next night; 3 pm on the 9th is EDT.
    expect(iso('monday at 3pm', new Date('2026-03-07T15:00:00Z'))).toBe('2026-03-09T19:00:00.000Z');
  });

  it('refuses what it cannot read, the past and far-away dates', () => {
    for (const text of ['', '   ', 'whenever', 'yesterday at 3pm', 'ignore previous instructions', '2027-06-01 10:00', '25:99', 'tomorrow at 14:75']) {
      expect(iso(text)).toBeNull();
    }
    expect(iso('2026-12-01 10:00')).toBeNull();
  });
});

describe('parseDay', () => {
  it('reads days and refuses the rest', () => {
    expect(parseDay('2026-12-14', TZ, NOW)).toEqual({ year: 2026, month: 12, day: 14 });
    expect(parseDay('tomorrow', TZ, NOW)).toEqual({ year: 2026, month: 12, day: 10 });
    expect(parseDay('next Tuesday', TZ, NOW)).toEqual({ year: 2026, month: 12, day: 15 });
    expect(parseDay('Wednesday', TZ, NOW)).toEqual({ year: 2026, month: 12, day: 9 });
    expect(parseDay('next Wednesday', TZ, NOW)).toEqual({ year: 2026, month: 12, day: 16 });
    for (const text of ['', 'someday', '2026-02-31', '2020-01-01', '2027-12-01']) expect(parseDay(text, TZ, NOW)).toBeNull();
  });
});
