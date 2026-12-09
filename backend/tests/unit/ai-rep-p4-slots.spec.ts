/**
 * AI Sales Rep Phase 4 A2: free slots. Pure calculation: timezones, daylight-saving changes, buffers, notice, horizon,
 * the offer picker, repeating calendar events and the availability settings rules.
 */
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { availabilityUpdateSchema, looksLikeToken, makeLeadRef, readLeadRef } from '../../src/modules/ai-rep/booking/availability';
import { AvailabilityRules, computeSlots, formatSlot, pickOffers, zoneLabel } from '../../src/modules/ai-rep/booking/slots';
import { occurrences } from '../../src/modules/ai-rep/booking/slots.service';

const rules = (over: Partial<AvailabilityRules> = {}): AvailabilityRules => ({
  timezone: 'America/Toronto',
  workingDays: [1, 2, 3, 4, 5],
  startTime: '09:00',
  endTime: '17:00',
  meetingMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 14,
  ...over,
});
const iso = (d: Date) => d.toISOString();
const WED_10AM_TORONTO = new Date('2026-12-09T15:00:00Z');

describe('computeSlots: the basics', () => {
  it('lists the half-hour slots of the working day, in order, inside the hours', () => {
    const slots = computeSlots(rules(), [], new Date('2026-12-09T05:00:00Z'), { to: new Date('2026-12-09T23:00:00Z') });
    expect(slots).toHaveLength(16);
    expect(iso(slots[0].startsAt)).toBe('2026-12-09T14:00:00.000Z'); // 09:00 EST
    expect(iso(slots[15].endsAt)).toBe('2026-12-09T22:00:00.000Z'); // 17:00 EST
  });

  it('skips non-working days (a weekend)', () => {
    const slots = computeSlots(rules(), [], new Date('2026-12-11T22:00:00Z'), { to: new Date('2026-12-13T23:00:00Z') });
    expect(slots).toHaveLength(0); // Fri 17:00 local passed; Sat and Sun are off
  });

  it('applies the notice: nothing earlier than now plus the notice', () => {
    const slots = computeSlots(rules({ minNoticeHours: 4 }), [], WED_10AM_TORONTO);
    expect(iso(slots[0].startsAt)).toBe('2026-12-09T19:00:00.000Z'); // 14:00 EST
  });

  it('a slot that starts exactly at the notice limit is offered; one minute earlier is not', () => {
    expect(iso(computeSlots(rules(), [], WED_10AM_TORONTO)[0].startsAt)).toBe('2026-12-09T15:00:00.000Z');
    expect(iso(computeSlots(rules(), [], new Date('2026-12-09T15:01:00Z'))[0].startsAt)).toBe('2026-12-09T15:30:00.000Z');
  });

  it('stops at the horizon (days ahead)', () => {
    const slots = computeSlots(rules({ maxDaysAhead: 2 }), [], new Date('2026-12-07T05:00:00Z'));
    const last = slots[slots.length - 1];
    expect(last.startsAt.getTime()).toBeLessThanOrEqual(new Date('2026-12-09T05:00:00Z').getTime());
    expect(slots.length).toBeGreaterThan(0);
  });

  it('meeting length decides the grid and a meeting must end inside the hours', () => {
    const slots = computeSlots(rules({ meetingMinutes: 45 }), [], new Date('2026-12-09T05:00:00Z'), { to: new Date('2026-12-09T23:00:00Z') });
    expect(slots).toHaveLength(10); // 8 hours / 45 minutes = 10.67
    expect(iso(slots[9].endsAt)).toBe('2026-12-09T21:30:00.000Z'); // 16:30 EST
  });

  it('returns nothing for bad rules (end before start, no working days, zero length) and treats a bad zone as UTC', () => {
    const now = new Date('2026-12-09T05:00:00Z');
    expect(computeSlots(rules({ startTime: '17:00', endTime: '09:00' }), [], now)).toEqual([]);
    expect(computeSlots(rules({ workingDays: [] }), [], now)).toEqual([]);
    expect(computeSlots(rules({ meetingMinutes: 0 }), [], now)).toEqual([]);
    const utc = computeSlots(rules({ timezone: 'Not/AZone' }), [], now, { to: new Date('2026-12-09T23:00:00Z') });
    expect(iso(utc[0].startsAt)).toBe('2026-12-09T09:00:00.000Z');
  });
});

