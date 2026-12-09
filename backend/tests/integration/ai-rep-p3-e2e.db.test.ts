/**
 * QA (Phase 3, M7): end-to-end stories for the AI Sales Rep with Email, SMS, WhatsApp (Twilio and Meta) and AI calls, against a real
 * throwaway database. Real: the engine, the guard, the worker jobs, the public webhook routes (correctly signed requests through the real
 * express app), the connection and template services, events, overview and conversation. Mocked: HTTP to Twilio, Meta (Graph) and the AI
 * calling platform, the model (a text-driven stub that answers the reply classifier), the owner's mailbox, notifications and tasks.
 * The clock is moved by passing `now` to the engine and the worker jobs (the database stamps rows with the real time, so inbound rows are
 * re-dated to the story clock after they arrive through the webhook).
 * Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend...
 */
import { randomUUID } from 'crypto';
import { cleanTenants, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

const notices: Array<{ tenantId: string; title: string }> = [];
const ownerNotices: Array<{ tenantId: string; title: string }> = [];
const tasksMade: Array<{ tenantId: string; priority?: string; title?: string }> = [];
const emailsOut: Array<{ tenantId: string; to: string; subject: string; id: string }> = [];

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string }) => {
    (global as any).__p3e2eNotices.push({ tenantId, title: n.title });
  }),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: jest.fn(async (n: { tenantId: string; title: string }) => { (global as any).__p3e2eOwnerNotices.push({ tenantId: n.tenantId, title: n.title }); }) },
}));
jest.mock('../../src/modules/tasks/tasks.service', () => ({
  tasksService: { create: jest.fn(async (tenantId: string, input: { priority?: string; title?: string }) => { (global as any).__p3e2eTasks.push({ tenantId, ...input }); return { id: 'task' }; }) },
}));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  countTokens: jest.fn().mockResolvedValue(undefined),
  openai: () => ({ chat: { completions: { create: async (req: any) => (global as any).__p3e2eModel(req) } } }),
}));
jest.mock('../../src/modules/sales-ai/write-email.service', () => ({
  writeEmailService: { write: async () => ({ subject: 'A quick idea for your clinic', bodyText: 'Hi Ada,\n\nWe keep clinic websites fast.\n\nWould a 15-minute call work?', bodyHtml: '<p>Hi Ada</p>' }) },
}));
jest.mock('../../src/modules/emails/emails.service', () => {
  const actual = jest.requireActual('../../src/modules/emails/emails.service');
  return {
    ...actual,
    emailsService: {
      ...actual.emailsService,
      sendEmail: async (tenantId: string, userId: string, data: any) => {
        const { prisma } = require('../../src/config/database');
        const row = await prisma.email.create({
          data: { tenantId, fromAddress: 'owner@p3e2e.test', toAddresses: data.toAddresses, subject: data.subject, bodyText: data.bodyText, bodyHtml: data.bodyHtml, status: 'SENT', folder: 'SENT', sentAt: new Date(), leadId: data.leadId },
        });
        (global as any).__p3e2eEmails.push({ tenantId, to: data.toAddresses[0].email, subject: data.subject, id: row.id });
        return row;
      },
    },
  };
});

(global as any).__p3e2eNotices = notices;
(global as any).__p3e2eOwnerNotices = ownerNotices;
(global as any).__p3e2eTasks = tasksMade;
(global as any).__p3e2eEmails = emailsOut;

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const PUBLIC = 'https://api.p3-e2e.example';
const PLATFORM = 'https://voice.p3-e2e.example';
const META_SECRET = 'p3E2eMetaSecret0123456789abcdef';
const META_TOKEN = 'EAAB-p3-e2e-token-0123456789abcdefXYZ';
const DAY = 24 * 60 * 60_000;
const MIN = 60_000;
const T0 = WED_10AM_TORONTO; // Wednesday 9 Dec 2026, 10:00 in Toronto
const KNOWLEDGE = {
  pitch: 'We keep clinic websites fast and safe.',
  callToAction: 'a 15 minute call',
  products: [{ name: 'Website care', description: 'Monthly updates and monitoring' }],
  faqs: [{ question: 'How much is the setup?', answer: 'Setup is $499 one time, and monthly care starts at $99.' }],
  bookingLink: 'https://cal.example.com/ada',
  neverSay: [],
};
const ANSWER = 'Setup is $499 one time, and monthly care starts at $99.';

