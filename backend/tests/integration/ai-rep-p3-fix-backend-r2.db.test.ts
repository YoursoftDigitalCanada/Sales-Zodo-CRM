/**
 * AI Rep P3 fixes round 2 (backend), against a throwaway database (AI_REP_QA_DATABASE_URL = DATABASE_URL), Twilio mocked.
 * Ownership checks that fail closed and page through lists; a refused number is never asked twice in a step and every
 * retry backs off and ends; wake-ups are re-armed on resume; batches take a couple of rows per tenant.
 */
import { randomUUID } from 'crypto';
import { cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));

const d = dbEnabled() ? describe : describe.skip;

d('P3 fixes round 2 (backend)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-fix.example';
  const { prisma } = require('../../src/config/database');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { settleOrphanCalls } = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const { aiRepService } = require('../../src/modules/ai-rep/ai-rep.service');
  const { rearmMessageWakeups } = require('../../src/modules/ai-rep/ai-rep.wakeups');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  type Call = { method: string; url: string; form: URLSearchParams };
  type Reply = { status: number; body?: unknown; raw?: string } | 'timeout';
  const calls: Call[] = [];
  let handler: (c: Call) => Reply = () => ({ status: 201, body: {} });
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const posts = () => calls.filter((c) => c.method === 'POST');

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const call = { method: init.method ?? 'GET', url: String(input), form: new URLSearchParams(String(init.body ?? '')) };
      calls.push(call);
      const r = handler(call);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      if (r.raw !== undefined) return new Response(r.raw, { status: r.status });
      const body = r.status < 300 && call.method === 'POST' && r.body && Object.keys(r.body as object).length === 0 ? { sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' } : r.body;
      return new Response(JSON.stringify(body), { status: r.status });
    });
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    await prisma.aiRepCall.deleteMany({ where: { tenantId: { in: tenants } } });
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    handler = () => ({ status: 201, body: {} });
  });
  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, conn.saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  const planOver = (extra: any = {}) => ({
    plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }],
    sendDays: [0, 1, 2, 3, 4, 5, 6],
    knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] },
    ...extra,
  });
  const prep = (s: any, extra: any = {}) =>
    prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS', leaseUntil: null, ...extra } });

  // ---------------------------------------------------------------------------------------------------------------
  describe('sender ownership fails closed and pages', () => {
    const ACCOUNT = `AC${'6'.repeat(32)}`;
    const creds = { accountSid: ACCOUNT, authToken: 'p3fix-r2-token-0123456789abcdef' };
    const verify = (senders: any) => conn.verifySendersOwnership(creds, senders);
    const numbers = (r: Reply | ((c: Call) => Reply)) => (c: Call): Reply => (c.url.includes('/IncomingPhoneNumbers') ? (typeof r === 'function' ? r(c) : r) : { status: 200, body: {} });

    it('an unknown answer shape, an error object, HTML and a substring match are all refused; only the exact number confirms', async () => {
      const N = '+14165558801';
      for (const r of [{ status: 200, body: { unexpected: 1 } }, { status: 200, body: {} }, { status: 200, body: { code: 20003, status: 401 } }, { status: 200, raw: '<html></html>' }, { status: 200, body: { incoming_phone_numbers: [{ phone_number: `${N}9` }] } }] as Reply[]) {
        handler = numbers(r);
        await expect(verify({ smsFrom: N })).rejects.toThrow();
      }
      handler = numbers({ status: 200, body: { incoming_phone_numbers: [{ phone_number: N }] } });
      await expect(verify({ smsFrom: N })).resolves.toBeUndefined();
    });
    it('the unknown-shape refusal is a "could not verify, try again", not "does not belong"', async () => {
      handler = numbers({ status: 200, body: { unexpected: 1 } });
      await expect(verify({ smsFrom: '+14165558802' })).rejects.toThrow(/could not be verified|try again/i);
      await expect(verify({ smsFrom: '+14165558802' })).rejects.not.toThrow(/does not belong/);
    });
    it('the exact number is asked for, and a number on a later page is found (pages are followed, with a cap)', async () => {
      const N = '+14165558803';
      let page = 0;
      handler = numbers((c) => {
        page++;
        expect(new URL(c.url).searchParams.has('PhoneNumber') || page > 1).toBe(true);
        return page < 3
          ? { status: 200, body: { incoming_phone_numbers: [{ phone_number: '+14165550000' }], next_page_uri: `/2010-04-01/Accounts/${ACCOUNT}/IncomingPhoneNumbers.json?Page=${page}&PageToken=t${page}` } }
          : { status: 200, body: { incoming_phone_numbers: [{ phone_number: N }], next_page_uri: null } };
      });
      await expect(verify({ smsFrom: N })).resolves.toBeUndefined();
      expect(page).toBe(3);
      // endless pages: not sure after the cap, so refused (never accepted)
      handler = numbers({ status: 200, body: { incoming_phone_numbers: [{ phone_number: '+14165550000' }], next_page_uri: `/2010-04-01/Accounts/${ACCOUNT}/IncomingPhoneNumbers.json?Page=9` } });
      calls.length = 0;
      await expect(verify({ smsFrom: N })).rejects.toThrow();
      expect(calls.length).toBeLessThanOrEqual(6);
      // a next page that points somewhere else is not followed
      handler = numbers({ status: 200, body: { incoming_phone_numbers: [], next_page_uri: 'https://evil.example/x' } });
      await expect(verify({ smsFrom: N })).rejects.toThrow();
      expect(calls.every((c) => c.url.startsWith('https://api.twilio.com/') || c.url.startsWith('https://messaging.twilio.com/'))).toBe(true);
    });
    it('a messaging service is confirmed only by its own id', async () => {
      const MG = `MG${'c'.repeat(32)}`;
      handler = () => ({ status: 200, body: { friendly_name: 'x' } });
      await expect(verify({ messagingServiceSid: MG })).rejects.toThrow();
      handler = () => ({ status: 200, body: { sid: `MG${'d'.repeat(32)}` } });
      await expect(verify({ messagingServiceSid: MG })).rejects.toThrow();
      handler = () => ({ status: 200, body: { sid: MG } });
      await expect(verify({ messagingServiceSid: MG })).resolves.toBeUndefined();
    });
    it('a WhatsApp sender on a later page of the senders list is found; an unknown shape is refused', async () => {
      const N = '+14165558804';
      handler = (c) =>
        c.url.includes('/IncomingPhoneNumbers')
          ? { status: 200, body: { incoming_phone_numbers: [] } }
          : c.url.includes('page2')
            ? { status: 200, body: { senders: [{ sender_id: `whatsapp:${N}` }], meta: { next_page_url: null } } }
            : { status: 200, body: { senders: [{ sender_id: 'whatsapp:+14165550000' }], meta: { next_page_url: 'https://messaging.twilio.com/v2/Channels/Senders?page2=1' } } };
      await expect(verify({ whatsappFrom: N })).resolves.toBeUndefined();
      handler = (c) => (c.url.includes('/IncomingPhoneNumbers') ? { status: 200, body: { incoming_phone_numbers: [] } } : { status: 200, body: { nope: true } });
      await expect(verify({ whatsappFrom: N })).rejects.toThrow();
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('a refused number is never asked twice in a step; retries back off and end', () => {
    it('a refusal that is not a bad-number code (21612): one request, the step is skipped with the reason and the plan moves on', async () => {
      const s = await seed({ settingsOver: planOver() });
      await prep(s);
      handler = () => ({ status: 400, body: { code: 21612, message: 'not reachable via SMS' } });
      for (let i = 0; i < 4; i++) {
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null } });
        await processEnrollment(s.enrollment.id, new Date(now.getTime() + i * 60_000));
      }
      expect(posts()).toHaveLength(1);
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      expect(e.planStep).toBe(1);
      expect((await prisma.lead.findUnique({ where: { id: s.lead.id } })).status).not.toBe('CONTACTED');
      const ev = await prisma.aiRepEvent.findFirst({ where: { enrollmentId: s.enrollment.id, type: 'SKIPPED' } });
      expect(ev.summary).toMatch(/not reachable|refused/i);
    });
    it('two numbers, the first refused with 21612: the second is tried once in the same run and sent; both refused: two requests, step skipped', async () => {
      const a = await seed({ leadOver: { mobileNo: '+14165559801', phone: '+16475559802' }, settingsOver: planOver() });
      await prep(a);
      handler = (c) => (c.form.get('To') === '+14165559801' ? { status: 400, body: { code: 21612, message: 'no' } } : { status: 201, body: {} });
      await processEnrollment(a.enrollment.id, now);
      expect(posts().map((p) => p.form.get('To'))).toEqual(['+14165559801', '+16475559802']);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).planStep).toBe(1);
      calls.length = 0;
      const b = await seed({ leadOver: { mobileNo: '+14165559803', phone: '+16475559804' }, settingsOver: planOver() });
      await prep(b);
      handler = () => ({ status: 400, body: { code: 21612, message: 'no' } });
      for (let i = 0; i < 3; i++) {
        await prisma.aiRepEnrollment.update({ where: { id: b.enrollment.id }, data: { leaseUntil: null } });
        await processEnrollment(b.enrollment.id, new Date(now.getTime() + i * 60_000));
      }
      expect(posts()).toHaveLength(2);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: b.enrollment.id } })).planStep).toBe(1);
    });
    it('repeated provider errors (429) wait longer each time, and after 8 the step is given up with the reason', async () => {
      const s = await seed({ settingsOver: planOver({ maxMessagesPerLeadPerDay: 50 }) });
      await prep(s);
      handler = () => ({ status: 429, body: { code: 20429, message: 'Too many requests' } });
      const waits: number[] = [];
      for (let i = 0; i < 10; i++) {
        const t = new Date(now.getTime() + i * 20 * 60_000); // (the rows carry the real clock, so the test clock stays within a day of it)
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null, nextActionAt: new Date(t.getTime() - 1000) } });
        const before = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
        if (before.planStep > 0) break;
        await processEnrollment(s.enrollment.id, t);
        const after = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
        if (after.planStep === 0) waits.push(Math.round((after.nextActionAt.getTime() - t.getTime()) / 60_000));
      }
      expect(waits).toEqual([15, 30, 60, 120, 240, 360, 360]);
      expect(posts()).toHaveLength(8);
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      expect(e.planStep).toBe(1);
      expect((await prisma.aiRepEvent.findFirst({ where: { enrollmentId: s.enrollment.id, type: 'SKIPPED' } })).summary).toMatch(/kept refusing/);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('an unanswered inbound message is picked up again when the AI is resumed', () => {
    const inbound = (s: any) =>
      prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'How much?', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom, answerAfter: new Date(Date.now() - 60_000) } });
    const due = async (s: any) => (await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).messageDueAt;
    it('resumeAll re-arms the wake-up of enrollments with an unanswered message, and only those', async () => {
      const s = await seed({ settingsOver: { paused: true } });
      const quiet = await seed({ settingsOver: { paused: true } });
      await inbound(s);
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { paused: true } });
      expect(await due(s)).toBeNull();
      await aiRepService.resumeAll(s.tenantId, null);
      expect(await due(s)).not.toBeNull();
      expect(await due(quiet)).toBeNull();
      // the other tenant is untouched by this tenant's resume
      await inbound(quiet);
      await aiRepService.resumeAll(s.tenantId, null);
      expect(await due(quiet)).toBeNull();
    });
    it('resuming one paused enrollment re-arms it; a handled message does not', async () => {
      const s = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { status: 'PAUSED', messageDueAt: null } });
      await inbound(s);
      await aiRepService.resume(s.tenantId, s.enrollment.id, { userId: 'u' });
      expect(await due(s)).not.toBeNull();
      const t = await seed();
      const m = await inbound(t);
      await prisma.aiRepMessage.update({ where: { id: m.id }, data: { handledAt: new Date() } });
      expect(await rearmMessageWakeups(t.tenantId)).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('fair batches: a couple of rows per tenant, round-robin (31 tenants)', () => {
    it('reconcileUnknownMessages: one tenant with 40 stuck rows is looked at twice per tick, and all 30 others are reached within 5 ticks', async () => {
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
      const hog = await seed();
      const others: any[] = [];
      for (let i = 0; i < 30; i++) others.push(await seed());
      const row = (s: any, i: number) => ({ tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: `x${i}`, idempotencyKey: `fr-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: new Date(Date.now() - (20 + (i % 10)) * 60_000) });
      await prisma.aiRepMessage.createMany({ data: Array.from({ length: 40 }, (_, i) => row(hog, i)) });
      await prisma.aiRepMessage.createMany({ data: others.map((o) => row(o, 0)) });
      const from = new Map<string, number>();
      handler = (c) => {
        const f = new URL(c.url).searchParams.get('From') ?? '';
        from.set(f, (from.get(f) ?? 0) + 1);
        return { status: 200, body: { messages: [] } };
      };
      await reconcileUnknownMessages(new Date());
      expect(from.get(hog.smsFrom)).toBeLessThanOrEqual(2);
      expect(calls.length).toBeLessThanOrEqual(10);
      for (let tick = 1; tick < 5; tick++) await reconcileUnknownMessages(new Date());
      expect(others.every((o) => (from.get(o.smsFrom) ?? 0) >= 1)).toBe(true);
      expect(from.get(hog.smsFrom)).toBeLessThanOrEqual(10);
    });
    it('settleOrphanCalls: one tenant with 20 unsettled calls is touched at most twice per tick; 30 others are reached within 8 ticks', async () => {
      await prisma.aiRepCall.updateMany({ where: { resultHandledAt: null }, data: { resultHandledAt: new Date() } });
      const hog = await seed();
      const others: any[] = [];
      for (let i = 0; i < 30; i++) others.push(await seed());
      await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { in: [hog.tenantId, ...others.map((o) => o.tenantId)] } }, data: { nextActionType: 'EMAIL' } });
      const call = (s: any, j: number) => ({ tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, idempotencyKey: `oc-${randomUUID()}`, platformCallId: `pc-${randomUUID()}`, toNumber: s.leadPhone, startedAt: new Date(Date.now() - (40 + j) * 60_000) });
      await prisma.aiRepCall.createMany({ data: Array.from({ length: 20 }, (_, j) => call(hog, j)) });
      await prisma.aiRepCall.createMany({ data: others.map((o) => call(o, 0)) });
      const stamp = async () => new Date(Math.min(...(await prisma.aiRepCall.findMany({ where: { tenantId: hog.tenantId }, select: { updatedAt: true } })).map((c: any) => c.updatedAt.getTime())));
      const before = await stamp();
      await settleOrphanCalls(new Date());
      const touchedHog = await prisma.aiRepCall.count({ where: { tenantId: hog.tenantId, updatedAt: { gt: before } } });
      expect(touchedHog).toBeLessThanOrEqual(2);
      for (let tick = 1; tick < 8; tick++) await settleOrphanCalls(new Date());
      const reached = await Promise.all(others.map((o) => prisma.aiRepCall.count({ where: { tenantId: o.tenantId, updatedAt: { gt: before } } })));
      expect(reached.every((n) => n >= 1)).toBe(true);
    });
  });
});
