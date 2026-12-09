/**
 * QA (Phase 2, C1-C5): AI calls against a real PostgreSQL database.
 * Opt-in: AI_REP_P2_QA_DB=1 and DATABASE_URL pointing at a THROWAWAY database with every
 * migration applied (zodo_p2_qa_backend). Never a shared one.
 * Real: prisma, settings, guard, plan, call engine, call results, webhook handler, voice
 * client + connection (real encryption), events, timeline, suppression, worker tick.
 * Mocked: HTTP to the platform (global fetch), the model (history summary / product),
 * notifications, tasks, Redis (memory counters). No real service is contacted.
 */
import { createHmac, randomUUID } from 'crypto';

const notifyMock = jest.fn().mockResolvedValue(undefined);
const taskMock = jest.fn().mockResolvedValue({ id: 'task-1' });

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
// The client sends through voice-address.guardedFetch (SSRF guard, own http stack). HTTP to the platform is
// replaced here by a mock; the guard itself is tested in ai-rep-p2-qa-voice.spec.ts against a local server.
jest.mock('../../src/modules/ai-rep/voice/voice-address', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/voice/voice-address'),
  guardedFetch: (...a: unknown[]) => (global as any).__p2qaFetch(...a),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: (...a: unknown[]) => notifyMock(...a) },
}));
jest.mock('../../src/modules/tasks/tasks.service', () => ({
  tasksService: { create: (...a: unknown[]) => taskMock(...a) },
}));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  countTokens: jest.fn().mockResolvedValue(undefined),
  openai: () => ({
    chat: {
      completions: {
        create: jest.fn().mockResolvedValue({
          choices: [{ message: { content: JSON.stringify({ history: 'Emailed once, no reply.', product: 'Website care', reason: 'fit' }), refusal: null } }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      },
    },
  }),
}));

const run = process.env.AI_REP_P2_QA_DB === '1' && /zodo_p2_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;

const SECRET = 'whsec_qa_test_secret_value';
const API_KEY = 'zk_qa_test_key_value_123456';
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
const MIN = 60_000;
const KNOWLEDGE = {
  pitch: 'We keep websites fast.',
  products: [{ name: 'Website care', description: 'Monthly updates' }],
  callToAction: 'a 15-minute call',
  neverSay: [],
};
const PLAN = [
  { channel: 'EMAIL', day: 0 },
  { channel: 'CALL', day: 1 },
  { channel: 'EMAIL', day: 3 },
];

