/**
 * QA: AI Sales Rep, Phase 1 Task 12 (lead page and leads list) — HTTP tests
 * against a real database.
 *
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database with every
 * migration applied, and DATABASE_URL is the same database, e.g.
 *   AI_REP_QA_DATABASE_URL="$U" DATABASE_URL="$U" npx jest tests/integration/ai-rep-lead-page.db.test.ts
 * Never point it at a shared or production database.
 *
 * Mounts the real /leads router (PUT /leads/:id: validation, permission, lead
 * access, service, repository) and the real /ai-rep router. Only authenticate and
 * loadEmployee are replaced so the test can pick the signed-in employee.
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
    authenticate: (_req: any, _res: any, next: any) => next(),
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
const sameDb = Boolean(url && process.env.DATABASE_URL && process.env.DATABASE_URL === url);
const describeDb = url && sameDb ? describe : describe.skip;

describeDb('AI Sales Rep lead page and leads list over HTTP (Task 12)', () => {
  let prisma: any;
  let server: any;
  let base = '';
  const run = randomUUID().slice(0, 8);
  const tenantA = `qa-t12-a-${run}`;
  const tenantB = `qa-t12-b-${run}`;
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  const lead: Record<string, string> = {};
  const MODULES = ['ai-assistant', 'leads'];
  const KNOWLEDGE = {
    pitch: 'We fix roofs fast.',
    callToAction: 'a 15-minute call',
    products: [{ name: 'Roof repair', description: 'Leak repair' }],
  };

  async function http(actor: string, method: string, path: string, body?: unknown) {
    const res = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-qa-actor': actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean, permissions: string[]) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({
      data: { email: `${key}-${run}@qa.invalid`, passwordHash: 'not-a-real-hash', firstName: key, lastName: 'QA' } as any,
    });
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
      data: { tenantId, firstName: key, lastName: 'QA', email: `${key}-${run}@acme-qa.invalid`, ...data } as any,
    });
    lead[key] = l.id;
    return l.id;
  }

  const getLead = (id: string) => prisma.lead.findFirst({ where: { id } });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    for (const id of [tenantA, tenantB]) await prisma.tenant.create({ data: { id, name: id, slug: id } as any });

    const full = ['sales_assistant.view', 'leads.view', 'leads.update'];
    await makeEmployee('ownerA', tenantA, 'Owner', true, full);
    await makeEmployee('salesA', tenantA, 'Sales', false, full);
    await makeEmployee('viewerA', tenantA, 'Viewer', false, ['sales_assistant.view', 'leads.view']);
    await makeEmployee('ownerB', tenantB, 'Owner', true, full);

    await makeLead('plain', tenantA, { assignedToId: emp.ownerA.id, companyName: 'Keep Co', notes: 'keep me' });
    await makeLead('mine', tenantA, { assignedToId: emp.salesA.id });
    await makeLead('other', tenantA, { assignedToId: emp.ownerA.id });
    await makeLead('enrolled', tenantA, { assignedToId: emp.ownerA.id });
    await makeLead('enrolled2', tenantA, { assignedToId: emp.ownerA.id });
    await makeLead('foreign', tenantB, { assignedToId: emp.ownerB.id });

    const app = express();
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const aiRepRouter = require('../../src/modules/ai-rep/ai-rep.routes').default;
    const leadsRouter = require('../../src/modules/leads/leads.routes').default;
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const key = String(req.headers['x-qa-actor'] || '');
      const e = emp[key];
      if (e) {
        req.user = { userId: e.userId, employeeId: e.id, tenantId: e.tenantId };
        req.context = { tenantId: e.tenantId };
        req.tenant = { id: e.tenantId, settings: { enabledModules: MODULES } };
      }
      next();
    });
    app.use('/api/v1', (req: any, res: any, next: any) => moduleGuard(req, res, next));
    app.use('/api/v1/ai-rep', aiRepRouter);
    app.use('/api/v1/leads', leadsRouter);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((err: any, _req: any, res: any, _next: any) => {
      res.status(err.statusCode || 500).json({ success: false, message: err.message });
    });
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    const tenants = [tenantA, tenantB];
    const leadIds = Object.values(lead);
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: leadIds } } }).catch(() => undefined);
    await prisma.domainEventOutbox?.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.activityLog?.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.lead.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.employee.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.role.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 60_000);

  // -------------------------------------------------------------------------
  describe('PUT /leads/:id accepts timezone and doNotContact', () => {
    it('a new lead starts with no time zone and do-not-contact off', async () => {
      const r = await http('ownerA', 'GET', `/leads/${lead.plain}`);
      expect(r.status).toBe(200);
      expect(r.body.data.timezone).toBeNull();
      expect(r.body.data.doNotContact).toBe(false);
    });

    it('saves both fields, returns them, and keeps every other field', async () => {
      const r = await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: 'America/Toronto', doNotContact: true });
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ timezone: 'America/Toronto', doNotContact: true });
      const row = await getLead(lead.plain);
      expect(row).toMatchObject({ timezone: 'America/Toronto', doNotContact: true, companyName: 'Keep Co', notes: 'keep me', firstName: 'plain' });
      expect(row.assignedToId).toBe(emp.ownerA.id);
      const g = await http('ownerA', 'GET', `/leads/${lead.plain}`);
      expect(g.body.data).toMatchObject({ timezone: 'America/Toronto', doNotContact: true });
    });

    it('trims the time zone before saving', async () => {
      const r = await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: '  Europe/London  ' });
      expect(r.status).toBe(200);
      expect((await getLead(lead.plain)).timezone).toBe('Europe/London');
    });

    it('null clears the time zone; leaving it out keeps it', async () => {
      await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: 'Asia/Kolkata' });
      await http('ownerA', 'PUT', `/leads/${lead.plain}`, { doNotContact: false });
      expect(await getLead(lead.plain)).toMatchObject({ timezone: 'Asia/Kolkata', doNotContact: false });
      const r = await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: null });
      expect(r.status).toBe(200);
      expect((await getLead(lead.plain)).timezone).toBeNull();
    });

    it('rejects a made-up time zone, a too-long one and a non-boolean flag, and saves nothing', async () => {
      await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: 'Europe/Paris', doNotContact: false });
      for (const body of [
        { timezone: 'Mars/Olympus' },
        { timezone: 'x'.repeat(65) },
        { timezone: 'America/Toronto; DROP TABLE leads' },
        { timezone: 123 },
        { doNotContact: 'yes' },
        { doNotContact: 1 },
        { doNotContact: null },
      ]) {
        const r = await http('ownerA', 'PUT', `/leads/${lead.plain}`, body);
        expect({ body, rejected: [400, 422].includes(r.status) }).toEqual({ body, rejected: true });
      }
      expect(await getLead(lead.plain)).toMatchObject({ timezone: 'Europe/Paris', doNotContact: false });
    });

    it('an empty or blank time zone never stores an empty string', async () => {
      for (const tz of ['', '   ']) {
        await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: 'Europe/Paris' });
        const r = await http('ownerA', 'PUT', `/leads/${lead.plain}`, { timezone: tz });
        expect([200, 400, 422]).toContain(r.status);
        const stored = (await getLead(lead.plain)).timezone;
        expect(stored === null || stored === 'Europe/Paris').toBe(true);
      }
    });

    it('a user without leads.update cannot change the flag', async () => {
      const r = await http('viewerA', 'PUT', `/leads/${lead.plain}`, { doNotContact: true });
      expect(r.status).toBe(403);
      expect((await getLead(lead.plain)).doNotContact).toBe(false);
    });

    it('another tenant cannot change the flag (no cross-tenant write)', async () => {
      const r = await http('ownerB', 'PUT', `/leads/${lead.plain}`, { doNotContact: true, timezone: 'UTC' });
      expect([403, 404]).toContain(r.status);
      expect(await getLead(lead.plain)).toMatchObject({ doNotContact: false, timezone: 'Europe/Paris' });
    });

    it('records the change on the lead timeline', async () => {
      await http('ownerA', 'PUT', `/leads/${lead.other}`, { doNotContact: true });
      const acts = await prisma.leadActivity.findMany({ where: { leadId: lead.other, type: 'UPDATED' } });
      expect(acts.some((a: any) => String(a.title).includes('doNotContact'))).toBe(true);
      await http('ownerA', 'PUT', `/leads/${lead.other}`, { doNotContact: false });
    });

    it('the leads list returns both fields', async () => {
      await http('ownerA', 'PUT', `/leads/${lead.other}`, { timezone: 'Asia/Tokyo' });
      const r = await http('ownerA', 'GET', '/leads?limit=100');
      expect(r.status).toBe(200);
      const row = (r.body.data as any[]).find((l) => l.id === lead.other);
      expect(row).toMatchObject({ timezone: 'Asia/Tokyo', doNotContact: false });
    });
  });

  // -------------------------------------------------------------------------
  describe('leads list chip: GET /ai-rep/enrollments?leadIds=', () => {
    beforeAll(async () => {
      await prisma.aiRepSettings.upsert({
        where: { tenantId: tenantA },
        create: { tenantId: tenantA, enabled: true, knowledge: KNOWLEDGE },
        update: { enabled: true, knowledge: KNOWLEDGE },
      });
      await prisma.aiRepSettings.upsert({
        where: { tenantId: tenantB },
        create: { tenantId: tenantB, enabled: true, knowledge: KNOWLEDGE },
        update: { enabled: true, knowledge: KNOWLEDGE },
      });
      const a = await http('ownerA', 'POST', '/ai-rep/enrollments', { leadIds: [lead.enrolled, lead.enrolled2, lead.mine] });
      expect(a.body.data.results.every((x: any) => x.enrolled)).toBe(true);
      const b = await http('ownerB', 'POST', '/ai-rep/enrollments', { leadIds: [lead.foreign] });
      expect(b.body.data.results[0].enrolled).toBe(true);
    });

    it('returns only the asked leads', async () => {
      const r = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${lead.enrolled},${lead.plain}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((i: any) => i.leadId)).toEqual([lead.enrolled]);
    });

    it('never returns another tenant\'s enrollment even when its lead id is asked for', async () => {
      const r = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${lead.foreign},${lead.enrolled}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((i: any) => i.leadId)).toEqual([lead.enrolled]);
    });

    it('a non-admin sees chips only for leads they can access', async () => {
      const r = await http('salesA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${lead.enrolled},${lead.mine},${lead.enrolled2}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((i: any) => i.leadId)).toEqual([lead.mine]);
    });

    it('tolerates spaces and duplicate ids', async () => {
      const r = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${encodeURIComponent(` ${lead.enrolled} , ${lead.enrolled} `)}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((i: any) => i.leadId)).toEqual([lead.enrolled]);
    });

    it('accepts 100 ids and rejects 101', async () => {
      const ids: string[] = Array.from({ length: 100 }, () => randomUUID());
      ids[0] = lead.enrolled;
      const ok = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${ids.join(',')}`);
      expect(ok.status).toBe(200);
      expect(ok.body.data.items.map((i: any) => i.leadId)).toEqual([lead.enrolled]);
      const bad = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${[...ids, randomUUID()].join(',')}`);
      expect(bad.status).toBe(400);
    });

    it('rejects a non-uuid id and a repeated query parameter', async () => {
      expect((await http('ownerA', 'GET', `/ai-rep/enrollments?leadIds=${lead.enrolled},nope`)).status).toBe(400);
      const rep = await http('ownerA', 'GET', `/ai-rep/enrollments?leadIds=${lead.enrolled}&leadIds=${lead.enrolled2}`);
      expect(rep.status).toBe(400);
    });

    it('an empty leadIds filter (",") matches no leads instead of returning every enrollment', async () => {
      const r = await http('ownerA', 'GET', '/ai-rep/enrollments?limit=100&leadIds=,');
      if (r.status === 200) {
        expect(r.body.data.items).toEqual([]);
      } else {
        expect(r.status).toBe(400);
      }
    });

    // Round 2 (T12-2 re-check): every shape of an empty filter, and no regression without one.
    it.each([
      ['empty string', ''],
      ['blank with spaces', encodeURIComponent(' , ')],
      ['only commas', ',,,'],
    ])('an empty leadIds filter (%s) matches no leads', async (_name, value) => {
      const r = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&leadIds=${value}`);
      if (r.status === 200) {
        expect(r.body.data.items).toEqual([]);
        expect(r.body.data.nextCursor ?? null).toBeNull();
      } else {
        expect(r.status).toBe(400);
      }
    });

    it('an empty leadIds filter matches nothing for a non-admin too', async () => {
      const r = await http('salesA', 'GET', '/ai-rep/enrollments?limit=100&leadIds=,');
      if (r.status === 200) expect(r.body.data.items).toEqual([]);
      else expect(r.status).toBe(400);
    });

    it('an empty leadIds filter matches nothing even with a search that matches', async () => {
      const r = await http('ownerA', 'GET', '/ai-rep/enrollments?limit=100&q=enrolled&leadIds=,');
      if (r.status === 200) expect(r.body.data.items).toEqual([]);
      else expect(r.status).toBe(400);
    });

    it('without a leadIds filter the list still returns every enrollment the caller can see', async () => {
      const r = await http('ownerA', 'GET', '/ai-rep/enrollments?limit=100');
      expect(r.status).toBe(200);
      const ids = r.body.data.items.map((i: any) => i.leadId).sort();
      expect(ids).toEqual([lead.enrolled, lead.enrolled2, lead.mine].sort());
    });

    it('works with status and search filters together', async () => {
      const r = await http('ownerA', 'GET', `/ai-rep/enrollments?limit=100&status=ACTIVE&q=enrolled2&leadIds=${lead.enrolled},${lead.enrolled2}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((i: any) => i.leadId)).toEqual([lead.enrolled2]);
    });
  });

  // -------------------------------------------------------------------------
  describe('do not contact from the lead page', () => {
    it('blocks a new enrolment from the lead card or the bulk action', async () => {
      await http('ownerA', 'PUT', `/leads/${lead.plain}`, { doNotContact: true });
      const r = await http('ownerA', 'POST', '/ai-rep/enrollments', { leadIds: [lead.plain] });
      expect(r.body.data.results).toEqual([{ leadId: lead.plain, enrolled: false, reason: 'Lead is marked do not contact' }]);
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.plain } })).toBe(0);
    });

    it('marking an enrolled lead stops the enrollment on the next engine run, with outcome OPTED_OUT', async () => {
      const put = await http('ownerA', 'PUT', `/leads/${lead.enrolled}`, { doNotContact: true });
      expect(put.status).toBe(200);
      const enr = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tenantA, leadId: lead.enrolled } });
      const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
      await processEnrollment(enr.id, new Date());
      const after = await prisma.aiRepEnrollment.findFirst({ where: { id: enr.id } });
      expect(after.status).toBe('STOPPED');
      expect(after.outcome).toBe('OPTED_OUT');
      const card = await http('ownerA', 'GET', `/ai-rep/leads/${lead.enrolled}`);
      expect(card.body.data.enrollment.status).toBe('STOPPED');
    });

    it('a do-not-contact lead cannot be re-enrolled after it was stopped', async () => {
      const r = await http('ownerA', 'POST', '/ai-rep/enrollments', { leadIds: [lead.enrolled] });
      expect(r.body.data.results[0].enrolled).toBe(false);
    });
  });
});
