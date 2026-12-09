/**
 * Phase 4 booking fixes round 1, against a real throwaway database: caps on messages about meetings (per address and per
 * link), guest notices not using the AI allowance, the three-open limit by person, reminder rules, the lists the screens
 * count, and the overlap rule with and without the btree_gist extension.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
const mailboxTenants = new Map<string, string>();
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: async (userId: string) => (mailboxTenants.has(userId) ? { tenantId: mailboxTenants.get(userId), smtp: { host: 'smtp.local', user: 'qa', pass: 'qa' } } : null) },
}));
const sent: any[] = [];
jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: { sendEmail: jest.fn(async (_t: string, _u: string, data: any) => { sent.push(data); return { id: `em-${sent.length}` }; }) },
}));

const d = dbEnabled() ? describe : describe.skip;
const HOUR = 3_600_000;

d('booking fixes round 1 (database)', () => {
  jest.setTimeout(120_000);
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const booking = require('../../src/modules/ai-rep/booking/booking.service');
  const limits = require('../../src/modules/ai-rep/booking/limits');
  const { sendNotice, sweepMeetings } = require('../../src/modules/ai-rep/booking/notices');
  const { readUsage } = require('../../src/modules/ai-agent/agent-limits');
  const rule = require('../../src/modules/ai-rep/booking/overlap-rule');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const owners: SeededOwner[] = [];
  const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
  const T = (hhmm: string, day = '2026-12-10') => new Date(`${day}T${hhmm}:00Z`);

  afterAll(async () => {
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  beforeEach(() => { sent.length = 0; });

  async function make(settings: Record<string, unknown> = {}) {
    const o = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(o);
    mailboxTenants.set(o.userId, o.tenantId);
    await prisma.aiRepSettings.create({ data: { tenantId: o.tenantId, enabled: true, bookingEnabled: true, quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxPerLeadPerDay: 50, ...settings } });
    await avail.updateAvailability(o.tenantId, o.userId, { enabled: true, bufferMinutes: 0, maxDaysAhead: 30, minNoticeHours: 0 });
    return o;
  }
  const book = (o: SeededOwner, startsAt: Date, email: string, extra: Record<string, unknown> = {}) =>
    booking.bookMeeting({ tenantId: o.tenantId, ownerUserId: o.userId, startsAt, guest: { name: 'Pat', email }, source: 'LINK', now: NOW, ...extra });
  const to = (address: string) => sent.filter((m) => m.toAddresses[0].email === address);
  const slotN = (n: number) => new Date(T('14:00').getTime() + n * 30 * 60_000); // 09:00 EST on Thursday and every half hour after

  describe('messages about meetings are capped', () => {
    it('one address gets at most 4 notices a day, however the address is written, and other addresses are not affected', async () => {
      const o = await make();
      const made = await Promise.all([0, 1].map(async (i) => (await book(o, slotN(i), 'victim@x-qa.invalid')).meeting));
      for (const m of made) { await sendNotice(m, 'CONFIRMATION', NOW); await sendNotice(m, 'CANCELLED', NOW); await sendNotice(m, 'REMINDER_1', NOW); }
      expect(to('victim@x-qa.invalid')).toHaveLength(4);
      const other = (await book(o, slotN(5), 'other@x-qa.invalid')).meeting;
      expect((await sendNotice(other, 'CONFIRMATION', NOW)).status).toBe('sent');
      // a differently written address of the same person shares the count
      const tagged = (await book(o, slotN(6), 'Victim+spam@X-QA.invalid')).meeting;
      expect((await sendNotice(tagged, 'CONFIRMATION', NOW)).status).toBe('blocked');
      expect(sent.filter((m) => /victim/i.test(m.toAddresses[0].email))).toHaveLength(4);
    });
    it('the count starts again the next day and is per business', async () => {
      const o = await make();
      const p = await make();
      const m = (await book(o, slotN(0), 'again@x-qa.invalid')).meeting;
      for (let i = 0; i < 6; i++) await sendNotice(m, 'REMINDER_1', NOW);
      expect(to('again@x-qa.invalid')).toHaveLength(4);
      await sendNotice(m, 'REMINDER_1', new Date(NOW.getTime() + 24 * HOUR));
      expect(to('again@x-qa.invalid')).toHaveLength(5);
      const theirs = (await book(p, slotN(0), 'again@x-qa.invalid')).meeting;
      expect((await sendNotice(theirs, 'CONFIRMATION', NOW)).status).toBe('sent');
    });
    it('a notice that could not go out does not use up a place', async () => {
      const o = await make();
      mailboxTenants.delete(o.userId);
      const m = (await book(o, slotN(0), 'retry@x-qa.invalid')).meeting;
      for (let i = 0; i < 6; i++) expect((await sendNotice(m, 'CONFIRMATION', NOW)).status).toBe('blocked');
      expect(await limits.noticesToday(o.tenantId, 'ADDRESS', limits.addressKey('retry@x-qa.invalid'), NOW)).toBe(0);
      mailboxTenants.set(o.userId, o.tenantId);
      expect((await sendNotice(m, 'CONFIRMATION', NOW)).status).toBe('sent');
    });
    it('only the address hash is stored, never the address', async () => {
      const o = await make();
      const m = (await book(o, slotN(0), 'hidden@x-qa.invalid')).meeting;
      await sendNotice(m, 'CONFIRMATION', NOW);
      const rows = await prisma.aiRepNoticeCap.findMany({ where: { tenantId: o.tenantId } });
      expect(JSON.stringify(rows)).not.toContain('hidden');
      expect(rows.some((r: any) => r.scope === 'ADDRESS' && r.count === 1)).toBe(true);
    });
    it('a link that reached its daily limit refuses politely; another link is not affected', async () => {
      const o = await make();
      const p = await make();
      const row = await avail.getAvailability(o.tenantId, o.userId);
      await prisma.aiRepNoticeCap.create({ data: { tenantId: o.tenantId, scope: 'LINK', key: row.id, day: limits.dayKey(NOW), count: limits.MAX_BOOKINGS_PER_LINK_PER_DAY } });
      const refused = await book(o, slotN(0), 'late@x-qa.invalid');
      expect(refused).toMatchObject({ status: 'refused' });
      expect(refused.reason).toMatch(/limit for today/i);
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: o.tenantId } })).toBe(0);
      expect((await book(p, slotN(0), 'late@x-qa.invalid')).status).toBe('booked');
      // a person's own booking of a lead is not under the public link's cap
      const lead = await prisma.lead.create({ data: { tenantId: o.tenantId, firstName: 'Lee', lastName: 'Lead', email: 'lee@x-qa.invalid' } });
      expect((await book(o, slotN(1), 'lee@x-qa.invalid', { leadId: lead.id, source: 'EMAIL' })).status).toBe('booked');
    });
    it('twelve bookings from one address in a day (booked and cancelled) is the most; the next is refused', async () => {
      const o = await make();
      for (let i = 0; i < 12; i++) {
        await prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(NOW.getTime() + (30 + i) * HOUR), endsAt: new Date(NOW.getTime() + (30 + i) * HOUR + 1_800_000), status: 'CANCELLED', source: 'LINK', guestName: 'P', guestEmail: 'Pest+' + i + '@x-qa.invalid', manageToken: randomUUID().replace(/-/g, ''), createdAt: new Date(NOW.getTime() - HOUR) } });
      }
      const r = await book(o, slotN(0), 'pest@x-qa.invalid');
      expect(r.status).toBe('refused');
      expect(r.reason).toMatch(/lot of bookings/i);
      expect((await book(o, slotN(0), 'someone@x-qa.invalid')).status).toBe('booked');
    });
  });

  describe('guest notices are not AI outreach', () => {
    it('they do not use the business\'s daily AI email allowance, and are sent even when it is used up', async () => {
      const o = await make({ maxPerTenantPerDay: 1 });
      const scope = `ai-rep:${o.tenantId}`;
      const before = await readUsage('emails', scope);
      for (let i = 0; i < 3; i++) expect((await sendNotice((await book(o, slotN(i), `g${i}@x-qa.invalid`)).meeting, 'CONFIRMATION', NOW)).status).toBe('sent');
      expect(await readUsage('emails', scope)).toBe(before);
      expect(sent).toHaveLength(3);
    });
  });

  describe('the open-meetings limit', () => {
    it('is by person (capitals, +tag, dots), and ten at the same moment get three', async () => {
      const o = await make();
      const variants = ['bob@gmail.com', 'BOB@gmail.com', 'b.o.b@gmail.com', 'bob+two@GoogleMail.com', 'bob+three@gmail.com'];
      const out = await Promise.all(variants.concat(variants).map((e, i) => book(o, slotN(i), e)));
      expect(out.filter((r: any) => r.status === 'booked')).toHaveLength(3);
      for (const r of out.filter((x: any) => x.status === 'refused')) expect(r.reason).toMatch(/already have 3 upcoming/);
    });
    it('does not apply to the owner or the AI booking a lead (only to the public link)', async () => {
      const o = await make();
      for (let i = 0; i < 5; i++) expect((await book(o, slotN(i), 'same@x-qa.invalid', { source: 'OWNER' })).status).toBe('booked');
    });
  });

  describe('reminders', () => {
    const at = (iso: string) => new Date(iso);
    async function meetingAt(o: SeededOwner, startsAt: Date, createdAt: Date, leadEmail: string) {
      const r = await book(o, startsAt, leadEmail, { now: new Date(startsAt.getTime() - 30 * HOUR) });
      expect(r.status).toBe('booked');
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { createdAt, confirmedAt: createdAt, confirmSentAt: createdAt } });
      return prisma.aiRepMeeting.findUnique({ where: { id: r.meeting.id } });
    }
    it('a meeting booked less than about 20 hours ahead gets no "24 hour" reminder, but still the 1 hour one', async () => {
      const o = await make();
      const start = T('19:00'); // Thursday 14:00 Toronto
      const m = await meetingAt(o, start, new Date(start.getTime() - 10 * HOUR), 'soon@x-qa.invalid');
      await sweepMeetings(new Date(start.getTime() - 9 * HOUR), { tenantId: o.tenantId });
      expect(sent).toHaveLength(0);
      expect((await prisma.aiRepMeeting.findUnique({ where: { id: m.id } })).reminder24SentAt).not.toBeNull(); // given up, not retried every minute
      await sweepMeetings(new Date(start.getTime() - 40 * 60_000), { tenantId: o.tenantId });
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toMatch(/in an hour/);
    });
    it('a meeting booked days ahead gets "tomorrow" the day before, never "today"', async () => {
      const o = await make();
      const start = T('15:00');
      await meetingAt(o, start, new Date(start.getTime() - 5 * 24 * HOUR), 'later@x-qa.invalid');
      await sweepMeetings(new Date(start.getTime() - 23 * HOUR), { tenantId: o.tenantId });
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toMatch(/tomorrow/i);
      expect(sent[0].bodyText).not.toMatch(/\btoday\b/);
    });
  });

  describe('lists the screens count', () => {
    it('upcoming is booked and in the future only, soonest first; past is the newest first even past 200', async () => {
      const o = await make();
      const base = new Date('2026-01-01T15:00:00Z').getTime();
      await prisma.aiRepMeeting.createMany({ data: Array.from({ length: 210 }, (_, i) => ({ id: randomUUID(), tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(base + i * HOUR), endsAt: new Date(base + i * HOUR + 1_800_000), source: 'LINK', guestName: `P${i}`, manageToken: randomUUID().replace(/-/g, ''), updatedAt: new Date() })) });
      const future = new Date(Date.now() + 5 * 24 * HOUR);
      await prisma.aiRepMeeting.createMany({ data: [
        { id: randomUUID(), tenantId: o.tenantId, ownerUserId: o.userId, startsAt: future, endsAt: new Date(future.getTime() + 1_800_000), source: 'LINK', guestName: 'F1', manageToken: randomUUID().replace(/-/g, ''), updatedAt: new Date() },
        { id: randomUUID(), tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date(future.getTime() + 3 * HOUR), endsAt: new Date(future.getTime() + 3 * HOUR + 1_800_000), source: 'LINK', status: 'CANCELLED', guestName: 'F2 cancelled', manageToken: randomUUID().replace(/-/g, ''), updatedAt: new Date() },
      ] });
      const now = new Date();
      const up = await booking.listMeetings({ tenantId: o.tenantId, after: now, status: 'BOOKED' });
      expect(up.map((m: any) => m.guestName)).toEqual(['F1']);
      const past = await booking.listMeetings({ tenantId: o.tenantId, to: now, order: 'desc', limit: 3 });
      expect(past.map((m: any) => m.guestName)).toEqual(['P209', 'P208', 'P207']);
    });
  });

  describe('round 3', () => {
    it('the link cap is used only by bookings that happen: refused and taken attempts give the place back', async () => {
      const o = await make();
      const row = await avail.getAvailability(o.tenantId, o.userId);
      expect((await book(o, slotN(0), 'first@x-qa.invalid')).status).toBe('booked');
      for (let i = 0; i < 5; i++) expect((await book(o, slotN(0), `late${i}@x-qa.invalid`)).status).toBe('taken');
      expect(await limits.noticesToday(o.tenantId, 'LINK', row.id, NOW)).toBe(1);
      await book(o, new Date('nope'), 'bad@x-qa.invalid');
      expect(await limits.noticesToday(o.tenantId, 'LINK', row.id, NOW)).toBe(1);
    });
    it('the AI booking from a call is held to the three-open limit inside the lock, ten at once make three', async () => {
      const o = await make();
      const lead = await prisma.lead.create({ data: { tenantId: o.tenantId, firstName: 'Cal', lastName: 'Ler', email: 'cal@x-qa.invalid' } });
      const out = await Promise.all(Array.from({ length: 10 }, (_, i) => book(o, slotN(i), 'cal@x-qa.invalid', { leadId: lead.id, source: 'CALL' })));
      expect(out.filter((r: any) => r.status === 'booked')).toHaveLength(3);
      for (const r of out.filter((x: any) => x.status === 'refused')) expect(r.reason).toMatch(/already upcoming meetings/);
    });
    it('maintenance removes counter rows older than two days and keeps the rest', async () => {
      const o = await make();
      const mk = (day: string, key: string) => prisma.aiRepNoticeCap.create({ data: { tenantId: o.tenantId, scope: 'ADDRESS', key, day, count: 1 } });
      await mk('2026-12-01', 'old'); await mk('2026-12-07', 'edge'); await mk('2026-12-09', 'today');
      await limits.purgeNoticeCaps(NOW);
      expect((await prisma.aiRepNoticeCap.findMany({ where: { tenantId: o.tenantId } })).map((r: any) => r.key).sort()).toEqual(['edge', 'today']);
    });
    it('a moved meeting gets no 24 hour reminder unless it is about 20 hours after the move, and never within 30 minutes of the move notice', async () => {
      const o = await make();
      const start = T('19:00'); // Thursday 14:00 Toronto
      const r = await book(o, start, 'mv@x-qa.invalid', { now: new Date(start.getTime() - 3 * 24 * HOUR) });
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { createdAt: new Date(start.getTime() - 3 * 24 * HOUR), confirmedAt: new Date(start.getTime() - 3 * 24 * HOUR), confirmSentAt: new Date(start.getTime() - 3 * 24 * HOUR) } });
      // moved 10 hours before the start
      const moveAt = new Date(start.getTime() - 10 * HOUR);
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { rescheduledCount: 1, confirmedAt: moveAt, confirmSentAt: moveAt, reminder24SentAt: null, reminder1SentAt: null } });
      await sweepMeetings(new Date(start.getTime() - 9 * HOUR), { tenantId: o.tenantId });
      expect(sent).toHaveLength(0);
      // moved with the confirmation not yet sent, the sweep sends it and no reminder alongside
      await prisma.aiRepMeeting.update({ where: { id: r.meeting.id }, data: { confirmedAt: null, confirmSentAt: null, reminder24SentAt: null } });
      await sweepMeetings(new Date(start.getTime() - 23 * HOUR), { tenantId: o.tenantId });
      expect(sent.map((m: any) => m.subject).join('|')).not.toMatch(/Reminder/);
    });
  });

  describe('round 4: confirmations are retried, once, and a bounded number of times', () => {
    it('a failed send gives the claim back and is retried; a permanently failing address stops after 5 tries; a stale claim is taken over once', async () => {
      const o = await make();
      const m = (await book(o, slotN(0), 'flaky@x-qa.invalid')).meeting;
      await prisma.aiRepMeeting.update({ where: { id: m.id }, data: { createdAt: new Date(NOW.getTime() - 60 * 60_000) } });
      const mod = require('../../src/modules/emails/emails.service');
      mod.emailsService.sendEmail.mockImplementation(async () => { throw new Error('smtp down'); });
      try {
        for (let i = 0; i < 8; i++) await sweepMeetings(new Date(NOW.getTime() + i * 60_000), { tenantId: o.tenantId });
        const row = await prisma.aiRepMeeting.findUnique({ where: { id: m.id } });
        expect(row.confirmAttempts).toBe(5); // bounded
        expect(row.confirmSentAt).not.toBeNull(); // given up, no more sweeps
      } finally {
        mod.emailsService.sendEmail.mockImplementation(async (_t: string, _u: string, data: any) => { sent.push(data); return { id: 'em' }; });
      }
      // a claim whose owner stopped: retried after 15 minutes, once
      const m2 = (await book(o, T('15:00', '2026-12-14'), 'stuck@x-qa.invalid')).meeting;
      await prisma.aiRepMeeting.update({ where: { id: m2.id }, data: { createdAt: new Date(NOW.getTime() - 60 * 60_000), confirmedAt: new Date(NOW.getTime() - 20 * 60_000) } });
      await Promise.all([sweepMeetings(NOW, { tenantId: o.tenantId }), sweepMeetings(NOW, { tenantId: o.tenantId })]);
      expect(to('stuck@x-qa.invalid')).toHaveLength(1);
    });
  });

  describe('the database overlap rule (btree_gist)', () => {
    const migration = path.join(__dirname, '../../prisma/migrations/20261217000000_add_ai_rep_booking/migration.sql');
    const root = (process.env.DATABASE_URL as string).replace(/\/[^/?]+(\?.*)?$/, '');
    const psql = (db: string, args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync('psql', [`${root}/${db}`, '-v', 'ON_ERROR_STOP=1', '-q', '-At', ...args], { stdio: 'pipe', env: { ...process.env, ...env } }).toString().trim();
    const scratch = `p4_overlap_${randomUUID().slice(0, 8)}`;
    afterAll(() => { try { psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${scratch}`]); } catch { /* best effort */ } });

    it('where the extension cannot be installed the migration still succeeds, says so, and the app warns once with the steps', async () => {
      psql('postgres', ['-c', `CREATE DATABASE ${scratch}`]);
      psql(scratch, ['-c', 'CREATE TABLE "AiRepEnrollment" (id text); CREATE TABLE "AiRepSettings" (id text);']);
      // The role cannot install it: the statement fails, as it does for a role without the privilege.
      const text = fs.readFileSync(migration, 'utf8').replace('CREATE EXTENSION IF NOT EXISTS btree_gist;', 'CREATE EXTENSION btree_gist_not_available_zzz;');
      const file = path.join(require('os').tmpdir(), `${scratch}.sql`);
      fs.writeFileSync(file, text);
      expect(() => psql(scratch, ['-f', file])).not.toThrow();
      expect(psql(scratch, ['-c', `SELECT count(*) FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap'`])).toBe('0');
      expect(psql(scratch, ['-c', `SELECT obj_description('"AiRepMeeting"'::regclass)`])).toMatch(/overlap rule MISSING.*npm run booking:add-overlap-rule/);
      // Run again: nothing breaks.
      expect(() => psql(scratch, ['-f', file])).not.toThrow();
      // The startup check reports it once, with the steps.
      const { PrismaClient } = require('@prisma/client');
      const other = new PrismaClient({ datasources: { db: { url: `${root}/${scratch}` } } });
      const warn = jest.fn();
      rule.resetOverlapWarningForTests();
      expect(await rule.warnIfOverlapRuleMissing(other, { warn })).toBe('missing');
      expect(await rule.warnIfOverlapRuleMissing(other, { warn })).toBe('missing');
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(/btree_gist.*npm run booking:add-overlap-rule/);
      await other.$disconnect();
    });

    it('after the extension is installed, the script adds the rule (and can run again), and the rule holds', async () => {
      psql(scratch, ['-c', 'CREATE EXTENSION IF NOT EXISTS btree_gist']);
      const env = { DATABASE_URL: `${root}/${scratch}` };
      const run = () => execFileSync('node', ['scripts/add-booking-overlap-rule.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, ...env }, stdio: 'pipe' }).toString();
      expect(run()).toMatch(/in place/);
      expect(run()).toMatch(/in place/);
      expect(psql(scratch, ['-c', `SELECT count(*) FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap'`])).toBe('1');
      expect(psql(scratch, ['-c', `SELECT obj_description('"AiRepMeeting"'::regclass)`])).toMatch(/installed/);
      const insert = (id: string, a: string, b: string) => psql(scratch, ['-c', `INSERT INTO "AiRepMeeting" (id,"tenantId","ownerUserId","startsAt","endsAt",status,source,"guestName","manageToken","updatedAt") VALUES ('${id}','t','u','${a}','${b}','BOOKED','LINK','g','${id}',now())`]);
      insert('m1', '2026-12-10 15:00', '2026-12-10 15:30');
      expect(() => insert('m2', '2026-12-10 15:15', '2026-12-10 15:45')).toThrow();
      const { PrismaClient } = require('@prisma/client');
      const other = new PrismaClient({ datasources: { db: { url: `${root}/${scratch}` } } });
      expect(await rule.overlapRuleState(other)).toBe('installed');
      await other.$disconnect();
    });

    it('the script says what to do when the extension is still missing', () => {
      const db2 = `${scratch}_b`;
      psql('postgres', ['-c', `CREATE DATABASE ${db2}`]);
      try {
        psql(db2, ['-c', 'CREATE TABLE "AiRepMeeting" (id text)']);
        let out = '';
        try {
          execFileSync('node', ['scripts/add-booking-overlap-rule.js'], { cwd: path.join(__dirname, '../..'), env: { ...process.env, DATABASE_URL: `${root}/${db2}` }, stdio: 'pipe' });
        } catch (e: any) { out = `${e.stderr}`; expect(e.status).toBe(2); }
        expect(out).toMatch(/btree_gist is not installed.*CREATE EXTENSION/);
      } finally {
        psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${db2}`]);
      }
    });
  });
});
