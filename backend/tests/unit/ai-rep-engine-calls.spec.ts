const enrollmentFind = jest.fn();
const enrollmentUpdate = jest.fn();
const leadFind = jest.fn();
const leadUpdate = jest.fn();
const eventCount = jest.fn();
const eventFind = jest.fn();
const callFindFirst = jest.fn();
const callCreate = jest.fn();
const callCount = jest.fn();
const callUpdate = jest.fn();
const suppressionUpsert = jest.fn();
const getSettings = jest.fn();
const guardCheck = jest.fn();
const checkCall = jest.fn();
const releaseCallSlot = jest.fn();
const findNewReplies = jest.fn();
const chooseProduct = jest.fn();
const writeStepEmail = jest.fn();
const sendAsOwner = jest.fn();
const logEvent = jest.fn();
const isSuppressed = jest.fn();
const notify = jest.fn();
const getVoiceClient = jest.fn();
const recordVoiceSuccess = jest.fn();
const recordVoiceFailure = jest.fn();
const buildStartCallRequest = jest.fn();
const applyCallResult = jest.fn();
const failCallByTimeout = jest.fn();
const startCall = jest.fn();
const getCall = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: { findUnique: (...a: unknown[]) => enrollmentFind(...a), updateMany: (...a: unknown[]) => enrollmentUpdate(...a) },
    lead: { findFirst: (...a: unknown[]) => leadFind(...a), updateMany: (...a: unknown[]) => leadUpdate(...a) },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a), findMany: (...a: unknown[]) => eventFind(...a), create: jest.fn() },
    aiRepCall: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: (...a: unknown[]) => callFindFirst(...a),
      create: (...a: unknown[]) => callCreate(...a),
      count: (...a: unknown[]) => callCount(...a),
      updateMany: (...a: unknown[]) => callUpdate(...a),
    },
    aiRepSuppression: { upsert: (...a: unknown[]) => suppressionUpsert(...a) },
    email: { findMany: jest.fn() },
    leadActivity: { create: jest.fn() },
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
    checkCall: (...a: unknown[]) => checkCall(...a),
    releaseCallSlot: (...a: unknown[]) => releaseCallSlot(...a),
  };
});
jest.mock('../../src/modules/ai-rep/ai-rep.replies', () => ({
  findNewReplies: (...a: unknown[]) => findNewReplies(...a),
  classifyReply: jest.fn(),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  chooseProduct: (...a: unknown[]) => chooseProduct(...a),
  writeStepEmail: (...a: unknown[]) => writeStepEmail(...a),
  sendAsOwner: (...a: unknown[]) => sendAsOwner(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({
  outreachService: { isSuppressed: (...a: unknown[]) => isSuppressed(...a), suppress: jest.fn() },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: (...a: unknown[]) => notify(...a) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn() } }));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({
  getVoiceClient: (...a: unknown[]) => getVoiceClient(...a),
  recordVoiceSuccess: (...a: unknown[]) => recordVoiceSuccess(...a),
  recordVoiceFailure: (...a: unknown[]) => recordVoiceFailure(...a),
  claimOwnerNotice: async () => true,
  connectionPaused: async () => false,
  VOICE_MAX_FAILURES: 3,
}));
jest.mock('../../src/modules/ai-rep/voice/call-context', () => ({ buildStartCallRequest: (...a: unknown[]) => buildStartCallRequest(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.call-results', () => ({
  applyCallResult: (...a: unknown[]) => applyCallResult(...a),
  failCallByTimeout: (...a: unknown[]) => failCallByTimeout(...a),
  countAttempt: jest.fn(),
  giveUpCallStep: jest.fn(),
}));

import { VoiceError } from '../../src/modules/ai-rep/voice/voice-client';
import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';

const TENANT = 't1';
const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 Toronto
const MIN = 60_000;

const knowledge = { pitch: 'We build sites.', products: [{ name: 'Website design', description: 'Sites' }], callToAction: 'a 15 minute call' };
const PLAN = [
  { channel: 'EMAIL', day: 0 },
  { channel: 'CALL', day: 1 },
  { channel: 'EMAIL', day: 3 },
];

const settings = (over: Record<string, unknown> = {}) => ({
  enabled: true, paused: false, mode: 'AUTOPILOT', knowledge, emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00',
  sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
  plan: PLAN, callsEnabled: true, callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: 'agent1',
  ...over,
});
const enrollment = (over: Record<string, unknown> = {}) => ({
  id: 'en1', tenantId: TENANT, leadId: LEAD_ID, status: 'ACTIVE', ownerUserId: 'u1', ownerEmployeeId: null, product: 'Website design', productReason: '',
  step: 1, planStep: 1, callAttempts: 0, phoneBad: false, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() - MIN), lastActionAt: null,
  lastInboundAt: null, pendingDraft: null, outcome: null, stopReason: null, failureCount: 0, leaseUntil: new Date(NOW.getTime() + 5 * MIN),
  startedAt: new Date('2026-12-08T00:00:00Z'), endedAt: null, ...over,
});
const lead = (over: Record<string, unknown> = {}) => ({
  id: LEAD_ID, tenantId: TENANT, firstName: 'Ana', lastName: 'Diaz', email: 'ana@acme.com', companyName: 'Acme', industry: null, website: null,
  productInterest: null, serviceType: null, notes: null, status: 'CONTACTED', timezone: 'America/Toronto', doNotContact: false,
  phone: '416-555-0123', mobileNo: null, country: 'Canada', ...over,
});

const updates = () => enrollmentUpdate.mock.calls.map((c) => c[0].data);
const lastUpdate = () => updates()[updates().length - 1];
const loggedTypes = () => logEvent.mock.calls.map((c) => c[1]);

beforeEach(() => {
  for (const fn of [enrollmentFind, enrollmentUpdate, leadFind, leadUpdate, eventCount, eventFind, callFindFirst, callCreate, callCount, callUpdate,
    suppressionUpsert, getSettings, guardCheck, checkCall, releaseCallSlot, findNewReplies, chooseProduct, writeStepEmail, sendAsOwner, logEvent,
    isSuppressed, notify, getVoiceClient, recordVoiceSuccess, recordVoiceFailure, buildStartCallRequest, applyCallResult, failCallByTimeout,
    startCall, getCall]) fn.mockReset();
  enrollmentFind.mockResolvedValue(enrollment());
  enrollmentUpdate.mockResolvedValue({ count: 1 });
  leadFind.mockResolvedValue(lead());
  leadUpdate.mockResolvedValue({ count: 1 });
  eventCount.mockResolvedValue(0);
  eventFind.mockResolvedValue([]);
  callFindFirst.mockResolvedValue(null);
  callCount.mockResolvedValue(0);
  callCreate.mockResolvedValue({ id: 'call1' });
  callUpdate.mockResolvedValue({ count: 1 });
  getSettings.mockResolvedValue(settings());
  guardCheck.mockResolvedValue({ ok: true });
  checkCall.mockResolvedValue({ ok: true, to: '+14165550123', timeZone: 'America/Toronto' });
  findNewReplies.mockResolvedValue([]);
  isSuppressed.mockResolvedValue(false);
  writeStepEmail.mockResolvedValue({ subject: 'Hi', bodyText: 'Body', bodyHtml: '<p>Body</p>', product: 'Website design', productReason: '' });
  sendAsOwner.mockResolvedValue({ id: 'sent1' });
  logEvent.mockResolvedValue({});
  getVoiceClient.mockResolvedValue({ startCall: (...a: unknown[]) => startCall(...a), getCall: (...a: unknown[]) => getCall(...a) });
  buildStartCallRequest.mockResolvedValue({ idempotencyKey: 'en1:attempt-1' });
  startCall.mockResolvedValue({ callId: 'plat1', status: 'DIALING' });
  recordVoiceFailure.mockResolvedValue(1);
  applyCallResult.mockResolvedValue({ acted: false });
});

describe('plan order (C4)', () => {
  it('after an email, the next step of the plan is the call, one day later', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 0, planStep: 0, nextActionType: 'EMAIL' }));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('sent');
    expect(lastUpdate()).toMatchObject({ step: 1, planStep: 1, nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() + 24 * 60 * MIN) });
    expect(startCall).not.toHaveBeenCalled();
    // "email 1 of 2": the count is the number of EMAIL steps in the plan
    expect(logEvent.mock.calls.find((c) => c[1] === 'EMAIL_SENT')![2]).toContain('email 1 of 2');
  });

  it('a due CALL step places the call, keeps the step current and waits for the result', async () => {
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'call_started', detail: 'call1' });
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(callCreate.mock.calls[0][0].data).toMatchObject({ tenantId: TENANT, enrollmentId: 'en1', leadId: LEAD_ID, attempt: 1, idempotencyKey: 'en1:attempt-1', toNumber: '+14165550123', status: 'DIALING' });
    expect(startCall).toHaveBeenCalledTimes(1);
    expect(callUpdate.mock.calls[0][0]).toMatchObject({ where: { id: 'call1', tenantId: TENANT }, data: { platformCallId: 'plat1' } });
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() + 30 * MIN) });
    expect(lastUpdate()).not.toHaveProperty('planStep');
    expect(loggedTypes()).toContain('CALL_STARTED');
    // the counted guard call was made too (not the read-only one only)
    expect(checkCall.mock.calls.map((c) => c[0].consumeTenantLimit)).toEqual([false, undefined]);
  });

  it('the attempt number counts the rows already stored, so a key is never reused', async () => {
    callCount.mockResolvedValue(2);
    await processEnrollment('en1', NOW);
    expect(callCreate.mock.calls[0][0].data.idempotencyKey).toBe('en1:attempt-3');
  });

  it('the last email of the plan is followed by the close, then the plan completes', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ step: 1, planStep: 2, nextActionType: 'EMAIL' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('sent');
    expect(lastUpdate()).toMatchObject({ step: 2, planStep: 3 });
    enrollmentFind.mockResolvedValue(enrollment({ step: 2, planStep: 3, nextActionType: 'EMAIL' }));
    expect((await processEnrollment('en1', NOW)).outcome).toBe('completed');
    expect(lastUpdate()).toMatchObject({ status: 'COMPLETED', outcome: 'NO_RESPONSE' });
  });

  it('a step the guard says is not possible is skipped, not failed, and the plan moves on', async () => {
    checkCall.mockResolvedValue({ ok: false, skip: true, reason: 'Lead has no phone number' });
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'skipped', detail: 'Lead has no phone number' });
    expect(startCall).not.toHaveBeenCalled();
    expect(callCreate).not.toHaveBeenCalled();
    expect(lastUpdate()).toMatchObject({ planStep: 2, nextActionType: 'EMAIL', nextActionAt: new Date(NOW.getTime() + 2 * 24 * 60 * MIN), failureCount: 0 });
    const skipped = logEvent.mock.calls.find((c) => c[1] === 'SKIPPED')!;
    expect(skipped[2]).toContain('Lead has no phone number');
    expect(skipped[3]).toMatchObject({ channel: 'CALL' });
  });

  it('outside calling hours the step is retried at the time the guard gives', async () => {
    const retryAt = new Date('2026-12-10T14:30:00Z');
    checkCall.mockResolvedValue({ ok: false, retryAt });
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('retry_later');
    expect(lastUpdate()).toMatchObject({ nextActionAt: retryAt, nextActionType: 'CALL' });
    expect(startCall).not.toHaveBeenCalled();
  });

  it('a do-not-contact block from the call guard stops the enrollment', async () => {
    checkCall.mockResolvedValue({ ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' });
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('blocked');
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'OPTED_OUT' });
  });

  it('with the default plan (no stored plan) a call step never exists and the call code is never reached', async () => {
    getSettings.mockResolvedValue(settings({ plan: null, callsEnabled: false }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 1, planStep: 0, nextActionType: 'EMAIL' }));
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('sent');
    expect(callFindFirst).not.toHaveBeenCalled();
    expect(checkCall).not.toHaveBeenCalled();
    expect(lastUpdate()).not.toHaveProperty('planStep');
    expect(lastUpdate()).not.toHaveProperty('nextActionType');
    expect(lastUpdate().nextActionAt).toEqual(new Date(NOW.getTime() + 4 * 24 * 60 * MIN)); // gaps 0,3,7,12: after email 2, 7 - 3 days
  });
});

