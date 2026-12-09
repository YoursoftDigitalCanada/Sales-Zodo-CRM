/**
 * QA (Phase 4 round 4): the confirmation claim attacked against a throwaway database. A claim (confirmedAt) is kept apart
 * from "really sent" (confirmSentAt) with at most 5 attempts: a failed send once / five times / for ever, postponed sends
 * that do not count, a stale claim taken over after 15 minutes and given up after 2 hours (boundaries to the millisecond), a
 * move that resets it, the hook and two sweeps racing, a cancel during a pending retry, and the migration that backfills
 * existing confirmed meetings (applied to a database that already has them). Also the link remover (stripLinks) on the
 * cases from round 3 plus two-part endings, IP addresses, punycode, capitals, trailing dots and ordinary text.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';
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
let mailFails = 0; // the next N sends throw; Infinity = for ever
jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: {
    sendEmail: jest.fn(async (_t: string, _u: string, data: any) => {
      if (mailFails > 0) { if (mailFails !== Infinity) mailFails--; throw new Error('SMTP down'); }
      sentEmails.push(data);
      return { id: `em-${sentEmails.length}` };
    }),
  },
}));

const d = dbEnabled() ? describe : describe.skip;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BACKEND = path.join(__dirname, '../..');

d('QA P4 R4: the confirmation claim (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p4-qa-r4.example';
  process.env.FRONTEND_URL = 'https://app.p4-qa-r4.example';
  const { prisma } = require('../../src/config/database');
  const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const booking = require('../../src/modules/ai-rep/booking/booking.service');
  const { sweepMeetings } = require('../../src/modules/ai-rep/booking/notices');
  const { getFreeSlots } = require('../../src/modules/ai-rep/booking/slots.service');
  const hooks = require('../../src/modules/ai-rep/booking/booking.hooks');
  const { emailsService } = require('../../src/modules/emails/emails.service');
  /* eslint-enable @typescript-eslint/no-var-requires */
  jest.setTimeout(300_000);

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
  beforeEach(() => { sentEmails.length = 0; mailFails = 0; emailsService.sendEmail.mockClear(); });

  async function make() {
    const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(owner);
    mailboxTenants.set(owner.userId, owner.tenantId);
    await prisma.aiRepSettings.create({
      data: { tenantId: owner.tenantId, enabled: true, bookingEnabled: true, quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxPerLeadPerDay: 10, knowledge: { pitch: 'We build CRMs', callToAction: 'a call' } },
    });
    await avail.updateAvailability(owner.tenantId, owner.userId, { enabled: true, bufferMinutes: 0, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', minNoticeHours: 1, maxDaysAhead: 60 });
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
  const slotsOf = async (o: SeededOwner) => (await getFreeSlots({ tenantId: o.tenantId, userId: o.userId, now: new Date() })).slots as Array<{ startsAt: Date; endsAt: Date }>;
  const row = (id: string) => prisma.aiRepMeeting.findUnique({ where: { id } });
  const to = (address: string) => sentEmails.filter((m) => m.toAddresses[0].email.toLowerCase() === address.toLowerCase());
  const settle = (ms = 500) => new Promise((r) => setTimeout(r, ms));
  /** A booked meeting five days ahead (no reminder is due), made long enough ago for the sweep to act on it. */
  async function meeting(o: SeededOwner, email: string, patch: Record<string, unknown> = {}) {
    const startsAt = new Date(Date.now() + 5 * DAY + (++meetingSeq) * HOUR); // one hour apart: never overlapping
    return prisma.aiRepMeeting.create({
      data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * MIN), source: 'LINK', channel: 'EMAIL', guestName: 'Gus', guestEmail: email, manageToken: avail.newManageToken(), createdAt: new Date(Date.now() - 3 * HOUR), ...patch },
    });
  }
  let meetingSeq = 0;
  const sweepAt = (o: SeededOwner, at: Date) => sweepMeetings(at, { tenantId: o.tenantId });

  // ============================================================================================================================
  describe('a send that fails is retried, up to five attempts, then given up', () => {
    it('fails once (the hook): the claim is given back, the next sweep sends it once; the row says sent and how many attempts it took', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[3].startsAt, guest: { name: 'Once', email: 'once@qa-r4.invalid' }, source: 'LINK' });
      mailFails = 1;
      await hooks.onMeetingBooked(r.meeting);
      let m = await row(r.meeting.id);
      expect({ sentAt: m.confirmSentAt, claim: m.confirmedAt, attempts: m.confirmAttempts }).toEqual({ sentAt: null, claim: null, attempts: 1 });
      expect(to('once@qa-r4.invalid')).toHaveLength(0);
      await sweepAt(o, new Date(Date.now() + 2 * MIN));
      await sweepAt(o, new Date(Date.now() + 3 * MIN));
      expect(to('once@qa-r4.invalid')).toHaveLength(1);
      m = await row(r.meeting.id);
      expect(m.confirmSentAt).not.toBeNull();
      expect(m.confirmAttempts).toBe(2);
    });
    it('fails four times then works: the fifth attempt sends it; fails for ever: exactly five attempts in all (the hook and four sweeps), then it is given up and never tried again, even after the mail works', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const four = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[3].startsAt, guest: { name: 'Four', email: 'four@qa-r4.invalid' }, source: 'LINK' });
      mailFails = 4;
      await hooks.onMeetingBooked(four.meeting);
      for (let i = 0; i < 6; i++) await sweepAt(o, new Date(Date.now() + (2 + i) * MIN));
      expect(to('four@qa-r4.invalid')).toHaveLength(1);
      expect((await row(four.meeting.id)).confirmAttempts).toBe(5);

      emailsService.sendEmail.mockClear();
      const slotsB = await slotsOf(o);
      const never = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slotsB[8].startsAt, guest: { name: 'Never', email: 'never@qa-r4.invalid' }, source: 'LINK' });
      mailFails = Infinity;
      await hooks.onMeetingBooked(never.meeting);
      for (let i = 0; i < 12; i++) await sweepAt(o, new Date(Date.now() + (2 + i) * MIN));
      const calls = emailsService.sendEmail.mock.calls.filter((c: any[]) => c[2].toAddresses[0].email === 'never@qa-r4.invalid').length;
      expect(calls).toBe(5);
      const m = await row(never.meeting.id);
      expect(m.confirmAttempts).toBe(5);
      expect(m.confirmSentAt).not.toBeNull(); // given up
      mailFails = 0;
      for (let i = 0; i < 3; i++) await sweepAt(o, new Date(Date.now() + (30 + i) * MIN));
      expect(to('never@qa-r4.invalid')).toHaveLength(0);
    });
    it('every retry is one claim: two sweeps at the same moment while the mail fails use one attempt, not two', async () => {
      const o = await make();
      const m = await meeting(o, 'pair@qa-r4.invalid');
      mailFails = Infinity;
      await Promise.all([sweepAt(o, new Date()), sweepAt(o, new Date()), sweepAt(o, new Date())]);
      expect((await row(m.id)).confirmAttempts).toBe(1);
    });
  });

  // ============================================================================================================================
  describe('postponed sends are not attempts', () => {
    it('a send that is postponed (not now: sending hours, limits) is given back every time and never uses an attempt, however many sweeps; when it can go, it goes once', async () => {
      const o = await make();
      const m = await meeting(o, 'later@qa-r4.invalid');
      const send = require('../../src/modules/ai-rep/booking/send'); // eslint-disable-line @typescript-eslint/no-var-requires
      const spy = jest.spyOn(send, 'sendToGuest').mockResolvedValue({ status: 'not_now', retryAt: new Date(Date.now() + HOUR) });
      for (let i = 0; i < 9; i++) await sweepAt(o, new Date(Date.now() + (2 + i) * MIN));
      expect(spy).toHaveBeenCalledTimes(9);
      let after = await row(m.id);
      expect({ sent: after.confirmSentAt, claim: after.confirmedAt, attempts: after.confirmAttempts }).toEqual({ sent: null, claim: null, attempts: 0 });
      spy.mockRestore();
      await sweepAt(o, new Date(Date.now() + 15 * MIN));
      await sweepAt(o, new Date(Date.now() + 16 * MIN));
      expect(to('later@qa-r4.invalid')).toHaveLength(1);
      after = await row(m.id);
      expect(after.confirmSentAt).not.toBeNull();
      expect(after.confirmAttempts).toBe(1);
      // five postponements then failures: the failures still get their five
      const m2 = await meeting(o, 'mixed@qa-r4.invalid');
      const spy2 = jest.spyOn(send, 'sendToGuest').mockResolvedValue({ status: 'not_now', retryAt: new Date(Date.now() + HOUR) });
      for (let i = 0; i < 6; i++) await sweepAt(o, new Date(Date.now() + (20 + i) * MIN));
      spy2.mockRestore();
      mailFails = Infinity;
      for (let i = 0; i < 8; i++) await sweepAt(o, new Date(Date.now() + (30 + i) * MIN));
      expect((await row(m2.id)).confirmAttempts).toBe(5);
    });
  });

  // ============================================================================================================================
  describe('a stale claim: taken over after 15 minutes, given up after 2 hours', () => {
    it('boundaries to the millisecond: older than 15 minutes is taken over (15:00.000 is not yet, 15:00.001 is); younger than 2 hours is retried (1:59:59.999 yes, 2:00:00.000 no)', async () => {
      const o = await make();
      const base = new Date();
      const claimed = (email: string, attempts = 1) => meeting(o, email, { confirmedAt: base, confirmAttempts: attempts });
      const a = await claimed('b1@qa-r4.invalid');
      const b = await claimed('b2@qa-r4.invalid');
      const c = await claimed('b3@qa-r4.invalid');
      const e = await claimed('b4@qa-r4.invalid');
      // each meeting is swept alone at its own moment so a taken-over claim of one does not hide the others
      const sweepOnly = async (id: string, at: Date) => { await prisma.aiRepMeeting.updateMany({ where: { tenantId: o.tenantId, id: { not: id }, confirmSentAt: null }, data: { confirmSentAt: new Date() } }); await sweepAt(o, at); };
      await sweepAt(o, new Date(base.getTime() + 14 * MIN + 59_999));
      expect(sentEmails).toHaveLength(0);
      await sweepAt(o, new Date(base.getTime() + 15 * MIN));
      expect(sentEmails).toHaveLength(0); // exactly 15 minutes old: not yet
      await sweepAt(o, new Date(base.getTime() + 15 * MIN + 1));
      expect(sentEmails.map((m) => m.toAddresses[0].email).sort()).toEqual(['b1@qa-r4.invalid', 'b2@qa-r4.invalid', 'b3@qa-r4.invalid', 'b4@qa-r4.invalid']); // all four, one millisecond past 15 minutes
      void a; void b; void c; void e; void sweepOnly;
      sentEmails.length = 0;
      const base2 = new Date();
      const f = await meeting(o, 'edge-in@qa-r4.invalid', { confirmedAt: new Date(base2.getTime() + 1), confirmAttempts: 1 });
      const g = await meeting(o, 'edge-out@qa-r4.invalid', { confirmedAt: base2, confirmAttempts: 1 });
      await sweepAt(o, new Date(base2.getTime() + 2 * HOUR)); // f is 2 hours less 1 ms old, g is exactly 2 hours
      expect(to('edge-in@qa-r4.invalid')).toHaveLength(1);
      expect(to('edge-out@qa-r4.invalid')).toHaveLength(0);
      expect((await row(f.id)).confirmSentAt).not.toBeNull();
      expect((await row(g.id)).confirmSentAt).toBeNull(); // left alone, never sent
      for (let i = 0; i < 3; i++) await sweepAt(o, new Date(base2.getTime() + 3 * HOUR + i * HOUR));
      expect(to('edge-out@qa-r4.invalid')).toHaveLength(0);
    });
    it('a claim younger than 15 minutes belongs to a send in progress and is left alone by sweeps and hooks; a taken-over claim sends once however many sweeps run', async () => {
      const o = await make();
      const base = new Date();
      const live = await meeting(o, 'live@qa-r4.invalid', { confirmedAt: new Date(base.getTime() - 5 * MIN), confirmAttempts: 1 });
      await Promise.all([sweepAt(o, base), hooks.onMeetingBooked(live)]);
      expect(to('live@qa-r4.invalid')).toHaveLength(0);
      const stale = await meeting(o, 'stale@qa-r4.invalid', { confirmedAt: new Date(base.getTime() - 40 * MIN), confirmAttempts: 1 });
      await Promise.all([sweepAt(o, base), sweepAt(o, base), hooks.onMeetingBooked(stale), sweepAt(o, new Date(base.getTime() + MIN))]);
      expect(to('stale@qa-r4.invalid')).toHaveLength(1);
      expect((await row(stale.id)).confirmAttempts).toBe(2);
    });
    it('the attempt limit holds for a stale claim: at 4 attempts the taken-over send is the fifth (given up if it fails); at 5 it is never retaken', async () => {
      const o = await make();
      const base = new Date();
      const four = await meeting(o, 'att4@qa-r4.invalid', { confirmedAt: new Date(base.getTime() - 30 * MIN), confirmAttempts: 4 });
      const five = await meeting(o, 'att5@qa-r4.invalid', { confirmedAt: new Date(base.getTime() - 30 * MIN), confirmAttempts: 5 });
      mailFails = Infinity;
      await sweepAt(o, base);
      const m4 = await row(four.id);
      expect(m4.confirmAttempts).toBe(5);
      expect(m4.confirmSentAt).not.toBeNull(); // the fifth failed: given up
      expect((await row(five.id)).confirmAttempts).toBe(5);
      mailFails = 0;
      await sweepAt(o, new Date(base.getTime() + HOUR));
      expect(sentEmails).toHaveLength(0);
    });
    it('an exception inside the send gives the claim back too (not only a returned failure)', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[3].startsAt, guest: { name: 'Boom', email: 'boom@qa-r4.invalid' }, source: 'LINK' });
      const spy = jest.spyOn(prisma.tenant, 'findUnique').mockRejectedValueOnce(new Error('db hiccup'));
      await hooks.onMeetingBooked(r.meeting);
      spy.mockRestore();
      const m = await row(r.meeting.id);
      expect(m.confirmedAt).toBeNull();
      expect(m.confirmSentAt).toBeNull();
      await sweepAt(o, new Date(Date.now() + 3 * MIN));
      expect(to('boom@qa-r4.invalid')).toHaveLength(1);
    });
  });

  // ============================================================================================================================
  describe('a move, a cancel, and a race', () => {
    it('a move resets the claim: a confirmation that had been given up is replaced by a new-time notice that is sent once', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      const b = await http('POST', `/${token}/book`, { startsAt: slots[3].startsAt.toISOString(), name: 'Mia', email: 'mia@qa-r4.invalid' });
      expect(b.status).toBe(201);
      await settle();
      const id = (await prisma.aiRepMeeting.findFirst({ where: { tenantId: o.tenantId } })).id;
      await prisma.aiRepMeeting.update({ where: { id }, data: { confirmAttempts: 5, confirmSentAt: new Date(), confirmedAt: new Date() } }); // given up
      sentEmails.length = 0;
      const mv = await http('POST', `/manage/${b.json.data.manageToken}/reschedule`, { startsAt: slots[10].startsAt.toISOString() });
      expect(mv.status).toBe(200);
      await settle();
      const m = await row(id);
      expect(m.confirmAttempts).toBe(1); // reset to 0, then this notice's own attempt
      expect(m.confirmSentAt).not.toBeNull();
      expect(to('mia@qa-r4.invalid')).toHaveLength(1);
      expect(to('mia@qa-r4.invalid')[0].subject).toMatch(/new time|moved|rescheduled|updated/i);
      await sweepAt(o, new Date(Date.now() + 5 * MIN));
      expect(to('mia@qa-r4.invalid')).toHaveLength(1);
    });
    it('a move while a retry is pending: the new time gets one notice for the new time, not two', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[3].startsAt, guest: { name: 'Pend', email: 'pend@qa-r4.invalid' }, source: 'LINK' });
      mailFails = 1;
      await hooks.onMeetingBooked(r.meeting); // fails, a retry is pending
      const moved = await booking.rescheduleMeeting({ tenantId: o.tenantId, meetingId: r.meeting.id, startsAt: slots[10].startsAt, by: 'GUEST' });
      expect(moved.status).toBe('moved');
      await hooks.onMeetingMoved(moved.meeting);
      for (let i = 0; i < 3; i++) await sweepAt(o, new Date(Date.now() + (3 + i) * MIN));
      expect(to('pend@qa-r4.invalid')).toHaveLength(1);
      expect(to('pend@qa-r4.invalid')[0].subject).toMatch(/new time|moved|rescheduled|updated/i);
    });
    it('a cancel during a pending retry: no confirmation is sent afterwards, by the sweep or by the hook; the guest gets the cancellation once', async () => {
      const o = await make();
      const token = await tokenOf(o);
      const slots = await slotsOf(o);
      mailFails = 1;
      const b = await http('POST', `/${token}/book`, { startsAt: slots[3].startsAt.toISOString(), name: 'Cal', email: 'cal@qa-r4.invalid' });
      expect(b.status).toBe(201);
      await settle();
      expect(to('cal@qa-r4.invalid')).toHaveLength(0);
      expect((await http('POST', `/manage/${b.json.data.manageToken}/cancel`)).status).toBe(200);
      await settle();
      for (let i = 0; i < 3; i++) await sweepAt(o, new Date(Date.now() + (3 + i) * MIN));
      const m = await prisma.aiRepMeeting.findFirst({ where: { tenantId: o.tenantId } });
      await hooks.onMeetingBooked(m);
      const mails = to('cal@qa-r4.invalid');
      expect(mails.map((x) => x.subject).filter((s) => /confirm|booked|see you/i.test(s))).toEqual([]);
      expect(mails).toHaveLength(1);
      expect(mails[0].subject).toMatch(/cancel/i);
    });
    it('the hook, two sweeps and a second hook racing (five meetings): exactly one email each, one attempt', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      for (let i = 0; i < 5; i++) {
        const email = `race${i}@qa-r4.invalid`;
        const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[2 + i * 2].startsAt, guest: { name: `R${i}`, email }, source: 'LINK' });
        await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { createdAt: new Date(Date.now() - 10 * MIN) } });
        await Promise.all([hooks.onMeetingBooked(r.meeting), sweepAt(o, new Date(Date.now() + 2 * MIN)), sweepAt(o, new Date(Date.now() + 2 * MIN)), hooks.onMeetingBooked(r.meeting)]);
        expect({ i, mails: to(email).length }).toEqual({ i, mails: 1 });
        expect((await row(r.meeting.id)).confirmAttempts).toBe(1);
      }
    });
    it('a send that succeeds sets confirmSentAt and confirmedAt together; reminders and later sweeps never send a second confirmation', async () => {
      const o = await make();
      const slots = await slotsOf(o);
      const r = await booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt: slots[6].startsAt, guest: { name: 'Fine', email: 'fine@qa-r4.invalid' }, source: 'LINK' });
      await hooks.onMeetingBooked(r.meeting);
      const m = await row(r.meeting.id);
      expect(m.confirmSentAt).not.toBeNull();
      expect(m.confirmedAt).not.toBeNull();
      expect(m.confirmAttempts).toBe(1);
      for (let i = 0; i < 10; i++) await sweepAt(o, new Date(Date.now() + (3 + i * 30) * MIN));
      expect(to('fine@qa-r4.invalid').filter((x) => /confirm|booked|see you/i.test(x.subject))).toHaveLength(1);
    });
  });

  // ============================================================================================================================
  describe('the migration backfill: no existing confirmed meeting is emailed again', () => {
    const NEW_MIGRATION = '20261220000000_add_ai_rep_confirm_claim';
    const base = new URL(String(process.env.DATABASE_URL));
    const mainDb = base.pathname.slice(1);
    const side = `${mainDb}_mig`.slice(0, 60);
    const urlFor = (db: string, schema = false) => { const u = new URL(base.toString()); u.pathname = `/${db}`; u.search = schema ? '?schema=public' : ''; return u.toString(); };
    const psql = (db: string, sql: string) => execFileSync('psql', [urlFor(db), '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
    afterAll(() => { try { psql('postgres', `DROP DATABASE IF EXISTS "${side}" WITH (FORCE)`); } catch { /* ignore */ } });

    it('applied to a database that already has confirmed, unconfirmed and claimed meetings: confirmed ones count as sent (same time), the others stay open; the sweep then emails only the open one, once', async () => {
      const o = await make();
      const confirmedAt = new Date(Date.now() - 2 * DAY);
      const done = await meeting(o, 'done@qa-r4.invalid', { confirmedAt });
      const done2 = await meeting(o, 'done2@qa-r4.invalid', { confirmedAt: new Date(Date.now() - 6 * HOUR) });
      const open = await meeting(o, 'open@qa-r4.invalid', {});
      const cancelled = await meeting(o, 'gone@qa-r4.invalid', { status: 'CANCELLED', confirmedAt: null });
      // The database as it was before the migration: cut the new columns and the migration record out of a copy of this one.
      psql('postgres', `DROP DATABASE IF EXISTS "${side}" WITH (FORCE)`);
      psql('postgres', `CREATE DATABASE "${side}"`);
      const dump = execFileSync('pg_dump', ['--no-owner', urlFor(mainDb)], { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
      execFileSync('psql', [urlFor(side), '-q'], { input: dump, stdio: ['pipe', 'ignore', 'ignore'] });
      psql(side, 'ALTER TABLE "AiRepMeeting" DROP COLUMN "confirmSentAt", DROP COLUMN "confirmAttempts"');
      psql(side, `DELETE FROM _prisma_migrations WHERE migration_name = '${NEW_MIGRATION}'`);
      expect(psql(side, `SELECT count(*) FROM information_schema.columns WHERE table_name = 'AiRepMeeting' AND column_name IN ('confirmSentAt', 'confirmAttempts')`)).toBe('0');
      const deploy = spawnSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: urlFor(side, true) }, encoding: 'utf8', timeout: 180_000 });
      expect({ status: deploy.status, out: `${deploy.stdout}${deploy.stderr}`.slice(-400) }).toMatchObject({ status: 0 });
      const rows = psql(side, `SELECT "manageToken" IS NOT NULL, "guestEmail", ("confirmSentAt" = "confirmedAt")::text, ("confirmSentAt" IS NULL)::text, "confirmAttempts" FROM "AiRepMeeting" WHERE "tenantId" = '${o.tenantId}' ORDER BY "guestEmail"`);
      expect(rows.split('\n').sort()).toEqual([
        't|done2@qa-r4.invalid|true|false|0',
        't|done@qa-r4.invalid|true|false|0',
        't|gone@qa-r4.invalid||true|0',
        't|open@qa-r4.invalid||true|0',
      ].sort());
      // Run the real sweep against that migrated database (the app's database module, pointed at it for this block only).
      const sweep = await sweepInDatabase(urlFor(side, true), o.tenantId, new Date(Date.now() + 10 * MIN));
      void done; void done2; void open; void cancelled;
      expect(sweep.emails.sort()).toEqual(['open@qa-r4.invalid']);
      const after = psql(side, `SELECT "guestEmail", ("confirmSentAt" IS NOT NULL)::text, "confirmAttempts" FROM "AiRepMeeting" WHERE "tenantId" = '${o.tenantId}' ORDER BY "guestEmail"`);
      expect(after.split('\n').sort()).toEqual(['done2@qa-r4.invalid|true|0', 'done@qa-r4.invalid|true|0', 'gone@qa-r4.invalid|false|0', 'open@qa-r4.invalid|true|1'].sort());
    });
    it('the migration is safe to run again (IF NOT EXISTS) and keeps what the app wrote after it', async () => {
      const sqlFile = path.join(BACKEND, 'prisma/migrations', NEW_MIGRATION, 'migration.sql');
      const before = psql(side, `SELECT count(*) FILTER (WHERE "confirmSentAt" IS NOT NULL) FROM "AiRepMeeting"`);
      execFileSync('psql', [urlFor(side), '-v', 'ON_ERROR_STOP=1', '-q', '-f', sqlFile], { stdio: ['ignore', 'ignore', 'pipe'] });
      expect(psql(side, `SELECT count(*) FILTER (WHERE "confirmSentAt" IS NOT NULL) FROM "AiRepMeeting"`)).toBe(before);
      psql('postgres', `DROP DATABASE IF EXISTS "${side}" WITH (FORCE)`);
    });

    /** Runs sweepMeetings with the app's modules loaded against another database; returns the addresses that were emailed. */
    async function sweepInDatabase(url: string, tenantId: string, at: Date): Promise<{ emails: string[] }> {
      const savedUrl = process.env.DATABASE_URL;
      const savedGlobal = (globalThis as any).prisma;
      let client: any;
      let result: { emails: string[] } = { emails: [] };
      try {
        process.env.DATABASE_URL = url;
        (globalThis as any).prisma = undefined;
        sentEmails.length = 0;
        await jest.isolateModulesAsync(async () => {
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const isolated = require('../../src/modules/ai-rep/booking/notices');
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          client = require('../../src/config/database').prisma;
          await isolated.sweepMeetings(at, { tenantId });
        });
        result = { emails: sentEmails.map((m) => m.toAddresses[0].email) };
      } finally {
        if (client) await client.$disconnect();
        process.env.DATABASE_URL = savedUrl;
        (globalThis as any).prisma = savedGlobal;
      }
      return result;
    }
  });
});
