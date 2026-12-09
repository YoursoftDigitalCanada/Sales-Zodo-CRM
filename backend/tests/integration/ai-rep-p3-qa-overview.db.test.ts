/**
 * QA (Phase 3, leftover of Phase 2): the AI rep overview for a rep with limited lead access still hands the
 * database a list of lead ids. With about 40,000 enrolled leads the list is longer than PostgreSQL / Prisma accept.
 * Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend. Also covers the new messaging overview.
 */
import { randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;

d('P3 QA: overview for a limited rep with 40,000 enrolled leads (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { aiRepService } = require('../../src/modules/ai-rep/ai-rep.service');
  const { messagingOverview } = require('../../src/modules/ai-rep/ai-rep.messages');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const tenantId = randomUUID();
  const actor = { userId: null, leadWhere: { firstName: { startsWith: 'qa40k' } } };

  beforeAll(async () => {
    await prisma.tenant.create({ data: { id: tenantId, name: `p3o-${tenantId.slice(0, 6)}`, slug: `p3o-${tenantId.slice(0, 6)}` } });
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: true } });
    const N = 40_000;
    for (let off = 0; off < N; off += 10_000) {
      const ids = Array.from({ length: 10_000 }, () => randomUUID());
      await prisma.lead.createMany({ data: ids.map((id, i) => ({ id, tenantId, firstName: `qa40k${off + i}`, lastName: 'x' })) as any });
      await prisma.aiRepEnrollment.createMany({ data: ids.map((leadId) => ({ tenantId, leadId, ownerUserId: 'u', status: 'ACTIVE' })) as any });
    }
  }, 300_000);
  afterAll(async () => {
    await prisma.aiRepEvent.deleteMany({ where: { tenantId } });
    await prisma.aiRepMessage.deleteMany({ where: { tenantId } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId } });
    await prisma.lead.deleteMany({ where: { tenantId } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await prisma.$disconnect();
  }, 300_000);

  it('PHASE2-LEFTOVER-1: aiRepService.overview works for a rep who can see 40,000 enrolled leads', async () => {
    const t0 = Date.now();
    const result = await aiRepService.overview(tenantId, actor);
    expect(result.counts.ACTIVE).toBe(40_000);
    expect(Date.now() - t0).toBeLessThan(5000);
  }, 120_000);

  it('the messaging overview (new in Phase 3) has no id list and works for the same rep', async () => {
    const out = await messagingOverview(tenantId, actor);
    expect(out).toMatchObject({ sentToday: 0, failed7Days: 0 });
  }, 60_000);
});
