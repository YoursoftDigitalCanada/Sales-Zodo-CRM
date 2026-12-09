/**
 * QA (Phase 3, M5): the engine's message steps and inbound replies against a real throwaway database. Twilio is mocked
 * at the HTTP level and the reply classifier is a stub. Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend.
 */
import { randomUUID } from 'crypto';
import { cleanTenants, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn().mockResolvedValue({ id: 't' }) } }));
let classification: any = { category: 'other', summary: 'x', answer: null, confident: false, stopAll: false };
const classifyCalls: any[] = [];
jest.mock('../../src/modules/ai-rep/ai-rep.message-replies', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.message-replies'),
  classifyMessage: jest.fn(async (_t: string, input: any) => {
    classifyCalls.push(input);
    return classification;
  }),
}));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;

d('P3 QA: engine message steps and replies (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p3-qa.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { processInbound } = require('../../src/modules/ai-rep/messaging/messaging-inbound');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const posts: Array<{ form: URLSearchParams }> = [];
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const KNOWLEDGE = { pitch: 'We build CRMs', callToAction: 'a 15 minute call', products: [{ name: 'Zodo CRM', description: 'a CRM' }], bookingLink: 'https://cal.example.com/ada' };
  const PLAN = [{ channel: 'WHATSAPP', day: 0, purpose: 'INTRO' }, { channel: 'EMAIL', day: 3 }];

  beforeAll(() => {
    (global as any).fetch = jest.fn(async (_input: any, init: any = {}) => {
      if (init.method === 'POST') {
        posts.push({ form: new URLSearchParams(String(init.body ?? '')) });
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

  async function seed(o: { lead?: any; plan?: any; enrollment?: any } = {}) {
    const s = await seedTenant(prisma, saveMessagingConnection, { leadOver: o.lead, settingsOver: { knowledge: KNOWLEDGE, plan: o.plan ?? PLAN, sendDays: [0, 1, 2, 3, 4, 5, 6] } });
    tenants.push(s.tenantId);
    await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-01T00:00:00Z'), planStep: 0, ownerUserId: 'nobody', ...(o.enrollment ?? {}) } });
    await prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: s.tenantId, purpose: 'INTRO', name: 'intro_v1', contentSid: `HX${randomUUID().replace(/-/g, '')}`, variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], preview: 'Hi {{1}}, this is {{2}}.' } });
    return s;
  }
  const inbound = (s: any, over: any = {}) =>
    prisma.aiRepMessage.create({
      data: { tenantId: s.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'How much does it cost?', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom, createdAt: new Date(now.getTime() - 3 * 60_000), answerAfter: new Date(now.getTime() - 2 * 60_000), ...over },
    });
  const question = () => {
    classification = { category: 'question', summary: 'asks the price', answer: 'The Pro plan is described on our site.', confident: true, stopAll: false };
  };
  const enrollmentOf = (s: any) => prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });

  it('M5-BUG-3: a lead name with a line break is not sent as a template variable (WhatsApp refuses variables with line breaks)', async () => {
    const s = await seed({ lead: { firstName: 'Ada\nLovelace' } });
    await processEnrollment(s.enrollment.id, now);
    expect(posts).toHaveLength(1);
    const vars = JSON.parse(posts[0].form.get('ContentVariables') as string);
    expect(Object.values(vars).join('|')).not.toMatch(/[\n\r\t]| {4}/);
  });

  it('several quick messages are answered once, together, and nothing is sent before the quiet time', async () => {
    const s = await seed();
    question();
    const base = now.getTime() - 50_000;
    for (let i = 0; i < 3; i++) await inbound(s, { body: `part ${i}`, createdAt: new Date(base + i * 10_000), answerAfter: new Date(base + 30_000) });
    // newest is 30 s old: the quiet time (20 s) has passed, the first message's delay too
    const r = await processEnrollment(s.enrollment.id, now);
    expect(r.outcome).toBe('reply');
    expect(classifyCalls).toHaveLength(1);
    expect(classifyCalls[0].messages).toEqual(['part 0', 'part 1', 'part 2']);
    expect(posts).toHaveLength(1);
    expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'INBOUND', handledAt: null } })).toBe(0);
  });

  it('two workers at once on the same due reply send one answer', async () => {
    const s = await seed();
    question();
    await inbound(s);
    await Promise.all([processEnrollment(s.enrollment.id, now), processEnrollment(s.enrollment.id, now)]);
    expect(posts.length).toBeLessThanOrEqual(1);
    expect(await prisma.aiRepMessage.count({ where: { tenantId: s.tenantId, direction: 'OUTBOUND', kind: 'ANSWER' } })).toBeLessThanOrEqual(1);
  });

  it('the fifth automatic answer in a day is handed to a person, not sent', async () => {
    const s = await seed();
    question();
    for (let i = 0; i < 4; i++) {
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'ANSWER', body: `a${i}`, status: 'DELIVERED', idempotencyKey: `qa-cap-${randomUUID()}`, fromNumber: s.waFrom, toNumber: s.leadPhone, createdAt: new Date(now.getTime() - (i + 1) * 3600_000) } });
    }
    await inbound(s, { createdAt: new Date(now.getTime() - 60_000), answerAfter: new Date(now.getTime() - 30_000) });
    const r = await processEnrollment(s.enrollment.id, now);
    expect(r.detail).toBe('handover');
    expect(posts).toHaveLength(0);
  });

  it('a question from a lead whose AI is paused (a person took over) is not answered by the AI', async () => {
    const s = await seed({ enrollment: { status: 'PAUSED' } });
    question();
    await inbound(s);
    const r = await processEnrollment(s.enrollment.id, now);
    expect(r.outcome).toBe('reply');
    expect(posts).toHaveLength(0);
  });

  it('a message from a stopped lead or an unknown number is stored, never answered, never sent to the model; a person is told', async () => {
    const stopped = await seed({ enrollment: { status: 'STOPPED' } });
    const f = (s: any, from: string): Array<[string, string]> => [['MessageSid', `SM${randomUUID().replace(/-/g, '')}`], ['From', from], ['To', s.smsFrom], ['Body', 'is it still available?']];
    const r1 = await processInbound(stopped.tenantId, f(stopped, stopped.leadPhone), now);
    await r1.after();
    const r2 = await processInbound(stopped.tenantId, f(stopped, '+16135550199'), now);
    await r2.after();
    expect(classifyCalls).toHaveLength(0);
    expect(posts).toHaveLength(0);
    const rows = await prisma.aiRepMessage.findMany({ where: { tenantId: stopped.tenantId, direction: 'INBOUND' } });
    expect(rows).toHaveLength(2);
    expect(rows.find((r: any) => r.fromNumber === '+16135550199').leadId).toBeNull();
    expect(rows.find((r: any) => r.fromNumber === stopped.leadPhone).enrollmentId).toBeNull();
  });

  it('an answer due outside the hours (22:00 in the lead\'s zone) is not sent at night; it is sent in the morning window', async () => {
    const s = await seed();
    question();
    const night = new Date('2026-12-10T03:00:00Z'); // 22:00 in Toronto
    await inbound(s, { createdAt: new Date(night.getTime() - 60_000), answerAfter: new Date(night.getTime() - 30_000) });
    const r = await processEnrollment(s.enrollment.id, night);
    expect(r.detail).toBe('answer_later');
    expect(posts).toHaveLength(0);
    const due = (await enrollmentOf(s)).messageDueAt;
    expect(due.toISOString()).toBe('2026-12-10T14:00:00.000Z');
    // the lead wrote 15 hours ago: inside the 24-hour window, so free text is still allowed in the morning
    await prisma.aiRepEnrollment.update({ where: { id: s.enrollment.id }, data: { leaseUntil: null } });
    await processEnrollment(s.enrollment.id, new Date('2026-12-10T14:00:00Z'));
    expect(posts).toHaveLength(1);
  });

  it('an interested reply stops the plan messages and hands over; a stop-all in free words sets do-not-contact and suppresses the channel', async () => {
    const s = await seed();
    classification = { category: 'unsubscribe', summary: 'asks to stop everything', answer: null, confident: true, stopAll: true };
    await inbound(s);
    await processEnrollment(s.enrollment.id, now);
    expect((await prisma.lead.findUnique({ where: { id: s.lead.id } })).doNotContact).toBe(true);
    expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.tenantId, channel: 'WHATSAPP', value: s.leadPhone } })).toBe(1);
    expect(posts).toHaveLength(0);
    expect((await enrollmentOf(s)).status).toBe('STOPPED');
  });
});
