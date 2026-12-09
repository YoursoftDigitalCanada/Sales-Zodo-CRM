/**
 * QA (channels, round 3): Phase 2 call start against the platform's final contract (docs/crm-provisioning.md, round 2 contract changes),
 * on a real throwaway database. HTTP to the platform is mocked. Opt-in: AI_REP_P3_QA_DB=1, DATABASE_URL = .../zodo_p3_qa_backend...
 * Platform facts these tests rely on (read in the platform source): 503 CALL_UNCONFIRMED {details:{callId,status}}, 409 CALL_UNCONFIRMED_PENDING,
 * 422 TWILIO_ACCOUNT_PROBLEM, and a destination refused by Twilio comes back as a plain 400 {statusCode, message, error} with NO code.
 */
import { randomUUID } from 'crypto';

const notifyMock = jest.fn().mockResolvedValue(undefined);
const taskMock = jest.fn().mockResolvedValue({ id: 'task-1' });
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/voice/voice-address', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/voice/voice-address'),
  guardedFetch: (...a: unknown[]) => (global as any).__r3Fetch(...a),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: (...a: unknown[]) => notifyMock(...a) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: (...a: unknown[]) => taskMock(...a) } }));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  countTokens: jest.fn().mockResolvedValue(undefined),
  openai: () => ({
    chat: { completions: { create: jest.fn().mockResolvedValue({ choices: [{ message: { content: JSON.stringify({ history: 'Emailed once.', product: 'Website care', reason: 'fit' }), refusal: null } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }) } },
  }),
}));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const SECRET = 'whsec_qa_r3_secret_value';
const API_KEY = 'zk_qa_r3_key_value_123456';
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
const MIN = 60_000;
const PLATFORM = 'https://voice.qa.example';
const KNOWLEDGE = { pitch: 'We keep websites fast.', products: [{ name: 'Website care', description: 'Monthly updates' }], callToAction: 'a 15-minute call', neverSay: [] };
const PLAN = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 3 }];

