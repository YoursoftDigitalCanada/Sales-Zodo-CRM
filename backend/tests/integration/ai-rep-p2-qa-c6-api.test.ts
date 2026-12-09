/**
 * QA: AI Sales Rep, Phase 2 task C6 (calls API) — HTTP tests with a real database.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 * The platform is a local mock HTTP server; no real service is contacted.
 */
import express from 'express';
import http from 'http';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';

const actors = new Map<string, { employee: any; permissions: string[] }>();

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/common/middleware/auth.middleware', () => {
  const actual = jest.requireActual('../../src/common/middleware/auth.middleware');
  return {
    ...actual,
    loadEmployee: (req: any, _res: any, next: any) => {
      const a = actors.get(req.user?.employeeId);
      if (!a) return next(Object.assign(new Error('Employee not found'), { statusCode: 401 }));
      req.employee = a.employee;
      req.permissions = a.permissions;
      next();
    },
  };
});

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url && process.env.DATABASE_URL === url ? describe : describe.skip;

const API_KEY = 'qa-key-' + randomUUID();
const WH_SECRET = 'qa-whsec-' + randomUUID();

describeDb('AI calls API (C6)', () => {
  let prisma: any;
  let server: any;
  let platform: http.Server;
  let platformUrl = '';
  let base = '';
  const platformSeen: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders }> = [];
  let platformMode: 'ok' | 'denied' | 'error' | 'html' = 'ok';
  const run = randomUUID().slice(0, 8);
  const tA = `qa-c6-a-${run}`;
  const tB = `qa-c6-b-${run}`;
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  const lead: Record<string, string> = {};
  const call: Record<string, string> = {};

  async function api(actor: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${base}/api/v1/ai-rep${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-qa-actor': actor, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* binary */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean, permissions = ['sales_assistant.view', 'leads.view']) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, {
      employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } },
      permissions,
    });
  }

  async function makeLead(key: string, tenantId: string, data: Record<string, unknown> = {}) {
    const l = await prisma.lead.create({
      data: { tenantId, firstName: key, lastName: 'QA', email: `${key}-${run}@acme-qa.invalid`, phone: '416-555-0123', country: 'Canada', ...data } as any,
    });
    lead[key] = l.id;
    return l.id;
  }

  async function makeCall(key: string, tenantId: string, leadId: string, data: Record<string, unknown> = {}) {
    let enr = await prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId } });
    if (!enr) enr = await prisma.aiRepEnrollment.create({ data: { tenantId, leadId, status: 'ACTIVE', nextActionType: 'CALL', ownerUserId: userIds[0] } as any });
    const c = await prisma.aiRepCall.create({
      data: { tenantId, enrollmentId: enr.id, leadId, idempotencyKey: `${key}-${run}`, toNumber: '+14165550123', platformCallId: `pc-${key}-${run}`, status: 'COMPLETED', ...data } as any,
    });
    call[key] = c.id;
    return c.id;
  }

  const putConn = (extra: Record<string, unknown> = {}) =>
    api('ownerA', 'PUT', '/calls/connection', { baseUrl: platformUrl, apiKey: API_KEY, webhookSecret: WH_SECRET, ...extra });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    platform = http.createServer((req, res) => {
      platformSeen.push({ method: req.method!, url: req.url!, headers: req.headers });
      if (platformMode === 'denied') { res.statusCode = 401; res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ message: 'bad key ' + API_KEY })); }
      if (platformMode === 'error') { res.statusCode = 500; return res.end('boom ' + API_KEY); }
      if (req.url!.endsWith('/recording') && platformMode === 'html') { res.statusCode = 200; res.setHeader('content-type', 'text/html'); return res.end('<script>alert(1)</script>'); }
      if (req.url!.endsWith('/recording')) {
        const range = req.headers.range;
        res.statusCode = range ? 206 : 200;
        res.setHeader('content-type', 'audio/mpeg');
        if (range) res.setHeader('content-range', 'bytes 0-3/10');
        return res.end(Buffer.from([1, 2, 3, 4]));
      }
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
    await new Promise<void>((r) => platform.listen(0, '127.0.0.1', r));
    platformUrl = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`;

    for (const id of [tA, tB]) await prisma.tenant.create({ data: { id, name: id, slug: id } as any });
    await makeEmployee('ownerA', tA, 'Owner', true);
    await makeEmployee('salesA', tA, 'Sales', false);
    await makeEmployee('sales2A', tA, 'Sales', false);
    await makeEmployee('noAiA', tA, 'NoAi', false, ['leads.view']);
    await makeEmployee('ownerB', tB, 'Owner', true);
    await makeLead('mine', tA, { assignedToId: emp.salesA.id });
    await makeLead('theirs', tA, { assignedToId: emp.sales2A.id });
    await makeLead('nophone', tA, { phone: null, mobileNo: null });
    await makeLead('foreign', tB);
    await makeCall('mine1', tA, lead.mine, { startedAt: new Date('2026-01-01T10:00:00Z'), transcript: [{ speaker: 'agent', text: 'hi' }], hasRecording: true });
    await makeCall('mine2', tA, lead.mine, { startedAt: new Date('2026-01-02T10:00:00Z') });
    await makeCall('mine3', tA, lead.mine, { startedAt: new Date('2026-01-03T10:00:00Z') });
    await makeCall('theirs1', tA, lead.theirs, { startedAt: new Date('2026-01-04T10:00:00Z'), transcript: [{ speaker: 'agent', text: 'secret' }], hasRecording: true });
    await makeCall('foreign1', tB, lead.foreign, { hasRecording: true, transcript: [{ speaker: 'agent', text: 'B' }] });

    const app = express();
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const e = emp[String(req.headers['x-qa-actor'] || '')];
      if (e) {
        req.user = { userId: e.userId, employeeId: e.id, tenantId: e.tenantId };
        req.context = { tenantId: e.tenantId };
        req.tenant = { id: e.tenantId, settings: { enabledModules: ['ai-assistant', 'leads'] } };
      }
      next();
    });
    app.use('/api/v1', (req: any, res: any, next: any) => moduleGuard(req, res, next));
    app.use('/api/v1/ai-rep', router);
    app.use((err: any, _req: any, res: any, _n: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
    await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (platform) await new Promise((r) => platform.close(r));
    if (!prisma) return;
    const tenants = [tA, tB];
    const w = { where: { tenantId: { in: tenants } } };
    await prisma.aiRepCall.deleteMany(w);
    await prisma.aiRepEvent.deleteMany(w);
    await prisma.aiRepEnrollment.deleteMany(w);
    await prisma.aiRepSuppression.deleteMany(w);
    await prisma.aiRepVoiceConnection.deleteMany(w);
    await prisma.aiRepSettings.deleteMany(w);
    await prisma.auditLog.deleteMany(w).catch(() => undefined);
    await prisma.lead.deleteMany(w);
    await prisma.employee.deleteMany(w);
    await prisma.role.deleteMany(w);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    await prisma.$disconnect();
  }, 60_000);

  beforeEach(() => { platformSeen.length = 0; platformMode = 'ok'; });

  describe('permissions', () => {
    const routes: Array<[string, string, unknown]> = [
      ['GET', '/calls', undefined], ['GET', '/calls/connection', undefined], ['PUT', '/calls/connection', { baseUrl: 'https://x.example.com' }],
      ['DELETE', '/calls/connection', undefined], ['POST', '/calls/connection/test', undefined], ['POST', `/leads/${randomUUID()}/do-not-call`, undefined],
    ];
    it.each(routes)('a user without the AI permission is refused: %s %s', async (m, p, b) => {
      expect((await api('noAiA', m, p, b)).status).toBe(403);
    });
    it.each(routes.filter((r) => r[1].includes('connection')))('connection routes are admin-only: %s %s', async (m, p, b) => {
      expect((await api('salesA', m, p, b)).status).toBe(403);
    });
    it('a rep may read the calls list', async () => {
      expect((await api('salesA', 'GET', '/calls')).status).toBe(200);
    });
  });

  describe('connection: secrets and validation', () => {
    it('saves, never returns the key or secret on PUT, GET, or settings', async () => {
      const put = await putConn();
      expect(put.status).toBe(200);
      const get = await api('ownerA', 'GET', '/calls/connection');
      const settings = await api('ownerA', 'GET', '/settings');
      for (const r of [put, get, settings]) {
        expect(r.text).not.toContain(API_KEY);
        expect(r.text).not.toContain(WH_SECRET);
        expect(r.text.toLowerCase()).not.toMatch(/apikeyencrypted|webhooksecretencrypted|"enc:/);
      }
      expect(get.body.data).toMatchObject({ connected: true, hasApiKey: true, hasWebhookSecret: true });
      const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: tA } });
      expect(row.apiKeyEncrypted).not.toContain(API_KEY);
    });
    it('saving the address without re-entering the key keeps the stored one', async () => {
      await putConn();
      const before = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: tA } });
      const r = await api('ownerA', 'PUT', '/calls/connection', { baseUrl: platformUrl + '/', enabled: true });
      expect(r.status).toBe(200);
      const after = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: tA } });
      expect(after.apiKeyEncrypted).toBe(before.apiKeyEncrypted);
      expect(after.webhookSecretEncrypted).toBe(before.webhookSecretEncrypted);
      expect(after.baseUrl).toBe(platformUrl);
    });
    it('first save needs both secrets', async () => {
      const r = await api('ownerB', 'PUT', '/calls/connection', { baseUrl: 'https://voice.example.com', apiKey: 'k' });
      expect(r.status).toBe(400);
    });
    it('rejects unknown fields, empty and non-string values', async () => {
      expect((await putConn({ extra: 1 })).status).toBe(400);
      expect((await api('ownerA', 'PUT', '/calls/connection', {})).status).toBe(400);
      expect((await putConn({ baseUrl: '' })).status).toBe(400);
      expect((await putConn({ baseUrl: 12 })).status).toBe(400);
      expect((await putConn({ apiKey: '   ' })).status).toBe(400);
      expect((await putConn({ enabled: 'yes' })).status).toBe(400);
    });
    it.each(['ftp://voice.example.com', 'http://voice.example.com', 'https://user:pw@voice.example.com', 'https://voice.example.com?x=1', 'javascript:alert(1)', 'voice.example.com'])(
      'rejects bad base URL %s', async (baseUrl) => {
        expect((await putConn({ baseUrl })).status).toBe(400);
      });
    it.each(['https://169.254.169.254', 'https://10.0.0.5', 'https://192.168.1.10', 'https://172.16.0.1', 'https://[::1]', 'https://127.0.0.1', 'https://localhost', 'https://0.0.0.0', 'https://[fd00::1]', 'https://[::ffff:169.254.169.254]', 'https://metadata.google.internal'])(
      'C6-BUG-1: refuses a private or internal address %s (server-side request forgery)', async (baseUrl) => {
        const r = await putConn({ baseUrl });
        expect(r.status).toBe(400);
      });
    it('http on a non-local address is refused', async () => {
      expect((await putConn({ baseUrl: 'http://10.0.0.5' })).status).toBe(400);
    });
  });

  describe('connection test', () => {
    it('reports success', async () => {
      await putConn();
      const r = await api('ownerA', 'POST', '/calls/connection/test');
      expect(r.body.data.ok).toBe(true);
      const seen = platformSeen.find((p) => p.url.endsWith('/health'));
      expect(seen?.headers.authorization).toBe(`Bearer ${API_KEY}`);
    });
    it('reports a refused key clearly and never leaks the key', async () => {
      await putConn();
      platformMode = 'denied';
      const r = await api('ownerA', 'POST', '/calls/connection/test');
      expect(r.body.data.ok).toBe(false);
      expect(r.body.data.message).toMatch(/key/i);
      expect(r.text).not.toContain(API_KEY);
      const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: tA } });
      expect(String(row.lastError)).not.toContain(API_KEY);
    });
    it('reports a server error and an unreachable host clearly', async () => {
      await putConn();
      platformMode = 'error';
      const r = await api('ownerA', 'POST', '/calls/connection/test');
      expect(r.body.data).toMatchObject({ ok: false });
      expect(r.text).not.toContain(API_KEY);
      await api('ownerA', 'PUT', '/calls/connection', { baseUrl: 'http://127.0.0.1:1' });
      const r2 = await api('ownerA', 'POST', '/calls/connection/test');
      expect(r2.body.data.ok).toBe(false);
      expect(r2.body.data.message).toMatch(/reach|address/i);
      expect(r2.text).not.toContain(API_KEY);
    }, 60_000);
    it('with no connection says so (tenant isolation: B has none)', async () => {
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: tB } });
      const r = await api('ownerB', 'POST', '/calls/connection/test');
      expect(r.body.data.ok).toBe(false);
      expect(platformSeen.length).toBe(0);
    });
    it('tenant B never sees tenant A connection', async () => {
      await putConn();
      const r = await api('ownerB', 'GET', '/calls/connection');
      expect(r.body.data.connected).toBe(false);
      expect(r.text).not.toContain(platformUrl);
    });
  });

  describe('settings validation for calls', () => {
    const put = (b: unknown) => api('ownerA', 'PUT', '/settings', b);
    it.each([
      ['callEnd before callStart', { callStart: '18:00', callEnd: '09:00' }],
      ['callEnd equal callStart', { callStart: '09:00', callEnd: '09:00' }],
      ['bad time', { callStart: '25:00' }],
      ['empty days', { callDays: [] }],
      ['day 7', { callDays: [7] }],
      ['duplicate days', { callDays: [1, 1] }],
      ['attempts 0', { maxCallAttempts: 0 }],
      ['attempts 11', { maxCallAttempts: 11 }],
      ['attempts 1.5', { maxCallAttempts: 1.5 }],
      ['per day 0', { maxCallsPerDay: 0 }],
      ['per day 1001', { maxCallsPerDay: 1001 }],
      ['per day string', { maxCallsPerDay: '5' }],
      ['unknown field', { callsEnabledd: true }],
      ['plan empty', { plan: [] }],
      ['plan not array', { plan: 'x' }],
      ['plan first not day 0', { plan: [{ channel: 'EMAIL', day: 1 }] }],
      ['plan backwards', { plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 5 }, { channel: 'EMAIL', day: 3 }] }],
      ['plan no email', { plan: [{ channel: 'CALL', day: 0 }] }],
      ['plan bad channel', { plan: [{ channel: 'SMS', day: 0 }] }],
      ['plan extra key', { plan: [{ channel: 'EMAIL', day: 0, x: 1 }] }],
      ['plan negative day', { plan: [{ channel: 'EMAIL', day: -1 }] }],
      ['plan day 91', { plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 91 }] }],
      ['plan fractional day', { plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1.5 }] }],
      ['plan 13 steps', { plan: Array.from({ length: 13 }, (_, i) => ({ channel: 'EMAIL', day: i })) }],
      ['plan with call before any email on day 0 only', { plan: [{ channel: 'CALL', day: 0 }, { channel: 'CALL', day: 1 }] }],
    ])('rejects %s', async (_n, body) => {
      expect((await put(body)).status).toBe(400);
    });
    it('SUSPICION: rejects a plan with the same channel twice on the same day', async () => {
      const r = await put({ plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 2 }, { channel: 'CALL', day: 2 }] });
      expect(r.status).toBe(400);
    });
    it('callsEnabled needs a connection and a voice agent', async () => {
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: tA } });
      expect((await put({ callsEnabled: true, voiceAgentId: 'agent-1' })).status).toBe(400);
      await putConn();
      expect((await put({ callsEnabled: true })).status).toBe(400);
      expect((await put({ callsEnabled: true, voiceAgentId: 'agent-1' })).status).toBe(200);
    });
    it('a valid hours/days/limits/plan save round-trips', async () => {
      const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 4 }];
      const r = await put({ callStart: '10:00', callEnd: '16:30', callDays: [5, 1, 3], maxCallAttempts: 4, maxCallsPerDay: 20, plan });
      expect(r.status).toBe(200);
      const g = await api('ownerA', 'GET', '/settings');
      expect(g.body.data.settings).toMatchObject({ callStart: '10:00', callEnd: '16:30', callDays: [1, 3, 5], maxCallAttempts: 4, maxCallsPerDay: 20, plan });
    });
    it('changing only callEnd to before the stored callStart is refused', async () => {
      await put({ callStart: '10:00', callEnd: '16:00' });
      expect((await put({ callEnd: '09:00' })).status).toBe(400);
    });
    it('a non-admin cannot change settings? (Phase 1 rule is kept)', async () => {
      const r = await api('salesA', 'PUT', '/settings', { callsEnabled: false });
      expect([200, 403]).toContain(r.status);
    });
  });

  describe('DELETE connection', () => {
    it('removes the connection and switches calls off', async () => {
      await putConn();
      await api('ownerA', 'PUT', '/settings', { voiceAgentId: 'a1' });
      expect((await api('ownerA', 'PUT', '/settings', { callsEnabled: true })).status).toBe(200);
      const d = await api('ownerA', 'DELETE', '/calls/connection');
      expect(d.status).toBe(200);
      expect(d.body.data.connected).toBe(false);
      const s = await api('ownerA', 'GET', '/settings');
      expect(s.body.data.settings.callsEnabled).toBe(false);
    });
    it('does not touch another tenant', async () => {
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: tB } });
      await api('ownerA', 'PUT', '/calls/connection', { baseUrl: platformUrl, apiKey: API_KEY, webhookSecret: WH_SECRET });
      await api('ownerB', 'DELETE', '/calls/connection');
      expect((await api('ownerA', 'GET', '/calls/connection')).body.data.connected).toBe(true);
    });
  });

  describe('calls list and detail', () => {
    it('admin sees only own tenant, newest first, no transcript in the list', async () => {
      const r = await api('ownerA', 'GET', '/calls');
      const ids = r.body.data.items.map((i: any) => i.id);
      expect(ids).toEqual([call.theirs1, call.mine3, call.mine2, call.mine1]);
      expect(ids).not.toContain(call.foreign1);
      expect(r.text).not.toContain('secret');
      expect(r.body.data.items[0]).not.toHaveProperty('transcript');
    });
    it('a rep sees only calls of leads they can see', async () => {
      const r = await api('salesA', 'GET', '/calls');
      const ids = r.body.data.items.map((i: any) => i.id);
      expect(ids).toEqual([call.mine3, call.mine2, call.mine1]);
    });
    it('a rep cannot open another rep call, its transcript or recording', async () => {
      expect((await api('salesA', 'GET', `/calls/${call.theirs1}`)).status).toBe(404);
      expect((await api('salesA', 'GET', `/calls/${call.theirs1}/recording`)).status).toBe(404);
      expect((await api('salesA', 'GET', `/calls?leadId=${lead.theirs}`)).status).toBe(404);
    });
    it('detail returns the transcript to a permitted user', async () => {
      const r = await api('salesA', 'GET', `/calls/${call.mine1}`);
      expect(r.status).toBe(200);
      expect(r.body.data.transcript[0].text).toBe('hi');
    });
    it('tenant isolation on every route', async () => {
      expect((await api('ownerA', 'GET', `/calls/${call.foreign1}`)).status).toBe(404);
      expect((await api('ownerA', 'GET', `/calls/${call.foreign1}/recording`)).status).toBe(404);
      expect((await api('ownerA', 'GET', `/calls?leadId=${lead.foreign}`)).status).toBe(404);
      expect((await api('ownerA', 'POST', `/leads/${lead.foreign}/do-not-call`)).status).toBe(404);
      expect((await api('ownerB', 'GET', `/calls/${call.mine1}`)).status).toBe(404);
      const c = await api('ownerA', 'GET', `/calls?cursor=${call.foreign1}`);
      expect(JSON.stringify(c.body)).not.toContain(call.foreign1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: tB } })).toBe(0);
      expect(platformSeen.length).toBe(0);
    });
    it('bad ids and query are 400', async () => {
      expect((await api('ownerA', 'GET', '/calls/not-a-uuid')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/calls?limit=0')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/calls?limit=101')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/calls?limit=abc')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/calls?cursor=zzz')).status).toBe(400);
      expect((await api('ownerA', 'GET', '/calls?foo=1')).status).toBe(400);
      expect((await api('ownerA', 'POST', '/leads/zzz/do-not-call')).status).toBe(400);
    });
    it('pages without gaps or duplicates and filters by lead', async () => {
      const p1 = await api('ownerA', 'GET', '/calls?limit=2');
      expect(p1.body.data.items.length).toBe(2);
      expect(p1.body.data.nextCursor).toBeTruthy();
      const p2 = await api('ownerA', 'GET', `/calls?limit=2&cursor=${p1.body.data.nextCursor}`);
      expect([...p1.body.data.items, ...p2.body.data.items].map((i: any) => i.id)).toEqual([call.theirs1, call.mine3, call.mine2, call.mine1]);
      expect(p2.body.data.nextCursor).toBeNull();
      const byLead = await api('ownerA', 'GET', `/calls?leadId=${lead.mine}`);
      expect(byLead.body.data.items.length).toBe(3);
      expect(byLead.body.data.phone).toMatchObject({ hasPhone: true, suppressed: false });
    });
    it('C6-BUG-3: a rep scoped to few leads still sees all their calls when the tenant has more than 1000 other leads with calls', async () => {
      // visibleCallLeadIds reads at most 1000 distinct lead ids of the WHOLE tenant before filtering by access.
      const enr = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tA, leadId: lead.theirs } });
      const leads = Array.from({ length: 1010 }, (_, i) => ({ tenantId: tA, firstName: `bulk${i}`, lastName: 'x', email: `bulk${i}-${run}@acme-qa.invalid`, assignedToId: emp.sales2A.id }));
      await prisma.lead.createMany({ data: leads as any });
      const created = await prisma.lead.findMany({ where: { tenantId: tA, firstName: { startsWith: 'bulk' } }, select: { id: true } });
      await prisma.aiRepCall.createMany({
        data: created.map((l: any, i: number) => ({ tenantId: tA, enrollmentId: enr.id, leadId: l.id, idempotencyKey: `bulk-${i}-${run}`, toNumber: '+14165550123', startedAt: new Date('2025-01-01T00:00:00Z') })) as any,
      });
      await makeEmployee('sales4A', tA, 'Sales', false);
      const mine = Array.from({ length: 200 }, (_, i) => ({ tenantId: tA, firstName: `rep4-${i}`, lastName: 'x', email: `rep4-${i}-${run}@acme-qa.invalid`, assignedToId: emp.sales4A.id }));
      await prisma.lead.createMany({ data: mine as any });
      const mineLeads = await prisma.lead.findMany({ where: { tenantId: tA, assignedToId: emp.sales4A.id }, select: { id: true } });
      await prisma.aiRepCall.createMany({
        data: mineLeads.map((l: any, i: number) => ({ tenantId: tA, enrollmentId: enr.id, leadId: l.id, idempotencyKey: `rep4-${i}-${run}`, toNumber: '+14165550123' })) as any,
      });
      let total = 0; let cursor = '';
      for (let n = 0; n < 10; n++) {
        const r = await api('sales4A', 'GET', `/calls?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
        total += r.body.data.items.length;
        if (!r.body.data.nextCursor) break;
        cursor = r.body.data.nextCursor;
      }
      expect(total).toBe(200);
    }, 60_000);
  });

  describe('recording', () => {
    beforeEach(async () => { await putConn(); });
    it('streams audio, passes Range, never exposes platform url or key', async () => {
      const r = await fetch(`${base}/api/v1/ai-rep/calls/${call.mine1}/recording`, { headers: { 'x-qa-actor': 'salesA', range: 'bytes=0-3' } });
      expect(r.status).toBe(206);
      expect(r.headers.get('content-range')).toBe('bytes 0-3/10');
      expect(r.headers.get('content-type')).toBe('audio/mpeg');
      const hs: string[] = []; (r.headers as any).forEach((v: string, k: string) => hs.push(`${k}:${v}`)); const all = hs.join('\n');
      expect(all).not.toContain(API_KEY);
      expect(all).not.toContain(platformUrl);
      const seen = platformSeen.find((p) => p.url.endsWith('/recording'))!;
      expect(seen.headers.range).toBe('bytes=0-3');
      expect(seen.url).toContain(`pc-mine1-${run}`);
    });
    it('a hostile Range header is not forwarded', async () => {
      const r = await fetch(`${base}/api/v1/ai-rep/calls/${call.mine1}/recording`, { headers: { 'x-qa-actor': 'salesA', range: 'bytes=0-1,5-9' } });
      await r.arrayBuffer();
      const seen = platformSeen.find((p) => p.url.endsWith('/recording'))!;
      expect(seen.headers.range).toBeUndefined();
    });
    it('404 for a call without a recording; 400 clear when platform is down or disconnected; no key leak', async () => {
      expect((await api('salesA', 'GET', `/calls/${call.mine2}/recording`)).status).toBe(404);
      platformMode = 'error';
      const e = await api('salesA', 'GET', `/calls/${call.mine1}/recording`);
      expect(e.status).toBe(400);
      expect(e.text).not.toContain(API_KEY);
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: tA } });
      expect((await api('salesA', 'GET', `/calls/${call.mine1}/recording`)).status).toBe(400);
    });
    it('C6-BUG-4: a platform answer with Content-Type text/html is not relayed as html from the CRM origin', async () => {
      platformMode = 'html';
      const r = await fetch(`${base}/api/v1/ai-rep/calls/${call.mine1}/recording`, { headers: { 'x-qa-actor': 'salesA' } });
      await r.text();
      const ct = r.headers.get('content-type') || '';
      expect(ct.startsWith('audio/') || r.headers.get('x-content-type-options') === 'nosniff' || r.status >= 400).toBe(true);
    });
  });

  describe('do not call', () => {
    it('writes suppression, is idempotent, tells the platform, and is logged', async () => {
      await putConn();
      const r1 = await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      expect(r1.status).toBe(200);
      expect(r1.body.data).toMatchObject({ suppressed: 1, platformTold: true });
      const r2 = await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      expect(r2.status).toBe(200);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: tA, channel: 'PHONE', value: '+14165550123' } })).toBe(1);
      expect(platformSeen.some((p) => p.method === 'PUT' && p.url.endsWith('/do-not-call'))).toBe(true);
      const ev = await prisma.aiRepEvent.count({ where: { tenantId: tA, leadId: lead.mine, type: 'DO_NOT_CALL' } });
      expect(ev).toBeGreaterThanOrEqual(1);
      const act = await prisma.leadActivity.count({ where: { leadId: lead.mine, title: { contains: 'do not call' } } });
      expect(act).toBeGreaterThanOrEqual(1);
    });
    it('C6-BUG-2: second click does not add a second timeline entry (idempotent)', async () => {
      const before = await prisma.leadActivity.count({ where: { leadId: lead.mine, title: { contains: 'do not call' } } });
      await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      const after = await prisma.leadActivity.count({ where: { leadId: lead.mine, title: { contains: 'do not call' } } });
      expect(after).toBe(before);
    });
    it('still suppresses when the platform is unreachable and when disconnected', async () => {
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: tA } });
      await api('ownerA', 'PUT', '/calls/connection', { baseUrl: 'http://127.0.0.1:1' });
      const r = await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      expect(r.status).toBe(200);
      expect(r.body.data.platformTold).toBe(false);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: tA } })).toBe(1);
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: tA } });
      await api('ownerA', 'DELETE', '/calls/connection');
      expect((await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`)).status).toBe(200);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: tA } })).toBe(1);
    }, 90_000);
    it('refused for a lead the rep cannot see, and for a lead with no number', async () => {
      expect((await api('salesA', 'POST', `/leads/${lead.theirs}/do-not-call`)).status).toBe(404);
      expect((await api('ownerA', 'POST', `/leads/${lead.nophone}/do-not-call`)).status).toBe(400);
    });
    it('the list reports suppressed=true afterwards', async () => {
      const r = await api('salesA', 'GET', `/calls?leadId=${lead.mine}`);
      expect(r.body.data.phone.suppressed).toBe(true);
    });
  });

  describe('round 2: do-not-call retry queue', () => {
    it('a failed platform notice is queued once (not per click), delivered later with the right tenant, and then forgotten', async () => {
      const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
      await retryPendingDoNotCall(); // drain whatever earlier tests queued
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: tA } });
      await putConn();
      platformMode = 'error';
      await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(0); // still failing: re-queued, not lost
      expect(platformSeen.filter((p) => p.url.endsWith('/do-not-call')).length).toBe(1); // one queued entry, not three
      platformMode = 'ok';
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(1);
      expect(platformSeen.every((p) => p.headers.authorization === `Bearer ${API_KEY}`)).toBe(true);
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(0);
      expect(platformSeen.length).toBe(0);
    }, 60_000);
    it('gives up after a bounded number of tries and does not grow forever', async () => {
      const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.calls');
      await putConn();
      platformMode = 'error';
      await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      for (let i = 0; i < 30; i++) await retryPendingDoNotCall();
      platformMode = 'ok';
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(0);
      expect(platformSeen.length).toBe(0);
    }, 120_000);
    it('a slow platform does not hold the answer for more than a few seconds', async () => {
      await putConn();
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: tA } });
      const slow = http.createServer(() => { /* never answers */ });
      await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r));
      await api('ownerA', 'PUT', '/calls/connection', { baseUrl: `http://127.0.0.1:${(slow.address() as AddressInfo).port}` });
      const t0 = Date.now();
      const r = await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      expect(r.status).toBe(200);
      expect(Date.now() - t0).toBeLessThan(6000);
      slow.closeAllConnections?.();
      await new Promise((res) => slow.close(res));
    }, 30_000);
  });

  describe('round 2: rep with a very large lead set', () => {
    it('C6-BUG-5: the calls list works for a rep who can see 40,000 leads', async () => {
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: tA } });
      await makeEmployee('sales5A', tA, 'Sales', false);
      const enr = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tA, leadId: lead.mine } });
      const N = 40000;
      for (let off = 0; off < N; off += 10000) {
        await prisma.lead.createMany({ data: Array.from({ length: 10000 }, (_, i) => ({ tenantId: tA, firstName: `big${off + i}`, lastName: 'x', assignedToId: emp.sales5A.id })) as any });
      }
      const first = await prisma.lead.findFirst({ where: { tenantId: tA, assignedToId: emp.sales5A.id }, select: { id: true } });
      await prisma.aiRepCall.create({ data: { tenantId: tA, enrollmentId: enr.id, leadId: first.id, idempotencyKey: `big-${run}`, toNumber: '+14165550123' } as any });
      const t0 = Date.now();
      const r = await api('sales5A', 'GET', '/calls?limit=10');
      const ms = Date.now() - t0;
      expect(r.status).toBe(200);
      expect(r.body.data.items.length).toBe(1);
      expect(ms).toBeLessThan(3000);
    }, 180_000);
  });

  describe('round 3: stored do-not-call notices and lead deletion', () => {
    const { retryPendingDoNotCall } = require('../../src/modules/ai-rep/ai-rep.dnc');
    it('C6-BUG-6: tenants without a working connection must not starve other tenants (batch of 20 oldest rows)', async () => {
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: { in: [tA, tB] } } });
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: tB } });
      await putConn();
      const old = new Date('2020-01-01T00:00:00Z');
      await prisma.aiRepSuppression.createMany({
        data: Array.from({ length: 25 }, (_, i) => ({ tenantId: tB, channel: 'PHONE', value: `+1416555${String(1000 + i)}`, reason: 'MANUAL', createdAt: old })) as any,
      });
      await prisma.aiRepSuppression.create({ data: { tenantId: tA, channel: 'PHONE', value: '+14165559999', reason: 'MANUAL' } as any });
      platformSeen.length = 0;
      let delivered = 0;
      for (let i = 0; i < 3; i++) delivered += await retryPendingDoNotCall();
      expect(delivered).toBe(1);
      const row = await prisma.aiRepSuppression.findFirst({ where: { tenantId: tA, value: '+14165559999' } });
      expect(row.platformNotifiedAt).not.toBeNull();
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: { in: [tA, tB] } } });
    }, 60_000);
    it('stored notice: survives (is in the database), is sent once, counted on failure, stops at 20, other tenant untouched', async () => {
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: { in: [tA, tB] } } });
      await putConn();
      platformMode = 'error';
      const r = await api('salesA', 'POST', `/leads/${lead.mine}/do-not-call`);
      expect(r.body.data.platformTold).toBe(false);
      let row = await prisma.aiRepSuppression.findFirst({ where: { tenantId: tA, value: '+14165550123' } });
      expect(row.platformNotifiedAt).toBeNull();
      for (let i = 0; i < 25; i++) await retryPendingDoNotCall();
      row = await prisma.aiRepSuppression.findFirst({ where: { tenantId: tA, value: '+14165550123' } });
      expect(row.platformAttempts).toBeLessThanOrEqual(21);
      platformMode = 'ok';
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(0); // given up
      expect(platformSeen.length).toBe(0);
      // a fresh one is delivered once
      await prisma.aiRepSuppression.update({ where: { id: row.id }, data: { platformAttempts: 0 } });
      expect(await retryPendingDoNotCall()).toBe(1);
      platformSeen.length = 0;
      expect(await retryPendingDoNotCall()).toBe(0);
      expect(platformSeen.length).toBe(0);
    }, 120_000);
    it('deleting a lead removes its calls without error and leaves other calls', async () => {
      await makeLead('todelete', tA, { assignedToId: emp.salesA.id });
      await makeCall('del1', tA, lead.todelete);
      await prisma.aiRepEvent.deleteMany({ where: { leadId: lead.todelete } });
      await prisma.aiRepCall.deleteMany({ where: { enrollmentId: { not: undefined }, leadId: 'none' } });
      await prisma.lead.delete({ where: { id: lead.todelete } });
      expect(await prisma.aiRepCall.count({ where: { id: call.del1 } })).toBe(0);
      expect(await prisma.aiRepCall.count({ where: { id: call.mine1 } })).toBe(1);
      expect((await api('ownerA', 'GET', `/calls/${call.del1}`)).status).toBe(404);
    });
    it('the 40k-lead list is fast and repeatable', async () => {
      const times: number[] = [];
      for (let i = 0; i < 5; i++) { const t = Date.now(); const r = await api('sales5A', 'GET', '/calls?limit=10'); expect(r.status).toBe(200); times.push(Date.now() - t); }
      expect(Math.max(...times)).toBeLessThan(1500);
      const t = Date.now();
      const all = await api('sales4A', 'GET', '/calls?limit=100');
      expect(all.status).toBe(200);
      expect(Date.now() - t).toBeLessThan(1500);
    }, 60_000);
  });
});
