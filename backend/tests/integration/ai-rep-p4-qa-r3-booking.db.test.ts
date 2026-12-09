/**
 * QA (Phase 4 round 3): the round 3 booking fixes attacked against a throwaway database through the REAL public routes and
 * services: the link's daily place given back on taken / refused / error and under concurrency (never below zero, never
 * more than 150 real bookings), the notice counter clean-up boundaries, reminders after a move (exactly once for the new
 * time), the 3 second bound on the confirmation hooks (the mail is still sent exactly once, a racing sweep sends nothing
 * more, a failed or crashed send is not lost), the in-lock open limit and gmail-only dots through the routes.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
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
let mailMode: 'ok' | 'throw' | 'slow' | 'throw-once' = 'ok';
jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: {
    sendEmail: jest.fn(async (_t: string, _u: string, data: any) => {
      if (mailMode === 'throw') throw new Error('SMTP down');
      if (mailMode === 'throw-once') { mailMode = 'ok'; throw new Error('SMTP hiccup'); }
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

d('QA P4 R3: booking fixes round 3, attacked (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p4-qa-r3.example';
  process.env.FRONTEND_URL = 'https://app.p4-qa-r3.example';
  const { prisma } = require('../../src/config/database');
  const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const booking = require('../../src/modules/ai-rep/booking/booking.service');
  const { sweepMeetings } = require('../../src/modules/ai-rep/booking/notices');
  const { getFreeSlots } = require('../../src/modules/ai-rep/booking/slots.service');
  const slotsService = require('../../src/modules/ai-rep/booking/slots.service');
  const hooks = require('../../src/modules/ai-rep/booking/booking.hooks');
  const limits = require('../../src/modules/ai-rep/booking/limits');
  const { runMaintenance } = require('../../src/modules/ai-rep/ai-rep.worker');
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
    for (const s of servers) await new Promise((r) => s.close(r));
    for (const o of owners) await prisma.aiRepNoticeCap.deleteMany({ where: { tenantId: o.tenantId } });
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  beforeEach(() => { sentEmails.length = 0; mailMode = 'ok'; mailGate = null; });
  afterEach(() => jest.restoreAllMocks());

  async function make(over: Record<string, unknown> = {}) {
    const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(owner);
    mailboxTenants.set(owner.userId, owner.tenantId);
    await prisma.aiRepSettings.create({
      data: { tenantId: owner.tenantId, enabled: true, bookingEnabled: true, quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxPerLeadPerDay: 10, knowledge: { pitch: 'We build CRMs', callToAction: 'a call' } },
    });
    await avail.updateAvailability(owner.tenantId, owner.userId, { enabled: true, bufferMinutes: 0, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', minNoticeHours: 1, maxDaysAhead: 60, ...over });
    return owner;
  }
  const http = async (method: string, p: string, body?: unknown) => {
    const res = await fetch(`${publicBase}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  };
  const tokenOf = async (o: SeededOwner) => (await avail.getAvailability(o.tenantId, o.userId)).bookingToken as string;
  const availabilityId = async (o: SeededOwner) => (await avail.getAvailability(o.tenantId, o.userId)).id as string;
  const slotsOf = async (o: SeededOwner, now = new Date()) => (await getFreeSlots({ tenantId: o.tenantId, userId: o.userId, now })).slots as Array<{ startsAt: Date; endsAt: Date }>;
  const meetingsOf = (o: SeededOwner, where: Record<string, unknown> = {}) => prisma.aiRepMeeting.findMany({ where: { tenantId: o.tenantId, ...where }, orderBy: { startsAt: 'asc' } });
  const linkCount = async (o: SeededOwner) => (await prisma.aiRepNoticeCap.findUnique({ where: { tenantId_scope_key_day: { tenantId: o.tenantId, scope: 'LINK', key: await availabilityId(o), day: limits.dayKey(new Date()) } } }))?.count ?? 0;
  const setLinkCount = async (o: SeededOwner, count: number) => prisma.aiRepNoticeCap.upsert({ where: { tenantId_scope_key_day: { tenantId: o.tenantId, scope: 'LINK', key: await availabilityId(o), day: limits.dayKey(new Date()) } }, create: { tenantId: o.tenantId, scope: 'LINK', key: await availabilityId(o), day: limits.dayKey(new Date()), count, updatedAt: new Date() }, update: { count } });
  const to = (address: string) => sentEmails.filter((m) => m.toAddresses[0].email.toLowerCase() === address.toLowerCase());
  const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));
  const book = (o: SeededOwner, startsAt: Date, email: string, name = 'Guest') => booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt, guest: { name, email }, source: 'LINK' });

  // ============================================================================================================================
  describe('the link\'s daily place is used only by a booking that happens', () => {
    it('a time that was taken, a guest over the open limit and a guest over the address limit give their place back: the count equals the real bookings, however many attempts', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      expect((await book(o, slots[2].startsAt, 'holder@qa-r3.invalid')).status).toBe('booked');
      expect(await linkCount(o)).toBe(1);
      for (let i = 0; i < 40; i++) expect((await book(o, slots[2].startsAt, `t${i}@qa-r3.invalid`)).status).toBe('taken');
      expect(await linkCount(o)).toBe(1);
      for (let i = 0; i < 3; i++) expect((await book(o, slots[10 + i * 2].startsAt, 'many@qa-r3.invalid')).status).toBe('booked');
      expect(await linkCount(o)).toBe(4);
      for (let i = 0; i < 10; i++) expect((await book(o, slots[30 + i * 2].startsAt, 'many@qa-r3.invalid')).status).toBe('refused'); // the 4th open one
      expect(await linkCount(o)).toBe(4);
      // an absurd time is refused before a place is taken
      expect(['refused', 'taken']).toContain((await book(o, new Date(Date.now() - 3 * DAY), 'past@qa-r3.invalid')).status);
      expect(await linkCount(o)).toBe(4);
    });
    it('an unexpected error (the lookup of the owner fails, the transaction fails) gives the place back and the error still reaches the caller', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      expect(await linkCount(o)).toBe(0);
      const spy = jest.spyOn(slotsService, 'employeeIdOf').mockRejectedValueOnce(new Error('db hiccup'));
      await expect(book(o, slots[2].startsAt, 'e1@qa-r3.invalid')).rejects.toThrow(/db hiccup/);
      spy.mockRestore();
      expect(await linkCount(o)).toBe(0);
      const tx = jest.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('tx failed'));
      await expect(book(o, slots[2].startsAt, 'e2@qa-r3.invalid')).rejects.toThrow(/tx failed/);
      tx.mockRestore();
      expect(await linkCount(o)).toBe(0);
      expect((await book(o, slots[2].startsAt, 'fine@qa-r3.invalid')).status).toBe('booked');
      expect(await linkCount(o)).toBe(1);
    });
    it('the owner\'s, the AI\'s and a call\'s bookings never touch the link\'s count (and a refused or taken one of theirs never gives one back)', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      await setLinkCount(o, 7);
      for (const source of ['OWNER', 'EMAIL', 'SMS', 'WHATSAPP'] as const) {
        const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2].startsAt, guest: { name: 'X', email: `${source}@qa-r3.invalid` }, source });
        expect(['booked', 'taken']).toContain(r.status);
      }
      expect(await linkCount(o)).toBe(7);
    });
    it('under concurrency: 40 requests for one time make one booking and the count is exactly 1 (never negative, never more)', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const res = await Promise.all(Array.from({ length: 40 }, (_, i) => book(o, slots[4].startsAt, `c${i}@qa-r3.invalid`)));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(1);
      expect(await linkCount(o)).toBe(1);
      const raw = await prisma.aiRepNoticeCap.findMany({ where: { tenantId: o.tenantId, scope: 'LINK' } });
      expect(raw.every((r: any) => r.count >= 0)).toBe(true);
    });
    it('at the edge of the cap: with 148 used, 6 concurrent requests for 3 times (each twice) book at most 2, the count is 148 plus the bookings, and a later guest gets the last place if one is left', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      await setLinkCount(o, 148);
      const times = [slots[2], slots[4], slots[6]];
      const res = await Promise.all(Array.from({ length: 6 }, (_, i) => book(o, times[i % 3].startsAt, `edge${i}@qa-r3.invalid`)));
      const booked = res.filter((r: any) => r.status === 'booked').length;
      expect(booked).toBeLessThanOrEqual(2);
      expect(booked).toBeGreaterThanOrEqual(1);
      expect(await linkCount(o)).toBe(148 + booked);
      expect((await meetingsOf(o, { status: 'BOOKED', source: 'LINK' })).length).toBe(booked);
      expect(await linkCount(o)).toBeLessThanOrEqual(150);
      // fill it, then more attempts (taken, refused by the cap) change nothing and the cap holds
      await setLinkCount(o, 150);
      const more = await Promise.all(Array.from({ length: 10 }, (_, i) => book(o, slots[20 + i * 2].startsAt, `more${i}@qa-r3.invalid`)));
      expect(more.every((r: any) => r.status === 'refused')).toBe(true);
      expect(await linkCount(o)).toBe(150);
    });
    it('150 real bookings in a day is the most: preloaded to 149, 20 concurrent distinct times book exactly one; the real booking count never passes the cap', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      await setLinkCount(o, 149);
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => book(o, slots[i * 2].startsAt, `last${i}@qa-r3.invalid`)));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(1);
      expect(res.filter((r: any) => r.status === 'refused')).toHaveLength(19);
      expect(await linkCount(o)).toBe(150);
    });
    it('the public route: a guest whose time was taken sees 409 and the next guest is not told "limit reached"', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const pub = (startsAt: Date, email: string) => http('POST', `/${token}/book`, { startsAt: startsAt.toISOString(), name: 'Guest', email });
      expect((await pub(slots[2].startsAt, 'first@qa-r3.invalid')).status).toBe(201);
      await setLinkCount(o, 149); // 149 used, one place left
      for (let i = 0; i < 20; i++) expect((await pub(slots[2].startsAt, `late${i}@qa-r3.invalid`)).status).toBe(409);
      const last = await pub(slots[8].startsAt, 'realguest@qa-r3.invalid');
      expect(last.status).toBe(201);
      expect((await pub(slots[10].startsAt, 'toolate@qa-r3.invalid')).json.code).toBe('REFUSED');
    });
  });

  // ============================================================================================================================
  describe('counter clean-up', () => {
    const row = (o: SeededOwner, day: string, key: string, scope = 'ADDRESS') => ({ tenantId: o.tenantId, scope, key, day, count: 1, updatedAt: new Date() });
    it('keeps today, yesterday and the day before; removes older rows, whatever the time of day the clean-up runs (cut-off boundaries at the UTC day change)', async () => {
      const o = await make();
      const cases: Array<[string, string[], string[]]> = [
        ['2026-12-10T00:00:00.000Z', ['2026-12-10', '2026-12-09', '2026-12-08'], ['2026-12-07', '2026-12-06', '2024-01-01']],
        ['2026-12-09T23:59:59.999Z', ['2026-12-09', '2026-12-08', '2026-12-07'], ['2026-12-06', '2026-12-05']],
        ['2026-12-10T12:00:00.000Z', ['2026-12-11', '2026-12-10', '2026-12-08'], ['2026-12-07']], // a row for tomorrow (clock difference) stays
      ];
      for (const [nowText, keep, drop] of cases) {
        await prisma.aiRepNoticeCap.deleteMany({ where: { tenantId: o.tenantId } });
        await prisma.aiRepNoticeCap.createMany({ data: [...keep, ...drop].map((day, i) => row(o, day, `k${i}`.padEnd(40, 'x'), i % 2 ? 'LINK' : 'ADDRESS')) });
        const removed = await limits.purgeNoticeCaps(new Date(nowText));
        expect(removed).toBeGreaterThanOrEqual(drop.length);
        const left = (await prisma.aiRepNoticeCap.findMany({ where: { tenantId: o.tenantId } })).map((r: any) => r.day).sort();
        expect({ nowText, left }).toEqual({ nowText, left: [...keep].sort() });
      }
    });
    it('is run by the worker\'s maintenance, is safe to run twice, leaves the rows of other tenants\' current days alone and removes 30,000 old rows quickly', async () => {
      const o = await make();
      const other = await make();
      await prisma.$executeRawUnsafe(`INSERT INTO "AiRepNoticeCap" ("tenantId", "scope", "key", "day", "count", "updatedAt")
        SELECT '${o.tenantId}', 'ADDRESS', md5(g::text), to_char(date '2024-01-01' + (g % 300), 'YYYY-MM-DD'), 1, now() FROM generate_series(1, 30000) g`);
      await prisma.aiRepNoticeCap.create({ data: row(other, limits.dayKey(new Date()), 'o'.repeat(40)) });
      await prisma.aiRepNoticeCap.create({ data: row(o, limits.dayKey(new Date()), 'p'.repeat(40)) });
      const t0 = Date.now();
      await runMaintenance(new Date());
      expect(Date.now() - t0).toBeLessThan(30_000);
      expect(await prisma.aiRepNoticeCap.count({ where: { tenantId: o.tenantId, day: { lt: limits.dayKey(new Date(Date.now() - 2 * DAY)) } } })).toBe(0);
      expect(await prisma.aiRepNoticeCap.count({ where: { tenantId: other.tenantId } })).toBe(1);
      expect(await prisma.aiRepNoticeCap.count({ where: { tenantId: o.tenantId } })).toBe(1);
      expect(await limits.purgeNoticeCaps(new Date())).toBeGreaterThanOrEqual(0);
    });
    it('a purge never lets a guest past today\'s cap: today\'s count is untouched', async () => {
      const o = await make();
      await setLinkCount(o, 150);
      await limits.purgeNoticeCaps(new Date());
      expect(await linkCount(o)).toBe(150);
      const slots = await slotsOf(o);
      expect((await book(o, slots[2].startsAt, 'afterpurge@qa-r3.invalid')).status).toBe('refused');
    });
  });

  // ============================================================================================================================
  describe('reminders after a move: the new time gets its own, exactly once', () => {
    const reminders = (address: string) => to(address).filter((m) => /Reminder|in an hour|tomorrow|today/i.test(m.subject));
    const pickAhead = (slots: Array<{ startsAt: Date }>, fromH: number, toH: number) => slots.find((s) => s.startsAt.getTime() - Date.now() >= fromH * HOUR && s.startsAt.getTime() - Date.now() <= toH * HOUR)!;
    it('moved to about 30 hours ahead: one 24 hour reminder and one 1 hour reminder for the new time, however often the sweep runs; none for the old time', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const first = slots.find((s) => s.startsAt.getTime() - Date.now() > 3 * DAY)!;
      const b = await http('POST', `/${token}/book`, { startsAt: first.startsAt.toISOString(), name: 'Mover', email: 'mover30@qa-r3.invalid' });
      expect(b.status).toBe(201);
      await settle();
      const target = pickAhead(slots, 30, 44);
      const mv = await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: target.startsAt.toISOString() });
      expect(mv.status).toBe(200);
      await settle();
      expect(to('mover30@qa-r3.invalid')).toHaveLength(2); // the confirmation and the new time
      const at = (offset: number) => new Date(target.startsAt.getTime() + offset);
      for (const when of [-30 * HOUR, -25 * HOUR]) { await sweepMeetings(at(when), { tenantId: o.tenantId }); expect(reminders('mover30@qa-r3.invalid')).toHaveLength(0); } // too early for any
      for (let i = 0; i < 4; i++) await sweepMeetings(at(-23 * HOUR + i * 10 * MIN), { tenantId: o.tenantId });
      expect(reminders('mover30@qa-r3.invalid')).toHaveLength(1);
      for (let i = 0; i < 4; i++) await sweepMeetings(at(-50 * MIN + i * 5 * MIN), { tenantId: o.tenantId });
      expect(reminders('mover30@qa-r3.invalid')).toHaveLength(2);
      await sweepMeetings(at(-5 * MIN), { tenantId: o.tenantId });
      await sweepMeetings(at(10 * MIN), { tenantId: o.tenantId });
      expect(reminders('mover30@qa-r3.invalid')).toHaveLength(2);
    });
    it('a meeting whose old time was already reminded and then moved two days later gets its reminders again, once each', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const first = pickAhead(slots, 20, 40);
      const b = await http('POST', `/${token}/book`, { startsAt: first.startsAt.toISOString(), name: 'Twice', email: 'twice@qa-r3.invalid' });
      expect(b.status).toBe(201);
      await settle();
      const m = (await meetingsOf(o, { status: 'BOOKED' }))[0];
      await prisma.aiRepMeeting.update({ where: { id: m.id }, data: { createdAt: new Date(Date.now() - 3 * DAY), reminder24SentAt: new Date(), reminder1SentAt: new Date() } }); // both already sent for the old time
      const target = pickAhead(slots, 50, 70);
      expect((await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: target.startsAt.toISOString() })).status).toBe(200);
      await settle();
      const row = (await meetingsOf(o, { status: 'BOOKED' }))[0];
      expect(row.reminder24SentAt).toBeNull();
      expect(row.reminder1SentAt).toBeNull();
      const before = reminders('twice@qa-r3.invalid').length;
      for (let i = 0; i < 3; i++) await sweepMeetings(new Date(target.startsAt.getTime() - 23 * HOUR + i * 20 * MIN), { tenantId: o.tenantId });
      for (let i = 0; i < 3; i++) await sweepMeetings(new Date(target.startsAt.getTime() - 45 * MIN + i * 10 * MIN), { tenantId: o.tenantId });
      expect(reminders('twice@qa-r3.invalid').length - before).toBe(2);
    });
    it('moved to later the same day (5 hours ahead): no 24 hour reminder, the 1 hour reminder once, and nothing within 30 minutes of the new-time confirmation', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const first = slots.find((s) => s.startsAt.getTime() - Date.now() > 3 * DAY)!;
      const b = await http('POST', `/${token}/book`, { startsAt: first.startsAt.toISOString(), name: 'Same', email: 'sameday@qa-r3.invalid' });
      await settle();
      const target = pickAhead(slots, 4, 19); // later the same day or early the next morning, whatever the time of day (the working hours leave a 12 hour gap overnight)
      expect((await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: target.startsAt.toISOString() })).status).toBe(200);
      await settle();
      await sweepMeetings(new Date(), { tenantId: o.tenantId });
      await sweepMeetings(new Date(Date.now() + 10 * MIN), { tenantId: o.tenantId });
      expect(reminders('sameday@qa-r3.invalid')).toHaveLength(0);
      for (let i = 0; i < 3; i++) await sweepMeetings(new Date(target.startsAt.getTime() - 50 * MIN + i * 5 * MIN), { tenantId: o.tenantId });
      expect(reminders('sameday@qa-r3.invalid')).toHaveLength(1);
      expect(reminders('sameday@qa-r3.invalid')[0].subject).toMatch(/in an hour/i);
    });
    it('a meeting moved twice and a meeting moved then cancelled: the last time is reminded once, a cancelled one never', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const b = await http('POST', `/${token}/book`, { startsAt: slots.find((s) => s.startsAt.getTime() - Date.now() > 3 * DAY)!.startsAt.toISOString(), name: 'Two', email: 'two@qa-r3.invalid' });
      await settle();
      const first = pickAhead(slots, 30, 44);
      expect((await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: first.startsAt.toISOString() })).status).toBe(200);
      const second = pickAhead(slots, 50, 70);
      expect((await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: second.startsAt.toISOString() })).status).toBe(200);
      await settle();
      for (let i = 0; i < 3; i++) await sweepMeetings(new Date(second.startsAt.getTime() - 23 * HOUR + i * 15 * MIN), { tenantId: o.tenantId });
      expect(reminders('two@qa-r3.invalid')).toHaveLength(1);
      expect((await http('POST', `/manage/${b.json.data.manageToken}/cancel`)).status).toBe(200);
      await sweepMeetings(new Date(second.startsAt.getTime() - 50 * MIN), { tenantId: o.tenantId });
      expect(reminders('two@qa-r3.invalid')).toHaveLength(1);
    });
  });

  // ============================================================================================================================
  describe('the 3 second bound on the confirmation hooks', () => {
    it('a mail server that does not answer: the booking answers within the bound, the confirmation is sent exactly once when the server answers, and a sweep during the wait sends nothing more', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      let release: () => void = () => undefined;
      mailGate = new Promise<void>((r) => { release = r; });
      mailMode = 'slow';
      try {
        const started = Date.now();
        const b = await http('POST', `/${token}/book`, { startsAt: slots[4].startsAt.toISOString(), name: 'Slow', email: 'slow@qa-r3.invalid' });
        const took = Date.now() - started;
        expect(b.status).toBe(201);
        expect(took).toBeGreaterThanOrEqual(2500); // it waited for the bound...
        expect(took).toBeLessThan(5500); // ...and no longer
        // The send is in flight. A sweep a few minutes later (the worker) must not send it a second time.
        await sweepMeetings(new Date(Date.now() + 5 * MIN), { tenantId: o.tenantId });
        await sweepMeetings(new Date(Date.now() + 10 * MIN), { tenantId: o.tenantId });
      } finally {
        release();
      }
      await settle(800);
      expect(to('slow@qa-r3.invalid')).toHaveLength(1);
      await sweepMeetings(new Date(Date.now() + 20 * MIN), { tenantId: o.tenantId });
      expect(to('slow@qa-r3.invalid')).toHaveLength(1);
      expect((await meetingsOf(o, { status: 'BOOKED' }))[0].confirmedAt).not.toBeNull();
    });
    it('slow move and slow cancel: the answers are bounded, each notice is sent once', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const b = await http('POST', `/${token}/book`, { startsAt: slots[4].startsAt.toISOString(), name: 'Slowmove', email: 'slowmove@qa-r3.invalid' });
      await settle();
      expect(to('slowmove@qa-r3.invalid')).toHaveLength(1);
      let release: () => void = () => undefined;
      mailGate = new Promise<void>((r) => { release = r; });
      mailMode = 'slow';
      try {
        const t1 = Date.now();
        expect((await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: slots[8].startsAt.toISOString() })).status).toBe(200);
        expect(Date.now() - t1).toBeLessThan(5500);
        await sweepMeetings(new Date(Date.now() + 5 * MIN), { tenantId: o.tenantId });
        const t2 = Date.now();
        expect((await http('POST', `/manage/${b.json.data.manageToken}/cancel`)).status).toBe(200);
        expect(Date.now() - t2).toBeLessThan(5500);
      } finally {
        release();
      }
      await settle(800);
      const mails = to('slowmove@qa-r3.invalid');
      expect(mails).toHaveLength(3); // confirmation, new time, cancellation: once each
      expect(new Set(mails.map((m) => m.subject)).size).toBe(3);
    });
    it('a sweep racing the hook (both start together, five times): exactly one confirmation per booking', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      for (let i = 0; i < 5; i++) {
        const email = `race${i}@qa-r3.invalid`;
        const r = await book(o, slots[2 + i * 2].startsAt, email);
        expect(r.status).toBe('booked');
        await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { createdAt: new Date(Date.now() - 10 * MIN) } }); // old enough for the sweep to act
        await Promise.all([hooks.onMeetingBooked(r.meeting), sweepMeetings(new Date(Date.now() + 2 * MIN), { tenantId: o.tenantId }), hooks.onMeetingBooked(r.meeting)]);
        expect({ i, mails: to(email).length }).toEqual({ i, mails: 1 });
      }
    });
    it('a send that fails (the server errors once) is not lost: the confirmation reaches the guest by the next sweep, once', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      mailMode = 'throw-once';
      const b = await http('POST', `/${token}/book`, { startsAt: slots[4].startsAt.toISOString(), name: 'Hiccup', email: 'hiccup@qa-r3.invalid' });
      expect(b.status).toBe(201);
      await settle();
      expect(to('hiccup@qa-r3.invalid')).toHaveLength(0); // the first send failed
      for (let i = 0; i < 3; i++) await sweepMeetings(new Date(Date.now() + (3 + i) * MIN), { tenantId: o.tenantId });
      expect(to('hiccup@qa-r3.invalid')).toHaveLength(1);
    });
    it('a crash between claiming the confirmation and sending it (the claim is written, nothing goes out) is picked up by the sweep', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const r = await book(o, slots[4].startsAt, 'crash@qa-r3.invalid');
      expect(r.status).toBe('booked');
      // What a hard stop between the hook's claim and its send leaves behind: confirmedAt set, no mail, the row not touched for minutes.
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { createdAt: new Date(Date.now() - 20 * MIN), confirmedAt: new Date(Date.now() - 19 * MIN) } });
      await sweepMeetings(new Date(Date.now() + 5 * MIN), { tenantId: o.tenantId });
      expect(to('crash@qa-r3.invalid')).toHaveLength(1);
    });
  });

  // ============================================================================================================================
  describe('limits through the routes', () => {
    it('gmail dots are one person, other domains are two: a.b@ and ab@ at a company each get their own three meetings, 12 a day and 4 notices', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const pub = (startsAt: Date, email: string) => http('POST', `/${token}/book`, { startsAt: startsAt.toISOString(), name: 'Pat', email });
      for (let i = 0; i < 3; i++) expect((await pub(slots[i * 2].startsAt, i % 2 ? 'a.b@corp.qa-r3.invalid' : 'ab@corp.qa-r3.invalid')).status).toBe(201);
      expect((await pub(slots[8].startsAt, 'a.b@corp.qa-r3.invalid')).status).toBe(201);
      expect((await pub(slots[10].startsAt, 'ab@corp.qa-r3.invalid')).status).toBe(201); // ab@ has three open, a.b@ two
      expect((await pub(slots[12].startsAt, 'a.b@corp.qa-r3.invalid')).status).toBe(201); // a.b@ has three open now (and ab@ three)
      expect((await pub(slots[14].startsAt, 'a.b@corp.qa-r3.invalid')).status).toBe(400); // the 4th open for a.b@
      expect((await pub(slots[16].startsAt, 'x.y@gmail.com')).status).toBe(201);
      expect((await pub(slots[18].startsAt, 'xy@gmail.com')).status).toBe(201);
      expect((await pub(slots[20].startsAt, 'X.Y+tag@googlemail.com')).status).toBe(201);
      expect((await pub(slots[22].startsAt, 'x.y@gmail.com')).status).toBe(400); // the same gmail person, a 4th
    });
    it('the open limit in the lock: 20 concurrent requests from the same gmail person (every spelling) and from two company addresses', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const spell = ['x.y@gmail.com', 'xy@gmail.com', 'X.Y@GMAIL.COM', 'x.y+1@googlemail.com'];
      const res = await Promise.all(Array.from({ length: 20 }, (_, i) => book(o, slots[i * 2].startsAt, spell[i % 4])));
      expect(res.filter((r: any) => r.status === 'booked')).toHaveLength(3);
      const o2 = await make();
      const s2 = await slotsOf(o2);
      const res2 = await Promise.all(Array.from({ length: 20 }, (_, i) => book(o2, s2[i * 2].startsAt, i % 2 ? 'a.b@corp.qa-r3.invalid' : 'ab@corp.qa-r3.invalid')));
      expect(res2.filter((r: any) => r.status === 'booked')).toHaveLength(6); // three each
    });
  });
});
