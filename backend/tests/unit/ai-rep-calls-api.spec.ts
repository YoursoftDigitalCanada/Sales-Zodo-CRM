const callFindMany = jest.fn();
const callFindFirst = jest.fn();
const leadFindFirst = jest.fn();
const leadFindMany = jest.fn();
const suppressionFind = jest.fn();
const suppressionUpsert = jest.fn();
const suppressionFindMany = jest.fn();
const suppressionUpdateMany = jest.fn();
const enrollmentFind = jest.fn();
const activityCreate = jest.fn();
const settingsUpdateMany = jest.fn();
const connUpdateMany = jest.fn();
const logEvent = jest.fn();
const getVoiceClient = jest.fn();
const saveConnection = jest.fn();
const getConnectionStatus = jest.fn();
const removeConnection = jest.fn();
const recordVoiceSuccess = jest.fn();
const streamRecording = jest.fn();
const addDoNotCall = jest.fn();
const cancelCall = jest.fn();
const health = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepCall: { findMany: (...a: unknown[]) => callFindMany(...a), findFirst: (...a: unknown[]) => callFindFirst(...a) },
    lead: { findFirst: (...a: unknown[]) => leadFindFirst(...a), findMany: (...a: unknown[]) => leadFindMany(...a) },
    aiRepSuppression: { findUnique: (...a: unknown[]) => suppressionFind(...a), createMany: (...a: unknown[]) => suppressionUpsert(...a), findMany: (...a: unknown[]) => suppressionFindMany(...a), updateMany: (...a: unknown[]) => suppressionUpdateMany(...a) },
    aiRepEnrollment: { findFirst: (...a: unknown[]) => enrollmentFind(...a), findMany: jest.fn().mockResolvedValue([]) },
    leadActivity: { create: (...a: unknown[]) => activityCreate(...a) },
    aiRepSettings: { updateMany: (...a: unknown[]) => settingsUpdateMany(...a), update: jest.fn() },
    aiRepVoiceConnection: { updateMany: (...a: unknown[]) => connUpdateMany(...a) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({ sendAsOwner: jest.fn() }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({
  knowledgeMissing: () => [], knowledgeReady: () => true, suggestedProducts: jest.fn(), getSettings: jest.fn(), updateSettings: jest.fn(),
}));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({
  getVoiceClient: (...a: unknown[]) => getVoiceClient(...a),
  saveConnection: (...a: unknown[]) => saveConnection(...a),
  getConnectionStatus: (...a: unknown[]) => getConnectionStatus(...a),
  removeConnection: (...a: unknown[]) => removeConnection(...a),
  recordVoiceSuccess: (...a: unknown[]) => recordVoiceSuccess(...a),
}));

import { Readable } from 'stream';
import { aiRepController } from '../../src/modules/ai-rep/ai-rep.controller';
import { VoiceError } from '../../src/modules/ai-rep/voice/voice-client';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

function makeReq(opts: { tenantId?: string; admin?: boolean; body?: any; query?: any; params?: any; headers?: any } = {}) {
  const tenantId = opts.tenantId ?? 'tenant-a';
  return {
    body: opts.body ?? {}, query: opts.query ?? {}, params: opts.params ?? {}, headers: opts.headers ?? {},
    context: { tenantId }, tenant: { id: tenantId, settings: { enabledModules: ['ai-assistant'] } },
    permissions: ['sales_assistant.view'],
    dataAccess: { hasFullAccess: Boolean(opts.admin), canAccessAllLeads: Boolean(opts.admin), employeeId: 'emp-1' },
    employee: { id: 'emp-1', role: { isSystemRole: Boolean(opts.admin), name: opts.admin ? 'Admin' : 'Sales' } },
    user: { userId: 'user-1' },
  } as any;
}

async function call(handler: any, req: any, res: any = {}) {
  const json = jest.fn();
  const next = jest.fn();
  handler(req, { json, ...res } as any, next);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return { json, next, error: next.mock.calls[0]?.[0], data: json.mock.calls[0]?.[0]?.data };
}

