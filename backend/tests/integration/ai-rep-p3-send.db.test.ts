/**
 * AI Sales Rep Phase 3 M4: the send pipeline (guard, lease, attempt row, provider call, error mapping, recovery)
 * against a real database with Twilio mocked at the HTTP level. Runs only when AI_REP_QA_DATABASE_URL equals
 * DATABASE_URL (a THROWAWAY database). Nothing outside the machine is contacted.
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

d('send pipeline (M4)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-qa.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { sendGuarded } = require('../../src/modules/ai-rep/messaging/messaging-send');
  const { recoverMessagingChannels, reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const lease = require('../../src/modules/ai-rep/ai-rep.lease');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const calls: Array<{ method: string; url: string; headers: Record<string, string>; form: URLSearchParams; rowAtCall?: any }> = [];
  type Reply = { status: number; body: unknown } | 'timeout' | ((c: (typeof calls)[number]) => { status: number; body: unknown });
  let reply: Reply = { status: 201, body: {} };
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const STOP = 'Reply STOP to opt out.';

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const url = String(input);
      const call = { method: init.method ?? 'GET', url, headers: init.headers ?? {}, form: new URLSearchParams(String(init.body ?? '')) } as (typeof calls)[number];
      if (init.method === 'POST' && call.headers['I-Twilio-Idempotency-Token']) {
        call.rowAtCall = await prisma.aiRepMessage.findFirst({ where: { idempotencyKey: call.headers['I-Twilio-Idempotency-Token'] } });
      }
      calls.push(call);
      const r = typeof reply === 'function' ? reply(call) : reply;
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      const body = r.status < 300 && init.method === 'POST' && r.body && Object.keys(r.body as object).length === 0 ? { sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' } : r.body;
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
    reply = { status: 201, body: {} };
    jest.restoreAllMocks();
  });

  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  const posts = () => calls.filter((c) => c.method === 'POST');
  const send = (s: any, over: any = {}, settingsOver: any = {}) =>
    sendGuarded({
      tenantId: s.tenantId,
      settings: baseSettings(settingsOver),
      lead: s.lead,
      enrollment: over.enrollment === null ? null : s.enrollment,
      channel: 'SMS',
      purpose: 'PLAN',
      body: `Hi Ada, a note from Acme. ${STOP}`,
      idempotencyKey: `${s.enrollment.id}:p0:SMS`,
      now,
      ...over,
    });
  const tpl = { id: 'tpl1', contentSid: 'HX' + 'a'.repeat(32), variables: ['Ada', 'Sam', 'Acme', 'CRM'] };

  it('the attempt is recorded BEFORE the provider is called, with the idempotency token; the answer is recorded after', async () => {
    const s = await seed();
    const r = await send(s);
    expect(r.status).toBe('sent');
    expect(posts()).toHaveLength(1);
    const c = posts()[0];
    expect(c.rowAtCall).toMatchObject({ status: 'ATTEMPTING', providerSid: null, tenantId: s.tenantId, leadId: s.lead.id, kind: 'PLAN', direction: 'OUTBOUND', toNumber: s.leadPhone, fromNumber: s.smsFrom });
    expect(c.headers['I-Twilio-Idempotency-Token']).toBe(`${s.enrollment.id}:p0:SMS`);
    expect(c.form.get('StatusCallback')).toBe(`https://api.p3-qa.example/api/v1/public/twilio/messaging/status?m=${c.rowAtCall.id}`);
    expect(c.form.get('To')).toBe(s.leadPhone);
    const row = await prisma.aiRepMessage.findUnique({ where: { id: c.rowAtCall.id } });
    expect(row).toMatchObject({ status: 'QUEUED', startUnconfirmed: false });
    expect(row.providerSid).toMatch(/^SM/);
    expect(await prisma.communicationLog.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', type: 'SMS' } })).toBe(1);
  });

  it('WhatsApp: a template goes out as a template; free-form needs the window and goes as text', async () => {
    const s = await seed();
    expect((await send(s, { channel: 'WHATSAPP', template: tpl, body: 'Hi Ada (template)', idempotencyKey: 'k-t1' })).status).toBe('sent');
    expect(posts()[0].form.get('ContentSid')).toBe(tpl.contentSid);
    expect(posts()[0].form.get('From')).toBe(`whatsapp:${s.waFrom}`);
    // free-form with the window closed: refused by the guard, no request
    const r = await send(s, { channel: 'WHATSAPP', purpose: 'ANSWER', body: 'Free text', idempotencyKey: 'k-a1' });
    expect(r).toMatchObject({ status: 'skip', reason: expect.stringMatching(/24-hour/) });
    expect(posts()).toHaveLength(1);
    // the lead writes: free-form is allowed
    await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom, createdAt: new Date(now.getTime() - 3600_000) } });
    expect((await send(s, { channel: 'WHATSAPP', purpose: 'ANSWER', body: 'Free text', idempotencyKey: 'k-a2' })).status).toBe('sent');
    expect(posts()[1].form.get('Body')).toBe('Free text');
  });

  it('a repeat of the same key never sends again (the same plan step, the same answer)', async () => {
    const s = await seed();
    expect((await send(s)).status).toBe('sent');
    const again = await send(s);
    expect(again.status).toBe('duplicate');
    expect(posts()).toHaveLength(1);
    expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND' } })).toBe(1);
  });

  describe('an unknown outcome never causes a second message', () => {
    it.each([['a timeout', 'timeout' as const], ['a 503', { status: 503, body: 'down' }], ['a 2xx with no message id', { status: 200, body: { nothing: true } }]])('%s: the attempt stays, a repeat sends nothing, a status callback or a lookup settles it', async (_n, r) => {
      const s = await seed();
      reply = r as Reply;
      const first = await send(s);
      expect(first.status).toBe('unconfirmed');
      expect(await prisma.aiRepMessage.findUnique({ where: { id: (first as any).message.id } })).toMatchObject({ status: 'ATTEMPTING', providerSid: null, startUnconfirmed: true });
      reply = { status: 201, body: {} };
      expect((await send(s)).status).toBe('duplicate');
      expect((await send(s, { idempotencyKey: `${s.enrollment.id}:p0:SMS` })).status).toBe('duplicate');
      expect(posts()).toHaveLength(1);
    });

    it('reconcile: a message found at the provider takes its id; one not found for an hour is closed as unconfirmed; neither is ever sent again', async () => {
      const s = await seed();
      // rows left by the other tests of this file are not part of this one
      await prisma.aiRepMessage.updateMany({ where: { status: 'ATTEMPTING', tenantId: { in: tenants.filter((t) => t !== s.tenantId) } }, data: { status: 'FAILED' } });
      reply = 'timeout';
      const a = (await send(s, { idempotencyKey: 'k-found' })) as any;
      const b = (await send(s, { idempotencyKey: 'k-lost' })) as any;
      await prisma.aiRepMessage.updateMany({ where: { tenantId: s.tenantId }, data: { createdAt: now } }); // the clock of this test is fixed
      reply = (c) =>
        c.method === 'GET'
          ? { status: 200, body: { messages: c.url.includes(encodeURIComponent(s.leadPhone)) ? [{ sid: 'SMfound0000000001', status: 'delivered', direction: 'outbound-api', body: `Hi Ada, a note from Acme. Reply STOP to opt out.`, date_created: new Date(now.getTime() + 20_000).toUTCString() }] : [] } }
          : { status: 201, body: {} };
      // too early: nothing is touched
      expect(await reconcileUnknownMessages(new Date(now.getTime() + 60_000))).toBe(0);
      // the lookup finds a message for both rows' from/to pair; only rows within the window attach, the rest wait
      await prisma.aiRepMessage.update({ where: { id: b.message.id }, data: { toNumber: '+16475550000' } });
      const settled = await reconcileUnknownMessages(new Date(now.getTime() + 10 * 60_000));
      expect(settled).toBe(1);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: a.message.id } })).toMatchObject({ providerSid: 'SMfound0000000001', status: 'DELIVERED', startUnconfirmed: false });
      expect((await prisma.aiRepMessage.findUnique({ where: { id: b.message.id } })).status).toBe('ATTEMPTING');
      await reconcileUnknownMessages(new Date(now.getTime() + 61 * 60_000));
      expect(await prisma.aiRepMessage.findUnique({ where: { id: b.message.id } })).toMatchObject({ status: 'FAILED', errorCode: 'UNCONFIRMED' });
      expect(posts().filter((c) => c.headers['I-Twilio-Idempotency-Token'])).toHaveLength(2); // the two original sends, no more
    });
  });

  describe('provider errors are mapped by code', () => {
    it('account and set-up errors pause the channel after 3 in a row, with ONE notice, and never touch the lead or its number', async () => {
      const s = await seed();
      reply = { status: 400, body: { code: 63007, message: 'Could not find a Channel with the specified From address' } };
      for (let i = 0; i < 3; i++) {
        const r = await send(s, { channel: 'WHATSAPP', template: tpl, body: 'x', idempotencyKey: `k-e${i}` });
        expect(r).toMatchObject({ status: 'error', retryAt: new Date(now.getTime() + 15 * 60_000) });
      }
      expect(posts()).toHaveLength(3);
      const conn = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } });
      expect(conn).toMatchObject({ whatsappFailureCount: 3, smsFailureCount: 0 });
      expect(notices.filter((n) => /WhatsApp messages paused/.test(n.title))).toHaveLength(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId } })).toBe(0);
      expect(await prisma.lead.findUnique({ where: { id: s.lead.id }, select: { doNotContact: true } })).toEqual({ doNotContact: false });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } })).phoneBad).toBe(false);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, status: 'FAILED' } })).toBe(3);
      // paused: the guard says "not now" and nothing is sent; SMS still works
      reply = { status: 201, body: {} };
      expect(await send(s, { channel: 'WHATSAPP', template: tpl, body: 'x', idempotencyKey: 'k-e9' })).toMatchObject({ status: 'not_now' });
      expect(posts()).toHaveLength(3);
      expect((await send(s)).status).toBe('sent');
    });

    it('the paused channel recovers by itself when the account answers; a second pause within 6 hours gives no second notice', async () => {
      const s = await seed();
      // other tests of this file left channels paused: only this tenant is looked at
      await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId: { in: tenants.filter((t) => t !== s.tenantId) } }, data: { smsFailureCount: 0, whatsappFailureCount: 0 } });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 3, smsPausedNotifiedAt: new Date(now.getTime() - 3600_000) } });
      reply = { status: 401, body: { code: 20003, message: 'Authenticate' } };
      expect(await recoverMessagingChannels(now)).toBe(0); // still failing
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(3);
      expect(await recoverMessagingChannels(new Date(now.getTime() + 60_000))).toBe(0); // checked at most every 15 minutes
      reply = { status: 200, body: { status: 'active' } };
      expect(await recoverMessagingChannels(new Date(now.getTime() + 16 * 60_000))).toBe(1);
      expect(await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).toMatchObject({ smsFailureCount: 0, lastError: null });
      expect(notices.filter((n) => /resumed/.test(n.title))).toHaveLength(1);
      // paused again within 6 hours of the first pause notice: no new "paused" notice
      reply = { status: 401, body: { code: 20003, message: 'x' } };
      for (let i = 0; i < 3; i++) await send(s, { idempotencyKey: `k-r${i}` });
      expect(notices.filter((n) => /SMS messages paused/.test(n.title))).toHaveLength(0);
    });

    it('a successful send resets the run of errors (3 in a row means in a row)', async () => {
      const s = await seed();
      reply = { status: 401, body: { code: 20003, message: 'x' } };
      await send(s, { idempotencyKey: 'k-1' });
      await send(s, { idempotencyKey: 'k-2' });
      reply = { status: 201, body: {} };
      expect((await send(s, { idempotencyKey: 'k-3' })).status).toBe('sent');
      reply = { status: 401, body: { code: 20003, message: 'x' } };
      await send(s, { idempotencyKey: 'k-4' });
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(1);
    });

    it('a bad number is put on that channel\'s stop list and the answer says so; the channel is fine', async () => {
      const s = await seed();
      reply = { status: 400, body: { code: 21211, message: 'Invalid To' } };
      expect(await send(s)).toMatchObject({ status: 'refused', kind: 'NUMBER', code: 21211 });
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId }, select: { channel: true, value: true, reason: true } })).toEqual([{ channel: 'SMS', value: s.leadPhone, reason: 'WRONG_NUMBER' }]);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(0);
    });

    it('21610 (the recipient replied STOP at the provider) is an opt-out; a window error and a content error change nothing about the number or the channel', async () => {
      const s = await seed();
      reply = { status: 400, body: { code: 21610, message: 'unsubscribed' } };
      expect(await send(s, { idempotencyKey: 'k-o' })).toMatchObject({ status: 'refused', kind: 'OPT_OUT' });
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId, channel: 'SMS', reason: 'OPT_OUT' } })).toBe(1);
      const t = await seed();
      reply = { status: 400, body: { code: 63016, message: 'outside window' } };
      expect(await send(t, { channel: 'WHATSAPP', template: tpl, body: 'x', idempotencyKey: 'k-w' })).toMatchObject({ status: 'refused', kind: 'WINDOW' });
      reply = { status: 400, body: { code: 99999, message: 'weird' } };
      expect(await send(t, { idempotencyKey: 'k-m' })).toMatchObject({ status: 'refused', kind: 'MESSAGE' });
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: t.tenantId } })).toBe(0);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: t.tenantId } })).whatsappFailureCount).toBe(0);
    });

    it('a rate limit asks to retry in 5 minutes and counts as nothing', async () => {
      const s = await seed();
      reply = { status: 429, body: { code: 20429, message: 'slow down' } };
      expect(await send(s)).toMatchObject({ status: 'error', retryAt: new Date(now.getTime() + 5 * 60_000) });
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.tenantId } })).smsFailureCount).toBe(0);
    });

    it('a refused send gives the daily slot back', async () => {
      const s = await seed();
      reply = { status: 400, body: { code: 21211, message: 'Invalid To' } };
      const settings = { maxMessagesPerDay: 1, maxMessagesPerLeadPerDay: 5 };
      await send(s, { idempotencyKey: 'k-s1' }, settings);
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: s.tenantId } });
      reply = { status: 201, body: {} };
      expect((await send(s, { idempotencyKey: 'k-s2' }, settings)).status).toBe('sent'); // the slot of the refused one was returned
    });
  });

  describe('the worker\'s lease fence', () => {
    it('a run that lost its lease sends nothing and writes no attempt (checked before the first write)', async () => {
      const s = await seed();
      jest.spyOn(lease, 'assertLease').mockRejectedValue(new lease.LeaseLostError());
      await expect(send(s)).rejects.toBeInstanceOf(lease.LeaseLostError);
      expect(posts()).toHaveLength(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId } })).toBe(0);
    });
    it('a lease lost between the attempt and the provider call withdraws the attempt and sends nothing', async () => {
      const s = await seed();
      jest.spyOn(lease, 'assertLease').mockResolvedValueOnce(undefined).mockRejectedValue(new lease.LeaseLostError());
      await expect(send(s)).rejects.toBeInstanceOf(lease.LeaseLostError);
      expect(posts()).toHaveLength(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId } })).toBe(0);
      // the run that holds the lease can then make its own attempt with the same key
      jest.restoreAllMocks();
      expect((await send(s)).status).toBe('sent');
    });
    it('a message without an enrollment (a person\'s reply, a test) is not fenced', async () => {
      const s = await seed();
      const spy = jest.spyOn(lease, 'assertLease');
      expect((await send(s, { enrollment: null, purpose: 'ANSWER', body: 'Answer', idempotencyKey: 'k-n' })).status).toBe('sent');
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('limits cannot be passed by runs at the same time', () => {
    it('8 plan messages at once for one lead with a maximum of 2: at most 2 go out', async () => {
      const s = await seed();
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => send(s, { idempotencyKey: `k-c${i}`, enrollment: null }, { maxMessagesPerLeadPerDay: 2, maxMessagesPerDay: 1000 })));
      const sent = results.filter((r: any) => r.status === 'sent').length;
      expect(sent).toBeLessThanOrEqual(2);
      expect(posts().length).toBe(sent);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', status: { not: 'FAILED' } } })).toBeLessThanOrEqual(2);
      // those that did not go were told "not now", none was lost as an error
      expect(results.filter((r: any) => r.status !== 'sent').every((r: any) => r.status === 'not_now')).toBe(true);
    });
    it('10 sends at once to different leads with a tenant maximum of 3: at most 3 go out', async () => {
      const s = await seed();
      const leads = await Promise.all(
        Array.from({ length: 10 }, (_, i) => prisma.lead.create({ data: { tenantId: s.tenantId, firstName: `L${i}`, lastName: 'C', phone: `+1647557${String(3000 + i).padStart(4, '0')}`, country: 'Canada', timezone: 'America/Toronto', smsConsent: true } })),
      );
      const results = await Promise.all(leads.map((lead, i) => sendGuarded({ tenantId: s.tenantId, settings: baseSettings({ maxMessagesPerDay: 3 }), lead, enrollment: null, channel: 'SMS', purpose: 'PLAN', body: `Hi. ${STOP}`, idempotencyKey: `k-t${i}`, now })));
      expect(results.filter((r: any) => r.status === 'sent').length).toBe(3);
      expect(posts()).toHaveLength(3);
    });
  });

  describe('every send goes through the guard', () => {
    it('opt-out list, consent, switch, hours and text rules all stop a send before any attempt row exists', async () => {
      const s = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: s.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect((await send(s)).status).toBe('skip');
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: s.tenantId } });
      expect((await send(s, { lead: { ...s.lead, smsConsent: false } })).status).toBe('skip');
      expect((await send(s, {}, { smsEnabled: false })).status).toBe('skip');
      expect((await send(s, { now: new Date('2026-12-10T03:00:00Z') })).status).toBe('not_now');
      expect((await send(s, { body: 'no opt-out line' })).status).toBe('skip');
      expect((await send(s, { lead: { ...s.lead, doNotContact: true } })).status).toBe('block');
      expect(posts()).toHaveLength(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId } })).toBe(0);
    });
    it('the opt-out confirmation and a person\'s reply carry their purpose and sender kind', async () => {
      const s = await seed();
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      const r: any = await send(s, { enrollment: null, purpose: 'MANUAL', body: 'Hello from me', idempotencyKey: 'k-man', sentByUserId: 'user-1' });
      expect(r.status).toBe('sent');
      expect(await prisma.aiRepMessage.findUnique({ where: { id: r.message.id } })).toMatchObject({ kind: 'MANUAL', sentBy: 'USER', sentByUserId: 'user-1' });
    });
  });

  it('secrets: the token never appears in any stored row or request body', async () => {
    const s = await seed();
    await send(s);
    const rows = JSON.stringify(await prisma.aiRepMessage.findMany({ where: { tenantId: s.tenantId } }));
    expect(rows).not.toContain('p3-guard-token');
    expect(posts()[0].form.toString()).not.toContain('p3-guard-token');
  });
});
