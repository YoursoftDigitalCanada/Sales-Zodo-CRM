import { randomUUID } from 'crypto';

/**
 * QA: AI Sales Rep, Phase 1 Task 8 (worker), database-backed.
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database that
 * already has every migration applied, e.g.
 *   AI_REP_QA_DATABASE_URL='postgresql://<user>@localhost/zodo_airep_qa?host=/tmp' npx jest tests/integration/ai-rep-worker-db.test.ts
 * The engine is mocked (it only records the call and releases the lease, like
 * the real engine's save()); the worker's own queries hit real PostgreSQL.
 */

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

// eslint-disable-next-line @typescript-eslint/no-var-requires
jest.mock('../../src/config/database', () => {
  const { PrismaClient } = jest.requireActual('@prisma/client');
  const u = process.env.AI_REP_QA_DATABASE_URL;
  return { prisma: u ? new PrismaClient({ datasources: { db: { url: u } } }) : {} };
});

const processed: string[] = [];
let engineDelayMs = 0;
jest.mock('../../src/modules/ai-rep/ai-rep.engine', () => ({
  processEnrollment: async (id: string) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { prisma } = require('../../src/config/database');
    processed.push(id);
    if (engineDelayMs) await new Promise((r) => setTimeout(r, engineDelayMs));
    await prisma.aiRepEnrollment.updateMany({ where: { id }, data: { leaseUntil: null } });
    return { outcome: 'sent' };
  },
}));

import { prisma } from '../../src/config/database';
import { runTick } from '../../src/modules/ai-rep/ai-rep.worker';

const MIN = 60_000;

