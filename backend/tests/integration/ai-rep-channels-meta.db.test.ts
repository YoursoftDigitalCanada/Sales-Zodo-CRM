/**
 * AI Sales Rep channels: the tenant's own Meta WhatsApp connection (save and test), the WhatsApp provider choice, the send
 * through the existing seam, and template sync, against a real database with Meta mocked at the fetch level.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database). Meta is never contacted.
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
const notices: Array<{ tenantId: string; title: string }> = [];
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string }) => {
    notices.push({ tenantId, title: n.title });
  }),
}));

const d = dbEnabled() ? describe : describe.skip;
const TOKEN = 'EAAB-meta-test-token-0123456789abcdef';
const SECRET = 'metaappsecret0123456789abcdef';

d('Meta WhatsApp connection, send and template sync', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.channels-qa.example';
  const { prisma } = require('../../src/config/database');
  const addr = require('../../src/modules/ai-rep/voice/voice-address');
  const meta = require('../../src/modules/ai-rep/messaging/meta-connection');
  const { channelReady, MESSAGING_MAX_FAILURES } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { sendGuarded } = require('../../src/modules/ai-rep/messaging/messaging-send');
  const { findTemplate } = require('../../src/modules/ai-rep/ai-rep.message-channel');
  const api = require('../../src/modules/ai-rep/ai-rep.messages');
  const { aiRepController } = require('../../src/modules/ai-rep/ai-rep.controller');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const now = WED_10AM_TORONTO;
  const tenants: string[] = [];
  type Call = { url: string; method: string; headers: Record<string, string>; body: any };
  const calls: Call[] = [];
  type Reply = { status: number; body?: unknown; raw?: string } | 'timeout';
  let phones: Array<{ id: string; display_phone_number: string }> = [];
  let templates: any[] = [];
  let sendReply: Reply | ((c: Call) => Reply) = { status: 200, body: {} };
  let listReply: Reply | null = null;
  let seq = 0;

  beforeAll(() => {
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      const url = new URL(String(input));
      const call: Call = { url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries(init.headers ?? {})), body: init.body ? JSON.parse(init.body) : undefined };
      calls.push(call);
      let r: Reply;
      if (call.method === 'POST') {
        r = typeof sendReply === 'function' ? sendReply(call) : sendReply;
        if (typeof r !== 'string' && r.status < 300 && !r.raw && !(r.body && Object.keys(r.body as object).length)) r = { status: 200, body: { messages: [{ id: `wamid.${randomUUID().replace(/-/g, '')}` }] } };
      } else if (listReply) r = listReply;
      else if (url.pathname.endsWith('/phone_numbers')) r = { status: 200, body: { data: phones } };
      else if (url.pathname.endsWith('/message_templates')) {
        const after = url.searchParams.get('after');
        r = after ? { status: 200, body: { data: templates.slice(2) } } : { status: 200, body: { data: templates.slice(0, 2), ...(templates.length > 2 ? { paging: { next: `https://graph.facebook.com/v21.0/${url.pathname.split('/')[2]}/message_templates?after=1` } } : {}) } };
      } else r = { status: 404, body: { error: { message: 'nope', code: 100 } } };
      if (r === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      return new Response(r.raw ?? JSON.stringify(r.body ?? {}), { status: r.status });
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    notices.length = 0;
    listReply = null;
    sendReply = { status: 200, body: {} };
    templates = [];
  });

  const ids = () => {
    seq += 1;
    return { waba: `9000000${String(seq).padStart(4, '0')}`, phone: `8000000${String(seq).padStart(4, '0')}` };
  };
  /** A tenant with a lead, no Twilio, and (optionally) a verified Meta connection chosen as the provider. */
  const seed = async (o: { connect?: boolean; choose?: boolean; settingsOver?: any; leadOver?: any } = {}) => {
    const s = await seedTenant(prisma, async () => undefined, { connection: false, settingsOver: { sendDays: [0, 1, 2, 3, 4, 5, 6], messageStart: '00:00', messageEnd: '23:59', ...(o.settingsOver ?? {}) }, leadOver: o.leadOver });
    tenants.push(s.tenantId);
    const i = ids();
    if (o.connect !== false) {
      phones = [{ id: i.phone, display_phone_number: '+1 647-555-0199' }];
      await meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET });
      if (o.choose !== false) await meta.setWhatsAppProvider(s.tenantId, 'META');
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { whatsappEnabled: true } });
    }
    return { ...s, ...i };
  };
  const posts = () => calls.filter((c) => c.method === 'POST');
  const send = (s: any, over: any = {}, settingsOver: any = {}) =>
    sendGuarded({
      tenantId: s.tenantId,
      settings: baseSettings(settingsOver),
      lead: s.lead,
      enrollment: s.enrollment,
      channel: 'WHATSAPP',
      purpose: 'PLAN',
      body: 'Hi Ada (template)',
      template: { id: over.templateId ?? 'none', contentSid: 'meta:intro_v1:en_US', variables: ['Ada', 'Sam'] },
      idempotencyKey: `${s.enrollment.id}:p0:WA`,
      now,
      ...over,
    });
  const approvedTemplate = async (s: any, over: any = {}) =>
    prisma.aiRepWhatsAppTemplate.create({
      data: { tenantId: s.tenantId, purpose: 'INTRO', name: 'intro_v1', contentSid: 'meta:intro_v1:en_US', language: 'en_US', variables: ['LEAD_FIRST_NAME', 'REP_NAME'], preview: 'Hi {{1}}, this is {{2}}.', active: true, provider: 'META', providerStatus: 'APPROVED', variableCount: 2, ...over },
    });
  const inbound = (s: any, at = new Date(now.getTime() - 3600_000)) =>
    prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `wamid.${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: '+16475550199', createdAt: at } });

  describe('save and test', () => {
    it('verifies with Meta, stores both secrets encrypted, never returns them, and generates a verify token', async () => {
      const s = await seed({ connect: false });
      const i = ids();
      phones = [{ id: i.phone, display_phone_number: '+1 647-555-0123' }];
      const status = await meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET });
      expect(status).toMatchObject({ configured: true, wabaId: i.waba, phoneNumberId: i.phone, displayNumber: '+16475550123', hasAccessToken: true, hasAppSecret: true, status: 'CONNECTED', lastError: null, webhookUrl: 'https://api.channels-qa.example/api/v1/public/meta/whatsapp/webhook' });
      expect(status.verifyToken).toMatch(/^[A-Za-z0-9_-]{24,}$/);
      expect(status.lastVerifiedAt).toBeInstanceOf(Date);
      const json = JSON.stringify(status);
      expect(json).not.toContain(TOKEN);
      expect(json).not.toContain(SECRET);
      const row = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(row.accessTokenEncrypted).toMatch(/^enc:/);
      expect(row.appSecretEncrypted).toMatch(/^enc:/);
      expect(JSON.stringify(row)).not.toContain(TOKEN);
      expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
      // a repeat without secrets keeps them and the verify token
      const again = await meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone });
      expect(again.verifyToken).toBe(status.verifyToken);
      expect(await meta.getMetaCreds(s.tenantId)).toMatchObject({ auth: { accessToken: TOKEN, appSecret: SECRET } });
    });

    it('refuses what it cannot verify and saves nothing: wrong WABA, bad token, HTML, timeout, outage, odd shapes', async () => {
      const s = await seed({ connect: false });
      const i = ids();
      const attempt = () => meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET });
      phones = [{ id: '1234567890', display_phone_number: '+1 647-555-0123' }];
      await expect(attempt()).rejects.toThrow(/does not belong to that WhatsApp Business Account/);
      listReply = { status: 400, body: { error: { message: `Invalid OAuth access token ${TOKEN}`, code: 190 } } };
      await expect(attempt()).rejects.toThrow(/did not accept the access token/);
      for (const r of [{ status: 200, raw: '<html>maintenance</html>' }, 'timeout' as const, { status: 502, raw: 'bad gateway' }, { status: 200, body: { data: 'x' } }, { status: 500, body: { error: { code: 1 } } }]) {
        listReply = r;
        await expect(attempt()).rejects.toThrow(/could not be reached or its answer could not be checked, so nothing was saved/);
      }
      expect(await prisma.aiRepMetaConnection.count({ where: { tenantId: s.tenantId } })).toBe(0);
    });

    it('validates the shapes of the ids, token and secret, and needs everything the first time', async () => {
      const s = await seed({ connect: false });
      await expect(meta.saveMetaConnection(s.tenantId, { wabaId: 'abc', phoneNumberId: '12345678', accessToken: TOKEN, appSecret: SECRET })).rejects.toThrow(/wabaId/);
      await expect(meta.saveMetaConnection(s.tenantId, { wabaId: '1234567', phoneNumberId: '12 3', accessToken: TOKEN, appSecret: SECRET })).rejects.toThrow(/phoneNumberId/);
      await expect(meta.saveMetaConnection(s.tenantId, { wabaId: '1234567', phoneNumberId: '12345678', accessToken: 'short', appSecret: SECRET })).rejects.toThrow(/accessToken/);
      await expect(meta.saveMetaConnection(s.tenantId, { wabaId: '1234567', phoneNumberId: '12345678', accessToken: TOKEN, appSecret: 'not valid!' })).rejects.toThrow(/appSecret/);
      await expect(meta.saveMetaConnection(s.tenantId, { wabaId: '1234567', phoneNumberId: '12345678' })).rejects.toThrow(/both are needed the first time/);
      expect(calls).toHaveLength(0);
    });

    it('a phone number id belongs to one tenant only', async () => {
      const a = await seed();
      const b = await seed({ connect: false });
      phones = [{ id: a.phone, display_phone_number: '+1 647-555-0199' }];
      await expect(meta.saveMetaConnection(b.tenantId, { wabaId: a.waba, phoneNumberId: a.phone, accessToken: TOKEN, appSecret: SECRET })).rejects.toMatchObject({ statusCode: 409 });
      expect(await prisma.aiRepMetaConnection.count({ where: { tenantId: b.tenantId } })).toBe(0);
      expect(await prisma.aiRepMetaConnection.count({ where: { phoneNumberId: a.phone } })).toBe(1);
    });

    it('two saves at once run one after the other', async () => {
      const s = await seed({ connect: false });
      const i = ids();
      phones = [{ id: i.phone, display_phone_number: '+1 647-555-0123' }];
      await Promise.all([1, 2, 3].map(() => meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET })));
      expect(await prisma.aiRepMetaConnection.count({ where: { tenantId: s.tenantId } })).toBe(1);
    });

    it('"Test connection": a definite answer sets the status; an outage says try again and changes nothing', async () => {
      const s = await seed();
      expect(await meta.testMetaConnection(s.tenantId)).toMatchObject({ ok: true, message: expect.stringMatching(/Connected/) });
      listReply = { status: 400, body: { error: { message: 'Error validating access token: Session has expired', code: 190 } } };
      expect(await meta.testMetaConnection(s.tenantId)).toMatchObject({ ok: false, message: expect.stringMatching(/did not accept the access token/) });
      expect(await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: s.tenantId } })).toMatchObject({ status: 'PROBLEM' });
      listReply = null;
      expect(await meta.testMetaConnection(s.tenantId)).toMatchObject({ ok: true });
      expect(await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: s.tenantId } })).toMatchObject({ status: 'CONNECTED', lastError: null });
      listReply = { status: 200, raw: '<html>x</html>' };
      expect(await meta.testMetaConnection(s.tenantId)).toEqual({ ok: false, message: 'Could not verify with Meta, try again.' });
      expect(await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: s.tenantId } })).toMatchObject({ status: 'CONNECTED' });
      // the generic messaging test goes to Meta for a Meta-only tenant
      listReply = null;
      expect(await api.testMessagingConnection(s.tenantId)).toMatchObject({ ok: true });
      const none = await seed({ connect: false });
      expect(await meta.testMetaConnection(none.tenantId)).toMatchObject({ ok: false });
    });

    it('rotating the verify token changes it; removing the connection puts Twilio back and switches WhatsApp off', async () => {
      const s = await seed();
      const before = (await meta.getMetaStatus(s.tenantId)).verifyToken;
      expect((await meta.rotateMetaVerifyToken(s.tenantId)).verifyToken).not.toBe(before);
      const t = await approvedTemplate(s);
      const gone = await meta.removeMetaConnection(s.tenantId);
      expect(gone).toMatchObject({ configured: false, provider: 'TWILIO' });
      expect(await prisma.aiRepSettings.findUnique({ where: { tenantId: s.tenantId } })).toMatchObject({ whatsappEnabled: false });
      expect((await prisma.aiRepWhatsAppTemplate.findUnique({ where: { id: t.id } })).active).toBe(false);
      await expect(meta.rotateMetaVerifyToken(s.tenantId)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('provider choice', () => {
    it('Meta needs a verified connection; changing the provider switches WhatsApp off so nothing sends by surprise', async () => {
      const s = await seed({ connect: false });
      await expect(meta.setWhatsAppProvider(s.tenantId, 'META')).rejects.toThrow(/Save and verify the Meta connection first/);
      const i = ids();
      phones = [{ id: i.phone, display_phone_number: '+1 647-555-0123' }];
      await meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET });
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { whatsappEnabled: true } });
      const out = await meta.setWhatsAppProvider(s.tenantId, 'META');
      expect(out.provider).toBe('META');
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: s.tenantId } })).whatsappEnabled).toBe(false);
      await prisma.aiRepMetaConnection.update({ where: { tenantId: s.tenantId }, data: { status: 'PROBLEM' } });
      expect(await channelReady(s.tenantId, 'WHATSAPP')).toMatchObject({ ok: false, reason: expect.stringMatching(/has a problem/) });
      await prisma.aiRepMetaConnection.update({ where: { tenantId: s.tenantId }, data: { status: 'CONNECTED' } });
      expect(await channelReady(s.tenantId, 'WHATSAPP')).toEqual({ ok: true });
      expect((await meta.setWhatsAppProvider(s.tenantId, 'TWILIO')).provider).toBe('TWILIO');
      expect(await channelReady(s.tenantId, 'WHATSAPP')).toMatchObject({ ok: false });
    });
  });

  describe('sending through the existing seam', () => {
    it('a template goes out as a Meta template through the guard; the row follows the same rules as Twilio', async () => {
      const s = await seed();
      const t = await approvedTemplate(s);
      const r = await send(s, { templateId: t.id, template: { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] } });
      expect(r.status).toBe('sent');
      expect(posts()).toHaveLength(1);
      const c = posts()[0];
      expect(new URL(c.url).pathname).toBe(`/v21.0/${s.phone}/messages`);
      expect(c.body).toMatchObject({ messaging_product: 'whatsapp', to: s.leadPhone.replace('+', ''), type: 'template', template: { name: 'intro_v1', language: { code: 'en_US' } } });
      const row = await prisma.aiRepMessage.findUnique({ where: { id: (r as any).message.id } });
      expect(row).toMatchObject({ status: 'SENT', channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'PLAN', fromNumber: '+16475550199', toNumber: s.leadPhone, startUnconfirmed: false });
      expect(row.providerSid).toMatch(/^wamid\./);
      expect(await prisma.communicationLog.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', type: 'TEXT_MESSAGE' } })).toBe(1);
      // the same key never sends again
      expect((await send(s, { templateId: t.id, template: { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] } })).status).toBe('duplicate');
      expect(posts()).toHaveLength(1);
    });

    it('free-form text needs the 24-hour window: the guard skips a plan step, the seam refuses a direct answer, and inside the window it sends', async () => {
      const s = await seed();
      expect(await send(s, { template: undefined, purpose: 'PLAN', body: 'Free text', idempotencyKey: 'k1' })).toMatchObject({ status: 'skip', reason: expect.stringMatching(/24-hour/) });
      expect(await send(s, { template: undefined, purpose: 'ANSWER', body: 'Free text', idempotencyKey: 'k2' })).toMatchObject({ status: 'skip', reason: expect.stringMatching(/24-hour/) });
      // a send the guard lets through (a test to the owner's own number) is still refused by the seam, before any request
      const test = { lead: null, enrollment: null, purpose: 'TEST', to: '+14165550177', template: undefined, body: 'Free text' };
      expect(await send(s, { ...test, idempotencyKey: 'k2b' })).toMatchObject({ status: 'refused', kind: 'WINDOW' });
      expect(posts()).toHaveLength(0);
      await inbound(s);
      const r = await send(s, { template: undefined, purpose: 'ANSWER', body: 'Free text', idempotencyKey: 'k3' });
      expect(r.status).toBe('sent');
      expect(posts()[0].body).toMatchObject({ type: 'text', text: { body: 'Free text', preview_url: false } });
      // exactly 24 hours later the window is closed again
      await prisma.aiRepMessage.updateMany({ where: { tenantId: s.tenantId, direction: 'INBOUND' }, data: { createdAt: new Date(now.getTime() - 25 * 3600_000) } });
      expect(await send(s, { template: undefined, purpose: 'ANSWER', body: 'Later', idempotencyKey: 'k4' })).toMatchObject({ status: 'skip', reason: expect.stringMatching(/24-hour/) });
    });

    it('a template that is not approved, belongs to Twilio, or is missing is refused as a template problem, nothing is sent', async () => {
      const s = await seed();
      for (const [over, key] of [[{ providerStatus: 'PENDING' }, 'a'], [{ providerStatus: 'REJECTED' }, 'b'], [{ provider: 'TWILIO' }, 'c']] as const) {
        const t = await approvedTemplate(s, { ...over, contentSid: `meta:x_${key}:en` });
        const r = await send(s, { template: { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] }, idempotencyKey: `k-${key}` });
        expect(r).toMatchObject({ status: 'refused', kind: 'MESSAGE' });
      }
      expect(await send(s, { template: { id: randomUUID(), contentSid: 'x', variables: [] }, idempotencyKey: 'k-missing' })).toMatchObject({ status: 'refused', kind: 'MESSAGE' });
      expect(posts()).toHaveLength(0);
    });

    it('consent, the opt-out list, the per-lead limit and a switched-off channel stop a send before Meta is called', async () => {
      const s = await seed({ leadOver: { whatsappConsent: false } });
      const t = await approvedTemplate(s);
      const tpl = { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] };
      expect(await send(s, { template: tpl })).toMatchObject({ status: 'skip', reason: expect.stringMatching(/consent/i) });
      const ok = await seed();
      const t2 = await approvedTemplate(ok);
      const tpl2 = { id: t2.id, contentSid: t2.contentSid, variables: ['Ada', 'Sam'] };
      await prisma.aiRepSuppression.create({ data: { tenantId: ok.tenantId, channel: 'WHATSAPP', value: ok.leadPhone, reason: 'OPT_OUT', source: 'test' } });
      expect(await send(ok, { template: tpl2 })).toMatchObject({ status: 'skip', reason: expect.stringMatching(/do-not-message/) });
      const off = await seed();
      const t3 = await approvedTemplate(off);
      expect(await send(off, { template: { id: t3.id, contentSid: t3.contentSid, variables: [] } }, { whatsappEnabled: false })).toMatchObject({ status: 'skip' });
      const lim = await seed();
      const t4 = await approvedTemplate(lim);
      const tpl4 = { id: t4.id, contentSid: t4.contentSid, variables: ['Ada', 'Sam'] };
      expect((await send(lim, { template: tpl4, idempotencyKey: 'l1' }, { maxMessagesPerLeadPerDay: 1 })).status).toBe('sent');
      expect((await send(lim, { template: tpl4, idempotencyKey: 'l2' }, { maxMessagesPerLeadPerDay: 1 })).status).toBe('not_now');
      expect(posts()).toHaveLength(1);
    });

    it.each([
      [131026, 'refused', 'NUMBER'],
      [131050, 'refused', 'OPT_OUT'],
      [132001, 'refused', 'MESSAGE'],
      [131047, 'refused', 'WINDOW'],
      [190, 'error', undefined],
      [130429, 'error', undefined],
    ])('Meta error %s is a %s %s, the row gives its key back, and nothing is counted against the number unless it proves it', async (code, status, kind) => {
      const s = await seed();
      const t = await approvedTemplate(s);
      sendReply = { status: 400, body: { error: { message: `Meta says ${code}`, code, type: 'OAuthException' } } };
      const r = await send(s, { template: { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] } });
      expect(r).toMatchObject({ status, ...(kind ? { kind } : {}) });
      const row = await prisma.aiRepMessage.findFirst({ where: { tenantId: s.tenantId, direction: 'OUTBOUND' } });
      expect(row).toMatchObject({ status: 'FAILED', errorCode: String(code), idempotencyKey: null });
      const suppressed = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId, channel: 'WHATSAPP' } });
      if (code === 131026) expect(suppressed).toMatchObject([{ value: s.leadPhone, reason: 'WRONG_NUMBER', source: 'meta:131026' }]);
      else if (code === 131050) expect(suppressed).toMatchObject([{ value: s.leadPhone, reason: 'OPT_OUT', source: 'meta:131050' }]);
      else expect(suppressed).toHaveLength(0);
      const conn = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(conn.whatsappFailureCount).toBe(code === 190 ? 1 : 0);
    });

    it('a timeout, a 5xx and an answer without an id are unconfirmed: the attempt stays and nothing is sent twice', async () => {
      for (const r of ['timeout', { status: 503, raw: 'down' }, { status: 200, body: { messages: [] } }] as Reply[]) {
        const s = await seed();
        const t = await approvedTemplate(s);
        const tpl = { id: t.id, contentSid: t.contentSid, variables: ['Ada', 'Sam'] };
        sendReply = r;
        const first = await send(s, { template: tpl });
        expect(first.status).toBe('unconfirmed');
        expect(await prisma.aiRepMessage.findUnique({ where: { id: (first as any).message.id } })).toMatchObject({ status: 'ATTEMPTING', providerSid: null, startUnconfirmed: true });
        sendReply = { status: 200, body: {} };
        expect((await send(s, { template: tpl })).status).toBe('duplicate');
        expect(posts()).toHaveLength(1);
        posts().length = 0;
        calls.length = 0;
      }
    });

    it('three account errors in a row pause WhatsApp for this tenant, with one notice; a paused channel waits instead of sending', async () => {
      const s = await seed();
      const t = await approvedTemplate(s);
      sendReply = { status: 400, body: { error: { message: 'Token expired', code: 190 } } };
      for (let n = 0; n < MESSAGING_MAX_FAILURES; n++) {
        await send(s, { template: { id: t.id, contentSid: t.contentSid, variables: [] }, idempotencyKey: `e${n}` }, { maxMessagesPerLeadPerDay: 10 });
      }
      expect(notices.filter((x) => x.tenantId === s.tenantId)).toHaveLength(1);
      const r = await send(s, { template: { id: t.id, contentSid: t.contentSid, variables: [] }, idempotencyKey: 'after' }, { maxMessagesPerLeadPerDay: 10 });
      expect(r.status).toBe('not_now');
      expect(posts()).toHaveLength(MESSAGING_MAX_FAILURES);
    });

    it('a test message to the owner goes through Meta with a template and never exceeds the hourly limit', async () => {
      const s = await seed();
      const t = await approvedTemplate(s);
      const out = await api.sendTestMessage(s.tenantId, 'u1', { channel: 'WHATSAPP', to: '+14165550177', templateId: t.id });
      expect(out).toMatchObject({ sent: true });
      expect(posts()[0].body).toMatchObject({ type: 'template', to: '14165550177' });
    });

    it('never logs or stores the token in a message row, an error or the status', async () => {
      const s = await seed();
      const t = await approvedTemplate(s);
      sendReply = { status: 400, body: { error: { message: `bad ${TOKEN} and ${SECRET}`, code: 190 } } };
      const r: any = await send(s, { template: { id: t.id, contentSid: t.contentSid, variables: [] } });
      expect(JSON.stringify(r)).not.toContain(TOKEN);
      expect(JSON.stringify(r)).not.toContain(SECRET);
      expect(JSON.stringify(await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } }))).not.toContain(TOKEN);
    });
  });

  describe('template sync', () => {
    const tpl = (name: string, over: any = {}) => ({ name, language: 'en_US', status: 'APPROVED', category: 'UTILITY', components: [{ type: 'BODY', text: 'Hi {{1}}, this is {{2}}.' }], ...over });

    it('pulls every page into the template table: only approved ones are usable, new ones arrive off and unassigned', async () => {
      const s = await seed();
      templates = [tpl('intro_v1'), tpl('pending_one', { status: 'PENDING' }), tpl('rejected_one', { status: 'REJECTED' }), tpl('with_image', { components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'Hi' }] }), tpl('plain', { components: [{ type: 'BODY', text: 'No variables here' }] })];
      const out = await meta.syncMetaTemplates(s.tenantId);
      expect(out).toEqual({ total: 5, approved: 2, created: 5, updated: 0, removed: 0 });
      expect(calls.filter((c) => c.url.includes('message_templates'))).toHaveLength(2); // two pages
      const rows = await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId: s.tenantId }, orderBy: { name: 'asc' } });
      expect(rows.map((r: any) => [r.name, r.providerStatus, r.active, r.purpose, r.provider])).toEqual([
        ['intro_v1', 'APPROVED', false, 'UNASSIGNED', 'META'],
        ['pending_one', 'PENDING', false, 'UNASSIGNED', 'META'],
        ['plain', 'APPROVED', false, 'UNASSIGNED', 'META'],
        ['rejected_one', 'REJECTED', false, 'UNASSIGNED', 'META'],
        ['with_image', 'UNSUPPORTED', false, 'UNASSIGNED', 'META'],
      ]);
      const intro = rows.find((r: any) => r.name === 'intro_v1');
      expect(intro).toMatchObject({ contentSid: 'meta:intro_v1:en_US', language: 'en_US', variableCount: 2, preview: 'Hi {{1}}, this is {{2}}.', variables: ['LEAD_FIRST_NAME', 'REP_NAME'] });
      const listed = await api.listTemplates(s.tenantId);
      expect(listed.find((x: any) => x.name === 'intro_v1')).toMatchObject({ provider: 'META', providerStatus: 'APPROVED', variableCount: 2 });
    });

    it('a repeat sync keeps the owner\'s choices; a template Meta stops approving or listing is switched off', async () => {
      const s = await seed();
      templates = [tpl('intro_v1'), tpl('follow_up'), tpl('old_one')];
      await meta.syncMetaTemplates(s.tenantId);
      const intro = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.tenantId, name: 'intro_v1' } });
      await api.updateTemplate(s.tenantId, intro.id, { purpose: 'INTRO', active: true });
      const follow = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.tenantId, name: 'follow_up' } });
      await api.updateTemplate(s.tenantId, follow.id, { purpose: 'FOLLOW_UP', active: true });
      expect((await findTemplate(s.tenantId, 'INTRO'))?.id).toBe(intro.id);
      templates = [tpl('intro_v1'), tpl('follow_up', { status: 'PAUSED' })]; // old_one is gone
      const out = await meta.syncMetaTemplates(s.tenantId);
      expect(out).toMatchObject({ total: 2, created: 0, updated: 2, removed: 1 });
      const rows = Object.fromEntries((await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId: s.tenantId } })).map((r: any) => [r.name, r]));
      expect(rows.intro_v1).toMatchObject({ active: true, purpose: 'INTRO', providerStatus: 'APPROVED' });
      expect(rows.follow_up).toMatchObject({ active: false, purpose: 'FOLLOW_UP', providerStatus: 'PAUSED' });
      expect(rows.old_one).toMatchObject({ active: false, providerStatus: 'DELETED' });
      expect(await findTemplate(s.tenantId, 'FOLLOW_UP')).toBeNull();
      expect((await findTemplate(s.tenantId, 'INTRO'))?.id).toBe(intro.id);
    });

    it('only an approved Meta template with a purpose can be switched on; the plan never picks another provider\'s template', async () => {
      const s = await seed();
      templates = [tpl('pending_one', { status: 'PENDING' }), tpl('intro_v1')];
      await meta.syncMetaTemplates(s.tenantId);
      const pending = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.tenantId, name: 'pending_one' } });
      await expect(api.updateTemplate(s.tenantId, pending.id, { purpose: 'INTRO', active: true })).rejects.toThrow(/not approved by Meta/);
      const intro = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.tenantId, name: 'intro_v1' } });
      await expect(api.updateTemplate(s.tenantId, intro.id, { active: true })).rejects.toThrow(/choose what this template is for/);
      await expect(api.updateTemplate(s.tenantId, intro.id, { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME'], active: true })).rejects.toThrow(/variables/);
      await api.updateTemplate(s.tenantId, intro.id, { purpose: 'INTRO', active: true });
      // a Twilio template of the same tenant is not used while Meta is the provider
      await prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: s.tenantId, purpose: 'MISSED_CALL', name: 'tw', contentSid: `HX${'b'.repeat(32)}`, variables: [], active: true } });
      expect(await findTemplate(s.tenantId, 'MISSED_CALL')).toBeNull();
      expect(await findTemplate(s.tenantId, 'INTRO')).toMatchObject({ id: intro.id });
    });

    it('an outage or a list it cannot read changes no template; without a connection it asks to connect first', async () => {
      const s = await seed();
      templates = [tpl('intro_v1')];
      await meta.syncMetaTemplates(s.tenantId);
      for (const r of ['timeout' as const, { status: 200, raw: '<html>x</html>' }, { status: 200, body: { templates: [] } }, { status: 400, body: { error: { message: 'x', code: 190 } } }]) {
        listReply = r;
        await expect(meta.syncMetaTemplates(s.tenantId)).rejects.toThrow();
      }
      listReply = null;
      expect(await prisma.aiRepWhatsAppTemplate.count({ where: { tenantId: s.tenantId } })).toBe(1);
      expect((await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.tenantId } })).providerStatus).toBe('APPROVED');
      const none = await seed({ connect: false });
      await expect(meta.syncMetaTemplates(none.tenantId)).rejects.toThrow(/Connect your Meta account first/);
    });

    it('is scoped to the tenant: another tenant never sees or changes these templates', async () => {
      const a = await seed();
      const b = await seed();
      templates = [tpl('intro_v1')];
      await meta.syncMetaTemplates(a.tenantId);
      expect(await prisma.aiRepWhatsAppTemplate.count({ where: { tenantId: b.tenantId } })).toBe(0);
      const t = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: a.tenantId } });
      await expect(api.updateTemplate(b.tenantId, t.id, { active: false })).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('who may do what', () => {
    const nonAdmin = { employee: { role: { isSystemRole: false, name: 'Sales Rep' } }, user: { userId: 'u' }, body: {}, params: {}, query: {} } as any;
    const call = (fn: any) =>
      new Promise<any>((resolve) => {
        fn(nonAdmin, { json: () => resolve('responded'), status: () => ({}) }, (e: any) => resolve(e));
      });
    it.each(['getMetaConnection', 'saveMetaConnection', 'deleteMetaConnection', 'testMetaConnection', 'rotateMetaVerifyToken', 'syncMetaTemplates', 'setWhatsAppProvider'])('%s is for an owner or admin only', async (name) => {
      expect(await call((aiRepController as any)[name])).toMatchObject({ statusCode: 403 });
    });
  });
});