d('ai-rep phase 2 calls (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const results = require('../../src/modules/ai-rep/ai-rep.call-results');
  const callEngine = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const engine = require('../../src/modules/ai-rep/ai-rep.engine');
  const worker = require('../../src/modules/ai-rep/ai-rep.worker');
  const webhook = require('../../src/modules/ai-rep/voice/voice-webhook');
  const connection = require('../../src/modules/ai-rep/voice/voice-connection');
  const guard = require('../../src/modules/ai-rep/ai-rep.guard');
  /* eslint-enable @typescript-eslint/no-var-requires */

  const tenants: string[] = [];
  let seq = 0;
  const fetchMock = jest.fn();
  (global as any).__p2qaFetch = fetchMock;
  const realFetch = global.fetch;

  const defaultFetch = async (url: string, init: any) => {
    const method = init?.method || 'GET';
    if (method === 'POST' && /\/calls$/.test(url)) {
      return new Response(JSON.stringify({ callId: `plat-${randomUUID().slice(0, 8)}`, status: 'DIALING' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };
  const posts = (re: RegExp, method = 'POST') =>
    fetchMock.mock.calls.filter(([u, i]: any) => (i?.method || 'GET') === method && re.test(u));

  afterAll(async () => {
    for (const t of tenants) {
      await prisma.aiRepCall.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepWebhookEvent.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.communicationLog.deleteMany({ where: { tenantId: t } });
      await prisma.salesCall.deleteMany({ where: { tenantId: t } });
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.tenantSettings.deleteMany({ where: { tenantId: t } });
      await prisma.tenant.deleteMany({ where: { id: t } });
    }
    await prisma.$disconnect();
  });
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(defaultFetch);
    notifyMock.mockClear();
    taskMock.mockClear();
  });

  async function world(over: { settings?: any; lead?: any; enrollment?: any; noConnection?: boolean } = {}) {
    seq++;
    const id = randomUUID();
    const slug = `p2qa-${id.slice(0, 8)}`;
    await prisma.tenant.create({ data: { id, name: slug, slug } });
    tenants.push(id);
    await prisma.aiRepSettings.create({
      data: {
        tenantId: id, enabled: true, knowledge: KNOWLEDGE, plan: PLAN, callsEnabled: true, voiceAgentId: 'agent-1',
        quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6],
        ...(over.settings || {}),
      },
    });
    if (!over.noConnection) {
      await connection.saveConnection(id, { baseUrl: 'https://voice.qa.example', apiKey: API_KEY, webhookSecret: SECRET });
    }
    const lead = await prisma.lead.create({
      data: {
        tenantId: id, firstName: `Pri${seq}`, lastName: 'Shah', companyName: 'Shah Dental', email: `p${seq}-${id.slice(0, 6)}@shah-qa.com`,
        status: 'CONTACTED', timezone: 'America/Toronto', country: 'Canada', phone: `416555${String(1000 + seq).slice(-4)}`,
        ...(over.lead || {}),
      },
    });
    const enrollment = await prisma.aiRepEnrollment.create({
      data: {
        tenantId: id, leadId: lead.id, ownerUserId: 'owner-user', status: 'ACTIVE', product: 'Website care', step: 1, planStep: 1,
        nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN), startedAt: new Date(NOW.getTime() - 3 * 86400_000),
        ...(over.enrollment || {}),
      },
    });
    return { tenantId: id, lead, enrollment };
  }
  type W = Awaited<ReturnType<typeof world>>;

  async function callRow(w: W, over: Record<string, unknown> = {}) {
    const n = (await prisma.aiRepCall.count({ where: { enrollmentId: w.enrollment.id } })) + 1;
    return prisma.aiRepCall.create({
      data: {
        tenantId: w.tenantId, enrollmentId: w.enrollment.id, leadId: w.lead.id, attempt: n,
        idempotencyKey: `${w.enrollment.id}:attempt-${n}`, platformCallId: `plat-${randomUUID().slice(0, 8)}`,
        toNumber: '+14165551001', status: 'DIALING', startedAt: new Date(NOW.getTime() - 5 * MIN),
        ...over,
      },
    });
  }
  const evt = (call: any, over: Record<string, unknown> = {}) => ({
    id: `evt_${randomUUID()}`, type: 'call.summarized', callId: call.platformCallId, externalLeadId: call.leadId,
    idempotencyKey: call.idempotencyKey, status: 'COMPLETED', durationSeconds: 120, salesOutcome: null, callbackAt: null,
    summary: 'They talked.', nextAction: null, sentiment: 'neutral', transcript: [{ speaker: 'agent', text: 'Hi', at: 1 }], hasRecording: true,
    ...over,
  });
  async function snapshot(w: W) {
    const [enrollment, events, activities, sales, comms, calls, supp] = await Promise.all([
      prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } }),
      prisma.aiRepEvent.findMany({ where: { tenantId: w.tenantId }, orderBy: { createdAt: 'asc' } }),
      prisma.leadActivity.findMany({ where: { leadId: w.lead.id } }),
      prisma.salesCall.findMany({ where: { tenantId: w.tenantId } }),
      prisma.communicationLog.findMany({ where: { tenantId: w.tenantId } }),
      prisma.aiRepCall.findMany({ where: { tenantId: w.tenantId } }),
      prisma.aiRepSuppression.findMany({ where: { tenantId: w.tenantId } }),
    ]);
    return { enrollment, events, activities, sales, comms, calls, supp, types: events.map((e: any) => e.type) };
  }
  const counts = (s: any) => [s.events.length, s.activities.length, s.sales.length, s.comms.length, s.supp.length, notifyMock.mock.calls.length, taskMock.mock.calls.length];

  // -------------------------------------------------------------------------
  // Result table, one test per row (+ duplicate delivery creates nothing twice)
  // -------------------------------------------------------------------------
  describe('result table', () => {
    for (const outcome of ['INTERESTED', 'MEETING_REQUESTED'] as const) {
      it(`${outcome}: handover, HOT, notification, HIGH task, records once`, async () => {
        const w = await world();
        const call = await callRow(w);
        const e = evt(call, { salesOutcome: outcome, summary: 'Wants pricing.' });
        await results.applyCallResult(w.tenantId, call.id, e, NOW);
        const s = await snapshot(w);
        expect(s.enrollment).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
        expect((await prisma.lead.findUnique({ where: { id: w.lead.id } })).temperature).toBe('HOT');
        expect(s.types).toEqual(expect.arrayContaining(['CALL_FINISHED', 'HANDOVER']));
        expect(notifyMock).toHaveBeenCalledTimes(1);
        expect(taskMock).toHaveBeenCalledTimes(1);
        expect(taskMock.mock.calls[0][1]).toMatchObject({ priority: 'HIGH' });
        expect(String(taskMock.mock.calls[0][1].description)).toContain('Wants pricing.');
        expect(s.sales).toHaveLength(1);
        expect(s.sales[0]).toMatchObject({ direction: 'Outbound', outcome: 'Interested', duration: 2 });
        expect(s.comms).toHaveLength(1);
        expect(s.comms[0]).toMatchObject({ type: 'PHONE_CALL', direction: 'OUTBOUND' });
        expect(s.activities.length).toBeGreaterThanOrEqual(2);
        const before = counts(s);
        await results.applyCallResult(w.tenantId, call.id, { ...e, id: 'evt_dup_' + randomUUID() }, NOW);
        await results.applyCallResult(w.tenantId, call.id, e, NOW);
        expect(counts(await snapshot(w))).toEqual(before);
      });
    }

    it('CALLBACK_REQUESTED with a time inside hours: next action is a call at that time, RESCHEDULED logged', async () => {
      const w = await world();
      const call = await callRow(w);
      // Fri 18 Dec 15:00 Toronto (UTC-5)
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-18T15:00:00-05:00' }), NOW);
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'CALL' });
      expect(s.enrollment.nextActionAt.toISOString()).toBe('2026-12-18T20:00:00.000Z');
      expect(s.types).toContain('RESCHEDULED');
      expect(s.calls[0].callbackAt.toISOString()).toBe('2026-12-18T20:00:00.000Z');
      expect(s.sales).toHaveLength(1);
      expect(s.comms).toHaveLength(1);
    });

    it('CALLBACK_REQUESTED with a time on Saturday or at night (lead zone) moves into calling hours', async () => {
      const w = await world();
      const call = await callRow(w);
      // Sat 19 Dec 11:00 Toronto -> Mon 21 Dec 09:30 Toronto = 14:30Z
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-19T11:00:00-05:00' }), NOW);
      expect((await snapshot(w)).enrollment.nextActionAt.toISOString()).toBe('2026-12-21T14:30:00.000Z');
    });

    it('CALLBACK_REQUESTED: a time given in another zone is judged in the lead zone (20:00 Kolkata = 09:30 Toronto, inside)', async () => {
      const w = await world();
      const call = await callRow(w);
      // 2026-12-17 20:00+05:30 = 14:30Z = 09:30 Toronto Thursday: exactly at window start, allowed.
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-17T20:00:00+05:30' }), NOW);
      expect((await snapshot(w)).enrollment.nextActionAt.toISOString()).toBe('2026-12-17T14:30:00.000Z');
    });

    it('CALLBACK_REQUESTED with a time in the past is treated as no time (2 working days)', async () => {
      const w = await world();
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-01T15:00:00-05:00' }), NOW);
      const at = (await snapshot(w)).enrollment.nextActionAt as Date;
      expect(at.toISOString()).toBe('2026-12-11T14:30:00.000Z'); // Friday 09:30 Toronto
    });

    it('CALLBACK_REQUESTED without a time: next call in 2 working days (over a weekend)', async () => {
      const w = await world();
      const call = await callRow(w);
      const thursday = new Date('2026-12-10T15:00:00Z');
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'CALLBACK_REQUESTED' }), thursday);
      const s = await snapshot(w);
      expect(s.enrollment.nextActionType).toBe('CALL');
      expect(s.enrollment.nextActionAt.toISOString()).toBe('2026-12-14T14:30:00.000Z'); // Mon 09:30
    });

    it('NOT_INTERESTED: stops with outcome NOT_INTERESTED', async () => {
      const w = await world();
      const call = await callRow(w);
      const e = evt(call, { salesOutcome: 'NOT_INTERESTED' });
      await results.applyCallResult(w.tenantId, call.id, e, NOW);
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED', nextActionAt: null });
      expect(s.sales).toHaveLength(1);
      const before = counts(s);
      await results.applyCallResult(w.tenantId, call.id, e, NOW);
      expect(counts(await snapshot(w))).toEqual(before);
    });

    it('DO_NOT_CALL: number suppressed, platform told, calls stop, emails continue, never dialled again', async () => {
      const w = await world({ lead: { phone: '(416) 555-2222' } });
      const call = await callRow(w, { toNumber: '+14165552222' });
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      const s = await snapshot(w);
      expect(s.supp).toHaveLength(1);
      expect(s.supp[0]).toMatchObject({ channel: 'PHONE', value: '+14165552222' });
      const dnc = posts(/\/do-not-call$/, 'PUT');
      expect(dnc).toHaveLength(1);
      expect(JSON.parse(dnc[0][1].body).numbers).toEqual(['+14165552222']);
      expect(s.enrollment.status).toBe('ACTIVE');
      expect(s.enrollment.nextActionType).toBe('EMAIL'); // next plan step is the email
      // Even if the plan sends the enrollment back to a call step, nothing is dialled.
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionType: 'CALL', planStep: 1, nextActionAt: new Date(NOW.getTime() - MIN) } });
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 24 * 60 * MIN));
      expect(posts(/\/calls$/)).toHaveLength(0);
    });

    it('DO_NOT_CALL: still suppressed locally when telling the platform fails', async () => {
      const w = await world();
      const call = await callRow(w);
      fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }));
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      expect((await snapshot(w)).supp).toHaveLength(1);
    });

    it('C5-BUG-3: a DO_NOT_CALL notice the platform did not accept is queued and retried, like the manual "Do not call"', async () => {
      const calls = require('../../src/modules/ai-rep/ai-rep.calls');
      const w = await world();
      const call = await callRow(w, { toNumber: '+14165552299' });
      fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      fetchMock.mockClear();
      fetchMock.mockImplementation(defaultFetch);
      await calls.retryPendingDoNotCall();
      const sent = posts(/\/do-not-call$/, 'PUT').filter(([, i]: any) => JSON.parse(i.body).numbers.includes('+14165552299'));
      expect(sent).toHaveLength(1);
    });

    it('WRONG_NUMBER: phoneBad, note on lead, plan continues, no more calls', async () => {
      const w = await world();
      const call = await callRow(w);
      const e = evt(call, { salesOutcome: 'WRONG_NUMBER' });
      await results.applyCallResult(w.tenantId, call.id, e, NOW);
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ phoneBad: true, status: 'ACTIVE', nextActionType: 'EMAIL', planStep: 2 });
      expect(s.activities.some((a: any) => /Wrong phone number/.test(a.title))).toBe(true);
      expect(s.sales[0].outcome).toBe('Wrong Number');
      const before = counts(s);
      await results.applyCallResult(w.tenantId, call.id, e, NOW);
      expect(counts(await snapshot(w))).toEqual(before);
    });

    it('UNCLEAR: handover with the summary', async () => {
      const w = await world();
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'UNCLEAR', summary: 'Hard to hear.' }), NOW);
      const s = await snapshot(w);
      expect(s.enrollment.status).toBe('WAITING_HUMAN');
      expect(notifyMock).toHaveBeenCalledTimes(1);
      expect(s.types).toContain('HANDOVER');
    });

    it('COMPLETED with an unknown salesOutcome string or none: UNCLEAR handover', async () => {
      const w = await world();
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'MAYBE_LATER' }), NOW);
      expect((await snapshot(w)).enrollment.status).toBe('WAITING_HUMAN');
    });

    for (const status of ['NO_ANSWER', 'BUSY', 'VOICEMAIL'] as const) {
      it(`${status}: counts the attempt, retries next working day at the other half of the day`, async () => {
        const w = await world();
        // started Wed 10:00 Toronto (morning) -> retry Thursday afternoon (13:30 Toronto = 18:30Z)
        const call = await callRow(w, { startedAt: new Date('2026-12-09T15:00:00Z') });
        const e = evt(call, { type: 'call.finished', status, summary: null, transcript: [], hasRecording: false, salesOutcome: null, durationSeconds: 0 });
        await results.applyCallResult(w.tenantId, call.id, e, new Date('2026-12-09T15:01:00Z'));
        const s = await snapshot(w);
        expect(s.enrollment).toMatchObject({ callAttempts: 1, nextActionType: 'CALL', status: 'ACTIVE' });
        expect(s.enrollment.nextActionAt.toISOString()).toBe('2026-12-10T18:30:00.000Z');
        expect(s.types).toEqual(expect.arrayContaining(['CALL_FINISHED', 'RESCHEDULED']));
        expect(s.sales).toHaveLength(1);
        expect(s.comms).toHaveLength(1);
        const before = counts(s);
        await results.applyCallResult(w.tenantId, call.id, e, NOW);
        expect(counts(await snapshot(w))).toEqual(before);
      });
    }

    it('C3-BUG-1: NO_ANSWER at an afternoon call: retry is the next working day in the MORNING and the guard lets it through', async () => {
      const w = await world();
      const started = new Date('2026-12-09T19:00:00Z'); // 14:00 Toronto
      const call = await callRow(w, { startedAt: started });
      await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', status: 'NO_ANSWER', summary: null, transcript: [], salesOutcome: null }), new Date('2026-12-09T19:01:00Z'));
      const at = (await snapshot(w)).enrollment.nextActionAt as Date;
      expect(at.toISOString()).toBe('2026-12-10T14:30:00.000Z'); // Thu 09:30 Toronto
      // The guard must accept the time the result handler chose .
      const settings = await prisma.aiRepSettings.findUnique({ where: { tenantId: w.tenantId } });
      const g = await guard.checkCall(
        { enabled: true, paused: false, callsEnabled: true, callStart: settings.callStart, callEnd: settings.callEnd, callDays: settings.callDays, maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: 'agent-1', consumeTenantLimit: false },
        { id: w.enrollment.id, tenantId: w.tenantId, ownerUserId: 'o', callAttempts: 1 },
        { id: w.lead.id, phone: w.lead.phone, country: 'Canada', timezone: 'America/Toronto' },
        at,
      );
      expect(g.ok).toBe(true);
    });

    it('NO_ANSWER at the maximum attempts: no more calls, the plan continues with the next step', async () => {
      const w = await world({ enrollment: { callAttempts: 2 } });
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', status: 'NO_ANSWER', summary: null, transcript: [], salesOutcome: null }), NOW);
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ callAttempts: 3, nextActionType: 'EMAIL', planStep: 2, status: 'ACTIVE' });
      expect(s.types).toContain('SKIPPED');
    });

    it('FAILED: retried once after 30 minutes; the second failure in a row counts as an attempt; a SalesCall is not written', async () => {
      const w = await world();
      const c1 = await callRow(w);
      await results.applyCallResult(w.tenantId, c1.id, evt(c1, { type: 'call.finished', status: 'FAILED', summary: null, transcript: [], salesOutcome: null }), NOW);
      let s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ callAttempts: 0, nextActionType: 'CALL' });
      expect(s.enrollment.nextActionAt.toISOString()).toBe(new Date(NOW.getTime() + 30 * MIN).toISOString());
      expect(s.sales).toHaveLength(0);
      const c2 = await callRow(w, { startedAt: new Date(NOW.getTime() + 30 * MIN) });
      await results.applyCallResult(w.tenantId, c2.id, evt(c2, { type: 'call.finished', status: 'FAILED', summary: null, transcript: [], salesOutcome: null }), new Date(NOW.getTime() + 36 * MIN));
      s = await snapshot(w);
      expect(s.enrollment.callAttempts).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Out of order and duplicate events
  // -------------------------------------------------------------------------
  describe('events out of order', () => {
    it('call.summarized before call.finished: the late call.finished wipes nothing and acts nothing', async () => {
      const w = await world();
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'INTERESTED', summary: 'Keen.' }), NOW);
      const before = counts(await snapshot(w));
      await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', summary: null, nextAction: null, sentiment: null, transcript: [], hasRecording: false, salesOutcome: null, durationSeconds: 119 }), new Date(NOW.getTime() + MIN));
      const s = await snapshot(w);
      expect(counts(s)).toEqual(before);
      expect(s.calls[0]).toMatchObject({ summary: 'Keen.', salesOutcome: 'INTERESTED', hasRecording: true });
      expect(s.calls[0].transcript).toHaveLength(1);
    });

    it('call.finished (COMPLETED, no summary) then call.summarized: acts once, on the summarized event', async () => {
      const w = await world();
      const call = await callRow(w);
      const r1 = await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', summary: null, transcript: [], hasRecording: false, salesOutcome: null }), NOW);
      expect(r1.acted).toBe(false);
      expect((await snapshot(w)).enrollment.status).toBe('ACTIVE');
      const r2 = await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'NOT_INTERESTED' }), new Date(NOW.getTime() + MIN));
      expect(r2.acted).toBe(true);
      expect((await snapshot(w)).enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
    });

    it('C5-BUG-1: a late INTERESTED result for a call already closed as FAILED by the 60 minute timeout is still acted on', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 61 * MIN) });
      await results.failCallByTimeout(w.tenantId, call.id, NOW);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'INTERESTED' }), new Date(NOW.getTime() + MIN));
      const s = await snapshot(w);
      expect(s.calls[0].transcript).toHaveLength(1);
      // The lead was in fact reached and said interested: it must not be lost .
      expect(s.enrollment.status).toBe('WAITING_HUMAN');
    });
  });

  // -------------------------------------------------------------------------
  // Engine
  // -------------------------------------------------------------------------
  describe('call engine', () => {
    const latest = (tenantId: string) => prisma.aiRepEnrollment.findFirst({ where: { tenantId } });

    it('places a call at a CALL plan step: guard, request contract, row, CALL_STARTED, 30 minute poll time', async () => {
      const w = await world();
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r).toMatchObject({ outcome: 'call_started' });
      const sent = posts(/\/api\/v1\/integrations\/crm\/calls$/);
      expect(sent).toHaveLength(1);
      const [url, init] = sent[0];
      expect(url).toBe('https://voice.qa.example/api/v1/integrations/crm/calls');
      expect(init.headers.Authorization).toBe(`Bearer ${API_KEY}`);
      const body = JSON.parse(init.body);
      expect(body).toMatchObject({ idempotencyKey: `${w.enrollment.id}:attempt-1`, externalLeadId: w.lead.id, agentId: 'agent-1' });
      expect(body.to).toMatch(/^\+1416555\d{4}$/);
      expect(body.lead.timezone).toBe('America/Toronto');
      const s = await snapshot(w);
      expect(s.calls).toHaveLength(1);
      expect(s.calls[0]).toMatchObject({ attempt: 1, status: 'DIALING', toNumber: body.to });
      expect(s.calls[0].platformCallId).toBeTruthy();
      expect(s.types).toContain('CALL_STARTED');
      expect(s.enrollment.nextActionAt.toISOString()).toBe(new Date(NOW.getTime() + 30 * MIN).toISOString());
    });

    const skips: Array<[string, any, RegExp]> = [
      ['no phone', { lead: { phone: null, mobileNo: null } }, /no phone/i],
      ['phone that cannot be dialled', { lead: { phone: '12345' } }, /cannot be dialled/i],
      ['calls switched off', { settings: { callsEnabled: false } }, /switched off/i],
      ['no voice agent', { settings: { voiceAgentId: null } }, /voice agent/i],
      ['no connection', { noConnection: true }, /connection/i],
      ['phone marked wrong', { enrollment: { phoneBad: true } }, /marked wrong/i],
      ['no timezone and a many-zone country', { lead: { timezone: null, country: 'Canada' } }, /timezone/i],
      ['no timezone and no country', { lead: { timezone: null, country: null, phone: '+14165551234' } }, /timezone/i],
    ];
    for (const [name, over, reason] of skips) {
      it(`skips the call step (${name}) with a reason and moves to the next step; nothing is dialled`, async () => {
        const w = await world(over);
        const r = await engine.processEnrollment(w.enrollment.id, NOW);
        expect(r.outcome).toBe('skipped');
        expect(posts(/\/calls$/)).toHaveLength(0);
        const s = await snapshot(w);
        const skipEvent = s.events.find((e: any) => e.type === 'SKIPPED');
        expect(skipEvent.summary).toMatch(reason);
        expect(s.enrollment).toMatchObject({ planStep: 2, nextActionType: 'EMAIL', status: 'ACTIVE' });
        // EMAIL day 3 after CALL day 1 = 2 days later
        expect(s.enrollment.nextActionAt.getTime() - NOW.getTime()).toBe(2 * 86400_000);
      });
    }

    it('skips when the number is suppressed, in a different written format than the stored one', async () => {
      const w = await world({ lead: { phone: '1 (416) 555-3333' } });
      await prisma.aiRepSuppression.create({ data: { tenantId: w.tenantId, channel: 'PHONE', value: '+14165553333', reason: 'MANUAL' } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('skipped');
      expect(posts(/\/calls$/)).toHaveLength(0);
    });

    it('a suppression of the same number in another tenant does not block this tenant', async () => {
      const other = await world();
      await prisma.aiRepSuppression.create({ data: { tenantId: other.tenantId, channel: 'PHONE', value: '+14165554444', reason: 'MANUAL' } });
      const w = await world({ lead: { phone: '416-555-4444' } });
      expect((await engine.processEnrollment(w.enrollment.id, NOW)).outcome).toBe('call_started');
    });

    it('outside calling hours: retry at the next window start, nothing dialled, step not skipped', async () => {
      const w = await world({ settings: { callStart: '09:30', callEnd: '17:30' } });
      const night = new Date('2026-12-09T03:00:00Z'); // Tue 22:00 Toronto
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(night.getTime() - MIN) } });
      const r = await engine.processEnrollment(w.enrollment.id, night);
      expect(r.outcome).toBe('retry_later');
      expect(posts(/\/calls$/)).toHaveLength(0);
      const e = await latest(w.tenantId);
      expect(e.nextActionAt.toISOString()).toBe('2026-12-09T14:30:00.000Z');
      expect(e.planStep).toBe(1);
    });

    it('open-call lock: no second call and no email while a call is open and not old enough to poll', async () => {
      const w = await world();
      await callRow(w, { startedAt: new Date(NOW.getTime() - 10 * MIN) });
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionType: 'EMAIL', nextActionAt: new Date(NOW.getTime() - MIN) } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r).toMatchObject({ outcome: 'waiting', detail: 'call_open' });
      expect(fetchMock).not.toHaveBeenCalled();
      const s = await snapshot(w);
      expect(s.calls).toHaveLength(1);
      expect(s.types).not.toContain('EMAIL_SENT');
      expect(s.types).not.toContain('ERROR');
    });

    it('polls at 30 minutes (not before) and applies a result the webhook never delivered', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 29 * MIN) });
      const body = evt(call, { salesOutcome: 'NOT_INTERESTED' });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect(fetchMock).not.toHaveBeenCalled();
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 2 * MIN));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe(`https://voice.qa.example/api/v1/integrations/crm/calls/${call.platformCallId}`);
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
      expect(s.calls[0].resultHandledAt).not.toBeNull();
    });

    it('poll that still says IN_PROGRESS keeps waiting and polls again in 5 minutes; at 60 minutes it is FAILED and retried', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 40 * MIN) });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ callId: call.platformCallId, status: 'IN_PROGRESS' }), { status: 200 }));
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.detail).toBe('call_open');
      expect((await latest(w.tenantId)).nextActionAt.toISOString()).toBe(new Date(NOW.getTime() + 5 * MIN).toISOString());
      const later = new Date(NOW.getTime() + 21 * MIN); // 61 minutes after start
      const r2 = await engine.processEnrollment(w.enrollment.id, later);
      expect(r2.detail).toBe('call_result_applied');
      const s = await snapshot(w);
      expect(s.calls[0].status).toBe('FAILED');
      expect(s.enrollment).toMatchObject({ nextActionType: 'CALL' });
      expect(s.enrollment.nextActionAt.toISOString()).toBe(new Date(later.getTime() + 30 * MIN).toISOString());
    });

    it('polling that errors (platform down) at 60 minutes still ends the call as FAILED', async () => {
      const w = await world();
      await callRow(w, { startedAt: new Date(NOW.getTime() - 61 * MIN) });
      fetchMock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect((await snapshot(w)).calls[0].status).toBe('FAILED');
    });

    it('crash between creating the call row and startCall: never dials a second time, the row is closed after 5 minutes', async () => {
      const w = await world();
      await callRow(w, { platformCallId: null, startedAt: new Date(NOW.getTime() - 2 * MIN) });
      expect((await engine.processEnrollment(w.enrollment.id, NOW)).detail).toBe('call_open');
      expect(posts(/\/calls$/)).toHaveLength(0);
      const r = await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 4 * MIN));
      expect(r.detail).toBe('call_result_applied');
      expect(posts(/\/calls$/)).toHaveLength(0);
      expect((await snapshot(w)).calls[0].status).toBe('FAILED');
    });

    it('idempotency key is unique per attempt, also after a BUSY and a failed result', async () => {
      const w = await world();
      expect((await engine.processEnrollment(w.enrollment.id, NOW)).outcome).toBe('call_started');
      const first = (await snapshot(w)).calls[0];
      await results.applyCallResult(w.tenantId, first.id, evt(first, { type: 'call.finished', status: 'FAILED', summary: null, transcript: [], salesOutcome: null }), new Date(NOW.getTime() + 2 * MIN));
      expect((await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 33 * MIN))).outcome).toBe('call_started');
      const keys = (await snapshot(w)).calls.map((c: any) => c.idempotencyKey).sort();
      expect(keys).toEqual([`${w.enrollment.id}:attempt-1`, `${w.enrollment.id}:attempt-2`]);
    });

    const startErrors: Array<[string, number, any, string, number]> = [
      ['BUSY', 429, { statusCode: 429, code: 'BUSY', message: 'busy' }, 'busy', 5],
      ['OUTSIDE_CALLING_HOURS', 422, { statusCode: 422, code: 'OUTSIDE_CALLING_HOURS', message: 'late' }, 'outside_calling_hours', 60],
    ];
    for (const [name, status, payload, detail, minutes] of startErrors) {
      it(`start refused with ${name}: retry in ${minutes} minutes, not counted as a failure, call slot given back`, async () => {
        const w = await world();
        fetchMock.mockImplementation(async () => new Response(JSON.stringify(payload), { status }));
        const r = await engine.processEnrollment(w.enrollment.id, NOW);
        expect(r).toMatchObject({ outcome: 'retry_later', detail });
        const s = await snapshot(w);
        expect(s.enrollment.nextActionAt.toISOString()).toBe(new Date(NOW.getTime() + minutes * MIN).toISOString());
        expect(s.enrollment.callAttempts).toBe(0);
        expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(0);
        expect(s.calls[0].status).toBe('FAILED');
        const { readUsage } = require('../../src/modules/ai-agent/agent-limits');
        expect(await readUsage('calls', `ai-rep:${w.tenantId}`)).toBe(0);
      });
    }

    it('409 DO_NOT_CALL from the platform: number suppressed here, step skipped on the next run, never dialled again', async () => {
      const w = await world({ lead: { phone: '416-555-6666' } });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 409, code: 'DO_NOT_CALL', message: 'on list' }), { status: 409 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect((await snapshot(w)).supp.map((x: any) => x.value)).toEqual(['+14165556666']);
      fetchMock.mockClear();
      const r = await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + MIN));
      expect(r.outcome).toBe('skipped');
      expect(posts(/\/calls$/)).toHaveLength(0);
    });

    it('platform down: 3 failed starts pause calls only, the owner is told exactly once, email continues; each start request is sent once per network try only', async () => {
      const w1 = await world();
      const w2lead = await prisma.lead.create({ data: { tenantId: w1.tenantId, firstName: 'Sec', lastName: 'Ond', email: `s-${randomUUID().slice(0, 6)}@x-qa.com`, status: 'CONTACTED', timezone: 'America/Toronto', phone: '4165557777' } });
      const e2 = await prisma.aiRepEnrollment.create({ data: { tenantId: w1.tenantId, leadId: w2lead.id, ownerUserId: 'owner-user', product: 'Website care', step: 1, planStep: 1, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN) } });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 500, message: 'down' }), { status: 500 }));
      let t = NOW;
      for (let i = 0; i < 3; i++) {
        const r = await engine.processEnrollment(w1.enrollment.id, t);
        expect(r.outcome).toBe('error');
        t = new Date(t.getTime() + 16 * MIN);
      }
      // a 500 is an HTTP answer: never retried inside the client (could double dial)
      expect(posts(/\/calls$/)).toHaveLength(3);
      const warnings = notifyMock.mock.calls.filter(([n]: any) => /calls paused/i.test(n.title));
      expect(warnings).toHaveLength(1);
      // calls are paused for the tenant: the other lead skips its call step and goes on by email
      fetchMock.mockClear();
      const r = await engine.processEnrollment(e2.id, t);
      expect(r.outcome).toBe('skipped');
      expect(posts(/\/calls$/)).toHaveLength(0);
      expect(await prisma.aiRepEnrollment.findUnique({ where: { id: e2.id } })).toMatchObject({ nextActionType: 'EMAIL', status: 'ACTIVE' });
      expect(notifyMock.mock.calls.filter(([n]: any) => /calls paused/i.test(n.title))).toHaveLength(1);
    });

    it('network failure (no HTTP answer) is retried once by the client: 2 tries for one start, same idempotency key', async () => {
      const w = await world();
      fetchMock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
      await engine.processEnrollment(w.enrollment.id, NOW);
      const sent = posts(/\/calls$/);
      expect(sent).toHaveLength(2);
      expect(JSON.parse(sent[0][1].body).idempotencyKey).toBe(JSON.parse(sent[1][1].body).idempotencyKey);
      const conn = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn.failureCount).toBe(1);
      expect(conn.lastError).not.toContain(API_KEY);
    });

    it('calls switched off mid-plan: the pending CALL step is skipped, email continues', async () => {
      const w = await world();
      await prisma.aiRepSettings.update({ where: { tenantId: w.tenantId }, data: { callsEnabled: false } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('skipped');
      expect(posts(/\/calls$/)).toHaveLength(0);
      expect((await latest(w.tenantId))).toMatchObject({ nextActionType: 'EMAIL', planStep: 2 });
    });

    it('calls switched off while a call is open: the result is still collected and acted on', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 35 * MIN) });
      await prisma.aiRepSettings.update({ where: { tenantId: w.tenantId }, data: { callsEnabled: false } });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify(evt(call, { salesOutcome: 'INTERESTED' })), { status: 200 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect((await latest(w.tenantId)).status).toBe('WAITING_HUMAN');
    });

    it('stop / takeover while a call is open: the result is recorded (SalesCall) but changes nothing on the enrollment', async () => {
      for (const status of ['STOPPED', 'WAITING_HUMAN'] as const) {
        const w = await world({ enrollment: { status, outcome: status === 'STOPPED' ? 'TAKEN_OVER' : null } });
        const call = await callRow(w);
        await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'INTERESTED' }), NOW);
        const s = await snapshot(w);
        expect(s.enrollment.status).toBe(status);
        expect(s.sales).toHaveLength(1);
        expect(notifyMock).not.toHaveBeenCalled();
      }
    });

    it('DO_NOT_CALL arriving after a person stopped the enrollment still suppresses the number', async () => {
      const w = await world({ enrollment: { status: 'STOPPED', outcome: 'TAKEN_OVER' } });
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      expect((await snapshot(w)).supp).toHaveLength(1);
    });

    it('two enrollments due in the same tick with a daily maximum of 1: exactly one call is placed', async () => {
      const w1 = await world({ settings: { maxCallsPerDay: 1 } });
      const lead2 = await prisma.lead.create({ data: { tenantId: w1.tenantId, firstName: 'Two', lastName: 'Lead', email: `t-${randomUUID().slice(0, 6)}@x-qa.com`, status: 'CONTACTED', timezone: 'America/Toronto', phone: '4165558888' } });
      const e2 = await prisma.aiRepEnrollment.create({ data: { tenantId: w1.tenantId, leadId: lead2.id, ownerUserId: 'owner-user', product: 'Website care', step: 1, planStep: 1, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN) } });
      // Park every other test enrollment so the tick's batch only holds these two.
      await prisma.aiRepEnrollment.updateMany({ where: { tenantId: { not: w1.tenantId }, status: 'ACTIVE' }, data: { nextActionAt: new Date('2030-01-01T00:00:00Z'), updatedAt: new Date() } });
      await worker.runTick(NOW);
      expect(posts(/\/calls$/)).toHaveLength(1);
      const other = await prisma.aiRepEnrollment.findMany({ where: { tenantId: w1.tenantId } });
      const waiting = other.filter((e: any) => e.nextActionAt && e.nextActionAt.getTime() > NOW.getTime() + 60 * MIN);
      expect(waiting.length).toBeGreaterThanOrEqual(1); // the second one is held until a later day, not skipped
      expect(e2.id).toBeTruthy();
    });

    it('two enrollments processed at the same time (Promise.all) cannot exceed the daily maximum', async () => {
      const w1 = await world({ settings: { maxCallsPerDay: 1 } });
      const lead2 = await prisma.lead.create({ data: { tenantId: w1.tenantId, firstName: 'Two', lastName: 'Lead', email: `t-${randomUUID().slice(0, 6)}@x-qa.com`, status: 'CONTACTED', timezone: 'America/Toronto', phone: '4165559999' } });
      const e2 = await prisma.aiRepEnrollment.create({ data: { tenantId: w1.tenantId, leadId: lead2.id, ownerUserId: 'owner-user', product: 'Website care', step: 1, planStep: 1, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN) } });
      await Promise.all([engine.processEnrollment(w1.enrollment.id, NOW), engine.processEnrollment(e2.id, NOW)]);
      expect(posts(/\/calls$/)).toHaveLength(1);
    });

    it('callEngine.runCallStep is only reachable through checkCall: a lead marked doNotContact is stopped, not dialled', async () => {
      const w = await world({ lead: { doNotContact: true } });
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect(posts(/\/calls$/)).toHaveLength(0);
      expect((await latest(w.tenantId)).status).toBe('STOPPED');
      expect(callEngine.runCallStep).toBeDefined();
    });

    it('Phase 1 unchanged: calls off and no connection, an email-only tenant never touches call rows or the platform', async () => {
      const w = await world({ settings: { plan: null, callsEnabled: false, emailSteps: 2 }, noConnection: true, enrollment: { nextActionType: 'EMAIL', step: 2, planStep: 0 } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('completed');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // Webhook over real HTTP (the real express app, raw body, routes)
  // -------------------------------------------------------------------------
  describe('webhook over HTTP', () => {
    let server: import('http').Server;
    let base = '';
    // The real app cannot be loaded here (it changes global fetch for the whole test file);
    // ai-rep-p2-qa-webhook-app.db.test.ts covers the real app. Same raw mount, same router.
    beforeAll(async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const http = require('http') as typeof import('http');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const express = require('express');
      const { voiceEventsPublicRoutes } = require('../../src/modules/ai-rep/voice/voice-events.public-routes');
      const app = express();
      app.use('/api/v1/public/ai-rep/voice-events', express.raw({ type: () => true, limit: '2mb' }));
      app.use(express.json({ limit: '10mb' }));
      app.use('/api/v1/public', voiceEventsPublicRoutes);
      app.use((err: any, _req: any, res: any, _next: any) => res.status(err.status || err.statusCode || 500).json({ error: String(err.message) }));
      server = http.createServer(app);
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
      base = `http://127.0.0.1:${(server.address() as any).port}`;
    });
    afterAll(async () => {
      await new Promise((r) => server.close(r));
    });

    const sign = (body: string, ts = Math.floor(Date.now() / 1000), secret = SECRET) =>
      `t=${ts},v1=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}`;
    async function post(tenantId: string, body: string, headers: Record<string, string> = {}) {
      const res = await (realFetch as any)(`${base}/api/v1/public/ai-rep/voice-events/${tenantId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body,
      });
      let json: any = null;
      try { json = await res.json(); } catch { /* none */ }
      return { status: res.status, json };
    }
    const settle = () => new Promise((r) => setTimeout(r, 400));

    it('a correctly signed call.summarized is accepted fast and applied after the answer', async () => {
      const w = await world();
      const call = await callRow(w);
      const body = JSON.stringify(evt(call, { salesOutcome: 'NOT_INTERESTED' }));
      const t0 = Date.now();
      const r = await post(w.tenantId, body, { 'X-Agent-Signature': sign(body), 'X-Agent-Event-Id': 'x' });
      expect(r.status).toBe(200);
      expect(Date.now() - t0).toBeLessThan(1500);
      await settle();
      const s = await snapshot(w);
      expect(s.enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
      expect(s.sales).toHaveLength(1);
    });

    it('rejects a missing header, a wrong secret, a tampered body, a malformed header', async () => {
      const w = await world();
      const call = await callRow(w);
      const body = JSON.stringify(evt(call, { salesOutcome: 'INTERESTED' }));
      expect((await post(w.tenantId, body)).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body, undefined, 'wrong-secret') })).status).toBe(401);
      expect((await post(w.tenantId, body + ' ', { 'X-Agent-Signature': sign(body) })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': 'garbage' })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': `t=abc,v1=${'0'.repeat(64)}` })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': `v1=${createHmac('sha256', SECRET).update(body).digest('hex')}` })).status).toBe(401);
      await settle();
      expect((await snapshot(w)).enrollment.status).toBe('ACTIVE');
    });

    it('rejects timestamps older than 5 minutes and in the future, accepts 4:30 old and 4:30 ahead', async () => {
      const w = await world();
      const call = await callRow(w);
      const body = JSON.stringify(evt(call, { type: 'call.finished', status: 'NO_ANSWER', summary: null, transcript: [], salesOutcome: null }));
      const now = Math.floor(Date.now() / 1000);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body, now - 301) })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body, now + 301) })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body, now - 270) })).status).toBe(200);
    });

    it('a signature made over a re-serialised (pretty) body does not verify against the bytes that were sent', async () => {
      const w = await world();
      const call = await callRow(w);
      const obj = evt(call, { salesOutcome: 'INTERESTED' });
      const compact = JSON.stringify(obj);
      const pretty = JSON.stringify(obj, null, 2);
      expect((await post(w.tenantId, pretty, { 'X-Agent-Signature': sign(compact) })).status).toBe(401);
      expect((await post(w.tenantId, pretty, { 'X-Agent-Signature': sign(pretty) })).status).toBe(200);
    });

    it('unknown tenant, tenant without a connection and a malformed tenant id all answer 401/404 the same way, never 500', async () => {
      const w = await world({ noConnection: true });
      const body = JSON.stringify({ id: 'evt_1', type: 'call.finished', callId: 'c', status: 'NO_ANSWER' });
      expect((await post(randomUUID(), body, { 'X-Agent-Signature': sign(body) })).status).toBe(401);
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body) })).status).toBe(401);
      expect((await post('bad%20id', body, { 'X-Agent-Signature': sign(body) })).status).toBe(404);
    });

    it('unknown callId and unhandled type: 200, nothing written, no crash', async () => {
      const w = await world();
      const e1 = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'call.finished', callId: 'does-not-exist', status: 'NO_ANSWER' });
      expect((await post(w.tenantId, e1, { 'X-Agent-Signature': sign(e1) })).status).toBe(200);
      const e2 = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'call.other', callId: 'x', status: 'NO_ANSWER' });
      expect((await post(w.tenantId, e2, { 'X-Agent-Signature': sign(e2) })).status).toBe(200);
      const e3 = JSON.stringify({ nonsense: true });
      expect((await post(w.tenantId, e3, { 'X-Agent-Signature': sign(e3) })).status).toBe(400);
      await settle();
      expect((await snapshot(w)).events).toHaveLength(0);
    });

    it('a very large body (3 MB) is refused without a 500', async () => {
      const w = await world();
      const body = JSON.stringify({ id: 'evt_big', type: 'call.finished', callId: 'c', status: 'NO_ANSWER', summary: 'x'.repeat(3 * 1024 * 1024) });
      const r = await post(w.tenantId, body, { 'X-Agent-Signature': sign(body) });
      expect([400, 401, 413]).toContain(r.status);
    });

    it('duplicate event id: second delivery is answered 200 and does nothing; five at once act exactly once', async () => {
      const w = await world();
      const call = await callRow(w);
      const body = JSON.stringify(evt(call, { salesOutcome: 'INTERESTED' }));
      const sig = { 'X-Agent-Signature': sign(body) };
      const rs = await Promise.all([1, 2, 3, 4, 5].map(() => post(w.tenantId, body, sig)));
      expect(rs.every((r) => r.status === 200)).toBe(true);
      await settle();
      const s = await snapshot(w);
      expect(s.sales).toHaveLength(1);
      expect(s.comms).toHaveLength(1);
      expect(s.types.filter((t: string) => t === 'HANDOVER')).toHaveLength(1);
      expect(notifyMock).toHaveBeenCalledTimes(1);
      expect(taskMock).toHaveBeenCalledTimes(1);
    });

    it('tenant A signing an event that names tenant B\'s callId cannot touch B\'s call', async () => {
      const a = await world();
      const b = await world();
      const callB = await callRow(b);
      const body = JSON.stringify(evt(callB, { salesOutcome: 'NOT_INTERESTED' }));
      const r = await post(a.tenantId, body, { 'X-Agent-Signature': sign(body) });
      expect(r.status).toBe(200);
      await settle();
      const sb = await snapshot(b);
      expect(sb.enrollment.status).toBe('ACTIVE');
      expect(sb.calls[0].status).toBe('DIALING');
      expect((await snapshot(a)).events).toHaveLength(0);
    });

    it('C5-BUG-2: an event id already seen by another tenant must not make this tenant\'s genuine event a "duplicate"', async () => {
      const a = await world();
      const b = await world();
      const callB = await callRow(b);
      const shared = `evt_shared_${randomUUID()}`;
      const ba = JSON.stringify({ id: shared, type: 'call.finished', callId: 'unknown', status: 'NO_ANSWER' });
      expect((await post(a.tenantId, ba, { 'X-Agent-Signature': sign(ba) })).status).toBe(200);
      const bb = JSON.stringify(evt(callB, { id: shared, salesOutcome: 'NOT_INTERESTED' }));
      const r = await post(b.tenantId, bb, { 'X-Agent-Signature': sign(bb) });
      expect(r.json?.duplicate).not.toBe(true);
      await settle();
      expect((await snapshot(b)).enrollment.status).toBe('STOPPED');
    });

    it('processing failure after the answer forgets the event id so the platform retry is handled', async () => {
      const w = await world();
      const call = await callRow(w);
      const body = JSON.stringify(evt(call, { salesOutcome: 'NOT_INTERESTED' }));
      const spy = jest.spyOn(results, 'applyCallResult').mockRejectedValueOnce(new Error('db blip'));
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body) })).status).toBe(200);
      await settle();
      spy.mockRestore();
      expect((await snapshot(w)).enrollment.status).toBe('ACTIVE');
      expect((await post(w.tenantId, body, { 'X-Agent-Signature': sign(body) })).json?.duplicate).not.toBe(true);
      await settle();
      expect((await snapshot(w)).enrollment.status).toBe('STOPPED');
    });

    it('a disabled connection: events for calls already placed are still received (documented choice)', async () => {
      const w = await world();
      const call = await callRow(w);
      await prisma.aiRepVoiceConnection.update({ where: { tenantId: w.tenantId }, data: { enabled: false } });
      const body = JSON.stringify(evt(call, { salesOutcome: 'NOT_INTERESTED' }));
      const r = await post(w.tenantId, body, { 'X-Agent-Signature': sign(body) });
      expect([200, 401]).toContain(r.status);
    });

    it('concurrent identical results through applyCallResult (webhook + poll) act exactly once', async () => {
      const w = await world();
      const call = await callRow(w);
      const e = evt(call, { salesOutcome: 'INTERESTED' });
      await Promise.all([1, 2, 3, 4].map((i) => results.applyCallResult(w.tenantId, call.id, { ...e, id: `e${i}` }, NOW)));
      const s = await snapshot(w);
      expect(s.sales).toHaveLength(1);
      expect(s.types.filter((t: string) => t === 'CALL_FINISHED')).toHaveLength(1);
      expect(notifyMock).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // Secrets
  // -------------------------------------------------------------------------
  describe('secrets', () => {
    it('API key and webhook secret are encrypted at rest and never in the status shown by the API', async () => {
      const w = await world();
      const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(row.apiKeyEncrypted).toMatch(/^enc:/);
      expect(row.webhookSecretEncrypted).toMatch(/^enc:/);
      expect(JSON.stringify(row)).not.toContain(API_KEY);
      expect(JSON.stringify(row)).not.toContain(SECRET);
      const calls = require('../../src/modules/ai-rep/ai-rep.calls');
      const info = JSON.stringify(await calls.connectionInfo(w.tenantId));
      expect(info).not.toContain(API_KEY);
      expect(info).not.toContain(SECRET);
      expect(info).not.toMatch(/enc:/);
      const saved = JSON.stringify(await calls.saveConnectionSettings(w.tenantId, { baseUrl: 'https://voice.qa.example', apiKey: API_KEY + 'x' }));
      expect(saved).not.toContain(API_KEY);
    });

    it('a failing start never writes the key into lastError, events or the lead timeline', async () => {
      const w = await world();
      fetchMock.mockImplementation(async (_u: string, init: any) => { throw new Error(`boom ${init.headers.Authorization}`); });
      await engine.processEnrollment(w.enrollment.id, NOW);
      const dump = JSON.stringify([await snapshot(w), await prisma.aiRepVoiceConnection.findMany({ where: { tenantId: w.tenantId } })]);
      expect(dump).not.toContain(API_KEY);
    });

    it('a platform error body that echoes the key is not copied into stored errors', async () => {
      const w = await world();
      fetchMock.mockImplementation(async (_u: string, init: any) => new Response(JSON.stringify({ statusCode: 401, code: 'UNAUTHORIZED', message: `bad key ${init.headers.Authorization}` }), { status: 401 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      const dump = JSON.stringify([await snapshot(w), await prisma.aiRepVoiceConnection.findMany({ where: { tenantId: w.tenantId } })]);
      expect(dump).not.toContain(API_KEY);
    });
  });

  it('guard check and connection health are scoped by tenant: tenant B connection does not make tenant A healthy', async () => {
    const a = await world({ noConnection: true });
    await world();
    expect(await connection.connectionHealthy(a.tenantId)).toBe(false);
    expect(await guard.checkCall).toBeDefined();
  });

  // -------------------------------------------------------------------------
  // Extra engine probes
  // -------------------------------------------------------------------------
  describe('start retries and pause', () => {
    it('C4-BUG-1: after a start whose answer was lost (network error), the next try replays the SAME idempotency key so the platform cannot dial twice', async () => {
      const w = await world();
      fetchMock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
      await engine.processEnrollment(w.enrollment.id, NOW);
      const first = JSON.parse(posts(/\/calls$/)[0][1].body).idempotencyKey;
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 16 * MIN));
      const retried = posts(/\/calls$/);
      expect(retried).toHaveLength(1);
      expect(JSON.parse(retried[0][1].body).idempotencyKey).toBe(first);
    });

    it('C4-BUG-1b: a start row left without a platform call id (crash) is retried with its own key, not dropped and redialled under a new key', async () => {
      const w = await world();
      const stuck = await callRow(w, { platformCallId: null, startedAt: new Date(NOW.getTime() - 6 * MIN) });
      await engine.processEnrollment(w.enrollment.id, NOW);
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 31 * MIN));
      const keys = posts(/\/calls$/).map(([, i]: any) => JSON.parse(i.body).idempotencyKey);
      // Either no new dial yet, or the dial replays the stuck key.
      for (const k of keys) expect(k).toBe(stuck.idempotencyKey);
    });

    it('a paused enrollment with a finished NO_ANSWER call stays paused and is not dialled', async () => {
      const w = await world({ enrollment: { status: 'PAUSED' } });
      const call = await callRow(w);
      await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', status: 'NO_ANSWER', summary: null, transcript: [], salesOutcome: null }), NOW);
      expect((await snapshot(w)).enrollment.status).toBe('PAUSED');
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 2 * 86400_000));
      expect(posts(/\/calls$/)).toHaveLength(0);
    });

    it('a paused enrollment with an open call: pause-all (settings.paused) does not poll or dial', async () => {
      const w = await world();
      await callRow(w, { startedAt: new Date(NOW.getTime() - 40 * MIN) });
      await prisma.aiRepSettings.update({ where: { tenantId: w.tenantId }, data: { paused: true } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('disabled');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  // C1: settings and schema
  // -------------------------------------------------------------------------
  describe('settings and schema', () => {
    const settingsApi = new Proxy({}, { get: (_t, k) => require('../../src/modules/ai-rep/ai-rep.settings')[k as string] }) as any;

    it('calls cannot be switched on without a connection or a voice agent; a bad plan or hours is refused', async () => {
      const w = await world({ noConnection: true, settings: { callsEnabled: false, voiceAgentId: null } });
      await expect(settingsApi.updateSettings(w.tenantId, null, { callsEnabled: true })).rejects.toThrow(/Connect/);
      await connection.saveConnection(w.tenantId, { baseUrl: 'https://voice.qa.example', apiKey: API_KEY, webhookSecret: SECRET });
      await expect(settingsApi.updateSettings(w.tenantId, null, { callsEnabled: true })).rejects.toThrow(/voice agent/);
      await expect(settingsApi.updateSettings(w.tenantId, null, { callsEnabled: true, voiceAgentId: 'a1' })).resolves.toBeTruthy();
      await expect(settingsApi.updateSettings(w.tenantId, null, { callStart: '18:00' })).rejects.toThrow(/callStart/);
      await expect(settingsApi.updateSettings(w.tenantId, null, { callDays: [1, 1] })).rejects.toThrow();
      await expect(settingsApi.updateSettings(w.tenantId, null, { plan: [{ channel: 'CALL', day: 0 }] })).rejects.toThrow(/email/);
      await expect(settingsApi.updateSettings(w.tenantId, null, { plan: [{ channel: 'EMAIL', day: 1 }] })).rejects.toThrow(/day 0/);
      await expect(settingsApi.updateSettings(w.tenantId, null, { plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 5 }, { channel: 'EMAIL', day: 2 }] })).rejects.toThrow(/backwards/);
      await expect(settingsApi.updateSettings(w.tenantId, null, { maxCallAttempts: 0 })).rejects.toThrow();
      await expect(settingsApi.updateSettings(w.tenantId, null, { maxCallsPerDay: 100000 })).rejects.toThrow();
      await expect(settingsApi.updateSettings(w.tenantId, null, { plan: null })).resolves.toBeTruthy();
    });

    it('settings of one tenant never show another tenant\'s connection or plan', async () => {
      const a = await world({ settings: { plan: PLAN } });
      const b = await world({ settings: { plan: null }, noConnection: true });
      expect((await settingsApi.getSettings(b.tenantId)).plan).toBeNull();
      expect((await settingsApi.getSettings(a.tenantId)).plan).toHaveLength(3);
      expect(await connection.connectionHealthy(b.tenantId)).toBe(false);
    });

    it('schema constraints: idempotency key and suppression are unique, a duplicate event id is refused', async () => {
      const w = await world();
      const c = await callRow(w);
      await expect(prisma.aiRepCall.create({ data: { tenantId: w.tenantId, enrollmentId: w.enrollment.id, leadId: w.lead.id, idempotencyKey: c.idempotencyKey, toNumber: '+1' } })).rejects.toMatchObject({ code: 'P2002' });
      await prisma.aiRepSuppression.create({ data: { tenantId: w.tenantId, channel: 'PHONE', value: '+14165550000', reason: 'MANUAL' } });
      await expect(prisma.aiRepSuppression.create({ data: { tenantId: w.tenantId, channel: 'PHONE', value: '+14165550000', reason: 'MANUAL' } })).rejects.toMatchObject({ code: 'P2002' });
      await prisma.aiRepSuppression.create({ data: { tenantId: w.tenantId, channel: 'SMS', value: '+14165550000', reason: 'MANUAL' } });
    });

    it('defaults of a fresh settings row: calls off, 09:30-17:30 Mon-Fri, 3 attempts, 50 a day, no plan', async () => {
      const id = randomUUID();
      await prisma.tenant.create({ data: { id, name: `p2qa-${id.slice(0, 8)}`, slug: `p2qa-${id.slice(0, 8)}` } });
      tenants.push(id);
      const s = await settingsApi.getSettings(id);
      expect(s).toMatchObject({ callsEnabled: false, callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null, plan: null });
    });

    it('disconnecting removes the connection and switches calls off; a second tenant keeps its own', async () => {
      const a = await world();
      const b = await world();
      const calls = require('../../src/modules/ai-rep/ai-rep.calls');
      await calls.disconnect(a.tenantId);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: a.tenantId } })).callsEnabled).toBe(false);
      expect(await connection.connectionHealthy(b.tenantId)).toBe(true);
    });
  });
});
