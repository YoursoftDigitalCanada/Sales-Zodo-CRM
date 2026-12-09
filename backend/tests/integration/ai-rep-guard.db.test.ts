// QA (task 3): the AI Sales Rep guard against a real PostgreSQL database.
// Opt-in: runs only with AI_REP_DB_TESTS=1 and DATABASE_URL pointing at a
// throwaway database that has every migration applied. Never a shared one.
// Real: prisma, the do-not-email list, AiRepEvent counting, TenantSettings
// timezone. Mocked: the owner's mailbox, notifications, Redis (memory counters).

import { randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: jest.fn() },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: jest.fn().mockResolvedValue(undefined) },
}));

const run = process.env.AI_REP_DB_TESTS === '1';
const d = run ? describe : describe.skip;

d('ai-rep guard (database)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prisma } = require('../../src/config/database');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const guard = require('../../src/modules/ai-rep/ai-rep.guard');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { mailboxRepository } = require('../../src/modules/emails/mailbox.repository');

  const tag = randomUUID().slice(0, 8);
  const tenantA = { id: randomUUID(), name: `qa-guard-a-${tag}`, slug: `qa-guard-a-${tag}` };
  const tenantB = { id: randomUUID(), name: `qa-guard-b-${tag}`, slug: `qa-guard-b-${tag}` };
  const settings = {
    enabled: true, paused: false, quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
    maxPerLeadPerDay: 1, maxPerTenantPerDay: 1000, allowPersonalEmails: false,
  };
  const inside = new Date('2026-12-09T15:00:00Z'); // Wed 10:00 Toronto, 20:30 Kolkata
  let enrA: { id: string; tenantId: string; ownerUserId: string };
  let enrA2: { id: string; tenantId: string; ownerUserId: string };
  let enrB: { id: string; tenantId: string; ownerUserId: string };

  beforeAll(async () => {
    await prisma.tenant.create({ data: tenantA });
    await prisma.tenant.create({ data: tenantB });
    await prisma.tenantSettings.create({ data: { tenantId: tenantA.id, timezone: 'Asia/Kolkata' } });
    await prisma.tenantSettings.create({ data: { tenantId: tenantB.id, timezone: 'America/Toronto' } });
    const mk = (tenantId: string, leadId: string) =>
      prisma.aiRepEnrollment.create({ data: { tenantId, leadId, ownerUserId: 'owner-1' }, select: { id: true, tenantId: true, ownerUserId: true } });
    enrA = await mk(tenantA.id, 'lead-a1');
    enrA2 = await mk(tenantA.id, 'lead-a2');
    enrB = await mk(tenantB.id, 'lead-b1');
    await prisma.emailSuppression.create({ data: { tenantId: tenantA.id, email: 'stop@acme.com', reason: 'UNSUBSCRIBED', source: 'qa' } });
  });

  beforeEach(() => {
    (mailboxRepository.getRuntimeConfig as jest.Mock).mockReset();
    (mailboxRepository.getRuntimeConfig as jest.Mock).mockImplementation(async () => ({
      tenantId: tenantA.id, userId: 'owner-1', smtp: { host: 'h', user: 'u', pass: 'p' },
    }));
  });

  afterAll(async () => {
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.emailSuppression.deleteMany({ where: { tenantId: { in: [tenantA.id, tenantB.id] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id] } } });
    await prisma.$disconnect();
  });

  it('a suppressed address (any case/padding) stops only in its own tenant', async () => {
    const lead = { id: 'lead-a1', email: '  STOP@Acme.com ', timezone: 'America/Toronto' };
    expect(await guard.check(settings, enrA, lead, inside)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
    (mailboxRepository.getRuntimeConfig as jest.Mock).mockResolvedValue({ tenantId: tenantB.id, smtp: { host: 'h', user: 'u', pass: 'p' } });
    expect(await guard.check(settings, enrB, { ...lead, id: 'lead-b1' }, inside)).toEqual({ ok: true });
  });

  it('falls back to the tenant timezone from TenantSettings, per tenant', async () => {
    expect(await guard.resolveTimeZone(tenantA.id, { timezone: null })).toBe('Asia/Kolkata');
    expect(await guard.resolveTimeZone(tenantB.id, { timezone: 'Not/AZone' })).toBe('America/Toronto');
    expect(await guard.resolveTimeZone(`missing-${tag}`, { timezone: null })).toBe('UTC');
    // 15:00Z is 20:30 in Kolkata: tenant A's lead with no zone is outside the window.
    expect(await guard.check(settings, enrA, { id: 'lead-a1', email: 'a@acme.com', timezone: null }, inside)).toMatchObject({ ok: false });
  });

  it('per-lead limit counts only this enrollment, this tenant, sends today (local)', async () => {
    const lead = { id: 'lead-a2', email: 'buyer@acme.com', timezone: 'America/Toronto' };
    const ev = (data: Record<string, unknown>) => prisma.aiRepEvent.create({ data: { summary: 'qa', channel: 'EMAIL', ...data } });
    // Noise that must not count.
    await ev({ enrollmentId: enrA.id, tenantId: tenantA.id, leadId: 'lead-a1', type: 'EMAIL_SENT', createdAt: new Date('2026-12-09T14:00:00Z') });
    await ev({ enrollmentId: enrB.id, tenantId: tenantB.id, leadId: 'lead-b1', type: 'EMAIL_SENT', createdAt: new Date('2026-12-09T14:00:00Z') });
    await ev({ enrollmentId: enrA2.id, tenantId: tenantA.id, leadId: 'lead-a2', type: 'DRAFT_READY', createdAt: new Date('2026-12-09T14:00:00Z') });
    // Yesterday evening in Toronto (Tue 23:30 EST = Wed 04:30Z): not today.
    await ev({ enrollmentId: enrA2.id, tenantId: tenantA.id, leadId: 'lead-a2', type: 'EMAIL_SENT', createdAt: new Date('2026-12-09T04:30:00Z') });
    expect(await guard.check(settings, enrA2, lead, inside)).toEqual({ ok: true });

    // Just after local midnight today: counts.
    await ev({ enrollmentId: enrA2.id, tenantId: tenantA.id, leadId: 'lead-a2', type: 'AUTO_REPLIED', createdAt: new Date('2026-12-09T05:00:00Z') });
    const r = await guard.check(settings, enrA2, lead, inside);
    expect(r.ok).toBe(false);
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(new Date('2026-12-10T14:00:00Z').getTime());
    expect(await guard.check({ ...settings, maxPerLeadPerDay: 2 }, enrA2, lead, inside)).toEqual({ ok: true });
  });
});
