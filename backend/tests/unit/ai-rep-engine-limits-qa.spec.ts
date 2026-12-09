// QA (Phase 1 Task 7, round 1): the engine with the REAL guard, to check the
// per-tenant daily limit is consumed only when an email is really sent
// ("Consume this only when about to send", PHASE_1_FOUNDATION_EMAIL.md, guard check 8).

const consumeLimit = jest.fn();
const readUsage = jest.fn();
const enrollmentFind = jest.fn();
const enrollmentUpdate = jest.fn();
const getSettings = jest.fn();
const writeStepEmail = jest.fn();
const sendAsOwner = jest.fn();
const chooseProduct = jest.fn();
const getRuntimeConfig = jest.fn();
const findNewReplies = jest.fn();
const classifyReply = jest.fn();
const eventCount = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: { findUnique: (...a: unknown[]) => enrollmentFind(...a), updateMany: (...a: unknown[]) => enrollmentUpdate(...a) },
    lead: {
      findFirst: async () => ({
        id: '11111111-1111-4111-8111-111111111111', tenantId: 't1', firstName: 'Ana', lastName: 'Diaz', email: 'ana@acme.com',
        companyName: 'Acme', industry: null, website: null, productInterest: null, serviceType: null, notes: null,
        status: 'NEW', timezone: 'America/Toronto', doNotContact: false,
      }),
      updateMany: async () => ({ count: 1 }),
    },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a), findMany: async () => [], create: async () => ({}) },
    email: { findMany: async () => [] },
    leadActivity: { create: async () => ({}) },
    tenantSettings: { findUnique: async () => ({ timezone: 'America/Toronto' }) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-limits', () => ({
  consumeLimit: (...a: unknown[]) => consumeLimit(...a),
  readUsage: (...a: unknown[]) => readUsage(...a),
}));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: (...a: unknown[]) => getRuntimeConfig(...a) },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({ getSettings: (...a: unknown[]) => getSettings(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.replies', () => ({
  findNewReplies: (...a: unknown[]) => findNewReplies(...a),
  classifyReply: (...a: unknown[]) => classifyReply(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  chooseProduct: (...a: unknown[]) => chooseProduct(...a),
  writeStepEmail: (...a: unknown[]) => writeStepEmail(...a),
  sendAsOwner: (...a: unknown[]) => sendAsOwner(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: async () => ({}) }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: async () => ({}) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: async () => ({}) } }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => {
  const actual = jest.requireActual('../../src/modules/ai-agent/outreach.service');
  return { ...actual, outreachService: { isSuppressed: async () => false, suppress: async () => undefined } };
});

import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';

// Wednesday 9 December 2026, 10:00 in Toronto: inside the sending window.
const NOW = new Date('2026-12-09T15:00:00Z');

const settings = (over: Record<string, unknown> = {}) => ({
  enabled: true, paused: false, mode: 'APPROVE_FIRST', emailSteps: 4, stepGapDays: [0, 3, 7, 12],
  knowledge: { pitch: 'p', products: [{ name: 'SEO', description: 'd' }], callToAction: 'a call' },
  quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100,
  allowPersonalEmails: false, ...over,
});
const enrollment = (over: Record<string, unknown> = {}) => ({
  id: 'en1', tenantId: 't1', leadId: '11111111-1111-4111-8111-111111111111', status: 'ACTIVE', ownerUserId: 'u1',
  ownerEmployeeId: null, product: 'SEO', productReason: 'r', step: 0, nextActionAt: null, lastActionAt: null,
  lastInboundAt: null, pendingDraft: null, outcome: null, stopReason: null, failureCount: 0, leaseUntil: null,
  startedAt: new Date('2026-12-01T00:00:00Z'), endedAt: null, ...over,
});

beforeEach(() => {
  for (const f of [consumeLimit, readUsage, enrollmentFind, enrollmentUpdate, getSettings, writeStepEmail, sendAsOwner, chooseProduct,
    getRuntimeConfig, findNewReplies, classifyReply, eventCount]) f.mockReset();
  consumeLimit.mockResolvedValue(undefined);
  readUsage.mockResolvedValue(0);
  enrollmentFind.mockResolvedValue(enrollment());
  enrollmentUpdate.mockResolvedValue({ count: 1 });
  getRuntimeConfig.mockResolvedValue({ tenantId: 't1', smtp: { host: 'smtp.local', user: 'u', pass: 'p' } });
  findNewReplies.mockResolvedValue([]);
  eventCount.mockResolvedValue(0);
  writeStepEmail.mockResolvedValue({ subject: 'Hi', bodyText: 'Body', bodyHtml: '<p>Body</p>', product: 'SEO', productReason: 'r' });
  sendAsOwner.mockResolvedValue({ id: 'sent1' });
  chooseProduct.mockResolvedValue({ product: 'SEO', reason: 'r' });
});

describe('QA: tenant daily limit with the real guard', () => {
  it('AUTOPILOT send consumes exactly one unit of the tenant limit', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'AUTOPILOT' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(consumeLimit).toHaveBeenCalledTimes(1);
    expect(consumeLimit).toHaveBeenCalledWith('emails', 'ai-rep:t1', 100);
  });

  it('APPROVE_FIRST step 0 only stores a draft, so it must NOT consume the tenant daily send limit', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('draft_ready');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(consumeLimit).not.toHaveBeenCalled();
  });

  it('a write failure (model down) must not use up the tenant daily send limit', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'AUTOPILOT' }));
    writeStepEmail.mockRejectedValue(new Error('model down'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(consumeLimit).not.toHaveBeenCalled();
  });

  it('outside the sending window (Saturday) nothing is consumed and the retry is the next Monday window', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'AUTOPILOT' }));
    const saturday = new Date('2026-12-12T15:00:00Z');
    const r = await processEnrollment('en1', saturday);
    expect(r.outcome).toBe('retry_later');
    expect(consumeLimit).not.toHaveBeenCalled();
    const retry = new Date(r.detail as string);
    // Monday 14 Dec 09:00 Toronto = 14:00 UTC, plus 0-40 minutes.
    expect(retry.getTime()).toBeGreaterThanOrEqual(Date.parse('2026-12-14T14:00:00Z'));
    expect(retry.getTime()).toBeLessThanOrEqual(Date.parse('2026-12-14T14:40:00Z'));
  });

  it('mailbox not connected: paused, nothing sent, nothing consumed', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'AUTOPILOT' }));
    getRuntimeConfig.mockRejectedValue(new Error('no mailbox'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('blocked');
    const last = enrollmentUpdate.mock.calls[enrollmentUpdate.mock.calls.length - 1][0].data;
    expect(last.status).toBe('PAUSED');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(consumeLimit).not.toHaveBeenCalled();
  });

  it('tenant limit reached: retry at the next window, no send', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'AUTOPILOT' }));
    const { TooManyRequestsError } = jest.requireActual('../../src/common/errors/HttpErrors');
    consumeLimit.mockRejectedValue(new TooManyRequestsError('limit'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('retry_later');
    expect(sendAsOwner).not.toHaveBeenCalled();
  });
});
