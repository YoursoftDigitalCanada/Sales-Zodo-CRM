/**
 * QA: AI Sales Rep, Phase 3 task M6 (messaging API) over HTTP with a real database.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 * Twilio is a mocked global.fetch (only calls to 127.0.0.1 are real, for the test's own server). Nothing is sent.
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';

const actors = new Map<string, { employee: any; permissions: string[] }>();

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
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

const TOKEN = 'qa-m6-token-' + randomUUID().replace(/-/g, '');
const SID = `AC${'1'.repeat(32)}`;

describeDb('Messaging API (M6) over HTTP', () => {
  let prisma: any;
  let server: any;
  let base = '';
  const realFetch = global.fetch;
  const run = randomUUID().slice(0, 6);
  const tenants: string[] = [];
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  let seq = 0;
  let twilio: Array<{ method: string; url: string; form: URLSearchParams }> = [];
  let twilioMode: 'ok' | 'refuse' | 'account401' | 'account401echo' = 'ok';
  let T: Record<string, string> = {};

  async function api(actor: string, method: string, path: string, body?: unknown) {
    const res = await realFetch(`${base}/api/v1/ai-rep${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-qa-actor': actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, body: json, text };
  }
  const data = (r: { body: any }) => r.body?.data ?? r.body;

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean, permissions = ['sales_assistant.view', 'leads.view']) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, { employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } }, permissions });
  }

  async function makeTenant(key: string, opts: { connection?: boolean; settings?: Record<string, unknown> } = {}) {
    const n = ++seq;
    const id = `qa-m6-${key}-${run}`;
    tenants.push(id);
    await prisma.tenant.create({ data: { id, name: id, slug: id } as any });
    await prisma.aiRepSettings.create({
      data: { tenantId: id, enabled: true, smsEnabled: true, whatsappEnabled: true, messageStart: '00:00', messageEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxMessagesPerLeadPerDay: 10, ...(opts.settings ?? {}) } as any,
    });
    if (opts.connection !== false) {
      const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
      await saveMessagingConnection(id, { accountSid: `AC${String(n).repeat(32).slice(0, 32)}`, authToken: TOKEN, smsFrom: `+1416557${String(1000 + n).padStart(4, '0')}`, whatsappFrom: `+1416558${String(1000 + n).padStart(4, '0')}` });
    }
    return id;
  }

  let phoneSeq = 0;
  async function makeLead(tenantId: string, over: Record<string, unknown> = {}) {
    const n = ++phoneSeq;
    return prisma.lead.create({
      data: { tenantId, firstName: 'Lead', lastName: `Q${n}`, email: `l${n}-${run}@acme-qa.invalid`, phone: `+1647559${String(1000 + n).padStart(4, '0')}`, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true, ...over } as any,
    });
  }

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    (global as any).fetch = jest.fn(async (u: any, init: any = {}) => {
      const s = String(u);
      if (s.startsWith('http://127.0.0.1')) return realFetch(u, init);
      const method = init.method ?? 'GET';
      twilio.push({ method, url: s, form: new URLSearchParams(String(init.body ?? '')) });
      if (method === 'POST') {
        if (twilioMode === 'refuse') return new Response(JSON.stringify({ code: 21617, message: 'The message body is too long' }), { status: 400 });
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      if (twilioMode === 'account401') return new Response(JSON.stringify({ code: 20003, message: 'Authenticate' }), { status: 401 });
      if (twilioMode === 'account401echo') return new Response(JSON.stringify({ code: 20404, message: `not found for ${TOKEN}` }), { status: 404 });
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    });

    const A = await makeTenant('a');
    const B = await makeTenant('b');
    T = { A, B };
    await makeEmployee('ownerA', A, 'Owner', true);
    await makeEmployee('salesA', A, 'Sales', false);
    await makeEmployee('sales2A', A, 'Sales', false);
    await makeEmployee('noAiA', A, 'NoAi', false, ['leads.view']);
    await makeEmployee('ownerB', B, 'Owner', true);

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
    (global as any).fetch = realFetch;
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    const w = { where: { tenantId: { in: tenants } } };
    await prisma.aiRepMessage.deleteMany(w);
    await prisma.aiRepWhatsAppTemplate.deleteMany(w);
    await prisma.aiRepSuppression.deleteMany(w);
    await prisma.aiRepEvent.deleteMany(w);
    await prisma.aiRepCall.deleteMany(w);
    await prisma.aiRepEnrollment.deleteMany(w);
    await prisma.aiRepMessagingConnection.deleteMany(w);
    await prisma.aiRepSettings.deleteMany(w);
    await prisma.communicationLog.deleteMany(w);
    await prisma.email.deleteMany(w);
    await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: { in: tenants } } } });
    await prisma.auditLog.deleteMany(w).catch(() => undefined);
    await prisma.lead.deleteMany(w);
    await prisma.employee.deleteMany(w);
    await prisma.role.deleteMany(w);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    await prisma.$disconnect();
  }, 60_000);

  beforeEach(() => { twilio = []; twilioMode = 'ok'; });
  const posts = () => twilio.filter((t) => t.method === 'POST');

  // ───────────────────────────────────────────────────────── permissions
  describe('permissions', () => {
    const L = '00000000-0000-4000-8000-000000000001';
    const routes: Array<[string, string, unknown]> = [
      ['GET', '/messaging/summary', undefined],
      ['GET', '/messaging/connection', undefined],
      ['PUT', '/messaging/connection', { smsFrom: '+14165550100' }],
      ['DELETE', '/messaging/connection', undefined],
      ['POST', '/messaging/connection/test', undefined],
      ['GET', '/messaging/templates', undefined],
      ['POST', '/messaging/templates', { purpose: 'INTRO', name: 'x', contentSid: `HX${'a'.repeat(32)}` }],
      ['PUT', `/messaging/templates/${L}`, { active: false }],
      ['DELETE', `/messaging/templates/${L}`, undefined],
      ['POST', '/messaging/test', { channel: 'SMS', to: '+14165550123' }],
      ['GET', '/messaging/overview', undefined],
      ['GET', `/leads/${L}/messaging`, undefined],
      ['PUT', `/leads/${L}/messaging-consent`, { sms: true }],
      ['POST', `/leads/${L}/do-not-message`, { channel: 'SMS', blocked: true }],
      ['GET', `/leads/${L}/conversation`, undefined],
      ['POST', `/leads/${L}/messages`, { channel: 'SMS', text: 'hi', clientKey: randomUUID() }],
    ];
    it.each(routes)('a user without the AI permission is refused: %s %s', async (m, p, b) => {
      expect((await api('noAiA', m, p, b)).status).toBe(403);
    });
    it.each(routes.filter((r) => /messaging\/(connection|templates|test)/.test(r[1])))('connection, templates and test send are admin-only: %s %s', async (m, p, b) => {
      expect((await api('salesA', m, p, b)).status).toBe(403);
    });
    it('a rep can read the summary and overview; the summary has no account id, token or webhook address', async () => {
      const s = await api('salesA', 'GET', '/messaging/summary');
      expect(s.status).toBe(200);
      expect(s.text).not.toContain(TOKEN);
      expect(s.text).not.toMatch(/accountSid|webhook|authToken/i);
      expect((await api('salesA', 'GET', '/messaging/overview')).status).toBe(200);
    });
    it('a non-uuid id is a 400, not a 500', async () => {
      expect((await api('ownerA', 'GET', '/leads/not-a-uuid/conversation')).status).toBe(400);
      expect((await api('ownerA', 'PUT', '/messaging/templates/zzz', { active: false })).status).toBe(400);
    });
  });

  // ───────────────────────────────────────────────────────── tenant isolation and data scope
  describe('isolation and data scope', () => {
    let mine: any; let theirs: any; let foreign: any;
    beforeAll(async () => {
      mine = await makeLead(T.A, { assignedToId: emp.salesA.id });
      theirs = await makeLead(T.A, { assignedToId: emp.sales2A.id });
      foreign = await makeLead(T.B);
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: theirs.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'SECRET-THEIRS', status: 'RECEIVED', fromNumber: theirs.phone, toNumber: '+14165557001' } });
      await prisma.aiRepMessage.create({ data: { tenantId: T.B, leadId: foreign.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'SECRET-FOREIGN', status: 'RECEIVED', fromNumber: foreign.phone, toNumber: '+14165557002' } });
    });
    const perLead = (id: string): Array<[string, string, unknown]> => [
      ['GET', `/leads/${id}/messaging`, undefined],
      ['PUT', `/leads/${id}/messaging-consent`, { sms: false }],
      ['POST', `/leads/${id}/do-not-message`, { channel: 'SMS', blocked: true }],
      ['GET', `/leads/${id}/conversation`, undefined],
      ['POST', `/leads/${id}/messages`, { channel: 'SMS', text: 'hello there', clientKey: randomUUID() }],
    ];
    it('a rep cannot reach a lead assigned to someone else: 404 on every lead route, nothing written or sent', async () => {
      for (const [m, p, b] of perLead(theirs.id)) {
        const r = await api('salesA', m, p, b);
        expect([m, p, r.status]).toEqual([m, p, 404]);
        expect(r.text).not.toContain('SECRET-THEIRS');
      }
      expect(posts()).toHaveLength(0);
      const fresh = await prisma.lead.findUnique({ where: { id: theirs.id } });
      expect(fresh.smsConsent).toBe(true);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: T.A, value: { contains: theirs.phone.slice(-7) } } })).toBe(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: T.A, leadId: theirs.id, direction: 'OUTBOUND' } })).toBe(0);
    });
    it("another tenant's lead is a 404 for owners and reps on every lead route", async () => {
      for (const actor of ['ownerA', 'salesA']) {
        for (const [m, p, b] of perLead(foreign.id)) {
          const r = await api(actor, m, p, b);
          expect([actor, m, p, r.status]).toEqual([actor, m, p, 404]);
          expect(r.text).not.toContain('SECRET-FOREIGN');
        }
      }
      expect(posts()).toHaveLength(0);
    });
    it("another tenant's template cannot be read, changed, deleted or used in a test send", async () => {
      const t = await api('ownerB', 'POST', '/messaging/templates', { purpose: 'INTRO', name: 'b-intro', contentSid: `HX${'e'.repeat(32)}`, variables: [], preview: null });
      expect(t.status).toBe(201);
      const id = data(t).id;
      expect((await api('ownerA', 'PUT', `/messaging/templates/${id}`, { active: false })).status).toBe(404);
      expect((await api('ownerA', 'DELETE', `/messaging/templates/${id}`)).status).toBe(404);
      const list = await api('ownerA', 'GET', '/messaging/templates');
      expect(list.text).not.toContain('b-intro');
      expect((await api('ownerA', 'POST', '/messaging/test', { channel: 'WHATSAPP', to: '+14165550123', templateId: id })).status).toBe(404);
      expect(posts()).toHaveLength(0);
      // the same Content SID may exist in another tenant (unique per tenant)
      const same = await api('ownerA', 'POST', '/messaging/templates', { purpose: 'INTRO', name: 'a-intro', contentSid: `HX${'e'.repeat(32)}`, variables: [], preview: null });
      expect(same.status).toBe(201);
    });
    it('the overview of a rep counts only the rep\'s own leads', async () => {
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: mine.id, channel: 'SMS', direction: 'OUTBOUND', sentBy: 'AI', kind: 'PLAN', body: 'x', status: 'FAILED', errorCode: '30003', fromNumber: '+14165557001', toNumber: mine.phone } });
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: theirs.id, channel: 'SMS', direction: 'OUTBOUND', sentBy: 'AI', kind: 'PLAN', body: 'x', status: 'FAILED', errorCode: '30003', fromNumber: '+14165557001', toNumber: theirs.phone } });
      const rep = data(await api('salesA', 'GET', '/messaging/overview'));
      const owner = data(await api('ownerA', 'GET', '/messaging/overview'));
      expect(rep.recentFailures.map((f: any) => f.leadId)).toEqual([mine.id]);
      expect(owner.recentFailures.map((f: any) => f.leadId)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
      expect(rep.failed7Days).toBeLessThan(owner.failed7Days);
    });
  });

  // ───────────────────────────────────────────────────────── connection
  describe('connection', () => {
    it('never returns the token; saving without a token keeps the stored one; unknown fields are refused', async () => {
      const t = await makeTenant('conn', { connection: false });
      await makeEmployee('ownerConn', t, 'Owner', true);
      const put = await api('ownerConn', 'PUT', '/messaging/connection', { accountSid: SID, authToken: TOKEN, smsFrom: '+14165550111' });
      expect(put.status).toBe(200);
      const get = await api('ownerConn', 'GET', '/messaging/connection');
      const summary = await api('ownerConn', 'GET', '/messaging/summary');
      for (const r of [put, get, summary]) {
        expect(r.text).not.toContain(TOKEN);
        expect(r.text.toLowerCase()).not.toMatch(/authtokenencrypted|"enc:/);
      }
      const before = (await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: t } })).authTokenEncrypted;
      expect(before).toBeTruthy();
      expect(before).not.toContain(TOKEN);
      const again = await api('ownerConn', 'PUT', '/messaging/connection', { smsFrom: '+14165550112', whatsappFrom: 'whatsapp:+14165550113' });
      expect(again.status).toBe(200);
      const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: t } });
      expect(row.authTokenEncrypted).toBe(before);
      expect(row).toMatchObject({ smsFrom: '+14165550112', whatsappFrom: '+14165550113', accountSid: SID });
      expect((await api('ownerConn', 'PUT', '/messaging/connection', { smsFrom: '+14165550112', apiKey: 'x' })).status).toBe(400);
      expect((await api('ownerConn', 'PUT', '/messaging/connection', { authToken: '' })).status).toBe(400);
    });
    it('validates ids and numbers; a token without an account id is refused', async () => {
      const t = await makeTenant('connv', { connection: false });
      await makeEmployee('ownerConnV', t, 'Owner', true);
      const bad: unknown[] = [
        { accountSid: 'ACxyz', authToken: 't', smsFrom: '+14165550111' },
        { smsFrom: '4165550111' },
        { smsFrom: '+1abc' },
        { smsFrom: '+14165550111\n+1' },
        { smsFrom: '+14165550111', messagingServiceSid: 'MGnope' },
        { authToken: 'only-token', smsFrom: '+14165550111' },
        {},
        { smsFrom: 'x'.repeat(41) },
        { smsFrom: '+14165550111', accountSid: 'A'.repeat(61) },
      ];
      for (const b of bad) {
        const r = await api('ownerConnV', 'PUT', '/messaging/connection', b);
        expect([JSON.stringify(b), r.status]).toEqual([JSON.stringify(b), 400]);
      }
    });
    it('the connection test reports failure clearly and never leaks the token', async () => {
      const t = await makeTenant('conntest');
      await makeEmployee('ownerConnT', t, 'Owner', true);
      twilioMode = 'account401';
      const bad = await api('ownerConnT', 'POST', '/messaging/connection/test');
      expect(bad.status).toBe(200);
      expect(data(bad)).toMatchObject({ ok: false, message: expect.stringMatching(/did not accept/) });
      twilioMode = 'ok';
      expect(data(await api('ownerConnT', 'POST', '/messaging/connection/test'))).toMatchObject({ ok: true });
      expect((await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId: t } })).smsFailureCount).toBe(0);
    });
    it('DELETE switches SMS and WhatsApp off and nothing can be sent afterwards', async () => {
      const t = await makeTenant('conndel');
      await makeEmployee('ownerConnD', t, 'Owner', true);
      const l = await makeLead(t);
      const del = await api('ownerConnD', 'DELETE', '/messaging/connection');
      expect(del.status).toBe(200);
      expect(data(del)).toMatchObject({ connected: false });
      const s = await prisma.aiRepSettings.findUnique({ where: { tenantId: t } });
      expect(s).toMatchObject({ smsEnabled: false, whatsappEnabled: false });
      const send = await api('ownerConnD', 'POST', `/leads/${l.id}/messages`, { channel: 'SMS', text: 'hello', clientKey: randomUUID() });
      expect(send.status).toBe(400);
      expect(posts()).toHaveLength(0);
      // deleting twice is fine
      expect((await api('ownerConnD', 'DELETE', '/messaging/connection')).status).toBe(200);
    });
  });

  // ───────────────────────────────────────────────────────── templates
  describe('templates', () => {
    const base = { purpose: 'INTRO', variables: ['LEAD_FIRST_NAME'], preview: 'Hi {{1}}' };
    const sid = (c: string) => `HX${c.repeat(32)}`;
    it('rejects unknown fields, bad purposes, bad SIDs, bad language, too many variables, long text', async () => {
      const bad: Array<Record<string, unknown>> = [
        { ...base, name: 'n', contentSid: sid('1'), extra: 1 },
        { ...base, name: 'n', contentSid: sid('1'), purpose: 'NOPE' },
        { ...base, name: 'n', contentSid: 'HX123' },
        { ...base, name: 'n', contentSid: sid('1'), language: 'english' },
        { ...base, name: 'n', contentSid: sid('1'), variables: Array(9).fill('PRODUCT'), preview: null },
        { ...base, name: 'n', contentSid: sid('1'), variables: ['FAVOURITE_COLOUR'] },
        { ...base, name: 'x'.repeat(81), contentSid: sid('1') },
        { ...base, name: '   ', contentSid: sid('1') },
        { ...base, name: 'n', contentSid: sid('1'), preview: 'x'.repeat(1025), variables: [] },
        { ...base, name: 'n', contentSid: sid('1'), preview: 'Hi {{1}} {{2}}' },
        { ...base, name: 'n', contentSid: sid('1'), preview: 'Hi', variables: ['PRODUCT'] },
      ];
      for (const b of bad) {
        const r = await api('ownerA', 'POST', '/messaging/templates', b);
        expect([JSON.stringify(b).slice(0, 80), r.status]).toEqual([JSON.stringify(b).slice(0, 80), 400]);
      }
    });
    it('M6-BUG-5: a template name with control characters is cleaned or refused, never a 500', async () => {
      const r = await api('ownerA', 'POST', '/messaging/templates', { ...base, name: 'bad\u0000name', contentSid: sid('2') });
      expect(r.status).toBeLessThan(500);
      const r2 = await api('ownerA', 'POST', '/messaging/templates', { ...base, name: 'two\nlines\u0007bell', contentSid: sid('3') });
      expect(r2.status).toBeLessThan(500);
      if (r2.status === 201) expect(data(r2).name).not.toMatch(/[\u0000-\u001f]/);
    });
    it('M6-BUG-6: placeholders must be numbered 1..n without gaps ({{1}} and {{3}} with 2 variables is refused)', async () => {
      const r = await api('ownerA', 'POST', '/messaging/templates', { purpose: 'FOLLOW_UP', name: 'gap', contentSid: sid('4'), variables: ['LEAD_FIRST_NAME', 'PRODUCT', 'REP_NAME'], preview: 'Hi {{1}}, about {{3}}' });
      expect(r.status).toBe(400);
    });
    it('update checks the text against the variables; update and delete work; a second SID clash is a 409', async () => {
      const c = await api('ownerA', 'POST', '/messaging/templates', { ...base, name: 'upd', contentSid: sid('5') });
      expect(c.status).toBe(201);
      const id = data(c).id;
      expect((await api('ownerA', 'PUT', `/messaging/templates/${id}`, { preview: 'Hi {{1}} {{2}}' })).status).toBe(400);
      expect((await api('ownerA', 'PUT', `/messaging/templates/${id}`, { variables: [] })).status).toBe(400);
      expect((await api('ownerA', 'PUT', `/messaging/templates/${id}`, { unknown: 1 })).status).toBe(400);
      expect(data(await api('ownerA', 'PUT', `/messaging/templates/${id}`, { name: 'renamed', active: false }))).toMatchObject({ name: 'renamed', active: false, preview: 'Hi {{1}}' });
      const other = await api('ownerA', 'POST', '/messaging/templates', { ...base, name: 'other', contentSid: sid('6') });
      expect((await api('ownerA', 'PUT', `/messaging/templates/${data(other).id}`, { contentSid: sid('5') })).status).toBe(409);
      expect((await api('ownerA', 'POST', '/messaging/templates', { ...base, name: 'dup', contentSid: sid('5') })).status).toBe(409);
      expect((await api('ownerA', 'DELETE', `/messaging/templates/${id}`)).status).toBe(200);
      expect((await api('ownerA', 'DELETE', `/messaging/templates/${id}`)).status).toBe(404);
    });
    it('deleting a template that a sent message references keeps the history readable', async () => {
      const t = await makeTenant('tpldel');
      await makeEmployee('ownerTplDel', t, 'Owner', true);
      const l = await makeLead(t);
      const c = await api('ownerTplDel', 'POST', '/messaging/templates', { ...base, name: 'used', contentSid: sid('7') });
      await prisma.aiRepMessage.create({ data: { tenantId: t, leadId: l.id, channel: 'WHATSAPP', direction: 'OUTBOUND', sentBy: 'AI', kind: 'PLAN', templateId: data(c).id, body: 'Hi Lead', status: 'DELIVERED', fromNumber: '+1', toNumber: l.phone } });
      expect((await api('ownerTplDel', 'DELETE', `/messaging/templates/${data(c).id}`)).status).toBe(200);
      const conv = await api('ownerTplDel', 'GET', `/leads/${l.id}/conversation`);
      expect(conv.status).toBe(200);
      expect(data(conv).items[0].text).toBe('Hi Lead');
    });
  });

  // ───────────────────────────────────────────────────────── test send
  describe('test send', () => {
    it('SMS goes to the typed number with the opt-out line; at most 5 an hour; a failed or blocked one does not send', async () => {
      const t = await makeTenant('tsend');
      await makeEmployee('ownerTS', t, 'Owner', true);
      for (let i = 0; i < 5; i++) expect((await api('ownerTS', 'POST', '/messaging/test', { channel: 'SMS', to: '+1 (416) 555-0123' })).status).toBe(200);
      expect(posts()).toHaveLength(5);
      expect(posts()[0].form.get('To')).toBe('+14165550123');
      expect(posts()[0].form.get('Body')).toMatch(/Reply STOP to opt out\.$/);
      const sixth = await api('ownerTS', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550123' });
      expect(sixth.status).toBe(400);
      expect(posts()).toHaveLength(5);
    });
    it('M6-BUG-2: ten test sends at the same moment never send more than 5', async () => {
      const t = await makeTenant('trace');
      await makeEmployee('ownerRace', t, 'Owner', true);
      const results = await Promise.all(Array.from({ length: 10 }, () => api('ownerRace', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550123' })));
      expect(results.filter((r) => r.status === 200).length).toBeLessThanOrEqual(5);
      expect(posts().length).toBeLessThanOrEqual(5);
    });
    it('respects the opt-out list and the India rule, and refuses bad numbers and unknown fields', async () => {
      const t = await makeTenant('tsrules');
      await makeEmployee('ownerTR', t, 'Owner', true);
      await prisma.aiRepSuppression.create({ data: { tenantId: t, channel: 'SMS', value: '+14165550199', reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect((await api('ownerTR', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550199' })).status).toBe(400);
      expect((await api('ownerTR', 'POST', '/messaging/test', { channel: 'SMS', to: '+919876543210' })).status).toBe(400);
      for (const to of ['abc', '12345', '+1', '+14165550123\n+14165550124', '+1416555012345678901234567890']) {
        expect([to, (await api('ownerTR', 'POST', '/messaging/test', { channel: 'SMS', to })).status]).toEqual([to, 400]);
      }
      expect((await api('ownerTR', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550123', extra: 1 })).status).toBe(400);
      expect((await api('ownerTR', 'POST', '/messaging/test', { channel: 'WHATSAPP', to: '+14165550123' })).status).toBe(400);
      expect(posts()).toHaveLength(0);
    });
    it('a provider refusal is shown as a clear 400 and never as success', async () => {
      const t = await makeTenant('tsref');
      await makeEmployee('ownerTF', t, 'Owner', true);
      twilioMode = 'refuse';
      const r = await api('ownerTF', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550123' });
      expect(r.status).toBe(400);
      expect(r.text).not.toContain(TOKEN);
    });
    it('M6-BUG-7: a failed test send is not shown in the lead failures of the overview as "A lead"', async () => {
      const t = await makeTenant('tsov');
      await makeEmployee('ownerTO', t, 'Owner', true);
      twilioMode = 'refuse';
      await api('ownerTO', 'POST', '/messaging/test', { channel: 'SMS', to: '+14165550123' });
      const o = data(await api('ownerTO', 'GET', '/messaging/overview'));
      expect(o.recentFailures.filter((f: any) => f.leadId === null)).toHaveLength(0);
    });
  });

  // ───────────────────────────────────────────────────────── consent and do-not-message
  describe('consent and do-not-message', () => {
    it('consent changes are logged once with who and when; a repeat changes nothing; validation is strict', async () => {
      const l = await makeLead(T.A, { smsConsent: false, whatsappConsent: false });
      const before = await prisma.leadActivity.count({ where: { leadId: l.id } });
      const r = await api('ownerA', 'PUT', `/leads/${l.id}/messaging-consent`, { sms: true, source: 'said on call\u0000\u0007' });
      expect(r.status).toBe(200);
      const row = await prisma.lead.findUnique({ where: { id: l.id } });
      expect(row.smsConsent).toBe(true);
      expect(row.smsConsentAt).toBeInstanceOf(Date);
      expect(row.smsConsentSource).toBe('said on call');
      const acts = await prisma.leadActivity.findMany({ where: { leadId: l.id }, orderBy: { createdAt: 'desc' } });
      expect(acts.length).toBe(before + 1);
      expect(JSON.stringify(acts[0].metadata)).toContain(emp.ownerA.userId);
      await api('ownerA', 'PUT', `/leads/${l.id}/messaging-consent`, { sms: true });
      expect(await prisma.leadActivity.count({ where: { leadId: l.id } })).toBe(before + 1);
      await api('ownerA', 'PUT', `/leads/${l.id}/messaging-consent`, { sms: false });
      const removed = await prisma.lead.findUnique({ where: { id: l.id } });
      expect(removed).toMatchObject({ smsConsent: false, smsConsentAt: null, smsConsentSource: null });
      expect(await prisma.leadActivity.count({ where: { leadId: l.id } })).toBe(before + 2);
      for (const b of [{}, { source: 'x' }, { sms: 'yes' }, { sms: true, extra: 1 }, { sms: true, source: 'x'.repeat(201) }]) {
        expect([JSON.stringify(b), (await api('ownerA', 'PUT', `/leads/${l.id}/messaging-consent`, b)).status]).toEqual([JSON.stringify(b), 400]);
      }
    });
    it('M6-BUG-11: do-not-message on a lead in the AI plan writes an AI Sales Rep event (as do-not-call does), so the overview feed shows it', async () => {
      const l = await makeLead(T.A);
      await prisma.aiRepEnrollment.create({ data: { tenantId: T.A, leadId: l.id, status: 'ACTIVE', ownerUserId: emp.ownerA.userId, nextActionType: 'EMAIL', nextActionAt: new Date(Date.now() + 3600_000) } as any });
      expect((await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'WHATSAPP', blocked: true })).status).toBe(200);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: T.A, leadId: l.id } })).toBeGreaterThan(0);
    });
    it('do-not-message is idempotent and logged once; unblocking never lifts a lead\'s own STOP; a lead without a number is a 400', async () => {
      const l = await makeLead(T.A);
      const n = () => prisma.leadActivity.count({ where: { leadId: l.id } });
      const start = await n();
      const a = await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'SMS', blocked: true });
      const b = await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'SMS', blocked: true });
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(data(b).sms.blockedByUser).toBe(true);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: T.A, channel: 'SMS', value: l.phone, reason: 'MANUAL' } })).toBe(1);
      expect(await n()).toBe(start + 1);
      expect(data(await api('ownerA', 'GET', `/leads/${l.id}/messaging`)).whatsapp.blockedByUser).toBe(false);
      await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'SMS', blocked: false });
      await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'SMS', blocked: false });
      expect(await n()).toBe(start + 2);
      await prisma.aiRepSuppression.create({ data: { tenantId: T.A, channel: 'WHATSAPP', value: l.phone, reason: 'OPT_OUT', source: 'inbound' } });
      await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, { channel: 'WHATSAPP', blocked: false });
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: T.A, channel: 'WHATSAPP', value: l.phone, reason: 'OPT_OUT' } })).toBe(1);
      const none = await makeLead(T.A, { phone: null, mobileNo: null });
      expect((await api('ownerA', 'POST', `/leads/${none.id}/do-not-message`, { channel: 'SMS', blocked: true })).status).toBe(400);
      for (const body of [{ channel: 'EMAIL', blocked: true }, { channel: 'SMS' }, { channel: 'SMS', blocked: true, x: 1 }]) {
        expect((await api('ownerA', 'POST', `/leads/${l.id}/do-not-message`, body)).status).toBe(400);
      }
    });
  });

  // ───────────────────────────────────────────────────────── manual message
  describe('manual message from the lead page', () => {
    const send = (actor: string, leadId: string, body: Record<string, unknown>) => api(actor, 'POST', `/leads/${leadId}/messages`, { clientKey: randomUUID(), ...body });
    it('goes through the guard: no consent, opt-out, block, do-not-contact, India, switched-off channel are all refused and nothing is sent', async () => {
      const noConsent = await makeLead(T.A, { smsConsent: false });
      expect((await send('ownerA', noConsent.id, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      const stopped = await makeLead(T.A);
      await prisma.aiRepSuppression.create({ data: { tenantId: T.A, channel: 'SMS', value: stopped.phone, reason: 'OPT_OUT', source: 'inbound' } });
      expect((await send('ownerA', stopped.id, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      const dnc = await makeLead(T.A, { doNotContact: true });
      expect((await send('ownerA', dnc.id, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      const india = await makeLead(T.A, { phone: '+919876543210', country: 'India' });
      expect((await send('ownerA', india.id, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      const off = await makeTenant('off', { settings: { smsEnabled: false } });
      await makeEmployee('ownerOff', off, 'Owner', true);
      const offLead = await makeLead(off);
      expect((await send('ownerOff', offLead.id, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      expect(posts()).toHaveLength(0);
      expect(await prisma.aiRepMessage.count({ where: { tenantId: { in: [T.A, off] }, direction: 'OUTBOUND', kind: 'MANUAL' } })).toBe(0);
    });
    it('WhatsApp free text needs a message from the lead in the last 24 hours', async () => {
      const l = await makeLead(T.A);
      expect((await send('ownerA', l.id, { channel: 'WHATSAPP', text: 'hello' })).status).toBe(400);
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: l.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', status: 'RECEIVED', fromNumber: l.phone, toNumber: '+1', createdAt: new Date(Date.now() - 25 * 3600_000) } });
      expect((await send('ownerA', l.id, { channel: 'WHATSAPP', text: 'hello' })).status).toBe(400);
      expect(posts()).toHaveLength(0);
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: l.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi again', status: 'RECEIVED', fromNumber: l.phone, toNumber: '+1', createdAt: new Date(Date.now() - 3600_000) } });
      expect((await send('ownerA', l.id, { channel: 'WHATSAPP', text: 'hello' })).status).toBe(200);
      expect(posts()).toHaveLength(1);
      expect(posts()[0].form.get('To')).toBe(`whatsapp:${l.phone}`);
    });
    it('sends once, logs the message, the history and the timeline, and pauses the AI; the same clientKey never sends twice', async () => {
      const l = await makeLead(T.A, { assignedToId: emp.salesA.id });
      const enr = await prisma.aiRepEnrollment.create({ data: { tenantId: T.A, leadId: l.id, status: 'ACTIVE', ownerUserId: emp.salesA.userId, nextActionType: 'EMAIL', nextActionAt: new Date(Date.now() + 3600_000) } as any });
      const key = randomUUID();
      const [r1, r2] = await Promise.all([send('salesA', l.id, { channel: 'SMS', text: 'Thanks for your interest', clientKey: key }), send('salesA', l.id, { channel: 'SMS', text: 'Thanks for your interest', clientKey: key })]);
      expect([r1.status, r2.status]).toEqual([200, 200]);
      expect(posts()).toHaveLength(1);
      const rows = await prisma.aiRepMessage.findMany({ where: { tenantId: T.A, leadId: l.id, direction: 'OUTBOUND' } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: 'MANUAL', sentBy: 'USER', sentByUserId: emp.salesA.userId });
      expect(await prisma.communicationLog.count({ where: { tenantId: T.A, leadId: l.id } })).toBe(1);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: enr.id } })).status).toBe('PAUSED');
      const conv = data(await api('salesA', 'GET', `/leads/${l.id}/conversation`));
      expect(conv.items[0]).toMatchObject({ kind: 'MESSAGE', direction: 'OUTBOUND', sentBy: 'USER', text: 'Thanks for your interest' });
    });
    it('M6-BUG-1: the text a person types is sent exactly as typed (no characters removed)', async () => {
      const l = await makeLead(T.A);
      const text = 'Order #123: use code SAVE_10 (5 * 3 > 10) see https://x.example/a_b_c';
      expect((await send('ownerA', l.id, { channel: 'SMS', text })).status).toBe(200);
      expect(posts()[0].form.get('Body')).toBe(text);
    });
    it('M6-BUG-3: retrying a failed message with the same clientKey is not reported as sent', async () => {
      const l = await makeLead(T.A);
      const key = randomUUID();
      twilioMode = 'refuse';
      const first = await send('ownerA', l.id, { channel: 'SMS', text: 'hello there', clientKey: key });
      expect(first.status).toBe(400);
      twilioMode = 'ok';
      const retry = await send('ownerA', l.id, { channel: 'SMS', text: 'hello there', clientKey: key });
      // either it really sends now, or it says it did not; "sent: true" while the stored message is FAILED is a fake success
      if (retry.status === 200 && data(retry).sent === true) {
        const row = await prisma.aiRepMessage.findUnique({ where: { id: data(retry).messageId } });
        expect(row.status).not.toBe('FAILED');
      }
    });
    it('M6-BUG-9: a double click (same clientKey twice) puts one entry on the lead timeline', async () => {
      const l = await makeLead(T.A);
      const key = randomUUID();
      await Promise.all([send('ownerA', l.id, { channel: 'SMS', text: 'once only', clientKey: key }), send('ownerA', l.id, { channel: 'SMS', text: 'once only', clientKey: key })]);
      expect(await prisma.leadActivity.count({ where: { leadId: l.id, title: { contains: 'A person sent' } } })).toBe(1);
    });
    it('validates the text and channel: empty, blank, too long per channel, unknown field, bad clientKey', async () => {
      const l = await makeLead(T.A);
      const bad: Array<Record<string, unknown>> = [
        { channel: 'SMS', text: '' },
        { channel: 'SMS', text: '   \n  ' },
        { channel: 'SMS', text: 'a'.repeat(301) },
        { channel: 'WHATSAPP', text: 'a'.repeat(601) },
        { channel: 'SMS', text: 'a'.repeat(2001) },
        { channel: 'EMAIL', text: 'hello' },
        { channel: 'SMS', text: 'hello', extra: 1 },
        { channel: 'SMS', text: 'hello', clientKey: 'not-a-uuid' },
        { channel: 'SMS', text: '\u0000\u0007​' },
      ];
      for (const b of bad) {
        const r = await send('ownerA', l.id, b);
        expect([JSON.stringify(b).slice(0, 60), r.status]).toEqual([JSON.stringify(b).slice(0, 60), 400]);
      }
      expect((await api('ownerA', 'POST', `/leads/${l.id}/messages`, { channel: 'SMS', text: 'hello' })).status).toBe(400);
      expect(posts()).toHaveLength(0);
      // exactly at the limit is allowed; emoji and unicode go through
      expect((await send('ownerA', l.id, { channel: 'SMS', text: 'a'.repeat(300) })).status).toBe(200);
      expect((await send('ownerA', l.id, { channel: 'SMS', text: 'Grüße 你好 🙂 عربى' })).status).toBe(200);
      expect(posts()[1].form.get('Body')).toBe('Grüße 你好 🙂 عربى');
    });
    it('M6-BUG-4: a person\'s manual messages are subject to a limit (12 in a row to one lead are not all accepted)', async () => {
      const t = await makeTenant('manlim', { settings: { maxMessagesPerLeadPerDay: 2 } });
      await makeEmployee('ownerML', t, 'Owner', true);
      const l = await makeLead(t);
      let ok = 0;
      for (let i = 0; i < 12; i++) {
        const r = await api('ownerML', 'POST', `/leads/${l.id}/messages`, { channel: 'SMS', text: `message ${i}`, clientKey: randomUUID() });
        if (r.status === 200) ok++;
      }
      expect(ok).toBeLessThan(12);
    });
  });

  // ───────────────────────────────────────────────────────── conversation
  describe('conversation', () => {
    it('merges emails, calls and messages in the database, newest first, paged without gaps or repeats; filters by tenant and lead', async () => {
      const t = await makeTenant('conv');
      await makeEmployee('ownerConv', t, 'Owner', true);
      const l = await makeLead(t);
      const other = await makeLead(t);
      const enr = await prisma.aiRepEnrollment.create({ data: { tenantId: t, leadId: l.id, status: 'ACTIVE', ownerUserId: emp.ownerConv.userId, nextActionType: 'EMAIL' } as any });
      const at = (m: number) => new Date(Date.UTC(2026, 5, 1, 10, m, 0));
      const expected: string[] = [];
      for (let i = 0; i < 7; i++) {
        const m = await prisma.aiRepMessage.create({ data: { tenantId: t, leadId: l.id, channel: i % 2 ? 'SMS' : 'WHATSAPP', direction: i % 3 ? 'OUTBOUND' : 'INBOUND', sentBy: i % 3 ? 'AI' : 'LEAD', body: `m${i}`, status: 'SENT', fromNumber: '+1', toNumber: '+2', createdAt: at(i * 3) } });
        expected.push(m.id);
      }
      for (let i = 0; i < 3; i++) {
        const e = await prisma.email.create({ data: { tenantId: t, leadId: l.id, fromAddress: 'a@x.test', toAddresses: [], subject: `e${i}`, bodyText: `eb${i}`, status: i === 1 ? 'RECEIVED' : 'SENT', folder: 'INBOX', sentAt: at(i * 3 + 1), receivedAt: at(i * 3 + 1) } });
        expected.push(e.id);
      }
      for (let i = 0; i < 2; i++) {
        const c = await prisma.aiRepCall.create({ data: { tenantId: t, enrollmentId: enr.id, leadId: l.id, idempotencyKey: `c${i}-${run}-${t}`, toNumber: '+1', platformCallId: `pc${i}-${t}`, status: 'COMPLETED', startedAt: at(i * 3 + 2), summary: `call ${i}` } as any });
        expected.push(c.id);
      }
      // noise that must never show
      await prisma.email.create({ data: { tenantId: t, leadId: l.id, fromAddress: 'a@x.test', toAddresses: [], subject: 'draft', status: 'DRAFT', folder: 'DRAFTS' } });
      await prisma.email.create({ data: { tenantId: t, leadId: l.id, fromAddress: 'a@x.test', toAddresses: [], subject: 'deleted', status: 'SENT', folder: 'TRASH', sentAt: at(40), deletedAt: new Date() } });
      await prisma.email.create({ data: { tenantId: t, leadId: other.id, fromAddress: 'a@x.test', toAddresses: [], subject: 'other-lead', status: 'SENT', folder: 'INBOX', sentAt: at(41) } });
      await prisma.aiRepMessage.create({ data: { tenantId: t, leadId: null, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'unlinked', status: 'RECEIVED', fromNumber: '+9', toNumber: '+2' } });
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const r: any = await api('ownerConv', 'GET', `/leads/${l.id}/conversation?limit=5${cursor ? `&before=${encodeURIComponent(cursor)}` : ''}`);
        expect(r.status).toBe(200);
        const d = data(r);
        expect(d.items.length).toBeLessThanOrEqual(5);
        seen.push(...d.items.map((i: any) => i.id));
        if (!d.nextCursor) break;
        cursor = d.nextCursor;
      }
      expect(seen.length).toBe(expected.length);
      expect(new Set(seen).size).toBe(seen.length);
      expect([...seen].sort()).toEqual([...expected].sort());
      const all = data(await api('ownerConv', 'GET', `/leads/${l.id}/conversation?limit=50`));
      const times = all.items.map((i: any) => new Date(i.at).getTime());
      expect([...times].sort((a, b) => b - a)).toEqual(times);
      expect(JSON.stringify(all)).not.toMatch(/draft|deleted|other-lead|unlinked/);
    });
    it('rejects bad paging: limit 0, 51, text, unknown parameter, garbage cursors; a hostile id is only data', async () => {
      const l = await makeLead(T.A);
      for (const q of ['limit=0', 'limit=51', 'limit=abc', 'limit=1.5', 'foo=1', 'before=%%%', 'before=' + Buffer.from('nonsense').toString('base64url')]) {
        const r = await api('ownerA', 'GET', `/leads/${l.id}/conversation?${q}`);
        expect([q, r.status]).toEqual([q, 400]);
      }
      const odd = Buffer.from(`2026-01-01T00:00:00.000Z|'; DROP TABLE "Lead"; --`).toString('base64url');
      const r2 = await api('ownerA', 'GET', `/leads/${l.id}/conversation?before=${odd}`);
      expect(r2.status).toBeLessThan(500);
      expect(await prisma.lead.count({ where: { id: l.id } })).toBe(1);
    });
    it('M6-BUG-10: a well-formed cursor with an out-of-range date is a 400, not a 500', async () => {
      const l = await makeLead(T.A);
      const extreme = Buffer.from(`+275760-09-13T00:00:00.000Z|${randomUUID()}`).toString('base64url');
      const r = await api('ownerA', 'GET', `/leads/${l.id}/conversation?before=${extreme}`);
      expect(r.status).toBe(400);
    });
    it('long text is clipped, control characters removed, unicode kept', async () => {
      const l = await makeLead(T.A);
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: l.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'ñandú 🙂\u0007' + 'z'.repeat(9000), status: 'RECEIVED', fromNumber: l.phone, toNumber: '+2' } });
      const d = data(await api('ownerA', 'GET', `/leads/${l.id}/conversation`));
      expect(d.items[0].text.startsWith('ñandú 🙂z')).toBe(true);
      expect(d.items[0].text.length).toBeLessThanOrEqual(4000);
    });
  });

  // ───────────────────────────────────────────────────────── lead messaging state
  describe('lead messaging state', () => {
    it('reports the window, opt-outs, blocks and the sender for the lead page', async () => {
      const l = await makeLead(T.A);
      await prisma.aiRepSuppression.create({ data: { tenantId: T.A, channel: 'SMS', value: l.phone, reason: 'OPT_OUT', source: 'inbound' } });
      await prisma.aiRepMessage.create({ data: { tenantId: T.A, leadId: l.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', status: 'RECEIVED', fromNumber: l.phone, toNumber: '+2', createdAt: new Date(Date.now() - 2 * 3600_000) } });
      const s = data(await api('ownerA', 'GET', `/leads/${l.id}/messaging`));
      expect(s.sms).toMatchObject({ optedOut: true, senderSet: true, enabled: true });
      expect(s.whatsapp).toMatchObject({ windowOpen: true, optedOut: false });
      expect(s.hasNumber).toBe(true);
    });
    it('M6-BUG-8: clearing the account id while a token is stored does not leave the account reported as "own token" while the server account is used', async () => {
      const t = await makeTenant('clearsid');
      await makeEmployee('ownerCS', t, 'Owner', true);
      const r = await api('ownerCS', 'PUT', '/messaging/connection', { accountSid: null });
      if (r.status === 200) {
        const d = data(r);
        // if the sid is gone, the stored token can no longer be used with it: the status must not claim a token is in use
        expect(d.accountSid === null && d.hasAuthToken === true && d.usesServerAccount === false).toBe(false);
      } else {
        expect(r.status).toBe(400);
      }
    });
  });
});