describe('open call lock (C4)', () => {
  const openCall = (ageMinutes: number, over: Record<string, unknown> = {}) => ({
    id: 'call1', tenantId: TENANT, enrollmentId: 'en1', platformCallId: 'plat1', startedAt: new Date(NOW.getTime() - ageMinutes * MIN), resultHandledAt: null, ...over,
  });

  it('takes no other action while a call is open: no replies read, no email, no second call', async () => {
    callFindFirst.mockResolvedValue(openCall(10));
    findNewReplies.mockResolvedValue([{ id: 'm1', subject: 's', bodyText: 'b', at: NOW }]);
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'waiting', detail: 'call_open' });
    expect(findNewReplies).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(startCall).not.toHaveBeenCalled();
    expect(getCall).not.toHaveBeenCalled();
    expect(callFindFirst.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT, enrollmentId: 'en1', resultHandledAt: null });
    expect(updates().every((d) => !('step' in d))).toBe(true);
  });

  it('polls the platform once the call is 30 minutes old and applies a result it finds', async () => {
    callFindFirst.mockResolvedValue(openCall(31));
    getCall.mockResolvedValue({ callId: 'plat1', status: 'NO_ANSWER' });
    applyCallResult.mockResolvedValue({ acted: true });
    const r = await processEnrollment('en1', NOW);
    expect(getCall).toHaveBeenCalledWith('plat1');
    expect(applyCallResult).toHaveBeenCalledWith(TENANT, 'call1', { callId: 'plat1', status: 'NO_ANSWER' }, NOW);
    expect(r).toEqual({ outcome: 'waiting', detail: 'call_result_applied' });
    expect(failCallByTimeout).not.toHaveBeenCalled();
  });

  it('keeps waiting (and moves the next look 5 minutes on) when the poll shows the call is still open', async () => {
    callFindFirst.mockResolvedValue(openCall(40));
    getCall.mockResolvedValue({ callId: 'plat1', status: 'IN_PROGRESS' });
    const r = await processEnrollment('en1', NOW);
    expect(r.detail).toBe('call_open');
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 5 * MIN) });
    expect(failCallByTimeout).not.toHaveBeenCalled();
  });

  it('marks the call failed after 60 minutes with no final result (also when the poll itself fails)', async () => {
    callFindFirst.mockResolvedValue(openCall(61));
    getCall.mockRejectedValue(new Error('down'));
    const r = await processEnrollment('en1', NOW);
    expect(failCallByTimeout).toHaveBeenCalledWith(TENANT, 'call1', NOW);
    expect(r.detail).toBe('call_result_applied');
  });

  it('a call row that never got a platform id is closed as failed after 5 minutes', async () => {
    callFindFirst.mockResolvedValue(openCall(6, { platformCallId: null }));
    await processEnrollment('en1', NOW);
    expect(failCallByTimeout).toHaveBeenCalledWith(TENANT, 'call1', NOW);
    expect(getCall).not.toHaveBeenCalled();
  });

  it('is looked up for an enrollment waiting on a call even if calls were switched off meanwhile', async () => {
    getSettings.mockResolvedValue(settings({ callsEnabled: false }));
    callFindFirst.mockResolvedValue(openCall(10));
    const r = await processEnrollment('en1', NOW);
    expect(r.detail).toBe('call_open');
  });
});

