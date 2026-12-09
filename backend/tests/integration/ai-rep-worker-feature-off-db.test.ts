import { randomUUID } from 'crypto';

/**
 * QA: AI Sales Rep, Phase 1 Task 8 (worker) with the REAL engine, feature off.
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database with every
 * migration applied. Sending, OpenAI and Redis are mocked so nothing leaves the machine.
 */

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

jest.mock('../../src/config/database', () => {
  const { PrismaClient } = jest.requireActual('@prisma/client');
  const u = process.env.AI_REP_QA_DATABASE_URL;
  return { prisma: u ? new PrismaClient({ datasources: { db: { url: u } } }) : {} };
});
jest.mock('../../src/config/redis', () => ({
  redis: { get: jest.fn(), set: jest.fn(), incr: jest.fn(), expire: jest.fn(), del: jest.fn() },
  default: {},
}));
const mockSend = jest.fn();
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  chooseProduct: (...a: unknown[]) => mockSend('chooseProduct', ...a),
  writeStepEmail: (...a: unknown[]) => mockSend('writeStepEmail', ...a),
  sendAsOwner: (...a: unknown[]) => mockSend('sendAsOwner', ...a),
}));

import { prisma } from '../../src/config/database';
import { runTick } from '../../src/modules/ai-rep/ai-rep.worker';

describeDb('AI Sales Rep worker + real engine, feature OFF by default (Task 8)', () => {
  const tenant = `qa-airep-off-${randomUUID()}`;
  const db = prisma as any;

  beforeAll(async () => {
    await db.tenant.create({ data: { id: tenant, name: tenant, slug: tenant } });
  });

  afterAll(async () => {
    if (!url) return;
    await db.aiRepEvent.deleteMany({ where: { tenantId: tenant } });
    await db.aiRepEnrollment.deleteMany({ where: { tenantId: tenant } });
    await db.leadActivity.deleteMany({ where: { lead: { tenantId: tenant } } }).catch(() => undefined);
    await db.lead.deleteMany({ where: { tenantId: tenant } });
    await db.aiRepSettings.deleteMany({ where: { tenantId: tenant } });
    await db.tenant.deleteMany({ where: { id: tenant } });
    await db.$disconnect();
  });

  it('a due enrollment in a tenant with no settings row is not acted on, and its lease is released', async () => {
    const lead = await db.lead.create({ data: { tenantId: tenant, firstName: 'Off', lastName: 'QA', email: 'off-qa@example.test' } });
    const before = await db.aiRepEnrollment.create({
      data: { tenantId: tenant, leadId: lead.id, ownerUserId: 'qa-owner', status: 'ACTIVE', nextActionAt: new Date(Date.now() - 60_000) },
    });
    const now = new Date();
    await runTick(now);
    const after = await db.aiRepEnrollment.findUnique({ where: { id: before.id } });
    expect(mockSend).not.toHaveBeenCalled();
    expect(after.status).toBe('ACTIVE');
    expect(after.step).toBe(0);
    expect(after.leaseUntil).toBeNull();
    expect(after.nextActionAt.getTime()).toBe(before.nextActionAt.getTime());
    expect(await db.aiRepEvent.count({ where: { tenantId: tenant } })).toBe(0);
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it('a do-not-contact lead in a tenant with the feature off is not acted on either', async () => {
    const lead = await db.lead.create({ data: { tenantId: tenant, firstName: 'Dnc', lastName: 'QA', email: 'dnc-qa@example.test', doNotContact: true } });
    const e = await db.aiRepEnrollment.create({
      data: { tenantId: tenant, leadId: lead.id, ownerUserId: 'qa-owner', status: 'ACTIVE', nextActionAt: new Date(Date.now() - 60_000) },
    });
    mockSend.mockClear();
    await runTick(new Date());
    expect(mockSend).not.toHaveBeenCalled();
    const after = await db.aiRepEnrollment.findUnique({ where: { id: e.id } });
    expect(after.leaseUntil).toBeNull();
  });
});
