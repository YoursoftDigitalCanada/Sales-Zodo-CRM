// QA (Phase 1 Task 7, round 2): re-verifies the round-1 fixes T7-1 (tenant
// daily limit only on a real send) and T7-2 (owner notified once on pause)
// with the REAL guard and a stateful enrollment row, and probes the new
// two-step guard (pre-check without the tenant limit, then a send check).

const consumeLimit = jest.fn();
const readUsage = jest.fn();
const enrollmentUpdate = jest.fn();
const getSettings = jest.fn();
const writeStepEmail = jest.fn();
const sendAsOwner = jest.fn();
const chooseProduct = jest.fn();
const getRuntimeConfig = jest.fn();
const findNewReplies = jest.fn();
const classifyReply = jest.fn();
const eventCount = jest.fn();
const notify = jest.fn();
const logEvent = jest.fn();

// A stateful enrollment row: updateMany applies its patch, findUnique returns a copy.
let row: Record<string, unknown> = {};

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: {
      findUnique: async () => ({ ...row }),
      updateMany: async (args: { data: Record<string, unknown> }) => {
        enrollmentUpdate(args);
        row = { ...row, ...args.data };
        return { count: 1 };
      },
    },
    lead: {
      findFirst: async () => ({
        id: '11111111-1111-4111-8111-111111111111', tenantId: 't1', firstName: 'Ana', lastName: 'Diaz', email: 'ana@acme.com',
        companyName: 'Acme', industry: null, website: null, productInterest: null, serviceType: null, notes: null,
        status: 'CONTACTED', timezone: 'America/Toronto', doNotContact: false,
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
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: (...a: unknown[]) => notify(...a) },
}));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: async () => ({}) } }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => {
  const actual = jest.requireActual('../../src/modules/ai-agent/outreach.service');
  return { ...actual, outreachService: { isSuppressed: async () => false, suppress: async () => undefined } };
});

import { TooManyRequestsError } from '../../src/common/errors/HttpErrors';
import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';

// Wednesday 9 December 2026, 10:00 in Toronto: inside the sending window.
const NOW = new Date('2026-12-09T15:00:00Z');