describe('computeSlots: timezones', () => {
  it('uses the owner\'s wall clock in a half-hour zone (Asia/Kolkata)', () => {
    const slots = computeSlots(rules({ timezone: 'Asia/Kolkata' }), [], new Date('2026-12-08T20:00:00Z'), { to: new Date('2026-12-09T20:00:00Z') });
    expect(iso(slots[0].startsAt)).toBe('2026-12-09T03:30:00.000Z'); // 09:00 IST
    expect(iso(slots[slots.length - 1].endsAt)).toBe('2026-12-09T11:30:00.000Z'); // 17:00 IST
  });

  it('finds the working day of a zone far ahead of UTC (it is already Dec 9 there)', () => {
    // 23:00Z on Dec 8 is 12:00 on Dec 9 in Auckland (summer time).
    const slots = computeSlots(rules({ timezone: 'Pacific/Auckland' }), [], new Date('2026-12-08T23:00:00Z'), { to: new Date('2026-12-09T09:00:00Z') });
    expect(iso(slots[0].startsAt)).toBe('2026-12-08T23:00:00.000Z'); // 12:00 NZDT
    expect(iso(slots[slots.length - 1].endsAt)).toBe('2026-12-09T04:00:00.000Z'); // 17:00 NZDT
  });

  it('finds the working day of a zone behind UTC (still Dec 8 in Los Angeles)', () => {
    const slots = computeSlots(rules({ timezone: 'America/Los_Angeles', workingDays: [2] }), [], new Date('2026-12-08T10:00:00Z'), { to: new Date('2026-12-09T20:00:00Z') });
    expect(iso(slots[0].startsAt)).toBe('2026-12-08T17:00:00.000Z'); // Tuesday 09:00 PST (it is 02:00 there when this is asked)
    expect(slots).toHaveLength(16);
  });
});

describe('computeSlots: daylight-saving changes', () => {
  it('keeps 09:00 local across the spring change (Toronto, 14 March 2027)', () => {
    const fri = computeSlots(rules(), [], new Date('2027-03-12T05:00:00Z'), { to: new Date('2027-03-12T23:59:00Z') });
    const mon = computeSlots(rules(), [], new Date('2027-03-15T05:00:00Z'), { to: new Date('2027-03-15T23:59:00Z') });
    expect(iso(fri[0].startsAt)).toBe('2027-03-12T14:00:00.000Z'); // EST
    expect(iso(mon[0].startsAt)).toBe('2027-03-15T13:00:00.000Z'); // EDT, an hour earlier in UTC
    expect(mon).toHaveLength(16);
  });

  it('a working Sunday on the change day itself: 09:00 to 17:00 EDT, 16 slots, none shifted', () => {
    const sun = computeSlots(rules({ workingDays: [0] }), [], new Date('2027-03-14T00:00:00Z'), { to: new Date('2027-03-14T23:59:00Z') });
    expect(sun).toHaveLength(16);
    expect(iso(sun[0].startsAt)).toBe('2027-03-14T13:00:00.000Z');
    expect(iso(sun[15].endsAt)).toBe('2027-03-14T21:00:00.000Z');
  });

  it('keeps 09:00 local across the autumn change (Toronto, 1 November 2026)', () => {
    const fri = computeSlots(rules(), [], new Date('2026-10-30T05:00:00Z'), { to: new Date('2026-10-30T23:59:00Z') });
    const mon = computeSlots(rules(), [], new Date('2026-11-02T05:00:00Z'), { to: new Date('2026-11-02T23:59:00Z') });
    expect(iso(fri[0].startsAt)).toBe('2026-10-30T13:00:00.000Z'); // EDT
    expect(iso(mon[0].startsAt)).toBe('2026-11-02T14:00:00.000Z'); // EST
  });

  it('a working Sunday on the autumn change day: 09:00 EST, 16 slots', () => {
    const sun = computeSlots(rules({ workingDays: [0] }), [], new Date('2026-11-01T00:00:00Z'), { to: new Date('2026-11-01T23:59:00Z') });
    expect(sun).toHaveLength(16);
    expect(iso(sun[0].startsAt)).toBe('2026-11-01T14:00:00.000Z');
  });

  it('southern hemisphere: Sydney moves the other way in October', () => {
    const sat = computeSlots(rules({ timezone: 'Australia/Sydney', workingDays: [1, 6] }), [], new Date('2026-10-02T12:00:00Z'), { to: new Date('2026-10-03T12:00:00Z') });
    const mon = computeSlots(rules({ timezone: 'Australia/Sydney' }), [], new Date('2026-10-04T14:00:00Z'), { to: new Date('2026-10-05T14:00:00Z') });
    expect(iso(sat[0].startsAt)).toBe('2026-10-02T23:00:00.000Z'); // Saturday 3 Oct 09:00 AEST (+10)
    expect(iso(mon[0].startsAt)).toBe('2026-10-04T22:00:00.000Z'); // Monday 5 Oct 09:00 AEDT (+11)
  });
});

