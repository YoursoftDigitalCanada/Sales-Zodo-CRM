/**
 * AI Rep P3 fix (backend), against a throwaway database (AI_REP_QA_DATABASE_URL = DATABASE_URL). Twilio is mocked at the
 * HTTP level; nothing outside this machine is contacted.
 * a. server Twilio account only for listed tenants, senders verified, g. status says what is used
 * b. inbound routing by messaging service and account   c. timeouts / 5xx pause only after a long run
 * d. lookup of a lost answer by window and text         e. an opt-out covers all of a lead's numbers
 * f. the wake-up is set with the inbound message        + fair selection in the periodic jobs
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
const notices: Array<{ tenantId: string; title: string; message: string }> = [];
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string; message: string }) => {
    notices.push({ tenantId, title: n.title, message: n.message });
  }),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));

const d = dbEnabled() ? describe : describe.skip;
const STOP = 'Reply STOP to opt out.';
const SERVER_SID = `AC${'9'.repeat(32)}`;
const SERVER_TOKEN = 'p3fix-server-token-0123456789abc';

d('P3 fix (backend)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-fix.example';
  const { prisma } = require('../../src/config/database');
  const { config } = require('../../src/config');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { sendGuarded } = require('../../src/modules/ai-rep/messaging/messaging-send');
  const { reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const { processInbound } = require('../../src/modules/ai-rep/messaging/messaging-inbound');
  const { inboundHandler, publicRequestUrl } = require('../../src/modules/ai-rep/messaging/messaging-webhook');
  const { twilioSignature } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { settleOrphanCalls } = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const { testMessagingConnection } = require('../../src/modules/ai-rep/ai-rep.messages');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  type Call = { method: string; url: string; form: URLSearchParams };
  type Reply = { status: number; body: unknown } | 'timeout';
  const calls: Call[] = [];
  let handler: (c: Call) => Reply = () => ({ status: 201, body: {} });
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const posts = () => calls.filter((c) => c.method === 'POST');
  const sid = () => `SM${randomUUID().replace(/-/g, '')}`;
  const savedEnv = process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;

  beforeAll(() => {
    config.twilio.accountSid = SERVER_SID;
    config.twilio.authToken = SERVER_TOKEN;
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const call = { method: init.method ?? 'GET', url: String(input), form: new URLSearchParams(String(init.body ?? '')) };
      calls.push(call);
      const r = handler(call);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      const body = r.status < 300 && call.method === 'POST' && r.body && Object.keys(r.body as object).length === 0 ? { sid: sid(), status: 'queued' } : r.body;
      return new Response(JSON.stringify(body), { status: r.status });
    });
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    if (savedEnv === undefined) delete process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;
    else process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = savedEnv;
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    notices.length = 0;
    handler = () => ({ status: 201, body: {} });
    delete process.env.AI_REP_SERVER_TWILIO_TENANT_IDS;
  });

  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, conn.saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  /** A tenant with no messaging connection at all. */
  const bare = async () => {
    const s = await seedTenant(prisma, conn.saveMessagingConnection, { connection: false });
    tenants.push(s.tenantId);
    return s;
  };
  let n = 0;
  const number = () => `+1416557${String(1000 + ++n).padStart(4, '0')}`;
  const own = () => ({ accountSid: `AC${'7'.repeat(31)}${n % 10}`, authToken: 'p3fix-own-token-0123456789abcdef' });
  const send = (s: any, over: any = {}, settingsOver: any = {}) =>
    sendGuarded({
      tenantId: s.tenantId,
      settings: baseSettings(settingsOver),
      lead: s.lead,
      enrollment: over.enrollment === null ? null : s.enrollment,
      channel: 'SMS',
      purpose: 'PLAN',
      body: `Hi Ada, a note from Acme. ${STOP}`,
      idempotencyKey: `${s.enrollment.id}:fix:${randomUUID()}`,
      now,
      ...over,
    });

  // ---------------------------------------------------------------------------------------------------------------
  describe('a and g. the server Twilio account and sender ownership', () => {
    it('a tenant that is not listed gets no credentials from the server account, and the status says so', async () => {
      const s = await bare();
      await prisma.aiRepMessagingConnection.create({ data: { tenantId: s.tenantId, smsFrom: number() } });
      expect(await conn.getMessagingCreds(s.tenantId)).toBeNull();
      expect(await conn.getSigningToken(s.tenantId)).toBe('');
      expect(await conn.getMessagingStatus(s.tenantId)).toMatchObject({ connected: true, usesServerAccount: false, serverAccountAvailable: false, hasAuthToken: false });
      expect(await conn.channelReady(s.tenantId, 'SMS')).toMatchObject({ ok: false, reason: expect.stringMatching(/credentials/) });
    });
    it('a listed tenant (comma-separated, spaces allowed) uses the server account; a server without credentials means nothing is used', async () => {
      const s = await bare();
      await prisma.aiRepMessagingConnection.create({ data: { tenantId: s.tenantId, smsFrom: number() } });
      process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = ` other-tenant , ${s.tenantId} `;
      expect((await conn.getMessagingCreds(s.tenantId)).creds).toEqual({ accountSid: SERVER_SID, authToken: SERVER_TOKEN });
      expect(await conn.getMessagingStatus(s.tenantId)).toMatchObject({ usesServerAccount: true, serverAccountAvailable: true });
      config.twilio.authToken = undefined;
      expect(await conn.getMessagingCreds(s.tenantId)).toBeNull();
      expect(await conn.getMessagingStatus(s.tenantId)).toMatchObject({ usesServerAccount: false, serverAccountAvailable: false });
      config.twilio.authToken = SERVER_TOKEN;
    });
    it('a tenant with its own token never reports the server account, listed or not', async () => {
      const s = await seed();
      process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = s.tenantId;
      expect(await conn.getMessagingStatus(s.tenantId)).toMatchObject({ usesServerAccount: false, hasAuthToken: true });
      expect((await conn.getMessagingCreds(s.tenantId)).creds.accountSid).not.toBe(SERVER_SID);
    });
    it('saving: an unlisted tenant must enter its own account id and token; a listed one may use the server account', async () => {
      const s = await bare();
      await expect(conn.saveMessagingConnection(s.tenantId, { smsFrom: number() })).rejects.toThrow(/your own Twilio Account SID/);
      expect(await prisma.aiRepMessagingConnection.count({ where: { tenantId: s.tenantId } })).toBe(0);
      process.env.AI_REP_SERVER_TWILIO_TENANT_IDS = s.tenantId;
      expect(await conn.saveMessagingConnection(s.tenantId, { smsFrom: number() })).toMatchObject({ connected: true, usesServerAccount: true });
    });

    describe('the provider must confirm that the account owns each sender', () => {
      const phones = new Set<string>();
      const services = new Set<string>();
      const waSenders = new Set<string>();
      beforeEach(() => {
        phones.clear();
        services.clear();
        waSenders.clear();
        handler = (c) => {
          const u = new URL(c.url);
          if (u.pathname.endsWith('/IncomingPhoneNumbers.json')) {
            const p = u.searchParams.get('PhoneNumber') ?? '';
            return { status: 200, body: { incoming_phone_numbers: phones.has(p) ? [{ phone_number: p }] : [] } };
          }
          const m = /\/v1\/Services\/(MG[0-9a-f]+)$/.exec(u.pathname);
          if (m) return services.has(m[1]) ? { status: 200, body: { sid: m[1] } } : { status: 404, body: { code: 20404, message: 'not found' } };
          if (u.pathname.endsWith('/v2/Channels/Senders')) return { status: 200, body: { senders: [...waSenders].map((x) => ({ sender_id: `whatsapp:${x}` })) } };
          if (u.pathname.endsWith('.json')) return { status: 200, body: { status: 'active' } };
          return { status: 201, body: {} };
        };
      });
      const save = (tenantId: string, input: any) => conn.saveMessagingConnection(tenantId, input, { verify: conn.verifySendersOwnership });

      it('a number the account does not own is refused with a clear message and nothing is stored', async () => {
        const s = await bare();
        const sms = number();
        await expect(save(s.tenantId, { ...own(), smsFrom: sms })).rejects.toThrow(/smsFrom: this number does not belong to your Twilio account/);
        expect(await prisma.aiRepMessagingConnection.count({ where: { tenantId: s.tenantId } })).toBe(0);
        phones.add(sms);
        expect(await save(s.tenantId, { ...own(), smsFrom: sms })).toMatchObject({ connected: true, smsFrom: sms });
        // the lookup was made with the account's own id, over HTTPS to Twilio only
        expect(calls.every((c) => c.url.startsWith('https://api.twilio.com/') || c.url.startsWith('https://messaging.twilio.com/'))).toBe(true);
      });
      it('a messaging service of another account (404) is refused; a WhatsApp sender is confirmed by the numbers or the senders list', async () => {
        const s = await bare();
        const service = `MG${'a'.repeat(32)}`;
        await expect(save(s.tenantId, { ...own(), messagingServiceSid: service })).rejects.toThrow(/messaging service does not belong/);
        services.add(service);
        const wa = number();
        await expect(save(s.tenantId, { ...own(), messagingServiceSid: service, whatsappFrom: `whatsapp:${wa}` })).rejects.toThrow(/whatsappFrom: this WhatsApp sender does not belong/);
        waSenders.add(wa);
        expect(await save(s.tenantId, { ...own(), messagingServiceSid: service, whatsappFrom: `whatsapp:${wa}` })).toMatchObject({ messagingServiceSid: service, whatsappFrom: wa });
      });
      it('only senders that are new or changed are asked about; new credentials ask about all of them', async () => {
        const s = await bare();
        const sms = number();
        phones.add(sms);
        const creds = own();
        await save(s.tenantId, { ...creds, smsFrom: sms });
        calls.length = 0;
        await save(s.tenantId, { whatsappFrom: sms }); // the SMS number is unchanged; the WhatsApp one is new (the same number, owned)
        expect(calls.filter((c) => c.url.includes('PhoneNumber=')).length).toBe(1);
        calls.length = 0;
        await save(s.tenantId, { ...creds, authToken: 'p3fix-another-token-0123456789abc' });
        expect(calls.filter((c) => c.url.includes('PhoneNumber=')).length).toBe(2);
      });
      it('a wrong token, or a provider that cannot be reached, refuses the save with a plain message', async () => {
        const s = await bare();
        handler = () => ({ status: 401, body: { code: 20003, message: 'Authenticate' } });
        await expect(save(s.tenantId, { ...own(), smsFrom: number() })).rejects.toThrow(/did not accept the account id and auth token/);
        handler = () => 'timeout';
        await expect(save(s.tenantId, { ...own(), smsFrom: number() })).rejects.toThrow(/could not be reached/);
        expect(await prisma.aiRepMessagingConnection.count({ where: { tenantId: s.tenantId } })).toBe(0);
      });
      it('a sender number belongs to one tenant only', async () => {
        const a = await bare();
        const b = await bare();
        const sms = number();
        phones.add(sms);
        await save(a.tenantId, { ...own(), smsFrom: sms });
        await expect(save(b.tenantId, { ...own(), smsFrom: sms })).rejects.toThrow(/already used by another account/);
        const service = `MG${'b'.repeat(32)}`;
        services.add(service);
        await save(a.tenantId, { messagingServiceSid: service });
        await expect(save(b.tenantId, { ...own(), messagingServiceSid: service })).rejects.toThrow(/already used by another account/);
      });
      it('"test connection" reports a sender the account does not own', async () => {
        const s = await bare();
        const sms = number();
        phones.add(sms);
        await save(s.tenantId, { ...own(), smsFrom: sms });
        expect(await testMessagingConnection(s.tenantId)).toMatchObject({ ok: true });
        phones.clear();
        expect(await testMessagingConnection(s.tenantId)).toMatchObject({ ok: false, message: expect.stringMatching(/does not belong to your Twilio account/) });
      });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('b. inbound SMS of a tenant that has only a messaging service', () => {
    const service = (c: string) => `MG${c.repeat(32)}`;
    const onlyService = async (c: string) => {
      const s = await bare();
      const creds = own();
      await conn.saveMessagingConnection(s.tenantId, { ...creds, messagingServiceSid: service(c) });
      return { ...s, ...creds, service: service(c) };
    };
    it('is routed by MessagingServiceSid, then by AccountSid when the account has exactly one such tenant', async () => {
      const a = await onlyService('c');
      const to = number();
      expect(await conn.tenantBySender(to, 'SMS', { messagingServiceSid: a.service })).toBe(a.tenantId);
      expect(await conn.tenantBySender(to, 'SMS', { accountSid: a.accountSid })).toBe(a.tenantId);
      expect(await conn.tenantBySender(to, 'SMS', { messagingServiceSid: service('d') })).toBeNull();
      expect(await conn.tenantBySender(to, 'SMS', {})).toBeNull();
      expect(await conn.tenantBySender(to, 'WHATSAPP', { messagingServiceSid: a.service, accountSid: a.accountSid })).toBeNull(); // WhatsApp has its own sender
    });
    it('a number match always wins, and a tenant that has its own number is not matched by the account alone', async () => {
      const withNumber = await seed();
      expect(await conn.tenantBySender(withNumber.smsFrom, 'SMS', { accountSid: 'AC' + '0'.repeat(32) })).toBe(withNumber.tenantId);
      const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: withNumber.tenantId } });
      expect(await conn.tenantBySender(number(), 'SMS', { accountSid: row.accountSid })).toBeNull();
    });
    it('two tenants of the same account without a number cannot be told apart by the account, only by their service', async () => {
      const a = await onlyService('e');
      const b = await bare();
      await prisma.aiRepMessagingConnection.create({ data: { tenantId: b.tenantId, accountSid: a.accountSid, authTokenEncrypted: (await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: a.tenantId } })).authTokenEncrypted, messagingServiceSid: service('f') } });
      const to = number();
      expect(await conn.tenantBySender(to, 'SMS', { accountSid: a.accountSid })).toBeNull();
      expect(await conn.tenantBySender(to, 'SMS', { messagingServiceSid: service('f'), accountSid: a.accountSid })).toBe(b.tenantId);
    });
    it('the real webhook handler stores the message of such a tenant, checks the signature with its token, and refuses a wrong one', async () => {
      const a = await onlyService('1');
      const lead = await prisma.lead.create({ data: { tenantId: a.tenantId, firstName: 'Zed', lastName: 'Q', email: `z-${randomUUID().slice(0, 6)}@x-qa.com`, phone: '+16475557001', country: 'Canada', timezone: 'America/Toronto' } });
      const fields: Array<[string, string]> = [['MessageSid', sid()], ['AccountSid', a.accountSid], ['MessagingServiceSid', a.service], ['From', '+16475557001'], ['To', number()], ['Body', 'hello there']];
      const call = async (token: string) => {
        const raw = Buffer.from(new URLSearchParams(fields).toString());
        const req: any = { body: raw, originalUrl: '/api/v1/public/twilio/messaging/inbound', query: {}, get: () => '' };
        req.get = (h: string) => (h.toLowerCase() === 'x-twilio-signature' ? twilioSignature(token, publicRequestUrl(req), fields) : undefined);
        const res: any = { statusCode: 0, status(c: number) { this.statusCode = c; return this; }, json() { return this; }, type() { return this; }, send() { return this; } };
        await inboundHandler(req, res);
        return res.statusCode;
      };
      expect(await call('not-the-token-0123456789abcdef')).toBe(403);
      expect(await call(a.authToken)).toBe(200);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: a.tenantId, direction: 'INBOUND', leadId: lead.id } })).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('c. timeouts and 5xx are not set-up errors', () => {
    const at = (min: number) => new Date(now.getTime() + min * 60_000);
    const lots = { maxMessagesPerLeadPerDay: 99 };
    it('three timeouts do not pause the channel; a long run (6 in a row over at least 30 minutes) does, with a "provider unreachable" notice', async () => {
      const s = await seed();
      handler = () => 'timeout';
      for (const min of [0, 1, 2]) expect((await send(s, { now: at(min) }, lots)).status).toBe('unconfirmed');
      let row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect([row.smsFailureCount, row.smsTransientCount]).toEqual([0, 3]);
      expect((await conn.channelReady(s.tenantId, 'SMS')).ok).toBe(true);
      for (const min of [3, 4, 5, 20]) await send(s, { now: at(min) }, lots); // 7 in a row, but only 20 minutes long
      row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(row.smsFailureCount).toBe(0);
      expect(notices).toHaveLength(0);
      await send(s, { now: at(31) }, lots);
      row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(row.smsFailureCount).toBe(3); // paused
      expect(row.smsTransientCount).toBe(0);
      expect(row.whatsappFailureCount).toBe(0);
      expect(notices).toHaveLength(1);
      expect(notices[0].message).toMatch(/provider has not answered/i);
      expect(notices[0].message).toMatch(/not with your account set-up/); // says it is not a set-up problem
      expect((await conn.channelReady(s.tenantId, 'SMS')).ok).toBe(false);
    });
    it('5xx counts like a timeout; one success ends the run', async () => {
      const s = await seed();
      handler = () => ({ status: 503, body: 'down' });
      for (const min of [0, 1, 2, 3, 4]) await send(s, { now: at(min) }, lots);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsTransientCount).toBe(5);
      handler = () => ({ status: 201, body: {} });
      expect((await send(s, { now: at(5) }, lots)).status).toBe('sent');
      const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect([row.smsTransientCount, row.smsTransientSince]).toEqual([0, null]);
      handler = () => 'timeout';
      await send(s, { now: at(60) }, lots);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(0); // a new run starts at 1
    });
    it('real set-up errors still pause after 3, and are not softened by timeouts in between', async () => {
      const s = await seed();
      handler = () => ({ status: 400, body: { code: 21606, message: 'From not valid' } });
      for (let i = 0; i < 3; i++) await send(s, { now: at(i) }, lots);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(3);
      expect(notices.filter((x) => /paused/.test(x.title))).toHaveLength(1);
      expect(notices[0].message).toMatch(/set-up/);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('d. finding a message whose answer was lost', () => {
    const attempt = (s: any, over: any = {}) =>
      prisma.aiRepMessage.create({
        data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'Hi Ada, a note. Reply STOP to opt out.', idempotencyKey: `d-${randomUUID()}`, status: 'ATTEMPTING', fromNumber: s.smsFrom, toNumber: s.leadPhone, startUnconfirmed: true, createdAt: new Date(Date.now() - 10 * 60_000), ...over },
      });
    const msg = (row: any, over: any = {}) => ({ sid: sid(), status: 'delivered', direction: 'outbound-api', body: row.body, date_created: new Date(row.createdAt.getTime() + 20_000).toUTCString(), ...over });
    const list = (messages: unknown[]) => {
      handler = () => ({ status: 200, body: { messages } });
    };
    const reset = () => prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING' }, data: { status: 'FAILED' } });

    it('exactly one message with the same text inside the window is adopted', async () => {
      await reset();
      const s = await seed();
      const row = await attempt(s);
      const m = msg(row);
      list([m]);
      expect(await reconcileUnknownMessages(new Date())).toBe(1);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).toMatchObject({ providerSid: m.sid, status: 'DELIVERED' });
      const query = new URL(calls[0].url).searchParams;
      expect(query.get('To')).toBe(s.leadPhone);
      expect(query.get('DateSent')).toBeNull(); // a time window, not a calendar day
      expect(query.get('DateSent>')).toBeTruthy();
    });
    it('another message to the same person (different text), or one far outside the window, is never taken', async () => {
      await reset();
      const s = await seed();
      const row = await attempt(s);
      list([msg(row, { body: 'A completely different text' }), msg(row, { date_created: new Date(row.createdAt.getTime() + 3 * 3600_000).toUTCString() }), msg(row, { date_created: new Date(row.createdAt.getTime() - 3600_000).toUTCString() })]);
      expect(await reconcileUnknownMessages(new Date())).toBe(0);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'ATTEMPTING', providerSid: null });
    });
    it('a message that another row already owns is not adopted by this one', async () => {
      await reset();
      const s = await seed();
      const row = await attempt(s);
      const taken = msg(row);
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: row.body, providerSid: taken.sid, status: 'SENT', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      list([taken]);
      expect(await reconcileUnknownMessages(new Date())).toBe(0);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).providerSid).toBeNull();
    });
    it('two equally good candidates: not sure, so the row stays unconfirmed; after an hour it is closed as UNCONFIRMED and keeps its key (never re-sent, never freed)', async () => {
      await reset();
      const s = await seed();
      const row = await attempt(s, { createdAt: new Date(Date.now() - 70 * 60_000) });
      list([msg(row), msg(row)]);
      expect(await reconcileUnknownMessages(new Date(row.createdAt.getTime() + 10 * 60_000))).toBe(0);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).status).toBe('ATTEMPTING');
      expect(await reconcileUnknownMessages(new Date())).toBe(1);
      const closed = await prisma.aiRepMessage.findUnique({ where: { id: row.id } });
      expect(closed).toMatchObject({ status: 'FAILED', errorCode: 'UNCONFIRMED', providerSid: null });
      expect(closed.idempotencyKey).toBe(row.idempotencyKey);
      // the same key is a duplicate, never a new send
      const again = await send(s, { idempotencyKey: row.idempotencyKey });
      expect(again.status).toBe('duplicate');
      expect(posts()).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('M4-BUG-1: a refused message frees its key', () => {
    it('the refused row is kept for the record with its code, and the key is free for the retry', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:free:${randomUUID()}`;
      handler = () => ({ status: 429, body: { code: 20429, message: 'slow down' } });
      const first = await send(s, { idempotencyKey: key });
      expect(first.status).toBe('error');
      const failed = await prisma.aiRepMessage.findMany({ where: { tenantId: s.tenantId } });
      expect(failed).toHaveLength(1);
      expect(failed[0]).toMatchObject({ status: 'FAILED', errorCode: '20429', idempotencyKey: null });
      handler = () => ({ status: 201, body: {} });
      expect((await send(s, { idempotencyKey: key })).status).toBe('sent');
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId } })).toBe(2);
    });
    it('a refused row that still holds its key (older data) is freed and the message is sent; an unconfirmed one is never freed', async () => {
      const s = await seed();
      const key = `${s.enrollment.id}:legacy`;
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: key, status: 'FAILED', errorCode: '21211', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      expect((await send(s, { idempotencyKey: key })).status).toBe('sent');
      const key2 = `${s.enrollment.id}:unconfirmed`;
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', idempotencyKey: key2, status: 'FAILED', errorCode: 'UNCONFIRMED', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      expect((await send(s, { idempotencyKey: key2 })).status).toBe('duplicate');
      expect(posts()).toHaveLength(1);
    });
    it('the engine never finishes a step on a repeat that found a refused message', async () => {
      const s = await seed({
        settingsOver: { plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }], sendDays: [0, 1, 2, 3, 4, 5, 6], knowledge: { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } },
      });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', nextActionType: 'SMS' } });
      handler = () => ({ status: 400, body: { code: 21606, message: 'From not valid' } });
      expect((await processEnrollment(s.enrollment.id, now)).outcome).toBe('retry_later');
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      expect(e.planStep).toBe(0);
      expect(await prisma.lead.findUnique({ where: { id: s.lead.id }, select: { status: true } })).not.toMatchObject({ status: 'CONTACTED' });
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('e. an opt-out covers all of the lead\'s numbers on that channel', () => {
    const fields = (s: any, from: string, text: string, channel: 'WHATSAPP' | 'SMS'): Array<[string, string]> => [
      ['MessageSid', sid()],
      ['From', channel === 'WHATSAPP' ? `whatsapp:${from}` : from],
      ['To', channel === 'WHATSAPP' ? `whatsapp:${s.waFrom}` : s.smsFrom],
      ['Body', text],
    ];
    const suppressed = async (s: any, channel: string) => (await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId, channel }, select: { value: true } })).map((r: any) => r.value).sort();
    it('a STOP from the mobile number also stops the phone number, on that channel only; START brings both back', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559911', phone: '+16475559912' } });
      const r = await processInbound(s.tenantId, fields(s, '+14165559911', 'STOP', 'SMS'), now);
      await r.after();
      expect(await suppressed(s, 'SMS')).toEqual(['+14165559911', '+16475559912']);
      expect(await suppressed(s, 'WHATSAPP')).toEqual([]);
      // nothing can be sent to either number by SMS any more
      expect((await send(s)).status).toBe('skip');
      expect(posts().filter((p) => p.form.get('Body')?.includes('unsubscribed'))).toHaveLength(1); // one confirmation, to the number that wrote
      const start = await processInbound(s.tenantId, fields(s, '+16475559912', 'START', 'SMS'), now);
      await start.after();
      expect(await suppressed(s, 'SMS')).toEqual([]);
    });
    it('a WhatsApp STOP covers both numbers on WhatsApp and leaves SMS alone', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559921', phone: '+16475559922' } });
      const r = await processInbound(s.tenantId, fields(s, '+16475559922', 'Stop', 'WHATSAPP'), now);
      await r.after();
      expect(await suppressed(s, 'WHATSAPP')).toEqual(['+14165559921', '+16475559922']);
      expect(await suppressed(s, 'SMS')).toEqual([]);
    });
    it('the provider saying the number opted out (21610) covers the lead\'s other number too, but a bad number (21211) does not', async () => {
      const s = await seed({ leadOver: { mobileNo: '+14165559931', phone: '+16475559932' } });
      handler = (c) => (c.form.get('To') === '+14165559931' ? { status: 400, body: { code: 21610, message: 'opted out' } } : { status: 201, body: {} });
      expect((await send(s)).status).toBe('refused');
      expect(await suppressed(s, 'SMS')).toEqual(['+14165559931', '+16475559932']);
      const t = await seed({ leadOver: { mobileNo: '+14165559941', phone: '+16475559942' } });
      handler = (c) => (c.form.get('To') === '+14165559941' ? { status: 400, body: { code: 21211, message: 'bad' } } : { status: 201, body: {} });
      expect((await send(t)).status).toBe('refused');
      expect(await suppressed(t, 'SMS')).toEqual(['+14165559941']);
      expect((await send(t, { idempotencyKey: `${t.enrollment.id}:second` })).status).toBe('sent');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('f. the answer is due as soon as the inbound message is stored', () => {
    it('messageDueAt is set in the same transaction as the inbound row (no follow-up step needed); a STOP does not set it', async () => {
      const s = await seed();
      const base: Array<[string, string]> = [['To', s.smsFrom], ['From', s.leadPhone]];
      const r = await processInbound(s.tenantId, [['MessageSid', sid()], ...base, ['Body', 'what do you charge?']] as any, now);
      // r.after() is NOT called: the process "died" right here
      expect(r.duplicate).toBeUndefined();
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
      expect(e.messageDueAt).not.toBeNull();
      const wait = e.messageDueAt.getTime() - now.getTime();
      expect(wait).toBeGreaterThanOrEqual(20_000);
      expect(wait).toBeLessThanOrEqual(90_000);
      // the provider's retry of the same message is a duplicate and changes nothing
      const sidValue = (await prisma.aiRepMessage.findFirst({ where: { tenantId: s.tenantId, direction: 'INBOUND' } })).providerSid;
      expect((await processInbound(s.tenantId, [['MessageSid', sidValue], ...base, ['Body', 'what do you charge?']] as any, now)).duplicate).toBe(true);
      const t = await seed();
      await processInbound(t.tenantId, [['MessageSid', sid()], ['To', t.smsFrom], ['From', t.leadPhone], ['Body', 'STOP']] as any, now);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: t.enrollment.id } })).messageDueAt).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('periodic jobs: nothing blocks the others', () => {
    it('an enrollment of a paused AI gives up its wake-up, so it is not picked at every tick', async () => {
      const s = await seed({ settingsOver: { paused: true } });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - 3600_000) } });
      expect((await processEnrollment(s.enrollment.id, now)).outcome).toBe('disabled');
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).messageDueAt).toBeNull();
    });
    it('settleOrphanCalls: rows of a tenant whose AI is paused, however old, do not keep another tenant\'s call from being closed', async () => {
      await prisma.aiRepCall.updateMany({ where: { resultHandledAt: null }, data: { resultHandledAt: new Date() } });
      const paused = await seed({ settingsOver: { paused: true } });
      const ok = await seed();
      const mk = (s: any, ageMin: number) =>
        prisma.aiRepCall.create({ data: { tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, attempt: 1, status: 'DIALING', toNumber: s.leadPhone, idempotencyKey: randomUUID(), startedAt: new Date(Date.now() - ageMin * 60_000) } });
      await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { in: [paused.tenantId, ok.tenantId] } }, data: { nextActionType: 'EMAIL' } });
      for (let i = 0; i < 8; i++) await mk(paused, 600 + i);
      const call = await mk(ok, 120);
      await settleOrphanCalls(new Date());
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).resultHandledAt).not.toBeNull();
      expect(await prisma.aiRepCall.count({ where: { tenantId: paused.tenantId, resultHandledAt: null } })).toBe(8);
    });
  });
});
