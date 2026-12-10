/**
 * QA (Phase 4 part A): free-slot edge cases beyond the builder's tests: the missing and the repeated hour, half-hour and
 * 45-minute zones, a zone that changes by 30 minutes, the date line, long-running repeating events, speed with many busy
 * times, and the offer text and invitation file under hostile input.
 */
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { AvailabilityRules, computeSlots, formatSlot, pickOffers } from '../../src/modules/ai-rep/booking/slots';
import { occurrences } from '../../src/modules/ai-rep/booking/slots.service';
import { localParts } from '../../src/modules/ai-rep/ai-rep.guard';
import { buildIcs, foldLine } from '../../src/modules/ai-rep/booking/ics';
import { confirmationText, offerText, reminderText } from '../../src/modules/ai-rep/booking/texts';
import { chooseSlot } from '../../src/modules/ai-rep/booking/choice';

const rules = (over: Partial<AvailabilityRules> = {}): AvailabilityRules => ({
  timezone: 'America/Toronto', workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '09:00', endTime: '17:00',
  meetingMinutes: 30, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60, ...over,
});
const day = (iso: string, extra = 0) => ({ from: new Date(`${iso}T00:00:00Z`), to: new Date(new Date(`${iso}T00:00:00Z`).getTime() + (2 + extra) * 86_400_000) });
const wall = (d: Date, zone: string) => { const p = localParts(d, zone); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };

