/**
 * AI Sales Rep Phase 4 C2: GET /ai-rep/reports/results, GET and PUT /ai-rep/reports/settings over real HTTP with a real database:
 * the date range, the shape of the answer, tenant isolation and the role rules (owner and admin only).
 * Roles are played through a mocked employee loader. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL.
 */
import express from 'express';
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

describeDb('AI Sales Rep results API (P4 C2)', () => {
  jest.setTimeout(120_000);
  /* eslint-disable @typescript-eslint/no-var-requires */
  let prisma: any;
  let server: any;
  let base = '';
  const run = randomUUID().slice(0, 6);
  const tenants: string[] = [];
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  const T: Record<string, string> = {};

  async function api(actor: string | null, method: string, path: string, body?: unknown) {
    const res = await fetch(`${base}/api/v1/ai-rep/reports${path}`, { method, headers: { 'content-type': 'application/json', ...(actor ? { 'x-qa-actor': actor } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, body: json, headers: res.headers };
  }
  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@p4rep-qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, { employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } }, permissions: ['sales_assistant.view', 'leads.view'] });
  }
  async function makeTenant(key: string) {
    const id = `qa-p4rep-${key}-${run}`;
    tenants.push(id);
    await prisma.tenant.create({ data: { id, name: `Acme ${key} Ltd`, slug: id } as any });
    await prisma.tenantSettings.create({ data: { tenantId: id, timezone: 'America/Toronto' } }).catch(() => undefined);
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true } as any });
    return id;
  }

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    const A = await makeTenant('a');
    const B = await makeTenant('b');
    T.A = A;
    T.B = B;
    await makeEmployee('ownerA', A, 'Owner', true);
    await makeEmployee('adminA', A, 'Admin', true);
    await makeEmployee('repA', A, 'Sales', false);
    await makeEmployee('fakeAdminA', A, 'Admin', false); // a custom role that happens to be called Admin
    await makeEmployee('ownerB', B, 'Owner', true);
    // Tenant A: two enrolled leads, one email each. Tenant B: five enrolled leads.
    for (const [tenant, n] of [[A, 2], [B, 5]] as const) {
      const owner = emp[tenant === A ? 'ownerA' : 'ownerB'];
      for (let i = 0; i < n; i++) {
        const lead = await prisma.lead.create({ data: { tenantId: tenant, firstName: `L${i}`, lastName: 'X' } });
        const en = await prisma.aiRepEnrollment.create({ data: { tenantId: tenant, leadId: lead.id, ownerUserId: owner.userId, status: 'ACTIVE', startedAt: new Date('2026-12-03T15:00:00Z') } });
        await prisma.aiRepEvent.create({ data: { tenantId: tenant, enrollmentId: en.id, leadId: lead.id, type: 'EMAIL_SENT', channel: 'EMAIL', summary: 's', createdAt: new Date('2026-12-03T15:10:00Z') } });
      }
    }
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    const app = express();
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
    app.use((err: any, _req: any, res: any, _n: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code }));
    await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    for (const t of tenants) {
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.auditLog.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.employee.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.role.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.tenantSettings.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => undefined);
    }
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  const Q = '?from=2026-12-01&to=2026-12-07';

  describe('role rules', () => {
    it('an owner and an admin read the results; a rep and a custom role named Admin are refused (403)', async () => {
      expect((await api('ownerA', 'GET', `/results${Q}`)).status).toBe(200);
      expect((await api('adminA', 'GET', `/results${Q}`)).status).toBe(200);
      for (const who of ['repA', 'fakeAdminA']) {
        for (const [m, p, b] of [['GET', `/results${Q}`], ['GET', '/settings'], ['PUT', '/settings', { currency: 'USD' }]] as const) {
          const r = await api(who, m, p, b);
          expect([who, m, p, r.status]).toEqual([who, m, p, 403]);
          expect(JSON.stringify(r.body)).not.toMatch(/emailsSent|enrolled/);
        }
      }
    });
    it('without a session there is no answer (the real app refuses with 401 before the router; this harness has no auth layer, so the module guard refuses)', async () => {
      for (const p of [`/results${Q}`, '/settings']) {
        const r = await api(null, 'GET', p);
        expect([401, 403]).toContain(r.status);
        expect(JSON.stringify(r.body)).not.toMatch(/enrolled|currency/);
      }
    });
  });

  describe('the answer', () => {
    it('has the documented shape, is never cached, and counts the range in the tenant zone', async () => {
      const r = await api('ownerA', 'GET', `/results${Q}`);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const d = r.body.data;
      expect(r.body.success).toBe(true);
      expect(d.range).toEqual({ from: '2026-12-01', to: '2026-12-07', timezone: 'America/Toronto', days: 7 });
      expect(Object.keys(d).sort()).toEqual(['callTools', 'channels', 'cost', 'funnel', 'meetings', 'optOuts', 'products', 'range', 'steps', 'time', 'timeSaved']);
      expect(d.funnel.stages[0]).toMatchObject({ key: 'enrolled', count: 2 });
      expect(d.channels.email.sent).toBe(2);
      expect(d.cost.tokens).toBeNull();
    });
    it('with no dates it is the last 30 days; days=7 is the last week', async () => {
      const a = (await api('ownerA', 'GET', '/results')).body.data.range;
      expect(a.days).toBe(30);
      expect(/^\d{4}-\d{2}-\d{2}$/.test(a.from) && /^\d{4}-\d{2}-\d{2}$/.test(a.to)).toBe(true);
      expect((await api('ownerA', 'GET', '/results?days=7')).body.data.range.days).toBe(7);
    });
    it('only ever shows the signed-in tenant, whatever the request says', async () => {
      const a = (await api('ownerA', 'GET', `/results${Q}`)).body.data;
      const b = (await api('ownerB', 'GET', `/results${Q}`)).body.data;
      expect([a.funnel.stages[0].count, b.funnel.stages[0].count]).toEqual([2, 5]);
      const sneaky = await api('ownerA', 'GET', `/results${Q}&tenantId=${T.B}`);
      expect(sneaky.status).toBe(400); // an unknown parameter is refused, not obeyed
      expect((await api('ownerA', 'GET', `/results${Q}`)).body.data.funnel.stages[0].count).toBe(2);
    });
  });

  describe('bad ranges are 400, before any heavy query', () => {
    it.each([
      ['from after to', '?from=2026-12-09&to=2026-12-01'],
      ['more than a year', '?from=2025-01-01&to=2026-12-01'],
      ['not a date', '?from=yesterday'],
      ['an impossible date', '?from=2026-02-30&to=2026-03-01'],
      ['days zero', '?days=0'],
      ['days too large', '?days=400'],
      ['days not a number', '?days=abc'],
      ['unknown parameter', '?limit=5'],
    ])('%s', async (_name, q) => {
      const r = await api('ownerA', 'GET', `/results${q}`);
      expect(r.status).toBe(400);
      expect(r.body.success).toBe(false);
    });
    it('a long range of exactly 366 days is allowed', async () => {
      expect((await api('ownerA', 'GET', '/results?from=2026-01-01&to=2026-12-31')).status).toBe(200);
    });
  });

  describe('settings', () => {
    const good = { currency: 'cad', prices: { email: 0.01, callMinute: 0.1, sms: null, whatsapp: 0.08 }, warn: { email: 0.02, message: 0.03 } };
    it('start at the defaults, save per tenant, and feed the cost estimate', async () => {
      const first = await api('ownerA', 'GET', '/settings');
      expect(first.body.data.settings.prices).toEqual({ email: null, callMinute: null, sms: null, whatsapp: null });
      const put = await api('adminA', 'PUT', '/settings', good);
      expect(put.status).toBe(200);
      expect(put.body.data.settings.currency).toBe('CAD');
      expect((await api('ownerA', 'GET', '/settings')).body.data.settings.prices.callMinute).toBe(0.1);
      expect((await api('ownerB', 'GET', '/settings')).body.data.settings.prices.callMinute).toBeNull();
      const cost = (await api('ownerA', 'GET', `/results${Q}`)).body.data.cost;
      expect(cost.currency).toBe('CAD');
      expect(cost.lines.find((l: any) => l.key === 'email')).toMatchObject({ quantity: 2, price: 0.01, amount: 0.02 });
      expect((await api('ownerB', 'GET', `/results${Q}`)).body.data.cost.total).toBeNull();
    });
    it('refuses bad values and unknown fields (400) and changes nothing', async () => {
      for (const bad of [{ ...good, currency: 'DOLLARS' }, { ...good, prices: { ...good.prices, email: -1 } }, { ...good, warn: { email: 7, message: 0.03 } }, { ...good, tenantId: T.B }, 'text']) {
        expect((await api('ownerA', 'PUT', '/settings', bad)).status).toBe(400);
      }
      expect((await api('ownerA', 'GET', '/settings')).body.data.settings.currency).toBe('CAD');
    });
  });
});