describe('start-call failures (C4)', () => {
  it('429 BUSY: gives the slot back, closes the row and tries again in 5 minutes', async () => {
    startCall.mockRejectedValue(new VoiceError('BUSY', 'busy', 429));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'retry_later', detail: 'busy' });
    expect(releaseCallSlot).toHaveBeenCalledWith(TENANT);
    expect(callUpdate.mock.calls.at(-1)![0].data).toMatchObject({ status: 'FAILED', resultHandledAt: NOW });
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 5 * MIN) });
    expect(recordVoiceFailure).not.toHaveBeenCalled();
  });

  it('422 outside hours: retries in an hour', async () => {
    startCall.mockRejectedValue(new VoiceError('OUTSIDE_CALLING_HOURS', 'x', 422));
    await processEnrollment('en1', NOW);
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 60 * MIN) });
  });

  it('409 do-not-call: the number is suppressed here too and the step is not retried', async () => {
    startCall.mockRejectedValue(new VoiceError('DO_NOT_CALL', 'x', 409));
    callFindFirst.mockResolvedValue(null);
    // the row lookup for the number happens on the call row
    callFindFirst.mockImplementation(async (args: { where: { id?: string } }) => (args.where.id ? { toNumber: '+14165550123' } : null));
    await processEnrollment('en1', NOW);
    expect(suppressionUpsert.mock.calls[0][0]).toMatchObject({ create: { tenantId: TENANT, channel: 'PHONE', value: '+14165550123' } });
  });

  it('a network failure counts against the connection; the third one pauses calls and tells the owner', async () => {
    startCall.mockRejectedValue(new VoiceError('NETWORK', 'Could not reach the AI agent platform'));
    recordVoiceFailure.mockResolvedValue(2);
    const first = await processEnrollment('en1', NOW);
    expect(first.outcome).toBe('error');
    expect(notify).not.toHaveBeenCalled();
    recordVoiceFailure.mockResolvedValue(3);
    enrollmentFind.mockResolvedValue(enrollment());
    await processEnrollment('en1', NOW);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ tenantId: TENANT, title: 'AI calls paused' });
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 15 * MIN) });
  });

  it('no connection at the moment of the call: the slot is given back and it is retried later', async () => {
    getVoiceClient.mockResolvedValue(null);
    const r = await processEnrollment('en1', NOW);
    expect(r.outcome).toBe('retry_later');
    expect(releaseCallSlot).toHaveBeenCalledWith(TENANT);
    expect(callCreate).not.toHaveBeenCalled();
  });
});

