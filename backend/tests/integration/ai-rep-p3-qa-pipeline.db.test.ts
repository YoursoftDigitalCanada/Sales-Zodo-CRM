/**
 * QA (Phase 3, M3/M4/M5): the send pipeline, the engine and the worker, against a real throwaway database.
 * Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend. Twilio is mocked at the HTTP level; nothing
 * outside this machine is contacted.
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
const notices: Array<{ tenantId: string; title: string }> = [];
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string }) => {
    notices.push({ tenantId, title: n.title });
  }),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const STOP = 'Reply STOP to opt out.';

d('P3 QA: pipeline, engine, worker (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-qa.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { sendGuarded } = require('../../src/modules/ai-rep/messaging/messaging-send');
  const { checkMessage } = require('../../src/modules/ai-rep/ai-rep.message-guard');
  const { recoverMessagingChannels, reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const { processInbound } = require('../../src/modules/ai-rep/messaging/messaging-inbound');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { runMessageWakeups } = require('../../src/modules/ai-rep/ai-rep.worker');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  type Call = { method: string; url: string; headers: Record<string, string>; form: URLSearchParams };
  const calls: Call[] = [];
  type Reply = { status: number; body: unknown } | 'timeout';
  let handler: (c: Call) => Reply = () => ({ status: 201, body: {} });
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const posts = () => calls.filter((c) => c.method === 'POST');

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const call = { method: init.method ?? 'GET', url: String(input), headers: init.headers ?? {}, form: new URLSearchParams(String(init.body ?? '')) };
      calls.push(call);
      const r = handler(call);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      const body = r.status < 300 && call.method === 'POST' && r.body && Object.keys(r.body as object).length === 0 ? { sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' } : r.body;
      return new Response(JSON.stringify(body), { status: r.status });
    });
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    notices.length = 0;
    handler = () => ({ status: 201, body: {} });
  });

  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  const send = (s: any, over: any = {}, settingsOver: any = {}) =>
    sendGuarded({
      tenantId: s.tenantId,
      settings: baseSettings(settingsOver),
      lead: s.lead,
      enrollment: over.enrollment === null ? null : s.enrollment,
      channel: 'SMS',
      purpose: 'PLAN',
      body: `Hi Ada, a note from Acme. ${STOP}`,
      idempotencyKey: `${s.enrollment.id}:qa:${randomUUID()}`,
      now,
      ...over,
    });

  // ---------------------------------------------------------------------------------------------------------------
  describe('M4-BUG-1: a refused attempt keeps its idempotency key, so the retry is mistaken for a duplicate', () => {
    it.each([
      ['an account error (bad credentials)', { status: 401, body: { code: 20003, message: 'Authenticate' } }],
      ['a rate limit (429)', { status: 429, body: { code: 20429, message: 'Too many requests' } }],
    ])('%s: the same step retried later reaches the provider and is sent', async (_n, failure) => {
      const s = await seed();
      const key = `${s.enrollment.id}:retry:${randomUUID()}`;
      handler = () => failure as Reply;
      const first = await send(s, { idempotencyKey: key });
      expect(first.status).toBe('error');
      expect(posts()).toHaveLength(1);
      handler = () => ({ status: 201, body: {} });
      const second = await send(s, { idempotencyKey: key });
      // Correct: nothing was sent the first time, so the retry sends. Actual: 'duplicate', nothing sent.
      expect([second.status, posts().length]).toEqual(['sent', 2]);
    });

    it('a person who presses Send again after a provider error (same client key) gets the message sent, not a false "sent"', async () => {
      const s = await seed();
      const key = `manual:${s.tenantId}:${s.lead.id}:click-1`;
      handler = () => ({ status: 401, body: { code: 20003, message: 'Authenticate' } });
      await send(s, { idempotencyKey: key, enrollment: null, purpose: 'MANUAL', body: 'Hello Ada' });
      handler = () => ({ status: 201, body: {} });
      const again = await send(s, { idempotencyKey: key, enrollment: null, purpose: 'MANUAL', body: 'Hello Ada' });
      expect([again.status, posts().length]).toEqual(['sent', 2]);
    });

    it('engine: an SMS step that hit an account error is sent at the retry, not marked done without a message', async () => {
      const s = await seed({
        settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
        leadOver: { smsConsent: true },
      });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
      handler = () => ({ status: 401, body: { code: 20003, message: 'Authenticate' } });
      const first = await processEnrollment(s.enrollment.id, now);
      expect(first.outcome).toBe('retry_later');
      handler = () => ({ status: 201, body: {} });
      await processEnrollment(s.enrollment.id, new Date(now.getTime() + 16 * 60_000));
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      const sentRows = await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', status: { not: 'FAILED' } } });
      // Correct: the step is finished only if a message really went out. Actual: planStep 1, no message, lead marked CONTACTED.
      expect({ planStep: e.planStep, sentRows, providerPosts: posts().length }).toEqual({ planStep: 1, sentRows: 1, providerPosts: 2 });
    });

    it('a lead with two numbers: the first is invalid at the provider (21211), the same step then reaches the second number', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559901', phone: '+16475559902' } });
      const key = `${s.enrollment.id}:two-numbers`;
      handler = (c) => (c.form.get('To') === '+14165559901' ? { status: 400, body: { code: 21211, message: 'Invalid To' } } : { status: 201, body: {} });
      const first = await send(s, { idempotencyKey: key });
      expect(first.status).toBe('refused');
      const second = await send(s, { idempotencyKey: key });
      expect([second.status, posts().map((p) => p.form.get('To'))]).toEqual(['sent', ['+14165559901', '+16475559902']]);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('M3-BUG-2: reconcileUnknownMessages starves other tenants behind a tenant whose account answers with an error', () => {
    it('control: with no failing tenant in front, the old row is closed after 60 minutes', async () => {
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
      const good = await seed();
      const row = await prisma.aiRepMessage.create({ data: { tenantId: good.tenantId, leadId: good.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'y', idempotencyKey: `ctl-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: good.smsFrom, toNumber: good.leadPhone, startUnconfirmed: true, createdAt: new Date(Date.now() - 120 * 60_000) } });
      handler = () => ({ status: 200, body: { messages: [] } });
      await reconcileUnknownMessages(new Date());
      expect((await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).errorCode).toBe('UNCONFIRMED');
    });
    it('ten old unsettled rows of a tenant with a bad token do not stop another tenant\'s old row from being closed after 60 minutes', async () => {
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
      const bad = await seed();
      const good = await seed();
      const badSid = (await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: bad.tenantId } })).accountSid;
      const at = (minAgo: number) => new Date(Date.now() - minAgo * 60_000);
      for (let i = 0; i < 10; i++) {
        await prisma.aiRepMessage.create({ data: { tenantId: bad.tenantId, leadId: bad.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: `x${i}`, idempotencyKey: `bad-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: bad.smsFrom, toNumber: bad.leadPhone, startUnconfirmed: true, createdAt: at(300 + i) } });
      }
      const goodRow = await prisma.aiRepMessage.create({ data: { tenantId: good.tenantId, leadId: good.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'y', idempotencyKey: `good-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: good.smsFrom, toNumber: good.leadPhone, startUnconfirmed: true, createdAt: at(120) } });
      handler = (c) => (c.url.includes(`/Accounts/${badSid}/`) ? { status: 401, body: { code: 20003, message: 'Authenticate' } } : { status: 200, body: { messages: [] } });
      await reconcileUnknownMessages(new Date());
      await reconcileUnknownMessages(new Date());
      const row = await prisma.aiRepMessage.findUnique({ where: { id: goodRow.id } });
      expect(row.status).toBe('FAILED'); // closed after 60 minutes, never re-sent
      expect(row.errorCode).toBe('UNCONFIRMED');
      expect(posts()).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('M5-BUG-2: runMessageWakeups starves tenants behind rows the engine cannot clear', () => {
    it('control: with no stuck rows in front, the due wake-up is handled and cleared', async () => {
      await prisma.aiRepEnrollment.updateMany({ data: { messageDueAt: null } });
      const other = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: other.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - 3600_000), startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date(now.getTime() + 86_400_000) } });
      await runMessageWakeups(now);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: other.enrollment.id } })).messageDueAt).toBeNull();
    });
    it('ten due wake-ups of a tenant whose AI is paused do not stop another tenant\'s due wake-up', async () => {
      await prisma.aiRepEnrollment.updateMany({ data: { messageDueAt: null } });
      const paused: any[] = [];
      for (let i = 0; i < 10; i++) {
        const s = await seed();
        await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { paused: true } });
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - (48 - i) * 3600_000) } });
        paused.push(s);
      }
      const other = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: other.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - 3600_000), startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date(now.getTime() + 86_400_000) } });
      for (let tick = 0; tick < 3; tick++) await runMessageWakeups(now);
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: other.enrollment.id } });
      // Correct: every tick looks at different rows, so the other tenant's wake-up is handled (and cleared).
      expect(e.messageDueAt).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('M3-BUG-4: the opt-out confirmation on WhatsApp for a number that matches no lead', () => {
    const fields = (s: any, from: string, sid: string, text: string, channel: 'WHATSAPP' | 'SMS'): Array<[string, string]> => [
      ['MessageSid', sid],
      ['From', channel === 'WHATSAPP' ? `whatsapp:${from}` : from],
      ['To', channel === 'WHATSAPP' ? `whatsapp:${s.waFrom}` : s.smsFrom],
      ['Body', text],
    ];
    it('control: SMS STOP from an unknown number is confirmed once', async () => {
      const s = await seed();
      const r = await processInbound(s.tenantId, fields(s, '+16135550123', `SM${randomUUID().replace(/-/g, '')}`, 'STOP', 'SMS'), now);
      await r.after();
      expect(posts()).toHaveLength(1);
      expect(posts()[0].form.get('Body')).toMatch(/unsubscribed/);
    });
    it('WhatsApp STOP from an unknown number: the number is suppressed AND the confirmation is sent once', async () => {
      const s = await seed();
      const r = await processInbound(s.tenantId, fields(s, '+16135550124', `SM${randomUUID().replace(/-/g, '')}`, 'stop', 'WHATSAPP'), now);
      await r.after();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId, channel: 'WHATSAPP', value: '+16135550124', reason: 'OPT_OUT' } })).toBe(1);
      // Correct (the document: "send one confirmation"): the lead just wrote, so the window is open. Actual: refused, nothing sent.
      expect(posts()).toHaveLength(1);
    });
    it('WhatsApp STOP from a known lead is confirmed once; a second STOP is not confirmed again', async () => {
      const s = await seed();
      const a = await processInbound(s.tenantId, fields(s, s.leadPhone, `SM${randomUUID().replace(/-/g, '')}`, 'STOP.', 'WHATSAPP'), now);
      await a.after();
      const b = await processInbound(s.tenantId, fields(s, s.leadPhone, `SM${randomUUID().replace(/-/g, '')}`, 'Stop', 'WHATSAPP'), now);
      await b.after();
      expect(posts()).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('limits with runs at the same moment', () => {
    it('six concurrent plan sends to one lead (maximum 2 a day) never put more than 2 messages on the wire', async () => {
      const s = await seed();
      const results = await Promise.all(Array.from({ length: 6 }, (_, i) => send(s, { idempotencyKey: `${s.enrollment.id}:c${i}` })));
      expect(posts().length).toBeLessThanOrEqual(2);
      expect(results.filter((r: any) => r.status === 'sent').length).toBeLessThanOrEqual(2);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', status: { not: 'FAILED' } } })).toBeLessThanOrEqual(2);
    });
    it('eight leads at once with a tenant maximum of 3 put at most 3 messages on the wire', async () => {
      const s = await seed();
      const leads = [s.lead];
      for (let i = 0; i < 7; i++) {
        leads.push(await prisma.lead.create({ data: { tenantId: s.tenantId, firstName: 'L', lastName: `${i}`, email: `l${i}-${randomUUID().slice(0, 5)}@x-qa.com`, phone: `+1647556${String(4000 + i).padStart(4, '0')}`, country: 'Canada', timezone: 'America/Toronto', smsConsent: true } }));
      }
      await Promise.all(leads.map((l, i) => send({ ...s, lead: l }, { lead: l, enrollment: null, idempotencyKey: `cap:${s.tenantId}:${i}` }, { maxMessagesPerDay: 3 })));
      expect(posts().length).toBeLessThanOrEqual(3);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('unknown outcomes and recovery', () => {
    it('a crash after the attempt was written and before the provider was called: the row is never sent by a repeat, reconcile closes it after 60 minutes', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:crash`;
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: key, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: new Date(Date.now() - 61 * 60_000) } });
      expect((await send(s, { idempotencyKey: key })).status).toBe('duplicate');
      expect(posts()).toHaveLength(0);
      handler = () => ({ status: 200, body: { messages: [] } });
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING', tenantId: { not: s.tenantId } }, data: { status: 'FAILED' } });
      await reconcileUnknownMessages(new Date());
      expect(posts()).toHaveLength(0);
      expect((await prisma.aiRepMessage.findFirst({ where: { tenantId: s.tenantId, idempotencyKey: key } })).errorCode).toBe('UNCONFIRMED');
    });
    it('a row younger than 5 minutes is left alone; one of 6 minutes is looked up, not closed', async () => {
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
      const s = await seed();
      const mk = (min: number) => prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: `age-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: new Date(Date.now() - min * 60_000) } });
      const young = await mk(2);
      const mid = await mk(6);
      handler = () => ({ status: 200, body: { messages: [] } });
      await reconcileUnknownMessages(new Date());
      expect((await prisma.aiRepMessage.findUnique({ where: { id: young.id } })).status).toBe('ATTEMPTING');
      expect((await prisma.aiRepMessage.findUnique({ where: { id: mid.id } })).status).toBe('ATTEMPTING');
      expect(calls.filter((c) => c.method === 'GET')).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('provider errors and the channel', () => {
    it('three account errors pause the channel with one notice; per-number errors never count; a bad number is not a set-up error; recovery resumes with one notice', async () => {
      const s = await seed();
      handler = () => ({ status: 400, body: { code: 21211, message: 'bad number' } });
      for (let i = 0; i < 4; i++) await send(s, { idempotencyKey: `n${i}` }, { maxMessagesPerLeadPerDay: 10 });
      let c = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(c.smsFailureCount).toBe(0);
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: s.tenantId } });
      handler = () => ({ status: 400, body: { code: 21606, message: 'From not valid' } });
      for (let i = 0; i < 5; i++) await send(s, { idempotencyKey: `a${i}` }, { maxMessagesPerLeadPerDay: 10 });
      c = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(c.smsFailureCount).toBe(3); // the paused channel is not asked again
      expect(posts().filter((p) => p.form.get('From') === s.smsFrom).length).toBe(1 + 3);
      expect(notices.filter((n) => n.tenantId === s.tenantId && /paused/.test(n.title))).toHaveLength(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId } })).toBe(0); // a set-up error never marks the lead's number
      expect(c.whatsappFailureCount).toBe(0); // the other channel is untouched
      handler = () => ({ status: 200, body: { status: 'active' } });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { lastHealthCheckAt: null } });
      await recoverMessagingChannels(new Date());
      c = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(c.smsFailureCount).toBe(0);
      expect(notices.filter((n) => n.tenantId === s.tenantId && /resumed/.test(n.title))).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('guard rules (checkMessage)', () => {
    const settings = (o: any = {}) => baseSettings(o);
    const check = (s: any, req: any, lead: any = s.lead, o: any = {}, at = now) => checkMessage(settings(o), s.tenantId, lead, req, at);
    const wa = (s: any, at: Date, over: any = {}) =>
      prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom, createdAt: at, ...over } });

    it('consent is per channel; no consent, no first message; the strict default is on', async () => {
      const s = await seed({ leadOver: { smsConsent: true, whatsappConsent: false } });
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` })).toMatchObject({ ok: true });
      expect(await check(s, { channel: 'WHATSAPP', purpose: 'PLAN', template: true })).toMatchObject({ skip: true, reason: expect.stringMatching(/consent/i) });
      expect(await check(s, { channel: 'WHATSAPP', purpose: 'PLAN', template: true }, s.lead, { requireMessagingConsent: false })).toMatchObject({ ok: true });
    });
    it('a manual reply without consent is allowed only on the channel where the lead wrote first', async () => {
      const s = await seed({ leadOver: { smsConsent: false, whatsappConsent: false } });
      await wa(s, new Date(now.getTime() - 3600_000));
      expect(await check(s, { channel: 'WHATSAPP', purpose: 'MANUAL', body: 'hello' })).toMatchObject({ ok: true });
      expect(await check(s, { channel: 'SMS', purpose: 'MANUAL', body: 'hello' })).toMatchObject({ skip: true });
      // the AI itself still needs consent
      expect(await check(s, { channel: 'WHATSAPP', purpose: 'ANSWER', body: 'hello' })).toMatchObject({ skip: true });
    });
    it('do-not-contact blocks a manual reply too; a suppressed number blocks manual replies and tests; the opt-out confirmation still goes', async () => {
      const s = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: s.leadPhone, reason: 'OPT_OUT', source: 'qa' } });
      expect(await check(s, { channel: 'SMS', purpose: 'MANUAL', body: 'x' })).toMatchObject({ skip: true, reason: expect.stringMatching(/do-not-message/) });
      expect(await check(s, { channel: 'SMS', purpose: 'TEST', body: 'x', to: s.leadPhone }, null)).toMatchObject({ skip: true });
      expect(await check(s, { channel: 'SMS', purpose: 'OPT_OUT_CONFIRMATION', body: 'x', to: s.leadPhone }, null)).toMatchObject({ ok: true });
      expect(await check(s, { channel: 'WHATSAPP', purpose: 'MANUAL', body: 'x' }, { ...s.lead, doNotContact: true })).toMatchObject({ block: 'STOP' });
    });
    it('the 24-hour window: free text 1 ms inside is allowed, at exactly 24 hours it is not; our own earlier message does not open it', async () => {
      const s = await seed();
      const free = { channel: 'WHATSAPP', purpose: 'ANSWER', body: 'free text' };
      expect(await check(s, free)).toMatchObject({ skip: true });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'PLAN', body: 't', status: 'DELIVERED', fromNumber: s.waFrom, toNumber: s.leadPhone, createdAt: new Date(now.getTime() - 60_000) } });
      expect(await check(s, free)).toMatchObject({ skip: true });
      const row = await wa(s, new Date(now.getTime() - 24 * 3600_000 + 1));
      expect(await check(s, free)).toMatchObject({ ok: true });
      await prisma.aiRepMessage.update({ where: { id: row.id }, data: { createdAt: new Date(now.getTime() - 24 * 3600_000) } });
      expect(await check(s, free)).toMatchObject({ skip: true });
      // an SMS from the lead does not open the WhatsApp window
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom, createdAt: new Date(now.getTime() - 60_000) } });
      expect(await check(s, free)).toMatchObject({ skip: true });
    });
    it('another tenant\'s inbound message never opens this tenant\'s window', async () => {
      const a = await seed();
      const b = await seed();
      await prisma.aiRepMessage.create({ data: { tenantId: b.tenantId, leadId: a.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: a.leadPhone, toNumber: b.waFrom, createdAt: new Date(now.getTime() - 60_000) } }).catch(() => undefined);
      expect(await check(a, { channel: 'WHATSAPP', purpose: 'ANSWER', body: 'free text' })).toMatchObject({ skip: true });
    });
    it('SMS: +91 refused until DLT is confirmed; a plan SMS must end with the opt-out line; over 300 characters refused; a landline or garbage number refused', async () => {
      const india = await seed({ leadOver: { phone: '+919876543210', country: 'India', timezone: 'Asia/Kolkata' } });
      const at = new Date('2026-12-09T06:00:00Z'); // 11:30 in Kolkata
      expect(await check(india, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, india.lead, {}, at)).toMatchObject({ skip: true, reason: expect.stringMatching(/DLT/) });
      expect(await check(india, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, india.lead, { smsIndiaDltConfirmed: true }, at)).toMatchObject({ ok: true });
      expect(await check(india, { channel: 'WHATSAPP', purpose: 'PLAN', template: true }, india.lead, {}, at)).toMatchObject({ ok: true });
      const s = await seed();
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: 'Hi there' })).toMatchObject({ skip: true, reason: expect.stringMatching(/opt-out/) });
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: 'x'.repeat(300 - STOP.length - 1) + ` ${STOP}` })).toMatchObject({ ok: true });
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: 'x'.repeat(300 - STOP.length) + ` ${STOP}` })).toMatchObject({ skip: true });
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, { ...s.lead, phone: '12345', mobileNo: null })).toMatchObject({ skip: true });
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, { ...s.lead, phone: null, mobileNo: null })).toMatchObject({ skip: true, reason: expect.stringMatching(/no phone/i) });
    });
    it('hours: a plan step at 08:59 and 19:00 local is held to 09:00; an answer on a Sunday is allowed, a plan step is not', async () => {
      const s = await seed();
      const r1 = await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, s.lead, {}, new Date('2026-12-09T13:59:00Z'));
      expect(r1).toMatchObject({ retryAt: new Date('2026-12-09T14:00:00Z') });
      const r2 = await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, s.lead, {}, new Date('2026-12-10T00:00:00Z'));
      expect(r2).toMatchObject({ retryAt: new Date('2026-12-10T14:00:00Z') });
      const sunday = new Date('2026-12-13T16:00:00Z');
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, s.lead, {}, sunday)).toHaveProperty('retryAt');
      expect(await check(s, { channel: 'SMS', purpose: 'ANSWER', body: 'Sure' }, s.lead, {}, sunday)).toMatchObject({ ok: true });
    });
    it('messaging switched off or the AI paused: no AI message, but a person\'s manual reply is not held by the pause', async () => {
      const s = await seed();
      expect(await check(s, { channel: 'SMS', purpose: 'PLAN', body: `Hi ${STOP}` }, s.lead, { paused: true })).toHaveProperty('retryAt');
      expect(await check(s, { channel: 'SMS', purpose: 'MANUAL', body: 'Hi' }, s.lead, { paused: true })).toMatchObject({ ok: true });
      expect(await check(s, { channel: 'SMS', purpose: 'MANUAL', body: 'Hi' }, s.lead, { smsEnabled: false })).toMatchObject({ skip: true });
    });
  });
});
