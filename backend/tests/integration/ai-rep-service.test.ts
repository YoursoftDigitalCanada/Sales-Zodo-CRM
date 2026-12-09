import { randomUUID } from 'crypto';

/**
 * QA: AI Sales Rep, Phase 1 Task 9 (service, auto-assign), database-backed.
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database that
 * already has every migration applied, e.g.
 *   AI_REP_QA_DATABASE_URL='postgresql://<user>@localhost/zodo_airep_qa?host=/tmp' npx jest tests/integration/ai-rep-service.test.ts
 * Never point it at a shared or production database.
 *
 * The real service runs against real Postgres. Only the guard (mailbox / clock)
 * and the writer (real email) are replaced, so no email can leave this test.
 */

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url ? describe : describe.skip;
if (url) process.env.DATABASE_URL = url;

const guardCheck = jest.fn();
const sendAsOwner = jest.fn();

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.guard', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.guard');
  return { ...actual, check: (...a: unknown[]) => guardCheck(...a) };
});
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({ sendAsOwner: (...a: unknown[]) => sendAsOwner(...a) }));

const READY_KNOWLEDGE = {
  pitch: 'We help small firms win more work',
  callToAction: 'a 15 minute call',
  products: [{ name: 'CRM', description: 'Sales CRM' }],
};

