// QA (Phase 1 Task 7, round 3): re-verifies T7-4 (a used-up tenant daily limit
// must stop the run before any model call) with the REAL guard and the REAL
// daily counter (agent-limits, in-memory because Redis is off), plus the edges
// around it: last unit, tenant isolation, cap 0, a send racing another lead
// for the last unit, APPROVE_FIRST, and the auto-answer path.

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
        id: '11111111-1111-4111-8111-111111111111', tenantId: row.tenantId, firstName: 'Ana', lastName: 'Diaz',
        email: 'ana@acme.com', companyName: 'Acme', industry: null, website: null, productInterest: null,
        serviceType: null, notes: null, status: 'CONTACTED', timezone: 'America/Toronto', doNotContact: false,
      }),
      updateMany: async () => ({ count: 1 }),
    },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a), findMany: async () => [], create: async () => ({}) },
    email: { findMany: async () => [] },
    leadActivity: { create: async () => ({}) },
    task: { create: async () => ({}) },
    tenantSettings: { findUnique: async () => ({ timezone: 'America/Toronto' }) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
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

import { consumeLimit, readUsage } from '../../src/modules/ai-agent/agent-limits';
import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';

// Wednesday 9 December 2026, 10:00 in Toronto: inside the sending window.
const NOW = new Date('2026-12-09T15:00:00Z');
// Thursday 10 December 2026, 09:00 in Toronto: the next window start.
const NEXT_WINDOW = new Date('2026-12-10T14:00:00Z');

const settings = (over: Record<string, unknown> = {}) => ({
  enabled: true, paused: false, mode: 'AUTOPILOT', emailSteps: 4, stepGapDays: [0, 3, 7, 12],
  knowledge: { pitch: 'p', products: [{ name: 'SEO', description: 'd' }], callToAction: 'a call' },
  quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 3,
  allowPersonalEmails: false, ...over,
});
let tenantSeq = 0;
let tenant = '';
const enrollment = (over: Record<string, unknown> = {}) => ({
  id: 'en1', tenantId: tenant, leadId: '11111111-1111-4111-8111-111111111111', status: 'ACTIVE', ownerUserId: 'u1',
  ownerEmployeeId: null, product: null, productReason: null, step: 0, nextActionAt: null, lastActionAt: null,
  lastInboundAt: null, pendingDraft: null, outcome: null, stopReason: null, failureCount: 0, leaseUntil: null,
  startedAt: new Date('2026-12-01T00:00:00Z'), endedAt: null, ...over,
});
const usage = (t = tenant) => readUsage('emails', `ai-rep:${t}`);
const useUp = async (n: number, cap: number, t = tenant) => {
  for (let i = 0; i < n; i++) await consumeLimit('emails', `ai-rep:${t}`, cap);
};
const modelCalls = () => chooseProduct.mock.calls.length + writeStepEmail.mock.calls.length;
const eventTypes = () => logEvent.mock.calls.map((c) => c[1]);

beforeEach(() => {
  tenant = `tq3-${++tenantSeq}`; // a fresh tenant (fresh counter) per test
  for (const f of [enrollmentUpdate, getSettings, writeStepEmail, sendAsOwner, chooseProduct,
    getRuntimeConfig, findNewReplies, classifyReply, eventCount, notify, logEvent]) f.mockReset();
  row = enrollment();
  getSettings.mockResolvedValue(settings());
  getRuntimeConfig.mockImplementation(async () => ({ tenantId: tenant, smtp: { host: 'smtp.local', user: 'u', pass: 'p' } }));
  findNewReplies.mockResolvedValue([]);
  eventCount.mockResolvedValue(0);
  notify.mockResolvedValue({});
  logEvent.mockResolvedValue({});
  writeStepEmail.mockResolvedValue({ subject: 'Hi', bodyText: 'Body', bodyHtml: '<p>Body</p>' });
  sendAsOwner.mockResolvedValue({ id: 'sent1' });
  chooseProduct.mockResolvedValue({ product: 'SEO', reason: 'r' });
});

describe('QA round 3: T7-4 used-up tenant limit stops the run before any model call (real counter)', () => {
  it('limit used up: retry_later at the next window, no product choice, no write, no send, nothing logged', async () => {
    await useUp(3, 3);
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('retry_later');
    expect(modelCalls()).toBe(0);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled(); // spec step 7: "not now" logs nothing
    expect((row.nextActionAt as Date).getTime()).toBeGreaterThanOrEqual(NEXT_WINDOW.getTime());
    expect(row.step).toBe(0);
    expect(row.product).toBeNull();
    expect(row.leaseUntil).toBeNull();
    expect(await usage()).toBe(3); // the pre-check never counts
  });

  it('the last unit: the lead is sent, the counter reaches the cap, and the next lead pays for no model call', async () => {
    await useUp(2, 3);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(await usage()).toBe(3);
    expect(modelCalls()).toBe(2);

    chooseProduct.mockClear();
    writeStepEmail.mockClear();
    sendAsOwner.mockClear();
    row = enrollment({ id: 'en2' });
    expect((await processEnrollment('en2', NOW)).outcome).toBe('retry_later');
    expect(modelCalls()).toBe(0);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(await usage()).toBe(3);
  });

  it('a day of many due leads after the cap: every one is retry_later with zero model calls', async () => {
    await useUp(3, 3);
    for (let i = 0; i < 25; i++) {
      row = enrollment({ id: `en${i}` });
      expect((await processEnrollment(`en${i}`, NOW)).outcome).toBe('retry_later');
    }
    expect(modelCalls()).toBe(0);
    expect(eventTypes()).not.toContain('PRODUCT_CHOSEN');
    expect(await usage()).toBe(3);
  });

  it('tenant isolation: another tenant used up its limit, this tenant still sends', async () => {
    const other = `${tenant}-other`;
    await useUp(3, 3, other);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(await usage()).toBe(1);
    expect(await usage(other)).toBe(3);
  });

  it('maxPerTenantPerDay 0: nothing is written or sent', async () => {
    getSettings.mockResolvedValue(settings({ maxPerTenantPerDay: 0 }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('retry_later');
    expect(modelCalls()).toBe(0);
    expect(await usage()).toBe(0);
  });

  it('race for the last unit: another lead takes it while this email is written -> retry_later, no send, cap never passed', async () => {
    await useUp(2, 3);
    writeStepEmail.mockImplementation(async () => {
      await consumeLimit('emails', `ai-rep:${tenant}`, 3); // another worker sends meanwhile
      return { subject: 'Hi', bodyText: 'Body', bodyHtml: '<p>Body</p>' };
    });
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('retry_later');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(row.step).toBe(0);
    expect(await usage()).toBe(3);
  });

  it('APPROVE_FIRST at step 0 with the limit used up follows the spec order (guard before write)', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    await useUp(3, 3);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('retry_later');
    expect(modelCalls()).toBe(0);
    expect(row.status).toBe('ACTIVE');
  });

  it('APPROVE_FIRST drafts consume nothing, so a draft below the cap leaves the counter alone', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    await useUp(2, 3);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('draft_ready');
    expect(await usage()).toBe(2);
  });

  it('outside the sending window the window wins and the counter is not even needed', async () => {
    await useUp(3, 3);
    const night = new Date('2026-12-10T03:00:00Z'); // 22:00 Toronto
    expect((await processEnrollment('en1', night)).outcome).toBe('retry_later');
    expect(modelCalls()).toBe(0);
  });

  it('auto-answer with the tenant limit used up: handover with the draft kept, no send, counter unchanged', async () => {
    await useUp(3, 3);
    row = enrollment({ product: 'SEO', productReason: 'r' });
    findNewReplies.mockResolvedValue([{ id: 'r1', at: new Date('2026-12-09T14:00:00Z'), text: 'What does it cost?' }]);
    classifyReply.mockResolvedValue({
      category: 'question', summary: 'asks about price', confident: true,
      answer: { subject: 'Re: price', body: 'It starts at...' },
    });
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'reply', detail: 'handover' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(row.status).toBe('WAITING_HUMAN');
    expect((row.pendingDraft as { kind: string }).kind).toBe('REPLY');
    expect(await usage()).toBe(3);
  });

  it('feature off: a used-up limit is irrelevant, nothing runs and the counter is not touched', async () => {
    getSettings.mockResolvedValue(settings({ enabled: false }));
    await useUp(3, 3);
    await processEnrollment('en1', NOW);
    expect(modelCalls()).toBe(0);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(await usage()).toBe(3);
  });
});
