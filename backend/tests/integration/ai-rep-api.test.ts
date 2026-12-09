/**
 * QA: AI Sales Rep, Phase 1 Task 10 (API) — HTTP tests against a real database.
 *
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database with every
 * migration applied. DATABASE_URL must point at the same database, e.g.
 *   AI_REP_QA_DATABASE_URL="$U" DATABASE_URL="$U" npx jest tests/integration/ai-rep-api.test.ts
 * Never point it at a shared or production database.
 *
 * The real /ai-rep router, the real module guard, loadDataAccess, requirePermission,
 * controller, service, settings and event logging run against the database. Only
 * these are replaced: loadEmployee (the test picks the signed-in employee), the
 * mailbox send (sendAsOwner) and, where a test needs a "go", the send guard.
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { randomUUID } from 'crypto';

const sendAsOwnerMock = jest.fn();
const guardCheckMock = jest.fn();

// employeeId -> what loadEmployee would attach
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
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.writer');
  return { ...actual, sendAsOwner: (...a: unknown[]) => sendAsOwnerMock(...a) };
});
jest.mock('../../src/modules/ai-rep/ai-rep.guard', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.guard');
  return { ...actual, check: (...a: unknown[]) => guardCheckMock(...a), __actualCheck: actual.check };
});

const url = process.env.AI_REP_QA_DATABASE_URL;
const sameDb = Boolean(url && process.env.DATABASE_URL && process.env.DATABASE_URL === url);
const describeDb = url && sameDb ? describe : describe.skip;

describeDb('AI Sales Rep API over HTTP with a real database (Task 10)', () => {
  // Loaded lazily so a skipped run never touches a database.
  let prisma: any;
  let server: any;
  let base = '';
  const run = randomUUID().slice(0, 8);
  const tenantA = `qa-api-a-${run}`;
  const tenantB = `qa-api-b-${run}`;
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
    const res = await fetch(`${base}/api/v1/ai-rep${path}`, {
      method,
      headers: { 'content-type': 'application/json', 'x-qa-actor': actor },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean) {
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
      permissions: ['sales_assistant.view', 'leads.view'],
    });
  }

  async function makeLead(key: string, tenantId: string, data: Record<string, unknown> = {}) {
    const l = await prisma.lead.create({
      data: { tenantId, firstName: key, lastName: 'QA', email: `${key}-${run}@acme-qa.invalid`, ...data } as any,
    });
    lead[key] = l.id;
    return l.id;
  }

  const enrollmentOf = (leadId: string, tenantId = tenantA) =>
    prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId } });

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    for (const id of [tenantA, tenantB]) await prisma.tenant.create({ data: { id, name: id, slug: id } as any });

    await makeEmployee('ownerA', tenantA, 'Owner', true);
    await makeEmployee('salesA', tenantA, 'Sales', false);
    await makeEmployee('sales2A', tenantA, 'Sales', false);
    await makeEmployee('ownerB', tenantB, 'Owner', true);

    await makeLead('mine', tenantA, { assignedToId: emp.salesA.id });
    await makeLead('theirs', tenantA, { assignedToId: emp.sales2A.id });
    await makeLead('unassigned', tenantA);
    await makeLead('noemail', tenantA, { email: null });
    await makeLead('blank', tenantA, { email: '   ' });
    await makeLead('dnc', tenantA, { doNotContact: true });
    await makeLead('won', tenantA, { status: 'WON' });
    await makeLead('race', tenantA);
    await makeLead('approve', tenantA, { assignedToId: emp.salesA.id });
    await makeLead('foreign', tenantB);

    const { registerTestRoutes } = {
      registerTestRoutes: (app: express.Express) => {
        const { moduleGuard } = require('../../src/common/middleware/module.middleware');
        const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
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
        app.use('/api/v1/ai-rep', router);
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        app.use((err: any, _req: any, res: any, _next: any) => {
          res.status(err.statusCode || 500).json({ success: false, message: err.message });
        });
      },
    };
    const app = express();
    registerTestRoutes(app);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    const tenants = [tenantA, tenantB];
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.lead.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.employee.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.role.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    await prisma.$disconnect();
  }, 60_000);

  beforeEach(() => {
    sendAsOwnerMock.mockReset();
    sendAsOwnerMock.mockResolvedValue({ id: `email-${randomUUID()}` });
    guardCheckMock.mockReset();
    guardCheckMock.mockResolvedValue({ ok: true });
  });

  // -------------------------------------------------------------------------
  describe('feature off by default', () => {
    it('a tenant that never used it gets a switched-off default on first read', async () => {
      expect(await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).toBeNull();
      const r = await http('salesA', 'GET', '/settings');
      expect(r.status).toBe(200);
      expect(r.body.data.settings).toMatchObject({ enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false });
      expect(r.body.data.knowledgeReady).toBe(false);
    });

    it('enrolling while off answers per lead and writes nothing', async () => {
      const r = await http('ownerA', 'POST', '/enrollments', { leadIds: [lead.unassigned] });
      expect(r.status).toBe(200);
      expect(r.body.data.results).toEqual([{ leadId: lead.unassigned, enrolled: false, reason: 'AI Sales Rep is switched off' }]);
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA } })).toBe(0);
    });

    it('overview and list are empty and do not fail while off', async () => {
      const o = await http('ownerA', 'GET', '/overview');
      expect(o.status).toBe(200);
      expect(o.body.data).toMatchObject({ counts: {}, emailsSentToday: 0, emailsSent7Days: 0, pendingApprovals: 0, latestEvents: [] });
      const l = await http('ownerA', 'GET', '/enrollments');
      expect(l.status).toBe(200);
      expect(l.body.data).toEqual({ items: [], nextCursor: null });
    });
  });

  // -------------------------------------------------------------------------
  describe('settings', () => {
    it('a non-admin cannot change settings; nothing is saved', async () => {
      const r = await http('salesA', 'PUT', '/settings', { paused: true });
      expect(r.status).toBe(403);
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } });
      expect(row.paused).toBe(false);
    });

    it('switching on without knowledge is refused with what is missing', async () => {
      const r = await http('ownerA', 'PUT', '/settings', { enabled: true });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/pitch/);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).enabled).toBe(false);
    });

    it('unknown keys (tenantId, id, updatedByUserId) are refused', async () => {
      for (const body of [{ tenantId: tenantB }, { id: randomUUID() }, { updatedByUserId: 'x' }]) {
        expect((await http('ownerA', 'PUT', '/settings', body)).status).toBe(400);
      }
    });

    it('an owner fills in knowledge and switches it on; the change stays in its own tenant', async () => {
      const r = await http('ownerA', 'PUT', '/settings', { knowledge: KNOWLEDGE, enabled: true });
      expect(r.status).toBe(200);
      expect(r.body.data.knowledgeReady).toBe(true);
      expect(r.body.data.settings.enabled).toBe(true);
      expect(r.body.data.settings.updatedByUserId).toBe(emp.ownerA.userId);

      const b = await http('ownerB', 'GET', '/settings');
      expect(b.body.data.settings.enabled).toBe(false);
      expect(b.body.data.knowledgeReady).toBe(false);
    });

    it('pause-all / resume-all are admin only and change only the caller\'s tenant', async () => {
      expect((await http('salesA', 'POST', '/pause-all')).status).toBe(403);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).paused).toBe(false);

      const p = await http('ownerB', 'POST', '/pause-all');
      expect(p.status).toBe(200);
      expect(p.body.data.paused).toBe(true);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).paused).toBe(false);
      const r = await http('ownerB', 'POST', '/resume-all');
      expect(r.body.data.paused).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  describe('enrol', () => {
    it('each skip reason, one answer per distinct lead', async () => {
      const r = await http('ownerA', 'POST', '/enrollments', {
        leadIds: [lead.noemail, lead.blank, lead.dnc, lead.won, lead.foreign, randomUUID(), lead.noemail],
      });
      expect(r.status).toBe(200);
      const reasons = Object.fromEntries(r.body.data.results.map((x: any) => [x.leadId, x.reason]));
      expect(r.body.data.results).toHaveLength(6);
      expect(reasons[lead.noemail]).toBe('Lead has no email address');
      expect(reasons[lead.blank]).toBe('Lead has no email address');
      expect(reasons[lead.dnc]).toBe('Lead is marked do not contact');
      expect(reasons[lead.won]).toBe('Lead status is WON');
      expect(reasons[lead.foreign]).toBe('Lead not found'); // tenant B's lead
      expect(r.body.data.results.every((x: any) => x.enrolled === false)).toBe(true);
      expect(await prisma.aiRepEnrollment.count({ where: { leadId: lead.foreign } })).toBe(0);
    });

    it('a sales user can enrol its own lead but not a colleague\'s', async () => {
      const r = await http('salesA', 'POST', '/enrollments', { leadIds: [lead.mine, lead.theirs] });
      expect(r.status).toBe(200);
      const byLead = Object.fromEntries(r.body.data.results.map((x: any) => [x.leadId, x]));
      expect(byLead[lead.mine].enrolled).toBe(true);
      expect(byLead[lead.theirs]).toMatchObject({ enrolled: false, reason: 'Lead not found' });
      const row = await enrollmentOf(lead.mine);
      expect(row).toMatchObject({ status: 'ACTIVE', step: 0, ownerUserId: emp.salesA.userId, ownerEmployeeId: emp.salesA.id });
    });

    it('an unassigned lead enrolled by the owner is sent from the owner\'s mailbox', async () => {
      const r = await http('ownerA', 'POST', '/enrollments', { leadIds: [lead.unassigned] });
      expect(r.body.data.results[0].enrolled).toBe(true);
      expect((await enrollmentOf(lead.unassigned)).ownerUserId).toBe(emp.ownerA.userId);
    });

    it('enrolling again while open is "Already enrolled"', async () => {
      const r = await http('ownerA', 'POST', '/enrollments', { leadIds: [lead.unassigned] });
      expect(r.body.data.results[0]).toMatchObject({ enrolled: false, reason: 'Already enrolled' });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.unassigned } })).toBe(1);
    });

    it('two simultaneous enrol requests for one lead make exactly one enrollment', async () => {
      const [a, b] = await Promise.all([
        http('ownerA', 'POST', '/enrollments', { leadIds: [lead.race] }),
        http('ownerA', 'POST', '/enrollments', { leadIds: [lead.race] }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const enrolled = [a, b].filter((x) => x.body.data.results[0].enrolled).length;
      expect(enrolled).toBe(1);
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.race } })).toBe(1);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantA, leadId: lead.race, type: 'ENROLLED' } })).toBe(1);
    });

    it('enrolment is logged on the lead timeline', async () => {
      const acts = await prisma.leadActivity.findMany({ where: { leadId: lead.unassigned, type: 'AI_REP' } });
      expect(acts.length).toBeGreaterThanOrEqual(1);
    });
  });

  // -------------------------------------------------------------------------
  describe('tenant isolation over HTTP', () => {
    it('tenant B cannot read tenant A\'s lead enrollment', async () => {
      const r = await http('ownerB', 'GET', `/leads/${lead.unassigned}`);
      expect(r.status).toBe(404);
    });

    it.each([['pause'], ['resume'], ['stop'], ['takeover'], ['approve']])('tenant B cannot %s tenant A\'s enrollment', async (action) => {
      const before = await enrollmentOf(lead.unassigned);
      const r = await http('ownerB', 'POST', `/enrollments/${before.id}/${action}`, {});
      expect(r.status).toBe(404);
      const after = await enrollmentOf(lead.unassigned);
      expect(after.status).toBe(before.status);
      expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
      expect(sendAsOwnerMock).not.toHaveBeenCalled();
    });

    it('tenant B\'s list, search and overview never show tenant A\'s rows', async () => {
      const l = await http('ownerB', 'GET', '/enrollments?q=QA');
      expect(l.body.data.items).toEqual([]);
      const o = await http('ownerB', 'GET', '/overview');
      expect(o.body.data.counts).toEqual({});
      expect(o.body.data.latestEvents).toEqual([]);
    });

    it('tenant B paging with tenant A\'s enrollment id as cursor returns none of A\'s rows', async () => {
      const a = await enrollmentOf(lead.unassigned);
      const r = await http('ownerB', 'GET', `/enrollments?cursor=${a.id}`);
      expect(r.status).toBe(200);
      expect(r.body.data.items.filter((i: any) => i.tenantId === tenantA)).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  describe('lead access inside one tenant', () => {
    it('a sales user only lists and counts its own leads', async () => {
      const l = await http('sales2A', 'GET', '/enrollments');
      expect(l.status).toBe(200);
      expect(l.body.data.items).toEqual([]);
      const o = await http('sales2A', 'GET', '/overview');
      expect(o.body.data.counts).toEqual({});
      expect(o.body.data.latestEvents).toEqual([]);

      const mine = await http('salesA', 'GET', '/enrollments');
      expect(mine.body.data.items.map((i: any) => i.leadId)).toEqual([lead.mine]);
    });

    it('a sales user cannot read or act on a colleague\'s enrolled lead', async () => {
      const other = await enrollmentOf(lead.mine);
      expect((await http('sales2A', 'GET', `/leads/${lead.mine}`)).status).toBe(404);
      for (const action of ['pause', 'stop', 'takeover', 'approve']) {
        expect((await http('sales2A', 'POST', `/enrollments/${other.id}/${action}`, {})).status).toBe(404);
      }
      expect((await enrollmentOf(lead.mine)).status).toBe('ACTIVE');
    });

    it('a user without sales_assistant.view is refused before anything runs', async () => {
      const a = actors.get(emp.sales2A.id)!;
      const saved = a.permissions;
      a.permissions = ['leads.view'];
      try {
        expect((await http('sales2A', 'GET', '/overview')).status).toBe(403);
        expect((await http('sales2A', 'POST', '/enrollments', { leadIds: [lead.theirs] })).status).toBe(403);
      } finally {
        a.permissions = saved;
      }
      expect(await enrollmentOf(lead.theirs)).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  describe('pause / resume / stop / take over', () => {
    it('pause then resume then stop; repeated or wrong-state actions are 400', async () => {
      const e = await enrollmentOf(lead.mine);
      expect((await http('salesA', 'POST', `/enrollments/${e.id}/resume`)).status).toBe(400);
      const p = await http('salesA', 'POST', `/enrollments/${e.id}/pause`);
      expect(p.status).toBe(200);
      expect(p.body.data.status).toBe('PAUSED');
      expect((await http('salesA', 'POST', `/enrollments/${e.id}/pause`)).status).toBe(400);
      const r = await http('salesA', 'POST', `/enrollments/${e.id}/resume`);
      expect(r.body.data.status).toBe('ACTIVE');
      const s = await http('salesA', 'POST', `/enrollments/${e.id}/stop`);
      expect(s.body.data).toMatchObject({ status: 'STOPPED', nextActionAt: null });
      expect((await http('salesA', 'POST', `/enrollments/${e.id}/stop`)).status).toBe(400);
      expect((await http('salesA', 'POST', `/enrollments/${e.id}/takeover`)).status).toBe(400);
      const types = (await prisma.aiRepEvent.findMany({ where: { enrollmentId: e.id }, select: { type: true } })).map((x: any) => x.type);
      expect(types).toEqual(expect.arrayContaining(['ENROLLED', 'PAUSED', 'RESUMED', 'STOPPED']));
    });

    it('a stopped lead can be enrolled again and starts from step 0', async () => {
      const r = await http('salesA', 'POST', '/enrollments', { leadIds: [lead.mine] });
      expect(r.body.data.results[0].enrolled).toBe(true);
      expect(await enrollmentOf(lead.mine)).toMatchObject({ status: 'ACTIVE', step: 0, outcome: null, endedAt: null });
    });

    it('take over sets outcome TAKEN_OVER', async () => {
      const e = await enrollmentOf(lead.mine);
      const t = await http('salesA', 'POST', `/enrollments/${e.id}/takeover`);
      expect(t.status).toBe(200);
      expect(t.body.data).toMatchObject({ status: 'STOPPED', outcome: 'TAKEN_OVER' });
    });

    it('an opted-out lead is never re-enrolled', async () => {
      const e = await enrollmentOf(lead.mine);
      await prisma.aiRepEnrollment.update({ where: { id: e.id }, data: { status: 'STOPPED', outcome: 'OPTED_OUT' } });
      const r = await http('salesA', 'POST', '/enrollments', { leadIds: [lead.mine] });
      expect(r.body.data.results[0]).toMatchObject({ enrolled: false, reason: 'Lead opted out of emails' });
      expect((await enrollmentOf(lead.mine)).status).toBe('STOPPED');
    });
  });

  // -------------------------------------------------------------------------
  describe('approve', () => {
    let enrollmentId = '';
    beforeAll(async () => {
      const row = await prisma.aiRepEnrollment.create({
        data: {
          tenantId: tenantA,
          leadId: lead.approve,
          status: 'PENDING_APPROVAL',
          ownerUserId: emp.salesA.userId,
          ownerEmployeeId: emp.salesA.id,
          pendingDraft: { subject: 'Hello', bodyText: 'A short intro', kind: 'STEP' },
        },
      });
      enrollmentId = row.id;
    });

    it('approve with nothing pending on a normal ACTIVE row is 400 and sends nothing', async () => {
      const e = await enrollmentOf(lead.race);
      const r = await http('ownerA', 'POST', `/enrollments/${e.id}/approve`, {});
      expect(r.status).toBe(400);
      expect(sendAsOwnerMock).not.toHaveBeenCalled();
    });

    it('while the feature is switched off, approve refuses to send and gives the lease back', async () => {
      const actual = jest.requireMock('../../src/modules/ai-rep/ai-rep.guard').__actualCheck;
      guardCheckMock.mockImplementation((...a: unknown[]) => actual(...a));
      await prisma.aiRepSettings.update({ where: { tenantId: tenantA }, data: { enabled: false } });
      try {
        const r = await http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, {});
        expect(r.status).toBe(400);
        expect(sendAsOwnerMock).not.toHaveBeenCalled();
        const row = await prisma.aiRepEnrollment.findUnique({ where: { id: enrollmentId } });
        expect(row).toMatchObject({ status: 'PENDING_APPROVAL', leaseUntil: null, step: 0 });
      } finally {
        await prisma.aiRepSettings.update({ where: { tenantId: tenantA }, data: { enabled: true } });
      }
    });

    it('a guard block (lead became do-not-contact) refuses to send', async () => {
      guardCheckMock.mockResolvedValue({ ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' });
      const r = await http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, {});
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/do not contact/);
      expect(sendAsOwnerMock).not.toHaveBeenCalled();
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: enrollmentId } })).leaseUntil).toBeNull();
    });

    it('a send failure keeps the draft and releases the lease so the user can retry', async () => {
      sendAsOwnerMock.mockRejectedValue(new Error('SMTP down'));
      const r = await http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, {});
      expect(r.status).toBe(500);
      const row = await prisma.aiRepEnrollment.findUnique({ where: { id: enrollmentId } });
      expect(row).toMatchObject({ status: 'PENDING_APPROVAL', leaseUntil: null, step: 0 });
      expect(row.pendingDraft).toMatchObject({ subject: 'Hello' });
    });

    it('a double click sends exactly one email', async () => {
      sendAsOwnerMock.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 300));
        return { id: 'email-once' };
      });
      const [a, b] = await Promise.all([
        http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, { subject: 'Edited subject' }),
        http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, { subject: 'Edited subject' }),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(sendAsOwnerMock).toHaveBeenCalledTimes(1);
      expect(sendAsOwnerMock.mock.calls[0][2]).toEqual({ subject: 'Edited subject', bodyText: 'A short intro' });

      const row = await prisma.aiRepEnrollment.findUnique({ where: { id: enrollmentId } });
      expect(row).toMatchObject({ status: 'ACTIVE', step: 1, pendingDraft: null, leaseUntil: null });
      expect(row.nextActionAt).not.toBeNull();
      const sent = await prisma.aiRepEvent.findMany({ where: { enrollmentId, type: 'EMAIL_SENT' } });
      expect(sent).toHaveLength(1);
      expect(sent[0].emailId).toBe('email-once');
      expect((await prisma.lead.findUnique({ where: { id: lead.approve } })).status).toBe('CONTACTED');
    });

    it('approving again after it was sent is a 400, not a second email', async () => {
      const r = await http('salesA', 'POST', `/enrollments/${enrollmentId}/approve`, {});
      expect(r.status).toBe(400);
      expect(sendAsOwnerMock).not.toHaveBeenCalled();
    });
  });

  // -------------------------------------------------------------------------
  describe('list paging and search', () => {
    it('paging with limit returns every row once', async () => {
      const all = await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA } });
      expect(all).toBeGreaterThanOrEqual(3);
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const q: string = `/enrollments?limit=1${cursor ? `&cursor=${cursor}` : ''}`;
        const r = await http('ownerA', 'GET', q);
        expect(r.status).toBe(200);
        seen.push(...r.body.data.items.map((x: any) => x.id));
        cursor = r.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(all);
    });

    it('rows show the lead name and "step of emailSteps"', async () => {
      const r = await http('ownerA', 'GET', `/enrollments?status=ACTIVE`);
      const row = r.body.data.items.find((x: any) => x.leadId === lead.approve);
      expect(row.lead).toMatchObject({ id: lead.approve, name: 'approve QA' });
      expect(row.step).toBe(1);
      expect(row.emailSteps).toBe(4);
    });

    it('search finds an enrolled lead even when many non-enrolled leads also match', async () => {
      // 600 leads match "bulkqa"; only the last one created is enrolled.
      await prisma.lead.createMany({
        data: Array.from({ length: 600 }, (_, i) => ({ tenantId: tenantA, firstName: `bulkqa${i}`, lastName: 'Filler' })),
      });
      const target = await makeLead('bulkqa-target', tenantA);
      const enrol = await http('ownerA', 'POST', '/enrollments', { leadIds: [target] });
      expect(enrol.body.data.results[0].enrolled).toBe(true);

      const r = await http('ownerA', 'GET', '/enrollments?q=bulkqa');
      expect(r.status).toBe(200);
      expect(r.body.data.items.map((x: any) => x.leadId)).toContain(target);
    }, 60_000);
  });
});
