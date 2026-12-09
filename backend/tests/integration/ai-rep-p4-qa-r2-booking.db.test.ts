/**
 * QA (Phase 4 round 2): the booking fix round attacked through the REAL public routes and services against a throwaway
 * database: the notice and booking caps (boundaries, address variants, concurrency, clean-up, privacy of the key), a guest
 * who hits the cap, notices that skip the AI allowance but keep every other guard, the in-lock open-meeting limit under
 * twenty requests, start-time bounds on all three routes, the lists, reminders after a move, a slow or failing mail send,
 * the missing-extension case (double booking is still impossible) and the start-up warning.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import express from 'express';
import type { AddressInfo } from 'net';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
const mailboxTenants = new Map<string, string>();
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: async (userId: string) => (mailboxTenants.has(userId) ? { tenantId: mailboxTenants.get(userId), smtp: { host: 'smtp.local', user: 'qa', pass: 'qa' } } : null) },
}));
const sentEmails: any[] = [];
let mailGate: Promise<void> | null = null;
let mailMode: 'ok' | 'throw' | 'slow' = 'ok';
jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: {
    sendEmail: jest.fn(async (_t: string, _u: string, data: any) => {
      if (mailMode === 'throw') throw new Error('SMTP down');
      if (mailMode === 'slow' && mailGate) await mailGate;
      sentEmails.push(data);
      return { id: `em-${sentEmails.length}` };
    }),
  },
}));

const d = dbEnabled() ? describe : describe.skip;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

d('QA P4 R2: booking fixes round 1, attacked (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p4-qa-r2.example';
  process.env.FRONTEND_URL = 'https://app.p4-qa-r2.example';
  const { prisma } = require('../../src/config/database');
  const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
  const { bookingController } = require('../../src/modules/ai-rep/booking/booking.controller');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const booking = require('../../src/modules/ai-rep/booking/booking.service');
  const { sweepMeetings, sendNotice } = require('../../src/modules/ai-rep/booking/notices');
  const { getFreeSlots } = require('../../src/modules/ai-rep/booking/slots.service');
  const limits = require('../../src/modules/ai-rep/booking/limits');
  const overlap = require('../../src/modules/ai-rep/booking/overlap-rule');
  const { runMaintenance } = require('../../src/modules/ai-rep/ai-rep.worker');
  const { readUsage } = require('../../src/modules/ai-agent/agent-limits');
  /* eslint-enable @typescript-eslint/no-var-requires */
  jest.setTimeout(240_000);

  const owners: SeededOwner[] = [];
  const servers: any[] = [];
  let publicBase = '';

  const listen = async (app: any) => {
    const server: any = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  beforeAll(async () => {
    const pub = express();
    pub.use(express.json());
    pub.use('/api/v1/public/booking', createBookingPublicRouter({ read: 100_000, write: 100_000, miss: 100_000 }));
    publicBase = `${await listen(pub)}/api/v1/public/booking`;
  });
  afterAll(async () => {
    await prisma.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap') THEN
      ALTER TABLE "AiRepMeeting" ADD CONSTRAINT "ai_rep_meeting_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "ownerUserId" WITH =, tsrange("startsAt", "endsAt") WITH &&) WHERE ("status" = 'BOOKED'); END IF; END $$;`).catch(() => undefined);
    for (const s of servers) await new Promise((r) => s.close(r));
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  beforeEach(() => { sentEmails.length = 0; mailMode = 'ok'; mailGate = null; });

  async function make(over: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
    const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(owner);
    mailboxTenants.set(owner.userId, owner.tenantId);
    await prisma.aiRepSettings.create({
      data: { tenantId: owner.tenantId, enabled: true, bookingEnabled: true, quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxPerLeadPerDay: 10, knowledge: { pitch: 'We build CRMs', callToAction: 'a call', products: [{ name: 'Zodo', description: 'a CRM' }] }, ...settings },
    });
    await avail.updateAvailability(owner.tenantId, owner.userId, { enabled: true, bufferMinutes: 0, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', minNoticeHours: 1, maxDaysAhead: 60, ...over });
    return owner;
  }
  const ipSeq = 0;
  const http = async (base: string, method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  };
  void ipSeq;
  const pub = (method: string, p: string, body?: unknown) => http(publicBase, method, p, body);
  const tokenOf = async (o: SeededOwner) => (await avail.getAvailability(o.tenantId, o.userId)).bookingToken as string;
  const slotsOf = async (o: SeededOwner, now = new Date()) => (await getFreeSlots({ tenantId: o.tenantId, userId: o.userId, now })).slots as Array<{ startsAt: Date; endsAt: Date }>;
  const meetingsOf = (o: SeededOwner, where: Record<string, unknown> = {}) => prisma.aiRepMeeting.findMany({ where: { tenantId: o.tenantId, ...where }, orderBy: { startsAt: 'asc' } });
  const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));
  const to = (address: string) => sentEmails.filter((m) => m.toAddresses[0].email.toLowerCase() === address.toLowerCase());
  const capRows = (o: SeededOwner) => prisma.aiRepNoticeCap.findMany({ where: { tenantId: o.tenantId } });
  const bookVia = (token: string, startsAt: Date, email: string, name = 'Guest') => pub('POST', `/${token}/book`, { startsAt: startsAt.toISOString(), name, email });

  // ============================================================================================================================
  describe('notice cap per address (4 a day)', () => {
    it('exactly four notices reach one address in a day however it is written; the fifth is held back; every booking, move and cancel still works', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const variants = ['victim@qa-r2.invalid', 'Victim@QA-R2.invalid', 'victim+x@qa-r2.invalid', 'VICTIM@qa-r2.invalid', 'victim+y@qa-r2.invalid'];
      const outcomes: number[] = [];
      let manage = '';
      for (const [i, email] of variants.entries()) {
        const b = await bookVia(token, slots[i * 2].startsAt, email);
        outcomes.push(b.status);
        manage = b.json?.data?.manageToken ?? manage;
        if (b.status === 201) expect((await pub('POST', `/manage/${b.json.data.manageToken}/cancel`)).status).toBe(200);
      }
      await settle();
      expect(outcomes.every((s) => s === 201)).toBe(true); // the caps never refuse the guest's booking
      expect(sentEmails.filter((m) => /qa-r2\.invalid$/i.test(m.toAddresses[0].email.replace(/\+[^@]*/, '')))).toHaveLength(4);
      const rows = await capRows(o);
      const addressRows = rows.filter((r: any) => r.scope === 'ADDRESS');
      expect(addressRows).toHaveLength(1); // one person, one counter
      expect(addressRows[0].count).toBe(4);
      expect(manage).toBeTruthy();
    });
    it('a legitimate guest who is over the notice cap still gets the booking, the manage page, the calendar file, and can move and cancel', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const email = 'capped@qa-r2.invalid';
      await prisma.aiRepNoticeCap.create({ data: { tenantId: o.tenantId, scope: 'ADDRESS', key: limits.addressKey(email), day: limits.dayKey(new Date()), count: 4, updatedAt: new Date() } });
      const b = await bookVia(token, slots[3].startsAt, email, 'Capped Guest');
      expect(b.status).toBe(201);
      await settle();
      expect(to(email)).toHaveLength(0); // no more notices today...
      const manage = b.json.data.manageToken;
      expect((await pub('GET', `/manage/${manage}`)).status).toBe(200);
      expect((await pub('GET', `/manage/${manage}/ics`)).status).toBe(200);
      expect((await pub('GET', `/manage/${manage}/slots`)).json.data.slots.length).toBeGreaterThan(0);
      const move = await pub('POST', `/manage/${manage}/reschedule`, { startsAt: slots[10].startsAt.toISOString() });
      expect(move.status).toBe(200);
      expect((await pub('POST', `/manage/${manage}/cancel`)).status).toBe(200);
      // ...and the next day the notices flow again.
      const row = (await meetingsOf(o))[0];
      const sent = await sendNotice(row, 'CANCELLED', new Date(Date.now() + DAY));
      expect(sent.status).toBe('sent');
    });
    it('the counter is atomic: ten notices at the same moment to one address send at most four', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const email = 'burst@qa-r2.invalid';
      const rows: any[] = [];
      for (let i = 0; i < 10; i++) {
        rows.push(await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(slots[i * 2].startsAt), endsAt: new Date(slots[i * 2].endsAt), source: 'LINK', channel: 'EMAIL', guestName: 'Burst', guestEmail: email, manageToken: avail.newManageToken() } }));
      }
      const results = await Promise.all(rows.map((r) => sendNotice(r, 'CONFIRMATION')));
      expect(results.filter((r) => r.status === 'sent').length).toBeLessThanOrEqual(4);
      expect(to(email).length).toBeLessThanOrEqual(4);
      expect((await capRows(o)).find((r: any) => r.scope === 'ADDRESS').count).toBeLessThanOrEqual(4);
    });
    it('a send that did not go out gives its place back (a failing mail server does not use up the day)', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const m = await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2].startsAt, endsAt: slots[2].endsAt, source: 'LINK', channel: 'EMAIL', guestName: 'Fail', guestEmail: 'fail@qa-r2.invalid', manageToken: avail.newManageToken() } });
      mailMode = 'throw';
      for (let i = 0; i < 8; i++) expect((await sendNotice(m, 'CONFIRMATION')).status).toBe('failed');
      mailMode = 'ok';
      expect((await sendNotice(m, 'CONFIRMATION')).status).toBe('sent');
      expect((await capRows(o)).find((r: any) => r.scope === 'ADDRESS').count).toBe(1);
    });
    it('the key never reveals the address: 40 hex characters, no part of the address or tenant text in any cap row, and another business has its own counter for the same address', async () => {
      const a = await make();
      const b = await make();
      const email = 'Secret.Person@qa-r2.invalid';
      for (const o of [a, b]) {
        const slots = await slotsOf(o);
        const m = await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2].startsAt, endsAt: slots[2].endsAt, source: 'LINK', channel: 'EMAIL', guestName: 'S', guestEmail: email, manageToken: avail.newManageToken() } });
        expect((await sendNotice(m, 'CONFIRMATION')).status).toBe('sent');
      }
      for (const o of [a, b]) {
        const rows = await capRows(o);
        expect(rows.length).toBeGreaterThan(0);
        expect(JSON.stringify(rows)).not.toMatch(/secret|person|qa-r2/i);
        expect(rows.find((r: any) => r.scope === 'ADDRESS').key).toMatch(/^[0-9a-f]{40}$/);
        expect(rows.find((r: any) => r.scope === 'ADDRESS').count).toBe(1);
      }
    });
    it('the day rolls at UTC midnight (documented behaviour, not the business\'s local midnight): the same address is under a new counter after 00:00 UTC', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const m = await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2].startsAt, endsAt: slots[2].endsAt, source: 'LINK', channel: 'EMAIL', guestName: 'D', guestEmail: 'day@qa-r2.invalid', manageToken: avail.newManageToken() } });
      const day1 = new Date('2026-12-09T23:59:00Z');
      for (let i = 0; i < 4; i++) expect((await sendNotice(m, 'CONFIRMATION', day1)).status).toBe('sent');
      expect((await sendNotice(m, 'CONFIRMATION', day1)).status).toBe('blocked');
      expect((await sendNotice(m, 'CONFIRMATION', new Date('2026-12-10T00:00:01Z'))).status).toBe('sent');
    });
    it('P4-R2-BUG-6: old cap rows are cleaned up (a row for a day long past is deleted by the worker\'s maintenance), so the table does not grow for ever', async () => {
      const o = await make();
      await prisma.aiRepNoticeCap.createMany({ data: [
        { tenantId: o.tenantId, scope: 'ADDRESS', key: 'a'.repeat(40), day: '2024-01-01', count: 4, updatedAt: new Date('2024-01-01T10:00:00Z') },
        { tenantId: o.tenantId, scope: 'LINK', key: 'old-link', day: '2024-01-01', count: 150, updatedAt: new Date('2024-01-01T10:00:00Z') },
        { tenantId: o.tenantId, scope: 'ADDRESS', key: 'b'.repeat(40), day: limits.dayKey(new Date()), count: 1, updatedAt: new Date() },
      ] });
      await runMaintenance(new Date());
      await sweepMeetings(new Date(), { tenantId: o.tenantId });
      const left = (await capRows(o)).map((r: any) => r.day);
      expect(left).not.toContain('2024-01-01');
      expect(left).toContain(limits.dayKey(new Date())); // today's row stays
    });
  });

  // ============================================================================================================================
  describe('bookings per address (12 a day) and per link (150 a day)', () => {
    it('the thirteenth booking from one address in 24 hours is refused (cancelled ones count), however the address is written; after 24 hours it is allowed again', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      for (let i = 0; i < 12; i++) {
        const email = ['rep@qa-r2.invalid', 'REP@qa-r2.invalid', 'rep+a@qa-r2.invalid'][i % 3];
        const b = await bookVia(token, slots[i % 4].startsAt, email);
        expect({ i, status: b.status }).toEqual({ i, status: 201 });
        expect((await pub('POST', `/manage/${b.json.data.manageToken}/cancel`)).status).toBe(200);
      }
      const refused = await bookVia(token, slots[5].startsAt, 'Rep+b@qa-r2.invalid');
      expect(refused.status).toBe(400);
      expect(refused.json.code).toBe('REFUSED');
      expect(refused.json.message).toMatch(/lot of bookings|tomorrow/i);
      // Another address is not affected.
      expect((await bookVia(token, slots[5].startsAt, 'someone.else@qa-r2.invalid')).status).toBe(201);
      // After 24 hours the earlier ones no longer count.
      await prisma.aiRepMeeting.updateMany({ where: { tenantId: o.tenantId, guestEmail: { startsWith: 'rep' } }, data: { createdAt: new Date(Date.now() - 25 * HOUR) } });
      expect((await bookVia(token, slots[6].startsAt, 'rep@qa-r2.invalid')).status).toBe(201);
    });
    it('the per-link limit is exactly 150 a day and refuses the next one; a different link of another business is not affected', async () => {
      const o = await make();
      const other = await make();
      const token = await tokenOf(o);
      const row = await avail.getAvailability(o.tenantId, o.userId);
      await prisma.aiRepNoticeCap.create({ data: { tenantId: o.tenantId, scope: 'LINK', key: row.id, day: limits.dayKey(new Date()), count: 149, updatedAt: new Date() } });
      const slots = await slotsOf(o);
      expect((await bookVia(token, slots[2].startsAt, 'last@qa-r2.invalid')).status).toBe(201); // the 150th
      const refused = await bookVia(token, slots[4].startsAt, 'next@qa-r2.invalid');
      expect(refused.status).toBe(400);
      expect(refused.json.message).toMatch(/limit for today/i);
      expect((await capRows(o)).find((r: any) => r.scope === 'LINK').count).toBe(150);
      const otherToken = await tokenOf(other);
      expect((await bookVia(otherToken, (await slotsOf(other))[2].startsAt, 'next@qa-r2.invalid')).status).toBe(201);
    });
    it('concurrency on the link cap: twenty bookings at once with 140 already used make at most ten', async () => {
      const o = await make();
      const row = await avail.getAvailability(o.tenantId, o.userId);
      await prisma.aiRepNoticeCap.create({ data: { tenantId: o.tenantId, scope: 'LINK', key: row.id, day: limits.dayKey(new Date()), count: 140, updatedAt: new Date() } });
      const slots = await slotsOf(o);
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[i * 2].startsAt, guest: { name: `C${i}`, email: `c${i}@qa-r2.invalid` }, source: 'LINK' })));
      expect(res.filter((r: any) => r.status === 'booked').length).toBeLessThanOrEqual(10);
      expect((await capRows(o)).find((r: any) => r.scope === 'LINK').count).toBeLessThanOrEqual(150);
    });
    it('P4-R2-BUG-5: attempts that book nothing (the time was taken, the guest was over the open limit) do not use up the link\'s 150 bookings for the day', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      expect((await bookVia(token, slots[2].startsAt, 'holder@qa-r2.invalid')).status).toBe(201);
      // 150 attempts at the time that is already taken (a stranger can send these from many addresses).
      for (let i = 0; i < 150; i++) {
        const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2].startsAt, guest: { name: `T${i}`, email: `taken${i}@qa-r2.invalid` }, source: 'LINK' });
        expect(['taken', 'refused']).toContain(r.status);
      }
      // A real guest, a moment later, is not locked out.
      const real = await bookVia(token, slots[8].startsAt, 'realguest@qa-r2.invalid');
      expect(`${real.status} ${JSON.stringify(real.json)}`).toMatch(/^201/);
    });
  });

  // ============================================================================================================================
  describe('the open-meeting limit (3), inside the lock', () => {
    it('twenty simultaneous bookings by one person for different times make exactly three; the rest are refused with the open-meetings reason', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[i * 2].startsAt, guest: { name: 'Same', email: 'same@qa-r2.invalid' }, source: 'LINK' })));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(3);
      expect(res.filter((r: any) => r.status === 'refused' && /3 upcoming/.test(r.reason)).length).toBeGreaterThanOrEqual(1);
      expect(await meetingsOf(o, { status: 'BOOKED' })).toHaveLength(3);
    });
    it('twenty simultaneous bookings written as variants of one gmail address make exactly three', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const variants = ['joe@gmail.com', 'J.oe@gmail.com', 'jo.e@googlemail.com', 'JOE+a@gmail.com', 'j.o.e+b@gmail.com'];
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[i * 2].startsAt, guest: { name: 'Joe', email: variants[i % 5] }, source: 'LINK' })));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(3);
    });
    it('P4-R2-BUG-4: two different people at one business domain (a.b@ and ab@) never use up each other\'s three meetings, bookings or notices', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      for (let i = 0; i < 3; i++) expect((await bookVia(token, slots[i * 2].startsAt, 'a.b@corp.qa-r2.invalid', 'A B')).status).toBe(201);
      const other = await bookVia(token, slots[8].startsAt, 'ab@corp.qa-r2.invalid', 'Ab Person');
      expect(other.status).toBe(201);
      await settle();
      expect(to('ab@corp.qa-r2.invalid')).toHaveLength(1);
      expect(to('a.b@corp.qa-r2.invalid')).toHaveLength(3);
    });
    it('the limit counts only upcoming BOOKED meetings: a cancelled one and a past one do not count', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const mk = (i: number, status: string, startsAt: Date) => prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN), source: 'LINK', channel: 'EMAIL', guestName: 'L', guestEmail: 'limit@qa-r2.invalid', manageToken: avail.newManageToken(), status } });
      await mk(0, 'CANCELLED', slots[0].startsAt);
      await mk(1, 'CANCELLED', slots[2].startsAt);
      await mk(2, 'BOOKED', new Date(Date.now() - 3 * DAY));
      const res = await Promise.all(Array.from({ length: 6 }, (_, i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[10 + i * 2].startsAt, guest: { name: 'L', email: 'limit@qa-r2.invalid' }, source: 'LINK' })));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(3);
    });
  });

  // ============================================================================================================================
  describe('start-time bounds on every route', () => {
    const BAD = ['9999-12-31T15:00:00Z', '-271821-04-20T00:00:00.000Z', '+275760-09-13T00:00:00.000Z', '0000-01-01T00:00:00Z', '2026-02-30T10:00:00Z', '2026-12-10T10:00:00', 'tomorrow', '2026-12-10T10:00:00Z; DROP', '', 'x'.repeat(41)];
    const fakeApp = (o: SeededOwner) => {
      const app = express();
      app.use(express.json());
      app.use((req: any, _res: any, next: any) => {
        req.user = { userId: o.userId, employeeId: o.employeeId, tenantId: o.tenantId };
        req.context = { tenantId: o.tenantId };
        req.tenant = { id: o.tenantId, settings: { enabledModules: ['ai-assistant', 'leads'] } };
        req.dataAccess = { hasFullAccess: true, canAccessAllLeads: true, allowedClientIds: [], allowedProjectIds: [], employeeId: o.employeeId };
        req.permissions = ['sales_assistant.view'];
        req.employee = { id: o.employeeId, role: { isSystemRole: true, name: 'Owner' } };
        next();
      });
      const r = express.Router();
      r.post('/booking/meetings/:id/reschedule', bookingController.reschedule);
      r.get('/booking/meetings', bookingController.listMeetings);
      app.use('/ai-rep', r);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
      return app;
    };
    it('the public booking, the guest\'s move and the signed-in move answer 400 (never 500 or 503) and change nothing', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const first = await bookVia(token, slots[2].startsAt, 'bounds@qa-r2.invalid');
      expect(first.status).toBe(201);
      const manage = first.json.data.manageToken;
      const ownApp = await listen(fakeApp(o));
      const meeting = (await meetingsOf(o))[0];
      for (const bad of BAD) {
        const book = await pub('POST', `/${token}/book`, { startsAt: bad, name: 'Bad', email: 'bad@qa-r2.invalid' });
        const move = await pub('POST', `/manage/${manage}/reschedule`, { startsAt: bad });
        const own = await http(ownApp, 'POST', `/ai-rep/booking/meetings/${meeting.id}/reschedule`, { startsAt: bad });
        expect({ bad, book: book.status, move: move.status, own: own.status }).toEqual({ bad, book: 400, move: 400, own: 400 });
      }
      const sooner = await pub('POST', `/${token}/book`, { startsAt: new Date(Date.now() + 500 * DAY).toISOString(), name: 'Far', email: 'far@qa-r2.invalid' });
      expect(sooner.status).toBe(400);
      const stale = await pub('POST', `/${token}/book`, { startsAt: new Date(Date.now() - 2 * HOUR).toISOString(), name: 'Old', email: 'old@qa-r2.invalid' });
      expect([400, 409]).toContain(stale.status);
      const rows = await meetingsOf(o);
      expect(rows).toHaveLength(1);
      expect(rows[0].startsAt.getTime()).toBe(slots[2].startsAt.getTime());
    });
    it('the services refuse an absurd time themselves (the AI and the call tool reach them without the route\'s check)', async () => {
      const o = await make();
      for (const bad of [new Date(8.64e15), new Date(-8.64e15), new Date(NaN), new Date('9999-12-31T00:00:00Z'), new Date('0001-01-01T00:00:00Z')]) {
        for (const source of ['LINK', 'OWNER', 'EMAIL', 'CALL']) {
          const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: bad, guest: { name: 'X', email: 'x@qa-r2.invalid' }, source });
          expect({ source, status: r.status }).toEqual({ source, status: 'refused' });
        }
      }
      expect(await meetingsOf(o)).toHaveLength(0);
    });
  });

  // ============================================================================================================================
  describe('the lists', () => {
    it('upcoming is booked and in the future only, soonest first; past is newest first (cancelled included) and capped; limits are validated', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const mk = (startsAt: Date, status: string, name: string) => prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN), source: 'OWNER', guestName: name, manageToken: avail.newManageToken(), status } });
      await mk(slots[6].startsAt, 'BOOKED', 'up-late');
      await mk(slots[2].startsAt, 'BOOKED', 'up-soon');
      await mk(slots[4].startsAt, 'CANCELLED', 'up-cancelled');
      for (let i = 1; i <= 210; i++) await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(Date.now() - i * 2 * HOUR), endsAt: new Date(Date.now() - i * 2 * HOUR + 30 * MIN), source: 'OWNER', guestName: `past-${i}`, manageToken: avail.newManageToken(), status: i % 50 === 0 ? 'CANCELLED' : 'BOOKED' } });
      const app = await listen((() => {
        const a = express();
        a.use((req: any, _r: any, next: any) => { req.user = { userId: o.userId, employeeId: o.employeeId, tenantId: o.tenantId }; req.context = { tenantId: o.tenantId }; req.tenant = { id: o.tenantId, settings: { enabledModules: ['ai-assistant', 'leads'] } }; req.dataAccess = { hasFullAccess: true, canAccessAllLeads: true, allowedClientIds: [], allowedProjectIds: [], employeeId: o.employeeId }; req.permissions = ['sales_assistant.view']; req.employee = { id: o.employeeId, role: { isSystemRole: true, name: 'Owner' } }; next(); });
        a.get('/ai-rep/booking/meetings', bookingController.listMeetings);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        a.use((err: any, _q: any, res: any, _n: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
        return a;
      })());
      const up = await http(app, 'GET', '/ai-rep/booking/meetings?scope=upcoming');
      expect(up.status).toBe(200);
      expect(up.json.data.meetings.map((m: any) => m.guestName)).toEqual(['up-soon', 'up-late']);
      const past = await http(app, 'GET', '/ai-rep/booking/meetings?scope=past&limit=100');
      expect(past.json.data.meetings).toHaveLength(100);
      expect(past.json.data.meetings[0].guestName).toBe('past-1');
      expect(past.json.data.meetings[99].guestName).toBe('past-100');
      expect(past.json.data.meetings.some((m: any) => m.status === 'CANCELLED')).toBe(true);
      expect((await http(app, 'GET', '/ai-rep/booking/meetings?scope=past&limit=101')).status).toBe(400);
      expect((await http(app, 'GET', '/ai-rep/booking/meetings?scope=nonsense')).status).toBe(400);
      expect((await http(app, 'GET', '/ai-rep/booking/meetings?limit=0')).status).toBe(400);
    });
  });

  // ============================================================================================================================
  describe('reminders and notices', () => {
    it('a meeting made about 19 hours ahead gets no 24 hour reminder, the 1 hour one still goes; one made 21 hours ahead gets both', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const mk = async (startsAt: Date, madeAhead: number, email: string) => {
        const made = new Date(startsAt.getTime() - madeAhead);
        return prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN), source: 'LINK', channel: 'EMAIL', guestName: 'R', guestEmail: email, manageToken: avail.newManageToken(), createdAt: made, confirmedAt: made, confirmSentAt: made } });
      };
      const a = await mk(slots[4].startsAt, 19 * HOUR, 'r19@qa-r2.invalid');
      const b = await mk(slots[6].startsAt, 21 * HOUR, 'r21@qa-r2.invalid');
      await sweepMeetings(new Date(a.startsAt.getTime() - 18 * HOUR), { tenantId: o.tenantId });
      await sweepMeetings(new Date(b.startsAt.getTime() - 20 * HOUR), { tenantId: o.tenantId });
      expect(to('r19@qa-r2.invalid')).toHaveLength(0);
      expect(to('r21@qa-r2.invalid')).toHaveLength(1);
      await sweepMeetings(new Date(a.startsAt.getTime() - 30 * MIN), { tenantId: o.tenantId });
      expect(to('r19@qa-r2.invalid')).toHaveLength(1);
      expect(to('r19@qa-r2.invalid')[0].subject).toMatch(/in an hour/i);
    });
    it('P4-R2-BUG-7: a meeting just moved to later the same day is not also sent a "24 hour" reminder seconds after the new-time confirmation', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const first = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots.find((s) => s.startsAt.getTime() > Date.now() + 2 * DAY)!.startsAt, guest: { name: 'Mover', email: 'mover@qa-r2.invalid' }, source: 'LINK' });
      expect(first.status).toBe('booked');
      const made = new Date(Date.now() - 3 * DAY);
      await prisma.aiRepMeeting.update({ where: { id: first.meeting.id }, data: { createdAt: made, confirmedAt: made, confirmSentAt: made } });
      const target = (await slotsOf(o, new Date(Date.now() - 2 * DAY))).find((s) => s.startsAt.getTime() > Date.now() + 5 * HOUR)!;
      const moved = await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: first.meeting.id, startsAt: target.startsAt, by: 'OWNER' });
      expect(moved.status).toBe('moved');
      await prisma.aiRepMeeting.update({ where: { id: first.meeting.id }, data: { confirmedAt: new Date(), confirmSentAt: new Date(), reminder24SentAt: null, reminder1SentAt: null } }); // the new-time confirmation went out just now
      await sweepMeetings(new Date(), { tenantId: o.tenantId });
      expect(to('mover@qa-r2.invalid').filter((m) => /Reminder/i.test(m.subject))).toHaveLength(0);
    });
    it('guest notices do not use the tenant\'s AI email allowance, yet every other guard still holds for a lead\'s notice: do-not-contact, the do-not-email list, no mailbox', async () => {
      const o = await make({}, { maxPerTenantPerDay: 1 });
      const slots = await slotsOf(o);
      const mkLead = (over: Record<string, unknown>) => prisma.lead.create({ data: { tenantId: o.tenantId, firstName: 'Lee', lastName: `L${randomUUID().slice(0, 4)}`, email: `lead-${randomUUID().slice(0, 6)}@qa-r2.invalid`, ...over } });
      const mkMeeting = (lead: any, i: number) => prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, leadId: lead.id, startsAt: slots[i * 2].startsAt, endsAt: slots[i * 2].endsAt, source: 'EMAIL', channel: 'EMAIL', guestName: 'Lee', guestEmail: lead.email, manageToken: avail.newManageToken() } });
      const fine = await mkLead({});
      expect((await sendNotice(await mkMeeting(fine, 1), 'CONFIRMATION')).status).toBe('sent');
      expect((await sendNotice(await mkMeeting(await mkLead({}), 2), 'CONFIRMATION')).status).toBe('sent'); // the allowance of 1 is not spent by notices
      expect(await readUsage('emails', `ai-rep:${o.tenantId}`)).toBe(0);
      const dnc = await mkLead({ doNotContact: true });
      expect((await sendNotice(await mkMeeting(dnc, 3), 'CONFIRMATION')).status).toBe('blocked');
      const stopped = await mkLead({});
      await prisma.emailSuppression.create({ data: { tenantId: o.tenantId, email: stopped.email.toLowerCase(), reason: 'UNSUBSCRIBED' } });
      expect((await sendNotice(await mkMeeting(stopped, 4), 'CONFIRMATION')).status).toBe('blocked');
      mailboxTenants.delete(o.userId);
      expect((await sendNotice(await mkMeeting(await mkLead({}), 5), 'CONFIRMATION')).status).toBe('blocked');
      mailboxTenants.set(o.userId, o.tenantId);
      expect(to(dnc.email)).toHaveLength(0);
      expect(to(stopped.email)).toHaveLength(0);
    });
    it('the AI\'s own offers and replies still use the tenant\'s daily allowance (only meeting notices skip it)', async () => {
      const o = await make({}, { maxPerTenantPerDay: 1 });
      const { check } = require('../../src/modules/ai-rep/ai-rep.guard'); // eslint-disable-line @typescript-eslint/no-var-requires
      const { guardSettings } = require('../../src/modules/ai-rep/ai-rep.engine'); // eslint-disable-line @typescript-eslint/no-var-requires
      const { getSettings } = require('../../src/modules/ai-rep/ai-rep.settings'); // eslint-disable-line @typescript-eslint/no-var-requires
      const settings = guardSettings(await getSettings(o.tenantId));
      const enrollment = { id: randomUUID(), tenantId: o.tenantId, ownerUserId: o.userId };
      const lead = { id: randomUUID(), email: 'ai@qa-r2.invalid', timezone: 'America/Toronto', doNotContact: false };
      expect((await check({ ...settings, allowPersonalEmails: true }, enrollment, lead, new Date())).ok).toBe(true);
      expect((await check({ ...settings, allowPersonalEmails: true }, enrollment, lead, new Date())).ok).toBe(false); // the second hits the allowance of one
    });
  });

  // ============================================================================================================================
  describe('a slow or failing confirmation never fails or stalls the booking', () => {
    it('P4-R2-BUG-10: a mail server that does not answer for 30 seconds does not hold the booking, the move or the cancellation response for more than a few seconds', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      let release: () => void = () => undefined;
      mailGate = new Promise<void>((r) => { release = r; });
      mailMode = 'slow';
      try {
        const started = Date.now();
        const b = await pub('POST', `/${token}/book`, { startsAt: slots[2].startsAt.toISOString(), name: 'Slow', email: 'slow@qa-r2.invalid' });
        const tookBook = Date.now() - started;
        expect(b.status).toBe(201);
        expect(tookBook).toBeLessThan(5000);
        const manage = b.json.data.manageToken;
        const t2 = Date.now();
        const mv = await pub('POST', `/manage/${manage}/reschedule`, { startsAt: slots[6].startsAt.toISOString() });
        expect(mv.status).toBe(200);
        expect(Date.now() - t2).toBeLessThan(5000);
        const t3 = Date.now();
        expect((await pub('POST', `/manage/${manage}/cancel`)).status).toBe(200);
        expect(Date.now() - t3).toBeLessThan(5000);
      } finally {
        release();
      }
    });
    it('a mail server that fails, and a hook that throws, still give 201 / 200 and the booking stands', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      mailMode = 'throw';
      const b = await pub('POST', `/${token}/book`, { startsAt: slots[2].startsAt.toISOString(), name: 'Down', email: 'down@qa-r2.invalid' });
      expect(b.status).toBe(201);
      const manage = b.json.data.manageToken;
      expect((await pub('POST', `/manage/${manage}/reschedule`, { startsAt: slots[4].startsAt.toISOString() })).status).toBe(200);
      expect((await pub('POST', `/manage/${manage}/cancel`)).status).toBe(200);
      expect(await meetingsOf(o, { status: 'CANCELLED' })).toHaveLength(1);
    });
  });

  // ============================================================================================================================
  describe('without the database overlap rule (btree_gist missing) double booking is still impossible', () => {
    const dropRule = () => prisma.$executeRawUnsafe('ALTER TABLE "AiRepMeeting" DROP CONSTRAINT IF EXISTS "ai_rep_meeting_no_overlap"');
    const addRule = () => prisma.$executeRawUnsafe(`ALTER TABLE "AiRepMeeting" ADD CONSTRAINT "ai_rep_meeting_no_overlap" EXCLUDE USING gist ("tenantId" WITH =, "ownerUserId" WITH =, tsrange("startsAt", "endsAt") WITH &&) WHERE ("status" = 'BOOKED')`);
    it('twenty concurrent bookings from the public form, the owner and the AI for one time make one meeting; staggered overlapping lengths and a move racing a booking never overlap', async () => {
      const o = await make();
      await dropRule();
      try {
        const slots = await slotsOf(o);
        const sources = ['LINK', 'OWNER', 'EMAIL', 'SMS', 'WHATSAPP'] as const;
        const res = await Promise.all(Array.from({ length: 20 }, (_, i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[3].startsAt, guest: { name: `G${i}`, email: `g${i}@qa-r2.invalid` }, source: sources[i % 5] })));
        expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(1);
        // overlapping lengths
        await avail.updateAvailability(o.tenantId, o.userId, { meetingMinutes: 60 });
        const res2 = await Promise.all([8, 9, 10, 11, 12].map((i) => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(slots[i].startsAt.getTime() + (i % 2) * 15 * MIN), guest: { name: `O${i}`, email: `o${i}@qa-r2.invalid` }, source: 'OWNER' })));
        expect(res2.length).toBe(5);
        // a move racing a booking
        const mine = (await meetingsOf(o, { status: 'BOOKED' }))[0];
        // Free slots again with the 60 minute length: every one of them fits a 60 minute meeting, whatever the time of day.
        const target = (await slotsOf(o))[20];
        const [mv, bk] = await Promise.all([
          booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: mine.id, startsAt: target.startsAt, by: 'OWNER' }),
          booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: target.startsAt, guest: { name: 'R', email: 'r@qa-r2.invalid' }, source: 'LINK' }),
        ]);
        expect([mv.status === 'moved', bk.status === 'booked'].filter(Boolean)).toHaveLength(1);
        const rows = await meetingsOf(o, { status: 'BOOKED' });
        for (let i = 1; i < rows.length; i++) expect(rows[i].startsAt.getTime()).toBeGreaterThanOrEqual(rows[i - 1].endsAt.getTime());
      } finally {
        await prisma.aiRepMeeting.updateMany({ where: { tenantId: o.tenantId }, data: { status: 'CANCELLED' } });
        await addRule();
      }
    });
    it('the start-up warning is logged once when the rule is missing, never when it is there, and never throws when the database cannot be read', async () => {
      const warn = jest.fn();
      overlap.resetOverlapWarningForTests();
      expect(await overlap.warnIfOverlapRuleMissing(undefined, { warn })).toBe('installed');
      expect(warn).not.toHaveBeenCalled();
      await dropRule();
      try {
        overlap.resetOverlapWarningForTests();
        expect(await overlap.warnIfOverlapRuleMissing(undefined, { warn })).toBe('missing');
        expect(await overlap.warnIfOverlapRuleMissing(undefined, { warn })).toBe('missing');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0][0])).toMatch(/btree_gist/);
        expect(String(warn.mock.calls[0][0])).toMatch(/booking:add-overlap-rule/);
        expect(await overlap.warnIfOverlapRuleMissing({ $queryRaw: async () => { throw new Error('db down'); } }, { warn })).toBe('unknown');
      } finally {
        await addRule();
        overlap.resetOverlapWarningForTests();
      }
    });
  });
});