describe('computeSlots: busy time and buffers', () => {
  const day = new Date('2026-12-09T05:00:00Z');
  const to = new Date('2026-12-09T23:00:00Z');
  const busy = [{ start: new Date('2026-12-09T15:00:00Z'), end: new Date('2026-12-09T15:30:00Z') }]; // 10:00-10:30 EST
  const starts = (r: AvailabilityRules, b = busy) => computeSlots(r, b, day, { to }).map((s) => iso(s.startsAt).slice(11, 16));

  it('a meeting removes its own slot (no buffer): the slots next to it stay free', () => {
    const list = starts(rules());
    expect(list).not.toContain('15:00');
    expect(list).toContain('14:30');
    expect(list).toContain('15:30');
  });

  it('a 15 minute buffer removes the slot before and the slot after as well', () => {
    const list = starts(rules({ bufferMinutes: 15 }));
    expect(list).not.toContain('14:30');
    expect(list).not.toContain('15:00');
    expect(list).not.toContain('15:30');
    expect(list).toContain('14:00');
    expect(list).toContain('16:00');
  });

  it('a busy period that only overlaps part of a slot still removes it', () => {
    const list = starts(rules(), [{ start: new Date('2026-12-09T15:10:00Z'), end: new Date('2026-12-09T15:20:00Z') }]);
    expect(list).not.toContain('15:00');
  });

  it('a busy day leaves nothing, and busy time on another day changes nothing', () => {
    expect(starts(rules(), [{ start: new Date('2026-12-09T00:00:00Z'), end: new Date('2026-12-10T00:00:00Z') }])).toHaveLength(0);
    expect(starts(rules(), [{ start: new Date('2026-12-11T15:00:00Z'), end: new Date('2026-12-11T16:00:00Z') }])).toHaveLength(16);
  });

  it('buffers apply across the day boundary of the working hours (a meeting just after 17:00 blocks the last slot)', () => {
    const list = starts(rules({ bufferMinutes: 15 }), [{ start: new Date('2026-12-09T22:00:00Z'), end: new Date('2026-12-09T22:30:00Z') }]);
    expect(list).not.toContain('21:30');
    expect(list).toContain('21:00');
  });
});