beforeEach(() => {
  for (const fn of [callFindMany, callFindFirst, leadFindFirst, leadFindMany, suppressionFind, suppressionUpsert, suppressionFindMany, suppressionUpdateMany, enrollmentFind, activityCreate,
    settingsUpdateMany, connUpdateMany, logEvent, getVoiceClient, saveConnection, getConnectionStatus, removeConnection, recordVoiceSuccess,
    streamRecording, addDoNotCall, cancelCall, health]) fn.mockReset();
  callFindMany.mockResolvedValue([]);
  leadFindFirst.mockResolvedValue({ id: UUID_A, phone: '416-555-0123', mobileNo: null, country: 'Canada' });
  leadFindMany.mockResolvedValue([]);
  suppressionFind.mockResolvedValue(null);
  suppressionUpsert.mockResolvedValue({ count: 1 });
  suppressionFindMany.mockResolvedValue([{ id: 'sup1', value: '+14165550123', platformNotifiedAt: null, reason: 'MANUAL' }]);
  suppressionUpdateMany.mockResolvedValue({ count: 1 });
  enrollmentFind.mockResolvedValue(null);
  getVoiceClient.mockResolvedValue({
    streamRecording: (...a: unknown[]) => streamRecording(...a), addDoNotCall: (...a: unknown[]) => addDoNotCall(...a),
    cancelCall: (...a: unknown[]) => cancelCall(...a), health: (...a: unknown[]) => health(...a),
  });
  getConnectionStatus.mockResolvedValue({ connected: true, baseUrl: 'https://voice.example.com', hasApiKey: true });
});

