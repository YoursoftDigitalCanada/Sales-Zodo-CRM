// Database-backed check of findNewReplies (Phase 1 Task 5).
// Runs only against a throwaway local database: set AI_REP_QA_DB=1 and DATABASE_URL.
import { randomUUID } from 'crypto';
import { prisma } from '../../src/config/database';
import { findNewReplies } from '../../src/modules/ai-rep/ai-rep.replies';

const run = process.env.AI_REP_QA_DB === '1' ? describe : describe.skip;

run('findNewReplies against a real database', () => {
  const suffix = randomUUID().slice(0, 8);
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const leadEmail = `Lead.${suffix}@Example.test`;
  const startedAt = new Date('2026-12-01T00:00:00Z');
  const lastInboundAt = new Date('2026-12-05T00:00:00Z');

  const mail = (tenantId: string, id: string, extra: Record<string, unknown>) =>
    prisma.email.create({
      data: {
        id,
        tenantId,
        fromAddress: leadEmail.toLowerCase(),
        toAddresses: [{ email: 'rep@example.test', name: 'Rep' }],
        subject: `subject ${id}`,
        bodyText: `body ${id}`,
        status: 'RECEIVED',
        ...extra,
      } as never,
    });

  const ids = {
    newA: randomUUID(),
    newB: randomUUID(),
    nullReceived: randomUUID(),
    atBoundary: randomUUID(),
    old: randomUUID(),
    sent: randomUUID(),
    deleted: randomUUID(),
    otherSender: randomUUID(),
    otherTenant: randomUUID(),
    oldNullReceived: randomUUID(),
  };

  beforeAll(async () => {
    await prisma.tenant.create({ data: { id: tenantA, name: `QA A ${suffix}`, slug: `qa-a-${suffix}` } as never });
    await prisma.tenant.create({ data: { id: tenantB, name: `QA B ${suffix}`, slug: `qa-b-${suffix}` } as never });
    await mail(tenantA, ids.newA, { receivedAt: new Date('2026-12-06T10:00:00Z') });
    await mail(tenantA, ids.newB, { receivedAt: new Date('2026-12-07T10:00:00Z'), fromAddress: leadEmail.toUpperCase() });
    await mail(tenantA, ids.nullReceived, { receivedAt: null, createdAt: new Date('2026-12-06T12:00:00Z') });
    await mail(tenantA, ids.atBoundary, { receivedAt: lastInboundAt });
    await mail(tenantA, ids.old, { receivedAt: new Date('2026-12-04T00:00:00Z') });
    await mail(tenantA, ids.oldNullReceived, { receivedAt: null, createdAt: new Date('2026-12-04T06:00:00Z') });
    await mail(tenantA, ids.sent, { receivedAt: new Date('2026-12-08T00:00:00Z'), status: 'SENT', folder: 'SENT' });
    await mail(tenantA, ids.deleted, { receivedAt: new Date('2026-12-08T00:00:00Z'), deletedAt: new Date() });
    await mail(tenantA, ids.otherSender, { receivedAt: new Date('2026-12-08T00:00:00Z'), fromAddress: `someone.${suffix}@example.test` });
    await mail(tenantB, ids.otherTenant, { receivedAt: new Date('2026-12-08T00:00:00Z') });
  });

  afterAll(async () => {
    await prisma.email.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await prisma.$disconnect();
  });

  it('returns only new RECEIVED, non-deleted mail from the lead in this tenant, oldest first, case-insensitively', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt }, { email: `  ${leadEmail}  ` });
    expect(found.map((f) => f.id)).toEqual([ids.newA, ids.nullReceived, ids.newB]);
    expect(found[0]).toMatchObject({ subject: `subject ${ids.newA}`, bodyText: `body ${ids.newA}` });
    expect(found[1].at.toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });

  it('uses startedAt when nothing was handled yet', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt: null }, { email: leadEmail });
    expect(found.map((f) => f.id)).toEqual([ids.old, ids.oldNullReceived, ids.atBoundary, ids.newA, ids.nullReceived, ids.newB]);
  });

  it('never returns another tenant\'s mail', async () => {
    const found = await findNewReplies({ tenantId: tenantB, startedAt, lastInboundAt }, { email: leadEmail });
    expect(found.map((f) => f.id)).toEqual([ids.otherTenant]);
  });

  it('returns nothing once the newest reply has been handled', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt: new Date('2026-12-07T10:00:00Z') }, { email: leadEmail });
    expect(found).toEqual([]);
  });

  it('still returns the newest reply (by received time) when there are more than 20 new ones', async () => {
    const tenantC = randomUUID();
    await prisma.tenant.create({ data: { id: tenantC, name: `QA C ${suffix}`, slug: `qa-c-${suffix}` } as never });
    try {
      // The newest message is synced first (oldest createdAt), then a backlog of 25 older replies.
      const newest = randomUUID();
      await mail(tenantC, newest, { receivedAt: new Date('2026-12-09T00:00:00Z'), createdAt: new Date('2026-12-09T00:00:01Z') });
      for (let i = 0; i < 25; i += 1) {
        await mail(tenantC, randomUUID(), {
          receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)),
          createdAt: new Date(Date.UTC(2026, 11, 9, 1, i)),
        });
      }
      const found = await findNewReplies({ tenantId: tenantC, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found.length).toBeGreaterThan(0);
      expect(found[found.length - 1].id).toBe(newest);
    } finally {
      await prisma.email.deleteMany({ where: { tenantId: tenantC } });
      await prisma.tenant.deleteMany({ where: { id: tenantC } });
    }
  });
});