describe('QA P4A: the missing and the repeated hour', () => {
  it('spring forward: hours that straddle the missing hour give only real instants, no slot inside 02:00-03:00 and no duplicates (Toronto 14 March 2027, 01:00-04:00)', () => {
    const now = new Date('2027-03-10T00:00:00Z');
    const slots = computeSlots(rules({ startTime: '01:00', endTime: '04:00' }), [], now, day('2027-03-14'));
    const sunday = slots.filter((s) => wall(s.startsAt, 'America/Toronto').startsWith('2027-03-14'));
    const labels = sunday.map((s) => wall(s.startsAt, 'America/Toronto').slice(11));
    expect(labels.some((l) => l.startsWith('02:'))).toBe(false);
    expect(new Set(sunday.map((s) => s.startsAt.getTime())).size).toBe(sunday.length);
    for (let i = 1; i < sunday.length; i++) expect(sunday[i].startsAt.getTime()).toBeGreaterThanOrEqual(sunday[i - 1].endsAt.getTime());
    expect(labels).toEqual(['01:00', '01:30', '03:00', '03:30']);
  });

  it('P4A-BUG-3: spring forward: a working window that STARTS inside the missing hour (02:30-05:00) still begins at a real time and ends at 05:00 local', () => {
    const slots = computeSlots(rules({ startTime: '02:30', endTime: '05:00' }), [], new Date('2027-03-10T00:00:00Z'), day('2027-03-14'));
    const sunday = slots.filter((s) => wall(s.startsAt, 'America/Toronto').startsWith('2027-03-14'));
    expect(sunday.length).toBeGreaterThan(0);
    for (const s of sunday) {
      expect(wall(s.startsAt, 'America/Toronto').slice(11) >= '03:00').toBe(true);
      expect(wall(s.endsAt, 'America/Toronto').slice(11) <= '05:00').toBe(true);
    }
  });

  it('fall back: the repeated hour is offered twice as two different real hours, never overlapping (Toronto 1 November 2026, 00:30-03:30)', () => {
    const slots = computeSlots(rules({ startTime: '00:30', endTime: '03:30' }), [], new Date('2026-10-30T00:00:00Z'), day('2026-11-01'));
    const sunday = slots.filter((s) => wall(s.startsAt, 'America/Toronto').startsWith('2026-11-01'));
    expect(sunday).toHaveLength(8); // 4 real hours
    expect(new Set(sunday.map((s) => s.startsAt.getTime())).size).toBe(8);
    for (let i = 1; i < sunday.length; i++) expect(sunday[i].startsAt.getTime()).toBe(sunday[i - 1].endsAt.getTime());
  });

  it.each([
    ['Europe/London', '2027-03-28', '2026-10-25'],
    ['Europe/Berlin', '2027-03-28', '2026-10-25'],
    ['America/Sao_Paulo', '2026-02-15', '2026-02-15'],
    ['Australia/Sydney', '2026-10-04', '2027-04-04'],
    ['Pacific/Auckland', '2026-09-27', '2027-04-04'],
    ['America/St_Johns', '2027-03-14', '2026-11-01'], // half-hour offset with daylight saving
  ])('%s: 09:00-17:00 holds across both clock changes (16 slots, 09:00 local, never shifted)', (zone, spring, fall) => {
    for (const d of [spring, fall]) {
      const start = new Date(new Date(`${d}T00:00:00Z`).getTime() - 3 * 86_400_000);
      const slots = computeSlots(rules({ timezone: zone }), [], start, { from: new Date(`${d}T00:00:00Z`).getTime() > 0 ? new Date(new Date(`${d}T00:00:00Z`).getTime() - 86_400_000) : undefined, to: new Date(new Date(`${d}T00:00:00Z`).getTime() + 2 * 86_400_000) });
      const byDay = new Map<string, string[]>();
      for (const s of slots) {
        const w = wall(s.startsAt, zone);
        byDay.set(w.slice(0, 10), [...(byDay.get(w.slice(0, 10)) ?? []), w.slice(11)]);
      }
      for (const [date, times] of byDay) {
        if (date < d.slice(0, 8) + '00') continue;
        if (times.length === 16) {
          expect(times[0]).toBe('09:00');
          expect(times[15]).toBe('16:30');
        }
      }
      expect([...byDay.values()].some((t) => t.length === 16)).toBe(true);
    }
  });

  it('a zone that moves by 30 minutes (Australia/Lord_Howe): a 09:00 start stays 09:00 local after the change and the grid is whole half hours', () => {
    const slots = computeSlots(rules({ timezone: 'Australia/Lord_Howe' }), [], new Date('2027-04-01T00:00:00Z'), { from: new Date('2027-04-02T00:00:00Z'), to: new Date('2027-04-08T00:00:00Z') });
    const byDay = new Map<string, string[]>();
    for (const s of slots) byDay.set(wall(s.startsAt, 'Australia/Lord_Howe').slice(0, 10), [...(byDay.get(wall(s.startsAt, 'Australia/Lord_Howe').slice(0, 10)) ?? []), wall(s.startsAt, 'Australia/Lord_Howe').slice(11)]);
    for (const times of byDay.values()) {
      if (times.length >= 16) expect(times[0]).toBe('09:00');
    }
    expect([...byDay.keys()].length).toBeGreaterThanOrEqual(5);
  });

  it('a 45-minute zone (Asia/Kathmandu) and the date line (Pacific/Kiritimati +14, Pacific/Pago_Pago -11) give the right local day and weekday', () => {
    const now = new Date('2026-12-09T00:00:00Z');
    for (const zone of ['Asia/Kathmandu', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const slots = computeSlots(rules({ timezone: zone, workingDays: [3] }), [], now, { from: now, to: new Date('2026-12-16T00:00:00Z') });
      expect(slots.length).toBeGreaterThan(0);
      for (const s of slots) {
        const p = localParts(s.startsAt, zone);
        expect(new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()).toBe(3); // only Wednesdays, in that zone
        expect(p.hour * 60 + p.minute).toBeGreaterThanOrEqual(9 * 60);
      }
    }
  });
});

describe('QA P4A: owner settings that change while meetings exist', () => {
  it('a booked meeting outside the new working hours still blocks its own time and nothing else', () => {
    const busy = [{ start: new Date('2026-12-10T21:00:00Z'), end: new Date('2026-12-10T21:30:00Z') }]; // 16:00 EST, inside the old hours
    const slots = computeSlots(rules({ endTime: '12:00' }), busy, new Date('2026-12-09T05:00:00Z'), { from: new Date('2026-12-10T05:00:00Z'), to: new Date('2026-12-10T23:00:00Z') });
    expect(slots).toHaveLength(6); // 09:00-12:00
  });

  it('a timezone change moves the free times with the owner, not the booked ones', () => {
    const t = computeSlots(rules({ timezone: 'America/Toronto' }), [], new Date('2026-12-09T05:00:00Z'), { from: new Date('2026-12-10T00:00:00Z'), to: new Date('2026-12-10T23:59:00Z') });
    const v = computeSlots(rules({ timezone: 'America/Los_Angeles' }), [], new Date('2026-12-09T05:00:00Z'), { from: new Date('2026-12-10T00:00:00Z'), to: new Date('2026-12-10T23:59:00Z') });
    const first = (list: typeof t, zone: string) => list.find((s) => wall(s.startsAt, zone).startsWith('2026-12-10'))!.startsAt.getTime();
    expect(first(t, 'America/Toronto')).toBe(new Date('2026-12-10T14:00:00Z').getTime());
    expect(first(v, 'America/Los_Angeles')).toBe(new Date('2026-12-10T17:00:00Z').getTime());
  });

  it('hours that would cross midnight (22:00 to 02:00) are not a window: nothing is offered (the settings also refuse them)', () => {
    expect(computeSlots(rules({ startTime: '22:00', endTime: '02:00' }), [], new Date('2026-12-09T05:00:00Z'))).toEqual([]);
  });
});

describe('QA P4A: repeating calendar events keep blocking however old they are', () => {
  const base = { isAllDay: false, eventType: 'MEETING', timezone: 'America/Toronto', recurrenceEndDate: null as Date | null };
  it('P4A-BUG-1: a daily event created more than 400 days ago still blocks today', () => {
    const start = new Date('2025-09-01T14:00:00Z'); // 465 days before the window
    const from = new Date('2026-12-10T00:00:00Z');
    const to = new Date('2026-12-11T23:59:00Z');
    const list = occurrences({ ...base, recurrence: 'DAILY', startTime: start, endTime: new Date(start.getTime() + 3600_000) }, from, to);
    expect(list.length).toBeGreaterThanOrEqual(1);
  });
  it('a weekly event from two years ago still blocks this week', () => {
    const start = new Date('2024-12-04T15:00:00Z');
    const list = occurrences({ ...base, recurrence: 'WEEKLY', startTime: start, endTime: new Date(start.getTime() + 3600_000) }, new Date('2026-12-09T00:00:00Z'), new Date('2026-12-10T23:00:00Z'));
    expect(list).toHaveLength(1);
  });
  it('a yearly event and a monthly event far back still land in the window', () => {
    const y = new Date('2020-12-10T15:00:00Z');
    expect(occurrences({ ...base, recurrence: 'YEARLY', startTime: y, endTime: new Date(y.getTime() + 3600_000) }, new Date('2026-12-09T00:00:00Z'), new Date('2026-12-11T00:00:00Z'))).toHaveLength(1);
    const m = new Date('2023-01-10T15:00:00Z');
    expect(occurrences({ ...base, recurrence: 'MONTHLY', startTime: m, endTime: new Date(m.getTime() + 3600_000) }, new Date('2026-12-09T00:00:00Z'), new Date('2026-12-11T00:00:00Z'))).toHaveLength(1);
  });
});

describe('QA P4A: speed', () => {
  it('62 days with 3000 busy intervals is computed in well under a second', () => {
    const now = new Date('2026-12-09T05:00:00Z');
    const busy = Array.from({ length: 3000 }, (_, i) => ({ start: new Date(now.getTime() + i * 29 * 60_000), end: new Date(now.getTime() + i * 29 * 60_000 + 20 * 60_000) }));
    const t0 = Date.now();
    const slots = computeSlots(rules({ maxDaysAhead: 60, bufferMinutes: 15 }), busy, now);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(Array.isArray(slots)).toBe(true);
  });
  it('a nonsense window (years wide) never looks further than the 62 day limit', () => {
    const t0 = Date.now();
    const slots = computeSlots(rules({ maxDaysAhead: 9999 }), [], new Date('2026-12-09T05:00:00Z'), { from: new Date('2000-01-01T00:00:00Z'), to: new Date('2100-01-01T00:00:00Z') });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(slots[slots.length - 1].startsAt.getTime()).toBeLessThanOrEqual(new Date('2026-12-09T05:00:00Z').getTime() + 63 * 86_400_000);
  });
});

describe('QA P4A: offers', () => {
  it('the offer text never carries anything a lead wrote except the first word of their name (HTML and line breaks stay out of subject and body structure)', () => {
    const slots = computeSlots(rules(), [], new Date('2026-12-09T05:00:00Z')).slice(0, 3).map((s) => s.startsAt);
    const out = offerText({ guestName: 'Eve\r\nBcc: victim@evil.example <script>alert(1)</script>', host: 'Sam', business: 'Acme\nInc', title: 'Intro call', timeZone: 'America/Toronto' }, slots, 'EMAIL');
    expect(out.subject).not.toMatch(/[\r\n]/);
    expect(out.body).not.toMatch(/Bcc:/);
    expect(out.body).not.toMatch(/script/);
    const conf = confirmationText({ guestName: 'Eve', host: 'Sam', business: 'Acme', title: 'Intro\r\nBcc: x@y.z', timeZone: 'America/Toronto' }, slots[0], 'https://app.example/book/manage/x', 'EMAIL');
    expect(conf.subject).not.toMatch(/[\r\n]/);
  });
  it('P4A-BUG-2: a reminder for a meeting later today is not worded "tomorrow"', () => {
    const start = new Date('2026-12-09T20:00:00Z'); // 3 hours from a sweep at 17:00Z
    const text = reminderText({ guestName: 'Ada', host: 'Sam', business: 'Acme', title: 'Intro call', timeZone: 'America/Toronto' }, start, 'https://x/m', 'EMAIL', 24);
    // The 24 hour reminder goes out any time between 24 and 2 hours before: its words must not promise "tomorrow" for a same-day meeting.
    expect(text.subject + text.body).not.toMatch(/tomorrow/i);
  });
  it('formatSlot of a bad zone falls back to UTC instead of throwing', () => {
    expect(() => formatSlot(new Date(), 'Not/AZone')).not.toThrow();
  });
  it('pickOffers with 5000 slots is fast and returns at most three', () => {
    const slots = computeSlots(rules({ maxDaysAhead: 60, meetingMinutes: 10 }), [], new Date('2026-12-09T05:00:00Z'));
    const t0 = Date.now();
    expect(pickOffers(slots, { leadTimeZone: 'Europe/London', count: 3 }).length).toBeLessThanOrEqual(3);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe('QA P4A: the invitation file under hostile input', () => {
  const base = { id: 'm1', startsAt: new Date('2026-12-10T15:00:00Z'), endsAt: new Date('2026-12-10T15:30:00Z'), hostName: 'Sam', now: new Date('2026-12-09T00:00:00Z') };
  it('nothing in a name, email, title, description, location or url can start a new line or property', () => {
    const evil = 'x\r\nATTENDEE:mailto:victim@evil.example\r\nEND:VEVENT\r\nBEGIN:VEVENT';
    const text = buildIcs({ ...base, title: evil, description: evil, location: evil, url: evil, hostName: evil, guestName: evil, guestEmail: `a@b.c${evil}`, hostEmail: `h@b.c${evil}` });
    const lines = text.split('\r\n');
    expect(lines.filter((l) => l.startsWith('BEGIN:VEVENT'))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith('END:VEVENT'))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith('ATTENDEE'))).toHaveLength(1);
    expect(text).not.toMatch(/mailto:victim@evil\.example\r\n/);
    for (const l of lines) expect(Buffer.byteLength(l, 'utf8')).toBeLessThanOrEqual(75);
  });
  it('a lone CR, a vertical tab, a unicode line separator and NUL do not break a line', () => {
    const text = buildIcs({ ...base, title: 'a\rb\u000bc d\u0085e\u0000f', guestName: 'G' });
    for (const l of text.split('\r\n')) expect(/[\r\u000b\u0000]/.test(l)).toBe(false); // eslint-disable-line no-control-regex
    expect(text.split('\r\n').filter((l) => l.startsWith('SUMMARY'))).toHaveLength(1);
  });
  it('folding keeps four-byte characters whole and every continuation starts with one space', () => {
    const line = `SUMMARY:${'😀'.repeat(60)}`;
    const folded = foldLine(line).split('\r\n');
    for (const [i, l] of folded.entries()) { if (i > 0) expect(l.startsWith(' ')).toBe(true); expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75); }
    expect(folded.map((l, i) => (i ? l.slice(1) : l)).join('')).toBe(line);
  });
});

describe('QA P4A: reading the pick', () => {
  const offered = [new Date('2026-12-10T15:00:00Z'), new Date('2026-12-11T15:00:00Z'), new Date('2026-12-14T15:00:00Z')];
  it.each([['1', 0], ['2', 1], ['3', 2], ['option 2.', 1], ['#3', 2], ['No. 1', 0], ['0', null], ['4', null], ['9', null]])('a bare "%s" picks %s without asking a model', async (reply, want) => {
    expect(await chooseSlot('t', { reply, offered, timeZone: 'America/Toronto' })).toBe(want);
  });
  it('an empty reply, only control characters, or no offered times pick nothing', async () => {
    expect(await chooseSlot('t', { reply: '', offered, timeZone: 'UTC' })).toBeNull();
    expect(await chooseSlot('t', { reply: '\u0000\u0001', offered, timeZone: 'UTC' })).toBeNull();
    expect(await chooseSlot('t', { reply: '2', offered: [], timeZone: 'UTC' })).toBeNull();
  });
});
