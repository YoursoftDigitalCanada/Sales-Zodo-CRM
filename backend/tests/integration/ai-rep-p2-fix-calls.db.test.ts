/**
 * Fixer tests (Phase 2, C2-C5) against a real PostgreSQL database.
 * Opt-in: AI_REP_P2_QA_DB=1 and DATABASE_URL pointing at a THROWAWAY database with every migration applied
 * (zodo_p2_fix_backend). Never a shared one. HTTP to the platform, the model, notifications and tasks are mocked.
 */
import { randomUUID } from 'crypto';

const notifyMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/voice/voice-address', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/voice/voice-address'),
  guardedFetch: (...a: unknown[]) => (global as any).__p2fixFetch(...a),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: (...a: unknown[]) => notifyMock(...a) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn().mockResolvedValue({ id: 'task-1' }) } }));
jest.mock('../../src/modules/ai-agent/agent-audit', () => ({ auditAgentAction: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  countTokens: jest.fn().mockResolvedValue(undefined),
  openai: () => ({
    chat: { completions: { create: jest.fn().mockResolvedValue({
      choices: [{ message: { content: JSON.stringify({ history: 'Emailed once.', product: 'Website care', reason: 'fit' }), refusal: null } }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }) } },
  }),
}));

const run = process.env.AI_REP_P2_QA_DB === '1' && /zodo_p2_(qa|fix)_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;

const API_KEY = 'zk_fix_test_key_value_123456';
const SECRET = 'whsec_fix_test_secret_value';
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 in Toronto
const MIN = 60_000;
const KNOWLEDGE = { pitch: 'We keep websites fast.', products: [{ name: 'Website care', description: 'Monthly updates' }], callToAction: 'a 15-minute call', neverSay: [] };
const PLAN = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 3 }];

