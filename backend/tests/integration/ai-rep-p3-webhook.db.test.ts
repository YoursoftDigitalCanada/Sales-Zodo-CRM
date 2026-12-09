/**
 * AI Sales Rep Phase 3 M3: Twilio's inbound and status webhooks through the REAL express app and a real database.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 * Twilio itself is never contacted: requests to api.twilio.com are answered by a mock.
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

const url = process.env.AI_REP_QA_DATABASE_URL;
const d = url && process.env.DATABASE_URL === url ? describe : describe.skip;
const PUBLIC = 'https://api.p3-qa.example';
const TOKEN_A = 'p3-qa-token-a-0123456789abcdef';
const TOKEN_B = 'p3-qa-token-b-0123456789abcdef';

d('messaging webhooks (M3)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = PUBLIC;
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { twilioSignature } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const twilioCalls: Array<{ url: string; form: URLSearchParams }> = [];
  let server: import('http').Server;
  let base = '';
  const tenants: string[] = [];
  const run = randomUUID().slice(0, 6);
  let seq = 0;

  beforeAll(async () => {
    (global as any).fetch = jest.fn(async (input: any, init?: any) => {
      const u = String(input);
      if (u.startsWith('https://api.twilio.com')) {
        twilioCalls.push({ url: u, form: new URLSearchParams(String(init?.body ?? '')) });
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      return realFetch(input, init);
    });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    await new Promise((r) => server.close(r));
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

  /** A tenant with a connection (own token), both channels on, one lead with an open enrollment. */
  async function seed(token = TOKEN_A) {
    const n = ++seq;
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `p3-${run}-${n}`, slug: `p3-${run}-${n}` } });
    tenants.push(id);
    const smsFrom = `+1416555${String(1000 + n).padStart(4, '0')}`;
    const waFrom = `+1416555${String(2000 + n).padStart(4, '0')}`;
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true, smsEnabled: true, whatsappEnabled: true, requireMessagingConsent: false } });
    await saveMessagingConnection(id, { accountSid: `AC${'0'.repeat(31)}${n % 10}`, authToken: token, smsFrom, whatsappFrom: waFrom });
    const leadPhone = `+1647555${String(3000 + n).padStart(4, '0')}`;
    const lead = await prisma.lead.create({ data: { tenantId: id, firstName: 'Ada', lastName: `Q${n}`, email: `ada${n}-${run}@x-qa.com`, phone: leadPhone, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true } });
    const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId: id, leadId: lead.id, ownerUserId: 'u', nextActionType: 'EMAIL', nextActionAt: new Date(Date.now() + 86_400_000) } });
    return { id, smsFrom, waFrom, leadPhone, lead, enrollment };
  }

  const fields = (o: Record<string, string>): Array<[string, string]> => Object.entries(o);
  async function post(path: 'inbound' | 'status', f: Array<[string, string]>, opts: { token?: string | null; signUrl?: string; query?: string } = {}) {
    const query = opts.query ?? '';
    const full = `/api/v1/public/twilio/messaging/${path}${query}`;
    const body = new URLSearchParams(f).toString();
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (opts.token !== null) headers['X-Twilio-Signature'] = twilioSignature(opts.token ?? TOKEN_A, opts.signUrl ?? `${PUBLIC}${full}`, f);
    const res = await fetch(`${base}${full}`, { method: 'POST', headers, body });
    return { status: res.status, text: await res.text() };
  }
  const inbound = (s: { smsFrom: string; waFrom: string; leadPhone: string }, text: string, over: Record<string, string> = {}, channel: 'SMS' | 'WHATSAPP' = 'SMS') =>
    fields({
      MessageSid: `SM${randomUUID().replace(/-/g, '')}`,
      From: channel === 'SMS' ? s.leadPhone : `whatsapp:${s.leadPhone}`,
      To: channel === 'SMS' ? s.smsFrom : `whatsapp:${s.waFrom}`,
      Body: text,
      ...over,
    });
  const settle = () => new Promise((r) => setTimeout(r, 400));

  describe('signature', () => {
    it('no signature, a wrong token, another tenant\'s token, a different url and an unknown To number all get the same 403 and store nothing', async () => {
      const a = await seed(TOKEN_A);
      const b = await seed(TOKEN_B);
      const f = inbound(a, 'hello');
      expect((await post('inbound', f, { token: null })).status).toBe(403);
      expect((await post('inbound', f, { token: 'wrong' })).status).toBe(403);
      expect((await post('inbound', f, { token: TOKEN_B })).status).toBe(403); // tenant B's token over tenant A's number
      expect((await post('inbound', f, { signUrl: `${PUBLIC}/api/v1/public/twilio/messaging/inbound?x=1` })).status).toBe(403);
      expect((await post('inbound', inbound({ ...a, smsFrom: '+14165559999' }, 'hi'))).status).toBe(403);
      expect((await post('inbound', f, { signUrl: 'https://evil.example/api/v1/public/twilio/messaging/inbound' })).status).toBe(403);
      await settle();
      expect(await prisma.aiRepMessage.count({ where: { tenantId: { in: [a.id, b.id] } } })).toBe(0);
    });

    it('one changed field after signing is refused (the exact fields are signed)', async () => {
      const a = await seed();
      const f = inbound(a, 'hello');
      const signed = twilioSignature(TOKEN_A, `${PUBLIC}/api/v1/public/twilio/messaging/inbound`, f);
      const tampered = f.map(([k, v]) => (k === 'Body' ? [k, 'hello!'] : [k, v])) as Array<[string, string]>;
      const res = await fetch(`${base}/api/v1/public/twilio/messaging/inbound`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signed }, body: new URLSearchParams(tampered).toString() });
      expect(res.status).toBe(403);
    });
  });

  describe('inbound', () => {
    it('a lead\'s message is stored linked to the lead, answers with an empty TwiML, schedules the answer and is in the communication log', async () => {
      const a = await seed();
      const r = await post('inbound', inbound(a, 'How much is the Pro plan?'));
      expect(r.status).toBe(200);
      expect(r.text).toContain('<Response></Response>');
      await settle();
      const rows = await prisma.aiRepMessage.findMany({ where: { tenantId: a.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ leadId: a.lead.id, enrollmentId: a.enrollment.id, direction: 'INBOUND', channel: 'SMS', status: 'RECEIVED', fromNumber: a.leadPhone, toNumber: a.smsFrom, handledAt: null });
      const delay = rows[0].answerAfter.getTime() - rows[0].createdAt.getTime();
      expect(delay).toBeGreaterThanOrEqual(19_000);
      expect(delay).toBeLessThanOrEqual(92_000);
      const enrollment = await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } });
      expect(enrollment.messageDueAt?.getTime()).toBe(rows[0].answerAfter.getTime());
      expect(await prisma.communicationLog.count({ where: { tenantId: a.id, direction: 'INBOUND' } })).toBe(1);
    });

    it('Twilio\'s retry of the same MessageSid is acknowledged and stored once', async () => {
      const a = await seed();
      const f = inbound(a, 'hello');
      expect((await post('inbound', f)).status).toBe(200);
      expect((await post('inbound', f)).status).toBe(200);
      expect((await post('inbound', f)).status).toBe(200);
      await settle();
      expect(await prisma.aiRepMessage.count({ where: { tenantId: a.id } })).toBe(1);
      expect(await prisma.communicationLog.count({ where: { tenantId: a.id } })).toBe(1);
    });

    it('the same MessageSid in another tenant is a different message', async () => {
      const a = await seed();
      const b = await seed();
      const sid = `SM${randomUUID().replace(/-/g, '')}`;
      expect((await post('inbound', inbound(a, 'hi', { MessageSid: sid }))).status).toBe(200);
      expect((await post('inbound', inbound(b, 'hi', { MessageSid: sid }))).status).toBe(200);
      expect(await prisma.aiRepMessage.count({ where: { providerSid: sid } })).toBe(2);
    });

    it('no lead matches: stored unlinked, the admins are told, nothing is guessed', async () => {
      const a = await seed();
      const r = await post('inbound', inbound({ ...a, leadPhone: '+16475559876' }, 'Who is this?'));
      expect(r.status).toBe(200);
      await settle();
      const rows = await prisma.aiRepMessage.findMany({ where: { tenantId: a.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0].leadId).toBeNull();
      expect(rows[0].enrollmentId).toBeNull();
      expect(notices.some((n) => n.tenantId === a.id && /unknown number/.test(n.title))).toBe(true);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).messageDueAt).toBeNull();
    });

    it('a lead number written in another format still matches (national, spaced, dashes)', async () => {
      const a = await seed();
      await prisma.lead.update({ where: { id: a.lead.id }, data: { phone: '(647) 555-' + a.leadPhone.slice(-4), mobileNo: null } });
      expect((await post('inbound', inbound(a, 'hi'))).status).toBe(200);
      await settle();
      expect((await prisma.aiRepMessage.findFirst({ where: { tenantId: a.id } })).leadId).toBe(a.lead.id);
    });

    it('two leads share the number: the one with an active enrollment wins; with none, the most recently updated', async () => {
      const a = await seed();
      const other = await prisma.lead.create({ data: { tenantId: a.id, firstName: 'Bo', lastName: 'Twin', phone: a.leadPhone, country: 'Canada' } });
      await prisma.lead.update({ where: { id: other.id }, data: { notes: 'newer' } });
      expect((await post('inbound', inbound(a, 'one'))).status).toBe(200);
      await prisma.aiRepEnrollment.update({ where: { id: a.enrollment.id }, data: { status: 'STOPPED' } });
      expect((await post('inbound', inbound(a, 'two'))).status).toBe(200);
      await settle();
      const rows = await prisma.aiRepMessage.findMany({ where: { tenantId: a.id }, orderBy: { createdAt: 'asc' } });
      expect(rows[0].leadId).toBe(a.lead.id);
      expect(rows[1].leadId).toBe(other.id);
    });

    it('a message for tenant A never touches a lead with the same number in tenant B', async () => {
      const a = await seed();
      const b = await seed();
      await prisma.lead.update({ where: { id: b.lead.id }, data: { phone: a.leadPhone } });
      expect((await post('inbound', inbound(a, 'STOP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS', value: a.leadPhone } })).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: b.id } })).toBe(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: b.id } })).toBe(0);
    });
  });

  describe('opt-out words', () => {
    const words = ['STOP', 'stop.', ' Stop ', 'STOPALL', 'UNSUBSCRIBE', 'cancel', 'END', 'Quit!', 'ARRET', 'ARRÊT', 'arrêt !', 'ＳＴＯＰ'];
    it.each(words)('%j on SMS: suppressed durably, no AI answer scheduled, one confirmation, other channel untouched', async (word) => {
      const a = await seed();
      expect((await post('inbound', inbound(a, word))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: a.id }, select: { channel: true, value: true, reason: true, source: true } })).toEqual([{ channel: 'SMS', value: a.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' }]);
      const msg = await prisma.aiRepMessage.findFirst({ where: { tenantId: a.id, direction: 'INBOUND' } });
      expect(msg.handledAt).not.toBeNull();
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).messageDueAt).toBeNull();
      expect(twilioCalls).toHaveLength(1);
      expect(twilioCalls[0].form.get('Body')).toBe("You're unsubscribed and won't get more messages from us.");
      expect(twilioCalls[0].form.get('To')).toBe(a.leadPhone);
      expect((await prisma.lead.findUnique({ where: { id: a.lead.id } })).doNotContact).toBe(false);
    });

    it('STOP on WhatsApp suppresses only WhatsApp and the confirmation goes out on WhatsApp', async () => {
      const a = await seed();
      expect((await post('inbound', inbound(a, 'STOP', {}, 'WHATSAPP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: a.id }, select: { channel: true } })).toEqual([{ channel: 'WHATSAPP' }]);
      expect(twilioCalls).toHaveLength(1);
      expect(twilioCalls[0].form.get('From')).toBe(`whatsapp:${a.waFrom}`);
    });

    it('a repeated STOP (a retry or a second text) adds nothing and sends no second confirmation', async () => {
      const a = await seed();
      expect((await post('inbound', inbound(a, 'STOP'))).status).toBe(200);
      expect((await post('inbound', inbound(a, 'STOP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(1);
      expect(twilioCalls).toHaveLength(1);
    });

    it.each(['please stop emailing me', 'stop calling me at work', 'cancel my meeting', 'STOP STOP'])('%j is a normal message, not a stop word', async (text) => {
      const a = await seed();
      expect((await post('inbound', inbound(a, text))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(0);
      expect(twilioCalls).toHaveLength(0);
      expect((await prisma.aiRepMessage.findFirst({ where: { tenantId: a.id } })).handledAt).toBeNull();
    });

    it('the stop is stored even when the confirmation cannot be sent (channel switched off)', async () => {
      const a = await seed();
      await prisma.aiRepSettings.update({ where: { tenantId: a.id }, data: { smsEnabled: false } });
      expect((await post('inbound', inbound(a, 'STOP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS' } })).toBe(1);
      expect(twilioCalls).toHaveLength(0);
    });
  });

  describe('START', () => {
    it('on SMS removes the opt-out made by STOP and records the lead\'s consent; a manual stop stays', async () => {
      const a = await seed();
      await prisma.lead.update({ where: { id: a.lead.id }, data: { smsConsent: false } });
      expect((await post('inbound', inbound(a, 'STOP'))).status).toBe(200);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS' } })).toBe(1);
      expect((await post('inbound', inbound(a, 'start'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS' } })).toBe(0);
      expect(await prisma.lead.findUnique({ where: { id: a.lead.id }, select: { smsConsent: true, smsConsentSource: true } })).toEqual({ smsConsent: true, smsConsentSource: 'lead replied START' });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).messageDueAt).toBeNull();

      await prisma.aiRepSuppression.create({ data: { tenantId: a.id, channel: 'SMS', value: a.leadPhone, reason: 'MANUAL', source: 'user' } });
      expect((await post('inbound', inbound(a, 'UNSTOP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'SMS' } })).toBe(1);
    });

    it('on WhatsApp it does not lift a WhatsApp opt-out (it is an ordinary message there)', async () => {
      const a = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: a.id, channel: 'WHATSAPP', value: a.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect((await post('inbound', inbound(a, 'START', {}, 'WHATSAPP'))).status).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'WHATSAPP' } })).toBe(1);
    });
  });

  describe('delivery status', () => {
    async function outbound(a: Awaited<ReturnType<typeof seed>>, over: Record<string, unknown> = {}) {
      return prisma.aiRepMessage.create({
        data: { tenantId: a.id, leadId: a.lead.id, enrollmentId: a.enrollment.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'Hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'QUEUED', fromNumber: a.smsFrom, toNumber: a.leadPhone, ...over },
      });
    }
    const status = (sid: string, s: string, extra: Record<string, string> = {}) => fields({ MessageSid: sid, MessageStatus: s, To: '+16475550000', ...extra });
    const statusOf = async (id: string) => (await prisma.aiRepMessage.findUnique({ where: { id } })).status;

    it('bad or missing signature, an unknown message: 403 and nothing changes', async () => {
      const a = await seed();
      const m = await outbound(a);
      expect((await post('status', status(m.providerSid, 'delivered'), { token: null })).status).toBe(403);
      expect((await post('status', status(m.providerSid, 'delivered'), { token: 'nope' })).status).toBe(403);
      expect((await post('status', status('SM' + 'f'.repeat(32), 'delivered'))).status).toBe(403);
      expect(await statusOf(m.id)).toBe('QUEUED');
    });

    it('statuses only move forward, in any order, and a repeat changes nothing', async () => {
      const a = await seed();
      const m = await outbound(a);
      expect((await post('status', status(m.providerSid, 'delivered'))).status).toBe(200);
      expect((await post('status', status(m.providerSid, 'sent'))).status).toBe(200); // late
      expect((await post('status', status(m.providerSid, 'queued'))).status).toBe(200); // late
      expect(await statusOf(m.id)).toBe('DELIVERED');
      expect((await post('status', status(m.providerSid, 'delivered'))).status).toBe(200);
      expect((await post('status', status(m.providerSid, 'read'))).status).toBe(200);
      expect(await statusOf(m.id)).toBe('READ');
      expect((await post('status', status(m.providerSid, 'failed', { ErrorCode: '30003' }))).status).toBe(200); // never undoes a delivery
      expect(await statusOf(m.id)).toBe('READ');
    });

    it('an account-level failure is counted once per message (repeats ignored), pauses the channel on the third, and never touches the lead', async () => {
      const a = await seed();
      const ms = [await outbound(a), await outbound(a), await outbound(a)];
      for (const m of ms) {
        expect((await post('status', status(m.providerSid, 'failed', { ErrorCode: '63007' }))).status).toBe(200);
        expect((await post('status', status(m.providerSid, 'failed', { ErrorCode: '63007' }))).status).toBe(200); // duplicate callback
      }
      const conn = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: a.id } });
      expect(conn.smsFailureCount).toBe(3);
      expect(conn.whatsappFailureCount).toBe(0);
      expect(notices.filter((n) => n.tenantId === a.id && /paused/.test(n.title))).toHaveLength(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(0);
      expect(await prisma.lead.findUnique({ where: { id: a.lead.id }, select: { doNotContact: true } })).toEqual({ doNotContact: false });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).phoneBad).toBe(false);
    });

    it('a bad-number failure suppresses that number on that channel only; an unreachable handset (30003) does not', async () => {
      const a = await seed();
      const m1 = await outbound(a);
      const m2 = await outbound(a);
      expect((await post('status', status(m2.providerSid, 'undelivered', { ErrorCode: '30003' }))).status).toBe(200);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(0);
      expect((await post('status', status(m1.providerSid, 'undelivered', { ErrorCode: '30006' }))).status).toBe(200);
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: a.id }, select: { channel: true, reason: true, value: true } })).toEqual([{ channel: 'SMS', reason: 'WRONG_NUMBER', value: a.leadPhone }]);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: a.id } })).smsFailureCount).toBe(0);
    });

    it('a delivered message resets the channel\'s run of errors', async () => {
      const a = await seed();
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: a.id }, data: { smsFailureCount: 2 } });
      const m = await outbound(a);
      expect((await post('status', status(m.providerSid, 'delivered'))).status).toBe(200);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: a.id } })).smsFailureCount).toBe(0);
    });

    it('a callback that names the row attaches the provider id to an attempt whose answer was lost (reconciled, never re-sent)', async () => {
      const a = await seed();
      const attempt = await outbound(a, { providerSid: null, status: 'ATTEMPTING', startUnconfirmed: true, idempotencyKey: `k-${randomUUID()}` });
      const sid = `SM${randomUUID().replace(/-/g, '')}`;
      expect((await post('status', status(sid, 'sent'), { query: `?m=${attempt.id}` })).status).toBe(200);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: attempt.id } })).toMatchObject({ providerSid: sid, status: 'SENT', startUnconfirmed: false });
      // another tenant's row id with this callback's signature (tenant A's token) is not honoured
      const b = await seed(TOKEN_B);
      const other = await outbound(b, { providerSid: null, status: 'ATTEMPTING' });
      expect((await post('status', status(`SM${randomUUID().replace(/-/g, '')}`, 'sent'), { query: `?m=${other.id}`, token: TOKEN_A })).status).toBe(403);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: other.id } })).providerSid).toBeNull();
    });

    it('a callback naming a row but carrying a different provider id than the row has is refused', async () => {
      const a = await seed();
      const m = await outbound(a);
      expect((await post('status', status('SM' + 'e'.repeat(32), 'delivered'), { query: `?m=${m.id}` })).status).toBe(403);
      expect(await statusOf(m.id)).toBe('QUEUED');
    });
  });
});
