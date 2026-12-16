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
    resolveTimeZone: async () => 'America/Toronto',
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

describe('every update clears the lease and is tenant scoped', () => {
  it('uses the tenant in the where and sets leaseUntil null', async () => {
    await processEnrollment('en1', NOW);
    for (const call of enrollmentUpdate.mock.calls) {
      expect(call[0].where).toEqual({ id: 'en1', tenantId: TENANT });
      expect(call[0].data.leaseUntil).toBeNull();
    }
    expect(leadFind.mock.calls[0][0].where).toEqual({ id: LEAD_ID, tenantId: TENANT });
  });
});

describe('load', () => {
  it('does nothing when the enrollment is missing', async () => {
    enrollmentFind.mockResolvedValue(null);
    expect((await processEnrollment('x', NOW)).outcome).toBe('missing');
    expect(enrollmentUpdate).not.toHaveBeenCalled();
  });

  it.each([['disabled', { enabled: false }], ['paused', { paused: true }]])('does nothing when settings are %s', async (_n, over) => {
    getSettings.mockResolvedValue(settings(over));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('disabled');
    expect(lastUpdate().nextActionAt).toBeUndefined();
    expect(findNewReplies).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
  });
});

describe('stop checks', () => {
  it('stops when the lead is gone, without a timeline row', async () => {
    leadFind.mockResolvedValue(null);
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'stopped', detail: 'lead_missing' });
    expect(lastUpdate().status).toBe('STOPPED');
    expect(eventCreate).toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('stops a do-not-contact lead as OPTED_OUT', async () => {
    leadFind.mockResolvedValue(lead({ doNotContact: true }));
    expect((await processEnrollment('en1', NOW)).detail).toBe('do_not_contact');
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
    expect(loggedTypes()).toEqual(['STOPPED']);
  });

  it.each(['WON', 'LOST', 'DUPLICATE', 'UNQUALIFIED', 'OUT_OF_SERVICE_AREA'])('stops a lead with status %s', async (status) => {
    leadFind.mockResolvedValue(lead({ status }));
    expect((await processEnrollment('en1', NOW)).detail).toBe('closed_status');
    expect(lastUpdate().status).toBe('STOPPED');
    expect(lastUpdate().stopReason).toContain(status);
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('stops a lead with no email as UNREACHABLE', async () => {
    leadFind.mockResolvedValue(lead({ email: '  ' }));
    expect((await processEnrollment('en1', NOW)).detail).toBe('no_email');
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'UNREACHABLE' });
  });

  it('stops a suppressed address as OPTED_OUT', async () => {
    isSuppressed.mockResolvedValue(true);
    expect((await processEnrollment('en1', NOW)).detail).toBe('suppressed');
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
  });
});

