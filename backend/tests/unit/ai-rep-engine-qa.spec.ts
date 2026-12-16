// QA (Phase 1 Task 7, round 1): extra edge cases for the AI Sales Rep engine.
// Same mocks as ai-rep-engine.spec.ts; the timezone the engine resolves is controllable here.
let zone = 'America/Toronto';
const enrollmentFind = jest.fn();
const enrollmentUpdate = jest.fn();
const leadFind = jest.fn();
const leadUpdate = jest.fn();
const eventCount = jest.fn();
const eventFind = jest.fn();
const eventCreate = jest.fn();
const emailFind = jest.fn();
const activityCreate = jest.fn();
const getSettings = jest.fn();
const guardCheck = jest.fn();
const findNewReplies = jest.fn();
const classifyReply = jest.fn();
const chooseProduct = jest.fn();
const writeStepEmail = jest.fn();
const sendAsOwner = jest.fn();
const logEvent = jest.fn();
const isSuppressed = jest.fn();
const suppress = jest.fn();
const notify = jest.fn();
const taskCreate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: {
      findUnique: (...a: unknown[]) => enrollmentFind(...a),
      updateMany: (...a: unknown[]) => enrollmentUpdate(...a),
    },
    lead: { findFirst: (...a: unknown[]) => leadFind(...a), updateMany: (...a: unknown[]) => leadUpdate(...a) },
    aiRepEvent: {
      count: (...a: unknown[]) => eventCount(...a),
      findMany: (...a: unknown[]) => eventFind(...a),
      create: (...a: unknown[]) => eventCreate(...a),
    },
    email: { findMany: (...a: unknown[]) => emailFind(...a) },
    leadActivity: { create: (...a: unknown[]) => activityCreate(...a) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({ getSettings: (...a: unknown[]) => getSettings(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.guard', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.guard');
  return {
    ...actual,
    addWorkingDays: actual.addWorkingDays,
    resolveTimeZone: async () => zone,
    check: (...a: unknown[]) => guardCheck(...a),
  };
});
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
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({
  outreachService: { isSuppressed: (...a: unknown[]) => isSuppressed(...a), suppress: (...a: unknown[]) => suppress(...a) },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: (...a: unknown[]) => notify(...a) },
}));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: (...a: unknown[]) => taskCreate(...a) } }));

import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';

const TENANT = 't1';
const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
// Wednesday 9 December 2026, 15:00 UTC (10:00 in Toronto).
const NOW = new Date('2026-12-09T15:00:00Z');

const knowledge = {
  pitch: 'We build fast websites.',
  products: [{ name: 'Website design', description: 'Sites' }, { name: 'SEO', description: 'Rank' }],
  callToAction: 'a 15 minute call',
  neverSay: ['discounts'],
};

function settings(over: Record<string, unknown> = {}) {
  return {
    enabled: true, paused: false, mode: 'AUTOPILOT', knowledge, emailSteps: 4, stepGapDays: [0, 3, 7, 12],
    quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100,
    allowPersonalEmails: false, ...over,
  };
}

function enrollment(over: Record<string, unknown> = {}) {
  return {
    id: 'en1', tenantId: TENANT, leadId: LEAD_ID, status: 'ACTIVE', ownerUserId: 'u1', ownerEmployeeId: EMP_ID,
    product: 'Website design', productReason: 'fits', step: 1, nextActionAt: new Date('2026-12-09T14:00:00Z'),
    lastActionAt: null, lastInboundAt: null, pendingDraft: null, outcome: null, stopReason: null, failureCount: 0,
    leaseUntil: new Date('2026-12-09T15:05:00Z'), startedAt: new Date('2026-12-01T00:00:00Z'), endedAt: null, ...over,
  };
}

