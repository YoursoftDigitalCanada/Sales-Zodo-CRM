// Database-backed check of the AI Rep events helper (Phase 1 Task 4).
// Runs only against a throwaway local database: set AI_REP_QA_DB=1 and DATABASE_URL.
import { randomUUID } from 'crypto';
import { prisma } from '../../src/config/database';
import { logEvent } from '../../src/modules/ai-rep/ai-rep.events';

const run = process.env.AI_REP_QA_DB === '1' ? describe : describe.skip;

run('logEvent against a real database', () => {
  const suffix = randomUUID().slice(0, 8);
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const leadA = randomUUID();
  const leadB = randomUUID();
  let enrollmentA: string;
  let enrollmentB: string;

  beforeAll(async () => {
    await prisma.tenant.create({ data: { id: tenantA, name: `QA A ${suffix}`, slug: `qa-a-${suffix}` } as never });
    await prisma.tenant.create({ data: { id: tenantB, name: `QA B ${suffix}`, slug: `qa-b-${suffix}` } as never });
    await prisma.user.create({
      data: { id: userA, email: `qa-${suffix}@example.test`, passwordHash: 'x', firstName: 'Q', lastName: 'A', tenantId: tenantA } as never,
    });
    await prisma.lead.create({ data: { id: leadA, firstName: 'Lead', lastName: 'A', tenantId: tenantA } as never });
    await prisma.lead.create({ data: { id: leadB, firstName: 'Lead', lastName: 'B', tenantId: tenantB } as never });
    enrollmentA = (await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: userA } })).id;
    enrollmentB = (await prisma.aiRepEnrollment.create({ data: { tenantId: tenantB, leadId: leadB, ownerUserId: userA } })).id;
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.lead.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.user.deleteMany({ where: { id: userA } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await prisma.$disconnect();
  });

  it('writes the event, the AI_REP timeline entry and an ai-rep audit row for a send', async () => {
    const enr = { id: enrollmentA, tenantId: tenantA, leadId: leadA, ownerUserId: userA, ownerEmployeeId: null };
    const ev = await logEvent(enr, 'EMAIL_SENT', 'Sent email 1', { channel: 'EMAIL', metadata: { step: 1 } });

    const stored = await prisma.aiRepEvent.findFirst({ where: { id: ev.id, tenantId: tenantA } });
    expect(stored).toMatchObject({ type: 'EMAIL_SENT', channel: 'EMAIL', leadId: leadA, summary: 'Sent email 1' });

    const acts = await prisma.leadActivity.findMany({ where: { leadId: leadA, type: 'AI_REP' } });
    expect(acts).toHaveLength(1);
    expect(acts[0].title).toBe('Sent email 1');
    expect(acts[0].metadata).toMatchObject({ eventType: 'EMAIL_SENT', enrollmentId: enrollmentA, step: 1 });

    const audits = await prisma.auditLog.findMany({ where: { tenantId: tenantA, entityId: leadA } });
    expect(audits).toHaveLength(1);
    expect(audits[0].newValues).toMatchObject({ tool: 'ai-rep', eventType: 'EMAIL_SENT' });
    expect(audits[0].userId).toBe(userA);
  });

  it('does not audit a non-changing event', async () => {
    const enr = { id: enrollmentA, tenantId: tenantA, leadId: leadA, ownerUserId: userA };
    await logEvent(enr, 'DRAFT_READY', 'Draft ready');
    const audits = await prisma.auditLog.findMany({ where: { tenantId: tenantA, entityId: leadA } });
    expect(audits).toHaveLength(1); // still only the send from the previous test
  });

  it('does not throw when the audit write fails in the database (unknown owner user)', async () => {
    const enr = { id: enrollmentB, tenantId: tenantB, leadId: leadB, ownerUserId: randomUUID() };
    await expect(logEvent(enr, 'STOPPED', 'Stopped')).resolves.toBeTruthy();
    expect(await prisma.aiRepEvent.count({ where: { tenantId: tenantB } })).toBe(1);
    expect(await prisma.leadActivity.count({ where: { leadId: leadB, type: 'AI_REP' } })).toBe(1);
  });

  it('keeps tenants apart', async () => {
    const a = await prisma.aiRepEvent.findMany({ where: { tenantId: tenantA } });
    const b = await prisma.aiRepEvent.findMany({ where: { tenantId: tenantB } });
    expect(a.every((e) => e.leadId === leadA)).toBe(true);
    expect(b.every((e) => e.leadId === leadB)).toBe(true);
    expect(await prisma.auditLog.count({ where: { tenantId: tenantB } })).toBe(0);
  });

  it('stores a large summary and metadata', async () => {
    const enr = { id: enrollmentA, tenantId: tenantA, leadId: leadA, ownerUserId: userA };
    const big = 'z'.repeat(50_000);
    const ev = await logEvent(enr, 'ERROR', big, { metadata: { list: Array.from({ length: 500 }, (_, i) => i) } });
    const stored = await prisma.aiRepEvent.findUnique({ where: { id: ev.id } });
    expect(stored?.summary.length).toBe(50_000);
  });
  it('T4-QA-1: the stored timeline entry keeps the real eventType and enrollmentId', async () => {
    const enr = { id: enrollmentB, tenantId: tenantB, leadId: leadB, ownerUserId: userA };
    await logEvent(enr, 'REPLY_RECEIVED', 'Reply T4-QA-1', { metadata: { eventType: 'EMAIL_SENT', enrollmentId: enrollmentA, note: 'x' } });
    const act = await prisma.leadActivity.findFirst({ where: { leadId: leadB, type: 'AI_REP', title: 'Reply T4-QA-1' } });
    expect(act?.metadata).toMatchObject({ eventType: 'REPLY_RECEIVED', enrollmentId: enrollmentB, note: 'x' });
    const ev = await prisma.aiRepEvent.findFirst({ where: { tenantId: tenantB, summary: 'Reply T4-QA-1' } });
    expect(ev).toMatchObject({ type: 'REPLY_RECEIVED', enrollmentId: enrollmentB, leadId: leadB });
  });
});