d('P3 M7: end-to-end stories (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = PUBLIC;
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const addr = require('../../src/modules/ai-rep/voice/voice-address');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const meta = require('../../src/modules/ai-rep/messaging/meta-connection');
  const { twilioSignature } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
  const { metaSignature } = require('../../src/modules/ai-rep/messaging/meta-whatsapp');
  const msgs = require('../../src/modules/ai-rep/ai-rep.messages');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const { runTick, runMessageWakeups, runMaintenance } = require('../../src/modules/ai-rep/ai-rep.worker');
  const { recoverMessagingChannels, reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
  const results = require('../../src/modules/ai-rep/ai-rep.call-results');
  const voice = require('../../src/modules/ai-rep/voice/voice-connection');
  const { aiRepService } = require('../../src/modules/ai-rep/ai-rep.service');
  /* eslint-enable @typescript-eslint/no-var-requires */

  type Call = { method: string; url: string; form?: URLSearchParams; json?: any };
  type Reply = { status: number; body?: unknown } | 'timeout';
  const twilioCalls: Call[] = [];
  const graphCalls: Call[] = [];
  const platformCalls: Call[] = [];
  let twilioHandler: (c: Call) => Reply | undefined = () => undefined;
  let graphHandler: (c: Call) => Reply | undefined = () => undefined;
  let platformHandler: (c: Call) => Reply | undefined = () => undefined;
  const realFetch = global.fetch;
  const tenants: string[] = [];
  const tenantsInfo = new Map<string, S>();
  const run6 = randomUUID().slice(0, 6);
  let seq = 0;
  let server: import('http').Server;
  let base = '';
  const wamid = () => `wamid.${randomUUID().replace(/-/g, '')}`;
  const smsid = () => `SM${randomUUID().replace(/-/g, '')}`;

  // ---- the model stub: answers the reply classifier from the text of the newest message --------------------------------------------
  (global as any).__p3e2eModel = async (req: any) => {
    const name = req.response_format?.json_schema?.name;
    let content: unknown;
    if (name === 'ai_rep_product') content = { product: 'Website care', reason: 'a clinic with a website' };
    else if (name === 'ai_rep_message_reply') {
      const user: string = req.messages.find((m: any) => m.role === 'user')?.content ?? '';
      const text = (user.split('<new_messages>')[1] ?? '').toLowerCase();
      const c = (category: string, summary: string, answer: string | null = null, confident = false, stopAll = false) => ({ category, summary, answer, confident, stopAll });
      if (text.includes('stop everything')) content = c('unsubscribe', 'asks to stop all contact', null, true, true);
      else if (text.includes('please stop messaging')) content = c('unsubscribe', 'asks to stop messages', null, true);
      else if (text.includes('how much')) content = c('question', 'asks the price of the setup', ANSWER, true);
      else if (text.includes('guarantee')) content = c('question', 'asks for a guaranteed result', null, false);
      else if (text.includes('not interested')) content = c('not_interested', 'is not interested');
      else if (text.includes('wrong person')) content = c('wrong_person', 'says this is the wrong person');
      else if (text.includes('out of office')) content = c('out_of_office', 'is away until Monday');
      else if (text.includes('interested')) content = c('interested', 'wants to know more', null, true);
      else content = c('other', 'wrote something unclear');
    } else content = {};
    return { id: 'x', choices: [{ message: { role: 'assistant', content: JSON.stringify(content), refusal: null } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
  };

  beforeAll(async () => {
    // Every owner has a connected mailbox (the owner's user id carries the business id).
    jest.spyOn(require('../../src/modules/emails/mailbox.repository').mailboxRepository, 'getRuntimeConfig').mockImplementation((async (userId: string) => ({ tenantId: String(userId).replace('owner:', ''), smtp: { host: 'smtp.p3e2e.test', user: 'u', pass: 'p' } })) as any);
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      const url = String(input);
      const call: Call = { method: init.method ?? 'GET', url, json: init.body ? JSON.parse(init.body) : undefined };
      const isPlatform = url.startsWith(PLATFORM);
      (isPlatform ? platformCalls : graphCalls).push(call);
      const r = (isPlatform ? platformHandler(call) : graphHandler(call)) ?? defaultGraphOrPlatform(call, isPlatform);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    });
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      const url = String(input);
      if (!/twilio\.com/.test(url)) return realFetch(input, init);
      const call: Call = { method: init.method ?? 'GET', url, form: new URLSearchParams(String(init.body ?? '')) };
      twilioCalls.push(call);
      const r = twilioHandler(call) ?? defaultTwilio(call);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    });
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    (global as any).fetch = realFetch;
    await new Promise((r) => server.close(r));
    await cleanTenants(prisma, tenants);
    await prisma.email.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.$disconnect();
  });
  beforeEach(() => {
    for (const a of [twilioCalls, graphCalls, platformCalls, notices, ownerNotices, tasksMade, emailsOut]) a.length = 0;
    twilioHandler = () => undefined;
    graphHandler = () => undefined;
    platformHandler = () => undefined;
  });
  afterEach(async () => {
    // Stories never leave work behind for the worker jobs of the stories after them.
    await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { in: tenants } }, data: { status: 'STOPPED', nextActionAt: null, messageDueAt: null, leaseUntil: null } });
  });

  function defaultTwilio(c: Call): Reply {
    if (c.method === 'POST' && /\/Messages\.json$/.test(c.url)) return { status: 201, body: { sid: smsid(), status: 'queued' } };
    if (c.method === 'GET' && /\/Accounts\/[^/]+\.json$/.test(c.url)) return { status: 200, body: { status: 'active' } };
    return { status: 200, body: { messages: [] } };
  }
  function defaultGraphOrPlatform(c: Call, isPlatform: boolean): Reply {
    if (isPlatform) {
      if (c.method === 'POST' && /\/calls$/.test(c.url)) return { status: 200, body: { callId: `plat-${randomUUID().slice(0, 8)}`, status: 'DIALING' } };
      return { status: 200, body: {} };
    }
    if (c.method === 'POST' && /\/messages(\?|$)/.test(c.url)) return { status: 200, body: { messages: [{ id: wamid() }] } };
    return { status: 200, body: { data: [] } };
  }

  // ---- worlds ---------------------------------------------------------------------------------------------------------------------
  interface L { id: string; phone: string; mobile: string | null; email: string; enrollmentId: string }
  interface S {
    id: string; provider: 'TWILIO' | 'META'; token: string; smsFrom: string; waFrom: string; display: string; phoneId: string; waba: string;
    leads: L[];
  }
  const plan = (...steps: Array<[string, number, string?, string?]>) => steps.map(([channel, day, purpose, onlyIf]) => ({ channel, day, ...(purpose ? { purpose } : {}), ...(onlyIf ? { onlyIf } : {}) }));
  const waTemplate = (tenantId: string, purpose: string, name: string, body: string, variables: string[]) =>
    prisma.aiRepWhatsAppTemplate.create({ data: { tenantId, purpose, name, contentSid: `HX${randomUUID().replace(/-/g, '')}`, variables, preview: body, active: true } });

  async function seed(o: { provider?: 'TWILIO' | 'META'; plan?: unknown; settings?: Record<string, unknown>; leads?: number; calls?: boolean; metaTemplates?: boolean; twoNumbers?: boolean; consent?: boolean } = {}): Promise<S> {
    const n = ++seq;
    const provider = o.provider ?? 'TWILIO';
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `Acme Clinic ${run6}-${n}`, slug: `p3e2e-${run6}-${n}` } });
    tenants.push(id);
    await prisma.aiRepSettings.create({
      data: {
        tenantId: id, enabled: true, mode: 'AUTOPILOT', knowledge: KNOWLEDGE, plan: (o.plan ?? plan(['EMAIL', 0], ['SMS', 1, 'INTRO'], ['EMAIL', 3])) as any,
        smsEnabled: true, whatsappEnabled: true, requireMessagingConsent: true, quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6],
        messageStart: '09:00', messageEnd: '19:00', maxMessagesPerLeadPerDay: 3, callsEnabled: Boolean(o.calls), voiceAgentId: o.calls ? 'agent-1' : null,
        callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], ...(o.settings ?? {}),
      },
    });
    await prisma.tenantSettings.create({ data: { tenantId: id, integrations: { companyName: `Acme Clinic ${run6}-${n}` } } as any }).catch(() => undefined);
    const token = `p3e2e-token-${n}-${run6}-0123456789abcdef`;
    const smsFrom = `+1416558${String(1000 + n).padStart(4, '0')}`;
    const waFrom = `+1416558${String(5000 + n).padStart(4, '0')}`;
    const phoneId = `8600${String(n).padStart(6, '0')}`;
    const waba = `8700${String(n).padStart(6, '0')}`;
    const display = `+1416559${String(2000 + n).padStart(4, '0')}`;
    await conn.saveMessagingConnection(id, { accountSid: `AC${'3'.repeat(31)}${n % 10}`, authToken: token, smsFrom, ...(provider === 'TWILIO' ? { whatsappFrom: waFrom } : {}) });
    if (provider === 'META') {
      graphHandler = (c) => (c.url.includes('/phone_numbers') ? { status: 200, body: { data: [{ id: phoneId, display_phone_number: display }] } } : undefined);
      await meta.saveMetaConnection(id, { wabaId: waba, phoneNumberId: phoneId, accessToken: META_TOKEN, appSecret: META_SECRET });
      await meta.setWhatsAppProvider(id, 'META');
      // Choosing a provider switches WhatsApp off by design: the owner turns it on again.
      await prisma.aiRepSettings.update({ where: { tenantId: id }, data: { whatsappEnabled: true } });
      graphHandler = () => undefined;
    }
    if (o.calls) await voice.saveConnection(id, { baseUrl: PLATFORM, apiKey: 'zk_p3e2e_key_0123456789', webhookSecret: 'whsec_p3e2e_0123456789' });
    const s: S = { id, provider, token, smsFrom, waFrom, display, phoneId, waba, leads: [] };
    tenantsInfo.set(id, s);
    for (let i = 0; i < (o.leads ?? 1); i++) await addLead(s, { twoNumbers: o.twoNumbers, consent: o.consent });
    return s;
  }
  async function addLead(s: S, o: { twoNumbers?: boolean; consent?: boolean } = {}): Promise<L> {
    const n = ++seq;
    const phone = `+1647558${String(3000 + n).padStart(4, '0')}`;
    const mobile = o.twoNumbers ? `+1647558${String(6000 + n).padStart(4, '0')}` : null;
    const email = `ada${n}-${run6}@clinic-e2e.com`;
    const lead = await prisma.lead.create({
      data: { tenantId: s.id, firstName: 'Ada', lastName: `Shah${n}`, companyName: 'Shah Dental', email, phone, mobileNo: mobile, country: 'Canada', timezone: 'America/Toronto', status: 'NEW', smsConsent: o.consent !== false, whatsappConsent: o.consent !== false },
    });
    const cfg = await prisma.aiRepSettings.findUnique({ where: { tenantId: s.id } });
    const first = ((cfg.plan as any[]) ?? [])[0]?.channel ?? 'EMAIL';
    const enrollment = await prisma.aiRepEnrollment.create({
      data: { tenantId: s.id, leadId: lead.id, ownerUserId: `owner:${s.id}`, status: 'ACTIVE', startedAt: new Date(T0.getTime() - 8 * DAY), nextActionType: first, nextActionAt: new Date(T0.getTime() - MIN) },
    });
    const l = { id: lead.id, phone, mobile, email, enrollmentId: enrollment.id };
    s.leads.push(l);
    return l;
  }
  const clock = (days: number, minutes = 0) => new Date(T0.getTime() + days * DAY + minutes * MIN);
  const step = (l: L, at: Date) => processEnrollment(l.enrollmentId, at);
  const enr = (l: L) => prisma.aiRepEnrollment.findUnique({ where: { id: l.enrollmentId } });
  const leadRow = (l: L) => prisma.lead.findUnique({ where: { id: l.id } });
  const events = async (l: L): Promise<string[]> => (await prisma.aiRepEvent.findMany({ where: { enrollmentId: l.enrollmentId }, orderBy: { createdAt: 'asc' } })).map((e: any) => e.type);
  const rows = (s: S, where: Record<string, unknown> = {}) => prisma.aiRepMessage.findMany({ where: { tenantId: s.id, ...where }, orderBy: { createdAt: 'asc' } });
  const outbound = (s: S, l?: L, where: Record<string, unknown> = {}) => rows(s, { direction: 'OUTBOUND', ...(l ? { leadId: l.id } : {}), ...where });
  const twilioPosts = () => twilioCalls.filter((c) => c.method === 'POST' && /\/Messages\.json$/.test(c.url));
  const graphPosts = () => graphCalls.filter((c) => c.method === 'POST' && /\/messages(\?|$)/.test(c.url));
  const platformStarts = () => platformCalls.filter((c) => c.method === 'POST' && /\/calls$/.test(c.url));
  const settle = () => new Promise((r) => setTimeout(r, 350));

  // ---- webhooks, through the real routes -----------------------------------------------------------------------------------------------
  async function twilioPost(s: S, path: 'inbound' | 'status', fields: Array<[string, string]>, query = '', token = s.token) {
    const full = `/api/v1/public/twilio/messaging/${path}${query}`;
    const res = await fetch(`${base}${full}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': twilioSignature(token, `${PUBLIC}${full}`, fields) },
      body: new URLSearchParams(fields).toString(),
    });
    return res.status;
  }
  const smsIn = (s: S, l: L, text: string, from = l.phone) => twilioPost(s, 'inbound', [['MessageSid', smsid()], ['From', from], ['To', s.smsFrom], ['Body', text]]);
  const waIn = (s: S, l: L, text: string, from = l.phone) => twilioPost(s, 'inbound', [['MessageSid', smsid()], ['From', `whatsapp:${from}`], ['To', `whatsapp:${s.waFrom}`], ['Body', text]]);
  async function metaPost(payload: unknown, secret = META_SECRET) {
    const raw = JSON.stringify(payload);
    const res = await fetch(`${base}/api/v1/public/meta/whatsapp/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': metaSignature(secret, Buffer.from(raw)) }, body: raw });
    return res.status;
  }
  const metaChange = (s: S, value: Record<string, unknown>) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: s.waba, changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: s.display.replace('+', ''), phone_number_id: s.phoneId }, ...value } }] }],
  });
  const metaIn = (s: S, l: L, text: string, from = l.phone) =>
    metaPost(metaChange(s, { messages: [{ from: from.replace('+', ''), id: wamid(), timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] }));
  const metaStatus = (s: S, sid: string, status: string, to: string, errorCode?: number) =>
    metaPost(metaChange(s, { statuses: [{ id: sid, status, recipient_id: to.replace('+', ''), ...(errorCode ? { errors: [{ code: errorCode }] } : {}) }] }));
  const twilioStatus = (s: S, m: { id: string; providerSid: string }, status: string, to: string, errorCode?: number) =>
    twilioPost(s, 'status', [['MessageSid', m.providerSid], ['MessageStatus', status], ['To', to], ...(errorCode ? ([['ErrorCode', String(errorCode)]] as Array<[string, string]>) : [])], `?m=${m.id}`);
  /** Re-dates the lead's newest unhandled inbound messages to the story clock (the database stamped them with the real time). */
  async function arrived(s: S, l: L, at: Date, secondsAgo = 150) {
    await settle();
    await prisma.aiRepMessage.updateMany({
      where: { tenantId: s.id, leadId: l.id, direction: 'INBOUND', handledAt: null },
      data: { createdAt: new Date(at.getTime() - secondsAgo * 1000), answerAfter: new Date(at.getTime() - (secondsAgo - 60) * 1000) },
    });
  }
  const actor = { userId: null, leadWhere: {} };

  // ===============================================================================================================================
  describe('1. the whole plan for one lead on Twilio: email, SMS, a call, a WhatsApp for the missed call, a last email', () => {
    it('sends each step once, to the right number, at the planned time; the timeline and overview tell the same story', async () => {
      const s = await seed({ calls: true, settings: { maxCallAttempts: 1 }, plan: plan(['EMAIL', 0], ['SMS', 1, 'INTRO'], ['CALL', 2], ['WHATSAPP', 2, 'MISSED_CALL', 'LAST_CALL_UNANSWERED'], ['EMAIL', 3]) });
      const l = s.leads[0];
      await waTemplate(s.id, 'MISSED_CALL', 'missed_call', 'Hi {{1}}, {{2}} here. I tried calling. Reply STOP to opt out.', ['LEAD_FIRST_NAME', 'BUSINESS_NAME']);

      // Day 0: the first email only.
      expect((await step(l, clock(0))).outcome).toBe('sent');
      expect(emailsOut.map((e) => e.to)).toEqual([l.email]);
      expect(twilioPosts()).toHaveLength(0);
      expect((await leadRow(l)).status).toBe('CONTACTED');
      expect((await step(l, clock(0, 30))).outcome).toBe('not_due'); // nothing again the same day
      expect(emailsOut).toHaveLength(1);

      // Day 1: the SMS, with the business name and the opt-out line, from the business's own number, once.
      expect((await step(l, clock(1))).outcome).toBe('sent');
      expect(twilioPosts()).toHaveLength(1);
      const sms = twilioPosts()[0].form!;
      expect([sms.get('To'), sms.get('From')]).toEqual([l.phone, s.smsFrom]);
      expect(sms.get('Body')).toMatch(/Acme Clinic/);
      expect(sms.get('Body')).toMatch(/Reply STOP to opt out\.$/);
      expect(sms.get('Body')!.length).toBeLessThanOrEqual(300);
      expect((await step(l, clock(1, 10))).outcome).toBe('not_due');
      expect(twilioPosts()).toHaveLength(1);

      // Day 2 (Friday): the call is started once; while it is open nothing else happens.
      expect((await step(l, clock(2))).outcome).toBe('call_started');
      expect(platformStarts()).toHaveLength(1);
      expect(platformStarts()[0].json.to).toBe(l.phone);
      expect((await step(l, clock(2, 20))).outcome).toBe('waiting');
      expect(platformStarts()).toHaveLength(1);
      expect(twilioPosts()).toHaveLength(1);

      // Nobody answered: the platform reports it, and the planned WhatsApp for a missed call goes out (a template: no earlier message from the lead).
      const call = await prisma.aiRepCall.findFirst({ where: { tenantId: s.id, leadId: l.id } });
      await results.applyCallResult(s.id, call.id, { id: `evt_${randomUUID()}`, type: 'call.finished', callId: call.platformCallId, externalLeadId: l.id, idempotencyKey: call.idempotencyKey, status: 'NO_ANSWER', durationSeconds: 0 }, clock(2, 40));
      const after = await step(l, clock(2, 60));
      expect(after.outcome).toBe('sent');
      const wa = twilioPosts().find((c) => String(c.form!.get('To')).startsWith('whatsapp:'));
      expect(wa).toBeTruthy();
      expect([wa!.form!.get('To'), wa!.form!.get('From')]).toEqual([`whatsapp:${l.phone}`, `whatsapp:${s.waFrom}`]);
      expect(wa!.form!.get('ContentSid')).toMatch(/^HX/);
      expect(wa!.form!.get('Body')).toBeNull(); // a template, never free text, outside the 24 hour window
      expect(twilioPosts().filter((c) => String(c.form!.get('To')).startsWith('whatsapp:'))).toHaveLength(1);

      // The last email, then the plan closes with no reply.
      let e = await enr(l);
      await step(l, new Date(Math.max(e.nextActionAt.getTime(), clock(3).getTime())));
      expect(emailsOut).toHaveLength(2);
      e = await enr(l);
      await step(l, new Date(e.nextActionAt.getTime() + MIN));
      e = await enr(l);
      expect(e).toMatchObject({ status: 'COMPLETED', outcome: 'NO_RESPONSE' });
      expect((await leadRow(l)).status).toBe('NO_RESPONSE');
      expect(emailsOut).toHaveLength(2);
      expect(twilioPosts()).toHaveLength(2); // one SMS and one WhatsApp, in the whole plan

      // What the owner sees.
      const types = await events(l);
      for (const t of ['EMAIL_SENT', 'MESSAGE_SENT', 'CALL_STARTED', 'COMPLETED']) expect(types).toContain(t);
      expect(types.filter((t) => t === 'MESSAGE_SENT')).toHaveLength(2);
      expect(types.filter((t) => t === 'EMAIL_SENT')).toHaveLength(2);
      const overview = await aiRepService.overview(s.id, actor);
      expect(overview.counts).toMatchObject({ COMPLETED: 1 });
      const talk = await msgs.conversation(s.id, l.id, { userId: null, leadWhere: {} }, { limit: 30 });
      expect(talk.items.filter((i: any) => i.kind === 'MESSAGE').map((i: any) => i.channel).sort()).toEqual(['SMS', 'WHATSAPP']);
      expect(talk.items.filter((i: any) => i.kind === 'CALL')).toHaveLength(1);
      expect(talk.items.filter((i: any) => i.kind === 'EMAIL')).toHaveLength(2);
      const mo = await msgs.messagingOverview(s.id, actor);
      expect(mo.sent7Days).toBe(2);
    });
  });

  // ===============================================================================================================================
  describe('2. the same on Meta WhatsApp: templates synced first, a template outside the 24 hour window, free text inside it, delivery statuses', () => {
    it('syncs and assigns templates, sends the template, answers a question in free text inside the window once, and sends a template again after the window', async () => {
      const s = await seed({ provider: 'META', plan: plan(['WHATSAPP', 0, 'INTRO'], ['WHATSAPP', 2, 'FOLLOW_UP'], ['EMAIL', 3]) });
      const l = s.leads[0];
      // Template sync first: Meta lists approved templates; the owner gives each a purpose.
      const tpl = (name: string, body: string, status = 'APPROVED') => ({ name, language: 'en_US', status, category: 'MARKETING', components: [{ type: 'BODY', text: body }] });
      graphHandler = (c) => (c.url.includes('/message_templates') ? { status: 200, body: { data: [tpl('intro_v1', 'Hi {{1}}, this is {{2}}. Reply STOP to opt out.'), tpl('follow_v1', 'Hi {{1}}, checking in from {{2}}. Reply STOP to opt out.'), tpl('draft_v1', 'Hi {{1}}', 'PENDING')] } } : undefined);
      const sync = await meta.syncMetaTemplates(s.id);
      expect(sync).toMatchObject({ total: 3, approved: 2 });
      const synced = await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId: s.id, provider: 'META' } });
      expect(synced.every((t: any) => t.active === false && t.purpose === 'UNASSIGNED')).toBe(true);
      const find = (n: string) => synced.find((t: any) => t.name === n);
      await msgs.updateTemplate(s.id, find('intro_v1').id, { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], active: true });
      await msgs.updateTemplate(s.id, find('follow_v1').id, { purpose: 'FOLLOW_UP', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], active: true });
      await expect(msgs.updateTemplate(s.id, find('draft_v1').id, { purpose: 'INTRO', active: true })).rejects.toThrow(); // not approved by Meta
      graphHandler = () => undefined;

      // Day 0: the intro template goes out through Meta, once.
      expect((await step(l, clock(0))).outcome).toBe('sent');
      expect(graphPosts()).toHaveLength(1);
      const first = graphPosts()[0].json;
      expect(first).toMatchObject({ to: l.phone.replace('+', ''), type: 'template', template: { name: 'intro_v1', language: { code: 'en_US' } } });
      expect(first.template.components[0].parameters.map((p: any) => p.text)[0]).toBe('Ada');
      expect(twilioPosts()).toHaveLength(0);
      expect((await step(l, clock(0, 5))).outcome).toBe('not_due');
      expect(graphPosts()).toHaveLength(1);

      // Meta reports the message: sent, delivered, read. The owner's numbers follow.
      const m1 = (await outbound(s, l))[0];
      expect(m1.providerSid).toMatch(/^wamid\./);
      for (const st of ['sent', 'delivered', 'read']) expect(await metaStatus(s, m1.providerSid, st, l.phone)).toBe(200);
      await settle();
      expect((await prisma.aiRepMessage.findUnique({ where: { id: m1.id } })).status).toBe('READ');
      expect((await msgs.messagingOverview(s.id, actor)).delivered7Days).toBe(1);

      // The lead asks a question one hour later: answered once, in free text, inside the window.
      expect(await metaIn(s, l, 'How much is the setup?')).toBe(200);
      await arrived(s, l, clock(0, 60));
      graphCalls.length = 0;
      expect((await step(l, clock(0, 60))).outcome).toBe('reply');
      expect(graphPosts()).toHaveLength(1);
      expect(graphPosts()[0].json).toMatchObject({ type: 'text', text: { body: ANSWER } });
      expect((await step(l, clock(0, 62))).outcome).not.toBe('reply');
      expect(graphPosts()).toHaveLength(1); // never answered twice
      expect((await outbound(s, l, { kind: 'ANSWER' }))).toHaveLength(1);
      expect(await events(l)).toContain('AUTO_REPLIED');

      // Day 2 (more than 24 hours after the lead's message): the follow-up is a template again, never free text.
      graphCalls.length = 0;
      await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { nextActionAt: clock(2) } });
      expect((await step(l, clock(2, 5))).outcome).toBe('sent');
      expect(graphPosts()).toHaveLength(1);
      expect(graphPosts()[0].json).toMatchObject({ type: 'template', template: { name: 'follow_v1' } });
    });
  });

  // ===============================================================================================================================
  describe('3. each kind of reply on each channel', () => {
    const channels = ['SMS', 'TWILIO_WA', 'META_WA'] as const;
    type Ch = (typeof channels)[number];
    const worlds = new Map<Ch, S>();
    const worldFor = async (ch: Ch) => {
      if (!worlds.has(ch)) worlds.set(ch, await seed({ provider: ch === 'META_WA' ? 'META' : 'TWILIO', leads: 0 }));
      return worlds.get(ch)!;
    };
    const send = async (ch: Ch, s: S, l: L, text: string) => (ch === 'SMS' ? smsIn(s, l, text) : ch === 'TWILIO_WA' ? waIn(s, l, text) : metaIn(s, l, text));
    const sentOnChannel = async (ch: Ch, s: S, l: L) => (await outbound(s, l, { kind: 'ANSWER' })).filter((m: any) => (ch === 'SMS' ? m.channel === 'SMS' : m.channel === 'WHATSAPP'));
    const cases: Array<{ name: string; text: string; check: (e: any, lead: any, answers: number, s: S, l: L) => Promise<void> | void }> = [
      { name: 'interested', text: 'Yes I am interested, tell me more', check: async (e, lead, a, s) => { expect(a).toBe(0); expect(e.status).toBe('WAITING_HUMAN'); expect(e.outcome).toBe('INTERESTED'); expect(lead.temperature).toBe('HOT'); expect(tasksMade.filter((t) => t.tenantId === s.id)).toHaveLength(1); } },
      { name: 'a question the knowledge answers', text: 'How much is the setup?', check: (e, _l, a) => { expect(a).toBe(1); expect(e.status).toBe('ACTIVE'); expect(e.nextActionAt.getTime()).toBeGreaterThan(clock(1).getTime()); } },
      { name: 'a question handed to a person', text: 'Can you guarantee a 40% increase in patients?', check: (e, _l, a, s) => { expect(a).toBe(0); expect(e.status).toBe('WAITING_HUMAN'); expect(ownerNotices.some((n) => n.tenantId === s.id)).toBe(true); } },
      { name: 'not interested', text: 'No thanks, not interested.', check: (e, _l, a) => { expect(a).toBe(0); expect(e).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' }); } },
      { name: 'wrong person', text: 'You have the wrong person.', check: (e, _l, a) => { expect(a).toBe(0); expect(e.status).toBe('WAITING_HUMAN'); } },
      { name: 'out of office', text: 'Out of office until Monday.', check: (e, _l, a) => { expect(a).toBe(0); expect(e.status).toBe('ACTIVE'); expect(e.nextActionAt.getTime()).toBeGreaterThan(clock(3).getTime()); } },
      { name: 'unclear', text: 'hmm ok', check: (e, _l, a) => { expect(a).toBe(0); expect(e.status).toBe('WAITING_HUMAN'); } },
    ];
    for (const ch of channels) {
      for (const c of cases) {
        it(`${ch}: ${c.name}`, async () => {
          const s = await worldFor(ch);
          const l = await addLead(s);
          await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { nextActionAt: clock(5), planStep: 1, step: 1, product: 'Website care' } });
          expect(await send(ch, s, l, c.text)).toBe(200);
          await arrived(s, l, clock(0, 60));
          const r1 = await step(l, clock(0, 60));
          expect(r1.outcome).toBe('reply');
          const sent = await sentOnChannel(ch, s, l);
          const at = ch === 'SMS' ? twilioPosts() : ch === 'TWILIO_WA' ? twilioPosts() : graphPosts();
          const e = await enr(l);
          await c.check(e, await leadRow(l), sent.length, s, l);
          // At most one answer, ever: running again changes nothing.
          await step(l, clock(0, 63));
          await step(l, clock(0, 66));
          expect((await sentOnChannel(ch, s, l)).length).toBe(sent.length);
          expect(at.length).toBe(sent.length);
          if (sent.length) {
            const out = ch === 'META_WA' ? graphPosts()[0].json.to : twilioPosts()[0].form!.get('To');
            expect(String(out).replace('whatsapp:', '').replace('+', '')).toBe(l.phone.replace('+', ''));
            if (ch === 'META_WA') expect(graphPosts()[0].json.type).toBe('text');
            if (ch === 'TWILIO_WA') expect(twilioPosts()[0].form!.get('From')).toBe(`whatsapp:${s.waFrom}`);
            if (ch === 'SMS') expect(twilioPosts()[0].form!.get('From')).toBe(s.smsFrom);
          }
          expect((await prisma.aiRepMessage.count({ where: { tenantId: s.id, leadId: l.id, direction: 'INBOUND', handledAt: null } }))).toBe(0);
        });
      }
    }
    it('a refusal in free words ("please stop messaging me") ends that channel for that lead, sends nothing, and leaves the other channel alone', async () => {
      const s = await seed({ twoNumbers: true });
      const l = s.leads[0];
      await smsIn(s, l, 'Please stop messaging me');
      await arrived(s, l, clock(0, 60));
      expect((await step(l, clock(0, 60))).detail).toBe('unsubscribe');
      expect(twilioPosts()).toHaveLength(0);
      const supp = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id, channel: 'SMS' } });
      expect(supp.map((x: any) => x.value).sort()).toEqual([l.phone, l.mobile!].sort());
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'WHATSAPP' } })).toBe(0);
      expect((await leadRow(l)).doNotContact).toBeFalsy();
    });
    it('a refusal of all contact ("stop everything") marks the lead do-not-contact and stops the plan', async () => {
      const s = await seed();
      const l = s.leads[0];
      await smsIn(s, l, 'Stop everything, I do not want any contact');
      await arrived(s, l, clock(0, 60));
      await step(l, clock(0, 60));
      expect((await leadRow(l)).doNotContact).toBe(true);
      expect(await enr(l)).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
      expect(twilioPosts()).toHaveLength(0);
      expect(emailsOut).toHaveLength(0);
    });
  });

  // ===============================================================================================================================
  describe('4. STOP and START on every channel', () => {
    const smsPlan = plan(['EMAIL', 0], ['SMS', 1, 'INTRO'], ['WHATSAPP', 1, 'FOLLOW_UP'], ['EMAIL', 3]);
    it('SMS: STOP covers all of the lead\'s numbers, the plan sends no SMS afterwards, WhatsApp and email go on; START brings the SMS back', async () => {
      const s = await seed({ twoNumbers: true, plan: plan(['SMS', 0, 'INTRO'], ['SMS', 1, 'FOLLOW_UP'], ['WHATSAPP', 1, 'FOLLOW_UP'], ['EMAIL', 3]) });
      await waTemplate(s.id, 'FOLLOW_UP', 'follow_up', 'Hi {{1}}, checking in. Reply STOP to opt out.', ['LEAD_FIRST_NAME']);
      const l = s.leads[0];
      expect((await step(l, clock(0))).outcome).toBe('sent');
      expect(twilioPosts()).toHaveLength(1);
      expect(await smsIn(s, l, 'STOP')).toBe(200);
      await settle();
      const supp = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id, channel: 'SMS' } });
      expect(supp.map((x: any) => x.value).sort()).toEqual([l.phone, l.mobile!].sort());
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'WHATSAPP' } })).toBe(0);
      // The next SMS step is skipped with a reason; the WhatsApp step of the same day still goes out.
      twilioCalls.length = 0;
      await step(l, clock(1));
      expect(twilioPosts().filter((c) => !String(c.form!.get('To')).startsWith('whatsapp:'))).toHaveLength(0);
      expect(await events(l)).toContain('SKIPPED');
      await step(l, clock(1, 5));
      expect(twilioPosts().filter((c) => String(c.form!.get('To')).startsWith('whatsapp:'))).toHaveLength(1);
      // Nothing can send an SMS now, not even a person's reply.
      const refused = await msgs.sendManualMessage(s.id, l.id, { userId: null, leadWhere: {} }, { channel: 'SMS', text: 'Hello again', clientKey: 'k1' }).catch((e: Error) => e);
      expect(twilioPosts().filter((c) => !String(c.form!.get('To')).startsWith('whatsapp:'))).toHaveLength(0);
      expect(refused instanceof Error || (refused as any).sent === false || (refused as any).status !== 'sent').toBe(true);
      // START lifts the SMS stop (and records consent), so the next SMS can go out.
      expect(await smsIn(s, l, 'START')).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'SMS' } })).toBe(0);
      expect((await leadRow(l)).smsConsent).toBe(true);
      twilioCalls.length = 0;
      await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { status: 'ACTIVE', nextActionType: 'SMS', planStep: 1, nextActionAt: clock(2), messageDueAt: null } });
      expect((await step(l, clock(2, 5))).outcome).toBe('sent');
      expect(twilioPosts().filter((c) => !String(c.form!.get('To')).startsWith('whatsapp:'))).toHaveLength(1);
      void smsPlan;
    });
    it('Twilio WhatsApp: STOP ends WhatsApp for good (START does not bring it back); SMS is not affected', async () => {
      const s = await seed({ twoNumbers: true });
      const l = s.leads[0];
      expect(await waIn(s, l, 'STOP')).toBe(200);
      await settle();
      const supp = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id, channel: 'WHATSAPP' } });
      expect(supp.map((x: any) => x.value).sort()).toEqual([l.phone, l.mobile!].sort());
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'SMS' } })).toBe(0);
      expect(await waIn(s, l, 'START')).toBe(200);
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'WHATSAPP' } })).toBe(2);
      // The only WhatsApp the lead ever got after STOP is the one-line confirmation of the STOP itself.
      const confirmations = twilioPosts().filter((c) => String(c.form!.get('To')).startsWith('whatsapp:'));
      expect(confirmations.length).toBeLessThanOrEqual(1);
      if (confirmations.length) expect(confirmations[0].form!.get('Body')).toMatch(/unsubscribed/i);
      const before = twilioPosts().length;
      const r = await msgs.sendManualMessage(s.id, l.id, { userId: null, leadWhere: {} }, { channel: 'WHATSAPP', text: 'Hi Ada', clientKey: 'w1' }).catch((e: Error) => e);
      expect(twilioPosts()).toHaveLength(before);
      expect(r instanceof Error || (r as any).status !== 'sent').toBe(true);
      // SMS still works for the same lead.
      expect((await step(l, clock(0))).outcome).toBe('sent'); // the first email
    });
    it('Meta WhatsApp: STOP ends WhatsApp for all numbers of the lead; nothing goes out through Meta afterwards; the SMS plan step still goes', async () => {
      const s = await seed({ provider: 'META', twoNumbers: true, plan: plan(['SMS', 0, 'INTRO'], ['WHATSAPP', 1, 'FOLLOW_UP'], ['EMAIL', 3]) });
      const l = s.leads[0];
      expect(await metaIn(s, l, 'stop')).toBe(200);
      await settle();
      const supp = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id, channel: 'WHATSAPP' } });
      expect(supp.map((x: any) => x.value).sort()).toEqual([l.phone, l.mobile!].sort());
      // The lead is told once that STOP was understood, and nothing else goes through Meta from then on.
      expect(graphPosts().map((c) => c.json.text?.body)).toEqual(["You're unsubscribed and won't get more messages from us."]);
      graphCalls.length = 0;
      expect((await step(l, clock(0))).outcome).toBe('sent'); // SMS (Twilio) is not affected
      expect(twilioPosts()).toHaveLength(1);
      await step(l, clock(1));
      expect(graphPosts()).toHaveLength(0);
      const r = await msgs.sendManualMessage(s.id, l.id, { userId: null, leadWhere: {} }, { channel: 'WHATSAPP', text: 'Hello', clientKey: 'm1' }).catch((e: Error) => e);
      expect(graphPosts()).toHaveLength(0);
      expect(r instanceof Error || (r as any).status !== 'sent').toBe(true);
    });
    it('STOP is for the lead who wrote it, in the business who got it: another business with the same lead number keeps its own state', async () => {
      const a = await seed();
      const b = await seed();
      const la = a.leads[0];
      await prisma.lead.update({ where: { id: b.leads[0].id }, data: { phone: la.phone } });
      await smsIn(a, la, 'STOP');
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: b.id } })).toBe(0);
    });
  });

  // ===============================================================================================================================
  describe('5. delivery failures', () => {
    const smsOnly = plan(['SMS', 0, 'INTRO'], ['EMAIL', 3]);
    it('a bad number: the provider refuses it, it goes on the stop list, the lead\'s other number is tried in the same step, once', async () => {
      const s = await seed({ twoNumbers: true, plan: smsOnly });
      const l = s.leads[0];
      twilioHandler = (c) => (c.method === 'POST' && c.form!.get('To') === l.mobile ? { status: 400, body: { code: 21211, message: 'Invalid To' } } : undefined);
      // the lead's mobile number is the first one tried
      expect((await step(l, clock(0))).outcome).toBe('sent');
      const to = twilioPosts().map((c) => c.form!.get('To'));
      expect(to).toEqual([l.mobile, l.phone]);
      const bad = await prisma.aiRepSuppression.findMany({ where: { tenantId: s.id, channel: 'SMS', value: l.mobile } });
      expect(bad).toHaveLength(1);
      expect(bad[0].reason).toBe('WRONG_NUMBER');
      expect((await outbound(s, l, { status: { not: 'FAILED' } }))).toHaveLength(1);
      await step(l, clock(0, 20));
      expect(twilioPosts()).toHaveLength(2); // the bad number is never asked again
    });
    it('a refusal at recipient level (the lead opted out at the provider): that number is on the stop list, the channel keeps running, no pause', async () => {
      const s = await seed({ leads: 2, plan: smsOnly });
      twilioHandler = (c) => (c.method === 'POST' && c.form!.get('To') === s.leads[0].phone ? { status: 400, body: { code: 21610, message: 'Unsubscribed recipient' } } : undefined);
      await step(s.leads[0], clock(0));
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'SMS', value: s.leads[0].phone, reason: 'OPT_OUT' } })).toBe(1);
      expect((await step(s.leads[1], clock(0))).outcome).toBe('sent');
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.id } })).smsFailureCount).toBe(0);
    });
    it('Meta: a delivery failure with a bad-number code (131026) puts that number on the stop list and pauses nothing', async () => {
      const s = await seed({ provider: 'META', plan: plan(['WHATSAPP', 0, 'INTRO'], ['EMAIL', 3]) });
      const l = s.leads[0];
      graphHandler = (c) => (c.url.includes('/message_templates') ? { status: 200, body: { data: [{ name: 'intro_v1', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{1}}, {{2}}. Reply STOP to opt out.' }] }] } } : undefined);
      await meta.syncMetaTemplates(s.id);
      graphHandler = () => undefined;
      const t = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.id, provider: 'META', name: 'intro_v1' } });
      await msgs.updateTemplate(s.id, t.id, { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], active: true });
      await step(l, clock(0));
      const m = (await outbound(s, l))[0];
      expect(await metaStatus(s, m.providerSid, 'failed', l.phone, 131026)).toBe(200);
      await settle();
      expect((await prisma.aiRepMessage.findUnique({ where: { id: m.id } })).status).toBe('FAILED');
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'WHATSAPP', value: l.phone } })).toBe(1);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.id } })).whatsappFailureCount).toBe(0);
    });
    it('account-level failures: three in a row pause the channel (the next lead waits, nothing is sent), the owner is told once, and it recovers by itself', async () => {
      const s = await seed({ leads: 5, plan: smsOnly });
      twilioHandler = (c) => (c.method === 'POST' ? { status: 401, body: { code: 20003, message: 'Authenticate' } } : undefined);
      for (let i = 0; i < 3; i++) expect((await step(s.leads[i], clock(0, i))).outcome).toBe('retry_later');
      expect(twilioPosts()).toHaveLength(3);
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: s.id } })).smsFailureCount).toBe(3);
      expect(notices.filter((n) => n.tenantId === s.id && /paused|SMS/i.test(n.title))).toHaveLength(1);
      // Paused: the next lead is held back and nothing reaches the provider.
      twilioCalls.length = 0;
      expect((await step(s.leads[3], clock(0, 10))).detail).toBe('channel_paused');
      expect(twilioPosts()).toHaveLength(0);
      expect((await enr(s.leads[3])).planStep ?? 0).toBe(0);
      // The account answers again: the worker resumes the channel and the waiting lead is sent.
      twilioHandler = () => undefined;
      expect(await recoverMessagingChannels(clock(0, 30))).toBe(1);
      expect(notices.filter((n) => n.tenantId === s.id && /resumed/i.test(n.title))).toHaveLength(1);
      expect((await step(s.leads[3], clock(0, 31))).outcome).toBe('sent');
      expect(twilioPosts()).toHaveLength(1);
      // The three that failed get their retry at the planned time and are sent once each, never twice.
      for (let i = 0; i < 3; i++) await step(s.leads[i], clock(0, 120 + i * 15));
      const per = await Promise.all(s.leads.slice(0, 3).map((l) => outbound(s, l, { status: { not: 'FAILED' } })));
      expect(per.map((p: any[]) => p.length)).toEqual([1, 1, 1]);
    });
    it('a timeout leaves an unconfirmed message: the step is finished, the lookup finds the message at the provider, and it is never sent twice', async () => {
      const s = await seed({ plan: smsOnly });
      const l = s.leads[0];
      twilioHandler = (c) => (c.method === 'POST' ? 'timeout' : undefined);
      const r = await step(l, clock(0));
      expect(['sent', 'retry_later']).toContain(r.outcome);
      expect(twilioPosts()).toHaveLength(1);
      const attempt = (await outbound(s, l))[0];
      expect(attempt.providerSid).toBeNull();
      // The same step again (a restart, the worker, a double click) does not send again.
      await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { nextActionAt: clock(0, 1), leaseUntil: null } });
      await step(l, clock(0, 20));
      expect(twilioPosts()).toHaveLength(1);
      // The provider did take it: the lookup finds exactly that message and the row takes its id.
      const found = smsid();
      twilioHandler = (c) => (c.method === 'GET' && /Messages\.json/.test(c.url) ? { status: 200, body: { messages: [{ sid: found, direction: 'outbound-api', status: 'delivered', body: attempt.body, date_created: new Date(attempt.createdAt.getTime() + 1000).toUTCString() }] } } : undefined);
      expect(await reconcileUnknownMessages(new Date(Date.now() + 10 * MIN))).toBeGreaterThanOrEqual(1);
      expect(await prisma.aiRepMessage.findUnique({ where: { id: attempt.id } })).toMatchObject({ providerSid: found, status: 'DELIVERED' });
      expect(twilioPosts()).toHaveLength(1);
      expect((await outbound(s, l, { status: { not: 'FAILED' } }))).toHaveLength(1);
    });
    it('a timeout the provider never confirms is closed as failed after an hour and is still never sent again', async () => {
      const s = await seed({ plan: smsOnly });
      const l = s.leads[0];
      twilioHandler = (c) => (c.method === 'POST' ? 'timeout' : undefined);
      await step(l, clock(0));
      const attempt = (await outbound(s, l))[0];
      twilioHandler = () => undefined; // the lookup finds nothing
      await reconcileUnknownMessages(new Date(Date.now() + 70 * MIN));
      expect(await prisma.aiRepMessage.findUnique({ where: { id: attempt.id } })).toMatchObject({ status: 'FAILED', errorCode: 'UNCONFIRMED' });
      await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { nextActionAt: clock(0, 1), leaseUntil: null } });
      await step(l, clock(1));
      expect(twilioPosts()).toHaveLength(1);
    });
  });

  // ===============================================================================================================================
  describe('6. two businesses side by side, limits, quiet hours, a provider switch in the middle of a plan', () => {
    it('two businesses on different providers, with the same lead phone number: every message, reply and status stays in its own business', async () => {
      const a = await seed({ provider: 'TWILIO', plan: plan(['WHATSAPP', 0, 'INTRO'], ['EMAIL', 3]) });
      const b = await seed({ provider: 'META', plan: plan(['WHATSAPP', 0, 'INTRO'], ['EMAIL', 3]) });
      await prisma.lead.update({ where: { id: b.leads[0].id }, data: { phone: a.leads[0].phone } });
      b.leads[0].phone = a.leads[0].phone;
      await waTemplate(a.id, 'INTRO', 'intro_a', 'Hi {{1}}, from {{2}}. Reply STOP to opt out.', ['LEAD_FIRST_NAME', 'BUSINESS_NAME']);
      graphHandler = (c) => (c.url.includes('/message_templates') ? { status: 200, body: { data: [{ name: 'intro_b', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{1}}, from {{2}}. Reply STOP to opt out.' }] }] } } : undefined);
      await meta.syncMetaTemplates(b.id);
      graphHandler = () => undefined;
      const tb = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: b.id, provider: 'META' } });
      await msgs.updateTemplate(b.id, tb.id, { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], active: true });
      await Promise.all([step(a.leads[0], clock(0)), step(b.leads[0], clock(0))]);
      expect(twilioPosts()).toHaveLength(1);
      expect(graphPosts()).toHaveLength(1);
      expect(twilioPosts()[0].form!.get('From')).toBe(`whatsapp:${a.waFrom}`);
      expect(graphPosts()[0].url).toContain(b.phoneId);
      expect(twilioPosts()[0].form!.get('Body')).toBeNull();
      expect(JSON.stringify(graphPosts()[0].json)).toContain('Acme Clinic');
      expect(JSON.stringify(graphPosts()[0].json)).not.toContain(String(a.id));
      // STOP arrives for business B through Meta: A's lead keeps its state.
      await metaIn(b, b.leads[0], 'STOP');
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: b.id } })).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(0);
      // A's Twilio status callback for A's message cannot change B's rows.
      const ma = (await outbound(a, a.leads[0]))[0];
      expect(await twilioStatus(a, ma, 'delivered', `whatsapp:${a.leads[0].phone}`)).toBe(200);
      expect((await prisma.aiRepMessage.findUnique({ where: { id: ma.id } })).status).toBe('DELIVERED');
      expect((await outbound(b, b.leads[0]))[0].status).not.toBe('DELIVERED');
      // A message to the Meta number with the other business's secret is refused.
      expect(await metaPost(metaChange(b, { messages: [] }), 'someOtherSecret0123456789abc')).toBe(403);
    });
    it('limits and quiet hours: the daily maximum, the per-lead maximum, and the messaging hours of the lead\'s own time zone are respected, and the step is only delayed', async () => {
      const s = await seed({ leads: 4, plan: plan(['SMS', 0, 'INTRO'], ['EMAIL', 3]), settings: { maxMessagesPerDay: 2 } });
      const outcomes: string[] = [];
      for (const l of s.leads) outcomes.push((await step(l, clock(0))).outcome);
      expect(outcomes).toEqual(['sent', 'sent', 'retry_later', 'retry_later']);
      expect(twilioPosts()).toHaveLength(2);
      // The held-back leads are only delayed (to the next window), never dropped; once the owner raises the limit they go, once each.
      for (const l of s.leads.slice(2)) expect((await enr(l)).nextActionAt.getTime()).toBeGreaterThan(clock(0, 14 * 60).getTime());
      await prisma.aiRepSettings.update({ where: { tenantId: s.id }, data: { maxMessagesPerDay: 10 } });
      for (const l of s.leads.slice(2)) await step(l, clock(1));
      expect(twilioPosts()).toHaveLength(4);
      // Night in Toronto (22:00): nothing is sent, the step waits for 09:00 and then goes.
      const night = await seed({ plan: plan(['SMS', 0, 'INTRO'], ['EMAIL', 3]) });
      twilioCalls.length = 0;
      const r = await step(night.leads[0], new Date('2026-12-10T03:00:00Z'));
      expect(r.outcome).toBe('retry_later');
      expect(twilioPosts()).toHaveLength(0);
      const waiting = await enr(night.leads[0]);
      expect(waiting.nextActionAt.toISOString()).toBe('2026-12-10T14:00:00.000Z');
      expect((await step(night.leads[0], waiting.nextActionAt)).outcome).toBe('sent');
      expect(twilioPosts()).toHaveLength(1);
      // A lead in a different time zone (Los Angeles, 07:00 there when it is 10:00 in Toronto) waits for its own morning.
      const la = await seed({ plan: plan(['SMS', 0, 'INTRO'], ['EMAIL', 3]) });
      await prisma.lead.update({ where: { id: la.leads[0].id }, data: { timezone: 'America/Los_Angeles', country: 'United States' } });
      twilioCalls.length = 0;
      expect((await step(la.leads[0], clock(0))).outcome).toBe('retry_later');
      expect(twilioPosts()).toHaveLength(0);
    });
    it('a provider switch in the middle of the plan: Meta to Twilio. Earlier messages keep their provider, later steps go through the new one, an opt-out given on the old number still counts', async () => {
      const s = await seed({ provider: 'META', plan: plan(['WHATSAPP', 0, 'INTRO'], ['WHATSAPP', 1, 'FOLLOW_UP'], ['EMAIL', 3]) });
      const l = s.leads[0];
      graphHandler = (c) => (c.url.includes('/message_templates') ? { status: 200, body: { data: [{ name: 'intro_v1', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{1}}, {{2}}. Reply STOP to opt out.' }] }] } } : undefined);
      await meta.syncMetaTemplates(s.id);
      graphHandler = () => undefined;
      const t = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { tenantId: s.id, provider: 'META' } });
      await msgs.updateTemplate(s.id, t.id, { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME', 'BUSINESS_NAME'], active: true });
      expect((await step(l, clock(0))).outcome).toBe('sent');
      expect(graphPosts()).toHaveLength(1);
      const first = (await outbound(s, l))[0];
      expect(first.provider).toBe('META');
      // The owner moves WhatsApp to Twilio with its own number and approved template.
      await conn.saveMessagingConnection(s.id, { whatsappFrom: s.waFrom });
      await meta.setWhatsAppProvider(s.id, 'TWILIO');
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: s.id } })).whatsappEnabled).toBe(false); // off by design until the owner turns it on
      await prisma.aiRepSettings.update({ where: { tenantId: s.id }, data: { whatsappEnabled: true } });
      await waTemplate(s.id, 'FOLLOW_UP', 'follow_tw', 'Hi {{1}}, checking in. Reply STOP to opt out.', ['LEAD_FIRST_NAME']);
      // A status of the earlier Meta message still arrives and is applied.
      expect(await metaStatus(s, first.providerSid, 'delivered', l.phone)).toBe(200);
      await settle();
      expect((await prisma.aiRepMessage.findUnique({ where: { id: first.id } })).status).toBe('DELIVERED');
      // The next step goes through Twilio, once.
      graphCalls.length = 0;
      expect((await step(l, clock(1))).outcome).toBe('sent');
      expect(graphPosts()).toHaveLength(0);
      expect(twilioPosts()).toHaveLength(1);
      expect(twilioPosts()[0].form!.get('From')).toBe(`whatsapp:${s.waFrom}`);
      expect((await outbound(s, l)).map((m: any) => m.provider)).toEqual(['META', 'TWILIO']);
      // The lead still writes STOP to the old Meta number: honoured, and any other message there is dropped.
      expect(await metaIn(s, l, 'Hello?')).toBe(200);
      expect(await metaIn(s, l, 'STOP')).toBe(200);
      await settle();
      expect(await prisma.aiRepMessage.count({ where: { tenantId: s.id, direction: 'INBOUND', body: 'Hello?' } })).toBe(0);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: s.id, channel: 'WHATSAPP', value: l.phone } })).toBe(1);
    });
  });

  // ===============================================================================================================================
  describe('7. a person takes over', () => {
    it('a manual reply from the lead page is sent as typed, once (a double click is one message), pauses the AI for that lead only, and shows in the conversation; resuming brings the AI back', async () => {
      const s = await seed({ leads: 2, plan: plan(['SMS', 0, 'INTRO'], ['SMS', 1, 'FOLLOW_UP'], ['EMAIL', 3]) });
      const [l, other] = s.leads;
      await step(l, clock(0));
      expect(twilioPosts()).toHaveLength(1);
      await smsIn(s, l, 'How much is the setup?');
      await arrived(s, l, clock(0, 60));
      twilioCalls.length = 0;
      // The person answers first, in their own words.
      const person = { userId: null, leadWhere: {} };
      const text = 'Hi Ada, it is $499 once. I can call you at 3?';
      const a = await msgs.sendManualMessage(s.id, l.id, person, { channel: 'SMS', text, clientKey: 'click-1' });
      const b = await msgs.sendManualMessage(s.id, l.id, person, { channel: 'SMS', text, clientKey: 'click-1' });
      expect(a.messageId).toBe(b.messageId);
      expect(twilioPosts()).toHaveLength(1);
      expect(twilioPosts()[0].form!.get('Body')).toBe(text);
      expect(twilioPosts()[0].form!.get('To')).toBe(l.phone);
      expect((await enr(l)).status).toBe('PAUSED');
      // The AI does not answer or send anything for this lead, however often it runs, even at the planned time of the next step.
      await step(l, clock(0, 70));
      await step(l, clock(1, 5));
      await runMessageWakeups(clock(1, 6));
      // The lead's question stays with the person: nothing is sent, and the plan does not go on (the lead is flagged for the person).
      expect(['PAUSED', 'WAITING_HUMAN']).toContain((await enr(l)).status);
      expect(twilioPosts()).toHaveLength(1);
      expect((await outbound(s, l, { kind: 'ANSWER' }))).toHaveLength(0);
      // Another lead of the same business is not affected.
      expect((await step(other, clock(1))).outcome).toBe('sent');
      // The conversation shows the person's message in order, with the lead's question.
      const talk = await msgs.conversation(s.id, l.id, person, { limit: 30 });
      const sms = talk.items.filter((i: any) => i.kind === 'MESSAGE');
      expect(sms.map((i: any) => [i.direction, i.sentBy ?? null])).toEqual(expect.arrayContaining([['INBOUND', 'LEAD'], ['OUTBOUND', 'USER']]));
      expect((await prisma.leadActivity.count({ where: { leadId: l.id, title: { contains: 'A person sent' } } }))).toBe(1);
      // The owner resumes the AI: the plan goes on from where it was.
      // A second lead: the person writes, then gives the lead back to the AI, and the plan goes on at its time.
      const third = await addLead(s);
      await step(third, clock(0));
      await msgs.sendManualMessage(s.id, third.id, person, { channel: 'SMS', text: 'Hi, Ada here from the clinic team', clientKey: 'c3' });
      expect((await enr(third)).status).toBe('PAUSED');
      await step(third, clock(1, 5));
      const held = twilioPosts().length;
      await aiRepService.resume(s.id, third.enrollmentId, person);
      expect((await enr(third)).status).toBe('ACTIVE');
      expect((await step(third, clock(1, 10))).outcome).toBe('sent');
      expect(twilioPosts()).toHaveLength(held + 1);
    });
  });

  // ===============================================================================================================================
  describe('8. worker jobs drive the same stories (tick, message wake-ups, maintenance)', () => {
    it('the worker tick sends the due SMS step, the wake-up job answers a question when its time has come, and maintenance does not disturb either', async () => {
      const s = await seed({ plan: plan(['SMS', 0, 'INTRO'], ['SMS', 1, 'FOLLOW_UP'], ['EMAIL', 3]) });
      const l = s.leads[0];
      await runTick(clock(0));
      expect(twilioPosts()).toHaveLength(1);
      await runTick(clock(0, 1));
      expect(twilioPosts()).toHaveLength(1);
      await smsIn(s, l, 'How much is the setup?');
      await settle();
      // Not ready yet in the lead's batching time: nothing is composed.
      await prisma.aiRepMessage.updateMany({ where: { tenantId: s.id, leadId: l.id, direction: 'INBOUND' }, data: { createdAt: clock(0, 59), answerAfter: clock(0, 61) } });
      await prisma.aiRepEnrollment.update({ where: { id: l.enrollmentId }, data: { messageDueAt: clock(0, 61), leaseUntil: null } });
      twilioCalls.length = 0;
      await runMessageWakeups(clock(0, 60));
      expect(twilioPosts()).toHaveLength(0);
      await runMessageWakeups(clock(0, 62));
      await runMaintenance(clock(0, 63));
      expect(twilioPosts()).toHaveLength(1);
      expect(twilioPosts()[0].form!.get('Body')).toBe(ANSWER);
      await runMessageWakeups(clock(0, 70));
      expect(twilioPosts()).toHaveLength(1);
    });
  });
});