describe('reply table', () => {
  beforeEach(() => findNewReplies.mockResolvedValue([reply]));

  it.each(['interested', 'meeting_request'])('%s: hands over, HOT lead, notification and HIGH task', async (category) => {
    classifyReply.mockResolvedValue(classification(category));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('reply');
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED', lastInboundAt: reply.at });
    expect(leadUpdate).toHaveBeenCalledWith({ where: { id: LEAD_ID, tenantId: TENANT }, data: { temperature: 'HOT' } });
    expect(notify).toHaveBeenCalled();
    expect(taskCreate).toHaveBeenCalledWith(TENANT, expect.objectContaining({ priority: 'HIGH', leadId: LEAD_ID, assignedToId: EMP_ID }), EMP_ID);
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'HANDOVER']);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(writeStepEmail).not.toHaveBeenCalled();
  });

  it('question, confident: sends the answer, logs AUTO_REPLIED, pushes the next email 2 working days out', async () => {
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'Re: price', body: 'Four weeks.' }, confident: true }));
    await processEnrollment('en1', NOW);
    expect(guardCheck).toHaveBeenCalledTimes(1);
    expect(sendAsOwner).toHaveBeenCalledWith(expect.objectContaining({ id: 'en1' }), expect.objectContaining({ id: LEAD_ID }), { subject: 'Re: price', bodyText: 'Four weeks.' });
    const u = lastUpdate();
    expect(u.status).toBeUndefined();
    expect(u.lastInboundAt).toEqual(reply.at);
    // Wednesday + 2 working days = Friday, same local time.
    expect(u.nextActionAt.toISOString()).toBe('2026-12-11T15:00:00.000Z');
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'AUTO_REPLIED']);
    expect(logEvent.mock.calls[1][3].emailId).toBe('sent1');
    expect(writeStepEmail).not.toHaveBeenCalled();
  });

  it('question, confident: keeps a later nextActionAt', async () => {
    const later = new Date('2026-12-20T15:00:00Z');
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: later }));
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'S', body: 'B' }, confident: true }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().nextActionAt).toEqual(later);
  });

  it('question, not confident: hands over with the draft saved', async () => {
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'S', body: 'B' }, confident: false }));
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'REPLY' } });
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'HANDOVER']);
  });

  it('question: a third question is a handover (two automatic answers at most)', async () => {
    eventCount.mockResolvedValue(2);
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'S', body: 'B' }, confident: true }));
    await processEnrollment('en1', NOW);
    expect(eventCount.mock.calls[0][0].where).toMatchObject({ enrollmentId: 'en1', tenantId: TENANT, type: 'AUTO_REPLIED' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate().status).toBe('WAITING_HUMAN');
    expect(loggedTypes()).toContain('HANDOVER');
  });

  it('question: the second answer is still sent', async () => {
    eventCount.mockResolvedValue(1);
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'S', body: 'B' }, confident: true }));
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).toHaveBeenCalled();
  });

  it('question: when the guard says not now, a person answers instead', async () => {
    guardCheck.mockResolvedValue({ ok: false, retryAt: new Date('2026-12-10T14:00:00Z') });
    classifyReply.mockResolvedValue(classification('question', { answer: { subject: 'S', body: 'B' }, confident: true }));
    await processEnrollment('en1', NOW);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', pendingDraft: { subject: 'S', bodyText: 'B', kind: 'REPLY' } });
  });

  it('out_of_office: reschedules 3 working days out', async () => {
    classifyReply.mockResolvedValue(classification('out_of_office'));
    await processEnrollment('en1', NOW);
    // Wednesday + 3 working days = Monday.
    expect(lastUpdate().nextActionAt.toISOString()).toBe('2026-12-14T15:00:00.000Z');
    expect(lastUpdate().status).toBeUndefined();
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'RESCHEDULED']);
  });

  it('not_interested: stops with NOT_INTERESTED and adds a note', async () => {
    classifyReply.mockResolvedValue(classification('not_interested'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
    expect(updates().some((u) => u.lastInboundAt === reply.at)).toBe(true);
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'STOPPED']);
    expect(activityCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ leadId: LEAD_ID, type: 'NOTE' }) }));
  });

  it('unsubscribe: suppresses the address and stops with OPTED_OUT', async () => {
    classifyReply.mockResolvedValue(classification('unsubscribe'));
    await processEnrollment('en1', NOW);
    expect(suppress).toHaveBeenCalledWith(TENANT, 'ana@acme.com', 'UNSUBSCRIBED', 'ai-rep');
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
  });

  it.each(['wrong_person', 'other'])('%s: hands over', async (category) => {
    classifyReply.mockResolvedValue(classification(category));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', lastInboundAt: reply.at });
    expect(lastUpdate().outcome).toBeUndefined();
    expect(loggedTypes()).toEqual(['REPLY_RECEIVED', 'HANDOVER']);
    expect(taskCreate).not.toHaveBeenCalled();
  });

  it('classifies the newest reply with earlier ones as context and sent emails as history', async () => {
    const older = { id: 'm8', subject: 'First', bodyText: 'Older words', at: new Date('2026-12-08T13:00:00Z') };
    findNewReplies.mockResolvedValue([older, reply]);
    eventFind.mockResolvedValue([{ emailId: 'sent0' }]);
    emailFind.mockResolvedValue([{ id: 'sent0', subject: 'Hello', bodyText: 'Our pitch' }]);
    classifyReply.mockResolvedValue(classification('other'));
    await processEnrollment('en1', NOW);
    const input = classifyReply.mock.calls[0][1];
    expect(input.reply.indexOf('Tell me more')).toBeLessThan(input.reply.indexOf('Older words'));
    expect(input.sent).toEqual([{ subject: 'Hello', bodyText: 'Our pitch' }]);
    expect(emailFind.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(lastUpdate().lastInboundAt).toEqual(reply.at);
  });

  it('processes replies for a PAUSED enrollment too, and never sends a step in the same run', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ status: 'PAUSED' }));
    classifyReply.mockResolvedValue(classification('out_of_office'));
    await processEnrollment('en1', NOW);
    expect(classifyReply).toHaveBeenCalled();
    expect(guardCheck).not.toHaveBeenCalled();
    expect(writeStepEmail).not.toHaveBeenCalled();
  });
});

describe('status gate and due time', () => {
  it.each(['PENDING_APPROVAL', 'PAUSED', 'WAITING_HUMAN'])('%s does not send', async (status) => {
    enrollmentFind.mockResolvedValue(enrollment({ status }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('waiting');
    expect(guardCheck).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('does nothing before nextActionAt', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ nextActionAt: new Date('2026-12-10T00:00:00Z') }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('not_due');
    expect(guardCheck).not.toHaveBeenCalled();
  });
});

describe('last-step close', () => {
  it('completes with NO_RESPONSE and moves only NEW/CONTACTED leads to NO_RESPONSE', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 4 }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('completed');
    expect(lastUpdate()).toMatchObject({ status: 'COMPLETED', outcome: 'NO_RESPONSE', endedAt: NOW });
    expect(leadUpdate).toHaveBeenCalledWith({
      where: { id: LEAD_ID, tenantId: TENANT, status: { in: ['NEW', 'CONTACTED'] } },
      data: { status: 'NO_RESPONSE' },
    });
    expect(loggedTypes()).toEqual(['COMPLETED']);
    expect(guardCheck).not.toHaveBeenCalled();
  });

  it('after the last email, waits the last gap before closing', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 3 }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().step).toBe(4);
    // Last gap = 12 - 7 = 5 days.
    expect(lastUpdate().nextActionAt).toEqual(new Date(NOW.getTime() + 5 * 86400000));
  });
});

