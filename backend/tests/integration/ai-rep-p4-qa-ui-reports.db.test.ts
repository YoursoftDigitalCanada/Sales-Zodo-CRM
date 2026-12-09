/* eslint-disable no-control-regex */
/**
 * QA Phase 4 round 2: the Results API (/ai-rep/reports/*) and the workspaceHoursOn flag, over real HTTP with a real database. Roles are played through a mocked employee loader; Twilio, Meta and the AI calling
 * platform are never contacted (the confirmation hooks are replaced with spies).
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { randomBytes, randomUUID } from 'crypto';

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
const DAY = 86_400_000;

describeDb('Meeting booking: signed-in routes and public page over HTTP (P4 UI round 2: results and workspace hours)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  let prisma: any;
  let server: any;
  let base = '';
  const run = randomUUID().slice(0, 6);
  const tenants: string[] = [];
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  const T: Record<string, string> = {};
  const cancelled = jest.fn();
  const moved = jest.fn();
  const booked = jest.fn();
  const token = () => randomBytes(24).toString('base64url');

  async function api(actor: string | null, method: string, path: string, body?: unknown, prefix = '/api/v1/ai-rep/booking') {
    const res = await fetch(`${base}${prefix}${path}`, { method, headers: { 'content-type': 'application/json', ...(actor ? { 'x-qa-actor': actor } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }
  const pub = (method: string, path: string, body?: unknown) => api(null, method, path, body, '/api/v1/public/booking');
  const data = (r: { body: any }) => r.body?.data ?? r.body;

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@p4ui-qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, { employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } }, permissions: ['sales_assistant.view', 'leads.view'] });
  }
  async function makeTenant(key: string) {
    const id = `qa-p4ui-${key}-${run}`;
    tenants.push(id);
    await prisma.tenant.create({ data: { id, name: `Acme ${key} Ltd`, slug: id } as any });
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true } as any });
    return id;
  }
  const mk = (tenantId: string, ownerUserId: string, startsAt: Date, over: Record<string, unknown> = {}) =>
    prisma.aiRepMeeting.create({ data: { tenantId, ownerUserId, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60_000), status: 'BOOKED', source: 'LINK', guestName: 'Guest', guestEmail: 'g@x-qa.invalid', manageToken: token(), ...over } });
  const lead = (tenantId: string, first: string, assignedToId?: string) => prisma.lead.create({ data: { tenantId, firstName: first, lastName: 'Lead', ...(assignedToId ? { assignedToId } : {}) } });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    const A = await makeTenant('a');
    const B = await makeTenant('b');
    T.A = A;
    T.B = B;
    await makeEmployee('ownerA', A, 'Owner', true);
    await makeEmployee('adminA', A, 'Admin', true);
    await makeEmployee('repA1', A, 'Sales', false);
    await makeEmployee('repA2', A, 'Sales', false);
    await makeEmployee('ownerB', B, 'Owner', true);
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
    const { setMeetingHooks } = require('../../src/modules/ai-rep/booking/booking.hooks');
    setMeetingHooks({ booked, moved, cancelled });
    const app = express();
    app.use(express.json());
    app.use('/api/v1/public/booking', createBookingPublicRouter({ read: 100_000, write: 100_000, miss: 100_000 }));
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
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    for (const t of tenants) {
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.aiRepMeeting.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepAvailability.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.calendarEvent.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } }).catch(() => undefined);
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.auditLog.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.employee.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.role.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
      await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => undefined);
    }
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 60_000);

  const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
  const leadsA: any[] = [];

  beforeAll(async () => {
    await makeEmployee('repB', T.B, 'Sales', false);
    for (let i = 0; i < 3; i++) {
      const l = await lead(T.A, `ResA${i}`, emp.repA1.id);
      leadsA.push(l);
      await prisma.aiRepEnrollment.create({ data: { tenantId: T.A, leadId: l.id, ownerUserId: emp.ownerA.userId, ownerEmployeeId: emp.ownerA.id, status: 'ACTIVE', nextActionAt: new Date(Date.now() + DAY) } });
    }
    for (let i = 0; i < 5; i++) {
      const l = await lead(T.B, `ResB${i}`);
      await prisma.aiRepEnrollment.create({ data: { tenantId: T.B, leadId: l.id, ownerUserId: emp.ownerB.userId, ownerEmployeeId: emp.ownerB.id, status: 'ACTIVE', nextActionAt: new Date(Date.now() + DAY) } });
    }
    await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 5 * DAY), { guestName: 'R1' });
    await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 6 * DAY), { guestName: 'R2' });
    await mk(T.A, emp.ownerA.userId, new Date(Date.now() + 7 * DAY), { guestName: 'R3', status: 'CANCELLED', cancelledBy: 'GUEST', cancelledAt: new Date() });
    await mk(T.B, emp.ownerB.userId, new Date(Date.now() + 5 * DAY), { guestName: 'RB' });
  });

  describe('workspaceHoursOn', () => {
    it('is true when another person in the workspace has hours on, even if the caller has not; false when nobody has; per workspace', async () => {
      const none = data(await api('repA1', 'GET', '/availability'));
      expect([none.workspaceHoursOn, none.availability.enabled]).toEqual([false, false]);
      await api('repA2', 'PUT', '/availability', { enabled: true });
      const other = data(await api('repA1', 'GET', '/availability'));
      expect([other.workspaceHoursOn, other.availability.enabled]).toEqual([true, false]);
      expect(data(await api('repB', 'GET', '/availability')).workspaceHoursOn).toBe(false);
      await api('repA1', 'PUT', '/availability', { enabled: true });
      await api('repA2', 'PUT', '/availability', { enabled: false });
      const own = data(await api('repA1', 'GET', '/availability'));
      expect([own.workspaceHoursOn, own.availability.enabled]).toEqual([true, true]);
      await api('repA1', 'PUT', '/availability', { enabled: false });
      expect(data(await api('repA1', 'GET', '/availability')).workspaceHoursOn).toBe(false);
      // and the server agrees with the screen: the AI switch is refused with nobody's hours on, allowed when anyone's are on
      expect((await api('ownerA', 'PUT', '/settings', { bookingEnabled: true }, '/api/v1/ai-rep')).status).toBe(400);
      await api('repA2', 'PUT', '/availability', { enabled: true });
      expect((await api('ownerA', 'PUT', '/settings', { bookingEnabled: true }, '/api/v1/ai-rep')).status).toBe(200);
      await api('ownerA', 'PUT', '/settings', { bookingEnabled: false }, '/api/v1/ai-rep');
    });
  });

  describe('GET /reports/results', () => {
    const R = (actor: string, q = '') => api(actor, 'GET', `/results${q}`, undefined, '/api/v1/ai-rep/reports');

    it('is for an owner or admin only; a rep and a signed-out caller are refused, with no numbers in the answer', async () => {
      for (const who of ['repA1', 'repA2']) {
        const r = await R(who);
        expect([who, r.status]).toEqual([who, 403]);
        expect(r.text).not.toMatch(/funnel|enrolled/i);
      }
      expect([401, 403]).toContain((await R(null as never)).status);
      expect((await R('adminA')).status).toBe(200);
      expect((await R('ownerA')).status).toBe(200);
    });

    it('counts this workspace only, and the numbers match the data', async () => {
      const a = data(await R('ownerA', '?days=30'));
      const b = data(await R('ownerB', '?days=30'));
      expect(a.funnel.stages.find((s: any) => s.key === 'enrolled').count).toBe(3);
      expect(b.funnel.stages.find((s: any) => s.key === 'enrolled').count).toBe(5);
      expect(a.meetings).toMatchObject({ booked: expect.any(Number), cancelled: 1 });
      expect(a.meetings.booked + a.meetings.cancelled).toBeLessThanOrEqual(3);
      expect(b.meetings.cancelled).toBe(0);
      expect(JSON.stringify(a)).not.toContain(T.B);
      expect(JSON.stringify(a)).not.toMatch(/ResB\d/);
      expect(a.cost).toMatchObject({ estimate: true, tokens: null });
      expect(a.cost.lines.find((l: any) => l.key === 'tokens')).toMatchObject({ quantity: null, price: null, amount: null });
    });

    it('range: days 1..366, a 366 day custom range, and every longer or malformed range is a 400', async () => {
      const ok = async (q: string, days: number) => {
        const r = await R('ownerA', q);
        expect([q, r.status]).toEqual([q, 200]);
        expect([q, data(r).range.days]).toEqual([q, days]);
      };
      await ok('?days=1', 1);
      await ok('?days=366', 366);
      await ok(`?from=${day(-365)}&to=${day(0)}`, 366);
      await ok('?from=2026-01-01&to=2026-01-01', 1);
      await ok('', 30);
      const r1 = await R('ownerA', '?days=7');
      expect(data(r1).range.days).toBe(7);
      expect(r1.headers.get('cache-control')).toContain('no-store');
      for (const q of ['?days=367', '?days=0', '?days=-1', '?days=abc', '?days=1.5', `?from=${day(-366)}&to=${day(0)}`, '?from=2026-12-10&to=2026-12-01', '?from=2026-13-01', '?from=2026-02-30&to=2026-03-01', '?from=12/01/2026', '?to=tomorrow', '?foo=1', '?tenantId=x', '?from=2026-01-01&to=2027-06-01']) {
        const r = await R('ownerA', q);
        expect([q, r.status]).toEqual([q, 400]);
        expect(r.body.success).toBe(false);
      }
    });

    it('the range is in the workspace time zone and the report names it', async () => {
      await prisma.tenantSettings.upsert({ where: { tenantId: T.B }, create: { tenantId: T.B, timezone: 'Asia/Tokyo' }, update: { timezone: 'Asia/Tokyo' } });
      const r = data(await R('ownerB', '?days=3'));
      expect(r.range.timezone).toBe('Asia/Tokyo');
      expect(r.range.days).toBe(3);
      expect(r.range.to).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
    });

    it('a period before anything happened is empty, not an error', async () => {
      const r = data(await R('ownerA', '?from=2020-01-01&to=2020-01-31'));
      expect(r.funnel.stages[0].count).toBe(0);
      expect(r.timeSaved.actions).toBe(0);
      expect(r.channels.calls.answerRate).toBeNull();
    });
  });

  describe('GET and PUT /reports/settings', () => {
    const S = (actor: string, method: string, body?: unknown) => api(actor, method, '/settings', body, '/api/v1/ai-rep/reports');
    const good = { currency: 'cad', prices: { email: 0.01, callMinute: 0.2, sms: null, whatsapp: 0.05 }, warn: { email: 0.02, message: 0.03 } };

    it('owner or admin only, for reading and for saving', async () => {
      expect((await S('repA1', 'GET')).status).toBe(403);
      expect((await S('repA1', 'PUT', good)).status).toBe(403);
      const d = data(await S('ownerA', 'GET')).settings;
      expect(d).toEqual({ currency: 'USD', prices: { email: null, callMinute: null, sms: null, whatsapp: null }, warn: { email: 0.02, message: 0.03 } });
    });

    it('saves, upper-cases the currency, is kept per workspace, and feeds the cost estimate', async () => {
      const r = await S('adminA', 'PUT', good);
      expect(r.status).toBe(200);
      expect(data(r).settings.currency).toBe('CAD');
      expect(data(await S('ownerA', 'GET')).settings).toEqual({ ...good, currency: 'CAD' });
      expect(data(await S('ownerB', 'GET')).settings.currency).toBe('USD');
      const report = data(await api('ownerA', 'GET', '/results?days=7', undefined, '/api/v1/ai-rep/reports'));
      expect(report.cost.currency).toBe('CAD');
      expect(report.cost.lines.find((l: any) => l.key === 'email').price).toBe(0.01);
    });

    const bad: Array<[string, any]> = [
      ['currency with 2 letters', { ...good, currency: 'US' }],
      ['currency with a digit', { ...good, currency: 'US1' }],
      ['a negative price', { ...good, prices: { ...good.prices, email: -1 } }],
      ['a price over 100000', { ...good, prices: { ...good.prices, email: 100001 } }],
      ['a price as text', { ...good, prices: { ...good.prices, email: '0.1' } }],
      ['a missing price key', { ...good, prices: { email: 0.1 } }],
      ['a warn level of 0', { ...good, warn: { email: 0, message: 0.03 } }],
      ['a warn level over 1', { ...good, warn: { email: 1.5, message: 0.03 } }],
      ['an extra key', { ...good, extra: 1 }],
      ['an extra price key', { ...good, prices: { ...good.prices, tokens: 1 } }],
      ['an empty body', {}],
    ];
    it.each(bad)('refuses %s with a 400 and keeps the saved settings', async (_l, body) => {
      const before = data(await S('ownerA', 'GET')).settings;
      const r = await S('ownerA', 'PUT', body);
      expect(r.status).toBe(400);
      expect(data(await S('ownerA', 'GET')).settings).toEqual(before);
    });
  });
});