function lead(over: Record<string, unknown> = {}) {
  return {
    id: LEAD_ID, tenantId: TENANT, firstName: 'Ana', lastName: 'Diaz', email: 'ana@acme.com', companyName: 'Acme',
    industry: null, website: null, productInterest: null, serviceType: null, notes: null, status: 'CONTACTED',
    timezone: 'America/Toronto', doNotContact: false, ...over,
  };
}

const reply = { id: 'm9', subject: 'Re: hello', bodyText: 'Tell me more', at: new Date('2026-12-09T13:00:00Z') };
const classification = (category: string, over: Record<string, unknown> = {}) => ({
  category, summary: `They said ${category}`, answer: null, confident: false, ...over,
});

/** The merged data of every enrollment update, in order. */
const updates = () => enrollmentUpdate.mock.calls.map((c) => c[0].data);
const lastUpdate = () => updates()[updates().length - 1];
const loggedTypes = () => logEvent.mock.calls.map((c) => c[1]);

beforeEach(() => {
  for (const fn of [enrollmentFind, enrollmentUpdate, leadFind, leadUpdate, eventCount, eventFind, eventCreate, emailFind,
    activityCreate, getSettings, guardCheck, findNewReplies, classifyReply, chooseProduct, writeStepEmail, sendAsOwner,
    logEvent, isSuppressed, suppress, notify, taskCreate]) fn.mockReset();
  enrollmentFind.mockResolvedValue(enrollment());
  enrollmentUpdate.mockResolvedValue({ count: 1 });
  leadFind.mockResolvedValue(lead());
  leadUpdate.mockResolvedValue({ count: 1 });
  eventCount.mockResolvedValue(0);
  eventFind.mockResolvedValue([]);
  emailFind.mockResolvedValue([]);
  getSettings.mockResolvedValue(settings());
  guardCheck.mockResolvedValue({ ok: true });
  findNewReplies.mockResolvedValue([]);
  isSuppressed.mockResolvedValue(false);
  chooseProduct.mockResolvedValue({ product: 'SEO', reason: 'Needs rank' });
  writeStepEmail.mockResolvedValue({ subject: 'Hi Ana', bodyText: 'Body', bodyHtml: '<p>Body</p>', product: 'Website design', productReason: 'fits' });
  sendAsOwner.mockResolvedValue({ id: 'sent1' });
  logEvent.mockResolvedValue({});
  notify.mockResolvedValue({});
  taskCreate.mockResolvedValue({ id: 'task1' });
});

beforeEach(() => {
  zone = 'America/Toronto';
  emailFind.mockResolvedValue([]);
});

const QUESTION_OK = () => classification('question', { answer: { subject: 'Re: q', body: 'Answer from knowledge.' }, confident: true });

describe('QA: load and feature-off', () => {
  it('disabled settings: no lead lookup, no reply lookup, no model call, lease still cleared', async () => {
    getSettings.mockResolvedValue(settings({ enabled: false }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('disabled');
    expect(leadFind).not.toHaveBeenCalled();
    expect(classifyReply).not.toHaveBeenCalled();
    expect(chooseProduct).not.toHaveBeenCalled();
    expect(writeStepEmail).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
    expect(lastUpdate().leaseUntil).toBeNull();
    expect(lastUpdate().status).toBeUndefined();
  });

  it('loads settings for the enrollment tenant only', async () => {
    await processEnrollment('en1', NOW);
    expect(getSettings).toHaveBeenCalledWith(TENANT);
  });

  it.each(['COMPLETED', 'STOPPED'])('%s enrollment: nothing runs, a left-over lease is cleared', async (status) => {
    enrollmentFind.mockResolvedValue(enrollment({ status }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('finished');
    expect(getSettings).not.toHaveBeenCalled();
    expect(findNewReplies).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(updates()).toHaveLength(1);
    expect(lastUpdate().leaseUntil).toBeNull();
  });

  it('COMPLETED enrollment without a lease: no write at all', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ status: 'COMPLETED', leaseUntil: null }));
    await processEnrollment('en1', NOW);
    expect(enrollmentUpdate).not.toHaveBeenCalled();
  });
});

