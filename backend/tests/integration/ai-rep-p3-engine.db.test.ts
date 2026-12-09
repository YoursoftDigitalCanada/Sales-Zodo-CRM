/**
 * AI Sales Rep Phase 3 M5: message steps in the plan and the lead's WhatsApp / SMS replies, through the real engine
 * against a real database. Twilio is mocked at the HTTP level and the reply classifier is a stub. Runs only when
 * AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
let classification: any = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
const classifyCalls: any[] = [];
jest.mock('../../src/modules/ai-rep/ai-rep.message-replies', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.message-replies'),
  classifyMessage: jest.fn(async (_t: string, input: any) => {
    classifyCalls.push(input);
    return classification;
  }),
}));

const d = dbEnabled() ? describe : describe.skip;

d('engine: WhatsApp and SMS steps and replies (M5)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-qa.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { runMessageWakeups } = require('../../src/modules/ai-rep/ai-rep.worker');
  const { planSchema, DEFAULT_MESSAGING_PLAN } = require('../../src/modules/ai-rep/ai-rep.plan');
  const { readyAt } = require('../../src/modules/ai-rep/ai-rep.message-engine');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const posts: Array<{ url: string; form: URLSearchParams; key: string }> = [];
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const KNOWLEDGE = { pitch: 'We build CRMs', callToAction: 'a 15 minute call', products: [{ name: 'Zodo CRM', description: 'a CRM' }], bookingLink: 'https://cal.example.com/ada' };
  const PLAN = [
    { channel: 'WHATSAPP', day: 0, purpose: 'INTRO' },
    { channel: 'EMAIL', day: 3 },
  ];

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      if (init.method === 'POST') {
        const form = new URLSearchParams(String(init.body ?? ''));
        posts.push({ url: String(input), form, key: init.headers?.['I-Twilio-Idempotency-Token'] });
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      return new Response('{}', { status: 200 });
    });
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    posts.length = 0;
    classifyCalls.length = 0;
    classification = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
  });

  async function seed(o: { plan?: any; settings?: any; lead?: any; template?: boolean; connection?: boolean } = {}) {
    const s = await seedTenant(prisma, saveMessagingConnection, { connection: o.connection, leadOver: o.lead, settingsOver: { knowledge: KNOWLEDGE, plan: o.plan ?? PLAN, sendDays: [0, 1, 2, 3, 4, 5, 6], ...(o.settings ?? {}) } });
    tenants.push(s.tenantId);
    await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody' } });
    if (o.template !== false) {
      await prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: s.tenantId, purpose: 'INTRO', name: 'intro_v1', contentSid: `HX${randomUUID().replace(/-/g, '')}`, variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], preview: 'Hi {{1}}, this is {{2}}.' } });
    }
    return s;
  }
  const run = (s: any, at = now) => processEnrollment(s.enrollment.id, at);
  const enrollmentOf = (s: any) => prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
  const events = async (s: any, type: string) => prisma.aiRepEvent.findMany({ where: { tenantId: s.tenantId, type } });
  const inbound = (s: any, over: any = {}) =>
    prisma.aiRepMessage.create({
      data: { tenantId: s.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'How much does it cost?', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom, createdAt: new Date(now.getTime() - 3 * 60_000), answerAfter: new Date(now.getTime() - 2 * 60_000), ...over },
    });

  describe('the plan', () => {
    it('the default messaging plan is valid; a message step needs a purpose; an email step cannot have one', () => {
      expect(planSchema.safeParse(DEFAULT_MESSAGING_PLAN).success).toBe(true);
      expect(planSchema.safeParse([{ channel: 'EMAIL', day: 0 }, { channel: 'WHATSAPP', day: 1 }]).success).toBe(false);
      expect(planSchema.safeParse([{ channel: 'EMAIL', day: 0, purpose: 'INTRO' }]).success).toBe(false);
      expect(planSchema.safeParse([{ channel: 'EMAIL', day: 0 }, { channel: 'SMS', day: 1, purpose: 'NOPE' }]).success).toBe(false);
      expect(planSchema.safeParse([{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1, onlyIf: 'LAST_CALL_UNANSWERED' }]).success).toBe(false);
    });
  });

  describe('a message step', () => {
    it('sends the approved template with the facts filled in, saves the step, and logs it', async () => {
      const s = await seed();
      const r = await run(s);
      expect(r.outcome).toBe('sent');
      expect(posts).toHaveLength(1);
      expect(posts[0].form.get('ContentSid')).toMatch(/^HX/);
      expect(JSON.parse(posts[0].form.get('ContentVariables') as string)).toEqual({ '1': 'Ada', '2': expect.any(String) });
      const e = await enrollmentOf(s);
      expect(e).toMatchObject({ planStep: 1, nextActionType: 'EMAIL', lastActionAt: now });
      expect(e.nextActionAt.getTime()).toBe(now.getTime() + 3 * 86_400_000);
      expect(await events(s, 'MESSAGE_SENT')).toHaveLength(1);
      const row = await prisma.aiRepMessage.findFirst({ where: { tenantId: s.tenantId, direction: 'OUTBOUND' } });
      expect(row).toMatchObject({ kind: 'PLAN', channel: 'WHATSAPP', enrollmentId: s.enrollment.id });
      expect(row.body).toMatch(/^Hi Ada, this is /);
      expect(await prisma.lead.findUnique({ where: { id: s.lead.id }, select: { status: true } })).toEqual({ status: 'CONTACTED' });
    });
    it('the same step run twice sends once', async () => {
      const s = await seed();
      await run(s);
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { planStep: 0, nextActionAt: new Date(0), leaseUntil: null } });
      await run(s);
      expect(posts).toHaveLength(1);
    });
    it('falls back to SMS (with the opt-out line) when there is no template', async () => {
      const s = await seed({ template: false });
      expect((await run(s)).outcome).toBe('sent');
      expect(posts).toHaveLength(1);
      expect(posts[0].form.get('Body')).toMatch(/Reply STOP to opt out\.$/);
      expect(posts[0].form.get('Body')).toContain('https://cal.example.com/ada');
      expect(posts[0].form.get('Body')!.length).toBeLessThanOrEqual(300);
    });
    it('an SMS-only step never goes by WhatsApp', async () => {
      const s = await seed({ plan: [{ channel: 'SMS', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }] });
      await run(s);
      expect(posts[0].form.get('From')).toBe(s.smsFrom);
      expect(posts[0].form.get('ContentSid')).toBeNull();
    });
    it('is skipped with a reason, and the plan moves on, when messaging is off or there is no consent', async () => {
      const off = await seed({ settings: { smsEnabled: false, whatsappEnabled: false } });
      expect((await run(off)).outcome).toBe('skipped');
      expect((await enrollmentOf(off)).planStep).toBe(1);
      const ev = (await events(off, 'SKIPPED'))[0];
      expect(ev.summary).toMatch(/switched off/);
      const noConsent = await seed({ lead: { smsConsent: false, whatsappConsent: false } });
      expect((await run(noConsent)).outcome).toBe('skipped');
      expect((await events(noConsent, 'SKIPPED'))[0].summary).toMatch(/consent/);
      expect(posts).toHaveLength(0);
    });
    it('outside the hours it waits for the window and sends nothing', async () => {
      const s = await seed();
      const r = await run(s, new Date('2026-12-10T03:00:00Z')); // 22:00 in Toronto
      expect(r.outcome).toBe('retry_later');
      expect(posts).toHaveLength(0);
      expect((await enrollmentOf(s)).planStep).toBe(0);
      expect((await enrollmentOf(s)).nextActionAt.toISOString()).toBe('2026-12-10T14:00:00.000Z');
    });
    it('a paused channel waits and comes back; it is not a skip', async () => {
      const s = await seed({ template: false });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 3 } });
      expect((await run(s)).outcome).toBe('retry_later');
      expect((await enrollmentOf(s)).planStep).toBe(0);
    });
    it('"only if the last call was not answered": skipped after an answered call or no call, sent after a missed one', async () => {
      const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'WHATSAPP', day: 1, purpose: 'MISSED_CALL', onlyIf: 'LAST_CALL_UNANSWERED' }];
      const missedTemplate = (t: string) => prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: t, purpose: 'MISSED_CALL', name: 'missed', contentSid: `HX${randomUUID().replace(/-/g, '')}`, variables: ['LEAD_FIRST_NAME'] } });
      const call = (s: any, status: string) => prisma.aiRepCall.create({ data: { tenantId: s.tenantId, enrollmentId: s.enrollment.id, leadId: s.lead.id, attempt: 1, status, toNumber: s.leadPhone, idempotencyKey: randomUUID(), startedAt: new Date('2026-12-08T15:00:00Z'), endedAt: new Date('2026-12-08T15:01:00Z'), resultHandledAt: new Date('2026-12-08T15:02:00Z') } as any });
      const at = async (s: any) => prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { planStep: 1, step: 1 } });

      const none = await seed({ plan, template: false });
      await missedTemplate(none.tenantId);
      await at(none);
      expect((await run(none)).outcome).toBe('skipped');
      const answered = await seed({ plan, template: false });
      await missedTemplate(answered.tenantId);
      await at(answered);
      await call(answered, 'COMPLETED');
      expect((await run(answered)).outcome).toBe('skipped');
      expect(posts).toHaveLength(0);
      const missed = await seed({ plan, template: false });
      await missedTemplate(missed.tenantId);
      await at(missed);
      await call(missed, 'NO_ANSWER');
      expect((await run(missed)).outcome).toBe('sent');
      expect(posts).toHaveLength(1);
    });
    it('a lead with no email and no calls is still worked when the plan has message steps and messaging is on', async () => {
      const s = await seed({ lead: { email: null } });
      expect((await run(s)).outcome).toBe('sent');
    });
    it('messaging off for the tenant: a plan without message steps behaves as before (an email lead with no plan changes nothing)', async () => {
      const s = await seed({ plan: null, settings: { smsEnabled: false, whatsappEnabled: false, enabled: false } });
      expect((await run(s)).outcome).toBe('disabled');
      expect(posts).toHaveLength(0);
    });
  });

  describe('replies from the lead', () => {
    it('waits for the batching time: nothing is composed or sent before it, and the wake-up time is stored', async () => {
      const s = await seed();
      await inbound(s, { createdAt: new Date(now.getTime() - 5_000), answerAfter: new Date(now.getTime() + 60_000) });
      const r = await run(s);
      expect(r).toMatchObject({ outcome: 'waiting', detail: 'batching' });
      expect(classifyCalls).toHaveLength(0);
      expect(posts).toHaveLength(0);
      expect((await enrollmentOf(s)).messageDueAt).toBeTruthy();
    });
    it('ready time: quiet for 20 seconds, never before the random delay, never later than 2 minutes after the first message', () => {
      const t0 = new Date('2026-12-09T15:00:00Z');
      const at = (s: number) => new Date(t0.getTime() + s * 1000);
      expect(readyAt({ createdAt: t0, answerAfter: at(45) }, { createdAt: t0 })).toEqual(at(45));
      expect(readyAt({ createdAt: t0, answerAfter: at(45) }, { createdAt: at(40) })).toEqual(at(60));
      expect(readyAt({ createdAt: t0, answerAfter: at(45) }, { createdAt: at(110) })).toEqual(at(120));
      expect(readyAt({ createdAt: t0, answerAfter: null }, { createdAt: t0 })).toEqual(at(20));
    });
    it('a question it can answer is answered in the same channel, once, and the plan is paused for two working days', async () => {
      const s = await seed();
      const m = await inbound(s);
      classification = { category: 'question', summary: 'asked the price', answer: 'Plans start at a low monthly price.', confident: true, stopAll: false };
      const r = await run(s);
      expect(r).toMatchObject({ outcome: 'reply', detail: 'auto_replied' });
      expect(posts).toHaveLength(1);
      expect(posts[0].form.get('Body')).toBe('Plans start at a low monthly price.');
      expect(posts[0].form.get('From')).toBe(`whatsapp:${s.waFrom}`);
      expect(posts[0].key).toBe(`${s.enrollment.id}:answer:${m.id}`);
      const e = await enrollmentOf(s);
      expect(e.messageDueAt).toBeNull();
      expect(e.nextActionAt.getTime()).toBeGreaterThan(now.getTime() + 86_400_000);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).handledAt).toBeTruthy();
      expect(await events(s, 'AUTO_REPLIED')).toHaveLength(1);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, kind: 'ANSWER' } })).toBe(1);
      // the same message looked at again (a crashed run) never produces a second answer
      await prisma.aiRepMessage.update({ where: { id: m.id }, data: { handledAt: null } });
      await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null } });
      await run(s);
      expect(posts).toHaveLength(1);
    });
    it('several messages in a row are read together and answered once', async () => {
      const s = await seed();
      await inbound(s, { body: 'Hi', createdAt: new Date(now.getTime() - 100_000), answerAfter: new Date(now.getTime() - 60_000) });
      await inbound(s, { body: 'what is the price?', createdAt: new Date(now.getTime() - 60_000), answerAfter: new Date(now.getTime() - 50_000) });
      classification = { category: 'question', summary: 'price', answer: 'Here is the price.', confident: true, stopAll: false };
      await run(s);
      expect(classifyCalls).toHaveLength(1);
      expect(classifyCalls[0].messages).toEqual(['Hi', 'what is the price?']);
      expect(posts).toHaveLength(1);
    });
    it('an answer that is not sure, or has no text, goes to a person with a notice and nothing is sent', async () => {
      const s = await seed();
      await inbound(s);
      classification = { category: 'question', summary: 'asked about a refund policy', answer: null, confident: false, stopAll: false };
      const r = await run(s);
      expect(r).toMatchObject({ outcome: 'reply', detail: 'handover' });
      expect(posts).toHaveLength(0);
      expect((await enrollmentOf(s)).status).toBe('WAITING_HUMAN');
      expect((await events(s, 'HANDOVER'))[0].summary).toMatch(/could not answer for sure/);
    });
    it('interested or wants a meeting: the lead is hot, a person is told, a task is made, nothing is sent', async () => {
      const s = await seed();
      await inbound(s, { body: 'yes call me' });
      classification = { category: 'meeting_request', summary: 'wants a call', answer: null, confident: true, stopAll: false };
      await run(s);
      expect(posts).toHaveLength(0);
      expect((await enrollmentOf(s))).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
      expect(await prisma.lead.findUnique({ where: { id: s.lead.id }, select: { temperature: true } })).toEqual({ temperature: 'HOT' });
    });
    it('a refusal in free words: that channel\'s number is never messaged again, no answer is sent, other channels go on', async () => {
      const s = await seed();
      await inbound(s, { body: 'please do not message me here' });
      classification = { category: 'unsubscribe', summary: 'wants no messages', answer: 'Sure!', confident: true, stopAll: false };
      const r = await run(s);
      expect(r.detail).toBe('unsubscribe');
      expect(posts).toHaveLength(0);
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: s.tenantId }, select: { channel: true, value: true, reason: true } })).toEqual([{ channel: 'WHATSAPP', value: s.leadPhone, reason: 'OPT_OUT' }]);
      expect((await enrollmentOf(s)).status).toBe('ACTIVE');
      expect((await events(s, 'OPT_OUT'))).toHaveLength(1);
    });
    it('a refusal that asks to stop ALL contact marks the lead do-not-contact and stops the plan', async () => {
      const s = await seed();
      await inbound(s, { body: 'stop contacting me everywhere' });
      classification = { category: 'unsubscribe', summary: 'stop all', answer: null, confident: true, stopAll: true };
      await run(s);
      expect(await prisma.lead.findUnique({ where: { id: s.lead.id }, select: { doNotContact: true } })).toEqual({ doNotContact: true });
      expect(await enrollmentOf(s)).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
    });
    it('not interested stops the plan; out of office moves it; neither sends anything', async () => {
      const a = await seed();
      await inbound(a);
      classification = { category: 'not_interested', summary: 'no thanks', answer: null, confident: true, stopAll: false };
      await run(a);
      expect(await enrollmentOf(a)).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
      const b = await seed();
      await inbound(b);
      classification = { category: 'out_of_office', summary: 'away', answer: null, confident: true, stopAll: false };
      await run(b);
      expect((await enrollmentOf(b)).nextActionAt.getTime()).toBeGreaterThan(now.getTime() + 2 * 86_400_000);
      expect(posts).toHaveLength(0);
    });
    it('at most 4 automatic answers in a day: the next question goes to a person', async () => {
      const s = await seed();
      for (let i = 0; i < 4; i++) {
        await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'ANSWER', body: 'a', status: 'SENT', providerSid: `SM${randomUUID().replace(/-/g, '')}`, fromNumber: s.waFrom, toNumber: s.leadPhone, createdAt: new Date(now.getTime() - (i + 1) * 3600_000) } });
      }
      await inbound(s);
      classification = { category: 'question', summary: 'q', answer: 'A fifth answer.', confident: true, stopAll: false };
      const r = await run(s);
      expect(r.detail).toBe('handover');
      expect(posts).toHaveLength(0);
      expect((await events(s, 'HANDOVER'))[0].summary).toMatch(/at most 4 a day/);
    });
    it('a free-form WhatsApp answer outside the 24-hour window is refused by the guard: a person takes over', async () => {
      const s = await seed();
      await inbound(s, { createdAt: new Date(now.getTime() - 26 * 3600_000), answerAfter: new Date(now.getTime() - 26 * 3600_000 + 60_000) });
      classification = { category: 'question', summary: 'q', answer: 'Late answer.', confident: true, stopAll: false };
      expect((await run(s)).detail).toBe('handover');
      expect(posts).toHaveLength(0);
    });
    it('an answer at night waits for the morning (the messages stay unhandled), and a person takes it if that is too far away', async () => {
      const s = await seed();
      const night = new Date('2026-12-10T03:00:00Z'); // 22:00 Toronto
      const m = await inbound(s, { createdAt: new Date(night.getTime() - 180_000), answerAfter: new Date(night.getTime() - 120_000) });
      classification = { category: 'question', summary: 'q', answer: 'An answer.', confident: true, stopAll: false };
      const r = await run(s, night);
      expect(r).toMatchObject({ outcome: 'waiting', detail: 'answer_later' });
      expect(posts).toHaveLength(0);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).handledAt).toBeNull();
      expect((await enrollmentOf(s)).messageDueAt.toISOString()).toBe('2026-12-10T14:00:00.000Z');
    });
    it('a lead already marked do-not-contact is never answered', async () => {
      const s = await seed({ lead: { doNotContact: true } });
      await inbound(s);
      classification = { category: 'question', summary: 'q', answer: 'x', confident: true, stopAll: false };
      expect((await run(s)).outcome).toBe('stopped');
      expect(posts).toHaveLength(0);
      expect(classifyCalls).toHaveLength(0);
    });
    it('another lead\'s or tenant\'s messages are never read', async () => {
      const a = await seed();
      const b = await seed();
      await inbound(b);
      classification = { category: 'question', summary: 'q', answer: 'x', confident: true, stopAll: false };
      await run(a);
      expect(classifyCalls).toHaveLength(0);
      expect(posts.every((p) => p.key.startsWith(a.enrollment.id))).toBe(true); // only a's own plan message
    });
    it('tenants with messaging off never read message rows', async () => {
      const s = await seed({ settings: { smsEnabled: false, whatsappEnabled: false } });
      await inbound(s);
      await run(s);
      expect(classifyCalls).toHaveLength(0);
    });
  });

  describe('the worker wakes an enrollment when its answer is due', () => {
    it('picks rows whose wake-up time has come, with a free lease, and not the others', async () => {
      const due = await seed();
      const later = await seed();
      await inbound(due);
      classification = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
      await prisma.aiRepEnrollment.update({ where: { id: due.enrollment.id }, data: { messageDueAt: new Date(now.getTime() - 1000), nextActionAt: new Date(now.getTime() + 86_400_000) } });
      await prisma.aiRepEnrollment.update({ where: { id: later.enrollment.id }, data: { messageDueAt: new Date(now.getTime() + 60_000), nextActionAt: new Date(now.getTime() + 86_400_000) } });
      await runMessageWakeups(now);
      expect(classifyCalls).toHaveLength(1);
      expect((await enrollmentOf(due)).status).toBe('WAITING_HUMAN');
      expect((await enrollmentOf(later)).status).toBe('ACTIVE');
    });
  });
});