const settings = (over: Record<string, unknown> = {}) => ({
  enabled: true, paused: false, mode: 'AUTOPILOT', emailSteps: 4, stepGapDays: [0, 3, 7, 12],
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

const pauseNotes = () =>
  notify.mock.calls.filter((c) => (c[0] as { title: string }).title === 'AI Sales Rep paused a lead').length;
const lastPatch = () => enrollmentUpdate.mock.calls[enrollmentUpdate.mock.calls.length - 1][0].data;

beforeEach(() => {
  for (const f of [consumeLimit, readUsage, enrollmentUpdate, getSettings, writeStepEmail, sendAsOwner, chooseProduct,
    getRuntimeConfig, findNewReplies, classifyReply, eventCount, notify, logEvent]) f.mockReset();
  row = enrollment();
  consumeLimit.mockResolvedValue(undefined);
  readUsage.mockResolvedValue(0);
  getSettings.mockResolvedValue(settings());
  getRuntimeConfig.mockResolvedValue({ tenantId: 't1', smtp: { host: 'smtp.local', user: 'u', pass: 'p' } });
  findNewReplies.mockResolvedValue([]);
  eventCount.mockResolvedValue(0);
  notify.mockResolvedValue({});
  logEvent.mockResolvedValue({});
  writeStepEmail.mockResolvedValue({ subject: 'Hi', bodyText: 'Body', bodyHtml: '<p>Body</p>', product: 'SEO', productReason: 'r' });
  sendAsOwner.mockResolvedValue({ id: 'sent1' });
  chooseProduct.mockResolvedValue({ product: 'SEO', reason: 'r' });
});

describe('QA round 2: T7-1 tenant daily limit counts real sends only', () => {
  it('APPROVE_FIRST at step 1 (not the first email) sends and consumes exactly one unit', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    row = enrollment({ step: 1 });
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(sendAsOwner).toHaveBeenCalledTimes(1);
    expect(consumeLimit).toHaveBeenCalledTimes(1);
    expect(consumeLimit).toHaveBeenCalledWith('emails', 'ai-rep:t1', 100);
  });

  it('20 leads in APPROVE_FIRST produce 20 drafts and consume nothing', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST', maxPerTenantPerDay: 5 }));
    for (let i = 0; i < 20; i++) {
      row = enrollment({ id: `en${i}` });
      expect((await processEnrollment(`en${i}`, NOW)).outcome).toBe('draft_ready');
    }
    expect(consumeLimit).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('chooseProduct failure (bad AI output) consumes nothing', async () => {
    row = enrollment({ product: null, productReason: null });
    chooseProduct.mockRejectedValue(new Error('unparsable model answer'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(consumeLimit).not.toHaveBeenCalled();
  });

  it('a confident auto-answer to a question consumes exactly one unit (it is a real send)', async () => {
    findNewReplies.mockResolvedValue([{ id: 'r1', subject: 'Q', bodyText: 'How long?', at: new Date('2026-12-09T14:00:00Z') }]);
    classifyReply.mockResolvedValue({ category: 'question', summary: 'how long', answer: { subject: 'Re: Q', body: '4 weeks' }, confident: true });
    expect(await processEnrollment('en1', NOW)).toEqual({ outcome: 'reply', detail: 'auto_replied' });
    expect(consumeLimit).toHaveBeenCalledTimes(1);
  });

  it('an unconfident question (handover) consumes nothing', async () => {
    findNewReplies.mockResolvedValue([{ id: 'r1', subject: 'Q', bodyText: 'Price?', at: new Date('2026-12-09T14:00:00Z') }]);
    classifyReply.mockResolvedValue({ category: 'question', summary: 'price', answer: { subject: 'Re', body: 'maybe' }, confident: false });
    expect((await processEnrollment('en1', NOW)).detail).toBe('handover');
    expect(consumeLimit).not.toHaveBeenCalled();
  });

  it('limit reached only at the send check: the product chosen in this run is kept on the row', async () => {
    row = enrollment({ product: null, productReason: null });
    consumeLimit.mockRejectedValue(new TooManyRequestsError('limit'));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('retry_later');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastPatch()).toMatchObject({ product: 'SEO', leaseUntil: null });
    expect(row.step).toBe(0);
    // Next window: Thursday 10 Dec 09:00 Toronto = 14:00 UTC, plus 0-40 minutes.
    const retry = new Date(r.detail as string).getTime();
    expect(retry).toBeGreaterThanOrEqual(Date.parse('2026-12-10T14:00:00Z'));
    expect(retry).toBeLessThanOrEqual(Date.parse('2026-12-10T14:40:00Z'));
  });

  it('tenant limit already used up: decision step 7 (guard) says "not now" BEFORE the product and write model calls', async () => {
    // Spec order: 7 guard (incl. check 8 tenant limit -> retryAt next window), then 8 product, 9 write.
    // With the limit exhausted, no model call should be paid for an email that is then thrown away.
    row = enrollment({ product: null, productReason: null });
    readUsage.mockResolvedValue(100); // the day's 100 tenant sends are already used
    consumeLimit.mockRejectedValue(new TooManyRequestsError('limit'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('retry_later');
    expect(chooseProduct).not.toHaveBeenCalled();
    expect(writeStepEmail).not.toHaveBeenCalled();
    expect(consumeLimit).not.toHaveBeenCalled();
    expect(readUsage).toHaveBeenCalledWith('emails', 'ai-rep:t1');
  });

  it('a send failure after the send check is an error and the step does not move', async () => {
    sendAsOwner.mockRejectedValue(new Error('SMTP down'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(row.step).toBe(0);
    expect(row.failureCount).toBe(1);
  });
});

describe('QA round 2: T7-2 owner notified once when errors pause a lead', () => {
  it('a lasting error over 10 ticks: paused at the 3rd, exactly one notification', async () => {
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    for (let i = 0; i < 10; i++) {
      expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    }
    expect(row.status).toBe('PAUSED');
    expect(row.failureCount).toBe(10);
    expect(pauseNotes()).toBe(1);
  });

  it('the notification is sent on the 3rd failure itself, not the 2nd', async () => {
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    await processEnrollment('en1', NOW);
    await processEnrollment('en1', NOW);
    expect(pauseNotes()).toBe(0);
    expect(row.status).toBe('ACTIVE');
    await processEnrollment('en1', NOW);
    expect(pauseNotes()).toBe(1);
    expect(row).toMatchObject({ status: 'PAUSED', failureCount: 3, leaseUntil: null });
    expect(String(row.stopReason)).toContain('3 errors');
  });

  it('WAITING_HUMAN row with failing reply checks: one notification only', async () => {
    row = enrollment({ status: 'WAITING_HUMAN' });
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    for (let i = 0; i < 6; i++) await processEnrollment('en1', NOW);
    expect(pauseNotes()).toBe(1);
  });

  it('a success in between resets the count: a new run of 3 failures notifies again (once)', async () => {
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    for (let i = 0; i < 4; i++) await processEnrollment('en1', NOW);
    expect(pauseNotes()).toBe(1);
    findNewReplies.mockResolvedValue([]);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('waiting');
    expect(row.failureCount).toBe(0);
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    for (let i = 0; i < 5; i++) await processEnrollment('en1', NOW);
    expect(pauseNotes()).toBe(2);
  });

  it('every failure still writes an ERROR event and moves nextActionAt 15 minutes on', async () => {
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    for (let i = 0; i < 5; i++) await processEnrollment('en1', NOW);
    const errors = logEvent.mock.calls.filter((c) => c[1] === 'ERROR');
    expect(errors).toHaveLength(5);
    expect((row.nextActionAt as Date).toISOString()).toBe(new Date(NOW.getTime() + 15 * 60_000).toISOString());
  });
});