describe('guard results', () => {
  it('ok: sends', async () => {
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
  });

  it('not now: moves nextActionAt and logs nothing', async () => {
    const retryAt = new Date('2026-12-10T14:20:00Z');
    guardCheck.mockResolvedValue({ ok: false, retryAt });
    expect((await processEnrollment('en1', NOW)).outcome).toBe('retry_later');
    expect(lastUpdate().nextActionAt).toEqual(retryAt);
    expect(logEvent).not.toHaveBeenCalled();
    expect(writeStepEmail).not.toHaveBeenCalled();
  });

  it('blocked STOP: logs SKIPPED and stops with the outcome', async () => {
    guardCheck.mockResolvedValue({ ok: false, block: 'STOP', reason: 'Personal email address', outcome: 'UNREACHABLE' });
    expect((await processEnrollment('en1', NOW)).outcome).toBe('blocked');
    expect(loggedTypes()).toEqual(['SKIPPED', 'STOPPED']);
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'UNREACHABLE' });
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('blocked PAUSE: logs SKIPPED and pauses', async () => {
    guardCheck.mockResolvedValue({ ok: false, block: 'PAUSE', reason: 'No mailbox' });
    await processEnrollment('en1', NOW);
    expect(loggedTypes()).toEqual(['SKIPPED']);
    expect(lastUpdate()).toMatchObject({ status: 'PAUSED' });
    expect(sendAsOwner).not.toHaveBeenCalled();
  });
});

describe('step 0 in both modes', () => {
  beforeEach(() => enrollmentFind.mockResolvedValue(enrollment({ step: 0, product: null, productReason: null })));

  it('APPROVE_FIRST: chooses the product, stores the draft, waits for approval, notifies the owner', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('draft_ready');
    expect(chooseProduct).toHaveBeenCalled();
    expect(writeStepEmail.mock.calls[0][0].product).toBe('SEO');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({
      status: 'PENDING_APPROVAL', product: 'SEO', productReason: 'Needs rank',
      pendingDraft: { subject: 'Hi Ana', bodyText: 'Body', bodyHtml: '<p>Body</p>', kind: 'STEP' },
    });
    expect(loggedTypes()).toEqual(['PRODUCT_CHOSEN', 'DRAFT_READY']);
    expect(notify).toHaveBeenCalled();
  });

  it('AUTOPILOT: sends straight away and records the step', async () => {
    leadFind.mockResolvedValue(lead({ status: 'NEW' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(sendAsOwner).toHaveBeenCalledWith(expect.anything(), expect.anything(), { subject: 'Hi Ana', bodyText: 'Body' });
    const u = lastUpdate();
    expect(u).toMatchObject({ step: 1, lastActionAt: NOW, product: 'SEO', failureCount: 0 });
    expect(u.nextActionAt).toEqual(new Date(NOW.getTime() + 3 * 86400000));
    expect(loggedTypes()).toEqual(['PRODUCT_CHOSEN', 'EMAIL_SENT']);
    expect(logEvent.mock.calls[1][3].emailId).toBe('sent1');
    expect(leadUpdate).toHaveBeenCalledWith({ where: { id: LEAD_ID, tenantId: TENANT, status: 'NEW' }, data: { status: 'CONTACTED' } });
  });

  it('APPROVE_FIRST after step 0 sends without approval', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 1 }));
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(chooseProduct).not.toHaveBeenCalled();
  });
});

describe('failure path', () => {
  it('counts the failure, logs ERROR with the message only, retries in 15 minutes', async () => {
    const err = new Error('SMTP down');
    err.stack = 'Error: SMTP down\n    at secret/path.ts:1';
    sendAsOwner.mockRejectedValue(err);
    expect((await processEnrollment('en1', NOW)).outcome).toBe('error');
    const u = lastUpdate();
    expect(u.failureCount).toBe(1);
    expect(u.status).toBeUndefined();
    expect(u.leaseUntil).toBeNull();
    expect(u.nextActionAt).toEqual(new Date(NOW.getTime() + 15 * 60000));
    const errorCall = logEvent.mock.calls.find((c) => c[1] === 'ERROR')!;
    expect(errorCall[2]).toBe('AI Sales Rep error: SMTP down');
    expect(JSON.stringify(errorCall)).not.toContain('secret/path');
    expect(notify).not.toHaveBeenCalled();
  });

  it('pauses and notifies the owner at 3 failures in a row', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ failureCount: 2 }));
    writeStepEmail.mockRejectedValue(new Error('model down'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ failureCount: 3, status: 'PAUSED' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', tenantId: TENANT, type: 'WARNING' }));
  });

  it('a success resets failureCount to 0', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ failureCount: 2 }));
    await processEnrollment('en1', NOW);
    expect(lastUpdate().failureCount).toBe(0);
  });

  it('keeps a chosen product when the write fails', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 0, product: null }));
    writeStepEmail.mockRejectedValue(new Error('model down'));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ product: 'SEO', failureCount: 1 });
  });
});
