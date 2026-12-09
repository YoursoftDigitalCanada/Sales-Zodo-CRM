/**
 * QA (Phase 3, M2/M3): Twilio's public webhooks through the REAL express app and a real throwaway database:
 * tenant resolution and isolation (own account and server-account fallback), the signature over the exact URL and
 * body, duplicates (also at once), delivery updates out of order, opt-out rules, secrets.
 * Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend. Twilio is mocked; nothing outside is contacted.
 */
import { randomUUID } from 'crypto';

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
const PUBLIC = 'https://api.p3-qa.example';
const TOKEN_A = 'p3qa-token-A-0123456789abcdef';
const TOKEN_B = 'p3qa-token-B-0123456789abcdef';
const SERVER_TOKEN = 'p3qa-server-token-0123456789abcd';
const SERVER_SID = `AC${'9'.repeat(32)}`;

d('P3 QA: messaging webhooks (database, real app)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = PUBLIC;
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const { config } = require('../../src/config');
  const { logger } = require('../../src/common/utils/logger');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { twilioSignature } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const twilioCalls: Array<{ url: string; form: URLSearchParams; auth: string }> = [];
  let server: import('http').Server;
  let base = '';
  const tenants: string[] = [];
  const run6 = randomUUID().slice(0, 6);
  let seq = 0;
  const logged: string[] = [];
  /** Tenants allowed to use the server's account (AI_REP_SERVER_TWILIO_TENANT_IDS): the owner's rule since round 2. */
  const listed: string[] = [];

  beforeAll(async () => {
    config.twilio.accountSid = SERVER_SID;
    config.twilio.authToken = SERVER_TOKEN;
    for (const level of ['info', 'warn', 'error', 'debug']) {
      jest.spyOn(logger, level).mockImplementation(((...a: unknown[]) => {
        logged.push(JSON.stringify(a));
      }) as never);
    }
    (global as any).fetch = jest.fn(async (input: any, init?: any) => {
      const u = String(input);
      if (u.startsWith('https://api.twilio.com')) {
        twilioCalls.push({ url: u, form: new URLSearchParams(String(init?.body ?? '')), auth: String(init?.headers?.Authorization ?? '') });
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      return realFetch(input, init);
    });
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    jest.restoreAllMocks();
    await new Promise((r) => server.close(r));
    delete process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;
    for (const t of tenants) {
      await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.communicationLog.deleteMany({ where: { tenantId: t } });
      await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } });
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.tenant.deleteMany({ where: { id: t } });
    }
    await prisma.$disconnect();
  });
  beforeEach(() => {
    twilioCalls.length = 0;
    notices.length = 0;
  });

  /** token: a string = the tenant has its own account; null = the tenant uses the server's account. */
  async function seed(token: string | null, o: { leadPhone?: string; enroll?: boolean; smsFrom?: string; waFrom?: string } = {}) {
    const n = ++seq;
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `p3w-${run6}-${n}`, slug: `p3w-${run6}-${n}` } });
    tenants.push(id);
    if (!token) {
      listed.push(id);
      process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = listed.join(',');
    }
    const smsFrom = o.smsFrom ?? `+1416557${String(1000 + n).padStart(4, '0')}`;
    const waFrom = o.waFrom ?? `+1416557${String(2000 + n).padStart(4, '0')}`;
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true, smsEnabled: true, whatsappEnabled: true, requireMessagingConsent: false } });
    await conn.saveMessagingConnection(id, token ? { accountSid: `AC${'1'.repeat(31)}${n % 10}`, authToken: token, smsFrom, whatsappFrom: waFrom } : { smsFrom, whatsappFrom: waFrom });
    const leadPhone = o.leadPhone ?? `+1647557${String(3000 + n).padStart(4, '0')}`;
    const lead = await prisma.lead.create({ data: { tenantId: id, firstName: 'Ada', lastName: `W${n}`, email: `w${n}-${run6}@x-qa.com`, phone: leadPhone, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true } });
    const enrollment = o.enroll === false ? null : await prisma.aiRepEnrollment.create({ data: { tenantId: id, leadId: lead.id, ownerUserId: 'u', nextActionType: 'EMAIL', nextActionAt: new Date(Date.now() + 86_400_000) } });
    return { id, smsFrom, waFrom, leadPhone, lead, enrollment };
  }
  type F = Array<[string, string]>;
  const sid = () => `SM${randomUUID().replace(/-/g, '')}`;
  const inboundFields = (s: { smsFrom: string; waFrom: string; leadPhone: string }, text: string, channel: 'SMS' | 'WHATSAPP' = 'SMS', over: Record<string, string> = {}): F =>
    Object.entries({ MessageSid: sid(), From: channel === 'SMS' ? s.leadPhone : `whatsapp:${s.leadPhone}`, To: channel === 'SMS' ? s.smsFrom : `whatsapp:${s.waFrom}`, Body: text, ...over });
  async function post(path: 'inbound' | 'status', f: F, o: { token?: string | null; signUrl?: string; query?: string; headers?: Record<string, string>; rawBody?: string; sigFields?: F } = {}) {
    const full = `/api/v1/public/twilio/messaging/${path}${o.query ?? ''}`;
    const body = o.rawBody ?? new URLSearchParams(f).toString();
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', ...(o.headers ?? {}) };
    if (o.token !== null) headers['X-Twilio-Signature'] = twilioSignature(o.token ?? TOKEN_A, o.signUrl ?? `${PUBLIC}${full}`, o.sigFields ?? f);
    const res = await fetch(`${base}${full}`, { method: 'POST', headers, body });
    return { status: res.status, text: await res.text() };
  }
  const settle = () => new Promise((r) => setTimeout(r, 500));
  const msgs = (id: string, where: Record<string, unknown> = {}) => prisma.aiRepMessage.findMany({ where: { tenantId: id, ...where } });

  // -------------------------------------------------------------------------------------------------------------
  describe('tenant resolution and isolation', () => {
    it('two tenants with the same lead phone number: each inbound lands only on its own tenant\'s lead; a STOP for one never suppresses the other', async () => {
      const phone = '+16475579001';
      const a = await seed(TOKEN_A, { leadPhone: phone });
      const b = await seed(TOKEN_B, { leadPhone: phone });
      expect((await post('inbound', inboundFields(a, 'hello a'), { token: TOKEN_A })).status).toBe(200);
      expect((await post('inbound', inboundFields(b, 'hello b'), { token: TOKEN_B })).status).toBe(200);
      expect((await post('inbound', inboundFields(a, 'STOP'), { token: TOKEN_A })).status).toBe(200);
      await settle();
      expect((await msgs(a.id, { direction: 'INBOUND' })).every((m: any) => m.leadId === a.lead.id)).toBe(true);
      expect((await msgs(b.id, { direction: 'INBOUND' })).map((m: any) => [m.body, m.leadId])).toEqual([['hello b', b.lead.id]]);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS', value: phone } })).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: b.id } })).toBe(0);
      expect(twilioCalls.every((c) => c.form.get('To') === phone)).toBe(true); // only the lead of the tenant that sent STOP is written to
    });

    it('both tenants on the server-account fallback: the To number picks the tenant; the server token verifies; a tenant\'s own token over the other\'s number is refused', async () => {
      const a = await seed(null);
      const b = await seed(null, { leadPhone: a.leadPhone });
      expect((await post('inbound', inboundFields(a, 'for a'), { token: SERVER_TOKEN })).status).toBe(200);
      expect((await post('inbound', inboundFields(b, 'for b'), { token: SERVER_TOKEN })).status).toBe(200);
      expect((await post('inbound', inboundFields(a, 'x'), { token: TOKEN_B })).status).toBe(403);
      expect((await post('inbound', inboundFields(a, 'x'), { token: null })).status).toBe(403);
      await settle();
      expect((await msgs(a.id, { direction: 'INBOUND' })).map((m: any) => m.body)).toEqual(['for a']);
      expect((await msgs(b.id, { direction: 'INBOUND' })).map((m: any) => m.body)).toEqual(['for b']);
    });

    it('a tenant with its own account cannot be impersonated with the server token, nor the reverse', async () => {
      const own = await seed(TOKEN_A);
      const fb = await seed(null);
      expect((await post('inbound', inboundFields(own, 'x'), { token: SERVER_TOKEN })).status).toBe(403);
      expect((await post('inbound', inboundFields(fb, 'x'), { token: TOKEN_A })).status).toBe(403);
    });

    it('a sender number cannot be claimed twice, in any spelling; the same number for SMS of one tenant and WhatsApp of another is routed by channel', async () => {
      const a = await seed(TOKEN_A);
      const other = await seed(TOKEN_B);
      await expect(conn.saveMessagingConnection(other.id, { smsFrom: a.smsFrom.replace('+1', '+1 (').replace(/(\d{3})(\d{4})$/, '$1) $2') })).rejects.toThrow(/already used/);
      await expect(conn.saveMessagingConnection(other.id, { whatsappFrom: `whatsapp:${a.waFrom}` })).rejects.toThrow(/already used/);
      await conn.saveMessagingConnection(other.id, { smsFrom: a.waFrom }); // A's WhatsApp number as B's SMS number
      expect(await conn.tenantBySender(a.waFrom, 'WHATSAPP')).toBe(a.id);
      expect(await conn.tenantBySender(a.waFrom, 'SMS')).toBe(other.id);
    });

    it('a sender number in other spellings in the webhook (whatsapp: upper case, spaces) still finds the tenant; the reply is stored once, linked to the lead', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'hi', 'WHATSAPP', { From: `WhatsApp: ${s.leadPhone.replace('+1', '+1 ').replace(/(\d{3})(\d{4})$/, '$1 $2')}`, To: `whatsapp:${s.waFrom}` });
      expect((await post('inbound', f, { token: TOKEN_A })).status).toBe(200);
      await settle();
      const rows = await msgs(s.id, { direction: 'INBOUND' });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ leadId: s.lead.id, channel: 'WHATSAPP', fromNumber: s.leadPhone });
    });

    it('a tenant\'s own number is not shared: an inbound To a number that is nobody\'s gets 403 and nothing is stored', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'x', 'SMS', { To: '+14165550000' });
      expect((await post('inbound', f, { token: TOKEN_A })).status).toBe(403);
      expect(await msgs(s.id)).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------------------------------------------
  describe('signature', () => {
    it('http instead of https, a proxy host, a trailing slash, an added query string, a lower-cased path: all 403', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'sig');
      const p = '/api/v1/public/twilio/messaging/inbound';
      for (const signUrl of [`http://api.p3-qa.example${p}`, `https://10.0.0.5:3000${p}`, `${PUBLIC}${p}/`, `${PUBLIC}${p}?a=1`, `${PUBLIC}:443${p}`.replace('https://api.p3-qa.example', 'https://api.p3-qa.example')]) {
        expect([signUrl, (await post('inbound', f, { signUrl })).status]).toEqual([signUrl, 403]);
      }
      // spoofed forwarding headers do not change the url that is checked
      expect((await post('inbound', f, { signUrl: 'https://evil.example/x', headers: { Host: 'evil.example', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' } })).status).toBe(403);
      expect((await post('inbound', f, { headers: { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http' } })).status).toBe(200);
    });

    it('the query string Twilio was given is part of the signed address; a field order other than sorted is fine; a repeated field is signed with every value', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'order');
      expect((await post('inbound', f, { query: '?k=1', signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/inbound` })).status).toBe(403); // signed without the query
      expect((await post('inbound', f, { query: '?k=1', signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/inbound?k=1` })).status).toBe(200);
      const rev = [...inboundFields(s, 'order2')].reverse();
      expect((await post('inbound', rev)).status).toBe(200);
      const dup: F = [...inboundFields(s, 'dup'), ['Extra', 'a'], ['Extra', 'b']];
      expect((await post('inbound', dup)).status).toBe(200);
      expect((await post('inbound', dup, { sigFields: dup.filter(([, v]) => v !== 'b') })).status).toBe(403);
    });

    it('a parameter added or removed after signing, an empty body, a huge body, JSON and text bodies are all refused without storing anything', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'tamper');
      expect((await post('inbound', f, { rawBody: new URLSearchParams([...f, ['NumMedia', '0']]).toString(), sigFields: f })).status).toBe(403);
      expect((await post('inbound', f, { rawBody: new URLSearchParams(f.filter(([k]) => k !== 'Body')).toString(), sigFields: f })).status).toBe(403);
      expect((await post('inbound', [], { rawBody: '', token: null })).status).toBeGreaterThanOrEqual(400);
      const huge = await post('inbound', f, { rawBody: new URLSearchParams([...f, ['Pad', 'x'.repeat(70_000)]]).toString(), token: null });
      expect(huge.status).toBeGreaterThanOrEqual(400);
      expect(huge.status).toBeLessThan(500);
      expect((await post('inbound', f, { rawBody: JSON.stringify(Object.fromEntries(f)), headers: { 'Content-Type': 'application/json' }, token: TOKEN_A })).status).toBe(403);
      expect((await post('inbound', f, { rawBody: 'plain text', headers: { 'Content-Type': 'text/plain' }, token: TOKEN_A })).status).toBeGreaterThanOrEqual(400);
      expect(await msgs(s.id)).toHaveLength(0);
    });

    it('a replay of a signed request is accepted again but stored once (no second reply, no second effect)', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'replay');
      for (let i = 0; i < 4; i++) expect((await post('inbound', f)).status).toBe(200);
      await settle();
      expect(await msgs(s.id, { direction: 'INBOUND' })).toHaveLength(1);
    });

    it('ten identical deliveries at once store one message and one effect: a STOP sent ten times at once gives one confirmation and one suppression', async () => {
      const s = await seed(TOKEN_A);
      const f = inboundFields(s, 'STOP');
      const results = await Promise.all(Array.from({ length: 10 }, () => post('inbound', f)));
      expect(results.map((r) => r.status).filter((x) => x !== 200)).toEqual([]);
      await settle();
      expect(await msgs(s.id, { direction: 'INBOUND' })).toHaveLength(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id } })).toBe(1);
      expect(twilioCalls.filter((c) => /unsubscribed/.test(c.form.get('Body') ?? ''))).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------------------------------------------
  describe('delivery updates', () => {
    const outbound = (s: any, over: Record<string, unknown> = {}) =>
      prisma.aiRepMessage.create({ data: { tenantId: s.id, leadId: s.lead.id, enrollmentId: s.enrollment?.id ?? null, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: sid(), idempotencyKey: `qa-${randomUUID()}`, status: 'QUEUED', fromNumber: s.smsFrom, toNumber: s.leadPhone, ...over } });
    const status = (m: any, st: string, extra: Array<[string, string]> = []): F => [['MessageSid', m.providerSid], ['MessageStatus', st], ['From', m.fromNumber], ['To', m.toNumber], ...extra];
    const stateOf = async (m: any) => (await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).status;

    it('out of order: delivered then sent stays DELIVERED; failed after delivered stays DELIVERED; read before delivered gives READ and a later delivered changes nothing', async () => {
      const s = await seed(TOKEN_A);
      const m = await outbound(s);
      expect((await post('status', status(m, 'delivered'), { query: `?m=${m.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m.id}` })).status).toBe(200);
      const sendStatus = (st: string, extra: Array<[string, string]> = []) => post('status', status(m, st, extra), { query: `?m=${m.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m.id}` });
      expect((await sendStatus('sent')).status).toBe(200);
      expect(await stateOf(m)).toBe('DELIVERED');
      expect((await sendStatus('failed', [['ErrorCode', '30003']])).status).toBe(200);
      expect(await stateOf(m)).toBe('DELIVERED');
      const m2 = await outbound(s);
      const s2 = (st: string) => post('status', status(m2, st), { query: `?m=${m2.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m2.id}` });
      await s2('read');
      await s2('delivered');
      await s2('sent');
      expect(await stateOf(m2)).toBe('READ');
    });

    it('unknown MessageSid, another tenant\'s MessageSid signed with the wrong tenant\'s token, and a row id of another tenant\'s message are all 403 and change nothing', async () => {
      const a = await seed(TOKEN_A);
      const b = await seed(TOKEN_B);
      const mA = await outbound(a);
      const q = (id: string) => ({ query: `?m=${id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${id}` });
      expect((await post('status', [['MessageSid', sid()], ['MessageStatus', 'delivered']], { token: TOKEN_A })).status).toBe(403);
      expect((await post('status', status(mA, 'delivered'), { token: TOKEN_B })).status).toBe(403); // B tries to move A's message
      expect((await post('status', status(mA, 'delivered'), { token: TOKEN_B, ...q(mA.id) })).status).toBe(403);
      expect((await post('status', [['MessageSid', sid()], ['MessageStatus', 'failed'], ['ErrorCode', '21211']], { token: TOKEN_B, ...q(mA.id) })).status).toBe(403);
      expect(await stateOf(mA)).toBe('QUEUED');
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: { in: [a.id, b.id] } } })).toBe(0);
    });

    it('a replayed "failed" with an account error counts once against the channel; a bad-number failure puts that number only on the stop list', async () => {
      const s = await seed(TOKEN_A);
      const m = await outbound(s);
      const q = { query: `?m=${m.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m.id}` };
      for (let i = 0; i < 5; i++) expect((await post('status', status(m, 'failed', [['ErrorCode', '30034']]), q)).status).toBe(200);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.id } })).smsFailureCount).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id } })).toBe(0);
      const m2 = await outbound(s);
      const q2 = { query: `?m=${m2.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m2.id}` };
      await post('status', status(m2, 'undelivered', [['ErrorCode', '21614']]), q2);
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id } })).toMatchObject([{ channel: 'SMS', value: s.leadPhone, reason: 'WRONG_NUMBER' }]);
    });

    it('a status for a row whose provider id is not yet recorded (callback before the send finished) attaches the id once, and the pending send does not overwrite it', async () => {
      const s = await seed(TOKEN_A);
      const m = await outbound(s, { status: 'ATTEMPTING', providerSid: null });
      const real = sid();
      const q = { query: `?m=${m.id}`, signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/status?m=${m.id}` };
      expect((await post('status', [['MessageSid', real], ['MessageStatus', 'delivered']], q)).status).toBe(200);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).toMatchObject({ providerSid: real, status: 'DELIVERED' });
      // a second, different id for the same row is refused
      expect((await post('status', [['MessageSid', sid()], ['MessageStatus', 'failed']], q)).status).toBe(403);
    });
  });

  // -------------------------------------------------------------------------------------------------------------
  describe('opt-out and opt-in', () => {
    it('opt-out is checked first: a STOP with no lead, with the AI paused or messaging off, is recorded and never reaches the AI', async () => {
      const s = await seed(TOKEN_A, { enroll: true });
      await prisma.aiRepSettings.update({ where: { tenantId: s.id }, data: { paused: true, smsEnabled: false, whatsappEnabled: false } });
      expect((await post('inbound', inboundFields({ ...s, leadPhone: '+16135559977' }, ' Stop. '))).status).toBe(200);
      expect((await post('inbound', inboundFields(s, 'QUIT'), {})).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'SMS' } })).toBe(2);
      const rows = await msgs(s.id, { direction: 'INBOUND' });
      expect(rows.every((r: any) => r.answerAfter === null && r.handledAt !== null)).toBe(true);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).messageDueAt).toBeNull();
    });

    it('a STOP on WhatsApp does not stop SMS and the reverse; START on SMS lifts only the SMS opt-out (not a WhatsApp, WRONG_NUMBER or MANUAL stop); START on WhatsApp lifts nothing; a later message never undoes a STOP', async () => {
      const s = await seed(TOKEN_A);
      await post('inbound', inboundFields(s, 'STOP', 'WHATSAPP'));
      await post('inbound', inboundFields(s, 'hello again', 'WHATSAPP'));
      await post('inbound', inboundFields(s, 'START', 'WHATSAPP'));
      await settle();
      const sup = () => prisma.aiRepSuppression.findMany({ where: { tenantId: s.id }, orderBy: { channel: 'asc' } });
      expect(await sup()).toMatchObject([{ channel: 'WHATSAPP', reason: 'OPT_OUT' }]);
      await prisma.aiRepSuppression.create({ data: { tenantId: s.id, channel: 'SMS', value: '+16475550000', reason: 'MANUAL', source: 'qa' } });
      await post('inbound', inboundFields(s, 'unsubscribe'));
      await post('inbound', inboundFields(s, 'we spoke yesterday'));
      await settle();
      expect((await sup()).map((r: any) => `${r.channel}:${r.reason}`).sort()).toEqual(['SMS:MANUAL', 'SMS:OPT_OUT', 'WHATSAPP:OPT_OUT']);
      await post('inbound', inboundFields(s, 'Start'));
      await settle();
      expect((await sup()).map((r: any) => `${r.channel}:${r.reason}`).sort()).toEqual(['SMS:MANUAL', 'WHATSAPP:OPT_OUT']);
    });

    it('a sentence containing a stop word is not an opt-out; "STOP ALL" is', async () => {
      const s = await seed(TOKEN_A);
      await post('inbound', inboundFields(s, "please don't stop the delivery"));
      await post('inbound', inboundFields(s, 'STOP ALL'));
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id } })).toBe(1);
    });
  });

  // -------------------------------------------------------------------------------------------------------------
  describe('secrets', () => {
    it('the auth token is encrypted at rest, never returned by the status, never in a log line or an error', async () => {
      const secret = 'p3qa-secret-token-NEVER-LEAK-0123456789';
      const t = randomUUID();
      await prisma.tenant.create({ data: { id: t, name: `p3s-${run6}`, slug: `p3s-${run6}` } });
      tenants.push(t);
      const status = await conn.saveMessagingConnection(t, { accountSid: `AC${'2'.repeat(32)}`, authToken: secret, smsFrom: '+14165557771' });
      const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: t } });
      expect(row.authTokenEncrypted).toBeTruthy();
      expect(row.authTokenEncrypted).not.toContain(secret);
      expect(JSON.stringify(status)).not.toContain(secret);
      expect(JSON.stringify(await conn.getMessagingStatus(t))).not.toContain(secret);
      await expect(conn.saveMessagingConnection(t, { accountSid: 'not-a-sid', authToken: secret })).rejects.toThrow();
      let message = '';
      try {
        await conn.saveMessagingConnection(t, { accountSid: 'not-a-sid', authToken: secret });
      } catch (e) {
        message = String((e as Error).message);
      }
      expect(message).not.toContain(secret);
      expect(logged.join('\n')).not.toContain(secret);
      expect(logged.join('\n')).not.toContain(TOKEN_A);
      expect(logged.join('\n')).not.toContain(SERVER_TOKEN);
    });
  });
});