describeDb('AI Sales Rep service against a real database (Task 9)', () => {
  // Loaded lazily so DATABASE_URL is set before the Prisma client is built.
  let prisma: any;
  let aiRepService: any;
  let eventBus: any;

  const tenantA = `qa-t9-a-${randomUUID()}`;
  const tenantB = `qa-t9-b-${randomUUID()}`;
  const tenantOff = `qa-t9-off-${randomUUID()}`;
  const ids = { userA: '', userA2: '', userB: '', empA: '', empA2: '', empB: '', roleA: '', roleB: '' };

  async function newLead(tenantId: string, over: Record<string, unknown> = {}) {
    return prisma.lead.create({
      data: {
        tenantId,
        firstName: 'QA',
        lastName: randomUUID().slice(0, 6),
        companyName: 'QA Co',
        email: `qa-${randomUUID().slice(0, 8)}@example-business.test`,
        assignedToId: ids.empA,
        ...over,
      },
    });
  }

  async function settingsOn(tenantId: string, over: Record<string, unknown> = {}) {
    await prisma.aiRepSettings.upsert({
      where: { tenantId },
      create: { tenantId, enabled: true, knowledge: READY_KNOWLEDGE, ...over },
      update: { enabled: true, knowledge: READY_KNOWLEDGE, paused: false, autoAssignNewLeads: false, ...over },
    });
  }

  beforeAll(async () => {
    ({ prisma } = require('../../src/config/database'));
    ({ aiRepService } = require('../../src/modules/ai-rep/ai-rep.service'));
    ({ eventBus } = require('../../src/common/events/event-bus'));

    for (const id of [tenantA, tenantB, tenantOff]) {
      await prisma.tenant.create({ data: { id, name: id, slug: id } });
    }
    const mkUser = async (tenantId: string) =>
      (await prisma.user.create({
        data: { tenantId, email: `qa-${randomUUID()}@example.test`, passwordHash: 'x', firstName: 'Q', lastName: 'A' },
      })).id;
    ids.roleA = (await prisma.role.create({ data: { tenantId: tenantA, name: 'Sales' } })).id;
    ids.roleB = (await prisma.role.create({ data: { tenantId: tenantB, name: 'Sales' } })).id;
    ids.userA = await mkUser(tenantA);
    ids.userA2 = await mkUser(tenantA);
    ids.userB = await mkUser(tenantB);
    ids.empA = (await prisma.employee.create({ data: { tenantId: tenantA, userId: ids.userA, roleId: ids.roleA } })).id;
    ids.empA2 = (await prisma.employee.create({ data: { tenantId: tenantA, userId: ids.userA2, roleId: ids.roleA } })).id;
    ids.empB = (await prisma.employee.create({ data: { tenantId: tenantB, userId: ids.userB, roleId: ids.roleB } })).id;

    aiRepService.initializeAutomation();
  });

  afterAll(async () => {
    if (!prisma) return;
    const tenants = [tenantA, tenantB, tenantOff];
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { in: tenants } } });
    const leads = await prisma.lead.findMany({ where: { tenantId: { in: tenants } }, select: { id: true } });
    await prisma.leadActivity.deleteMany({ where: { leadId: { in: leads.map((l: { id: string }) => l.id) } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: tenants } } });
    await prisma.employee.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.tenant.deleteMany({ where: { id: { in: tenants } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: [ids.userA, ids.userA2, ids.userB] } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  beforeEach(() => {
    guardCheck.mockReset();
    sendAsOwner.mockReset();
    guardCheck.mockResolvedValue({ ok: true });
    sendAsOwner.mockResolvedValue({ id: `mail-${randomUUID()}` });
  });

  describe('feature off by default', () => {
    it('enrol on a tenant that never touched the feature skips and enrols nothing', async () => {
      const lead = await newLead(tenantOff, { assignedToId: null });
      const r = await aiRepService.enroll(tenantOff, [lead.id], { userId: null, system: true });
      expect(r).toEqual([{ leadId: lead.id, enrolled: false, reason: expect.stringMatching(/switched off/i) }]);
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantOff } })).toBe(0);
      const s = await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantOff } });
      // getSettings may create the default row, but it must be OFF.
      if (s) expect(s.enabled).toBe(false);
    });

    it('auto-assign on lead.created does nothing and creates no settings row for an untouched tenant', async () => {
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: tenantOff } });
      const lead = await newLead(tenantOff, { assignedToId: null });
      await eventBus.dispatch('lead.created', { tenantId: tenantOff, leadId: lead.id, leadName: 'QA', ownerId: null, ownerUserId: null });
      expect(await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantOff } })).toBeNull();
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantOff } })).toBe(0);
    });
  });

  describe('enroll (real Postgres)', () => {
    beforeAll(async () => {
      await settingsOn(tenantA);
      await settingsOn(tenantB);
    });

    it('enrols a lead: ACTIVE, step 0, owner from assigned employee, ENROLLED event + timeline row', async () => {
      const lead = await newLead(tenantA, { assignedToId: ids.empA2 });
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
      expect(r.enrolled).toBe(true);
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: r.enrollmentId } });
      expect(e).toMatchObject({ tenantId: tenantA, leadId: lead.id, status: 'ACTIVE', step: 0, ownerUserId: ids.userA2, ownerEmployeeId: ids.empA2, enrolledByUserId: ids.userA });
      expect(e.pendingDraft).toBeNull();
      expect(await prisma.aiRepEvent.count({ where: { enrollmentId: e.id, type: 'ENROLLED' } })).toBe(1);
      expect(await prisma.leadActivity.count({ where: { leadId: lead.id, type: 'AI_REP' } })).toBe(1);
      expect(sendAsOwner).not.toHaveBeenCalled();
    });

    it('a lead of tenant A is "not found" when enrolled from tenant B (tenant isolation)', async () => {
      const lead = await newLead(tenantA);
      const [r] = await aiRepService.enroll(tenantB, [lead.id], { userId: ids.userB });
      expect(r).toMatchObject({ enrolled: false, reason: 'Lead not found' });
      expect(await prisma.aiRepEnrollment.count({ where: { leadId: lead.id } })).toBe(0);
    });

    it('non-admin access filter: a lead assigned to someone else is not found', async () => {
      const lead = await newLead(tenantA, { assignedToId: ids.empA2 });
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA, leadWhere: { assignedToId: ids.empA } });
      expect(r).toMatchObject({ enrolled: false, reason: 'Lead not found' });
    });

    it('skip reasons: no email, blank email, do not contact, every closed status', async () => {
      const noEmail = await newLead(tenantA, { email: null });
      const blank = await newLead(tenantA, { email: '   ' });
      const dnc = await newLead(tenantA, { doNotContact: true });
      const closed = [] as { id: string; status: string }[];
      for (const status of ['WON', 'LOST', 'DUPLICATE', 'UNQUALIFIED', 'OUT_OF_SERVICE_AREA']) {
        closed.push({ id: (await newLead(tenantA, { status })).id, status });
      }
      const r = await aiRepService.enroll(tenantA, [noEmail.id, blank.id, dnc.id, ...closed.map((c) => c.id)], { userId: ids.userA });
      const byId = new Map(r.map((x: any) => [x.leadId, x]));
      expect(byId.get(noEmail.id)).toMatchObject({ enrolled: false, reason: expect.stringMatching(/no email/i) });
      expect(byId.get(blank.id)).toMatchObject({ enrolled: false, reason: expect.stringMatching(/no email/i) });
      expect(byId.get(dnc.id)).toMatchObject({ enrolled: false, reason: expect.stringMatching(/do not contact/i) });
      for (const c of closed) expect(byId.get(c.id)).toMatchObject({ enrolled: false, reason: expect.stringContaining(c.status) });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: { in: r.map((x: any) => x.leadId) } } })).toBe(0);
    });

    it('auto-assign / automation with an unassigned lead skips with "Lead has no owner"', async () => {
      const lead = await newLead(tenantA, { assignedToId: null });
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: null, system: true });
      expect(r).toMatchObject({ enrolled: false, reason: 'Lead has no owner' });
    });

    it('an unassigned lead enrolled by a user gets that user (and their employee) as owner', async () => {
      const lead = await newLead(tenantA, { assignedToId: null });
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA2 });
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: r.enrollmentId } });
      expect(e).toMatchObject({ ownerUserId: ids.userA2, ownerEmployeeId: ids.empA2 });
    });

    it('duplicate ids in one request enrol the lead once', async () => {
      const lead = await newLead(tenantA);
      const r = await aiRepService.enroll(tenantA, [lead.id, lead.id, lead.id], { userId: ids.userA });
      expect(r).toHaveLength(1);
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.id } })).toBe(1);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantA, leadId: lead.id, type: 'ENROLLED' } })).toBe(1);
    });

    it('concurrent enrols of the same lead create exactly one enrollment and one ENROLLED event', async () => {
      const lead = await newLead(tenantA);
      const results = await Promise.all(
        Array.from({ length: 6 }, () => aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA })),
      );
      const flat = results.flat();
      expect(flat.filter((x: any) => x.enrolled)).toHaveLength(1);
      for (const x of flat.filter((y: any) => !y.enrolled)) expect(x.reason).toBe('Already enrolled');
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.id } })).toBe(1);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantA, leadId: lead.id, type: 'ENROLLED' } })).toBe(1);
    });

    it('concurrent re-enrols of a STOPPED lead reset it exactly once', async () => {
      const lead = await newLead(tenantA);
      const [first] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
      await aiRepService.stop(tenantA, first.enrollmentId, { userId: ids.userA });
      const results = (await Promise.all(
        Array.from({ length: 5 }, () => aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA })),
      )).flat();
      expect(results.filter((x: any) => x.enrolled)).toHaveLength(1);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantA, leadId: lead.id, type: 'ENROLLED' } })).toBe(2);
    });

    it('re-enrol of a STOPPED lead resets the same row (step 0, new startedAt, cleared outcome/draft)', async () => {
      const lead = await newLead(tenantA);
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
      const old = new Date(Date.now() - 10 * 86400_000);
      await prisma.aiRepEnrollment.update({
        where: { id: r.enrollmentId },
        data: { status: 'STOPPED', step: 3, outcome: 'NOT_INTERESTED', startedAt: old, endedAt: new Date(), pendingDraft: { subject: 's', bodyText: 'b' }, product: 'CRM' },
      });
      const [again] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
      expect(again).toMatchObject({ enrolled: true, enrollmentId: r.enrollmentId });
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: r.enrollmentId } });
      expect(e).toMatchObject({ status: 'ACTIVE', step: 0, outcome: null, endedAt: null, product: null, pendingDraft: null });
      expect(e.startedAt.getTime()).toBeGreaterThan(old.getTime());
    });

    it('re-enrol of a COMPLETED lead works; OPTED_OUT never re-enrols', async () => {
      const a = await newLead(tenantA);
      const b = await newLead(tenantA);
      const [ra] = await aiRepService.enroll(tenantA, [a.id], { userId: ids.userA });
      const [rb] = await aiRepService.enroll(tenantA, [b.id], { userId: ids.userA });
      await prisma.aiRepEnrollment.update({ where: { id: ra.enrollmentId }, data: { status: 'COMPLETED', outcome: 'NO_RESPONSE' } });
      await prisma.aiRepEnrollment.update({ where: { id: rb.enrollmentId }, data: { status: 'STOPPED', outcome: 'OPTED_OUT' } });
      const r = await aiRepService.enroll(tenantA, [a.id, b.id], { userId: ids.userA });
      expect(r.find((x: any) => x.leadId === a.id)).toMatchObject({ enrolled: true });
      expect(r.find((x: any) => x.leadId === b.id)).toMatchObject({ enrolled: false, reason: expect.stringMatching(/opted out/i) });
    });

    it('every open status blocks a re-enrol', async () => {
      for (const status of ['PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'WAITING_HUMAN']) {
        const lead = await newLead(tenantA);
        const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
        await prisma.aiRepEnrollment.update({ where: { id: r.enrollmentId }, data: { status } });
        const [again] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
        expect(again).toMatchObject({ enrolled: false, reason: 'Already enrolled' });
      }
    });

    it('knowledge not ready skips everything', async () => {
      await prisma.aiRepSettings.update({ where: { tenantId: tenantB }, data: { knowledge: {} } });
      const lead = await newLead(tenantB, { assignedToId: ids.empB });
      const [r] = await aiRepService.enroll(tenantB, [lead.id], { userId: ids.userB });
      expect(r).toMatchObject({ enrolled: false, reason: expect.stringMatching(/knowledge/i) });
      await settingsOn(tenantB);
    });

    it('200 leads are accepted, 201 are refused', async () => {
      await expect(aiRepService.enroll(tenantA, Array.from({ length: 201 }, () => randomUUID()), { userId: ids.userA })).rejects.toThrow(/at most 200/);
      const r = await aiRepService.enroll(tenantA, Array.from({ length: 200 }, () => randomUUID()), { userId: ids.userA });
      expect(r).toHaveLength(200);
      expect(r.every((x: any) => x.reason === 'Lead not found')).toBe(true);
    });
  });

  describe('actions and reads (real Postgres)', () => {
    beforeAll(async () => {
      await settingsOn(tenantA);
      await settingsOn(tenantB);
    });

    async function enrolled(over: Record<string, unknown> = {}, leadOver: Record<string, unknown> = {}) {
      const lead = await newLead(tenantA, leadOver);
      const [r] = await aiRepService.enroll(tenantA, [lead.id], { userId: ids.userA });
      if (Object.keys(over).length) await prisma.aiRepEnrollment.update({ where: { id: r.enrollmentId }, data: over });
      return { lead, id: r.enrollmentId as string };
    }

    it('tenant B cannot pause / resume / stop / take over / approve / read tenant A enrollments', async () => {
      const { lead, id } = await enrolled();
      const b = { userId: ids.userB };
      await expect(aiRepService.pause(tenantB, id, b)).rejects.toThrow(/not found/i);
      await expect(aiRepService.stop(tenantB, id, b)).rejects.toThrow(/not found/i);
      await expect(aiRepService.takeover(tenantB, id, b)).rejects.toThrow(/not found/i);
      await expect(aiRepService.resume(tenantB, id, b)).rejects.toThrow(/not found/i);
      await expect(aiRepService.approve(tenantB, id, undefined, b)).rejects.toThrow(/not found/i);
      await expect(aiRepService.forLead(tenantB, lead.id, b)).rejects.toThrow(/not found/i);
      const list = await aiRepService.list(tenantB, {}, b);
      expect(list.items.find((x: any) => x.id === id)).toBeUndefined();
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id } });
      expect(e.status).toBe('ACTIVE');
    });

    it('approve sends once even when clicked twice at the same time', async () => {
      const { id } = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'Hello', bodyText: 'Body', kind: 'STEP' } });
      sendAsOwner.mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 150));
        return { id: `mail-${randomUUID()}` };
      });
      const results = await Promise.allSettled([
        aiRepService.approve(tenantA, id, undefined, { userId: ids.userA }),
        aiRepService.approve(tenantA, id, undefined, { userId: ids.userA }),
        aiRepService.approve(tenantA, id, undefined, { userId: ids.userA }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(sendAsOwner).toHaveBeenCalledTimes(1);
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id } });
      expect(e).toMatchObject({ status: 'ACTIVE', step: 1, pendingDraft: null, leaseUntil: null });
      expect(await prisma.aiRepEvent.count({ where: { enrollmentId: id, type: 'EMAIL_SENT' } })).toBe(1);
    });

    it('approve: a failed send leaves the draft and frees the lease so the user can retry', async () => {
      const { id } = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'Hello', bodyText: 'Body', kind: 'STEP' } });
      sendAsOwner.mockRejectedValueOnce(new Error('SMTP down'));
      await expect(aiRepService.approve(tenantA, id, undefined, { userId: ids.userA })).rejects.toThrow(/SMTP/);
      let e = await prisma.aiRepEnrollment.findUnique({ where: { id } });
      expect(e).toMatchObject({ status: 'PENDING_APPROVAL', step: 0, leaseUntil: null });
      expect(e.pendingDraft).toMatchObject({ subject: 'Hello' });
      await aiRepService.approve(tenantA, id, undefined, { userId: ids.userA });
      e = await prisma.aiRepEnrollment.findUnique({ where: { id } });
      expect(e).toMatchObject({ status: 'ACTIVE', step: 1 });
    });

    it('approve: the lead moves NEW -> CONTACTED; a QUALIFIED lead keeps its status', async () => {
      const a = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'STEP' } });
      const b = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'STEP' } }, { status: 'QUALIFIED' });
      await aiRepService.approve(tenantA, a.id, undefined, { userId: ids.userA });
      await aiRepService.approve(tenantA, b.id, undefined, { userId: ids.userA });
      expect((await prisma.lead.findUnique({ where: { id: a.lead.id } })).status).toBe('CONTACTED');
      expect((await prisma.lead.findUnique({ where: { id: b.lead.id } })).status).toBe('QUALIFIED');
    });

    it('approve: guard STOP block (do not contact) refuses and sends nothing', async () => {
      const { id } = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'STEP' } });
      guardCheck.mockResolvedValueOnce({ ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' });
      await expect(aiRepService.approve(tenantA, id, undefined, { userId: ids.userA })).rejects.toThrow(/do not contact/i);
      expect(sendAsOwner).not.toHaveBeenCalled();
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id } })).leaseUntil).toBeNull();
    });

    it('stop and take over end the enrollment, clear the draft and nextActionAt', async () => {
      const a = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'STEP' } });
      await aiRepService.takeover(tenantA, a.id, { userId: ids.userA });
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id: a.id } });
      expect(e).toMatchObject({ status: 'STOPPED', outcome: 'TAKEN_OVER', pendingDraft: null, nextActionAt: null });
      expect(e.endedAt).not.toBeNull();
      await expect(aiRepService.stop(tenantA, a.id, { userId: ids.userA })).rejects.toThrow(/already finished/i);
    });

    it('pause then resume of a lead handed to a person (no draft, no outcome) keeps it with the person', async () => {
      // Engine hand-over for wrong_person / other / unanswerable question: WAITING_HUMAN, no draft, no outcome.
      const { id } = await enrolled({ status: 'WAITING_HUMAN', step: 1, nextActionAt: new Date(Date.now() - 86400_000) });
      await aiRepService.pause(tenantA, id, { userId: ids.userA });
      await aiRepService.resume(tenantA, id, { userId: ids.userA });
      const e = await prisma.aiRepEnrollment.findUnique({ where: { id } });
      // Expected: still WAITING_HUMAN so the AI does not email a lead a person must handle.
      expect(e.status).toBe('WAITING_HUMAN');
    });

    it('round 2: a hand-over survives repeated pause/resume cycles and its nextActionAt is not pulled to now', async () => {
      const past = new Date(Date.now() - 86400_000);
      const { id } = await enrolled({ status: 'WAITING_HUMAN', step: 1, nextActionAt: past });
      for (let i = 0; i < 3; i += 1) {
        await aiRepService.pause(tenantA, id, { userId: ids.userA });
        const p = await prisma.aiRepEnrollment.findUnique({ where: { id } });
        expect(p.status).toBe('PAUSED');
        await aiRepService.resume(tenantA, id, { userId: ids.userA });
        const r = await prisma.aiRepEnrollment.findUnique({ where: { id } });
        expect(r.status).toBe('WAITING_HUMAN');
        expect(r.stopReason).toBeNull();
        expect(r.nextActionAt.getTime()).toBe(past.getTime());
      }
      const paused = await prisma.aiRepEvent.findMany({ where: { tenantId: tenantA, enrollmentId: id, type: 'PAUSED' } });
      expect(paused).toHaveLength(3);
      for (const ev of paused) expect(ev.metadata).toMatchObject({ fromStatus: 'WAITING_HUMAN' });
    });

    it('round 2: an ACTIVE lead and an engine-paused lead still resume to ACTIVE', async () => {
      const a = await enrolled({ status: 'ACTIVE', step: 1 });
      await aiRepService.pause(tenantA, a.id, { userId: ids.userA });
      await aiRepService.resume(tenantA, a.id, { userId: ids.userA });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.id } })).status).toBe('ACTIVE');

      // Engine pauses (guard PAUSE block, repeated errors) come from ACTIVE.
      const b = await enrolled({ status: 'PAUSED', step: 1, stopReason: 'Paused after 3 errors in a row' });
      await aiRepService.resume(tenantA, b.id, { userId: ids.userA });
      const rb = await prisma.aiRepEnrollment.findUnique({ where: { id: b.id } });
      expect(rb).toMatchObject({ status: 'ACTIVE', stopReason: null, failureCount: 0 });
    });

    it('round 2: a PENDING_APPROVAL lead with a STEP draft resumes to PENDING_APPROVAL', async () => {
      const { id } = await enrolled({ status: 'PENDING_APPROVAL', pendingDraft: { kind: 'STEP', subject: 'Hi', bodyText: 'Body' } });
      await aiRepService.pause(tenantA, id, { userId: ids.userA });
      await aiRepService.resume(tenantA, id, { userId: ids.userA });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id } })).status).toBe('PENDING_APPROVAL');
    });

    it('round 2: pausing twice is refused and leaves the hand-over marker intact', async () => {
      const { id } = await enrolled({ status: 'WAITING_HUMAN', step: 1 });
      await aiRepService.pause(tenantA, id, { userId: ids.userA });
      await expect(aiRepService.pause(tenantA, id, { userId: ids.userA })).rejects.toThrow(/can be paused/i);
      await aiRepService.resume(tenantA, id, { userId: ids.userA });
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id } })).status).toBe('WAITING_HUMAN');
    });

    it('list: q search, status filter, limit clamp and cursor paging return each row once', async () => {
      const tag = `zq${randomUUID().slice(0, 6)}`;
      const created: string[] = [];
      for (let i = 0; i < 5; i += 1) created.push((await enrolled({}, { companyName: `${tag} ${i}` })).id);
      const seen: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await aiRepService.list(tenantA, { q: tag, limit: 2, cursor }, { userId: ids.userA });
        seen.push(...page.items.map((x: any) => x.id));
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(seen.sort()).toEqual([...created].sort());
      const none = await aiRepService.list(tenantA, { q: 'no-such-lead-zzzz' }, { userId: ids.userA });
      expect(none.items).toEqual([]);
      const big = await aiRepService.list(tenantA, { limit: 100000 }, { userId: ids.userA });
      expect(big.items.length).toBeLessThanOrEqual(100);
      const paused = await aiRepService.list(tenantA, { status: 'PAUSED', q: tag }, { userId: ids.userA });
      expect(paused.items).toEqual([]);
    });

    it('list and overview for a non-admin only include leads they can access', async () => {
      const mine = await enrolled({}, { assignedToId: ids.empA });
      const other = await enrolled({}, { assignedToId: ids.empA2 });
      const actor = { userId: ids.userA, leadWhere: { assignedToId: ids.empA } };
      const list = await aiRepService.list(tenantA, { limit: 100 }, actor);
      const listed = list.items.map((x: any) => x.id);
      expect(listed).toContain(mine.id);
      expect(listed).not.toContain(other.id);
      const o = await aiRepService.overview(tenantA, actor);
      expect(o.latestEvents.every((ev: any) => ev.leadId !== other.lead.id)).toBe(true);
      await expect(aiRepService.forLead(tenantA, other.lead.id, actor)).rejects.toThrow(/not found/i);
      await expect(aiRepService.pause(tenantA, other.id, actor)).rejects.toThrow(/not found/i);
    });

    it('pauseAll / resumeAll flip only this tenant', async () => {
      await aiRepService.pauseAll(tenantA, ids.userA);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).paused).toBe(true);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantB } })).paused).toBe(false);
      await aiRepService.resumeAll(tenantA, ids.userA);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } })).paused).toBe(false);
    });
  });

  describe('automation action assign_ai_sales_rep (real sales automation + Postgres)', () => {
    let salesAutomationService: any;
    const rules: string[] = [];
    beforeAll(() => {
      ({ salesAutomationService } = require('../../src/modules/automation/sales-automation.service'));
    });
    afterAll(async () => {
      await prisma.salesAutomationRule.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } }).catch(() => undefined);
      await prisma.salesAutomationRun.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } }).catch(() => undefined);
    });
    async function rule(tenantId: string, triggerType: string) {
      const r = await prisma.salesAutomationRule.create({
        data: { tenantId, name: `QA ${triggerType} ai rep`, triggerType, actions: ['assign_ai_sales_rep'], isActive: true },
      });
      rules.push(r.id);
      return r;
    }

    it('lead.qualified rule with assign_ai_sales_rep enrols the lead when the feature is on', async () => {
      await settingsOn(tenantA);
      await rule(tenantA, 'lead.qualified');
      const lead = await newLead(tenantA, { status: 'QUALIFIED' });
      await salesAutomationService.executeTrigger('lead.qualified', 'Lead', lead.id, { tenantId: tenantA, leadId: lead.id, leadName: 'QA' });
      const e = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tenantA, leadId: lead.id } });
      expect(e).toMatchObject({ status: 'ACTIVE', ownerUserId: ids.userA, enrolledByUserId: null });
    });

    it('no default rule contains assign_ai_sales_rep', async () => {
      const defaults = await prisma.salesAutomationRule.findMany({ where: { tenantId: tenantA, id: { notIn: rules } } });
      for (const r of defaults) expect(JSON.stringify(r.actions)).not.toContain('assign_ai_sales_rep');
    });

    it('a lead.stale skip while the feature is off does not block enrolment once it is switched on', async () => {
      await rule(tenantB, 'lead.stale');
      await settingsOn(tenantB, { enabled: false });
      const lead = await newLead(tenantB, { assignedToId: ids.empB, status: 'CONTACTED' });
      await salesAutomationService.executeTrigger('lead.stale', 'Lead', lead.id, { tenantId: tenantB, leadId: lead.id, leadName: 'QA' });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantB, leadId: lead.id } })).toBe(0);

      await settingsOn(tenantB);
      await salesAutomationService.executeTrigger('lead.stale', 'Lead', lead.id, { tenantId: tenantB, leadId: lead.id, leadName: 'QA' });
      // Expected: the lead is enrolled now. The orchestrator's idempotency key
      // (tenant:lead.stale:Lead:<id>:assign-ai-sales-rep) was marked COMPLETED by the skip.
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantB, leadId: lead.id } })).toBe(1);
    });

    it('round 2: a lead whose AI sequence COMPLETED is re-enrolled by the same trigger again', async () => {
      await rule(tenantA, 'lead.contacted');
      await settingsOn(tenantA);
      const lead = await newLead(tenantA, { status: 'CONTACTED' });
      const fire = () =>
        salesAutomationService.executeTrigger('lead.contacted', 'Lead', lead.id, { tenantId: tenantA, leadId: lead.id, leadName: 'QA' });
      await fire();
      const first = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tenantA, leadId: lead.id } });
      expect(first).toMatchObject({ status: 'ACTIVE' });
      await prisma.aiRepEnrollment.update({ where: { id: first.id }, data: { status: 'COMPLETED', step: 3, endedAt: new Date(), outcome: 'NO_RESPONSE' } });
      await fire();
      const again = await prisma.aiRepEnrollment.findUnique({ where: { id: first.id } });
      expect(again).toMatchObject({ status: 'ACTIVE', step: 0, outcome: null });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.id } })).toBe(1);
    });

    it('round 2: repeated and concurrent triggers on an open enrollment enrol once and log one ENROLLED event', async () => {
      await rule(tenantA, 'lead.stale');
      await settingsOn(tenantA);
      const lead = await newLead(tenantA, { status: 'CONTACTED' });
      const fire = () =>
        salesAutomationService.executeTrigger('lead.stale', 'Lead', lead.id, { tenantId: tenantA, leadId: lead.id, leadName: 'QA' });
      await Promise.all([fire(), fire(), fire(), fire()]);
      await fire();
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.id } })).toBe(1);
      const e = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tenantA, leadId: lead.id } });
      expect(e).toMatchObject({ status: 'ACTIVE', step: 0 });
      expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantA, enrollmentId: e.id, type: 'ENROLLED' } })).toBe(1);
    });

    it('round 2: a do-not-contact lead is never enrolled by the automation, even on repeated triggers', async () => {
      await settingsOn(tenantA);
      const lead = await newLead(tenantA, { status: 'CONTACTED', doNotContact: true });
      for (let i = 0; i < 2; i += 1) {
        await salesAutomationService.executeTrigger('lead.stale', 'Lead', lead.id, { tenantId: tenantA, leadId: lead.id, leadName: 'QA' });
      }
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: lead.id } })).toBe(0);
    });

    it('round 2: a trigger naming tenant B for a tenant A lead enrols nothing in either tenant', async () => {
      await settingsOn(tenantA);
      await settingsOn(tenantB);
      const lead = await newLead(tenantA, { status: 'CONTACTED' });
      await salesAutomationService.executeTrigger('lead.stale', 'Lead', lead.id, { tenantId: tenantB, leadId: lead.id, leadName: 'QA' });
      expect(await prisma.aiRepEnrollment.count({ where: { leadId: lead.id } })).toBe(0);
    });
  });

  describe('auto-assign (real event bus + Postgres)', () => {
    it('enrols a new lead only when enabled AND autoAssignNewLeads', async () => {
      await settingsOn(tenantA, { autoAssignNewLeads: false });
      const a = await newLead(tenantA);
      await eventBus.dispatch('lead.created', { tenantId: tenantA, leadId: a.id, leadName: 'QA', ownerId: ids.empA, ownerUserId: ids.userA });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: a.id } })).toBe(0);

      await settingsOn(tenantA, { autoAssignNewLeads: true });
      const b = await newLead(tenantA);
      await eventBus.dispatch('lead.created', { tenantId: tenantA, leadId: b.id, leadName: 'QA', ownerId: ids.empA, ownerUserId: ids.userA });
      const e = await prisma.aiRepEnrollment.findFirst({ where: { tenantId: tenantA, leadId: b.id } });
      expect(e).toMatchObject({ status: 'ACTIVE', ownerUserId: ids.userA, enrolledByUserId: null });

      // Delivered twice (outbox retry): still one enrollment.
      await eventBus.dispatch('lead.created', { tenantId: tenantA, leadId: b.id, leadName: 'QA', ownerId: ids.empA, ownerUserId: ids.userA });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: b.id } })).toBe(1);

      // Unassigned lead: skipped, no throw.
      const c = await newLead(tenantA, { assignedToId: null });
      await expect(
        eventBus.dispatch('lead.created', { tenantId: tenantA, leadId: c.id, leadName: 'QA', ownerId: null, ownerUserId: null }),
      ).resolves.toBeUndefined();
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: c.id } })).toBe(0);

      // Enabled but switched off again: nothing.
      await prisma.aiRepSettings.update({ where: { tenantId: tenantA }, data: { enabled: false } });
      const d = await newLead(tenantA);
      await eventBus.dispatch('lead.created', { tenantId: tenantA, leadId: d.id, leadName: 'QA', ownerId: ids.empA, ownerUserId: ids.userA });
      expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantA, leadId: d.id } })).toBe(0);
      await settingsOn(tenantA);
    });

    it('an event naming tenant B with a tenant A lead enrols nothing', async () => {
      await settingsOn(tenantB, { autoAssignNewLeads: true });
      const a = await newLead(tenantA);
      await eventBus.dispatch('lead.created', { tenantId: tenantB, leadId: a.id, leadName: 'QA', ownerId: ids.empA, ownerUserId: ids.userA });
      expect(await prisma.aiRepEnrollment.count({ where: { leadId: a.id } })).toBe(0);
      await settingsOn(tenantB);
    });
  });
});
