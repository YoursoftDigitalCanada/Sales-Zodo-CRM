/**
 * QA (Phase 3, round 2) against a real throwaway database, Twilio mocked at the HTTP level:
 *  A  the server's Twilio account only for tenants listed in AI_REP_SERVER_TWILIO_TENANT_IDS
 *  B  senders are verified with Twilio before a save, and an answer that does not positively confirm is refused
 *  C  freed idempotency keys and the send pipeline
 *  D  fair batches
 *  E  the timeout / 5xx counter
 *  F  adoption of a message found at the provider
 *  G  opt-out over all numbers, wake-up in the inbound transaction, inbound routing by service and account
 * Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend.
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
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn().mockResolvedValue({ id: 't' }) } }));
let classification: any = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
jest.mock('../../src/modules/ai-rep/ai-rep.message-replies', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.message-replies'),
  classifyMessage: jest.fn(async () => classification),
}));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const STOP = 'Reply STOP to opt out.';
const SERVER_TOKEN = 'p3qa-r2-server-token-0123456789a';
const SERVER_SID = `AC${'8'.repeat(32)}`;
const PUBLIC = 'https://api.p3-qa.example';

d('P3 QA round 2 (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = PUBLIC;
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const { config } = require('../../src/config');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { sendGuarded, wentOut } = require('../../src/modules/ai-rep/messaging/messaging-send');
  const { reconcileUnknownMessages, recoverMessagingChannels } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const { processInbound } = require('../../src/modules/ai-rep/messaging/messaging-inbound');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { runMessageWakeups, runTick } = require('../../src/modules/ai-rep/ai-rep.worker');
  const { settleOrphanCalls } = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const { twilioSignature } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
  const { readUsage } = require('../../src/modules/ai-agent/agent-limits');
  const messages = require('../../src/modules/ai-rep/ai-rep.messages');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  type Call = { method: string; url: string; headers: Record<string, string>; form: URLSearchParams };
  type Reply = { status: number; body: unknown } | 'timeout' | { raw: string; status: number };
  const calls: Call[] = [];
  let handler: (c: Call) => Reply = () => ({ status: 201, body: {} });
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const posts = () => calls.filter((c) => c.method === 'POST');
  let server: import('http').Server;
  let base = '';
  const listed: string[] = [];
  const setListed = () => {
    process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = listed.join(',');
  };

  beforeAll(async () => {
    config.twilio.accountSid = SERVER_SID;
    config.twilio.authToken = SERVER_TOKEN;
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const url = String(input);
      if (!url.startsWith('https://api.twilio.com') && !url.startsWith('https://messaging.twilio.com')) return realFetch(input, init);
      const call = { method: init.method ?? 'GET', url, headers: init.headers ?? {}, form: new URLSearchParams(String(init.body ?? '')) };
      calls.push(call);
      const r = handler(call);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      if ('raw' in r) return new Response(r.raw, { status: r.status });
      const body = r.status < 300 && call.method === 'POST' && r.body && Object.keys(r.body as object).length === 0 ? { sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' } : r.body;
      return new Response(JSON.stringify(body), { status: r.status });
    });
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    delete process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;
    await new Promise((r) => server.close(r));
    await prisma.aiRepCall.deleteMany({ where: { tenantId: { in: tenants } } });
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    notices.length = 0;
    handler = () => ({ status: 201, body: {} });
    classification = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
    listed.length = 0;
    setListed();
  });

  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, conn.saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  /** A tenant with a connection row that has no token of its own (how a tenant set up under the old fallback looks). */
  async function seedLegacy(o: any = {}) {
    const s = await seed({ connection: false, ...o });
    await prisma.aiRepMessagingConnection.create({ data: { tenantId: s.tenantId, smsFrom: s.smsFrom, whatsappFrom: s.waFrom } });
    return s;
  }
  const send = (s: any, over: any = {}, settingsOver: any = {}) =>
    sendGuarded({
      tenantId: s.tenantId, settings: baseSettings(settingsOver), lead: s.lead, enrollment: over.enrollment === null ? null : s.enrollment,
      channel: 'SMS', purpose: 'PLAN', body: `Hi Ada, a note from Acme. ${STOP}`, idempotencyKey: `${s.enrollment.id}:r2:${randomUUID()}`, now, ...over,
    });
  const sid = () => `SM${randomUUID().replace(/-/g, '')}`;

  // =============================================================================================================
  describe('A: the server account is only for listed tenants', () => {
    it('an unlisted tenant with a row but no token of its own gets no credentials on any path', async () => {
      const s = await seedLegacy();
      expect(await conn.getMessagingCreds(s.tenantId)).toBeNull();
      expect(await conn.getSigningToken(s.tenantId)).toBe('');
      expect(await conn.channelReady(s.tenantId, 'SMS')).toMatchObject({ ok: false });
      // send
      const r = await send(s);
      expect(r.status).toBe('skip');
      // test send
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { smsEnabled: true } });
      await expect(messages.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: '+14165550177' })).rejects.toThrow();
      // connection test, recovery, reconcile
      expect((await messages.testMessagingConnection(s.tenantId)).ok).toBe(false);
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 3 } });
      await recoverMessagingChannels(new Date());
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: `lg-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: new Date(Date.now() - 20 * 60_000) } });
      await reconcileUnknownMessages(new Date());
      expect(calls).toHaveLength(0); // nothing at all went to Twilio with the server's account
      expect(await conn.getMessagingStatus(s.tenantId)).toMatchObject({ usesServerAccount: false, serverAccountAvailable: false });
    });
    it('inbound and status callbacks of an unlisted tenant are refused even when signed with the server token', async () => {
      const s = await seedLegacy();
      const post = async (path: string, f: Array<[string, string]>, q = '') => {
        const full = `/api/v1/public/twilio/messaging/${path}${q}`;
        const res = await fetch(`${base}${full}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': twilioSignature(SERVER_TOKEN, `${PUBLIC}${full}`, f) }, body: new URLSearchParams(f).toString() });
        return res.status;
      };
      expect(await post('inbound', [['MessageSid', sid()], ['From', s.leadPhone], ['To', s.smsFrom], ['Body', 'hi']])).toBe(403);
      const m = await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: sid(), idempotencyKey: `st-${randomUUID()}`, status: 'QUEUED', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      expect(await post('status', [['MessageSid', m.providerSid], ['MessageStatus', 'delivered']], `?m=${m.id}`)).toBe(403);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).status).toBe('QUEUED');
      // the same requests are accepted once the tenant is listed
      listed.push(s.tenantId);
      setListed();
      expect(await post('status', [['MessageSid', m.providerSid], ['MessageStatus', 'delivered']], `?m=${m.id}`)).toBe(200);
    });
    it('a save without an own account is refused for an unlisted tenant, accepted for a listed one, and the list is exact (no prefix or substring match)', async () => {
      const t = randomUUID();
      await prisma.tenant.create({ data: { id: t, name: `p3r2-${t.slice(0, 6)}`, slug: `p3r2-${t.slice(0, 6)}` } });
      tenants.push(t);
      await expect(conn.saveMessagingConnection(t, { smsFrom: '+14165557801' })).rejects.toThrow(/own Twilio/i);
      listed.push(`${t}x`, t.slice(0, 8));
      setListed();
      await expect(conn.saveMessagingConnection(t, { smsFrom: '+14165557801' })).rejects.toThrow(/own Twilio/i);
      process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = ` , ${t} ,`;
      await expect(conn.saveMessagingConnection(t, { smsFrom: '+14165557801' })).resolves.toBeTruthy();
      expect(conn.mayUseServerAccount(t)).toBe(true);
    });
    it('a listed tenant sends with the server account; take it off the list and sending stops; a listed tenant that has its own token uses its own', async () => {
      const s = await seedLegacy();
      listed.push(s.tenantId);
      setListed();
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { smsEnabled: true } });
      expect((await send(s)).status).toBe('sent');
      expect(posts()[0].headers.Authorization).toBe(`Basic ${Buffer.from(`${SERVER_SID}:${SERVER_TOKEN}`).toString('base64')}`);
      listed.length = 0;
      setListed();
      expect((await send(s)).status).toBe('skip');
      expect(posts()).toHaveLength(1);
      const own = await seed();
      listed.push(own.tenantId);
      setListed();
      await send(own);
      expect(posts()[1].headers.Authorization).not.toContain(Buffer.from(`${SERVER_SID}:${SERVER_TOKEN}`).toString('base64'));
    });
    it('with no environment variable at all, nobody uses the server account', async () => {
      const s = await seedLegacy();
      delete process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;
      expect(await conn.getMessagingCreds(s.tenantId)).toBeNull();
    });
  });

  // =============================================================================================================
  describe('B: sender verification must positively confirm ownership (fail closed)', () => {
    const ACCOUNT = `AC${'7'.repeat(32)}`;
    const NUMBER = '+14165557702';
    let tenantId = '';
    const numbersAnswer = (r: Reply) => (c: Call): Reply => (c.url.includes('/IncomingPhoneNumbers') ? r : { status: 200, body: {} });
    beforeEach(async () => {
      tenantId = randomUUID();
      await prisma.tenant.create({ data: { id: tenantId, name: `p3b-${tenantId.slice(0, 6)}`, slug: `p3b-${tenantId.slice(0, 6)}` } });
      tenants.push(tenantId);
    });
    const save = () => conn.saveMessagingConnection(tenantId, { accountSid: ACCOUNT, authToken: 'p3qa-own-token-0123456789abcdef', smsFrom: NUMBER }, { verify: conn.verifySendersOwnership });
    const saved = async () => prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });

    it('control: a list that contains the number is accepted and saved; an explicit empty list is refused', async () => {
      handler = numbersAnswer({ status: 200, body: { incoming_phone_numbers: [{ phone_number: NUMBER }] } });
      await expect(save()).resolves.toBeTruthy();
      await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId } });
      handler = numbersAnswer({ status: 200, body: { incoming_phone_numbers: [] } });
      await expect(save()).rejects.toThrow(/does not belong/);
      expect(await saved()).toBeNull();
    });
    it.each([
      ['a body that is not a list', { status: 200, body: { unexpected: true } }],
      ['an empty object', { status: 200, body: {} }],
      ['200 with an error object', { status: 200, body: { code: 20003, message: 'Authenticate', status: 401 } }],
      ['an HTML page', { status: 200, raw: '<html><body>Service unavailable page</body></html>' }],
      ['not JSON', { status: 200, raw: 'ok' }],
      ['a list that holds a longer number containing this one (substring)', { status: 200, body: { incoming_phone_numbers: [{ phone_number: `+1${NUMBER.slice(1)}9` }, { phone_number: `+9${NUMBER.slice(1)}` }] } }],
    ])('MESSAGING-VERIFY-1: %s is NOT a confirmation: the save is refused and nothing is stored', async (_n, reply) => {
      handler = numbersAnswer(reply as Reply);
      await expect(save()).rejects.toThrow();
      expect(await saved()).toBeNull();
    });
    it.each([
      ['404', { status: 404, body: { code: 20404, message: 'not found' } }],
      ['401', { status: 401, body: { code: 20003, message: 'Authenticate' } }],
      ['a timeout', 'timeout' as const],
      ['a 503', { status: 503, body: { message: 'down' } }],
    ])('%s: refused, nothing stored, and the message is clear (could not verify, or not accepted)', async (_n, reply) => {
      handler = numbersAnswer(reply as Reply);
      await expect(save()).rejects.toThrow(/could not be reached|try again|did not accept|not usable/i);
      expect(await saved()).toBeNull();
    });
    it('a provider outage says "try again" (not "does not belong")', async () => {
      handler = numbersAnswer('timeout');
      await expect(save()).rejects.toThrow(/try again/i);
      await expect(save()).rejects.not.toThrow(/does not belong/i);
    });
    it('MESSAGING-VERIFY-2: the number is on the second page of the answer: the owner is accepted', async () => {
      handler = (c) => {
        if (!c.url.includes('/IncomingPhoneNumbers')) return { status: 200, body: {} };
        return c.url.includes('Page=1') || c.url.includes('PageToken')
          ? { status: 200, body: { incoming_phone_numbers: [{ phone_number: NUMBER }], next_page_uri: null } }
          : { status: 200, body: { incoming_phone_numbers: Array.from({ length: 5 }, (_, i) => ({ phone_number: `+1${NUMBER.slice(1)}${i}` })), next_page_uri: `/2010-04-01/Accounts/${ACCOUNT}/IncomingPhoneNumbers.json?PageSize=5&Page=1&PageToken=abc` } };
      };
      await expect(save()).resolves.toBeTruthy();
    });
    it('MESSAGING-VERIFY-3: a messaging service answer without its own id is not a confirmation', async () => {
      const service = `MG${'a'.repeat(32)}`;
      handler = (c) => (c.url.includes('/Services/') ? { status: 200, body: { friendly_name: 'x' } } : { status: 200, body: {} });
      await expect(conn.saveMessagingConnection(tenantId, { accountSid: ACCOUNT, authToken: 'p3qa-own-token-0123456789abcdef', messagingServiceSid: service }, { verify: conn.verifySendersOwnership })).rejects.toThrow();
      expect(await saved()).toBeNull();
    });
    it('a messaging service of another account (404) and a WhatsApp number owned by neither list are refused; a service that answers its own id is accepted', async () => {
      const service = `MG${'b'.repeat(32)}`;
      handler = (c) => (c.url.includes('/Services/') ? { status: 404, body: { code: 20404, message: 'not found' } } : { status: 200, body: {} });
      await expect(conn.saveMessagingConnection(tenantId, { accountSid: ACCOUNT, authToken: 'p3qa-own-token-0123456789abcdef', messagingServiceSid: service }, { verify: conn.verifySendersOwnership })).rejects.toThrow(/does not belong/);
      handler = (c) => (c.url.includes('/Services/') ? { status: 200, body: { sid: service } } : { status: 200, body: {} });
      await expect(conn.saveMessagingConnection(tenantId, { accountSid: ACCOUNT, authToken: 'p3qa-own-token-0123456789abcdef', messagingServiceSid: service }, { verify: conn.verifySendersOwnership })).resolves.toBeTruthy();
      handler = (c) => (c.url.includes('/IncomingPhoneNumbers') ? { status: 200, body: { incoming_phone_numbers: [] } } : c.url.includes('/Senders') ? { status: 200, body: { senders: [{ sender_id: 'whatsapp:+14165550000' }] } } : { status: 200, body: {} });
      await expect(conn.saveMessagingConnection(tenantId, { whatsappFrom: '+14165557703' }, { verify: conn.verifySendersOwnership })).rejects.toThrow(/does not belong/);
    });
    it('a sender owned by another tenant is refused even when Twilio confirms it (one tenant per sender)', async () => {
      const other = await seed();
      handler = numbersAnswer({ status: 200, body: { incoming_phone_numbers: [{ phone_number: other.smsFrom }] } });
      await expect(conn.saveMessagingConnection(tenantId, { accountSid: ACCOUNT, authToken: 'p3qa-own-token-0123456789abcdef', smsFrom: other.smsFrom }, { verify: conn.verifySendersOwnership })).rejects.toThrow(/already used/);
    });
  });

  // =============================================================================================================
  describe('C: freed keys and the send pipeline', () => {
    it('wentOut: sent, unconfirmed, and a repeat of a live or UNCONFIRMED row count; a repeat of a refused row does not', () => {
      const row = (status: string, errorCode: string | null = null) => ({ status: 'duplicate', message: { status, errorCode } });
      expect(wentOut({ status: 'sent' })).toBe(true);
      expect(wentOut({ status: 'unconfirmed' })).toBe(true);
      expect(wentOut(row('ATTEMPTING'))).toBe(true);
      expect(wentOut(row('DELIVERED'))).toBe(true);
      expect(wentOut(row('FAILED', 'UNCONFIRMED'))).toBe(true);
      expect(wentOut(row('FAILED', '21211'))).toBe(false);
      expect(wentOut(row('FAILED'))).toBe(false);
      for (const status of ['skip', 'block', 'not_now', 'refused', 'error']) expect(wentOut({ status })).toBe(false);
    });
    it('a refused row (also one written before keys were freed) never blocks; five retries at once send once', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:legacy-refused`;
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: key, status: 'FAILED', errorCode: '20003', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      const results = await Promise.all(Array.from({ length: 5 }, () => send(s, { idempotencyKey: key })));
      expect(posts()).toHaveLength(1);
      expect(results.filter((r: any) => r.status === 'sent')).toHaveLength(1);
      expect(results.filter((r: any) => r.status === 'duplicate').every((r: any) => wentOut(r))).toBe(true);
    });
    it('an UNCONFIRMED row always blocks: the same key sends nothing, however many times and at once', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:unconf`;
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: key, status: 'FAILED', errorCode: 'UNCONFIRMED', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      const results = await Promise.all(Array.from({ length: 4 }, () => send(s, { idempotencyKey: key })));
      expect(posts()).toHaveLength(0);
      expect(results.every((r: any) => r.status === 'duplicate' && wentOut(r))).toBe(true);
    });
    it('a timeout keeps the key (no second send), a 2xx without id too, and the engine step finishes without a second message', async () => {
      const s = await seed({
        settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
      });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
      handler = () => 'timeout';
      const first = await processEnrollment(s.enrollment.id, now);
      expect(first.outcome).toBe('sent');
      handler = () => ({ status: 201, body: {} });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { planStep: 0, nextActionAt: new Date(0), leaseUntil: null } });
      await processEnrollment(s.enrollment.id, new Date(now.getTime() + 60_000));
      expect(posts()).toHaveLength(1);
    });
    it('no path marks a lead CONTACTED without a real send: an account error, a rate limit and a refusal leave it NEW', async () => {
      for (const failure of [{ status: 401, body: { code: 20003, message: 'a' } }, { status: 429, body: { code: 20429, message: 'b' } }, { status: 400, body: { code: 21617, message: 'long' } }]) {
        const s = await seed({
          settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
        });
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
        handler = () => failure as Reply;
        await processEnrollment(s.enrollment.id, now);
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null, nextActionAt: new Date(0) } });
        await processEnrollment(s.enrollment.id, new Date(now.getTime() + 20 * 60_000));
        expect((await prisma.lead.findUnique({ where: { id: s.lead.id } })).status).toBe('NEW');
      }
    });
    it('M4-BUG-2: a number that the provider keeps refusing without being "bad" (21612) is not asked again at every tick', async () => {
      const s = await seed({
        settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
      });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
      handler = () => ({ status: 400, body: { code: 21612, message: 'not reachable via SMS' } });
      for (let i = 0; i < 6; i++) {
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null } });
        await processEnrollment(s.enrollment.id, new Date(now.getTime() + i * 60_000));
      }
      // Correct: one refusal is enough to end the step (or at least to wait a long time); six runs in six minutes must not make six requests.
      expect(posts().length).toBeLessThanOrEqual(1);
    });
    it('a lead with two numbers: the first is bad, the second is tried once and sent once; both bad ends the step with two requests', async () => {
      const mk = () => seed({
        leadOver: { mobileNo: '+14165559901', phone: '+16475559902' },
        settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
      });
      const prep = (s: any) => prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
      const a = await mk();
      await prep(a);
      handler = (c) => (c.form.get('To') === '+14165559901' ? { status: 400, body: { code: 21211, message: 'bad' } } : { status: 201, body: {} });
      for (let i = 0; i < 4; i++) {
        await prisma.aiRepEnrollment.update({ where: { id: a.enrollment.id }, data: { leaseUntil: null, ...(i > 0 ? {} : {}) } });
        await processEnrollment(a.enrollment.id, new Date(now.getTime() + i * 60_000));
      }
      expect(posts().map((p) => p.form.get('To'))).toEqual(['+14165559901', '+16475559902']);
      calls.length = 0;
      const b = await mk();
      await prep(b);
      handler = () => ({ status: 400, body: { code: 21211, message: 'bad' } });
      for (let i = 0; i < 5; i++) {
        await prisma.aiRepEnrollment.update({ where: { id: b.enrollment.id }, data: { leaseUntil: null } });
        await processEnrollment(b.enrollment.id, new Date(now.getTime() + i * 60_000));
      }
      expect(posts()).toHaveLength(2);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: b.enrollment.id } })).planStep).toBe(1);
    });
    it('limits are not double-counted by retries: three refused attempts then one send use one slot of the tenant maximum', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:slot`;
      const scope = `ai-rep:${s.tenantId}`;
      handler = () => ({ status: 401, body: { code: 20003, message: 'a' } });
      for (let i = 0; i < 2; i++) await send(s, { idempotencyKey: key }, { maxMessagesPerDay: 3 });
      handler = () => ({ status: 201, body: {} });
      expect((await send(s, { idempotencyKey: key }, { maxMessagesPerDay: 3 })).status).toBe('sent');
      expect(await readUsage('messages', scope)).toBe(1);
      expect((await send(s, { idempotencyKey: key }, { maxMessagesPerDay: 3 })).status).toBe('duplicate');
      expect(await readUsage('messages', scope)).toBe(1);
    });
    it('a person pressing Send again after an account error sends the message (not a false "sent")', async () => {
      const s = await seed();
      const actor = { userId: null };
      handler = () => ({ status: 401, body: { code: 20003, message: 'a' } });
      await expect(messages.sendManualMessage(s.tenantId, s.lead.id, actor, { channel: 'SMS', text: 'Hello Ada', clientKey: 'k1' })).rejects.toThrow();
      handler = () => ({ status: 201, body: {} });
      const out = await messages.sendManualMessage(s.tenantId, s.lead.id, actor, { channel: 'SMS', text: 'Hello Ada', clientKey: 'k1' });
      expect(out.sent).toBe(true);
      expect(posts()).toHaveLength(2);
    });
  });

  // =============================================================================================================
  describe('D: fair batches', () => {
    it('reconcileUnknownMessages: 30 tenants with unsettled rows behind broken accounts reach a healthy tenant within 8 ticks (31 tenants with two stuck rows, 10 per tick)', async () => {
      await prisma.aiRepMessage.updateMany({ where: { tenantId: { in: tenants }, status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
      const good = await seed();
      const bad: any[] = [];
      for (let i = 0; i < 30; i++) bad.push(await seed());
      const at = (min: number) => new Date(Date.now() - min * 60_000);
      const badFrom = new Set<string>();
      for (const b of bad) {
        badFrom.add(b.smsFrom);
        for (let i = 0; i < 2; i++) await prisma.aiRepMessage.create({ data: { tenantId: b.tenantId, leadId: b.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: `x${i}`, idempotencyKey: `fb-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: b.smsFrom, toNumber: b.leadPhone, createdAt: at(20 + i) } });
      }
      const goodRow = await prisma.aiRepMessage.create({ data: { tenantId: good.tenantId, leadId: good.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'hello good', idempotencyKey: `fg-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: good.smsFrom, toNumber: good.leadPhone, createdAt: at(10) } });
      handler = (c) => {
        const from = new URL(c.url).searchParams.get('From') ?? '';
        if (badFrom.has(from)) return { status: 401, body: { code: 20003, message: 'Authenticate' } };
        return { status: 200, body: { messages: [{ sid: 'SMgood0000000000000000000000000001', status: 'delivered', direction: 'outbound-api', body: 'hello good', date_created: new Date(goodRow.createdAt.getTime() + 2000).toUTCString() }] } };
      };
      let ticks = 0;
      for (; ticks < 10; ticks++) {
        await reconcileUnknownMessages(new Date());
        if ((await prisma.aiRepMessage.findUnique({ where: { id: goodRow.id } })).providerSid) break;
      }
      expect(ticks).toBeLessThanOrEqual(7);
    });

    it('runMessageWakeups: 25 tenants whose wake-up cannot be cleared (an open call) do not keep a healthy tenant waiting more than 3 ticks', async () => {
      await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { in: tenants } }, data: { messageDueAt: null } });
      for (let i = 0; i < 25; i++) {
        const s = await seed();
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - (100 - i) * 60_000), nextActionType: 'CALL', startedAt: new Date('2026-12-01T00:00:00Z') } });
        await prisma.aiRepCall.create({ data: { tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, idempotencyKey: `oc-${randomUUID()}`, platformCallId: `pc-${randomUUID()}`, toNumber: s.leadPhone, startedAt: new Date(now.getTime() - 60_000) } });
      }
      const good = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: good.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - 10 * 60_000), startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date(now.getTime() + 86_400_000) } });
      let ticks = 0;
      for (; ticks < 6; ticks++) {
        await runMessageWakeups(now);
        if (!(await prisma.aiRepEnrollment.findUnique({ where: { id: good.enrollment.id } })).messageDueAt) break;
      }
      expect(ticks).toBeLessThan(3);
    });

    it('M5-BUG-4: a paused AI clears the wake-up; after the AI is resumed the unanswered question is still answered, without any new message', async () => {
      await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { in: tenants } }, data: { messageDueAt: null } });
      const s = await seed({ settingsOver: { knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [], bookingLink: 'https://cal.example.com/ada' }, paused: true, sendDays: [0, 1, 2, 3, 4, 5, 6] } });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date(now.getTime() + 86_400_000), messageDueAt: new Date(now.getTime() - 60_000), ownerUserId: 'nobody' } });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'How much?', providerSid: sid(), status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom, createdAt: new Date(now.getTime() - 5 * 60_000), answerAfter: new Date(now.getTime() - 4 * 60_000) } });
      await runMessageWakeups(now);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).messageDueAt).toBeNull();
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { paused: false } });
      classification = { category: 'question', summary: 'price', answer: 'It is described on our site.', confident: true, stopAll: false };
      
      await runTick(now);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', kind: 'ANSWER' } })).toBe(1);
    });

    it('settleOrphanCalls: rows of many tenants that cannot be settled yet reach a healthy tenant within 6 ticks (13 tenants, 5 per tick, two stuck rows each)', async () => {
      const mkCall = (s: any, extra: any) => prisma.aiRepCall.create({ data: { tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, idempotencyKey: `oc-${randomUUID()}`, toNumber: s.leadPhone, ...extra } });
      for (let i = 0; i < 12; i++) {
        const s = await seed();
        await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { nextActionType: 'EMAIL' } });
        for (let j = 0; j < 2; j++) await mkCall(s, { platformCallId: `pc-${randomUUID()}`, startedAt: new Date(Date.now() - 40 * 60_000 + j * 1000) });
      }
      const good = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: good.enrollment.id }, data: { nextActionType: 'EMAIL' } });
      const c = await mkCall(good, { startedAt: new Date(Date.now() - 10 * 60_000) }); // no platform id, older than 5 minutes: closable
      let ticks = 0;
      for (; ticks < 6; ticks++) {
        await settleOrphanCalls(new Date());
        if ((await prisma.aiRepCall.findUnique({ where: { id: c.id } })).resultHandledAt) break;
      }
      expect(ticks).toBeLessThanOrEqual(5);
    });
  });

  // =============================================================================================================
  describe('E: timeouts and 5xx in a row', () => {
    const many = (s: any, n: number, startOffsetMin: number, stepMin: number) =>
      (async () => {
        for (let i = 0; i < n; i++) await send(s, { idempotencyKey: `${s.enrollment.id}:t${startOffsetMin}-${i}-${randomUUID()}`, now: new Date(now.getTime() + (startOffsetMin + i * stepMin) * 60_000) }, { maxMessagesPerLeadPerDay: 10 });
      })();
    const row = (s: any) => prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });

    it('six in a row over at least 30 minutes pause the channel (one notice); six within 5 minutes or five over an hour do not', async () => {
      const a = await seed();
      handler = () => 'timeout';
      await many(a, 6, 0, 1);
      expect((await row(a)).smsFailureCount).toBe(0);
      const b = await seed();
      await many(b, 5, 0, 15);
      expect((await row(b)).smsFailureCount).toBe(0);
      const c = await seed();
      handler = () => ({ status: 503, body: {} });
      await many(c, 6, 0, 7);
      expect((await row(c)).smsFailureCount).toBe(3);
      expect(notices.filter((n) => n.tenantId === c.tenantId && /paused/.test(n.title))).toHaveLength(1);
    });
    it('a success in between resets the run; set-up errors still pause after three', async () => {
      const s = await seed();
      handler = () => 'timeout';
      await many(s, 5, 0, 8);
      handler = () => ({ status: 201, body: {} });
      await send(s, { now: new Date(now.getTime() + 45 * 60_000) }, { maxMessagesPerLeadPerDay: 10 });
      handler = () => 'timeout';
      await many(s, 5, 50, 8);
      expect((await row(s)).smsFailureCount).toBe(0);
      const t = await seed();
      handler = () => ({ status: 400, body: { code: 21606, message: 'From' } });
      await many(t, 3, 0, 1);
      expect((await row(t)).smsFailureCount).toBe(3);
    });
  });

  // =============================================================================================================
  describe('F: adopting a message found at the provider', () => {
    async function pending(s: any, body = 'Hi Ada, hello', ageMin = 20) {
      return prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body, idempotencyKey: `ad-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: new Date(Date.now() - ageMin * 60_000) } });
    }
    const msg = (row: any, over: any = {}) => ({ sid: sid(), status: 'delivered', direction: 'outbound-api', body: row.body, date_created: new Date(row.createdAt.getTime() + 2000).toUTCString(), ...over });
    const after = async (row: any) => prisma.aiRepMessage.findUnique({ where: { id: row.id } });
    beforeEach(async () => {
      await prisma.aiRepMessage.updateMany({ where: { tenantId: { in: tenants }, status: 'ATTEMPTING' }, data: { status: 'FAILED' } });
    });

    it('exactly one message with the same text in the window is adopted', async () => {
      const s = await seed();
      const r = await pending(s);
      const m = msg(r);
      handler = () => ({ status: 200, body: { messages: [m] } });
      await reconcileUnknownMessages(new Date());
      expect(await after(r)).toMatchObject({ providerSid: m.sid, status: 'DELIVERED' });
    });
    it('two similar messages: none is adopted (the row stays unconfirmed, never re-sent); after an hour it is closed UNCONFIRMED', async () => {
      const s = await seed();
      const r = await pending(s);
      handler = () => ({ status: 200, body: { messages: [msg(r), msg(r)] } });
      await reconcileUnknownMessages(new Date());
      expect(await after(r)).toMatchObject({ status: 'ATTEMPTING', providerSid: null });
      await prisma.aiRepMessage.update({ where: { id: r.id }, data: { createdAt: new Date(Date.now() - 70 * 60_000) } });
      await reconcileUnknownMessages(new Date());
      expect(await after(r)).toMatchObject({ status: 'FAILED', errorCode: 'UNCONFIRMED' });
      expect(posts()).toHaveLength(0);
    });
    it('a message another row already owns is not adopted; a different text is not adopted', async () => {
      const s = await seed();
      const r = await pending(s);
      const owner = await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: r.body, providerSid: 'SMowned000000000000000000000000001', idempotencyKey: `ow-${randomUUID()}`, status: 'SENT', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      handler = () => ({ status: 200, body: { messages: [msg(r, { sid: owner.providerSid }), msg(r, { body: 'something else entirely' })] } });
      await reconcileUnknownMessages(new Date());
      expect(await after(r)).toMatchObject({ status: 'ATTEMPTING', providerSid: null });
    });
    it('clock skew: created 30 seconds before the attempt is adopted; 2 minutes before or 11 minutes after is not; 5 minutes after is', async () => {
      const s = await seed();
      const cases: Array<[number, boolean]> = [[-30_000, true], [-120_000, false], [11 * 60_000, false], [5 * 60_000, true]];
      for (const [offset, adopt] of cases) {
        const r = await pending(s, `body ${offset}`);
        handler = () => ({ status: 200, body: { messages: [msg(r, { date_created: new Date(r.createdAt.getTime() + offset).toUTCString() })] } });
        await reconcileUnknownMessages(new Date());
        expect([offset, Boolean((await after(r)).providerSid)]).toEqual([offset, adopt]);
      }
    });
    it('the lookup is for the message window, not for a calendar day, and never repeats the send', async () => {
      const s = await seed();
      await pending(s);
      handler = () => ({ status: 200, body: { messages: [] } });
      await reconcileUnknownMessages(new Date());
      const q = new URL(calls.find((c) => c.method === 'GET')!.url).searchParams;
      expect(q.get('DateSent')).toBeNull();
      expect(q.get('DateSent>') && q.get('DateSent<')).toBeTruthy();
      expect(posts()).toHaveLength(0);
    });
  });

  // =============================================================================================================
  describe('G: opt-out over all numbers, wake-up in the inbound transaction, inbound routing', () => {
    const fields = (s: any, from: string, text: string, channel: 'SMS' | 'WHATSAPP' = 'SMS', over: Record<string, string> = {}): Array<[string, string]> =>
      Object.entries({ MessageSid: sid(), From: channel === 'SMS' ? from : `whatsapp:${from}`, To: channel === 'SMS' ? s.smsFrom : `whatsapp:${s.waFrom}`, Body: text, ...over });

    it('STOP from one number covers the lead\'s other number on that channel only; START from either restores both; a later message never undoes a STOP', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559951', phone: '+16475559952' } });
      await (await processInbound(s.tenantId, fields(s, '+14165559951', 'STOP'), now)).after();
      const sup = async (ch: string) => (await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId, channel: ch } })).map((r: any) => r.value).sort();
      expect(await sup('SMS')).toEqual(['+14165559951', '+16475559952']);
      expect(await sup('WHATSAPP')).toEqual([]);
      await (await processInbound(s.tenantId, fields(s, '+16475559952', 'we talked'), now)).after();
      expect(await sup('SMS')).toHaveLength(2);
      await (await processInbound(s.tenantId, fields(s, '+16475559952', 'start'), now)).after();
      expect(await sup('SMS')).toEqual([]);
      expect((await prisma.lead.findUnique({ where: { id: s.lead.id } })).smsConsent).toBe(true);
      await (await processInbound(s.tenantId, fields(s, '+14165559951', 'STOP', 'WHATSAPP'), now)).after();
      expect(await sup('WHATSAPP')).toHaveLength(2);
      expect(await sup('SMS')).toEqual([]);
    });
    it('START does not lift a manual block or a wrong-number mark of the lead\'s other number', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559961', phone: '+16475559962' } });
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: '+16475559962', reason: 'MANUAL', source: 'qa' } });
      await (await processInbound(s.tenantId, fields(s, '+14165559961', 'STOP'), now)).after();
      await (await processInbound(s.tenantId, fields(s, '+14165559961', 'START'), now)).after();
      expect((await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId } })).map((r: any) => `${r.value}:${r.reason}`)).toEqual(['+16475559962:MANUAL']);
    });
    it('a free-text refusal covers all of the lead\'s numbers on the channel', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559971', phone: '+16475559972' } });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), ownerUserId: 'nobody' } });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'please do not message me', providerSid: sid(), status: 'RECEIVED', fromNumber: '+14165559971', toNumber: s.smsFrom, createdAt: new Date(now.getTime() - 3 * 60_000), answerAfter: new Date(now.getTime() - 2 * 60_000) } });
      classification = { category: 'unsubscribe', summary: 'refuses', answer: null, confident: true, stopAll: false };
      await processEnrollment(s.enrollment.id, now);
      expect((await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId, channel: 'SMS' } })).map((r: any) => r.value).sort()).toEqual(['+14165559971', '+16475559972']);
    });
    it('the wake-up is stored in the same transaction as the message (no after-hook needed), and a STOP sets none', async () => {
      const s = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { messageDueAt: null } });
      await processInbound(s.tenantId, fields(s, s.leadPhone, 'How much does it cost?'), now); // result.after() deliberately not run
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      expect(e.messageDueAt).toBeTruthy();
      expect(e.messageDueAt.getTime() - now.getTime()).toBeGreaterThanOrEqual(20_000);
      expect(e.messageDueAt.getTime() - now.getTime()).toBeLessThanOrEqual(90_000);
      const t = await seed();
      await prisma.aiRepEnrollment.update({ where: { id: t.enrollment.id }, data: { messageDueAt: null } });
      await processInbound(t.tenantId, fields(t, t.leadPhone, 'STOP'), now);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: t.enrollment.id } })).messageDueAt).toBeNull();
    });

    describe('inbound routing by messaging service and by account', () => {
      const ACC = `AC${'6'.repeat(32)}`;
      const svc = (c: string) => `MG${c.repeat(32)}`;
      async function serviceTenant(service: string, account = ACC, token = 'p3qa-shared-account-token-0123456') {
        const s = await seed({ connection: false });
        await conn.saveMessagingConnection(s.tenantId, { accountSid: account, authToken: token, messagingServiceSid: service });
        return { ...s, token };
      }
      const hit = async (f: Array<[string, string]>, token: string) => {
        const full = '/api/v1/public/twilio/messaging/inbound';
        const res = await fetch(`${base}${full}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': twilioSignature(token, `${PUBLIC}${full}`, f) }, body: new URLSearchParams(f).toString() });
        return res.status;
      };
      it('by MessagingServiceSid: the service picks its tenant; two service-only tenants on one account are never guessed between', async () => {
        const a = await serviceTenant(svc('c'));
        const b = await serviceTenant(svc('d'));
        const f = (s: any, extra: Record<string, string>): Array<[string, string]> => Object.entries({ MessageSid: sid(), From: s.leadPhone, To: '+14165558899', Body: 'hello', ...extra });
        expect(await conn.tenantBySender('+14165558899', 'SMS', { messagingServiceSid: svc('c') })).toBe(a.tenantId);
        expect(await conn.tenantBySender('+14165558899', 'SMS', { messagingServiceSid: svc('d') })).toBe(b.tenantId);
        // only the account id: two candidates -> nobody
        expect(await conn.tenantBySender('+14165558899', 'SMS', { accountSid: ACC })).toBeNull();
        expect(await hit(f(a, { AccountSid: ACC }), a.token)).toBe(403);
        expect(await hit(f(a, { MessagingServiceSid: svc('c'), AccountSid: ACC }), a.token)).toBe(200);
        expect(await prisma.aiRepMessage.count({ where: { tenantId: a.tenantId, direction: 'INBOUND' } })).toBe(1);
        expect(await prisma.aiRepMessage.count({ where: { tenantId: b.tenantId, direction: 'INBOUND' } })).toBe(0);
        // a service id of tenant A with the wrong tenant's token is refused
        expect(await hit(f(a, { MessagingServiceSid: svc('c') }), 'wrong-token-0123456789abcdef')).toBe(403);
      });
      it('by AccountSid: exactly one service-only tenant on the account is found; WhatsApp is never routed by service or account; a malformed hint is ignored', async () => {
        const acc2 = `AC${'5'.repeat(32)}`;
        const only = await serviceTenant(svc('e'), acc2);
        expect(await conn.tenantBySender('+14165558898', 'SMS', { accountSid: acc2 })).toBe(only.tenantId);
        expect(await conn.tenantBySender('+14165558898', 'WHATSAPP', { accountSid: acc2, messagingServiceSid: svc('e') })).toBeNull();
        expect(await conn.tenantBySender('+14165558898', 'SMS', { accountSid: 'AC123', messagingServiceSid: 'MG1' })).toBeNull();
        expect(await conn.tenantBySender('+14165558898', 'SMS', {})).toBeNull();
      });
      it('a number that is a tenant\'s own wins over a service hint of another tenant', async () => {
        const a = await serviceTenant(svc('f'), `AC${'4'.repeat(32)}`);
        const b = await seed();
        expect(await conn.tenantBySender(b.smsFrom, 'SMS', { messagingServiceSid: svc('f') })).toBe(b.tenantId);
        expect(a.tenantId).not.toBe(b.tenantId);
      });
    });
  });
});