describe('pickOffers', () => {
  const slots = computeSlots(rules(), [], new Date('2026-12-09T05:00:00Z'), { to: new Date('2026-12-16T05:00:00Z') });

  it('offers three times on three different days, morning then afternoon, earliest first', () => {
    const offers = pickOffers(slots, { leadTimeZone: 'America/Toronto' });
    expect(offers).toHaveLength(3);
    const days = offers.map((o) => iso(o.startsAt).slice(0, 10));
    expect(new Set(days).size).toBe(3);
    expect(offers.map((o) => o.startsAt.getTime())).toEqual([...offers.map((o) => o.startsAt.getTime())].sort((a, b) => a - b));
    expect(iso(offers[0].startsAt)).toBe('2026-12-09T14:00:00.000Z'); // morning, 09:00 EST
    expect(iso(offers[1].startsAt)).toBe('2026-12-10T17:00:00.000Z'); // afternoon, 12:00 EST on the next day
  });

  it('never offers a time in the lead\'s night: a lead in India gets nothing from a Toronto 9 to 5 day', () => {
    expect(pickOffers(slots, { leadTimeZone: 'Asia/Kolkata' })).toHaveLength(0);
  });

  it('a lead in London sees only times before 19:00 there', () => {
    const offers = pickOffers(slots, { leadTimeZone: 'Europe/London' });
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) {
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', hour12: false }).format(o.startsAt));
      expect(hour).toBeLessThan(19);
      expect(hour).toBeGreaterThanOrEqual(8);
    }
  });

  it('does not offer a time again that was offered before, and fills up from one day when few days are free', () => {
    const first = pickOffers(slots, { leadTimeZone: 'America/Toronto' });
    const second = pickOffers(slots, { leadTimeZone: 'America/Toronto', exclude: first.map((s) => s.startsAt) });
    const taken = new Set(first.map((s) => s.startsAt.getTime()));
    for (const s of second) expect(taken.has(s.startsAt.getTime())).toBe(false);
    const oneDay = computeSlots(rules(), [], new Date('2026-12-09T05:00:00Z'), { to: new Date('2026-12-09T23:00:00Z') });
    const several = pickOffers(oneDay, { leadTimeZone: 'America/Toronto' });
    expect(several).toHaveLength(3);
    for (let i = 1; i < several.length; i++) expect(several[i].startsAt.getTime() - several[i - 1].startsAt.getTime()).toBeGreaterThanOrEqual(2 * 3_600_000);
  });

  it('returns fewer when fewer exist and nothing when there are no slots', () => {
    expect(pickOffers([], { leadTimeZone: 'UTC' })).toEqual([]);
    expect(pickOffers(slots.slice(0, 1), { leadTimeZone: 'America/Toronto' })).toHaveLength(1);
  });
});

describe('writing a time for a person', () => {
  it('shows the lead\'s own local time and zone name', () => {
    const t = new Date('2026-12-10T19:00:00Z');
    expect(formatSlot(t, 'America/Toronto')).toBe('Thursday, December 10, 2:00 pm');
    expect(formatSlot(t, 'Europe/London')).toBe('Thursday, December 10, 7:00 pm');
    expect(zoneLabel(t, 'America/Toronto')).toBe('EST');
    expect(formatSlot(t, 'Nope/Nope')).toContain('7:00 pm'); // falls back to UTC
  });
});