describe('GET /ai-rep/calls (C6)', () => {
  it('lists the tenant\'s calls newest first, without transcripts, in pages', async () => {
    callFindMany.mockResolvedValue([{ id: UUID_A }, { id: UUID_B }, { id: 'x' }]);
    const r = await call(aiRepController.listCalls, makeReq({ admin: true, query: { limit: '2' } }));
    expect(callFindMany.mock.calls[0][0]).toMatchObject({ where: { tenantId: 'tenant-a' }, take: 3, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] });
    expect(callFindMany.mock.calls[0][0].select.transcript).toBeUndefined();
    expect(r.data.items).toHaveLength(2);
    expect(r.data.nextCursor).toBe(UUID_B);
  });

  it('for one lead, checks the caller may see the lead and reports the phone state', async () => {
    suppressionFind.mockResolvedValue({ id: 's1' });
    const r = await call(aiRepController.listCalls, makeReq({ query: { leadId: UUID_A } }));
    expect(leadFindFirst).toHaveBeenCalled();
    expect(JSON.stringify(leadFindFirst.mock.calls[0][0].where)).toContain('"tenantId":"tenant-a"');
    expect(callFindMany.mock.calls[0][0].where).toMatchObject({ tenantId: 'tenant-a', leadId: UUID_A });
    expect(r.data.phone).toEqual({ hasPhone: true, suppressed: true });
  });

  it('a lead the caller cannot see is a 404, and bad query values are a 400', async () => {
    leadFindFirst.mockResolvedValue(null);
    expect((await call(aiRepController.listCalls, makeReq({ query: { leadId: UUID_A } }))).error?.statusCode).toBe(404);
    expect((await call(aiRepController.listCalls, makeReq({ query: { leadId: 'nope' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.listCalls, makeReq({ query: { extra: '1' } }))).error?.statusCode).toBe(400);
  });

  it('a non-admin without a lead filter only gets calls of leads they can access', async () => {
    await call(aiRepController.listCalls, makeReq({}));
    // the access rule goes into the query itself (through the lead relation); no lead ids are loaded
    expect(leadFindMany).not.toHaveBeenCalled();
    expect(callFindMany.mock.calls[0][0].where).toMatchObject({ tenantId: 'tenant-a', lead: { AND: [{ tenantId: 'tenant-a' }, expect.anything()] } });
  });
});

describe('GET /ai-rep/calls/:id and the recording (C6)', () => {
  const stored = { id: UUID_A, tenantId: 'tenant-a', leadId: UUID_B, hasRecording: true, platformCallId: 'plat1', transcript: [{ speaker: 'agent', text: 'Hi' }] };

  it('returns one call with its transcript, scoped to the tenant', async () => {
    callFindFirst.mockResolvedValue(stored);
    leadFindFirst.mockResolvedValue({ id: UUID_B });
    const r = await call(aiRepController.getCall, makeReq({ admin: true, params: { id: UUID_A } }));
    expect(callFindFirst.mock.calls[0][0].where).toEqual({ id: UUID_A, tenantId: 'tenant-a' });
    expect(r.data.transcript).toHaveLength(1);
  });

  it('is a 404 for another tenant\'s call (not found in this tenant)', async () => {
    callFindFirst.mockResolvedValue(null);
    expect((await call(aiRepController.getCall, makeReq({ tenantId: 'tenant-b', params: { id: UUID_A } }))).error?.statusCode).toBe(404);
  });

  it('streams the audio through the CRM; the platform key and address never reach the response', async () => {
    callFindFirst.mockResolvedValue(stored);
    leadFindFirst.mockResolvedValue({ id: UUID_B });
    streamRecording.mockResolvedValue({ status: 206, contentType: 'audio/mpeg', contentLength: '5', contentRange: 'bytes 0-4/10', stream: Readable.from([Buffer.from('audio')]) });
    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res: any = {
      status: jest.fn(), setHeader: (k: string, v: string) => { headers[k] = v; }, on: jest.fn(),
      write: (c: Buffer) => { chunks.push(Buffer.from(c)); return true; }, end: (c?: Buffer) => { if (c) chunks.push(Buffer.from(c)); res.emit?.('finish'); },
      once: jest.fn(), emit: jest.fn(), removeListener: jest.fn(), writableEnded: false,
    };
    await call(aiRepController.recording, makeReq({ params: { id: UUID_A }, headers: { range: 'bytes=0-4' } }), res);
    await new Promise((r) => setTimeout(r, 20));
    expect(streamRecording).toHaveBeenCalledWith('plat1', 'bytes=0-4');
    expect(res.status).toHaveBeenCalledWith(206);
    expect(headers['Content-Type']).toBe('audio/mpeg');
    expect(headers['Content-Range']).toBe('bytes 0-4/10');
    expect(Buffer.concat(chunks).toString()).toBe('audio');
    expect(JSON.stringify(headers)).not.toMatch(/voice\.example|Bearer|key/i);
  });

  it('a call without a recording is a 404; no connection is a clear 400; a platform 404 is a 404', async () => {
    leadFindFirst.mockResolvedValue({ id: UUID_B });
    callFindFirst.mockResolvedValue({ ...stored, hasRecording: false });
    expect((await call(aiRepController.recording, makeReq({ params: { id: UUID_A } }), { status: jest.fn() })).error?.statusCode).toBe(404);
    callFindFirst.mockResolvedValue(stored);
    getVoiceClient.mockResolvedValue(null);
    expect((await call(aiRepController.recording, makeReq({ params: { id: UUID_A } }), { status: jest.fn() })).error?.statusCode).toBe(400);
    getVoiceClient.mockResolvedValue({ streamRecording: () => Promise.reject(new VoiceError('HTTP', 'x', 404)) });
    expect((await call(aiRepController.recording, makeReq({ params: { id: UUID_A } }), { status: jest.fn() })).error?.statusCode).toBe(404);
  });
});

describe('POST /ai-rep/leads/:leadId/do-not-call (C6)', () => {
  it('stores the number as suppressed (tenant scoped), tells the platform, cancels an open call and logs it', async () => {
    enrollmentFind.mockResolvedValue({ id: 'en1', tenantId: 'tenant-a', leadId: UUID_A, ownerUserId: 'u1' });
    callFindMany.mockResolvedValue([{ platformCallId: 'plat9' }]);
    const r = await call(aiRepController.doNotCall, makeReq({ params: { leadId: UUID_A } }));
    expect(suppressionUpsert.mock.calls[0][0]).toMatchObject({
      data: [{ tenantId: 'tenant-a', channel: 'PHONE', value: '+14165550123', reason: 'MANUAL' }],
      skipDuplicates: true,
    });
    await new Promise((resolve) => setImmediate(resolve)); // the open call is cancelled in the background
    expect(addDoNotCall).toHaveBeenCalledWith(['+14165550123'], 'MANUAL');
    expect(cancelCall).toHaveBeenCalledWith('plat9');
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'en1' }), 'DO_NOT_CALL', expect.stringContaining('do not call'), expect.anything());
    expect(r.data).toEqual({ suppressed: 1, platformTold: true });
  });

  it('still suppresses when the platform is unreachable, and writes a timeline entry when there is no enrollment', async () => {
    addDoNotCall.mockRejectedValue(new Error('down'));
    const r = await call(aiRepController.doNotCall, makeReq({ params: { leadId: UUID_A } }));
    expect(r.data).toEqual({ suppressed: 1, platformTold: false });
    expect(activityCreate.mock.calls[0][0].data).toMatchObject({ leadId: UUID_A, type: 'AI_REP' });
    expect(logEvent).not.toHaveBeenCalled();
  });

  it('a lead without a dialable number is a 400; an invisible lead is a 404', async () => {
    leadFindFirst.mockResolvedValue({ id: UUID_A, phone: null, mobileNo: null, country: 'Canada' });
    expect((await call(aiRepController.doNotCall, makeReq({ params: { leadId: UUID_A } }))).error?.statusCode).toBe(400);
    leadFindFirst.mockResolvedValue(null);
    expect((await call(aiRepController.doNotCall, makeReq({ params: { leadId: UUID_A } }))).error?.statusCode).toBe(404);
  });
});

