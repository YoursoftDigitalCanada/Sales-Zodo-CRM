/**
 * AI Sales Rep Phase 4 A2: availability settings and free slots against a real database: the default row (off, own token),
 * saving, the token, tenant isolation, and busy time from calendar events (own, attended, repeating, cancelled, tasks) and
 * booked meetings. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;

d('availability and free slots (P4 A2)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const { getFreeSlots } = require('../../src/modules/ai-rep/booking/slots.service');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const owners: SeededOwner[] = [];
  const NOW = new Date('2026-12-09T05:00:00Z'); // Wednesday, early morning in Toronto
  const DAY_END = new Date('2026-12-09T23:00:00Z');
  afterAll(async () => {
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  const make = async (timezone = 'America/Toronto') => {
    const o = await seedOwner(prisma, { timezone });
    owners.push(o);
    return o;
  };
  const event = (o: SeededOwner, over: Record<string, unknown>) =>
    prisma.calendarEvent.create({ data: { tenantId: o.tenantId, title: 'x', eventType: 'MEETING', createdById: o.employeeId, timezone: 'America/Toronto', startTime: new Date('2026-12-09T15:00:00Z'), endTime: new Date('2026-12-09T16:00:00Z'), ...over } });
  const starts = async (o: SeededOwner) => (await getFreeSlots({ tenantId: o.tenantId, userId: o.userId, now: NOW, to: DAY_END })).slots.map((s: any) => s.startsAt.toISOString().slice(11, 16));

  it('creates the row switched off, in the tenant timezone, with a link token of the right shape; the same row comes back', async () => {
    const o = await make('Europe/London');
    const row = await avail.getAvailability(o.tenantId, o.userId);
    expect(row).toMatchObject({ enabled: false, timezone: 'Europe/London', meetingMinutes: 30, bufferMinutes: 15, minNoticeHours: 4, maxDaysAhead: 14, startTime: '09:00', endTime: '17:00' });
    expect(row.workingDays).toEqual([1, 2, 3, 4, 5]);
    expect(avail.looksLikeToken(row.bookingToken)).toBe(true);
    expect((await avail.getAvailability(o.tenantId, o.userId)).id).toBe(row.id);
  });

  it('a disabled row is not found by its token; an enabled one is; a new token ends the old link', async () => {
    const o = await make();
    const row = await avail.getAvailability(o.tenantId, o.userId);
    expect(await avail.findByToken(row.bookingToken)).toBeNull();
    await avail.updateAvailability(o.tenantId, o.userId, { enabled: true });
    expect((await avail.findByToken(row.bookingToken)).id).toBe(row.id);
    const fresh = await avail.regenerateToken(o.tenantId, o.userId);
    expect(fresh.bookingToken).not.toBe(row.bookingToken);
    expect(await avail.findByToken(row.bookingToken)).toBeNull();
    expect((await avail.findByToken(fresh.bookingToken)).id).toBe(row.id);
    for (const junk of ['', 'x', "' OR 1=1 --", { bookingToken: { not: '' } }, undefined]) expect(await avail.findByToken(junk)).toBeNull();
  });

  it('saves a change, keeps the rest, sorts the days, and rejects a bad one without saving anything', async () => {
    const o = await make();
    await avail.updateAvailability(o.tenantId, o.userId, { workingDays: [3, 1, 2], meetingMinutes: 15, startTime: '08:00' });
    const row = await avail.getAvailability(o.tenantId, o.userId);
    expect(row).toMatchObject({ meetingMinutes: 15, startTime: '08:00', endTime: '17:00', bufferMinutes: 15 });
    expect(row.workingDays).toEqual([1, 2, 3]);
    await expect(avail.updateAvailability(o.tenantId, o.userId, { startTime: '18:00' })).rejects.toThrow(/earlier than endTime/);
    await expect(avail.updateAvailability(o.tenantId, o.userId, { endTime: '07:00' })).rejects.toThrow(/earlier than endTime/);
    await expect(avail.updateAvailability(o.tenantId, o.userId, { workingDays: [1, 1] })).rejects.toThrow(/repeat/);
    await expect(avail.updateAvailability(o.tenantId, o.userId, { meetingMinutes: 1 })).rejects.toThrow();
    expect(await avail.getAvailability(o.tenantId, o.userId)).toMatchObject({ meetingMinutes: 15, startTime: '08:00' });
  });

  it('each user has their own row and token; one tenant cannot read or change another\'s', async () => {
    const a = await make();
    const b = await make();
    const rowA = await avail.getAvailability(a.tenantId, a.userId);
    const rowB = await avail.getAvailability(b.tenantId, b.userId);
    expect(rowA.bookingToken).not.toBe(rowB.bookingToken);
    await avail.updateAvailability(a.tenantId, a.userId, { meetingMinutes: 45 });
    expect((await avail.getAvailability(b.tenantId, b.userId)).meetingMinutes).toBe(30);
    // The same user id under the other tenant is a different (new) row.
    const crossed = await avail.getAvailability(b.tenantId, a.userId);
    expect(crossed.id).not.toBe(rowA.id);
    expect(crossed.tenantId).toBe(b.tenantId);
  });

  it('free slots: the working day with no events is 09:00 to 17:00 in the owner\'s zone', async () => {
    const o = await make();
    await avail.updateAvailability(o.tenantId, o.userId, { bufferMinutes: 0 });
    const list = await starts(o);
    expect(list).toHaveLength(16);
    expect(list[0]).toBe('14:00');
  });

  it('free slots: own events, attended events and booked meetings block time; cancelled events, tasks, declined invitations and other people\'s events do not', async () => {
    const o = await make();
    const other = await make();
    await avail.updateAvailability(o.tenantId, o.userId, { bufferMinutes: 0 });
    await event(o, { startTime: new Date('2026-12-09T14:00:00Z'), endTime: new Date('2026-12-09T14:30:00Z') }); // own
    const attended = await event(o, { createdById: null, startTime: new Date('2026-12-09T15:00:00Z'), endTime: new Date('2026-12-09T15:30:00Z') });
    await prisma.calendarEventAttendee.create({ data: { tenantId: o.tenantId, eventId: attended.id, employeeId: o.employeeId, status: 'accepted' } });
    const declined = await event(o, { createdById: null, startTime: new Date('2026-12-09T16:00:00Z'), endTime: new Date('2026-12-09T16:30:00Z') });
    await prisma.calendarEventAttendee.create({ data: { tenantId: o.tenantId, eventId: declined.id, employeeId: o.employeeId, status: 'declined' } });
    await event(o, { status: 'CANCELLED', startTime: new Date('2026-12-09T17:00:00Z'), endTime: new Date('2026-12-09T17:30:00Z') });
    await event(o, { eventType: 'TASK', startTime: new Date('2026-12-09T18:00:00Z'), endTime: new Date('2026-12-09T18:30:00Z') });
    await event(other, { startTime: new Date('2026-12-09T19:00:00Z'), endTime: new Date('2026-12-09T19:30:00Z') });
    await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date('2026-12-09T20:00:00Z'), endsAt: new Date('2026-12-09T20:30:00Z'), source: 'LINK', guestName: 'G', manageToken: `m-${Math.random()}` } });
    await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date('2026-12-09T21:00:00Z'), endsAt: new Date('2026-12-09T21:30:00Z'), source: 'LINK', status: 'CANCELLED', guestName: 'G', manageToken: `m-${Math.random()}` } });
    const list = await starts(o);
    for (const blocked of ['14:00', '15:00', '20:00']) expect(list).not.toContain(blocked);
    for (const free of ['14:30', '16:00', '17:00', '18:00', '19:00', '21:00']) expect(list).toContain(free);
    expect(list).toHaveLength(13);
    expect(await starts(other)).not.toContain('19:00');
  });

  it('free slots: a repeating event blocks its later days; excluding a meeting frees its own time', async () => {
    const o = await make();
    await avail.updateAvailability(o.tenantId, o.userId, { bufferMinutes: 0 });
    await event(o, { recurrence: 'WEEKLY', startTime: new Date('2026-12-02T15:00:00Z'), endTime: new Date('2026-12-02T16:00:00Z') }); // Wednesdays 10:00 EST
    expect(await starts(o)).not.toContain('15:00');
    expect(await starts(o)).not.toContain('15:30');
    const m = await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date('2026-12-09T18:00:00Z'), endsAt: new Date('2026-12-09T18:30:00Z'), source: 'LINK', guestName: 'G', manageToken: `m-${Math.random()}` } });
    expect(await starts(o)).not.toContain('18:00');
    const freed = await getFreeSlots({ tenantId: o.tenantId, userId: o.userId, now: NOW, to: DAY_END, excludeMeetingId: m.id });
    expect(freed.slots.map((s: any) => s.startsAt.toISOString().slice(11, 16))).toContain('18:00');
  });
});