describe('repeating calendar events', () => {
  const base = { isAllDay: false, eventType: 'MEETING', timezone: 'America/Toronto', recurrenceEndDate: null as Date | null };
  const from = new Date('2027-03-01T00:00:00Z');
  const to = new Date('2027-03-31T00:00:00Z');

  it('a weekly 10:00 meeting stays at 10:00 local after the clocks change (UTC time moves)', () => {
    const list = occurrences({ ...base, recurrence: 'WEEKLY', startTime: new Date('2027-03-04T15:00:00Z'), endTime: new Date('2027-03-04T16:00:00Z') }, from, to);
    expect(list.map((o) => iso(o.start))).toEqual([
      '2027-03-04T15:00:00.000Z',
      '2027-03-11T15:00:00.000Z',
      '2027-03-18T14:00:00.000Z', // after 14 March: EDT
      '2027-03-25T14:00:00.000Z',
    ]);
    expect(list[2].end.getTime() - list[2].start.getTime()).toBe(3_600_000);
  });

  it('stops at the end date, ignores a single event outside the window, and a holiday-style all-day event does not block', () => {
    const list = occurrences({ ...base, recurrence: 'DAILY', startTime: new Date('2027-03-01T15:00:00Z'), endTime: new Date('2027-03-01T16:00:00Z'), recurrenceEndDate: new Date('2027-03-03T23:00:00Z') }, from, to);
    expect(list).toHaveLength(3);
    expect(occurrences({ ...base, recurrence: 'NONE', startTime: new Date('2027-05-01T15:00:00Z'), endTime: new Date('2027-05-01T16:00:00Z') }, from, to)).toEqual([]);
    expect(occurrences({ ...base, eventType: 'OTHER', isAllDay: true, recurrence: 'NONE', startTime: new Date('2027-03-10T05:00:00Z'), endTime: new Date('2027-03-11T05:00:00Z') }, from, to)).toEqual([]);
    expect(occurrences({ ...base, eventType: 'OUT_OF_OFFICE', isAllDay: true, recurrence: 'NONE', startTime: new Date('2027-03-10T05:00:00Z'), endTime: new Date('2027-03-11T05:00:00Z') }, from, to)).toHaveLength(1);
  });

  it('a monthly event on the 31st has no occurrence in a short month', () => {
    const list = occurrences({ ...base, recurrence: 'MONTHLY', startTime: new Date('2027-01-31T15:00:00Z'), endTime: new Date('2027-01-31T16:00:00Z') }, new Date('2027-01-01T00:00:00Z'), new Date('2027-04-30T00:00:00Z'));
    expect(list.map((o) => iso(o.start).slice(0, 10))).toEqual(['2027-01-31', '2027-03-31']);
  });
});

describe('availability settings', () => {
  it('accepts a sensible update and rejects bad values', () => {
    const ok = availabilityUpdateSchema.safeParse({ enabled: true, timezone: 'America/Toronto', workingDays: [1, 2, 3], startTime: '08:30', endTime: '16:00', meetingMinutes: 15, bufferMinutes: 10, minNoticeHours: 2, maxDaysAhead: 21, meetingTitle: ' Intro call ' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.meetingTitle).toBe('Intro call');
    for (const bad of [{ timezone: 'Mars/Base' }, { startTime: '9:00' }, { workingDays: [] }, { workingDays: [7] }, { meetingMinutes: 5 }, { bufferMinutes: -1 }, { maxDaysAhead: 0 }, { maxDaysAhead: 90 }, { meetingTitle: '   ' }, { tenantId: 'x' }, { bookingToken: 'abc' }]) {
      expect(availabilityUpdateSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('a link token has a fixed shape (junk never reaches a query)', () => {
    expect(looksLikeToken('A'.repeat(32))).toBe(true);
    for (const bad of ['', 'short', 'A'.repeat(33), `${'A'.repeat(31)}!`, `${'A'.repeat(31)}'`, 42, null, undefined, { $ne: 1 }]) expect(looksLikeToken(bad)).toBe(false);
  });

  it('a lead reference is signed for its tenant and availability and cannot be moved to another', () => {
    const lead = '11111111-2222-3333-4444-555555555555';
    const ref = makeLeadRef('tenant-a', 'avail-1', lead);
    expect(readLeadRef(ref, 'tenant-a', 'avail-1')).toBe(lead);
    expect(readLeadRef(ref, 'tenant-b', 'avail-1')).toBeNull();
    expect(readLeadRef(ref, 'tenant-a', 'avail-2')).toBeNull();
    const [payload] = ref.split('.');
    expect(readLeadRef(`${payload}.AAAAAAAAAAAAAAAAAAAAAA`, 'tenant-a', 'avail-1')).toBeNull();
    const other = Buffer.from('99999999-2222-3333-4444-555555555555').toString('base64url');
    expect(readLeadRef(`${other}.${ref.split('.')[1]}`, 'tenant-a', 'avail-1')).toBeNull();
    for (const bad of ['', 'nodot', '.', 'a.b', 'x'.repeat(500), null, 5]) expect(readLeadRef(bad, 'tenant-a', 'avail-1')).toBeNull();
  });
});
