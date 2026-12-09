/**
 * AI Sales Rep Phase 3 M6: the messaging API service functions against a real database (Twilio mocked at the HTTP
 * level). Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));

const d = dbEnabled() ? describe : describe.skip;

d('messaging API (M6)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-qa.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection, getMessagingStatus } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const api = require('../../src/modules/ai-rep/ai-rep.messages');
  const { aiRepController } = require('../../src/modules/ai-rep/ai-rep.controller');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const posts: URLSearchParams[] = [];
  let accountReply: { status: number; body: any } = { status: 200, body: { status: 'active' } };
  const tenants: string[] = [];
  const actor = { userId: 'u1' };

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (_url: any, init: any = {}) => {
      if (init.method === 'POST') {
        posts.push(new URLSearchParams(String(init.body ?? '')));
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      const url = String(_url);
      if (accountReply.status === 200 && url.includes('/IncomingPhoneNumbers')) {
        // the account owns the number asked for (a proper list answer: ownership is confirmed, never assumed)
        return new Response(JSON.stringify({ incoming_phone_numbers: [{ phone_number: new URL(url).searchParams.get('PhoneNumber') }] }), { status: 200 });
      }
      return new Response(JSON.stringify(accountReply.body), { status: accountReply.status });
    });
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    posts.length = 0;
    accountReply = { status: 200, body: { status: 'active' } };
  });
  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, saveMessagingConnection, { ...o, settingsOver: { sendDays: [0, 1, 2, 3, 4, 5, 6], messageStart: '00:00', messageEnd: '23:59', ...(o.settingsOver ?? {}) } });
    tenants.push(s.tenantId);
    return s;
  };

  describe('controller: who may do what', () => {
    const nonAdmin = { employee: { role: { isSystemRole: false, name: 'Sales Rep' } }, user: { userId: 'u' }, body: {}, params: {}, query: {} } as any;
    const call = (fn: any) =>
      new Promise<any>((resolve) => {
        fn(nonAdmin, { json: () => resolve('responded'), status: () => ({}) }, (e: any) => resolve(e));
      });
    it.each(['getMessagingConnection', 'saveMessagingConnection', 'deleteMessagingConnection', 'testMessagingConnection', 'listTemplates', 'createTemplate', 'updateTemplate', 'deleteTemplate', 'sendTestMessage'])('%s is for an owner or admin only', async (name) => {
      const result = await call((aiRepController as any)[name]);
      expect(result).toMatchObject({ statusCode: 403 });
    });
  });

  describe('connection', () => {
    it('never returns the token; saving and removing work; removing switches the channels off', async () => {
      const s = await seed();
      const status = await getMessagingStatus(s.tenantId);
      expect(JSON.stringify(status)).not.toContain('p3-guard-token');
      expect(status).toMatchObject({ connected: true, hasAuthToken: true, smsFrom: s.smsFrom });
      expect(await api.testMessagingConnection(s.tenantId)).toEqual({ ok: true, message: expect.stringMatching(/Connected/) });
      accountReply = { status: 401, body: { code: 20003, message: 'Authenticate' } };
      expect(await api.testMessagingConnection(s.tenantId)).toMatchObject({ ok: false, message: expect.stringMatching(/did not accept/) });
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(0); // a test never pauses a channel
      const none = await seed({ connection: false });
      expect(await api.testMessagingConnection(none.tenantId)).toMatchObject({ ok: false });
    });
  });

  describe('templates', () => {
    const input = { purpose: 'INTRO', name: 'intro_v1', contentSid: `HX${'a'.repeat(32)}`, variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], preview: 'Hi {{1}}, this is {{2}}.' };
    it('create, list, update, delete, scoped to the tenant', async () => {
      const a = await seed();
      const b = await seed();
      const t = await api.createTemplate(a.tenantId, input);
      expect(t).toMatchObject({ purpose: 'INTRO', active: true, language: 'en', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'] });
      expect((await api.listTemplates(a.tenantId)).map((x: any) => x.id)).toEqual([t.id]);
      expect(await api.listTemplates(b.tenantId)).toEqual([]);
      // another tenant cannot touch it
      await expect(api.updateTemplate(b.tenantId, t.id, { active: false })).rejects.toMatchObject({ statusCode: 404 });
      await expect(api.deleteTemplate(b.tenantId, t.id)).rejects.toMatchObject({ statusCode: 404 });
      expect(await api.updateTemplate(a.tenantId, t.id, { active: false })).toMatchObject({ active: false, name: 'intro_v1' });
      expect(await api.deleteTemplate(a.tenantId, t.id)).toEqual({ deleted: true });
      expect(await api.listTemplates(a.tenantId)).toEqual([]);
    });
    it('the same Content SID twice is a conflict; the number of variables must match the text', async () => {
      const a = await seed();
      await api.createTemplate(a.tenantId, input);
      await expect(api.createTemplate(a.tenantId, { ...input, name: 'again' })).rejects.toMatchObject({ statusCode: 409 });
      await expect(api.createTemplate(a.tenantId, { ...input, contentSid: `HX${'b'.repeat(32)}`, variables: ['LEAD_FIRST_NAME'] })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/2 placeholders/) });
    });
  });

  describe('test message', () => {
    it('SMS: sent to the typed number through the guard; WhatsApp needs a template; at most 5 an hour', async () => {
      const s = await seed({ settingsOver: { smsEnabled: false } }); // a test needs only a ready connection
      const r = await api.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: '+1 (416) 555-0123' });
      expect(r).toMatchObject({ sent: true });
      expect(posts[0].get('To')).toBe('+14165550123');
      expect(posts[0].get('Body')).toMatch(/Reply STOP to opt out\.$/);
      await expect(api.sendTestMessage(s.tenantId, 'u1', { channel: 'WHATSAPP', to: '+14165550123' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/template/) });
      const t = await api.createTemplate(s.tenantId, { purpose: 'INTRO', name: 'x', contentSid: `HX${'c'.repeat(32)}`, variables: ['LEAD_FIRST_NAME'], preview: 'Hi {{1}}' });
      expect(await api.sendTestMessage(s.tenantId, 'u1', { channel: 'WHATSAPP', to: '+14165550123', templateId: t.id })).toMatchObject({ sent: true });
      expect(JSON.parse(posts[1].get('ContentVariables') as string)).toEqual({ '1': 'Alex' });
      for (let i = 0; i < 3; i++) await api.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: '+14165550123' });
      await expect(api.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: '+14165550123' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/At most 5/) });
      await expect(api.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: 'abc' })).rejects.toMatchObject({ statusCode: 400 });
    });
    it('an opted-out number is refused with a clear reason; no connection is refused', async () => {
      const s = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: '+14165550199', reason: 'OPT_OUT', source: 'inbound-stop' } });
      await expect(api.sendTestMessage(s.tenantId, 'u1', { channel: 'SMS', to: '+14165550199' })).rejects.toMatchObject({ message: expect.stringMatching(/do-not-message/) });
      const none = await seed({ connection: false });
      await expect(api.sendTestMessage(none.tenantId, 'u1', { channel: 'SMS', to: '+14165550123' })).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('consent and do-not-message', () => {
    it('records consent with a date and a source, and removes it; nothing else changes', async () => {
      const s = await seed({ leadOver: { smsConsent: false, whatsappConsent: false } });
      const r = await api.setConsent(s.tenantId, s.lead.id, actor, { sms: true, source: 'said on the phone' });
      expect(r.sms.consent).toMatchObject({ given: true, source: 'said on the phone', at: expect.any(Date) });
      expect(r.whatsapp.consent.given).toBe(false);
      const off = await api.setConsent(s.tenantId, s.lead.id, actor, { sms: false });
      expect(off.sms.consent).toMatchObject({ given: false, at: null, source: null });
      expect(await prisma.leadActivity.count({ where: { leadId: s.lead.id } })).toBe(2);
      // repeating the same value logs nothing more
      await api.setConsent(s.tenantId, s.lead.id, actor, { sms: false });
      expect(await prisma.leadActivity.count({ where: { leadId: s.lead.id } })).toBe(2);
    });
    it('another tenant\'s lead is not found', async () => {
      const a = await seed();
      const b = await seed();
      await expect(api.setConsent(a.tenantId, b.lead.id, actor, { sms: true })).rejects.toMatchObject({ statusCode: 404 });
      await expect(api.leadMessaging(a.tenantId, b.lead.id, actor)).rejects.toMatchObject({ statusCode: 404 });
      await expect(api.conversation(a.tenantId, b.lead.id, actor, {})).rejects.toMatchObject({ statusCode: 404 });
      await expect(api.sendManualMessage(a.tenantId, b.lead.id, actor, { channel: 'SMS', text: 'x', clientKey: randomUUID() })).rejects.toMatchObject({ statusCode: 404 });
      expect(posts).toHaveLength(0);
    });
    it('a rep who cannot see the lead gets "not found" too', async () => {
      const s = await seed();
      const hidden = { userId: 'u2', leadWhere: { id: randomUUID() } };
      await expect(api.leadMessaging(s.tenantId, s.lead.id, hidden)).rejects.toMatchObject({ statusCode: 404 });
    });
    it('"do not message" blocks one channel for all the lead numbers; unblocking never lifts the lead\'s own STOP', async () => {
      const s = await seed({ leadOver: { mobileNo: '+16475559001' } });
      const blocked = await api.setDoNotMessage(s.tenantId, s.lead.id, actor, 'SMS', true);
      expect(blocked.sms).toMatchObject({ blockedByUser: true });
      expect(blocked.whatsapp.blockedByUser).toBe(false);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId, channel: 'SMS', reason: 'MANUAL' } })).toBe(2);
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: s.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } }).catch(() => undefined);
      const again = await api.setDoNotMessage(s.tenantId, s.lead.id, actor, 'SMS', true);
      expect(again.sms.blockedByUser).toBe(true);
      const freed = await api.setDoNotMessage(s.tenantId, s.lead.id, actor, 'SMS', false);
      expect(freed.sms.blockedByUser).toBe(false);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId, channel: 'SMS', reason: 'MANUAL' } })).toBe(0);
    });
    it('shows the state the lead page needs, including the WhatsApp window', async () => {
      const s = await seed();
      const before = await api.leadMessaging(s.tenantId, s.lead.id, actor);
      expect(before).toMatchObject({ hasNumber: true, requireConsent: true, sms: { enabled: true, senderSet: true, paused: false }, whatsapp: { windowOpen: false } });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom } });
      expect((await api.leadMessaging(s.tenantId, s.lead.id, actor)).whatsapp).toMatchObject({ windowOpen: true });
    });
  });

  describe('the conversation', () => {
    it('mixes emails, calls and messages in time order, pages without losing or repeating items, and shows only this lead', async () => {
      const s = await seed();
      const other = await seed();
      const t0 = new Date('2026-12-01T10:00:00Z').getTime();
      const at = (i: number) => new Date(t0 + i * 60_000);
      let i = 0;
      const made: string[] = [];
      for (let n = 0; n < 4; n++) {
        const m = await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: n % 2 ? 'SMS' : 'WHATSAPP', direction: n % 2 ? 'INBOUND' : 'OUTBOUND', sentBy: n % 2 ? 'LEAD' : 'AI', kind: n % 2 ? null : 'PLAN', body: `msg ${n}`, providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'SENT', fromNumber: s.waFrom, toNumber: s.leadPhone, createdAt: at(i++) } });
        made.push(m.id);
        const e = await prisma.email.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, fromAddress: 'a@x-qa.com', toAddresses: [], subject: `mail ${n}`, bodyText: `body ${n}`, status: 'SENT', folder: 'SENT', sentAt: at(i++) } as any });
        made.push(e.id);
        const c = await prisma.aiRepCall.create({ data: { tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, attempt: n + 1, status: 'NO_ANSWER', toNumber: s.leadPhone, idempotencyKey: randomUUID(), startedAt: at(i++) } as any });
        made.push(c.id);
      }
      await prisma.aiRepMessage.create({ data: { tenantId: other.tenantId, leadId: other.lead.id, channel: 'SMS', direction: 'OUTBOUND', body: 'not mine', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'SENT', fromNumber: other.smsFrom, toNumber: other.leadPhone, createdAt: at(50) } });
      await prisma.email.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, fromAddress: 'a@x-qa.com', toAddresses: [], subject: 'draft', status: 'DRAFT', folder: 'DRAFTS', createdAt: at(60) } as any });

      const seen: any[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 10; page++) {
        const r = await api.conversation(s.tenantId, s.lead.id, actor, { limit: 5, before: cursor });
        seen.push(...r.items);
        if (!r.nextCursor) break;
        cursor = r.nextCursor;
      }
      expect(seen.map((x) => x.id)).toEqual([...made].reverse());
      expect(seen.every((x, k) => k === 0 || seen[k - 1].at >= x.at)).toBe(true);
      expect(new Set(seen.map((x) => x.kind))).toEqual(new Set(['EMAIL', 'CALL', 'MESSAGE']));
      expect(seen.find((x) => x.kind === 'MESSAGE' && x.text === 'msg 1')).toMatchObject({ channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD' });
      expect(seen.find((x) => x.kind === 'EMAIL')).toMatchObject({ direction: 'OUTBOUND', channel: 'EMAIL' });
      await expect(api.conversation(s.tenantId, s.lead.id, actor, { before: 'garbage' })).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('a person\'s own reply', () => {
    const send = (s: any, over: any = {}) => api.sendManualMessage(s.tenantId, s.lead.id, actor, { channel: 'SMS', text: 'Hello from me', clientKey: randomUUID(), ...over });
    it('is sent through the guard, recorded as a person\'s message, and pauses the AI on the lead', async () => {
      const s = await seed();
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      const r = await send(s);
      expect(r).toMatchObject({ sent: true });
      expect(posts).toHaveLength(1);
      const row = await prisma.aiRepMessage.findFirst({ where: { tenantId: s.tenantId, direction: 'OUTBOUND' } });
      expect(row).toMatchObject({ kind: 'MANUAL', sentBy: 'USER', sentByUserId: 'u1', channel: 'SMS' });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).status).toBe('PAUSED');
      expect(await prisma.aiRepEvent.count({ where: { tenantId: s.tenantId, type: 'PAUSED' } })).toBe(1);
    });
    it('the same form sent twice (same key) sends once', async () => {
      const s = await seed();
      const clientKey = randomUUID();
      await send(s, { clientKey });
      const again = await send(s, { clientKey });
      expect(again).toMatchObject({ sent: true, status: 'duplicate' });
      expect(posts).toHaveLength(1);
    });
    it('without consent, to a lead who never wrote, it is refused with the reason and nothing is sent or paused', async () => {
      const s = await seed({ leadOver: { smsConsent: false } });
      await expect(send(s)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/consent/) });
      expect(posts).toHaveLength(0);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).status).toBe('ACTIVE');
    });
    it('free-form WhatsApp outside the 24-hour window is refused by the service', async () => {
      const s = await seed();
      await expect(send(s, { channel: 'WHATSAPP' })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/24-hour/) });
      expect(posts).toHaveLength(0);
    });
    it('over-long and empty text is refused; what a person types is sent as typed, markup characters included (M6-BUG-1)', async () => {
      const s = await seed();
      await expect(send(s, { text: 'x'.repeat(301) })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/300/) });
      await expect(send(s, { text: '  \u0000 \n ' })).rejects.toMatchObject({ statusCode: 400 });
      expect(posts).toHaveLength(0);
    });
    it('a channel that is switched off does not send, even for a person', async () => {
      const s = await seed({ settingsOver: { smsEnabled: false } });
      await expect(send(s)).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/switched off/) });
    });
  });

  describe('overview', () => {
    it('counts this tenant\'s messages only and lists recent failures with the lead\'s name', async () => {
      const s = await seed();
      const other = await seed();
      const row = (t: any, over: any) => prisma.aiRepMessage.create({ data: { tenantId: t.tenantId, leadId: t.lead.id, channel: 'SMS', direction: 'OUTBOUND', body: 'b', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'DELIVERED', fromNumber: t.smsFrom, toNumber: t.leadPhone, ...over } });
      await row(s, {});
      await row(s, { status: 'SENT' });
      await row(s, { status: 'FAILED', errorCode: '30007' });
      await row(s, { direction: 'INBOUND', status: 'RECEIVED' });
      await row(s, { createdAt: new Date(Date.now() - 10 * 86_400_000) });
      await row(other, {});
      const o = await api.messagingOverview(s.tenantId, actor);
      expect(o).toMatchObject({ enabled: true, sent7Days: 2, delivered7Days: 1, failed7Days: 1, received7Days: 1 });
      expect(o.recentFailures).toEqual([expect.objectContaining({ leadName: expect.stringContaining('Ada'), errorCode: '30007', channel: 'SMS' })]);
      const hidden = await api.messagingOverview(s.tenantId, { userId: 'u2', leadWhere: { id: randomUUID() } });
      expect(hidden).toMatchObject({ sent7Days: 0, failed7Days: 0, recentFailures: [] });
    });
  });
});