describeDb('AI Sales Rep worker against a real database (Task 8)', () => {
  const tenantA = `qa-airep-w-a-${randomUUID()}`;
  const tenantB = `qa-airep-w-b-${randomUUID()}`;
  const db = prisma as any;

  async function enroll(tenantId: string, data: Record<string, unknown>, updatedAt?: Date): Promise<string> {
    const lead = await db.lead.create({ data: { tenantId, firstName: 'QA', lastName: randomUUID().slice(0, 8) } });
    const row = await db.aiRepEnrollment.create({
      data: { tenantId, leadId: lead.id, ownerUserId: 'qa-owner', ...data },
    });
    if (updatedAt) {
      // @updatedAt cannot be set through Prisma; write it directly (columns are UTC timestamp without time zone).
      await db.$executeRawUnsafe('UPDATE "AiRepEnrollment" SET "updatedAt" = ($1::timestamptz AT TIME ZONE \'UTC\') WHERE id = $2',
        updatedAt.toISOString(),
        row.id,);
    }
    return row.id;
  }

  async function wipe() {
    await db.aiRepEnrollment.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await db.lead.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
  }

  beforeAll(async () => {
    const others = await db.aiRepEnrollment.count({ where: { tenantId: { notIn: [tenantA, tenantB] } } });
    if (others > 0) throw new Error(`throwaway DB already has ${others} AiRepEnrollment rows; clean it first`);
    for (const id of [tenantA, tenantB]) {
      await db.tenant.create({ data: { id, name: id, slug: id } });
    }
  });

  beforeEach(async () => {
    processed.length = 0;
    engineDelayMs = 0;
    await wipe();
  });

  afterAll(async () => {
    if (!url) return;
    await wipe();
    await db.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await db.$disconnect();
  });

  it('picks exactly the right rows', async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 10 * MIN);
    const past = new Date(now.getTime() - MIN);
    const future = new Date(now.getTime() + 60 * MIN);

    const dueActive = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: past });
    const notDueFresh = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: future });
    const notDueOld = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: future }, old);
    const pausedFresh = await enroll(tenantA, { status: 'PAUSED', nextActionAt: past });
    const pausedOld = await enroll(tenantA, { status: 'PAUSED' }, old);
    const pendingFreshPastDue = await enroll(tenantA, { status: 'PENDING_APPROVAL', nextActionAt: past });
    const waitingOld = await enroll(tenantB, { status: 'WAITING_HUMAN' }, old);
    const completedOld = await enroll(tenantA, { status: 'COMPLETED', nextActionAt: past }, old);
    const stoppedOld = await enroll(tenantB, { status: 'STOPPED', nextActionAt: past }, old);
    const leasedDue = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: past, leaseUntil: future }, old);
    const expiredLeaseDue = await enroll(tenantB, { status: 'ACTIVE', nextActionAt: past, leaseUntil: past });

    await runTick(now);

    expect(new Set(processed)).toEqual(new Set([dueActive, notDueOld, pausedOld, waitingOld, expiredLeaseDue]));
    for (const id of [notDueFresh, pausedFresh, pendingFreshPastDue, completedOld, stoppedOld, leasedDue]) {
      expect(processed).not.toContain(id);
    }
  });

  it('takes at most 10 per tick, oldest updatedAt first', async () => {
    const now = new Date();
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      ids.push(await enroll(tenantA, { status: 'ACTIVE', nextActionAt: new Date(now.getTime() - MIN) }, new Date(now.getTime() - (60 - i) * MIN)));
    }
    expect(await runTick(now)).toBe(10);
    expect(processed).toEqual(ids.slice(0, 10));
  });

  it('bumps updatedAt on every processed row, so a reply-check row is not re-picked for 5 minutes', async () => {
    const now = new Date();
    const id = await enroll(tenantA, { status: 'PAUSED' }, new Date(now.getTime() - 10 * MIN));
    await runTick(now);
    const row = await db.aiRepEnrollment.findUnique({ where: { id } });
    expect(row.updatedAt.getTime()).toBeGreaterThanOrEqual(now.getTime() - 1000);
    processed.length = 0;
    await runTick(new Date(now.getTime() + 2 * MIN));
    expect(processed).toEqual([]);
    await runTick(new Date(Date.now() + 6 * MIN));
    expect(processed).toEqual([id]);
  });

  it('a row leased by the worker is not processed by a second, independent worker process', async () => {
    const now = new Date();
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      ids.push(await enroll(i % 2 ? tenantA : tenantB, { status: 'ACTIVE', nextActionAt: new Date(now.getTime() - MIN) }));
    }
    engineDelayMs = 30;
    let otherRunTick: typeof runTick = runTick;
    jest.isolateModules(() => {
      // A second copy of the worker module: its own "running" flag, like another Node process.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      otherRunTick = require('../../src/modules/ai-rep/ai-rep.worker').runTick;
    });
    expect(otherRunTick).not.toBe(runTick);
    const [a, b] = await Promise.all([runTick(now), otherRunTick(now)]);
    expect(a + b).toBe(6);
    expect(processed.slice().sort()).toEqual(ids.slice().sort());
    expect(new Set(processed).size).toBe(processed.length);
  });

  it('round 2: a stale candidate list (read before another worker handled the row) cannot re-claim it', async () => {
    const now = new Date();
    const id = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: new Date(now.getTime() - MIN) }, new Date(now.getTime() - 10 * MIN));
    const stale = await db.aiRepEnrollment.findMany({ where: { id }, select: { id: true, tenantId: true, updatedAt: true } });
    expect(await runTick(now)).toBe(1); // handled and lease released by the mocked engine
    processed.length = 0;
    const spy = jest.spyOn(db.aiRepEnrollment, 'findMany').mockResolvedValueOnce(stale as any);
    try {
      expect(await runTick(now)).toBe(0);
    } finally {
      spy.mockRestore();
    }
    expect(processed).toEqual([]);
  });

  it('round 2: the updatedAt equality claim matches real TIMESTAMP(3) values (fresh row is claimed)', async () => {
    const now = new Date();
    const id = await enroll(tenantB, { status: 'ACTIVE', nextActionAt: new Date(now.getTime() - MIN) });
    expect(await runTick(now)).toBe(1);
    expect(processed).toEqual([id]);
  });

  it('claims write a lease 5 minutes ahead in the database', async () => {
    const now = new Date();
    const id = await enroll(tenantA, { status: 'ACTIVE', nextActionAt: new Date(now.getTime() - MIN) });
    let seenLease: Date | null = null;
    engineDelayMs = 0;
    const spy = jest.spyOn(db.aiRepEnrollment, 'updateMany');
    await runTick(now);
    const claim = spy.mock.calls.find((c: any) => c[0].data.leaseUntil instanceof Date) as any;
    seenLease = claim ? claim[0].data.leaseUntil : null;
    spy.mockRestore();
    expect(seenLease).not.toBeNull();
    expect((seenLease as Date).getTime()).toBe(now.getTime() + 5 * MIN);
    expect(processed).toEqual([id]);
  });
});