describe('QA: stop checks', () => {
  it('a lead in another tenant is treated as missing (tenant isolation)', async () => {
    // The engine must query with the enrollment's tenant; a lead with the same id elsewhere is invisible.
    leadFind.mockImplementation(async (args: { where: { tenantId: string } }) => (args.where.tenantId === TENANT ? null : lead({ tenantId: 'other' })));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'stopped', detail: 'lead_missing' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(eventCreate.mock.calls[0][0].data).toMatchObject({ tenantId: TENANT, type: 'STOPPED', enrollmentId: 'en1' });
  });

  it('stop checks run before replies: a do-not-contact lead with a pending reply is not classified', async () => {
    leadFind.mockResolvedValue(lead({ doNotContact: true }));
    findNewReplies.mockResolvedValue([reply]);
    await processEnrollment('en1', NOW);
    expect(findNewReplies).not.toHaveBeenCalled();
    expect(classifyReply).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT', nextActionAt: null, endedAt: NOW });
  });

  it.each([null, ''])('lead email %p: stops UNREACHABLE without touching the do-not-email list', async (email) => {
    leadFind.mockResolvedValue(lead({ email }));
    expect((await processEnrollment('en1', NOW)).detail).toBe('no_email');
    expect(isSuppressed).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'UNREACHABLE' });
  });

  it('suppression is checked with the trimmed address and the enrollment tenant', async () => {
    leadFind.mockResolvedValue(lead({ email: '  Ana@Acme.com ' }));
    await processEnrollment('en1', NOW);
    expect(isSuppressed).toHaveBeenCalledWith(TENANT, 'Ana@Acme.com');
  });

  it.each(['NEW', 'CONTACTED', 'QUALIFIED', 'NO_RESPONSE', 'FUTURE_FOLLOW_UP'])('open status %s is not stopped', async (status) => {
    leadFind.mockResolvedValue(lead({ status }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
  });

  it('a stop is logged through logEvent (timeline + audit) with the reason', async () => {
    leadFind.mockResolvedValue(lead({ status: 'WON' }));
    await processEnrollment('en1', NOW);
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'en1' }), 'STOPPED', expect.stringContaining('WON'), expect.anything());
  });
});

