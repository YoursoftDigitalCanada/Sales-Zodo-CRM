/**
 * AI Sales Rep, Phase 2 C6: the do-not-call notice to the AI calling service is durable.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 */
import http from 'http';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url && process.env.DATABASE_URL === url ? describe : describe.skip;

describeDb('durable do-not-call notices (C6)', () => {
  let prisma: any;
  const run = randomUUID().slice(0, 8);
  const tA = `dnc-a-${run}`;
  const tB = `dnc-b-${run}`;
  const tC = `dnc-c-${run}`; // no connection
  const seen: Record<string, Array<{ auth?: string; body: any }>> = { A: [], B: [] };
  let mode: 'ok' | 'error' = 'ok';
  const servers: http.Server[] = [];

  const startPlatform = async (key: 'A' | 'B') => {
    const srv = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        seen[key].push({ auth: req.headers.authorization, body: b ? JSON.parse(b) : null });
        res.statusCode = mode === 'ok' ? 200 : 500;
        res.setHeader('content-type', 'application/json');
        res.end('{}');
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    servers.push(srv);
    return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  };
  const addRow = (tenantId: string, value: string, data: Record<string, unknown> = {}) =>
    prisma.aiRepSuppression.create({ data: { tenantId, channel: 'PHONE', value, reason: 'MANUAL', source: 'user', ...data } });
  const row = (tenantId: string, value: string) => prisma.aiRepSuppression.findFirst({ where: { tenantId, value } });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    const { saveConnection } = require('../../src/modules/ai-rep/voice/voice-connection');
    for (const id of [tA, tB, tC]) await prisma.tenant.create({ data: { id, name: id, slug: id } });
    await saveConnection(tA, { baseUrl: await startPlatform('A'), apiKey: 'key-a', webhookSecret: 'wh-a' });
    await saveConnection(tB, { baseUrl: await startPlatform('B'), apiKey: 'key-b', webhookSecret: 'wh-b' });
  });
  afterAll(async () => {
    for (const s of servers) await new Promise((r) => s.close(r));
    if (!prisma) return;
    const w = { where: { tenantId: { in: [tA, tB, tC] } } };
    await prisma.aiRepSuppression.deleteMany(w);
    await prisma.aiRepVoiceConnection.deleteMany(w);
    await prisma.tenant.deleteMany({ where: { id: { in: [tA, tB, tC] } } });
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    mode = 'ok';
    seen.A.length = 0;
    seen.B.length = 0;
    await prisma.aiRepSuppression.deleteMany({ where: { tenantId: { in: [tA, tB, tC] } } });
  });

  it('a pending row (as left by a crashed server) is sent by the next tick and stamped', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550111');
    expect(await retryPendingDoNotCall()).toBe(1);
    expect(seen.A).toHaveLength(1);
    expect(seen.A[0].auth).toBe('Bearer key-a');
    expect(seen.A[0].body).toMatchObject({ numbers: ['+14165550111'], reason: 'MANUAL' });
    expect((await row(tA, '+14165550111')).platformNotifiedAt).not.toBeNull();
  });

  it('is not sent twice', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550112');
    await retryPendingDoNotCall();
    await retryPendingDoNotCall();
    expect(seen.A).toHaveLength(1);
  });

  it('a failed send is counted and retried; success later stamps it', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550113');
    mode = 'error';
    expect(await retryPendingDoNotCall()).toBe(0);
    let r = await row(tA, '+14165550113');
    expect(r.platformNotifiedAt).toBeNull();
    expect(r.platformAttempts).toBe(1);
    mode = 'ok';
    expect(await retryPendingDoNotCall()).toBe(1);
    r = await row(tA, '+14165550113');
    expect(r.platformNotifiedAt).not.toBeNull();
  });

  it('each tenant is told only its own numbers, with its own key', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550114');
    await addRow(tB, '+14165550115');
    expect(await retryPendingDoNotCall()).toBe(2);
    expect(seen.A.map((s) => s.body.numbers)).toEqual([['+14165550114']]);
    expect(seen.B.map((s) => s.body.numbers)).toEqual([['+14165550115']]);
    expect(seen.A[0].auth).toBe('Bearer key-a');
    expect(seen.B[0].auth).toBe('Bearer key-b');
  });

  it('with no connection the row waits quietly: nothing sent, nothing counted', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tC, '+14165550116');
    expect(await retryPendingDoNotCall()).toBe(0);
    const r = await row(tC, '+14165550116');
    expect(r.platformNotifiedAt).toBeNull();
    expect(r.platformAttempts).toBe(0);
    expect(seen.A.length + seen.B.length).toBe(0);
  });

  it('gives up after a bounded number of failed tries', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550117');
    mode = 'error';
    for (let i = 0; i < 25; i++) await retryPendingDoNotCall();
    expect(seen.A.length).toBe(20);
    mode = 'ok';
    expect(await retryPendingDoNotCall()).toBe(0);
  });

  it('rows from other reasons (platform-reported, wrong number) are never sent', async () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
    await addRow(tA, '+14165550118', { reason: 'DO_NOT_CALL', source: 'platform' });
    await addRow(tA, '+14165550119', { reason: 'WRONG_NUMBER' });
    expect(await retryPendingDoNotCall()).toBe(0);
    expect(seen.A).toHaveLength(0);
  });
});