describe('a call the lead asked for', () => {
  const asked = { type: 'DECIDED', channel: 'CALL', createdAt: new Date(NOW.getTime() - 5 * MIN), metadata: { move: 'CALL', requested: true, callAt: NOW.toISOString() } };
  beforeEach(() => {
    eventFind.mockResolvedValue([asked]);
    enrollmentFind.mockResolvedValue(enrollment({ planStep: 2, step: 1 })); // the plan has an email here
  });
  it('is dialled although the plan has an email there, and the gap since the last call does not hold it back', async () => {
    getVoiceClient.mockResolvedValue({ startCall, getCall });
    startCall.mockResolvedValue({ callId: 'p1' });
    buildStartCallRequest.mockResolvedValue({});
    expect((await processEnrollment('en1', NOW)).outcome).toBe('call_started');
    expect(checkCall.mock.calls.every((c) => c[0].askedByLead === true)).toBe(true);
    expect(sendAsOwner).not.toHaveBeenCalled();
  });
  it('that cannot be placed goes to the owner, it is never skipped quietly', async () => {
    checkCall.mockResolvedValue({ ok: false, skip: true, reason: 'The lead has no known timezone or single-timezone country' });
    expect((await processEnrollment('en1', NOW)).detail).toBe('requested_call_handed_over');
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
    expect(notify).toHaveBeenCalled();
    expect(loggedTypes()).toEqual(['HANDOVER']);
  });
});