describe('QA: reply table edge cases', () => {
  beforeEach(() => findNewReplies.mockResolvedValue([reply]));

  it('an unknown category from bad AI output is a handover, never a send', async () => {
    classifyReply.mockResolvedValue({ category: 'banana', summary: '', answer: { subject: 'x', body: 'y' }, confident: true });
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('reply');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', lastInboundAt: reply.at });
  });

  it('empty summary still produces readable event text', async () => {
    classifyReply.mockResolvedValue(classification('other', { summary: '' }));
    await processEnrollment('en1', NOW);
    expect(logEvent.mock.calls[0][2]).toContain('The lead replied');
  });

  it('question, confident but no answer: handover without a draft, no send', async () => {
    classifyReply.mockResolvedValue(classification('question', { answer: null, confident: true }));
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(guardCheck).not.toHaveBeenCalled();
    expect(lastUpdate().status).toBe('WAITING_HUMAN');
    expect(lastUpdate().pendingDraft).toBeUndefined();
  });

  it.each(['PENDING_APPROVAL', 'PAUSED', 'WAITING_HUMAN'])('question while %s: never auto-answered', async (status) => {
    enrollmentFind.mockResolvedValue(enrollment({ status }));
    classifyReply.mockResolvedValue(QUESTION_OK());
    await processEnrollment('en1', NOW);
    expect(guardCheck).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', pendingDraft: { subject: 'Re: q', bodyText: 'Answer from knowledge.', kind: 'REPLY' } });
  });

  it('question with more than 2 earlier auto-answers is still a handover', async () => {
    eventCount.mockResolvedValue(7);
    classifyReply.mockResolvedValue(QUESTION_OK());
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('question, guard STOP (e.g. personal address): no send, stopped with the outcome, reply marked handled', async () => {
    guardCheck.mockResolvedValue({ ok: false, block: 'STOP', reason: 'Personal email address', outcome: 'UNREACHABLE' });
    classifyReply.mockResolvedValue(QUESTION_OK());
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(updates().some((u) => u.lastInboundAt === reply.at)).toBe(true);
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'UNREACHABLE' });
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'SKIPPED', 'STOPPED']);
  });

  it('question, guard PAUSE (mailbox gone): no send, a person gets the draft', async () => {
    guardCheck.mockResolvedValue({ ok: false, block: 'PAUSE', reason: 'No mailbox' });
    classifyReply.mockResolvedValue(QUESTION_OK());
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', lastInboundAt: reply.at });
    expect(lastUpdate().pendingDraft).toMatchObject({ kind: 'REPLY' });
  });

  it('question, auto-answer send fails: error recorded, reply not marked handled (so it is retried), no AUTO_REPLIED', async () => {
    classifyReply.mockResolvedValue(QUESTION_OK());
    sendAsOwner.mockRejectedValue(new Error('SMTP 421'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(loggedTypes()).not.toContain('AUTO_REPLIED');
    expect(updates().some((u) => u.lastInboundAt)).toBe(false);
    expect(lastUpdate().failureCount).toBe(1);
  });

  it('a due step is never sent in the same run as a reply (out of office on a due enrollment)', async () => {
    classifyReply.mockResolvedValue(classification('out_of_office'));
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: new Date('2026-12-01T00:00:00Z') }));
    await processEnrollment('en1', NOW);
    expect(writeStepEmail).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('out_of_office on a Friday in Toronto moves to Wednesday, same local time (skips the weekend)', async () => {
    const friday = new Date('2026-12-11T15:00:00Z'); // Fri 10:00 Toronto
    classifyReply.mockResolvedValue(classification('out_of_office'));
    await processEnrollment('en1', friday);
    expect(lastUpdate().nextActionAt.toISOString()).toBe('2026-12-16T15:00:00.000Z');
  });

  it('out_of_office uses the lead timezone: Friday evening UTC is already Saturday in Kolkata', async () => {
    zone = 'Asia/Kolkata';
    const fri = new Date('2026-12-11T20:00:00Z'); // Sat 01:30 IST
    classifyReply.mockResolvedValue(classification('out_of_office'));
    await processEnrollment('en1', fri);
    // Mon, Tue, Wed are the 3 working days after Saturday: Wed 16 Dec 01:30 IST = Tue 15 Dec 20:00 UTC.
    expect(lastUpdate().nextActionAt.toISOString()).toBe('2026-12-15T20:00:00.000Z');
  });

  it('question answered on a Friday: next email at least 2 working days later (Tuesday)', async () => {
    const friday = new Date('2026-12-11T15:00:00Z');
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: new Date('2026-12-12T15:00:00Z') }));
    classifyReply.mockResolvedValue(QUESTION_OK());
    await processEnrollment('en1', friday);
    expect(lastUpdate().nextActionAt.toISOString()).toBe('2026-12-15T15:00:00.000Z');
  });

  it('unsubscribe: suppresses the lead address and never sends', async () => {
    leadFind.mockResolvedValue(lead({ email: 'ANA@acme.com' }));
    classifyReply.mockResolvedValue(classification('unsubscribe'));
    await processEnrollment('en1', NOW);
    expect(suppress).toHaveBeenCalledWith(TENANT, 'ANA@acme.com', 'UNSUBSCRIBED', 'ai-rep');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT', nextActionAt: null });
  });

  it('a huge reply is cut to 3,000 characters before classification', async () => {
    findNewReplies.mockResolvedValue([{ ...reply, bodyText: 'x'.repeat(50_000) }]);
    classifyReply.mockResolvedValue(classification('other'));
    await processEnrollment('en1', NOW);
    expect(classifyReply.mock.calls[0][1].reply.length).toBeLessThanOrEqual(3000);
    expect(classifyReply.mock.calls[0][0]).toBe(TENANT);
  });

  it('lastInboundAt is the newest reply time even with several replies', async () => {
    const older = { id: 'a', subject: 's', bodyText: 'b', at: new Date('2026-12-05T00:00:00Z') };
    findNewReplies.mockResolvedValue([older, reply]);
    classifyReply.mockResolvedValue(classification('wrong_person'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().lastInboundAt).toEqual(reply.at);
    expect(logEvent.mock.calls[0][3].emailId).toBe('m9');
  });

  it('interested: owner task works for an unassigned owner (no employee id)', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ ownerEmployeeId: null }));
    classifyReply.mockResolvedValue(classification('interested'));
    await processEnrollment('en1', NOW);
    expect(taskCreate).toHaveBeenCalledWith(TENANT, expect.objectContaining({ priority: 'HIGH', assignedToId: null, leadId: LEAD_ID }), undefined);
  });

  it('interested: a task or notification failure does not break the handover', async () => {
    taskCreate.mockRejectedValue(new Error('task db down'));
    notify.mockRejectedValue(new Error('notify down'));
    classifyReply.mockResolvedValue(classification('interested'));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('reply');
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
  });

  it('interested: the HOT update is tenant scoped', async () => {
    classifyReply.mockResolvedValue(classification('meeting_request'));
    await processEnrollment('en1', NOW);
    for (const c of leadUpdate.mock.calls) expect(c[0].where.tenantId).toBe(TENANT);
  });
});

