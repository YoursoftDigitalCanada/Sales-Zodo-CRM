import { randomUUID } from 'crypto';
import type { PrismaClient } from '@prisma/client';

/**
 * QA: AI Sales Rep, Phase 1 Task 7 (engine), database-backed.
 * Runs only when AI_REP_QA_DATABASE_URL points at a THROWAWAY database that
 * already has every migration applied, e.g.
 *   AI_REP_QA_DATABASE_URL='postgresql://<user>@localhost/zodo_airep_qa?host=/tmp' npx jest tests/integration/ai-rep-engine.test.ts
 * The model (writer, classifier) and the mailbox are mocked; Prisma, the guard,
 * findNewReplies, events, tasks and notifications are real.
 */

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

const writeStepEmail = jest.fn();
const sendAsOwner = jest.fn();
const chooseProduct = jest.fn();
const classifyReply = jest.fn();

jest.mock('../../src/config/database', () => {
  const { PrismaClient: Client } = jest.requireActual('@prisma/client');
  const dbUrl = process.env.AI_REP_QA_DATABASE_URL || 'postgresql://invalid@localhost/none';
  return { prisma: new Client({ datasources: { db: { url: dbUrl } } }) };
});
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
// The owner's mailbox belongs to tenant A (the guard checks the mailbox tenant).
let mockMailboxTenant = '';
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: async () => ({ tenantId: mockMailboxTenant, smtp: { host: 'smtp.local', user: 'qa', pass: 'qa' } }) },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  chooseProduct: (...a: unknown[]) => chooseProduct(...a),
  writeStepEmail: (...a: unknown[]) => writeStepEmail(...a),
  sendAsOwner: (...a: unknown[]) => sendAsOwner(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.replies', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.replies');
  return { ...actual, classifyReply: (...a: unknown[]) => classifyReply(...a) };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('../../src/config/database') as { prisma: PrismaClient };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');

// Wednesday 9 December 2026, 10:00 in Toronto (inside the window).
const NOW = new Date('2026-12-09T15:00:00Z');
const knowledge = {
  pitch: 'We build fast websites.',
  products: [{ name: 'SEO', description: 'Rank higher' }],
  callToAction: 'a 15 minute call',
};

