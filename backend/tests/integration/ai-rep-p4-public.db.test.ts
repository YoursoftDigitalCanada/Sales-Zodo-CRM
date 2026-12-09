/**
 * AI Sales Rep Phase 4 A3: the public booking page over HTTP against a real database: nothing leaks, bad links all look
 * the same, input is validated, the same time booked twice at once over HTTP, manage links (move, cancel, .ics), the lead
 * reference, and the rate limits. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;

d('public booking page (P4 A3)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const owners: SeededOwner[] = [];
  const servers: any[] = [];
  let base = '';
  let limitedBase = '';

  const listen = async (router: any) => {
    const app = express();
    app.use(express.json({ limit: '50kb' }));
    app.use('/api/v1/public/booking', router);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
    const server: any = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/public/booking`;
  };
  beforeAll(async () => {
    base = await listen(createBookingPublicRouter({ read: 10_000, write: 10_000, miss: 10_000 }));
    limitedBase = await listen(createBookingPublicRouter({ read: 5, write: 3, miss: 4 }));
  });
  afterAll(async () => {
    for (const s of servers) await new Promise((r) => s.close(r));
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });

  async function http(root: string, method: string, path: string, body?: unknown) {
    const res = await fetch(`${root}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers, text };
  }
  async function make(over: Record<string, unknown> = {}) {
    const o = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(o);
    const row = await avail.updateAvailability(o.tenantId, o.userId, { enabled: true, ...over });
    return { o, token: row.bookingToken as string, row };
  }
  const firstSlots = async (token: string, n = 1) => (await http(base, 'GET', `/${token}/slots`)).body.data.slots.slice(0, n);
  const person = (n: number, extra: Record<string, unknown> = {}) => ({ name: `Guest ${n}`, email: `guest${n}@x-qa.invalid`, ...extra });

  it('the page shows only names and the meeting length: no id, email or other business data', async () => {
    const { o, token } = await make({ meetingTitle: 'Intro call' });
    const tenant = await prisma.tenant.findUnique({ where: { id: o.tenantId } });
    const r = await http(base, 'GET', `/${token}`);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-robots-tag')).toBe('noindex');
    expect(Object.keys(r.body.data).sort()).toEqual(['businessName', 'hostName', 'meetingMinutes', 'timezone', 'title']);
    expect(r.body.data).toMatchObject({ businessName: tenant.name, hostName: 'Sam', title: 'Intro call', meetingMinutes: 30, timezone: 'America/Toronto' });
    for (const secret of [o.tenantId, o.userId, o.employeeId, o.email, token]) expect(r.text).not.toContain(secret);
  });

  it('an unknown, switched-off, malformed or injected link all answer the same 404', async () => {
    const { token, o } = await make({ enabled: false });
    const same = await http(base, 'GET', `/${'A'.repeat(32)}`);
    expect(same.status).toBe(404);
    for (const path of [`/${token}`, '/short', `/${'A'.repeat(33)}`, `/${encodeURIComponent("' OR '1'='1")}`, `/${'%00'.repeat(5)}`, `/${token}/slots`]) {
      const r = await http(base, 'GET', path);
      expect(r.status).toBe(404);
      expect(r.body).toEqual(same.body);
    }
    expect((await http(base, 'POST', `/${token}/book`, person(1, { startsAt: new Date().toISOString() }))).status).toBe(404);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId } })).toBe(0);
  });

  it('lists free times, books one, and the booker gets the details and a manage token', async () => {
    const { token, o } = await make({ meetingMinutes: 15 });
    const [slot] = await firstSlots(token);
    expect(new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime()).toBe(15 * 60_000);
    const r = await http(base, 'POST', `/${token}/book`, person(1, { startsAt: slot.startsAt, timezone: 'Europe/London', phone: '+44 20 7946 0000', note: 'Call me about pricing' }));
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ guestName: 'Guest 1', startsAt: slot.startsAt, status: 'BOOKED', canChange: true, title: 'Intro call' });
    expect(r.body.data.manageToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    for (const secret of [o.tenantId, o.userId, o.email]) expect(r.text).not.toContain(secret);
    const after = await firstSlots(token, 200);
    expect(after.map((s: any) => s.startsAt)).not.toContain(slot.startsAt);
    const row = await prisma.aiRepMeeting.findFirst({ where: { tenantId: o.tenantId } });
    expect(row).toMatchObject({ source: 'LINK', guestTimezone: 'Europe/London', guestPhone: '+44 20 7946 0000', note: 'Call me about pricing' });
  });

  it('the same time asked for twice: the second gets 409 "just taken" with three new options that can be booked', async () => {
    const { token } = await make();
    const [slot] = await firstSlots(token);
    expect((await http(base, 'POST', `/${token}/book`, person(1, { startsAt: slot.startsAt }))).status).toBe(201);
    const second = await http(base, 'POST', `/${token}/book`, person(2, { startsAt: slot.startsAt }));
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ success: false, code: 'SLOT_TAKEN' });
    expect(second.body.alternatives).toHaveLength(3);
    expect((await http(base, 'POST', `/${token}/book`, person(2, { startsAt: second.body.alternatives[0].startsAt }))).status).toBe(201);
  });

  it('ten people booking the same time at once over HTTP: one 201, nine 409', async () => {
    const { token, o } = await make();
    const [slot] = await firstSlots(token);
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => http(base, 'POST', `/${token}/book`, person(i, { startsAt: slot.startsAt }))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId, status: 'BOOKED' } })).toBe(1);
  });

  it('rejects bad input with 400 and books nothing: no name, bad email, bad time zone, junk time, extra fields, wrong types', async () => {
    const { token, o } = await make();
    const [slot] = await firstSlots(token);
    const good = person(1, { startsAt: slot.startsAt });
    const bad: any[] = [
      { ...good, name: '' }, { ...good, name: '   ' }, { ...good, name: 'x'.repeat(500) }, { ...good, email: 'not-an-email' }, { ...good, email: undefined },
      { ...good, timezone: 'Mars/Base' }, { ...good, startsAt: 'yesterday' }, { ...good, startsAt: undefined }, { ...good, tenantId: o.tenantId },
      { ...good, ownerUserId: o.userId }, { ...good, name: { $ne: 1 } }, { ...good, phone: 'p'.repeat(100) }, { ...good, note: 'n'.repeat(5000) }, 'text', null, [],
    ];
    for (const body of bad) {
      const r = await http(base, 'POST', `/${token}/book`, body);
      expect([400, 404]).toContain(r.status);
      expect(r.status).not.toBe(201);
    }
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId } })).toBe(0);
  });

  it('hostile text in the name is stored as plain text and shown back as data, never as markup in a header or a calendar line', async () => {
    const { token } = await make();
    const [slot] = await firstSlots(token);
    const r = await http(base, 'POST', `/${token}/book`, person(1, { startsAt: slot.startsAt, name: '<script>alert(1)</script>\u0000 Eve\r\nBcc: x@y.z' }));
    expect(r.status).toBe(201);
    expect(r.body.data.guestName).not.toMatch(/[\r\n]/);
    expect(r.body.data.guestName.includes(String.fromCharCode(0))).toBe(false);
    const ics = await http(base, 'GET', `/manage/${r.body.data.manageToken}/ics`);
    expect(ics.status).toBe(200);
    expect(ics.text.replace(/\r\n /g, '').split('\r\n').filter((l: string) => l.startsWith('ATTENDEE')).length).toBe(1);
    expect(ics.text).not.toMatch(/\r\nBcc:/);
  });

  describe('the lead reference', () => {
    it('a signed reference links the meeting to the lead, moves the lead on, and completes its enrollment', async () => {
      const { token, o, row } = await make();
      const lead = await prisma.lead.create({ data: { tenantId: o.tenantId, firstName: 'Ada', lastName: 'L', status: 'CONTACTED' } });
      const enr = await prisma.aiRepEnrollment.create({ data: { tenantId: o.tenantId, leadId: lead.id, ownerUserId: o.userId, ownerEmployeeId: o.employeeId } });
      const [slot] = await firstSlots(token);
      const r = await http(base, 'POST', `/${token}/book`, person(1, { startsAt: slot.startsAt, ref: avail.makeLeadRef(o.tenantId, row.id, lead.id) }));
      expect(r.status).toBe(201);
      expect((await prisma.aiRepMeeting.findFirst({ where: { tenantId: o.tenantId } })).leadId).toBe(lead.id);
      expect((await prisma.lead.findUnique({ where: { id: lead.id } })).status).toBe('QUALIFIED');
      expect(await prisma.aiRepEnrollment.findUnique({ where: { id: enr.id } })).toMatchObject({ status: 'COMPLETED', outcome: 'MEETING_BOOKED' });
    });
    it('a reference from another business, a changed one or a made-up one books the meeting but links nothing', async () => {
      const a = await make();
      const b = await make();
      const foreign = await prisma.lead.create({ data: { tenantId: b.o.tenantId, firstName: 'F', lastName: 'L', status: 'NEW' } });
      const mine = await prisma.lead.create({ data: { tenantId: a.o.tenantId, firstName: 'M', lastName: 'L', status: 'NEW' } });
      const slots = (await firstSlots(a.token, 20)).filter((_: any, i: number) => i % 3 === 0); // spaced: each booking needs its own buffer
      const refs = [avail.makeLeadRef(b.o.tenantId, b.row.id, foreign.id), `${avail.makeLeadRef(a.o.tenantId, a.row.id, mine.id)}x`, 'garbage', avail.makeLeadRef(a.o.tenantId, 'other-availability', mine.id)];
      for (let i = 0; i < refs.length; i++) {
        const r = await http(base, 'POST', `/${a.token}/book`, person(i, { startsAt: slots[i].startsAt, ref: refs[i] }));
        expect(r.status).toBe(201);
      }
      expect((await prisma.aiRepMeeting.findMany({ where: { tenantId: a.o.tenantId } })).every((m: any) => m.leadId === null)).toBe(true);
      expect((await prisma.lead.findUnique({ where: { id: foreign.id } })).status).toBe('NEW');
      expect((await prisma.lead.findUnique({ where: { id: mine.id } })).status).toBe('NEW');
    });
  });

  describe('manage links', () => {
    async function booked() {
      const t = await make();
      const [slot] = await firstSlots(t.token);
      const r = await http(base, 'POST', `/${t.token}/book`, person(1, { startsAt: slot.startsAt }));
      return { ...t, slot, manage: r.body.data.manageToken as string };
    }
    it('shows the meeting, offers other times, moves it, and the calendar follows', async () => {
      const { manage, o, slot } = await booked();
      const view = await http(base, 'GET', `/manage/${manage}`);
      expect(view.body.data).toMatchObject({ status: 'BOOKED', canChange: true, startsAt: slot.startsAt });
      for (const secret of [o.tenantId, o.userId, o.email]) expect(view.text).not.toContain(secret);
      const times = (await http(base, 'GET', `/manage/${manage}/slots`)).body.data.slots;
      expect(times.map((s: any) => s.startsAt)).toContain(slot.startsAt); // its own time is free for itself
      const other = times.find((s: any) => s.startsAt !== slot.startsAt);
      const moved = await http(base, 'POST', `/manage/${manage}/reschedule`, { startsAt: other.startsAt });
      expect(moved.status).toBe(200);
      expect(moved.body.data.startsAt).toBe(other.startsAt);
      const ev = await prisma.calendarEvent.findFirst({ where: { tenantId: o.tenantId } });
      expect(ev.startTime.toISOString()).toBe(other.startsAt);
    });
    it('moving onto a taken time is 409 with new options; garbage is 400', async () => {
      const t = await booked();
      const second = await http(base, 'POST', `/${t.token}/book`, person(2, { startsAt: (await firstSlots(t.token, 3))[1].startsAt }));
      const taken = (await prisma.aiRepMeeting.findFirst({ where: { tenantId: t.o.tenantId, guestName: 'Guest 2' } })).startsAt.toISOString();
      expect(second.status).toBe(201);
      const r = await http(base, 'POST', `/manage/${t.manage}/reschedule`, { startsAt: taken });
      expect(r.status).toBe(409);
      expect(r.body.alternatives.length).toBeGreaterThan(0);
      expect((await http(base, 'POST', `/manage/${t.manage}/reschedule`, { startsAt: 'soon' })).status).toBe(400);
      expect((await http(base, 'POST', `/manage/${t.manage}/reschedule`, { startsAt: taken, tenantId: 'x' })).status).toBe(400);
    });
    it('cancels (twice is fine), frees the time, and a cancelled meeting cannot be moved; the .ics of a cancelled meeting is a cancellation', async () => {
      const t = await booked();
      const first = await http(base, 'POST', `/manage/${t.manage}/cancel`);
      expect(first.status).toBe(200);
      expect(first.body.data).toMatchObject({ status: 'CANCELLED', canChange: false });
      expect((await http(base, 'POST', `/manage/${t.manage}/cancel`)).status).toBe(200);
      expect((await http(base, 'POST', `/manage/${t.manage}/reschedule`, { startsAt: t.slot.startsAt })).status).toBe(400);
      expect((await firstSlots(t.token, 200)).map((s: any) => s.startsAt)).toContain(t.slot.startsAt);
      const ics = await http(base, 'GET', `/manage/${t.manage}/ics`);
      expect(ics.headers.get('content-type')).toMatch(/text\/calendar/);
      expect(ics.text).toContain('METHOD:CANCEL');
    });
    it('the .ics of a booked meeting is an invitation with the booked time', async () => {
      const t = await booked();
      const ics = await http(base, 'GET', `/manage/${t.manage}/ics`);
      expect(ics.status).toBe(200);
      expect(ics.headers.get('content-disposition')).toMatch(/attachment/);
      expect(ics.text).toContain('METHOD:REQUEST');
      expect(ics.text).toContain(`DTSTART:${t.slot.startsAt.replace(/[-:]/g, '').replace(/\.\d{3}Z/, 'Z')}`);
    });
    it('a wrong, malformed or booking-page token on a manage path is 404, and a manage token is not a booking token', async () => {
      const t = await booked();
      for (const path of [`/manage/${'A'.repeat(32)}`, '/manage/x', `/manage/${t.token}`, `/manage/${t.token}/slots`, `/manage/${"'--"}/ics`]) expect((await http(base, 'GET', path)).status).toBe(404);
      expect((await http(base, 'GET', `/${t.manage}`)).status).toBe(404);
      expect((await http(base, 'POST', `/manage/${t.token}/cancel`)).status).toBe(404);
    });
    it('after the owner switches booking off, the guest can still see and cancel but not move; no new times are offered', async () => {
      const t = await booked();
      await avail.updateAvailability(t.o.tenantId, t.o.userId, { enabled: false });
      expect((await http(base, 'GET', `/manage/${t.manage}`)).body.data.bookingOpen).toBe(false);
      expect((await http(base, 'GET', `/manage/${t.manage}/slots`)).body.data.slots).toEqual([]);
      expect((await http(base, 'POST', `/manage/${t.manage}/reschedule`, { startsAt: t.slot.startsAt })).status).toBe(400);
      expect((await http(base, 'POST', `/manage/${t.manage}/cancel`)).status).toBe(200);
    });
    it('a new link token ends the old booking link but not the manage links of meetings already made', async () => {
      const t = await booked();
      await avail.regenerateToken(t.o.tenantId, t.o.userId);
      expect((await http(base, 'GET', `/${t.token}`)).status).toBe(404);
      expect((await http(base, 'GET', `/manage/${t.manage}`)).status).toBe(200);
    });
  });

  describe('rate limits', () => {
    it('reads are limited per address (the sixth read in a minute is 429) with the usual error body', async () => {
      const { token } = await make();
      const results: number[] = [];
      for (let i = 0; i < 7; i++) results.push((await http(limitedBase, 'GET', `/${token}`)).status);
      expect(results.slice(0, 5).every((s) => s === 200)).toBe(true);
      expect(results.slice(5).every((s) => s === 429)).toBe(true);
      const blocked = await http(limitedBase, 'GET', `/${token}`);
      expect(blocked.body).toMatchObject({ success: false, code: 'TOO_MANY_REQUESTS' });
    });
  });
});