d('CH QA round 3: call start answers of the platform', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const results = require('../../src/modules/ai-rep/ai-rep.call-results');
  const callEngine = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const engine = require('../../src/modules/ai-rep/ai-rep.engine');
  const connection = require('../../src/modules/ai-rep/voice/voice-connection');
  const health = require('../../src/modules/ai-rep/voice/voice-health');
  const prov = require('../../src/modules/ai-rep/voice/voice-provisioning');
  /* eslint-enable @typescript-eslint/no-var-requires */

  const tenants: string[] = [];
  let seq = 0;
  const fetchMock = jest.fn();
  (global as any).__r3Fetch = fetchMock;
  const keep = { ...process.env };
  type Reply = { status: number; body?: unknown };
  let startReply: () => Reply = () => ({ status: 200, body: { callId: `plat-${randomUUID().slice(0, 8)}`, status: 'DIALING' } });
  const starts = () => fetchMock.mock.calls.filter(([u, i]: any) => (i?.method || 'GET') === 'POST' && /\/calls$/.test(String(u)));
  const handler = async (url: string, init: any) => {
    const method = init?.method || 'GET';
    if (method === 'POST' && /\/calls$/.test(url)) {
      const r = startReply();
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    }
    if (method === 'GET' && /\/calls\/[^/]+$/.test(url)) return new Response(JSON.stringify({ callId: url.split('/').pop(), status: 'DIALING' }), { status: 200 });
    if (method === 'PUT' && /\/tenants\/[^/]+\/twilio$/.test(url)) return new Response(JSON.stringify({ connected: true, outboundNumber: '+14165550100', readiness: { canPlaceCalls: true, problems: [] } }), { status: 200 });
    return new Response('{}', { status: 200 });
  };
  const plain = (status: number, message: string, code?: string, details?: unknown) => ({ status, body: { statusCode: status, message, ...(code ? { code } : {}), ...(details ? { details } : {}), error: 'x' } });

  beforeAll(() => {
    process.env.AI_VOICE_PLATFORM_URL = PLATFORM;
    process.env.CRM_PROVISIONING_SECRET = 'ch-qa-provisioning-secret-0123456789abcdef';
    process.env.PUBLIC_API_URL = 'https://api.ch-qa.example';
  });
  afterAll(async () => {
    for (const k of ['AI_VOICE_PLATFORM_URL', 'CRM_PROVISIONING_SECRET']) {
      if (keep[k] === undefined) delete process.env[k];
      else process.env[k] = keep[k];
    }
    for (const t of tenants) {
      for (const m of ['aiRepCall', 'aiRepEvent', 'aiRepEnrollment', 'aiRepSuppression', 'aiRepWebhookEvent', 'aiRepVoiceConnection', 'aiRepSettings', 'communicationLog', 'salesCall', 'lead', 'tenantSettings']) await prisma[m].deleteMany({ where: { tenantId: t } });
      await prisma.tenant.deleteMany({ where: { id: t } });
    }
    await prisma.$disconnect();
  });
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(handler);
    notifyMock.mockClear();
    taskMock.mockClear();
    startReply = () => ({ status: 200, body: { callId: `plat-${randomUUID().slice(0, 8)}`, status: 'DIALING' } });
  });

  async function world(over: { settings?: any } = {}) {
    seq++;
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `r3c-${id.slice(0, 8)}`, slug: `r3c-${id.slice(0, 8)}` } });
    tenants.push(id);
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true, knowledge: KNOWLEDGE, plan: PLAN, callsEnabled: true, voiceAgentId: 'agent-1', quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], ...(over.settings || {}) } });
    await connection.saveConnection(id, { baseUrl: PLATFORM, apiKey: API_KEY, webhookSecret: SECRET });
    return { tenantId: id, ...(await addLead(id)) };
  }
  async function addLead(tenantId: string) {
    const n = ++seq;
    const lead = await prisma.lead.create({ data: { tenantId, firstName: `Pri${n}`, lastName: 'Shah', companyName: 'Shah Dental', email: `p${n}-${tenantId.slice(0, 6)}@shah-qa.com`, status: 'CONTACTED', timezone: 'America/Toronto', country: 'Canada', phone: `416555${String(1000 + n).slice(-4)}` } });
    const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId, leadId: lead.id, ownerUserId: 'owner-user', status: 'ACTIVE', product: 'Website care', step: 1, planStep: 1, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN), startedAt: new Date(NOW.getTime() - 3 * 86400_000) } });
    return { lead, enrollment };
  }
  const step = (w: { enrollment: { id: string } }, at: Date) => engine.processEnrollment(w.enrollment.id, at);
  const rows = (w: { tenantId: string; enrollment: { id: string } }) => prisma.aiRepCall.findMany({ where: { tenantId: w.tenantId, enrollmentId: w.enrollment.id }, orderBy: { startedAt: 'asc' } });
  const enr = (w: { enrollment: { id: string } }) => prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
  const conn = (tenantId: string) => prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
  const events = async (w: { tenantId: string }) => (await prisma.aiRepEvent.findMany({ where: { tenantId: w.tenantId }, orderBy: { createdAt: 'asc' } })).map((e: any) => e.type);

  // ===========================================================================================================
  describe('503 CALL_UNCONFIRMED', () => {
    const unconfirmed = (callId = 'plat-unc-1') => () => plain(503, 'Twilio gave no readable answer', 'CALL_UNCONFIRMED', { callId, status: 'DIALING' });

    it('the call id is stored, nothing is redialled, the connection is not touched, and the lead keeps its attempts', async () => {
      const w = await world();
      startReply = unconfirmed();
      const r = await step(w, NOW);
      expect(r.outcome).toBe('call_started');
      expect(await rows(w)).toEqual([expect.objectContaining({ platformCallId: 'plat-unc-1', startUnconfirmed: true, resultHandledAt: null, status: 'DIALING' })]);
      expect(await conn(w.tenantId)).toMatchObject({ failureCount: 0, lastError: null });
      expect(notifyMock).not.toHaveBeenCalled();
      expect((await enr(w)).callAttempts ?? 0).toBe(0);
      // a later tick (the platform has not answered yet): no second start, whatever the age up to the poll time
      for (const min of [1, 6, 12, 25]) {
        await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
        await step(w, new Date(NOW.getTime() + min * MIN));
      }
      expect(starts()).toHaveLength(1);
      expect(await rows(w)).toHaveLength(1);
    });
    it('exactly one final outcome when the webhook arrives, also when it is delivered twice and when it races a poll', async () => {
      const w = await world();
      startReply = unconfirmed('plat-unc-2');
      await step(w, NOW);
      const call = (await rows(w))[0];
      const evt = { id: `evt_${randomUUID()}`, type: 'call.summarized', callId: 'plat-unc-2', externalLeadId: w.lead.id, idempotencyKey: call.idempotencyKey, status: 'COMPLETED', durationSeconds: 90, salesOutcome: null, callbackAt: null, summary: 'Talked.', nextAction: null, sentiment: 'neutral', transcript: [], hasRecording: false };
      await Promise.all([results.applyCallResult(w.tenantId, call.id, evt, new Date(NOW.getTime() + 8 * MIN)), results.applyCallResult(w.tenantId, call.id, { ...evt, id: `evt_${randomUUID()}` }, new Date(NOW.getTime() + 8 * MIN))]);
      await results.applyCallResult(w.tenantId, call.id, evt, new Date(NOW.getTime() + 9 * MIN));
      const after = (await rows(w))[0];
      expect(after).toMatchObject({ status: 'COMPLETED', startUnconfirmed: false });
      expect(after.resultHandledAt).not.toBeNull();
      expect((await events(w)).filter((t: string) => t === 'CALL_FINISHED')).toHaveLength(1);
      expect(await prisma.aiRepCall.count({ where: { tenantId: w.tenantId } })).toBe(1);
      expect(starts()).toHaveLength(1);
    });
    it('a webhook that never arrives is bounded: polled from 30 minutes, closed as failed at 60, never redialled before that; then the existing rule (one retry after 30 minutes, a second failure in a row counts)', async () => {
      const w = await world();
      startReply = unconfirmed('plat-unc-3');
      await step(w, NOW);
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
      await step(w, new Date(NOW.getTime() + 31 * MIN)); // polled: platform still says DIALING
      expect((await rows(w))[0].resultHandledAt).toBeNull();
      expect(fetchMock.mock.calls.filter(([u, i]: any) => (i?.method || 'GET') === 'GET' && /\/calls\/plat-unc-3$/.test(String(u)))).toHaveLength(1);
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
      await step(w, new Date(NOW.getTime() + 61 * MIN));
      const r = (await rows(w))[0];
      expect(r).toMatchObject({ status: 'FAILED', startUnconfirmed: false });
      expect(r.resultHandledAt).not.toBeNull();
      const e = await enr(w);
      expect(e.callAttempts ?? 0).toBe(0);
      expect(e.nextActionAt.getTime()).toBe(NOW.getTime() + 61 * MIN + 30 * MIN);
      expect(starts()).toHaveLength(1);
    });
    it('also when nothing is polling the enrollment any more (stopped lead): the orphan sweep settles it', async () => {
      const w = await world();
      startReply = unconfirmed('plat-unc-4');
      await step(w, NOW);
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { status: 'STOPPED', nextActionType: null } });
      await callEngine.settleOrphanCalls(new Date(NOW.getTime() + 65 * MIN), 50);
      const r = (await rows(w))[0];
      expect(r.resultHandledAt).not.toBeNull();
      expect(r.startUnconfirmed).toBe(false);
    });
    it('a call id the platform sends that is not a plain id is not stored (it falls back to the unknown-start path), and a missing id does the same', async () => {
      const w1 = await world();
      startReply = () => plain(503, 'x', 'CALL_UNCONFIRMED', { callId: 'bad id\nwith stuff', status: 'DIALING' });
      await step(w1, NOW);
      expect((await rows(w1))[0].platformCallId).toBeNull();
      const w2 = await world();
      startReply = () => plain(503, 'x', 'CALL_UNCONFIRMED');
      await step(w2, NOW);
      const r = (await rows(w2))[0];
      expect(r.platformCallId).toBeNull();
      expect(r.startUnconfirmed).toBe(true); // the same key is replayed later, the platform returns that call
      expect(await conn(w2.tenantId)).toMatchObject({ failureCount: 0 });
    });
    it('a plain 503 with no code is still an outage (counts against the connection) and is not taken for an unconfirmed call', async () => {
      const w = await world();
      startReply = () => plain(503, 'Service Unavailable');
      await step(w, NOW);
      expect((await conn(w.tenantId)).failureCount).toBe(1);
      expect((await rows(w))[0].platformCallId).toBeNull();
    });
  });

  // ===========================================================================================================
  describe('CH-R3-BUG-3: a start with no answer and no call id (crash) must keep its key for a replay', () => {
    it('the row closed after 5 minutes stays marked unconfirmed, and the next try sends the SAME idempotency key once (never a new key: the call may have been placed)', async () => {
      const w = await world();
      const stuck = await prisma.aiRepCall.create({ data: { tenantId: w.tenantId, enrollmentId: w.enrollment.id, leadId: w.lead.id, attempt: 1, idempotencyKey: `${w.enrollment.id}:attempt-1`, platformCallId: null, toNumber: '+14165551001', status: 'DIALING', startedAt: new Date(NOW.getTime() - 6 * MIN) } });
      await step(w, NOW);
      expect(await prisma.aiRepCall.findUnique({ where: { id: stuck.id } })).toMatchObject({ status: 'FAILED', startUnconfirmed: true, platformCallId: null });
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
      await step(w, new Date(NOW.getTime() + 31 * MIN));
      const posts = starts();
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0][1].body).idempotencyKey).toBe(stuck.idempotencyKey);
    });
  });

  // ===========================================================================================================
  describe('409 CALL_UNCONFIRMED_PENDING', () => {
    const pending = () => plain(409, 'An earlier call to this number is still being confirmed', 'CALL_UNCONFIRMED_PENDING', { callId: 'plat-other' });
    it('no attempt is burned, the connection and the daily count are untouched, and it is looked at again in 5 minutes', async () => {
      const w = await world({ settings: { maxCallsPerDay: 1 } });
      startReply = pending;
      const r = await step(w, NOW);
      expect(r).toMatchObject({ outcome: 'retry_later', detail: 'call_unconfirmed_pending' });
      const e = await enr(w);
      expect(e.callAttempts ?? 0).toBe(0);
      expect(e.status).toBe('ACTIVE');
      expect(e.nextActionAt.getTime()).toBe(NOW.getTime() + 5 * MIN);
      expect(await conn(w.tenantId)).toMatchObject({ failureCount: 0, lastError: null });
      expect(notifyMock).not.toHaveBeenCalled();
      // the daily slot was given back: another lead of the same business can still be called (maximum is 1 a day)
      startReply = () => ({ status: 200, body: { callId: 'plat-ok', status: 'DIALING' } });
      const other = await addLead(w.tenantId);
      expect((await step(other, NOW)).outcome).toBe('call_started');
    });
    it('round 4: a replayed unconfirmed start that gets 409 keeps its one row (still unconfirmed, same key) and never adds rows, however many re-checks', async () => {
      const w = await world();
      const stuck = await prisma.aiRepCall.create({ data: { tenantId: w.tenantId, enrollmentId: w.enrollment.id, leadId: w.lead.id, attempt: 1, idempotencyKey: `${w.enrollment.id}:attempt-1`, platformCallId: null, toNumber: '+14165551001', status: 'DIALING', startedAt: new Date(NOW.getTime() - 6 * MIN) } });
      startReply = pending;
      let at = NOW;
      for (let i = 0; i < 12; i++) { await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(at.getTime() - MIN) } }); await step(w, at); at = new Date(at.getTime() + 31 * MIN); }
      const all = await rows(w);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe(stuck.id);
      expect((await enr(w)).callAttempts ?? 0).toBe(0);
      for (const c of starts()) expect(JSON.parse(c[1].body).idempotencyKey).toBe(stuck.idempotencyKey);
    });
    it('every re-check is the same and leaves no CANCELLED row: after 40 answers in a row (3+ hours) the lead is still ACTIVE with 0 attempts. It never gives up on its own; only the platform settling it ends it (the platform bounds that to 10 minutes)', async () => {
      const w = await world();
      startReply = pending;
      let at = NOW;
      for (let i = 0; i < 40; i++) {
        const r = await step(w, at);
        expect(r.detail).toBe('call_unconfirmed_pending');
        at = new Date(at.getTime() + 5 * MIN);
      }
      const all = await rows(w);
      expect((await enr(w)).callAttempts ?? 0).toBe(0);
      expect(all).toHaveLength(0); // round 4: a re-check leaves no row behind
      expect(starts()).toHaveLength(40);
      startReply = () => ({ status: 200, body: { callId: 'plat-late', status: 'DIALING' } });
      expect((await step(w, at)).outcome).toBe('call_started'); // as soon as the platform lets it, it dials
    });
  });

  // ===========================================================================================================
  describe('422 TWILIO_ACCOUNT_PROBLEM', () => {
    const problem = () => plain(422, 'The Twilio account is not active (it may be suspended or closed).', 'TWILIO_ACCOUNT_PROBLEM');
    it('calling is paused for the business only, one notice to the owner however many leads hit it, no lead attempt used, no further start while paused', async () => {
      const a = await world();
      const a2 = await addLead(a.tenantId);
      const b = await world();
      startReply = problem;
      const r1 = await step(a, NOW);
      expect(r1).toMatchObject({ outcome: 'retry_later', detail: 'twilio_account_problem' });
      expect(await conn(a.tenantId)).toMatchObject({ failureCount: connection.VOICE_MAX_FAILURES });
      expect((await conn(a.tenantId)).lastError).toMatch(/^Twilio account problem/);
      expect(notifyMock).toHaveBeenCalledTimes(1);
      expect(notifyMock.mock.calls[0][0].title).toMatch(/Twilio account problem/);
      expect((await enr(a)).callAttempts ?? 0).toBe(0);
      const startsBefore = starts().length;
      const r2 = await step(a2, NOW); // second lead of the same business: held back by the pause, no request
      expect(r2.outcome).toBe('retry_later');
      expect(starts()).toHaveLength(startsBefore);
      expect(notifyMock).toHaveBeenCalledTimes(1);
      // another business is untouched
      startReply = () => ({ status: 200, body: { callId: 'plat-b', status: 'DIALING' } });
      expect((await step(b, NOW)).outcome).toBe('call_started');
      expect(await conn(b.tenantId)).toMatchObject({ failureCount: 0, lastError: null });
    });
    it('the automatic health check does not undo it, however often it runs; only connecting the number again does, and then calls start', async () => {
      const a = await world();
      startReply = problem;
      await step(a, NOW);
      fetchMock.mockClear();
      for (const h of [1, 2, 5, 24]) await health.recoverVoiceConnections(new Date(NOW.getTime() + h * 60 * MIN), 50);
      expect(fetchMock.mock.calls.filter(([u]: any) => /\/health/.test(String(u)) && String(u).startsWith(PLATFORM))).toHaveLength(0);
      expect((await conn(a.tenantId)).failureCount).toBe(connection.VOICE_MAX_FAILURES);
      await prov.connectNumber(a.tenantId, { accountSid: `AC${'c'.repeat(32)}`, authToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', phoneNumber: '+14165550100' });
      expect(await conn(a.tenantId)).toMatchObject({ failureCount: 0, lastError: null });
      startReply = () => ({ status: 200, body: { callId: 'plat-after', status: 'DIALING' } });
      await prisma.aiRepEnrollment.update({ where: { id: a.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
      expect((await step(a, new Date(NOW.getTime() + 25 * 60 * MIN))).outcome).toBe('call_started');
    });
    it('connecting a number for another business never clears this business\'s pause; an ordinary outage pause (not Twilio) is still cleared by the health check', async () => {
      const a = await world();
      const b = await world();
      startReply = problem;
      await step(a, NOW);
      await prov.connectNumber(b.tenantId, { accountSid: `AC${'d'.repeat(32)}`, authToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', phoneNumber: '+14165550101' });
      expect((await conn(a.tenantId)).failureCount).toBe(connection.VOICE_MAX_FAILURES);
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: b.tenantId }, data: { failureCount: connection.VOICE_MAX_FAILURES, lastError: 'platform down', lastHealthCheckAt: null } });
      await health.recoverVoiceConnections(new Date(NOW.getTime() + 60 * MIN), 50);
      expect((await conn(b.tenantId)).failureCount).toBe(0);
      expect((await conn(a.tenantId)).failureCount).toBe(connection.VOICE_MAX_FAILURES);
    });
    it('round 4: the account-problem notice has its own kind: it is not swallowed by an outage notice, and a reconnect resets it so a second problem is announced again', async () => {
      const a = await world();
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: a.tenantId }, data: { pausedNotifiedAt: new Date(NOW.getTime() - MIN) } }); // an outage notice went out a minute ago
      startReply = problem;
      await step(a, NOW);
      expect(notifyMock).toHaveBeenCalledTimes(1);
      await step(a, new Date(NOW.getTime() + 20 * MIN));
      expect(notifyMock).toHaveBeenCalledTimes(1); // once, without a reconnect
      await prov.connectNumber(a.tenantId, { accountSid: `AC${'e'.repeat(32)}`, authToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', phoneNumber: '+14165550102' });
      expect(await conn(a.tenantId)).toMatchObject({ failureCount: 0, lastError: null, pausedAt: null, accountNotifiedAt: null });
      await prisma.aiRepEnrollment.update({ where: { id: a.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
      await step(a, new Date(NOW.getTime() + 40 * MIN));
      expect(notifyMock).toHaveBeenCalledTimes(2);
      expect((await conn(a.tenantId)).lastError).toMatch(/^Twilio account problem/);
    });
    it('CH-R4-BUG-2 (low): after the health check resumed calling, the next pause reports the time of the new pause, not of the old one', async () => {
      const b = await world();
      startReply = () => plain(503, 'down');
      for (let i = 0; i < 3; i++) { await prisma.aiRepEnrollment.update({ where: { id: b.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } }); await step(b, new Date(NOW.getTime() + i * 30 * MIN)); }
      const first = (await prov.getProvisioningStatus(b.tenantId)).pause.since as Date;
      expect(first).not.toBeNull();
      await health.recoverVoiceConnections(new Date(NOW.getTime() + 5 * 60 * MIN), 50);
      expect((await prov.getProvisioningStatus(b.tenantId)).pause.paused).toBe(false);
      await new Promise((r) => setTimeout(r, 30));
      // a second lead, the next day inside calling hours (the first lead has used its replays of an unanswered start)
      const b2 = await addLead(b.tenantId);
      for (let i = 0; i < 3; i++) { await prisma.aiRepEnrollment.update({ where: { id: b2.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } }); await step(b2, new Date(NOW.getTime() + 24 * 60 * MIN + i * 30 * MIN)); }
      const second = (await prov.getProvisioningStatus(b.tenantId)).pause;
      expect(second.paused).toBe(true);
      expect((second.since as Date).getTime()).toBeGreaterThan(first.getTime());
    });
    it('round 4: getProvisioningStatus tells an account problem from an ordinary outage, with the time it began, and neither once resumed', async () => {
      const a = await world();
      const b = await world();
      startReply = problem;
      await step(a, NOW);
      let st = await prov.getProvisioningStatus(a.tenantId);
      expect(st.pause).toMatchObject({ paused: true, kind: 'TWILIO_ACCOUNT_PROBLEM' });
      expect(st.pause.since).not.toBeNull();
      expect(String(st.pause.reason)).toMatch(/not active|suspended|closed/i);
      expect((await prov.getProvisioningStatus(b.tenantId)).pause.paused).toBe(false);
      startReply = () => plain(503, 'down');
      for (let i = 0; i < 3; i++) { await prisma.aiRepEnrollment.update({ where: { id: b.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } }); await step(b, new Date(NOW.getTime() + i * 30 * MIN)); }
      st = await prov.getProvisioningStatus(b.tenantId);
      expect(st.pause).toMatchObject({ paused: true, kind: 'OUTAGE', reason: null });
      await health.recoverVoiceConnections(new Date(NOW.getTime() + 5 * 60 * MIN), 50);
      expect((await prov.getProvisioningStatus(b.tenantId)).pause.paused).toBe(false);
      await prov.connectNumber(a.tenantId, { accountSid: `AC${'f'.repeat(32)}`, authToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', phoneNumber: '+14165550103' });
      expect((await prov.getProvisioningStatus(a.tenantId)).pause.paused).toBe(false);
    });
  });

  // ===========================================================================================================
  describe('429 RATE_LIMITED', () => {
    it('backs off 10 minutes, burns no attempt, never touches the connection or the owner, and calls resume when the platform lets it', async () => {
      const w = await world();
      startReply = () => plain(429, 'Too many requests', 'RATE_LIMITED');
      let at = NOW;
      for (let i = 0; i < 8; i++) {
        const r = await step(w, at);
        expect(r).toMatchObject({ outcome: 'retry_later', detail: 'rate_limited' });
        expect((await enr(w)).nextActionAt.getTime()).toBe(at.getTime() + 10 * MIN);
        at = new Date(at.getTime() + 10 * MIN);
      }
      expect((await enr(w)).callAttempts ?? 0).toBe(0);
      expect(await conn(w.tenantId)).toMatchObject({ failureCount: 0, lastError: null });
      expect(notifyMock).not.toHaveBeenCalled();
      startReply = () => ({ status: 200, body: { callId: 'plat-rl', status: 'DIALING' } });
      expect((await step(w, at)).outcome).toBe('call_started');
    });
    it('a plain 429 with no code is still BUSY (5 minutes); RATE_LIMITED is not confused with a live-call BUSY', async () => {
      const w = await world();
      startReply = () => plain(429, 'busy');
      expect((await step(w, NOW)).detail).toBe('busy');
      const w2 = await world();
      startReply = () => plain(429, 'busy', 'BUSY');
      expect((await step(w2, NOW)).detail).toBe('busy');
    });
  });

  // ===========================================================================================================
  describe('400 about the destination', () => {
    it('round 4: no word matching is left: a 400 without a code is generic whatever it says (an attempt is used, nobody is marked, nothing pauses)', async () => {
      for (const m of ["Twilio does not allow calling this destination from this account (check the account's geographic permissions).", 'This Twilio account can only call verified numbers (trial restriction); this number is not verified.', 'permission blocked unverified trial destination']) {
        const w = await world();
        startReply = () => plain(400, m);
        const r = await step(w, NOW);
        expect(r.outcome).toBe('error');
        expect((await enr(w)).phoneBad).toBeFalsy();
        expect((await enr(w)).callAttempts).toBe(1);
        expect((await conn(w.tenantId)).failureCount).toBe(0);
      }
    });
    it('INVALID_DESTINATION marks that number wrong; CALL_REJECTED is generic (an attempt, nobody marked)', async () => {
      const w = await world();
      startReply = () => plain(400, 'x', 'INVALID_DESTINATION');
      expect((await step(w, NOW)).detail).toBe('bad_destination');
      expect((await enr(w)).phoneBad).toBe(true);
      const w2 = await world();
      startReply = () => plain(400, 'x', 'CALL_REJECTED');
      expect((await step(w2, NOW)).outcome).toBe('error');
      expect((await enr(w2)).phoneBad).toBeFalsy();
      expect((await enr(w2)).callAttempts).toBe(1);
    });
    it('DESTINATION_NOT_ALLOWED: the number is blocked for calls only, the lead\'s other number is tried once, no attempt is used, the lead is not suppressed elsewhere', async () => {
      const w = await world();
      await prisma.lead.update({ where: { id: w.lead.id }, data: { mobileNo: '4165559876' } });
      startReply = () => plain(400, 'x', 'DESTINATION_NOT_ALLOWED');
      const r1 = await step(w, NOW);
      expect(r1.detail).toBe('bad_destination');
      expect((await enr(w)).phoneBad).toBeFalsy();
      const first = JSON.parse(starts()[0][1].body).to;
      startReply = () => ({ status: 200, body: { callId: 'plat-other-number', status: 'DIALING' } });
      expect((await step(w, new Date(NOW.getTime() + MIN))).outcome).toBe('call_started');
      const second = JSON.parse(starts()[1][1].body).to;
      expect(second).not.toBe(first);
      expect((await enr(w)).callAttempts ?? 0).toBe(0);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId, channel: { not: 'PHONE' } } })).toBe(0);
      // both numbers blocked: the lead's calls end as wrong number
      const w2 = await world();
      await prisma.lead.update({ where: { id: w2.lead.id }, data: { mobileNo: '4165559877' } });
      startReply = () => plain(400, 'x', 'DESTINATION_NOT_ALLOWED');
      await step(w2, NOW);
      await step(w2, new Date(NOW.getTime() + MIN));
      expect((await enr(w2)).phoneBad).toBe(true);
    });
    it('CH-R4-BUG-1 (low): after the owner fixes the cause (account upgraded, permission granted) and connects the number again, a number blocked for DESTINATION_NOT_ALLOWED stays blocked for ever', async () => {
      const w = await world();
      startReply = () => plain(400, 'x', 'DESTINATION_NOT_ALLOWED');
      await step(w, NOW);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId, source: 'destination-not-allowed' } })).toBe(1);
      await prov.connectNumber(w.tenantId, { accountSid: `AC${'9'.repeat(32)}`, authToken: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', phoneNumber: '+14165550104' });
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId, source: 'destination-not-allowed' } })).toBe(0);
    });
    it('other 400s of the platform are not about the number: no lead is marked and nothing pauses the business (they use up an attempt)', async () => {
      for (const m of ['No active phone number is available for this agent.', 'The caller number does not belong to this organization.', "The 'To' number is not a valid phone number."]) {
        const w = await world();
        startReply = () => plain(400, m);
        const r = await step(w, NOW);
        expect(r.outcome).toBe('error');
        expect((await enr(w)).phoneBad).toBeFalsy();
        expect((await enr(w)).callAttempts).toBe(1);
        expect((await conn(w.tenantId)).failureCount).toBe(0);
      }
    });
  });
});