describe('QA: status gate, due and step timing', () => {
  it('ACTIVE with no nextActionAt is due', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: null }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
  });

  it('nextActionAt exactly now is due', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: NOW }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
  });

  it('not due: nextActionAt is left alone', async () => {
    const later = new Date('2026-12-10T00:00:00Z');
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: later }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().nextActionAt).toBeUndefined();
  });

  it.each([
    [1, 3],
    [2, 4],
    [3, 5],
  ])('after email %i of 4 (gaps 0,3,7,12) the next one is %i days later', async (sentBefore, days) => {
    enrollmentFind.mockResolvedValue(enrollment({ step: sentBefore - 1 }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().step).toBe(sentBefore);
    expect(lastUpdate().nextActionAt).toEqual(new Date(NOW.getTime() + days * 86400000));
  });

  it('one-step sequence: after the only email, closing waits a fallback gap (not zero)', async () => {
    getSettings.mockResolvedValue(settings({ emailSteps: 1, stepGapDays: [0] }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 0 }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().step).toBe(1);
    expect(lastUpdate().nextActionAt.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it('emailSteps lowered below the current step: completes, sends nothing', async () => {
    getSettings.mockResolvedValue(settings({ emailSteps: 2, stepGapDays: [0, 3] }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 3 }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('completed');
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('a not-due ACTIVE enrollment that finished all steps is not closed early', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 4, nextActionAt: new Date('2026-12-12T00:00:00Z') }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('not_due');
    expect(leadUpdate).not.toHaveBeenCalled();
  });

  it('the sent step clears pendingDraft and only moves a NEW lead to CONTACTED', async () => {
    leadFind.mockResolvedValue(lead({ status: 'QUALIFIED' }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toHaveProperty('pendingDraft');
    expect(leadUpdate).toHaveBeenCalledWith({ where: { id: LEAD_ID, tenantId: TENANT, status: 'NEW' }, data: { status: 'CONTACTED' } });
  });

  it('the guard is called with the enrollment settings and the run time', async () => {
    getSettings.mockResolvedValue(settings({ sendDays: [0, 6], maxPerLeadPerDay: 3 }));
    await processEnrollment('en1', NOW);
    expect(guardCheck).toHaveBeenCalledWith(
      expect.objectContaining({ sendDays: [0, 6], maxPerLeadPerDay: 3, enabled: true, paused: false }),
      expect.objectContaining({ id: 'en1', tenantId: TENANT, ownerUserId: 'u1' }),
      expect.objectContaining({ id: LEAD_ID }),
      NOW,
    );
  });

  it('a bad sendDays value in the settings JSON falls back to weekdays instead of crashing', async () => {
    getSettings.mockResolvedValue(settings({ sendDays: 'oops' }));
    await processEnrollment('en1', NOW);
    expect(guardCheck.mock.calls[0][0].sendDays).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('QA: approve-first', () => {
  it('APPROVE_FIRST step 0 with a product already chosen: no new product, draft only', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 0 }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('draft_ready');
    expect(chooseProduct).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(leadUpdate).not.toHaveBeenCalled();
    expect(lastUpdate().step).toBeUndefined();
  });

  it('APPROVE_FIRST: the guard is not-now: no draft is written', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 0 }));
    guardCheck.mockResolvedValue({ ok: false, retryAt: new Date('2026-12-10T14:00:00Z') });
    await processEnrollment('en1', NOW);
    expect(writeStepEmail).not.toHaveBeenCalled();
  });
});

describe('QA: failure path', () => {
  it('the ERROR event has no stack, collapses whitespace and is capped', async () => {
    const err = new Error(`line one\n\n   line two ${'z'.repeat(1000)}`);
    err.stack = 'Error: x\n    at /srv/app/secret.ts:10:5';
    writeStepEmail.mockRejectedValue(err);
    await processEnrollment('en1', NOW);
    const call = logEvent.mock.calls.find((c) => c[1] === 'ERROR')!;
    expect(call[2]).not.toContain('\n');
    expect(call[2]).toContain('line one line two');
    expect(call[2].length).toBeLessThanOrEqual('AI Sales Rep error: '.length + 300);
    expect(JSON.stringify(call)).not.toContain('secret.ts');
  });

  it('a non-Error throw is recorded as Unknown error', async () => {
    writeStepEmail.mockRejectedValue('boom');
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(logEvent.mock.calls.find((c) => c[1] === 'ERROR')![2]).toBe('AI Sales Rep error: Unknown error');
  });

  it('settings load failure is a recorded failure, not a crash', async () => {
    getSettings.mockRejectedValue(new Error('db down'));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(lastUpdate()).toMatchObject({ failureCount: 1, leaseUntil: null });
  });

  it('a failure after the send never rolls the step back (no double send)', async () => {
    logEvent.mockImplementation(async (_e: unknown, type: string) => {
      if (type === 'EMAIL_SENT') throw new Error('event write failed');
      return {};
    });
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(updates().some((u) => u.step === 2)).toBe(true);
    for (const u of updates().slice(updates().findIndex((x) => x.step === 2) + 1)) expect(u.step).toBeUndefined();
  });

  it('two failures in a row do not pause', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ failureCount: 1 }));
    writeStepEmail.mockRejectedValue(new Error('x'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ failureCount: 2 });
    expect(lastUpdate().status).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it('the owner is notified once at the 3rd failure, not again on every later failure', async () => {
    // Already paused after 3 errors; the worker still checks PAUSED rows for replies every few minutes.
    enrollmentFind.mockResolvedValue(enrollment({ status: 'PAUSED', failureCount: 3, stopReason: 'Paused after 3 errors in a row' }));
    findNewReplies.mockRejectedValue(new Error('db timeout'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().failureCount).toBe(4);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a failure on a disabled tenant path still clears the lease', async () => {
    getSettings.mockResolvedValue(settings({ enabled: false }));
    enrollmentUpdate.mockRejectedValueOnce(new Error('write failed')).mockResolvedValue({ count: 1 });
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    expect(lastUpdate().leaseUntil).toBeNull();
  });
});