describe('connection endpoints (C6)', () => {
  it('are for owners and admins only', async () => {
    for (const h of [aiRepController.getConnection, aiRepController.saveConnection, aiRepController.deleteConnection, aiRepController.testConnection]) {
      const r = await call(h, makeReq({ body: { baseUrl: 'https://v.example.com' } }));
      expect(r.error?.statusCode).toBe(403);
    }
    expect(saveConnection).not.toHaveBeenCalled();
    expect(removeConnection).not.toHaveBeenCalled();
  });

  it('save validates strictly and never answers with a secret', async () => {
    const bad = await call(aiRepController.saveConnection, makeReq({ admin: true, body: { baseUrl: 'https://v.example.com', extra: 1 } }));
    expect(bad.error?.statusCode).toBe(400);
    const ok = await call(aiRepController.saveConnection, makeReq({ admin: true, body: { baseUrl: 'https://v.example.com', apiKey: 'k', webhookSecret: 's' } }));
    expect(saveConnection).toHaveBeenCalledWith('tenant-a', { baseUrl: 'https://v.example.com', apiKey: 'k', webhookSecret: 's' });
    expect(ok.data.webhookPath).toBe('/api/v1/public/ai-rep/voice-events/tenant-a');
    expect(JSON.stringify(ok.data)).not.toMatch(/"apiKey"|"webhookSecret"|Encrypted/);
  });

  it('the test button reports success and clear failures without echoing the key', async () => {
    health.mockResolvedValue({ ok: true });
    const good = await call(aiRepController.testConnection, makeReq({ admin: true }));
    expect(good.data).toMatchObject({ ok: true });
    expect(recordVoiceSuccess).toHaveBeenCalledWith('tenant-a');
    health.mockRejectedValue(new VoiceError('HTTP', 'Platform answered 401', 401));
    expect((await call(aiRepController.testConnection, makeReq({ admin: true }))).data).toEqual({ ok: false, message: 'The AI calling service did not accept the key.' });
    health.mockRejectedValue(new VoiceError('NETWORK', 'Could not reach'));
    expect((await call(aiRepController.testConnection, makeReq({ admin: true }))).data.message).toMatch(/could not be reached/);
    getVoiceClient.mockResolvedValue(null);
    expect((await call(aiRepController.testConnection, makeReq({ admin: true }))).data.ok).toBe(false);
  });

  it('disconnecting also switches calls off', async () => {
    await call(aiRepController.deleteConnection, makeReq({ admin: true }));
    expect(removeConnection).toHaveBeenCalledWith('tenant-a');
    expect(settingsUpdateMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a', callsEnabled: true }, data: { callsEnabled: false } });
  });
});
