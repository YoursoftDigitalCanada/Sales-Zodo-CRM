import path from 'path';
import { spawnSync } from 'child_process';
import { randomUUID } from 'crypto';
import { PrismaClient, Prisma } from '@prisma/client';

/**
 * QA: AI Sales Rep, Phase 1 Task 1, database-backed.
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database that
 * already has every migration applied, e.g.
 *   AI_REP_QA_DATABASE_URL='postgresql://<user>@localhost/zodo_airep_qa?host=/tmp' npx jest tests/integration/ai-rep-migration.test.ts
 * Never point it at a shared or production database.
 */

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

const migrationFile = path.resolve(
  __dirname,
  '../../prisma/migrations/20261210000000_add_ai_sales_rep/migration.sql',
);
const phase2MigrationFile = path.resolve(
  __dirname,
  '../../prisma/migrations/20261211000000_add_ai_rep_calls/migration.sql',
);
// psql does not understand Prisma's "?schema=public" suffix (or any other query string).
const psqlUrl = (u: string) => u.split('?')[0];

describeDb('AI Sales Rep migration against a real database (Task 1)', () => {
  let prisma: PrismaClient;
  const tenantA = `qa-airep-a-${randomUUID()}`;
  const tenantB = `qa-airep-b-${randomUUID()}`;
  let leadA = '';
  let leadB = '';

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: url as string } } });
    for (const id of [tenantA, tenantB]) {
      await prisma.tenant.create({ data: { id, name: id, slug: id } as any });
    }
    leadA = (await prisma.lead.create({ data: { tenantId: tenantA, firstName: 'Ada', lastName: 'QA' } as any })).id;
    leadB = (await prisma.lead.create({ data: { tenantId: tenantB, firstName: 'Bob', lastName: 'QA' } as any })).id;
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await prisma.$disconnect();
  });

  it('migration.sql can be applied a second time without error (idempotent)', () => {
    const result = spawnSync('psql', [psqlUrl(url as string), '-v', 'ON_ERROR_STOP=1', '-q', '-f', migrationFile], {
      encoding: 'utf8',
    });
    // "already exists, skipping" NOTICEs are expected; errors are not
    expect(result.stderr).not.toMatch(/ERROR|FATAL/);
    expect(result.status).toBe(0);
  });

  it('the Phase 2 calls migration can be applied a second time without error (idempotent)', () => {
    const result = spawnSync('psql', [psqlUrl(url as string), '-v', 'ON_ERROR_STOP=1', '-q', '-f', phase2MigrationFile], {
      encoding: 'utf8',
    });
    expect(result.stderr).not.toMatch(/ERROR|FATAL/);
    expect(result.status).toBe(0);
  });

  it('existing-style Lead rows get doNotContact=false and timezone=null', async () => {
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadA } });
    expect(lead.doNotContact).toBe(false);
    expect(lead.timezone).toBeNull();
  });

  it('Lead timezone/doNotContact can be set and cleared', async () => {
    await prisma.lead.update({ where: { id: leadA }, data: { timezone: 'Asia/Kolkata', doNotContact: true } });
    let lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadA } });
    expect(lead.timezone).toBe('Asia/Kolkata');
    expect(lead.doNotContact).toBe(true);
    await prisma.lead.update({ where: { id: leadA }, data: { timezone: null, doNotContact: false } });
    lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadA } });
    expect(lead.timezone).toBeNull();
    expect(lead.doNotContact).toBe(false);
  });

  it('a settings row created with only tenantId has the feature OFF and design defaults', async () => {
    const s = await prisma.aiRepSettings.create({ data: { tenantId: tenantA } });
    expect(s).toMatchObject({
      enabled: false,
      paused: false,
      mode: 'APPROVE_FIRST',
      autoAssignNewLeads: false,
      knowledge: {},
      emailSteps: 4,
      stepGapDays: [0, 3, 7, 12],
      quietStart: '09:00',
      quietEnd: '18:00',
      sendDays: [1, 2, 3, 4, 5],
      maxPerLeadPerDay: 1,
      maxPerTenantPerDay: 100,
      allowPersonalEmails: false,
      updatedByUserId: null,
    });
  });

  it('only one settings row per tenant (duplicate -> P2002)', async () => {
    await expect(prisma.aiRepSettings.create({ data: { tenantId: tenantA } })).rejects.toMatchObject({ code: 'P2002' });
    // a different tenant gets its own row
    await expect(prisma.aiRepSettings.create({ data: { tenantId: tenantB } })).resolves.toMatchObject({ enabled: false });
  });

  it('concurrent getOrCreate-style upserts of settings leave exactly one row', async () => {
    const tenant = tenantB;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        prisma.aiRepSettings.upsert({ where: { tenantId: tenant }, create: { tenantId: tenant }, update: {} })),
    );
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(await prisma.aiRepSettings.count({ where: { tenantId: tenant } })).toBe(1);
  });

  it('enrollment defaults: ACTIVE, step 0, failureCount 0, startedAt set, no lease', async () => {
    const e = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1' } });
    expect(e).toMatchObject({ status: 'ACTIVE', step: 0, failureCount: 0, leaseUntil: null, pendingDraft: null, outcome: null });
    expect(e.startedAt).toBeInstanceOf(Date);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
  });

  it('one enrollment per (tenant, lead); same leadId under another tenant is allowed', async () => {
    const first = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1' } });
    await expect(
      prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-2' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const other = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantB, leadId: leadA, ownerUserId: 'u-3' } });
    expect(other.id).not.toBe(first.id);
    await prisma.aiRepEnrollment.deleteMany({ where: { id: { in: [first.id, other.id] } } });
  });

  it('concurrent enrollment of the same lead creates exactly one row', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        prisma.aiRepEnrollment.create({ data: { tenantId: tenantB, leadId: leadB, ownerUserId: `u-${i}` } })),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') {
        expect(r.reason).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
        expect((r.reason as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');
      }
    }
    expect(await prisma.aiRepEnrollment.count({ where: { tenantId: tenantB, leadId: leadB } })).toBe(1);
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: tenantB, leadId: leadB } });
  });

  it('lease claim via updateMany is won by exactly one of many concurrent workers', async () => {
    const e = await prisma.aiRepEnrollment.create({
      data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1', nextActionAt: new Date(Date.now() - 1000) },
    });
    const now = new Date();
    const claims = await Promise.all(
      Array.from({ length: 10 }, () =>
        prisma.aiRepEnrollment.updateMany({
          where: { id: e.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
          data: { leaseUntil: new Date(now.getTime() + 5 * 60_000) },
        })),
    );
    expect(claims.reduce((sum, c) => sum + c.count, 0)).toBe(1);

    // an expired lease can be claimed again
    await prisma.aiRepEnrollment.update({ where: { id: e.id }, data: { leaseUntil: new Date(Date.now() - 1) } });
    const again = await prisma.aiRepEnrollment.updateMany({
      where: { id: e.id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
      data: { leaseUntil: new Date(Date.now() + 60_000) },
    });
    expect(again.count).toBe(1);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
  });

  it('due-enrollment query filters by status and nextActionAt and stays tenant-scoped', async () => {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 3_600_000);
    const a = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u', nextActionAt: past } });
    const b = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantB, leadId: leadB, ownerUserId: 'u', nextActionAt: future } });
    const dueA = await prisma.aiRepEnrollment.findMany({ where: { tenantId: tenantA, status: 'ACTIVE', nextActionAt: { lte: new Date() } } });
    expect(dueA.map((x) => x.id)).toEqual([a.id]);
    const dueB = await prisma.aiRepEnrollment.findMany({ where: { tenantId: tenantB, status: 'ACTIVE', nextActionAt: { lte: new Date() } } });
    expect(dueB).toHaveLength(0);
    await prisma.aiRepEnrollment.deleteMany({ where: { id: { in: [a.id, b.id] } } });
  });

  it('events cascade-delete with their enrollment; event to a missing enrollment is rejected', async () => {
    const e = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1' } });
    await prisma.aiRepEvent.create({
      data: { enrollmentId: e.id, tenantId: tenantA, leadId: leadA, type: 'ENROLLED', summary: 'Enrolled', channel: 'EMAIL' },
    });
    await prisma.aiRepEvent.create({
      data: { enrollmentId: e.id, tenantId: tenantA, leadId: leadA, type: 'ERROR', summary: '', metadata: { nested: { ok: true } } },
    });
    expect(await prisma.aiRepEvent.count({ where: { enrollmentId: e.id } })).toBe(2);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
    expect(await prisma.aiRepEvent.count({ where: { enrollmentId: e.id } })).toBe(0);

    await expect(
      prisma.aiRepEvent.create({
        data: { enrollmentId: randomUUID(), tenantId: tenantA, leadId: leadA, type: 'ENROLLED', summary: 'x' },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('stores huge text and JSON payloads (draft, metadata, summary) without truncation', async () => {
    const big = 'x'.repeat(200_000);
    const draft = { subject: 'S'.repeat(500), bodyText: big, bodyHtml: `<p>${big}</p>`, kind: 'STEP' };
    const e = await prisma.aiRepEnrollment.create({
      data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1', pendingDraft: draft, stopReason: big },
    });
    const ev = await prisma.aiRepEvent.create({
      data: { enrollmentId: e.id, tenantId: tenantA, leadId: leadA, type: 'DRAFT_READY', summary: big, metadata: { items: Array(2000).fill('ü✓') } },
    });
    const back = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: e.id } });
    expect((back.pendingDraft as any).bodyText).toHaveLength(200_000);
    expect(back.stopReason).toHaveLength(200_000);
    const evBack = await prisma.aiRepEvent.findUniqueOrThrow({ where: { id: ev.id } });
    expect(evBack.summary).toHaveLength(200_000);
    expect((evBack.metadata as any).items).toHaveLength(2000);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
  });

  it('JSON null vs DB null for pendingDraft can be cleared back to NULL', async () => {
    const e = await prisma.aiRepEnrollment.create({
      data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1', pendingDraft: { subject: 'a' } },
    });
    const cleared = await prisma.aiRepEnrollment.update({ where: { id: e.id }, data: { pendingDraft: Prisma.DbNull } });
    expect(cleared.pendingDraft).toBeNull();
    expect(await prisma.aiRepEnrollment.count({ where: { id: e.id, pendingDraft: { equals: Prisma.DbNull } } })).toBe(1);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
  });

  it('updatedAt moves forward on update (worker relies on it as "last checked")', async () => {
    const e = await prisma.aiRepEnrollment.create({ data: { tenantId: tenantA, leadId: leadA, ownerUserId: 'u-1' } });
    await new Promise((r) => setTimeout(r, 15));
    const u = await prisma.aiRepEnrollment.update({ where: { id: e.id }, data: { failureCount: { increment: 1 } } });
    expect(u.updatedAt.getTime()).toBeGreaterThan(e.updatedAt.getTime());
    expect(u.failureCount).toBe(1);
    await prisma.aiRepEnrollment.delete({ where: { id: e.id } });
  });

  it('the planned indexes exist in the database', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE tablename IN ('AiRepSettings','AiRepEnrollment','AiRepEvent')`;
    const names = rows.map((r) => r.indexname);
    for (const idx of [
      'AiRepSettings_pkey', 'AiRepSettings_tenantId_key', 'AiRepEnrollment_pkey', 'AiRepEvent_pkey',
      'ai_rep_enrollment_due_idx', 'ai_rep_enrollment_tenant_status_idx', 'ai_rep_enrollment_tenant_lead_key',
      'ai_rep_event_enrollment_idx', 'ai_rep_event_tenant_idx', 'ai_rep_event_lead_idx',
    ]) {
      expect(names).toContain(idx);
    }
  });
});
