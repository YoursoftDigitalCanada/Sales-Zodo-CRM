/**
 * AI Sales Rep Phase 4 A3: booking against a real database: the free-slot check inside the owner's lock, the database
 * exclusion constraint (with the lock deliberately bypassed), many people booking the same time at once, buffers,
 * reschedule and cancel, and what a booking does to the lead, the enrollment and the timeline.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;

d('booking with double-booking protection (P4 A3)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const booking = require('../../src/modules/ai-rep/booking/booking.service');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const owners: SeededOwner[] = [];
  const NOW = new Date('2026-12-09T05:00:00Z'); // Wednesday 00:00 in Toronto
  const T = (hhmm: string, day = '2026-12-10') => new Date(`${day}T${hhmm}:00Z`); // Thursday, EST = UTC-5
  const guest = (n: number) => ({ name: `Guest ${n}`, email: `g${n}@x-qa.invalid` });
  afterAll(async () => {
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  async function make(over: Record<string, unknown> = {}) {
    const o = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(o);
    await avail.updateAvailability(o.tenantId, o.userId, { enabled: true, bufferMinutes: 0, ...over });
    return o;
  }
  const book = (o: SeededOwner, startsAt: Date, n = 1, extra: Record<string, unknown> = {}) =>
    booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt, guest: guest(n), source: 'LINK', now: NOW, ...extra });

  it('books a free slot: a meeting row and a calendar event for the owner, in the owner\'s working hours', async () => {
    const o = await make();
    const r = await book(o, T('15:00')); // 10:00 EST
    expect(r.status).toBe('booked');
    expect(r.meeting).toMatchObject({ status: 'BOOKED', source: 'LINK', guestName: 'Guest 1', guestEmail: 'g1@x-qa.invalid', channel: 'EMAIL' });
    expect(r.meeting.endsAt.getTime() - r.meeting.startsAt.getTime()).toBe(30 * 60_000);
    expect(r.meeting.manageToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const ev = await prisma.calendarEvent.findFirst({ where: { id: r.meeting.calendarEventId, tenantId: o.tenantId } });
    expect(ev).toMatchObject({ eventType: 'MEETING', status: 'SCHEDULED', createdById: o.employeeId, startTime: r.meeting.startsAt });
  });

  it('refuses times that are not slots: outside the hours, off the grid, in the past, inside the notice, on a day off', async () => {
    const o = await make({ minNoticeHours: 4 });
    for (const bad of [T('13:00'), T('22:30'), T('15:10'), new Date('2026-12-09T06:00:00Z'), new Date('2026-12-09T08:00:00Z'), new Date('2026-12-12T15:00:00Z'), new Date('2027-03-01T15:00:00Z'), new Date('nope')]) {
      const r = await book(o, bad);
      expect(['taken', 'refused']).toContain(r.status);
      expect(r.status === 'booked').toBe(false);
    }
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId } })).toBe(0);
  });

  it('a taken slot returns "taken" with up to three other options, none of them the taken time', async () => {
    const o = await make();
    expect((await book(o, T('15:00'))).status).toBe('booked');
    const second = await book(o, T('15:00'), 2);
    expect(second.status).toBe('taken');
    expect(second.alternatives.length).toBe(3);
    for (const a of second.alternatives) expect(a.startsAt.getTime()).not.toBe(T('15:00').getTime());
    // The offered alternatives can really be booked.
    expect((await book(o, second.alternatives[0].startsAt, 3)).status).toBe('booked');
  });

  it('overlapping times are taken too, buffers are kept, and the next free time is booked', async () => {
    const o = await make({ bufferMinutes: 15 });
    expect((await book(o, T('15:00'))).status).toBe('booked'); // 10:00-10:30
    for (const t of ['14:30', '15:30']) expect((await book(o, T(t), 2)).status).toBe('taken'); // inside the buffer
    expect((await book(o, T('16:00'), 3)).status).toBe('booked'); // 11:00
  });

  it('twenty people booking the same time at once: exactly one gets it, the others are told it is taken', async () => {
    const o = await make();
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => book(o, T('16:00'), i)));
    expect(results.filter((r) => r.status === 'booked')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'taken')).toHaveLength(19);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId, status: 'BOOKED' } })).toBe(1);
    expect(await prisma.calendarEvent.count({ where: { tenantId: o.tenantId, status: 'SCHEDULED' } })).toBe(1);
  });

  it('many people booking overlapping and repeated times at once: whoever wins, nothing overlaps and the buffer is kept', async () => {
    const o = await make({ bufferMinutes: 15 });
    const slots = ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
    const mixed = [...slots, ...slots, '14:30', '15:30'];
    const results = await Promise.all(mixed.map((t, i) => book(o, T(t), i)));
    const booked = results.filter((r) => r.status === 'booked');
    expect(booked.length).toBeGreaterThanOrEqual(5); // the half-hour times can displace hourly ones, but never fewer than five fit
    expect(booked.length).toBeLessThanOrEqual(8);
    expect(results.filter((r) => r.status !== 'booked').every((r) => r.status === 'taken')).toBe(true);
    const rows = await prisma.aiRepMeeting.findMany({ where: { tenantId: o.tenantId, status: 'BOOKED' }, orderBy: { startsAt: 'asc' } });
    expect(rows).toHaveLength(booked.length);
    for (let i = 1; i < rows.length; i++) expect(rows[i].startsAt.getTime()).toBeGreaterThanOrEqual(rows[i - 1].endsAt.getTime() + 15 * 60_000);
  });

  it('many people booking different times at once all succeed', async () => {
    const o = await make({ bufferMinutes: 15 });
    const results = await Promise.all(['14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'].map((t, i) => book(o, T(t), i)));
    expect(results.every((r) => r.status === 'booked')).toBe(true);
  });

  it('two owners can take the same time; two tenants too', async () => {
    const a = await make();
    const b = await make();
    expect((await book(a, T('15:00'))).status).toBe('booked');
    expect((await book(b, T('15:00'))).status).toBe('booked');
  });

  describe('the database refuses an overlap by itself (the lock is bypassed here)', () => {
    const row = (o: SeededOwner, start: string, end: string, over: Record<string, unknown> = {}) =>
      prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(start), endsAt: new Date(end), source: 'LINK', guestName: 'G', manageToken: `t-${Math.random()}-${Math.random()}`, ...over } });

    it('rejects two BOOKED meetings of one owner that overlap, even partly, or are the same', async () => {
      const o = await make();
      await row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z');
      await expect(row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z')).rejects.toThrow(/ai_rep_meeting_no_overlap|exclusion/);
      await expect(row(o, '2026-12-10T15:20:00Z', '2026-12-10T15:50:00Z')).rejects.toThrow(/ai_rep_meeting_no_overlap|exclusion/);
      await expect(row(o, '2026-12-10T14:50:00Z', '2026-12-10T15:10:00Z')).rejects.toThrow(/ai_rep_meeting_no_overlap|exclusion/);
      await expect(row(o, '2026-12-10T14:00:00Z', '2026-12-10T17:00:00Z')).rejects.toThrow(/ai_rep_meeting_no_overlap|exclusion/);
    });
    it('allows back-to-back meetings, a cancelled one on the same time, and the same time for another owner', async () => {
      const o = await make();
      const other = await make();
      await row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z');
      await row(o, '2026-12-10T15:30:00Z', '2026-12-10T16:00:00Z');
      await row(o, '2026-12-10T14:30:00Z', '2026-12-10T15:00:00Z');
      await row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z', { status: 'CANCELLED' });
      await row(other, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z');
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId } })).toBe(4);
    });
    it('a cancelled meeting frees its time in the database as well', async () => {
      const o = await make();
      const first = await row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z');
      await prisma.aiRepMeeting.update({ where: { id: first.id }, data: { status: 'CANCELLED' } });
      await row(o, '2026-12-10T15:10:00Z', '2026-12-10T15:40:00Z');
      await expect(prisma.aiRepMeeting.update({ where: { id: first.id }, data: { status: 'BOOKED' } })).rejects.toThrow(/exclusion|ai_rep_meeting_no_overlap/);
    });
    it('the service answers "taken" (not an error) when only the constraint catches the overlap', async () => {
      const o = await make();
      // A meeting row that the free-slot read cannot see through the calendar (no event) but the constraint still knows.
      await row(o, '2026-12-10T15:00:00Z', '2026-12-10T15:30:00Z');
      const r = await book(o, T('15:00'), 2);
      expect(r.status).toBe('taken');
    });
  });

  describe('the guest and abuse limits', () => {
    it('one email may hold at most three upcoming meetings with an owner (by link)', async () => {
      const o = await make();
      for (const t of ['14:00', '15:00', '16:00']) expect((await book(o, T(t), 1)).status).toBe('booked');
      const fourth = await book(o, T('17:00'), 1);
      expect(fourth.status).toBe('refused');
      expect(fourth.reason).toMatch(/upcoming meetings/);
      expect((await book(o, T('17:00'), 2)).status).toBe('booked'); // someone else is fine
    });
    it('a booking needs the switch: a disabled availability refuses a link booking, an owner booking still works', async () => {
      const o = await make({ enabled: false });
      expect((await book(o, T('15:00'))).status).toBe('refused');
      expect((await book(o, T('15:00'), 1, { source: 'OWNER' })).status).toBe('booked');
    });
    it('text is cleaned: control characters, long names and notes are cut', async () => {
      const o = await make();
      const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: T('15:00'), guest: { name: `Ann\u0000 \n ${'x'.repeat(300)}`, email: ' ANN@X-QA.INVALID ', note: `${'n'.repeat(2000)}` }, source: 'LINK', now: NOW });
      expect(r.status).toBe('booked');
      expect(r.meeting.guestName.length).toBeLessThanOrEqual(120);
      expect(r.meeting.guestName).not.toContain('\n');
      expect(r.meeting.guestName.includes(String.fromCharCode(0))).toBe(false);
      expect(r.meeting.guestEmail).toBe('ann@x-qa.invalid');
      expect(r.meeting.note.length).toBe(1000);
    });
  });

  describe('a lead: status, enrollment, timeline, notification', () => {
    async function seedLead(o: SeededOwner, status = 'CONTACTED') {
      const lead = await prisma.lead.create({ data: { tenantId: o.tenantId, firstName: 'Ada', lastName: 'Lovelace', email: 'ada@acme-qa.invalid', status, timezone: 'Europe/London' } });
      const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId: o.tenantId, leadId: lead.id, ownerUserId: o.userId, ownerEmployeeId: o.employeeId, status: 'ACTIVE', nextActionAt: new Date('2026-12-20T00:00:00Z'), offeredSlots: [{ startsAt: '2026-12-10T15:00:00.000Z' }], bookingAttempts: 1 } });
      return { lead, enrollment };
    }
    it('links the meeting to the lead, makes the lead QUALIFIED and HOT, completes the enrollment with MEETING_BOOKED, logs it and tells the owner', async () => {
      const o = await make();
      const { lead, enrollment } = await seedLead(o);
      const r = await book(o, T('15:00'), 1, { leadId: lead.id });
      expect(r.status).toBe('booked');
      expect(r.meeting).toMatchObject({ leadId: lead.id });
      expect((await prisma.lead.findUnique({ where: { id: lead.id } }))).toMatchObject({ status: 'QUALIFIED', temperature: 'HOT' });
      expect(await prisma.aiRepEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ status: 'COMPLETED', outcome: 'MEETING_BOOKED', nextActionAt: null, offeredSlots: null, bookingAttempts: 0 });
      expect((await prisma.aiRepMeeting.findUnique({ where: { id: r.meeting.id } })).enrollmentId).toBe(enrollment.id);
      const ev = await prisma.aiRepEvent.findFirst({ where: { tenantId: o.tenantId, type: 'MEETING_BOOKED' } });
      expect(ev.summary).toMatch(/Meeting booked with Guest 1/);
      expect(await prisma.leadActivity.count({ where: { leadId: lead.id, type: 'AI_REP' } })).toBeGreaterThan(0);
      expect(await prisma.notification.count({ where: { tenantId: o.tenantId, userId: o.userId } })).toBe(1);
      expect((await prisma.calendarEvent.findFirst({ where: { tenantId: o.tenantId } })).leadId).toBe(lead.id);
    });
    it('does not downgrade a lead that is further along, and does not restart a stopped enrollment', async () => {
      const o = await make();
      const { lead, enrollment } = await seedLead(o, 'NEGOTIATION');
      await prisma.aiRepEnrollment.update({ where: { id: enrollment.id }, data: { status: 'STOPPED', outcome: 'OPTED_OUT' } });
      await book(o, T('15:00'), 1, { leadId: lead.id });
      expect((await prisma.lead.findUnique({ where: { id: lead.id } })).status).toBe('NEGOTIATION');
      expect(await prisma.aiRepEnrollment.findUnique({ where: { id: enrollment.id } })).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
    });
    it('a lead of another tenant is refused and nothing is booked', async () => {
      const a = await make();
      const b = await make();
      const foreign = await prisma.lead.create({ data: { tenantId: b.tenantId, firstName: 'F', lastName: 'L' } });
      const r = await book(a, T('15:00'), 1, { leadId: foreign.id });
      expect(r.status).toBe('refused');
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: a.tenantId } })).toBe(0);
    });
  });

  describe('reschedule and cancel', () => {
    it('moves a meeting to a free time, keeps its token, moves its calendar event, and the old time is free again', async () => {
      const o = await make();
      const r = await book(o, T('15:00'));
      const moved = await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: T('17:00'), by: 'GUEST', now: NOW });
      expect(moved.status).toBe('moved');
      expect(moved.meeting).toMatchObject({ manageToken: r.meeting.manageToken, rescheduledCount: 1, confirmedAt: null, reminder24SentAt: null });
      expect(moved.meeting.startsAt).toEqual(T('17:00'));
      expect((await prisma.calendarEvent.findUnique({ where: { id: r.meeting.calendarEventId } })).startTime).toEqual(T('17:00'));
      expect((await book(o, T('15:00'), 2)).status).toBe('booked');
    });
    it('can move to a time that overlaps its own old time, but not onto someone else\'s', async () => {
      const o = await make();
      const mine = await book(o, T('15:00'), 1);
      await book(o, T('16:00'), 2);
      expect((await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: mine.meeting.id, startsAt: T('15:30'), by: 'GUEST', now: NOW })).status).toBe('moved');
      const clash = await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: mine.meeting.id, startsAt: T('16:00'), by: 'GUEST', now: NOW });
      expect(clash.status).toBe('taken');
      expect(clash.alternatives.length).toBeGreaterThan(0);
      expect((await prisma.aiRepMeeting.findUnique({ where: { id: mine.meeting.id } })).startsAt).toEqual(T('15:30'));
    });
    it('two meetings moved onto the same time at once: one wins', async () => {
      const o = await make();
      const a = await book(o, T('15:00'), 1);
      const b = await book(o, T('16:00'), 2);
      const [x, y] = await Promise.all([a, b].map((m) => booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: m.meeting.id, startsAt: T('19:00'), by: 'GUEST', now: NOW })));
      expect([x.status, y.status].sort()).toEqual(['moved', 'taken']);
    });
    it('refuses to move another tenant\'s meeting, a cancelled one, one that has started, and more than five moves by a guest', async () => {
      const o = await make();
      const other = await make();
      const r = await book(o, T('15:00'));
      expect((await booking.rescheduleMeeting({ tenantId: other.tenantId, meetingId: r.meeting.id, startsAt: T('17:00'), by: 'OWNER', now: NOW })).status).toBe('refused');
      expect((await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: T('17:00'), by: 'GUEST', now: T('15:05') })).status).toBe('refused');
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { rescheduledCount: 5 } });
      expect((await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: T('17:00'), by: 'GUEST', now: NOW })).status).toBe('refused');
      expect((await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: T('17:00'), by: 'OWNER', now: NOW })).status).toBe('moved');
      await booking.cancelMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, by: 'OWNER' });
      expect((await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: T('18:00'), by: 'OWNER', now: NOW })).status).toBe('refused');
    });
    it('cancel frees the time, cancels the calendar event, is safe to repeat, and is scoped to the tenant', async () => {
      const o = await make();
      const other = await make();
      const r = await book(o, T('15:00'));
      expect((await booking.cancelMeeting({ tenantId: other.tenantId, meetingId: r.meeting.id, by: 'OWNER' })).status).toBe('refused');
      const c = await booking.cancelMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, by: 'GUEST' });
      expect(c).toMatchObject({ status: 'cancelled', changed: true });
      expect(c.meeting).toMatchObject({ status: 'CANCELLED', cancelledBy: 'GUEST' });
      expect((await prisma.calendarEvent.findUnique({ where: { id: r.meeting.calendarEventId } })).status).toBe('CANCELLED');
      expect((await booking.cancelMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, by: 'GUEST' })).changed).toBe(false);
      expect((await book(o, T('15:00'), 2)).status).toBe('booked');
    });
  });

  it('listing is scoped by tenant, owner and range', async () => {
    const o = await make();
    const other = await make();
    await book(o, T('15:00'));
    await book(other, T('15:00'));
    const list = await booking.listMeetings({ tenantId: o.tenantId, from: NOW });
    expect(list).toHaveLength(1);
    expect(list[0].tenantId).toBe(o.tenantId);
    expect(await booking.listMeetings({ tenantId: o.tenantId, to: NOW })).toHaveLength(0);
    expect(await booking.findByManageToken(list[0].manageToken)).toMatchObject({ id: list[0].id });
    for (const bad of ['', 'x', undefined, { a: 1 }, "' OR 1=1"]) expect(await booking.findByManageToken(bad)).toBeNull();
  });
});