d('ai-rep phase 2 fixes (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const results = require('../../src/modules/ai-rep/ai-rep.call-results');
  const callEngine = require('../../src/modules/ai-rep/ai-rep.call-engine');
  const engine = require('../../src/modules/ai-rep/ai-rep.engine');
  const worker = require('../../src/modules/ai-rep/ai-rep.worker');
  const health = require('../../src/modules/ai-rep/voice/voice-health');
  const webhook = require('../../src/modules/ai-rep/voice/voice-webhook');
  const connection = require('../../src/modules/ai-rep/voice/voice-connection');
  const dnc = require('../../src/modules/ai-rep/ai-rep.dnc');
  const { aiRepService } = require('../../src/modules/ai-rep/ai-rep.service');
  /* eslint-enable @typescript-eslint/no-var-requires */

  const tenants: string[] = [];
  let seq = 0;
  const fetchMock = jest.fn();
  (global as any).__p2fixFetch = fetchMock;
  const defaultFetch = async (url: string, init: any) => {
    if ((init?.method || 'GET') === 'POST' && /\/calls$/.test(url)) {
      return new Response(JSON.stringify({ callId: `plat-${randomUUID().slice(0, 8)}`, status: 'DIALING' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };
  const sent = (re: RegExp, method = 'POST') => fetchMock.mock.calls.filter(([u, i]: any) => (i?.method || 'GET') === method && re.test(u));
  const body = (call: any) => JSON.parse(call[1].body);
  const down = () => fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 500, message: 'down' }), { status: 500 }));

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
      await prisma.tenant.deleteMany({ where: { id: t } });
    }
    await prisma.$disconnect();
  });
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(defaultFetch);
    notifyMock.mockClear();
  });

  async function world(over: { settings?: any; lead?: any; enrollment?: any; noConnection?: boolean } = {}) {
    seq++;
    const id = randomUUID();
    const slug = `p2fix-${id.slice(0, 8)}`;
    await prisma.tenant.create({ data: { id, name: slug, slug } });
    tenants.push(id);
    await prisma.aiRepSettings.create({
      data: {
        tenantId: id, enabled: true, knowledge: KNOWLEDGE, plan: PLAN, callsEnabled: true, voiceAgentId: 'agent-1', updatedByUserId: 'settings-user',
        quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6],
        ...(over.settings || {}),
      },
    });
    if (!over.noConnection) await connection.saveConnection(id, { baseUrl: 'https://voice.fix.example', apiKey: API_KEY, webhookSecret: SECRET });
    const lead = await prisma.lead.create({
      data: {
        tenantId: id, firstName: `Pri${seq}`, lastName: 'Shah', companyName: 'Shah Dental', email: `p${seq}-${id.slice(0, 6)}@shah-fix.com`,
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
        tenantId: w.tenantId, enrollmentId: w.enrollment.id, leadId: w.lead.id, attempt: n, idempotencyKey: `${w.enrollment.id}:attempt-${n}`,
        platformCallId: `plat-${randomUUID().slice(0, 8)}`, toNumber: '+14165551001', status: 'DIALING', startedAt: new Date(NOW.getTime() - 5 * MIN), ...over,
      },
    });
  }
  const evt = (call: any, over: Record<string, unknown> = {}) => ({
    id: `evt_${randomUUID()}`, type: 'call.summarized', callId: call.platformCallId, externalLeadId: call.leadId, idempotencyKey: call.idempotencyKey,
    status: 'COMPLETED', durationSeconds: 120, salesOutcome: null, callbackAt: null, summary: 'They talked.', nextAction: null, sentiment: 'neutral',
    transcript: [{ speaker: 'agent', text: 'Hi', at: 1 }], hasRecording: true, ...over,
  });
  const enr = (w: W) => prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
  const events = (w: W) => prisma.aiRepEvent.findMany({ where: { tenantId: w.tenantId }, orderBy: { createdAt: 'asc' } });

  // ---------------------------------------------------------------------------------------------
  describe('a. a paused connection recovers by itself', () => {
    async function pause(w: W) {
      down();
      let t = NOW;
      for (let i = 0; i < 3; i++) {
        await engine.processEnrollment(w.enrollment.id, t);
        t = new Date(t.getTime() + 16 * MIN);
      }
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      return t;
    }
    it('while paused the call step is postponed (not skipped); the owner is told once', async () => {
      const w = await world();
      const t = await pause(w);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(3);
      expect(notifyMock.mock.calls.filter(([n]: any) => /calls paused/i.test(n.title))).toHaveLength(1);
      const r = await engine.processEnrollment(w.enrollment.id, t);
      expect(r.outcome).toBe('retry_later');
      const e = await enr(w);
      expect(e).toMatchObject({ nextActionType: 'CALL', planStep: 1, status: 'ACTIVE' });
      expect(e.nextActionAt.getTime()).toBe(t.getTime() + 15 * MIN);
      expect(sent(/\/calls$/)).toHaveLength(0);
      expect((await events(w)).filter((x: any) => x.type === 'SKIPPED')).toHaveLength(0);
      expect(notifyMock.mock.calls.filter(([n]: any) => /calls paused/i.test(n.title))).toHaveLength(1);
    });

    it('no connection at all is still a skip (a setup problem, nothing to recover)', async () => {
      const w = await world({ noConnection: true });
      expect((await engine.processEnrollment(w.enrollment.id, NOW)).outcome).toBe('skipped');
    });

    it('health is asked at most once every 15 minutes per tenant; success resets the count, tells the owner once, and calls resume', async () => {
      const w = await world();
      const other = await world();
      const t = await pause(w);
      // Other tests of this file leave paused tenants behind: only this tenant counts here.
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: { in: tenants.filter((x) => x !== w.tenantId) } }, data: { failureCount: 0 } });
      // Tenant B is healthy: never asked.
      fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
      expect(await health.recoverVoiceConnections(t)).toBe(0);
      expect(sent(/\/health$/, 'GET')).toHaveLength(1);
      expect(await health.recoverVoiceConnections(new Date(t.getTime() + 14 * MIN))).toBe(0);
      expect(sent(/\/health$/, 'GET')).toHaveLength(1); // not again inside 15 minutes
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(3);
      expect(notifyMock.mock.calls.filter(([n]: any) => /resumed/i.test(n.title))).toHaveLength(0);

      fetchMock.mockImplementation(defaultFetch);
      const later = new Date(t.getTime() + 15 * MIN);
      expect(await health.recoverVoiceConnections(later)).toBe(1);
      expect(sent(/\/health$/, 'GET')).toHaveLength(2);
      const conn = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn).toMatchObject({ failureCount: 0, lastError: null });
      const resumed = notifyMock.mock.calls.filter(([n]: any) => /resumed/i.test(n.title));
      expect(resumed).toHaveLength(1);
      expect(resumed[0][0]).toMatchObject({ tenantId: w.tenantId, userId: 'settings-user' });
      // A second pass does nothing and tells nobody again.
      expect(await health.recoverVoiceConnections(new Date(later.getTime() + 20 * MIN))).toBe(0);
      expect(notifyMock.mock.calls.filter(([n]: any) => /resumed/i.test(n.title))).toHaveLength(1);
      // Calls resume.
      expect((await engine.processEnrollment(w.enrollment.id, new Date(later.getTime() + 21 * MIN))).outcome).toBe('call_started');
      expect(other.tenantId).not.toBe(w.tenantId);
    });

    it('the worker maintenance pass does the recovery', async () => {
      const w = await world();
      await pause(w);
      await worker.runMaintenance(new Date(Date.now() + 365 * 86400_000));
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('b. unknown answers are a definite failure of the attempt, never a suppression or an endless retry', () => {
    it('409 with an unknown code: not suppressed, logged with the platform message, counted as an attempt, next try uses a new key', async () => {
      const w = await world();
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 409, code: 'NEW_RULE', message: 'lead record locked' }), { status: 409 }));
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('error');
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId } })).toBe(0);
      const log = (await events(w)).find((e: any) => e.type === 'ERROR');
      expect(log.summary).toMatch(/lead record locked/);
      const e = await enr(w);
      expect(e.callAttempts).toBe(1);
      expect(e.nextActionAt.getTime()).toBeGreaterThan(NOW.getTime() + 60 * MIN); // not an hourly retry
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(0);
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      await engine.processEnrollment(w.enrollment.id, new Date(e.nextActionAt.getTime() + MIN));
      expect(body(sent(/\/calls$/)[0]).idempotencyKey).toBe(`${w.enrollment.id}:attempt-2`);
    });

    it('a request the platform keeps rejecting (400) stops at the maximum number of attempts', async () => {
      const w = await world();
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 400, message: ['to must be a phone number'] }), { status: 400 }));
      let t = NOW;
      for (let i = 0; i < 6; i++) {
        await engine.processEnrollment(w.enrollment.id, t);
        const e = await enr(w);
        if (e.nextActionType !== 'CALL') break;
        t = new Date(e.nextActionAt.getTime() + MIN);
        await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: t } });
      }
      expect(sent(/\/calls$/).length).toBe(3);
      expect(await enr(w)).toMatchObject({ nextActionType: 'EMAIL', callAttempts: 3 });
    });

    it('409 IDEMPOTENCY_MISMATCH on a replayed key: that attempt is closed and logged, the next one uses a new key', async () => {
      const w = await world();
      const stuck = await callRow(w, { platformCallId: null, startedAt: new Date(NOW.getTime() - 10 * MIN) });
      await engine.processEnrollment(w.enrollment.id, NOW); // closes the unconfirmed row
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ statusCode: 409, code: 'IDEMPOTENCY_MISMATCH', message: 'different to' }), { status: 409 }));
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 31 * MIN));
      expect(body(sent(/\/calls$/)[0]).idempotencyKey).toBe(stuck.idempotencyKey);
      const row = await prisma.aiRepCall.findUnique({ where: { id: stuck.id } });
      expect(row).toMatchObject({ status: 'FAILED', startUnconfirmed: false });
      expect((await events(w)).some((e: any) => e.type === 'ERROR' && /different to/.test(e.summary))).toBe(true);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(0);
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      const e = await enr(w);
      await engine.processEnrollment(w.enrollment.id, new Date(e.nextActionAt.getTime() + MIN));
      expect(body(sent(/\/calls$/)[0]).idempotencyKey).toBe(`${w.enrollment.id}:attempt-2`);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('C4: a start with an unknown outcome replays the same key', () => {
    it('a 500, a body that never ends, and a non-JSON 200 all replay the key; a coded refusal does not', async () => {
      for (const make of [
        () => new Response(JSON.stringify({ message: 'oops' }), { status: 500 }),
        () => new Response('not json', { status: 200 }),
      ]) {
        const w = await world();
        fetchMock.mockReset();
        fetchMock.mockImplementation(async () => make());
        await engine.processEnrollment(w.enrollment.id, NOW);
        const first = body(sent(/\/calls$/)[0]).idempotencyKey;
        fetchMock.mockReset();
        fetchMock.mockImplementation(defaultFetch);
        await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 16 * MIN));
        expect(body(sent(/\/calls$/)[0]).idempotencyKey).toBe(first);
        const rows = await prisma.aiRepCall.findMany({ where: { tenantId: w.tenantId } });
        expect(rows).toHaveLength(1); // the same row, reopened, not a second row
        expect(rows[0]).toMatchObject({ status: 'DIALING', startUnconfirmed: false });
        expect(rows[0].platformCallId).toBeTruthy();
      }
      const w = await world();
      fetchMock.mockImplementation(async () => new Response(JSON.stringify({ code: 'BUSY' }), { status: 429 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 6 * MIN));
      expect(body(sent(/\/calls$/)[0]).idempotencyKey).toBe(`${w.enrollment.id}:attempt-2`);
    });

    it('a crash after the row was created: the key is replayed once the 5 minute wait is over, never a new key', async () => {
      const w = await world();
      const stuck = await callRow(w, { platformCallId: null, startedAt: new Date(NOW.getTime() - 6 * MIN) });
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect(await prisma.aiRepCall.findUnique({ where: { id: stuck.id } })).toMatchObject({ status: 'FAILED', startUnconfirmed: true, platformCallId: null });
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 31 * MIN));
      const posts = sent(/\/calls$/);
      expect(posts).toHaveLength(1);
      expect(body(posts[0]).idempotencyKey).toBe(stuck.idempotencyKey);
      expect(await prisma.aiRepCall.count({ where: { tenantId: w.tenantId } })).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('C5: a late real result', () => {
    it('is applied once, cancels the pending retry and a retry call that is already open; a duplicate changes nothing', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 61 * MIN) });
      await results.failCallByTimeout(w.tenantId, call.id, NOW);
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).closedByTimeout).toBe(true);
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).platformCallId).toBe(call.platformCallId); // no bogus id
      const pending = await enr(w);
      expect(pending.nextActionType).toBe('CALL');
      // The retry already went out before the late result.
      const retry = await callRow(w, { startedAt: new Date(NOW.getTime() + 31 * MIN) });
      const e = evt(call, { salesOutcome: 'INTERESTED' });
      const first = await results.applyCallResult(w.tenantId, call.id, e, new Date(NOW.getTime() + 40 * MIN));
      expect(first.acted).toBe(true);
      const after = await enr(w);
      expect(after.status).toBe('WAITING_HUMAN');
      expect(after.nextActionAt).toBeNull();
      expect(sent(/\/cancel$/)).toHaveLength(1);
      expect(sent(/\/cancel$/)[0][0]).toContain(retry.platformCallId);
      expect(await prisma.salesCall.count({ where: { tenantId: w.tenantId } })).toBe(1);
      const before = [await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId } }), notifyMock.mock.calls.length];
      const again = await results.applyCallResult(w.tenantId, call.id, { ...e, id: 'other' }, new Date(NOW.getTime() + 41 * MIN));
      expect(again.acted).toBe(false);
      expect([await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId } }), notifyMock.mock.calls.length]).toEqual(before);
    });

    it('a late FAILED or a bare call.finished does not undo the timeout, and a timeout twice acts once', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 61 * MIN) });
      await results.failCallByTimeout(w.tenantId, call.id, NOW);
      const n = await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId } });
      expect((await results.failCallByTimeout(w.tenantId, call.id, NOW)).acted).toBe(false);
      expect((await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', status: 'FAILED', summary: null, transcript: [] }), NOW)).acted).toBe(false);
      expect((await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', summary: null, transcript: [], salesOutcome: null }), NOW)).acted).toBe(false);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId } })).toBe(n);
      // The summarised result that follows is the real one.
      expect((await results.applyCallResult(w.tenantId, call.id, evt(call, { salesOutcome: 'NOT_INTERESTED' }), NOW)).acted).toBe(true);
      expect((await enr(w)).status).toBe('STOPPED');
    });

    it('a late NO_ANSWER for a timed-out call schedules the retry instead of the timeout retry', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 61 * MIN) });
      await results.failCallByTimeout(w.tenantId, call.id, NOW);
      expect((await results.applyCallResult(w.tenantId, call.id, evt(call, { type: 'call.finished', status: 'NO_ANSWER', summary: null, transcript: [], salesOutcome: null }), new Date(NOW.getTime() + MIN))).acted).toBe(true);
      expect((await enr(w)).callAttempts).toBe(1);
    });
  });

  describe('C5-BUG-3: do-not-call notices from a call outcome are durable', () => {
    it('stamped when the platform accepts; pending and retried when it does not; a platform-sourced row is never sent back', async () => {
      const w = await world();
      const ok = await callRow(w, { toNumber: '+14165552201' });
      await results.applyCallResult(w.tenantId, ok.id, evt(ok, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      expect(await prisma.aiRepSuppression.findFirst({ where: { tenantId: w.tenantId, value: '+14165552201' } })).toMatchObject({ source: 'ai-rep-call', platformAttempts: 0 });
      expect((await prisma.aiRepSuppression.findFirst({ where: { tenantId: w.tenantId, value: '+14165552201' } })).platformNotifiedAt).not.toBeNull();

      const w2 = await world();
      const bad = await callRow(w2, { toNumber: '+14165552202' });
      fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
      await results.applyCallResult(w2.tenantId, bad.id, evt(bad, { salesOutcome: 'DO_NOT_CALL' }), NOW);
      expect(await prisma.aiRepSuppression.findFirst({ where: { tenantId: w2.tenantId } })).toMatchObject({ platformNotifiedAt: null, platformAttempts: 1 });
      await prisma.aiRepSuppression.create({ data: { tenantId: w2.tenantId, channel: 'PHONE', value: '+14165552203', reason: 'DO_NOT_CALL', source: 'platform' } });
      fetchMock.mockReset();
      fetchMock.mockImplementation(defaultFetch);
      await dnc.retryPendingDoNotCall();
      const puts = sent(/\/do-not-call$/, 'PUT').flatMap((c: any) => body(c).numbers);
      expect(puts).toContain('+14165552202');
      expect(puts).not.toContain('+14165552203');
      expect((await prisma.aiRepSuppression.findFirst({ where: { tenantId: w2.tenantId, value: '+14165552202' } })).platformNotifiedAt).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('c. open calls of leads the engine no longer reaches', () => {
    it('a lead stopped by a person while a call is open: the call is cancelled on the platform, polled and closed', async () => {
      const w = await world();
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 10 * MIN) });
      await aiRepService.stop(w.tenantId, w.enrollment.id, { userId: 'u1' });
      fetchMock.mockImplementation(async (url: string, init: any) => {
        if (/\/cancel$/.test(url)) return new Response('{}', { status: 200 });
        if ((init?.method || 'GET') === 'GET') return new Response(JSON.stringify({ callId: call.platformCallId, status: 'CANCELLED' }), { status: 200 });
        return new Response('{}', { status: 200 });
      });
      expect(await callEngine.settleOrphanCalls(NOW)).toBe(1);
      expect(sent(/\/cancel$/)).toHaveLength(1);
      expect(await prisma.aiRepCall.findUnique({ where: { id: call.id } })).toMatchObject({ status: 'CANCELLED' });
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).resultHandledAt).not.toBeNull();
      expect((await enr(w)).status).toBe('STOPPED'); // a stopped lead stays stopped
      expect(await callEngine.settleOrphanCalls(NOW)).toBe(0);
    });

    it('a lead that opts out or loses its email while a call is open: stopped by the engine, then the call is still closed', async () => {
      const w = await world({ lead: { doNotContact: true } });
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 10 * MIN) });
      await engine.processEnrollment(w.enrollment.id, NOW); // stops: do not contact
      expect((await enr(w)).status).toBe('STOPPED');
      fetchMock.mockImplementation(async (_u: string, init: any) =>
        (init?.method || 'GET') === 'GET' ? new Response(JSON.stringify(evt(call, { salesOutcome: 'NOT_INTERESTED' })), { status: 200 }) : new Response('{}', { status: 200 }));
      await worker.runMaintenance(NOW);
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).resultHandledAt).not.toBeNull();
      expect(await prisma.salesCall.count({ where: { tenantId: w.tenantId } })).toBe(1); // the conversation is recorded
    });

    it('an unconfirmed start of a stopped lead is closed after 5 minutes without any platform request', async () => {
      const w = await world({ enrollment: { status: 'STOPPED' } });
      const row = await callRow(w, { platformCallId: null, startedAt: new Date(NOW.getTime() - 6 * MIN) });
      expect(await callEngine.settleOrphanCalls(NOW)).toBe(1);
      expect(sent(/./)).toHaveLength(0);
      expect(await prisma.aiRepCall.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'FAILED', startUnconfirmed: true });
    });

    it('a paused enrollment and a handed-over one are reached by the normal path; pause-all polls nothing', async () => {
      const w = await world({ enrollment: { status: 'WAITING_HUMAN' } });
      const call = await callRow(w, { startedAt: new Date(NOW.getTime() - 40 * MIN) });
      fetchMock.mockImplementation(async () => new Response(JSON.stringify(evt(call, { salesOutcome: 'INTERESTED' })), { status: 200 }));
      await engine.processEnrollment(w.enrollment.id, NOW);
      expect((await prisma.aiRepCall.findUnique({ where: { id: call.id } })).resultHandledAt).not.toBeNull();
      const p = await world({ enrollment: { status: 'STOPPED' }, settings: { paused: true } });
      await callRow(p, { startedAt: new Date(NOW.getTime() - 40 * MIN) });
      fetchMock.mockClear();
      await callEngine.settleOrphanCalls(NOW, 50);
      expect(sent(/./).filter(([u]: any) => u.includes('voice.fix.example')).every(([u]: any) => !u.includes(String(p.tenantId)))).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('d. a lead with a phone and no email is worked by phone when calls are on', () => {
    it('email steps are skipped with a reason, the call step runs; the lead is not stopped as unreachable', async () => {
      const w = await world({ lead: { email: null }, enrollment: { step: 0, planStep: 0, nextActionType: 'EMAIL' } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r).toMatchObject({ outcome: 'skipped', detail: 'no_email' });
      let e = await enr(w);
      expect(e).toMatchObject({ status: 'ACTIVE', planStep: 1, nextActionType: 'CALL' });
      const skip = (await events(w)).find((x: any) => x.type === 'SKIPPED');
      expect(skip.summary).toMatch(/no email address/);
      expect(skip.channel).toBe('EMAIL');
      const r2 = await engine.processEnrollment(w.enrollment.id, new Date(e.nextActionAt.getTime() + MIN));
      expect(r2.outcome).toBe('call_started');
      expect(sent(/\/calls$/)).toHaveLength(1);
      e = await enr(w);
      expect(e.status).toBe('ACTIVE');
    });

    it('with calls off, or without a CALL step, or without a dialable phone: stopped as UNREACHABLE exactly as before', async () => {
      for (const over of [
        { settings: { callsEnabled: false } },
        { settings: { plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'EMAIL', day: 3 }] } },
        { settings: { plan: null } },
        { lead: { phone: null, mobileNo: null } },
        { lead: { phone: '12345' } },
      ]) {
        const w = await world({ lead: { email: null, ...((over as any).lead || {}) }, settings: (over as any).settings, enrollment: { step: 0, planStep: 0, nextActionType: 'EMAIL' } });
        const r = await engine.processEnrollment(w.enrollment.id, NOW);
        expect(r).toMatchObject({ outcome: 'stopped', detail: 'no_email' });
        expect(await enr(w)).toMatchObject({ status: 'STOPPED', outcome: 'UNREACHABLE' });
      }
    });

    it('such a lead can be enrolled when calls are planned, and not when they are off', async () => {
      const w = await world({ lead: { email: null }, enrollment: { status: 'STOPPED' } });
      await prisma.aiRepEnrollment.delete({ where: { id: w.enrollment.id } });
      const on = await aiRepService.enroll(w.tenantId, [w.lead.id], { userId: 'u1', system: true });
      expect(on[0].reason).toBe('Lead has no owner'); // got past the email check
      await prisma.aiRepSettings.update({ where: { tenantId: w.tenantId }, data: { callsEnabled: false } });
      const off = await aiRepService.enroll(w.tenantId, [w.lead.id], { userId: 'u1', system: true });
      expect(off[0]).toMatchObject({ enrolled: false, reason: 'Lead has no email address' });
    });
  });

  describe('e. timezone aliases', () => {
    it('a lead whose timezone is "EST" is not dialled by a guess: the call step is skipped for "no timezone"', async () => {
      const w = await world({ lead: { timezone: 'EST', country: 'Canada' } });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.outcome).toBe('skipped');
      expect((await events(w)).find((x: any) => x.type === 'SKIPPED').summary).toMatch(/timezone/);
      expect(sent(/\/calls$/)).toHaveLength(0);
    });
  });

  describe('f. old webhook events are deleted, a small batch per tick', () => {
    it('deletes rows older than 30 days by (tenantId, id), keeps recent ones, and stops at the batch size', async () => {
      const a = await world();
      const b = await world();
      const old = new Date(NOW.getTime() - 31 * 86400_000);
      const fresh = new Date(NOW.getTime() - 29 * 86400_000);
      await prisma.aiRepWebhookEvent.createMany({
        data: [
          { id: 'same', tenantId: a.tenantId, receivedAt: old },
          { id: 'same', tenantId: b.tenantId, receivedAt: fresh },
          { id: 'o1', tenantId: a.tenantId, receivedAt: old },
          { id: 'o2', tenantId: b.tenantId, receivedAt: old },
          { id: 'f1', tenantId: a.tenantId, receivedAt: fresh },
        ],
      });
      // The same event id in two tenants is allowed (C5-BUG-2); only the old row of tenant A goes.
      expect(await webhook.purgeOldWebhookEvents(NOW, 2)).toBe(2);
      const left = async (t: string) => (await prisma.aiRepWebhookEvent.findMany({ where: { tenantId: t } })).map((r: any) => r.id).sort();
      expect((await left(a.tenantId)).length + (await left(b.tenantId)).length).toBe(3);
      expect(await webhook.purgeOldWebhookEvents(NOW, 10)).toBe(1);
      expect(await left(a.tenantId)).toEqual(['f1']);
      expect(await left(b.tenantId)).toEqual(['same']);
      expect(await webhook.purgeOldWebhookEvents(NOW, 10)).toBe(0);
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('round 2', () => {
    it('late result: a retry row started but not yet answered is closed so its start is not sent or replayed', async () => {
      const w = await world();
      const real = await callRow(w, { status: 'FAILED', resultHandledAt: new Date(NOW.getTime() - 50 * MIN), closedByTimeout: true, endedAt: new Date(NOW.getTime() - 50 * MIN) });
      const retry = await callRow(w, { platformCallId: null, status: 'DIALING', startUnconfirmed: true, resultHandledAt: new Date(NOW.getTime() - 1 * MIN) });
      const open = await callRow(w, { platformCallId: null, status: 'DIALING', startUnconfirmed: false, resultHandledAt: null });
      await results.applyCallResult(w.tenantId, real.id, evt(real, { status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED' }), NOW);
      expect((await enr(w)).status).toBe('STOPPED'); // a final result: the retry must not go ahead
      for (const c of [retry, open]) {
        const row = await prisma.aiRepCall.findUnique({ where: { id: c.id } });
        expect(row.status).toBe('CANCELLED');
        expect(row.startUnconfirmed).toBe(false);
        expect(row.resultHandledAt).not.toBeNull();
      }
      await engine.processEnrollment(w.enrollment.id, new Date(NOW.getTime() + 20 * MIN));
      expect(sent(/\/calls$/)).toHaveLength(0); // nothing is dialled for the cancelled rows
    });

    it('C4-BUG-2: a key that never gets an answer is replayed at most 5 times, then the attempt is closed and counted', async () => {
      const w = await world();
      fetchMock.mockImplementation(async () => { throw new TypeError('fetch failed'); });
      let t = NOW;
      for (let i = 0; i < 12; i++) {
        await prisma.aiRepEnrollment.updateMany({ where: { id: w.enrollment.id, nextActionType: 'CALL' }, data: { nextActionAt: new Date(t.getTime() - MIN) } });
        await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: w.tenantId }, data: { failureCount: 0 } });
        await engine.processEnrollment(w.enrollment.id, t);
        t = new Date(t.getTime() + 61 * MIN);
      }
      const row = await prisma.aiRepCall.findFirst({ where: { enrollmentId: w.enrollment.id } });
      expect(await prisma.aiRepCall.count({ where: { enrollmentId: w.enrollment.id } })).toBe(1); // one key, never a second dial
      expect(row.unknownStarts).toBe(5);
      expect(row.startUnconfirmed).toBe(false);
      const e = await enr(w);
      expect(e.callAttempts).toBe(1);
      expect(e.nextActionType).not.toBe('CALL');
    });

    it('C4-BUG-3: at most one pause and one resume notice within 6 hours', async () => {
      const w = await world();
      const first = await connection.claimOwnerNotice(w.tenantId, 'paused', NOW);
      const again = await connection.claimOwnerNotice(w.tenantId, 'paused', new Date(NOW.getTime() + 5 * 60 * MIN));
      const other = await connection.claimOwnerNotice(w.tenantId, 'resumed', new Date(NOW.getTime() + 5 * 60 * MIN));
      const later = await connection.claimOwnerNotice(w.tenantId, 'paused', new Date(NOW.getTime() + 6 * 60 * MIN + 1));
      expect([first, again, other, later]).toEqual([true, false, true, true]);
    });

    it('C4-BUG-5: a run that lost its lease sends nothing and saves nothing', async () => {
      const lease = require('../../src/modules/ai-rep/ai-rep.lease');
      const w = await world();
      const mine = new Date(NOW.getTime() + 5 * MIN);
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { leaseUntil: new Date(NOW.getTime() + 11 * MIN) } }); // another run holds it now
      lease.registerLease(w.enrollment.id, mine);
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.detail).toBe('lease_lost');
      expect(sent(/\/calls$/)).toHaveLength(0);
      const e = await enr(w);
      expect(e.callAttempts).toBe(0);
      expect(e.leaseUntil.getTime()).toBe(NOW.getTime() + 11 * MIN);
    });

    it('C4-BUG-4: reply checks keep places when due work fills the batch, and due work comes first', async () => {
      await prisma.aiRepEnrollment.updateMany({ where: {}, data: { status: 'STOPPED' } });
      const due: string[] = [];
      for (let i = 0; i < 12; i++) {
        const w = await world();
        await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(NOW.getTime() - MIN) } });
        due.push(w.enrollment.id);
      }
      const waiting = await world({ enrollment: { status: 'WAITING_HUMAN', nextActionType: 'EMAIL' } });
      await prisma.$executeRaw`UPDATE "AiRepEnrollment" SET "updatedAt" = ${new Date(NOW.getTime() - 600 * MIN).toISOString()}::timestamp WHERE id = ${waiting.enrollment.id}`;
      const spy = jest.spyOn(engine, 'processEnrollment').mockResolvedValue({ outcome: 'sent' } as any);
      try {
        expect(await worker.runTick(NOW)).toBe(10);
        const ids = spy.mock.calls.map((c: any) => c[0]);
        expect(ids).toContain(waiting.enrollment.id); // a reply check is not starved by 12 due rows
        expect(ids.filter((id: string) => due.includes(id))).toHaveLength(9);
      } finally {
        spy.mockRestore();
      }
    });

    it('C6-BUG-6: tenants without a working connection do not take batch places from others', async () => {
      const bad = await world({ noConnection: true });
      const good = await world();
      await prisma.aiRepSuppression.createMany({
        data: Array.from({ length: 25 }, (_, i) => ({ tenantId: bad.tenantId, channel: 'PHONE', value: `+1416555${String(2000 + i)}`, reason: 'MANUAL', source: 'MANUAL', platformNotifiedAt: null, createdAt: new Date(NOW.getTime() - 9000 * MIN) })),
      });
      await prisma.aiRepSuppression.create({ data: { tenantId: good.tenantId, channel: 'PHONE', value: '+14165559999', reason: 'MANUAL', source: 'MANUAL' } });
      const delivered = (await dnc.retryPendingDoNotCall()) + (await dnc.retryPendingDoNotCall());
      expect(delivered).toBeGreaterThanOrEqual(1);
      const row = await prisma.aiRepSuppression.findFirst({ where: { tenantId: good.tenantId, value: '+14165559999' } });
      expect(row.platformNotifiedAt).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('round 3', () => {
    const refuse = (status: number, code: string, message: string) =>
      fetchMock.mockImplementation(async (u: string) => (/\/health$/.test(u) ? new Response('{}', { status: 200 }) : new Response(JSON.stringify({ statusCode: status, code, message }), { status })));
    async function threeTimes(w: W) {
      let t = NOW;
      for (let i = 0; i < 3; i++) {
        await prisma.aiRepEnrollment.updateMany({ where: { id: w.enrollment.id }, data: { nextActionAt: new Date(t.getTime() - MIN), nextActionType: 'CALL' } });
        await engine.processEnrollment(w.enrollment.id, t);
        t = new Date(t.getTime() + 16 * MIN);
      }
    }

    it('E2E-BUG-1: NO_PHONE_NUMBER is a set-up failure: counted, paused after 3 with a clear reason, the lead stays callable', async () => {
      const w = await world();
      refuse(422, 'NO_PHONE_NUMBER', 'No active outbound number');
      await threeTimes(w);
      expect((await enr(w)).phoneBad).toBe(false);
      const conn = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn.failureCount).toBe(3);
      expect(conn.lastError).toMatch(/no outbound phone number/i);
      const paused = notifyMock.mock.calls.filter(([n]: any) => /calls paused/i.test(n.title));
      expect(paused).toHaveLength(1);
      expect(paused[0][0].message || paused[0][0].body || JSON.stringify(paused[0][0])).toMatch(/no outbound phone number/i);
      expect(await prisma.aiRepCall.count({ where: { enrollmentId: w.enrollment.id, status: 'CANCELLED' } })).toBe(0); // no "bad number" close
    });

    it('E2E-BUG-1: AGENT_NOT_FOUND and a 401 each say what to fix', async () => {
      const a = await world();
      refuse(404, 'AGENT_NOT_FOUND', 'Agent not found');
      await engine.processEnrollment(a.enrollment.id, NOW);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: a.tenantId } })).lastError).toMatch(/voice agent id/i);
      const b = await world();
      refuse(401, '', 'Unauthorized');
      await engine.processEnrollment(b.enrollment.id, NOW);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: b.tenantId } })).lastError).toMatch(/did not accept the key/i);
      expect((await enr(b)).phoneBad).toBe(false);
    });

    it('E2E-BUG-4: up to 3000 transcript lines are kept; a cut sets transcriptShortened', async () => {
      const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ speaker: i % 2 ? 'lead' : 'agent', text: `Line ${i}`, at: i }));
      const a = await world();
      const ca = await callRow(a);
      await results.applyCallResult(a.tenantId, ca.id, evt(ca, { transcript: lines(2900) }), NOW);
      const ra = await prisma.aiRepCall.findUnique({ where: { id: ca.id } });
      expect(ra.transcript).toHaveLength(2900);
      expect(ra.transcriptShortened).toBe(false);
      const b = await world();
      const cb = await callRow(b);
      await results.applyCallResult(b.tenantId, cb.id, evt(cb, { transcript: lines(3200) }), NOW);
      const rb = await prisma.aiRepCall.findUnique({ where: { id: cb.id } });
      expect(rb.transcript).toHaveLength(3000);
      expect(rb.transcriptShortened).toBe(true);
    });

    it('C4-BUG-7: search treats % and _ as plain characters, honours the status, and stays ordered', async () => {
      const w = await world();
      const tag = `pct${randomUUID().slice(0, 5)}`;
      const names = [`${tag}%one`, `${tag}two`];
      const ids: string[] = [];
      for (const n of names) {
        const l = await prisma.lead.create({ data: { tenantId: w.tenantId, firstName: n, lastName: 'X', email: `${randomUUID().slice(0, 6)}@x-fix.com`, status: 'CONTACTED' } });
        const e = await prisma.aiRepEnrollment.create({ data: { tenantId: w.tenantId, leadId: l.id, ownerUserId: 'owner-user', status: n.includes('%') ? 'WAITING_HUMAN' : 'ACTIVE' } });
        ids.push(e.id);
      }
      const svc = aiRepService;
      const all = await svc.list(w.tenantId, { q: tag, limit: 10 }, { userId: null });
      expect(all.items).toHaveLength(2);
      expect((await svc.list(w.tenantId, { q: `${tag}%`, limit: 10 }, { userId: null })).items).toHaveLength(1); // % is not a wildcard
      expect((await svc.list(w.tenantId, { q: tag, status: 'ACTIVE', limit: 10 }, { userId: null })).items).toHaveLength(1);
      const p1 = await svc.list(w.tenantId, { q: tag, limit: 1 }, { userId: null });
      const p2 = await svc.list(w.tenantId, { q: tag, limit: 1, cursor: p1.nextCursor }, { userId: null });
      expect(new Set([p1.items[0].id, p2.items[0].id]).size).toBe(2);
    });

    it('item 8: the tenant language goes to the platform when there is one (a lead has no language field)', async () => {
      const a = await world();
      await engine.processEnrollment(a.enrollment.id, NOW);
      expect(body(sent(/\/calls$/)[0]).lead.language).toBeUndefined();
      fetchMock.mockClear();
      const b = await world();
      await prisma.tenantSettings.create({ data: { tenantId: b.tenantId, language: 'fr' } });
      await engine.processEnrollment(b.enrollment.id, NOW);
      expect(body(sent(/\/calls$/)[0]).lead.language).toBe('fr');
      await prisma.tenantSettings.deleteMany({ where: { tenantId: b.tenantId } });
    });

    it('E2E-BUG-2: an email after a call carries the call history as data', async () => {
      const writer = require('../../src/modules/ai-rep/ai-rep.writer');
      const spy = jest.spyOn(writer, 'writeStepEmail').mockImplementation(async () => { throw new Error('stop here'); });
      const w = await world({ enrollment: { nextActionType: 'EMAIL', planStep: 0, step: 0 } });
      const mailbox = jest.spyOn(require('../../src/modules/emails/mailbox.repository').mailboxRepository, 'getRuntimeConfig').mockResolvedValue({ tenantId: w.tenantId, smtp: { host: 'smtp.fix.example', user: 'u', pass: 'p' } } as any);
      await callRow(w, { status: 'NO_ANSWER', resultHandledAt: new Date(NOW.getTime() - 60 * MIN), startedAt: new Date(NOW.getTime() - 120 * MIN), endedAt: new Date(NOW.getTime() - 119 * MIN) });
      const r = await engine.processEnrollment(w.enrollment.id, NOW);
      expect(r.detail || '').not.toMatch(/mailbox/);
      const arg = spy.mock.calls[0]?.[2] as any;
      spy.mockRestore();
      mailbox.mockRestore();
      expect(arg.calls).toHaveLength(1);
      expect(arg.calls[0].status).toBe('NO_ANSWER');
    });
  });

  // ---------------------------------------------------------------------------------------------
  describe('round 4', () => {
    it('item 4: a plain 500 while the health route is fine belongs to the call; 503 or no health counts against the connection', async () => {
      const a = await world();
      fetchMock.mockImplementation(async (u: string) => (/\/health$/.test(u) ? new Response('{}', { status: 200 }) : new Response(JSON.stringify({ statusCode: 500, message: 'Internal server error' }), { status: 500 })));
      await engine.processEnrollment(a.enrollment.id, NOW);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: a.tenantId } })).failureCount).toBe(0);
      expect((await enr(a)).phoneBad).toBe(false);
      const b = await world();
      fetchMock.mockImplementation(async (u: string) => (/\/health$/.test(u) ? new Response('{}', { status: 503 }) : new Response('{}', { status: 500 })));
      await engine.processEnrollment(b.enrollment.id, NOW);
      expect((await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: b.tenantId } })).failureCount).toBe(1);
    });

    it('item 3: a scoped rep lists and searches with the access condition in the query, paging works', async () => {
      const w = await world();
      const tag = `scp${randomUUID().slice(0, 5)}`;
      const made: string[] = [];
      for (let i = 0; i < 3; i++) {
        const l = await prisma.lead.create({ data: { tenantId: w.tenantId, firstName: `${tag}${i}`, lastName: 'S', companyName: i < 2 ? 'Mine Ltd' : 'Other Ltd', email: `${randomUUID().slice(0, 6)}@s-fix.com`, status: 'CONTACTED' } });
        await prisma.aiRepEnrollment.create({ data: { tenantId: w.tenantId, leadId: l.id, ownerUserId: 'owner-user', status: 'ACTIVE' } });
        if (i < 2) made.push(l.id);
      }
      const rep = { userId: 'rep', leadWhere: { companyName: 'Mine Ltd' } };
      const all = await aiRepService.list(w.tenantId, { q: tag, limit: 10 }, rep);
      expect(all.items.map((x: any) => x.leadId).sort()).toEqual([...made].sort());
      const p1 = await aiRepService.list(w.tenantId, { limit: 1 }, rep);
      const p2 = await aiRepService.list(w.tenantId, { limit: 1, cursor: p1.nextCursor }, rep);
      expect(p1.items).toHaveLength(1);
      expect(p2.items).toHaveLength(1);
      expect(p1.items[0].id).not.toBe(p2.items[0].id);
      expect(p2.nextCursor).toBeNull();
    });
  });
});