describeDb('AI Sales Rep engine against a real database (Task 7)', () => {
  const tenantA = `qa-eng-a-${randomUUID()}`;
  const tenantB = `qa-eng-b-${randomUUID()}`;
  mockMailboxTenant = tenantA;
  let userId = '';
  let employeeId = '';

  async function makeLead(over: Record<string, unknown> = {}) {
    return prisma.lead.create({
      data: {
        tenantId: tenantA, firstName: 'Ana', lastName: 'QA', email: `ana-${randomUUID()}@acme-qa.com`, status: 'NEW',
        timezone: 'America/Toronto', assignedToId: employeeId, ...over,
      } as any,
    });
  }

  async function makeEnrollment(leadId: string, over: Record<string, unknown> = {}) {
    return prisma.aiRepEnrollment.create({
      data: {
        tenantId: tenantA, leadId, ownerUserId: userId, ownerEmployeeId: employeeId, product: 'SEO', productReason: 'fits',
        status: 'ACTIVE', step: 0, startedAt: new Date('2026-12-01T00:00:00Z'), leaseUntil: new Date(NOW.getTime() + 300_000),
        ...over,
      } as any,
    });
  }

  async function enable(over: Record<string, unknown> = {}) {
    await prisma.aiRepSettings.upsert({
      where: { tenantId: tenantA },
      create: { tenantId: tenantA, enabled: true, mode: 'AUTOPILOT', knowledge, ...over } as any,
      update: { enabled: true, mode: 'AUTOPILOT', knowledge, ...over } as any,
    });
  }

  beforeAll(async () => {
    for (const id of [tenantA, tenantB]) await prisma.tenant.create({ data: { id, name: id, slug: id } as any });
    const user = await prisma.user.create({
      data: { email: `owner-${randomUUID()}@qa.local`, passwordHash: 'x', firstName: 'Owen', lastName: 'Owner' } as any,
    });
    userId = user.id;
    const role = await prisma.role.create({ data: { tenantId: tenantA, name: 'Owner', isSystemRole: true } as any });
    employeeId = (await prisma.employee.create({ data: { tenantId: tenantA, userId, roleId: role.id } as any })).id;
  });

  afterAll(async () => {
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    for (const f of [writeStepEmail, sendAsOwner, chooseProduct, classifyReply]) f.mockReset();
    writeStepEmail.mockResolvedValue({ subject: 'Hello Ana', bodyText: 'Body', bodyHtml: '<p>Body</p>', product: 'SEO', productReason: 'fits' });
    sendAsOwner.mockResolvedValue({ id: undefined });
    chooseProduct.mockResolvedValue({ product: 'SEO', reason: 'fits' });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: tenantA } });
  });

  it('feature off by default: no settings row means nothing is sent and no event is written', async () => {
    const lead = await makeLead();
    const en = await makeEnrollment(lead.id);
    const r = await processEnrollment(en.id, NOW);
    expect(r.outcome).toBe('disabled');
    expect(sendAsOwner).not.toHaveBeenCalled();
    const settings = await prisma.aiRepSettings.findUnique({ where: { tenantId: tenantA } });
    expect(settings?.enabled).toBe(false);
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row.leaseUntil).toBeNull();
    expect(row.step).toBe(0);
    expect(await prisma.aiRepEvent.count({ where: { enrollmentId: en.id } })).toBe(0);
  });

  it('autopilot step 1: step saved, EMAIL_SENT + timeline row, lead NEW -> CONTACTED, draft cleared, lease cleared', async () => {
    await enable();
    const lead = await makeLead();
    const en = await makeEnrollment(lead.id, { pendingDraft: { subject: 'old', bodyText: 'old', kind: 'STEP' } });
    const r = await processEnrollment(en.id, NOW);
    expect(r.outcome).toBe('sent');
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row).toMatchObject({ step: 1, status: 'ACTIVE', failureCount: 0, leaseUntil: null, pendingDraft: null });
    expect(row.nextActionAt?.toISOString()).toBe(new Date(NOW.getTime() + 3 * 86400000).toISOString());
    expect(await prisma.aiRepEvent.count({ where: { enrollmentId: en.id, type: 'EMAIL_SENT' } })).toBe(1);
    expect(await prisma.leadActivity.count({ where: { leadId: lead.id, type: 'AI_REP' } })).toBeGreaterThanOrEqual(1);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('CONTACTED');
  });

  it('approve first: the draft is stored as JSON and nothing is sent', async () => {
    await enable({ mode: 'APPROVE_FIRST' });
    const lead = await makeLead();
    const en = await makeEnrollment(lead.id);
    expect((await processEnrollment(en.id, NOW)).outcome).toBe('draft_ready');
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row.status).toBe('PENDING_APPROVAL');
    expect(row.pendingDraft).toMatchObject({ subject: 'Hello Ana', kind: 'STEP' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(await prisma.notification.count({ where: { userId, tenantId: tenantA } })).toBeGreaterThanOrEqual(1);
  });

  it('interested reply (real Email row, address in another case): WAITING_HUMAN, HOT, a HIGH task and a notification', async () => {
    await enable();
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 1, nextActionAt: new Date('2026-12-20T00:00:00Z') });
    await prisma.email.create({
      data: {
        tenantId: tenantA, fromAddress: (lead.email as string).toUpperCase(), toAddresses: [], subject: 'Re: Hello',
        bodyText: 'Yes, interested', status: 'RECEIVED', receivedAt: new Date('2026-12-09T12:00:00Z'),
      } as any,
    });
    classifyReply.mockResolvedValue({ category: 'interested', summary: 'Wants to talk', answer: null, confident: false });
    const notesBefore = await prisma.notification.count({ where: { userId, tenantId: tenantA } });
    const r = await processEnrollment(en.id, NOW);
    expect(r).toEqual({ outcome: 'reply', detail: 'interested' });
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
    expect(row.lastInboundAt?.toISOString()).toBe('2026-12-09T12:00:00.000Z');
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).temperature).toBe('HOT');
    const tasks = await prisma.task.findMany({ where: { tenantId: tenantA, leadId: lead.id } as any });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].priority).toBe('HIGH');
    expect(await prisma.notification.count({ where: { userId, tenantId: tenantA } })).toBe(notesBefore + 1);
    // Processing again does not re-handle the same reply.
    classifyReply.mockClear();
    await processEnrollment(en.id, NOW);
    expect(classifyReply).not.toHaveBeenCalled();
  });

  it('tenant isolation: a reply from the same address in another tenant is not a reply for this lead', async () => {
    await enable();
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 1 });
    await prisma.email.create({
      data: {
        tenantId: tenantB, fromAddress: lead.email, toAddresses: [], subject: 'Re', bodyText: 'Stop', status: 'RECEIVED',
        receivedAt: new Date('2026-12-09T12:00:00Z'),
      } as any,
    });
    expect((await processEnrollment(en.id, NOW)).outcome).toBe('sent');
    expect(classifyReply).not.toHaveBeenCalled();
  });

  it('last-step close: COMPLETED / NO_RESPONSE and the lead becomes NO_RESPONSE', async () => {
    await enable();
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 4 });
    expect((await processEnrollment(en.id, NOW)).outcome).toBe('completed');
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row).toMatchObject({ status: 'COMPLETED', outcome: 'NO_RESPONSE', nextActionAt: null });
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('NO_RESPONSE');
  });

  it('last-step close keeps a QUALIFIED lead status', async () => {
    await enable();
    const lead = await makeLead({ status: 'QUALIFIED' });
    const en = await makeEnrollment(lead.id, { step: 4 });
    await processEnrollment(en.id, NOW);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe('QUALIFIED');
  });

  it('do-not-contact lead: STOPPED / OPTED_OUT and nothing sent', async () => {
    await enable();
    const lead = await makeLead({ doNotContact: true });
    const en = await makeEnrollment(lead.id);
    await processEnrollment(en.id, NOW);
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('three failures in a row pause the enrollment and leave an owner notification', async () => {
    await enable();
    const lead = await makeLead();
    const en = await makeEnrollment(lead.id);
    sendAsOwner.mockRejectedValue(new Error('SMTP down'));
    const before = await prisma.notification.count({ where: { userId, tenantId: tenantA, type: 'WARNING' } });
    for (let i = 0; i < 3; i++) {
      await prisma.aiRepEnrollment.update({ where: { id: en.id }, data: { nextActionAt: null } });
      expect((await processEnrollment(en.id, NOW)).outcome).toBe('error');
    }
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row).toMatchObject({ status: 'PAUSED', failureCount: 3, step: 0, leaseUntil: null });
    expect(await prisma.aiRepEvent.count({ where: { enrollmentId: en.id, type: 'ERROR' } })).toBe(3);
    expect(await prisma.notification.count({ where: { userId, tenantId: tenantA, type: 'WARNING' } })).toBe(before + 1);
  });

  it('a re-enrolled lead (row reset, new startedAt) still gets its 2 automatic answers: old AUTO_REPLIED events from the previous run must not count', async () => {
    await enable({ maxPerLeadPerDay: 5 });
    const lead = await makeLead({ status: 'CONTACTED' });
    const restarted = new Date('2026-12-08T00:00:00Z');
    const en = await makeEnrollment(lead.id, { step: 1, startedAt: restarted, nextActionAt: new Date('2026-12-20T00:00:00Z') });
    // Two answers sent during the earlier (stopped) run of this same row.
    for (const d of ['2026-11-02T15:00:00Z', '2026-11-03T15:00:00Z']) {
      await prisma.aiRepEvent.create({
        data: { enrollmentId: en.id, tenantId: tenantA, leadId: lead.id, type: 'AUTO_REPLIED', summary: 'old', createdAt: new Date(d) },
      });
    }
    await prisma.email.create({
      data: {
        tenantId: tenantA, fromAddress: lead.email, toAddresses: [], subject: 'Q', bodyText: 'How long does it take?',
        status: 'RECEIVED', receivedAt: new Date('2026-12-09T12:00:00Z'),
      } as any,
    });
    classifyReply.mockResolvedValue({ category: 'question', summary: 'How long', answer: { subject: 'Re: Q', body: 'Four weeks.' }, confident: true });
    const r = await processEnrollment(en.id, NOW);
    expect(r).toEqual({ outcome: 'reply', detail: 'auto_replied' });
    expect(sendAsOwner).toHaveBeenCalled();
  });

  // QA round 2 (re-verify T7-3): the per-run auto-answer cap and the classifier context.
  async function questionEmail(leadEmail: string, at: string) {
    return prisma.email.create({
      data: {
        tenantId: tenantA, fromAddress: leadEmail, toAddresses: [], subject: 'Q', bodyText: 'How long does it take?',
        status: 'RECEIVED', receivedAt: new Date(at),
      } as any,
    });
  }

  it('re-enrolled: the cap still applies within the new run (2 answers this run -> the 3rd question is a handover)', async () => {
    await enable({ maxPerLeadPerDay: 5 });
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 1, startedAt: new Date('2026-12-08T00:00:00Z'), nextActionAt: new Date('2026-12-20T00:00:00Z') });
    for (const d of ['2026-11-02T15:00:00Z', '2026-12-08T15:00:00Z', '2026-12-08T16:00:00Z']) {
      await prisma.aiRepEvent.create({
        data: { enrollmentId: en.id, tenantId: tenantA, leadId: lead.id, type: 'AUTO_REPLIED', summary: 'a', createdAt: new Date(d) },
      });
    }
    await questionEmail(lead.email as string, '2026-12-09T12:00:00Z');
    classifyReply.mockResolvedValue({ category: 'question', summary: 'How long', answer: { subject: 'Re: Q', body: '4 weeks' }, confident: true });
    expect(await processEnrollment(en.id, NOW)).toEqual({ outcome: 'reply', detail: 'handover' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    const row = await prisma.aiRepEnrollment.findUniqueOrThrow({ where: { id: en.id } });
    expect(row.status).toBe('WAITING_HUMAN');
    expect(row.pendingDraft).toMatchObject({ subject: 'Re: Q', kind: 'REPLY' });
  });

  it('re-enrolled: the classifier gets only this run\'s sent emails as context', async () => {
    await enable({ maxPerLeadPerDay: 5 });
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 1, startedAt: new Date('2026-12-08T00:00:00Z'), nextActionAt: new Date('2026-12-20T00:00:00Z') });
    const mk = (subject: string) =>
      prisma.email.create({ data: { tenantId: tenantA, fromAddress: 'owner@qa.local', toAddresses: [lead.email], subject, bodyText: subject, status: 'SENT' } as any });
    const old = await mk('OLD RUN EMAIL');
    const cur = await mk('THIS RUN EMAIL');
    await prisma.aiRepEvent.create({ data: { enrollmentId: en.id, tenantId: tenantA, leadId: lead.id, type: 'EMAIL_SENT', summary: 'o', emailId: old.id, createdAt: new Date('2026-11-01T15:00:00Z') } });
    await prisma.aiRepEvent.create({ data: { enrollmentId: en.id, tenantId: tenantA, leadId: lead.id, type: 'EMAIL_SENT', summary: 'c', emailId: cur.id, createdAt: new Date('2026-12-08T15:00:00Z') } });
    await questionEmail(lead.email as string, '2026-12-09T12:00:00Z');
    classifyReply.mockResolvedValue({ category: 'other', summary: 'x', answer: null, confident: false });
    await processEnrollment(en.id, NOW);
    const input = classifyReply.mock.calls[0][1] as { sent: { subject: string }[] };
    expect(input.sent.map((s) => s.subject)).toEqual(['THIS RUN EMAIL']);
  });

  it('a run\'s own AUTO_REPLIED (real logEvent, DB createdAt) counts toward its cap: two questions answered, third handed over', async () => {
    await enable({ maxPerLeadPerDay: 5 });
    const lead = await makeLead({ status: 'CONTACTED' });
    const en = await makeEnrollment(lead.id, { step: 1, startedAt: new Date('2026-12-08T00:00:00Z'), nextActionAt: new Date('2026-12-20T00:00:00Z') });
    classifyReply.mockResolvedValue({ category: 'question', summary: 'q', answer: { subject: 'Re: Q', body: 'A' }, confident: true });
    const results: string[] = [];
    for (const at of ['2026-12-09T12:00:00Z', '2026-12-09T13:00:00Z', '2026-12-09T14:00:00Z']) {
      await questionEmail(lead.email as string, at);
      await prisma.aiRepEnrollment.update({ where: { id: en.id }, data: { status: 'ACTIVE' } });
      results.push((await processEnrollment(en.id, NOW)).detail as string);
    }
    expect(results).toEqual(['auto_replied', 'auto_replied', 'handover']);
  });
});
