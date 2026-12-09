/**
 * QA (Phase 2, C5): the signed webhook through the REAL express app (createApp): raw-body
 * mount, public route, rate limiter and error handler in front of it.
 * Opt-in: AI_REP_P2_QA_DB=1 and DATABASE_URL = zodo_p2_qa_backend (throwaway). Nothing outside is contacted.
 */
import { createHmac, randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn().mockResolvedValue({ id: 't' }) } }));

const run = process.env.AI_REP_P2_QA_DB === '1' && /zodo_p2_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const SECRET = 'whsec_qa_app_test_secret';

d('voice webhook through the real app (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const connection = require('../../src/modules/ai-rep/voice/voice-connection');
  /* eslint-enable @typescript-eslint/no-var-requires */
  let server: import('http').Server;
  let base = '';
  const tenants: string[] = [];

  beforeAll(async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    for (const t of tenants) {
      await prisma.aiRepCall.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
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

  async function seed() {
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `p2app-${id.slice(0, 8)}`, slug: `p2app-${id.slice(0, 8)}` } });
    tenants.push(id);
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true, callsEnabled: true, voiceAgentId: 'a' } });
    await connection.saveConnection(id, { baseUrl: 'https://voice.qa.example', apiKey: 'k-qa-app-key-1', webhookSecret: SECRET });
    const lead = await prisma.lead.create({ data: { tenantId: id, firstName: 'A', lastName: 'B', email: `a-${id.slice(0, 6)}@x-qa.com`, timezone: 'America/Toronto', phone: '4165550101', country: 'Canada' } });
    const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId: id, leadId: lead.id, ownerUserId: 'u', product: 'P', nextActionType: 'CALL', nextActionAt: new Date() } });
    const call = await prisma.aiRepCall.create({ data: { tenantId: id, enrollmentId: enrollment.id, leadId: lead.id, idempotencyKey: `${enrollment.id}:attempt-1`, platformCallId: `plat-${id.slice(0, 6)}`, toNumber: '+14165550101' } });
    return { id, enrollment, call };
  }
  const sign = (body: string, ts = Math.floor(Date.now() / 1000)) => `t=${ts},v1=${createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('hex')}`;
  async function post(tenantId: string, body: string, signature?: string) {
    const res = await fetch(`${base}/api/v1/public/ai-rep/voice-events/${tenantId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(signature ? { 'X-Agent-Signature': signature, 'X-Agent-Event-Id': 'x' } : {}) },
      body,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  }
  const settle = () => new Promise((r) => setTimeout(r, 500));
  const event = (call: any, over: Record<string, unknown> = {}) => ({
    id: `evt_${randomUUID()}`, type: 'call.summarized', callId: call.platformCallId, externalLeadId: call.leadId, idempotencyKey: call.idempotencyKey,
    status: 'COMPLETED', durationSeconds: 61, salesOutcome: 'NOT_INTERESTED', callbackAt: null, summary: 'No thanks.', nextAction: null, sentiment: 'neutral',
    transcript: [{ speaker: 'lead', text: 'No', at: 3 }], hasRecording: true, ...over,
  });

  it('signed over the exact bytes sent: accepted and applied; same JSON re-serialised with other spacing: refused', async () => {
    const a = await seed();
    const obj = event(a.call);
    const compact = JSON.stringify(obj);
    expect((await post(a.id, JSON.stringify(obj, null, 2), sign(compact))).status).toBe(401);
    expect((await post(a.id, compact, sign(compact))).status).toBe(200);
    await settle();
    expect(await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
    expect(await prisma.salesCall.count({ where: { tenantId: a.id } })).toBe(1);
  });

  it('no header, old and future timestamps: 401 and nothing applied', async () => {
    const a = await seed();
    const body = JSON.stringify(event(a.call));
    const now = Math.floor(Date.now() / 1000);
    expect((await post(a.id, body)).status).toBe(401);
    expect((await post(a.id, body, sign(body, now - 400))).status).toBe(401);
    expect((await post(a.id, body, sign(body, now + 400))).status).toBe(401);
    await settle();
    expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).status).toBe('ACTIVE');
  });

  it('a 3 MB body is refused with a 4xx (never 5xx) and the app keeps answering', async () => {
    const a = await seed();
    const big = JSON.stringify({ id: 'evt_big', type: 'call.finished', callId: 'c', status: 'NO_ANSWER', summary: 'x'.repeat(3 * 1024 * 1024) });
    const r = await post(a.id, big, sign(big));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    const ok = JSON.stringify(event(a.call));
    expect((await post(a.id, ok, sign(ok))).status).toBe(200);
  });

  it('an unknown tenant id answers exactly like a wrong signature (401)', async () => {
    const body = JSON.stringify({ id: 'evt_1', type: 'call.finished', callId: 'c', status: 'NO_ANSWER' });
    const r = await post(randomUUID(), body, sign(body));
    expect(r.status).toBe(401);
  });

  it('a 100 KB transcript event is answered in well under a second', async () => {
    const a = await seed();
    const body = JSON.stringify(event(a.call, { transcript: Array.from({ length: 800 }, (_, i) => ({ speaker: i % 2 ? 'lead' : 'agent', text: 'word '.repeat(25), at: i })) }));
    const t0 = Date.now();
    expect((await post(a.id, body, sign(body))).status).toBe(200);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
