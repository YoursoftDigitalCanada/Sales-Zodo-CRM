const callFindFirst = jest.fn();
const callUpdate = jest.fn();
const enrollmentFind = jest.fn();
const enrollmentUpdate = jest.fn();
const leadFind = jest.fn();
const leadUpdate = jest.fn();
const salesCallCreate = jest.fn();
const commLogCreate = jest.fn();
const suppressionUpsert = jest.fn();
const suppressionUpdateMany = jest.fn();
const eventFindMany = jest.fn();
const activityCreate = jest.fn();
const getSettings = jest.fn();
const logEvent = jest.fn();
const notify = jest.fn();
const taskCreate = jest.fn();
const addDoNotCall = jest.fn();
const getVoiceClient = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepCall: { findFirst: (...a: unknown[]) => callFindFirst(...a), updateMany: (...a: unknown[]) => callUpdate(...a) },
    aiRepEnrollment: { findFirst: (...a: unknown[]) => enrollmentFind(...a), updateMany: (...a: unknown[]) => enrollmentUpdate(...a) },
    lead: { findFirst: (...a: unknown[]) => leadFind(...a), updateMany: (...a: unknown[]) => leadUpdate(...a) },
    salesCall: { create: (...a: unknown[]) => salesCallCreate(...a) },
    communicationLog: { create: (...a: unknown[]) => commLogCreate(...a) },
    aiRepSuppression: { upsert: (...a: unknown[]) => suppressionUpsert(...a), updateMany: (...a: unknown[]) => suppressionUpdateMany(...a) },
    aiRepEvent: { findMany: (...a: unknown[]) => eventFindMany(...a) },
    leadActivity: { create: (...a: unknown[]) => activityCreate(...a) },
    tenantSettings: { findUnique: async () => ({ timezone: 'America/Toronto' }) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({ getSettings: (...a: unknown[]) => getSettings(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: (...a: unknown[]) => notify(...a) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: (...a: unknown[]) => taskCreate(...a) } }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({ isPersonalEmail: () => false, outreachService: { isSuppressed: jest.fn() } }));
jest.mock('../../src/modules/ai-agent/agent-limits', () => ({ consumeLimit: jest.fn(), readUsage: jest.fn(), recordUsage: jest.fn() }));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({ mailboxRepository: { getRuntimeConfig: jest.fn() } }));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({
  getVoiceClient: (...a: unknown[]) => getVoiceClient(...a),
  connectionHealthy: jest.fn(),
}));

import { applyCallResult, callbackTime, failCallByTimeout, retryAfterNoAnswer } from '../../src/modules/ai-rep/ai-rep.call-results';

const TENANT = 't1';
const LEAD_ID = '11111111-1111-4111-8111-111111111111';
const EMP_ID = '22222222-2222-4222-8222-222222222222';
const MIN = 60_000;
const NOW = new Date('2026-12-09T15:00:00Z'); // Wednesday 10:00 Toronto
const STARTED = new Date(NOW.getTime() - 5 * MIN);

const PLAN = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 3 }];
const settings = (over: Record<string, unknown> = {}) => ({
  enabled: true, paused: false, knowledge: {}, emailSteps: 4, stepGapDays: [0, 3, 7, 12], plan: PLAN, callsEnabled: true,
  callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: 'a1', ...over,
});
const enrollment = (over: Record<string, unknown> = {}) => ({
  id: 'en1', tenantId: TENANT, leadId: LEAD_ID, status: 'ACTIVE', ownerUserId: 'u1', ownerEmployeeId: EMP_ID, product: 'Web', productReason: null,
  step: 1, planStep: 1, callAttempts: 0, phoneBad: false, nextActionType: 'CALL', nextActionAt: null, startedAt: new Date('2026-12-08T00:00:00Z'),
  failureCount: 0, leaseUntil: null, ...over,
});
const lead = {
  id: LEAD_ID, firstName: 'Ana', lastName: 'Diaz', companyName: 'Acme', email: 'ana@acme.com', phone: '416-555-0123', mobileNo: null,
  country: 'Canada', timezone: 'America/Toronto',
};
const callRow = (over: Record<string, unknown> = {}) => ({
  id: 'call1', tenantId: TENANT, enrollmentId: 'en1', leadId: LEAD_ID, attempt: 1, idempotencyKey: 'en1:attempt-1', platformCallId: 'plat1',
  toNumber: '+14165550123', status: 'DIALING', salesOutcome: null, callbackAt: null, durationSeconds: null, summary: null, nextAction: null,
  sentiment: null, transcript: null, hasRecording: false, resultHandledAt: null, salesCallId: null, startedAt: STARTED, endedAt: null, ...over,
});

let stored: ReturnType<typeof callRow>;

/** The enrollment updates (merged data, in order). */
const updates = () => enrollmentUpdate.mock.calls.map((c) => c[0].data);
const lastUpdate = () => updates()[updates().length - 1];
const eventTypes = () => logEvent.mock.calls.map((c) => c[1]);

function result(event: Record<string, unknown>) {
  return applyCallResult(TENANT, 'call1', { callId: 'plat1', type: 'call.summarized', ...event } as never, NOW);
}

beforeEach(() => {
  for (const fn of [callFindFirst, callUpdate, enrollmentFind, enrollmentUpdate, leadFind, leadUpdate, salesCallCreate, commLogCreate, suppressionUpsert, suppressionUpdateMany,
    eventFindMany, activityCreate, getSettings, logEvent, notify, taskCreate, addDoNotCall, getVoiceClient]) fn.mockReset();
  stored = callRow();
  // The call row as the handler sees it: updateMany writes are merged so the second read has the event's fields.
  callFindFirst.mockImplementation(async () => ({ ...stored }));
  callUpdate.mockImplementation(async (args: { where: { resultHandledAt?: null }; data: Record<string, unknown> }) => {
    if ('resultHandledAt' in args.where && stored.resultHandledAt) return { count: 0 };
    Object.assign(stored, args.data);
    return { count: 1 };
  });
  enrollmentFind.mockResolvedValue(enrollment());
  enrollmentUpdate.mockResolvedValue({ count: 1 });
  leadFind.mockResolvedValue(lead);
  leadUpdate.mockResolvedValue({ count: 1 });
  salesCallCreate.mockResolvedValue({ id: 'sc1' });
  commLogCreate.mockResolvedValue({});
  eventFindMany.mockResolvedValue([]);
  activityCreate.mockResolvedValue({});
  getSettings.mockResolvedValue(settings());
  logEvent.mockResolvedValue({});
  notify.mockResolvedValue({});
  taskCreate.mockResolvedValue({ id: 'task1' });
  // upsert returns the stored row; a row not yet told to the platform is sent right away (and stamped).
  suppressionUpsert.mockImplementation(async (args: { create: Record<string, unknown> }) => ({ id: 's1', platformNotifiedAt: null, platformAttempts: 0, ...args.create }));
  suppressionUpdateMany.mockResolvedValue({ count: 1 });
  addDoNotCall.mockResolvedValue(undefined);
  getVoiceClient.mockResolvedValue({ addDoNotCall: (...a: unknown[]) => addDoNotCall(...a) });
});

describe('result table (C5)', () => {
  it.each(['INTERESTED', 'MEETING_REQUESTED'])('%s: hands over as in Phase 1 (WAITING_HUMAN, INTERESTED, HOT, notification, HIGH task)', async (salesOutcome) => {
    await result({ status: 'COMPLETED', salesOutcome, summary: 'Wants pricing on Friday', durationSeconds: 143 });
    expect(leadUpdate.mock.calls[0][0]).toMatchObject({ where: { id: LEAD_ID, tenantId: TENANT }, data: { temperature: 'HOT' } });
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
    expect(eventTypes()).toEqual(expect.arrayContaining(['CALL_FINISHED', 'HANDOVER']));
    expect(logEvent.mock.calls.find((c) => c[1] === 'HANDOVER')![3]).toMatchObject({ channel: 'CALL' });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT, userId: 'u1' }));
    expect(taskCreate).toHaveBeenCalledTimes(1);
    expect(taskCreate.mock.calls[0][1]).toMatchObject({ priority: 'HIGH', leadId: LEAD_ID, description: 'Wants pricing on Friday' });
  });

  it('CALLBACK_REQUESTED with a time inside the hours: the next call is at that time and RESCHEDULED is logged', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-10T10:00:00-05:00', summary: 'Call tomorrow at 10' });
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date('2026-12-10T15:00:00Z') });
    expect(lastUpdate()).not.toHaveProperty('status');
    expect(eventTypes()).toContain('RESCHEDULED');
    expect(stored.callbackAt).toEqual(new Date('2026-12-10T15:00:00Z'));
  });

  it('CALLBACK_REQUESTED with a time outside the hours is moved into calling hours', async () => {
    // Saturday 20:00 Toronto -> Monday 09:30 Toronto
    await result({ status: 'COMPLETED', salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-12T20:00:00-05:00' });
    expect(lastUpdate().nextActionAt).toEqual(new Date('2026-12-14T14:30:00Z'));
    // Thursday 07:00 Toronto -> the same day 09:30
    expect(callbackTime(new Date('2026-12-10T12:00:00Z'), settings() as never, 'America/Toronto', NOW)).toEqual(new Date('2026-12-10T14:30:00Z'));
  });

  it('CALLBACK_REQUESTED without a time: the next call in 2 working days at the start of the calling hours', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'CALLBACK_REQUESTED', callbackAt: null });
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date('2026-12-11T14:30:00Z') });
  });

  it('CALLBACK_REQUESTED with a time in the past is treated as no time', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'CALLBACK_REQUESTED', callbackAt: '2026-12-01T10:00:00-05:00' });
    expect(lastUpdate().nextActionAt).toEqual(new Date('2026-12-11T14:30:00Z'));
  });

  it('NOT_INTERESTED: stops with outcome NOT_INTERESTED and leaves a note on the lead', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED', summary: 'Has a supplier already' });
    expect(lastUpdate()).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED', nextActionAt: null });
    expect(activityCreate.mock.calls[0][0].data).toMatchObject({ leadId: LEAD_ID, type: 'NOTE', description: 'Has a supplier already' });
  });

  it('DO_NOT_CALL: the number goes on the phone suppression list, the platform is told, calls stop, emails continue', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'DO_NOT_CALL', summary: 'Stop calling me' });
    expect(suppressionUpsert.mock.calls[0][0]).toMatchObject({
      where: { tenantId_channel_value: { tenantId: TENANT, channel: 'PHONE', value: '+14165550123' } },
      create: { tenantId: TENANT, channel: 'PHONE', value: '+14165550123', reason: 'DO_NOT_CALL' },
    });
    expect(addDoNotCall).toHaveBeenCalledWith(['+14165550123'], 'DO_NOT_CALL');
    // the plan moves on to the next step (an email 2 days later); the enrollment is not stopped
    expect(lastUpdate()).toMatchObject({ planStep: 2, nextActionType: 'EMAIL', nextActionAt: new Date(NOW.getTime() + 2 * 24 * 60 * MIN) });
    expect(updates().some((d) => d.status === 'STOPPED')).toBe(false);
  });

  it('DO_NOT_CALL is still stored when the platform cannot be told', async () => {
    addDoNotCall.mockRejectedValue(new Error('down'));
    await result({ status: 'COMPLETED', salesOutcome: 'DO_NOT_CALL' });
    expect(suppressionUpsert).toHaveBeenCalledTimes(1);
    expect(lastUpdate()).toMatchObject({ planStep: 2 });
  });

  it('WRONG_NUMBER: the number is marked bad, a note is left, emails continue', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'WRONG_NUMBER', summary: 'Not Ana' });
    expect(enrollmentUpdate.mock.calls.some((c) => c[0].data.phoneBad === true && c[0].where.tenantId === TENANT)).toBe(true);
    expect(lastUpdate()).toMatchObject({ planStep: 2, nextActionType: 'EMAIL' });
    expect(activityCreate.mock.calls[0][0].data.title).toMatch(/Wrong phone number/);
    expect(updates().some((d) => d.status === 'STOPPED')).toBe(false);
  });

  it('UNCLEAR (and a COMPLETED call with no outcome): hands over with the summary', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'UNCLEAR', summary: 'Hard to tell' });
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN' });
    expect(lastUpdate()).not.toHaveProperty('outcome');
    expect(taskCreate).not.toHaveBeenCalled();
    const handover = logEvent.mock.calls.find((c) => c[1] === 'HANDOVER')!;
    expect(handover[2]).toContain('Hard to tell');
  });

  it.each(['NO_ANSWER', 'BUSY', 'VOICEMAIL'])('%s in the morning: counts the attempt and retries the next working day in the afternoon', async (status) => {
    await result({ status, type: 'call.finished' });
    // call started 09:55 Toronto (morning) -> Thursday 13:30 (middle of 09:30-17:30)
    expect(lastUpdate()).toMatchObject({ callAttempts: 1, nextActionType: 'CALL', nextActionAt: new Date('2026-12-10T18:30:00Z') });
    expect(updates().some((d) => 'planStep' in d)).toBe(false);
  });

  it('an afternoon call is retried the next working day in the morning; a Friday call on Monday', () => {
    const s = settings() as never;
    expect(retryAfterNoAnswer({ startedAt: new Date('2026-12-09T19:00:00Z') }, s, 'America/Toronto', NOW)).toEqual(new Date('2026-12-10T14:30:00Z'));
    expect(retryAfterNoAnswer({ startedAt: new Date('2026-12-11T19:00:00Z') }, s, 'America/Toronto', new Date('2026-12-11T21:00:00Z'))).toEqual(new Date('2026-12-14T14:30:00Z'));
  });

  it('at the maximum attempts: no more calls, the plan continues with its other steps', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ callAttempts: 2 }));
    await result({ status: 'NO_ANSWER', type: 'call.finished' });
    expect(lastUpdate()).toMatchObject({ callAttempts: 3, planStep: 2, nextActionType: 'EMAIL' });
    expect(eventTypes()).toContain('SKIPPED');
  });

  it('FAILED: the first failure is retried after 30 minutes without counting an attempt', async () => {
    await result({ status: 'FAILED', type: 'call.finished' });
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() + 30 * MIN) });
    expect(lastUpdate()).not.toHaveProperty('callAttempts');
    expect(logEvent.mock.calls.find((c) => c[1] === 'CALL_FINISHED')![3].metadata).toMatchObject({ failureStreak: 1 });
    expect(salesCallCreate).not.toHaveBeenCalled(); // no call took place
  });

  it('FAILED twice in a row: the second counts as an attempt', async () => {
    eventFindMany.mockResolvedValue([{ metadata: { failureStreak: 1 } }]);
    await result({ status: 'FAILED', type: 'call.finished' });
    expect(logEvent.mock.calls.find((c) => c[1] === 'CALL_FINISHED')![3].metadata).toMatchObject({ failureStreak: 2 });
    expect(lastUpdate()).toMatchObject({ callAttempts: 1, nextActionType: 'CALL' });
    expect((lastUpdate().nextActionAt as Date).getTime()).toBeGreaterThan(NOW.getTime() + 60 * MIN);
  });

  it('a failure right after a counted second failure is a first failure again', async () => {
    eventFindMany.mockResolvedValue([{ metadata: { failureStreak: 2 } }]);
    await result({ status: 'FAILED', type: 'call.finished' });
    expect(logEvent.mock.calls.find((c) => c[1] === 'CALL_FINISHED')![3].metadata).toMatchObject({ failureStreak: 1 });
  });

  it('failCallByTimeout treats a call that never reported as FAILED', async () => {
    await failCallByTimeout(TENANT, 'call1', NOW);
    expect(stored.status).toBe('FAILED');
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() + 30 * MIN) });
  });
});

describe('recording the call (C5)', () => {
  it('writes the call fields, a SalesCall row and an outbound PHONE_CALL communication log row', async () => {
    await result({
      status: 'COMPLETED', salesOutcome: 'INTERESTED', summary: 'Interested', durationSeconds: 143, nextAction: 'Send a quote', sentiment: 'positive',
      hasRecording: true, transcript: [{ speaker: 'agent', text: 'Hi', at: 1.5 }, { speaker: 'lead', text: 'Hello' }],
    });
    expect(stored).toMatchObject({ status: 'COMPLETED', durationSeconds: 143, summary: 'Interested', hasRecording: true, salesOutcome: 'INTERESTED', salesCallId: 'sc1' });
    expect(stored.transcript).toEqual([{ speaker: 'agent', text: 'Hi', at: 1.5 }, { speaker: 'lead', text: 'Hello' }]);
    expect(salesCallCreate.mock.calls[0][0].data).toMatchObject({ tenantId: TENANT, leadId: LEAD_ID, direction: 'Outbound', outcome: 'Interested', duration: 2, nextAction: 'Send a quote', callerId: EMP_ID });
    expect(salesCallCreate.mock.calls[0][0].data.callNotes).toContain('[AI Sales Rep]');
    expect(commLogCreate.mock.calls[0][0].data).toMatchObject({ tenantId: TENANT, leadId: LEAD_ID, type: 'PHONE_CALL', direction: 'OUTBOUND', to: '+14165550123' });
  });

  it('labels no-answer, voicemail and callback calls for the Calls page', async () => {
    await result({ status: 'VOICEMAIL', type: 'call.finished' });
    expect(salesCallCreate.mock.calls[0][0].data.outcome).toBe('Voicemail');
  });

  it('acts once: a repeated or later event for the same call changes nothing more', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED', summary: 's' });
    const n = enrollmentUpdate.mock.calls.length;
    const second = await result({ status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED', summary: 's' });
    expect(second).toEqual({ acted: false, reason: 'already handled' });
    expect(enrollmentUpdate.mock.calls.length).toBe(n);
    expect(salesCallCreate).toHaveBeenCalledTimes(1);
  });

  it('a COMPLETED call.finished waits for the summary; the summarized event then acts', async () => {
    const early = await result({ status: 'COMPLETED', type: 'call.finished', durationSeconds: 60 });
    expect(early).toEqual({ acted: false, reason: 'waiting for the summary' });
    expect(stored.durationSeconds).toBe(60);
    expect(stored.resultHandledAt).toBeNull();
    expect(enrollmentUpdate).not.toHaveBeenCalled();
    const done = await result({ status: 'COMPLETED', salesOutcome: 'INTERESTED', summary: 'Yes' });
    expect(done.acted).toBe(true);
  });

  it('a non-final status only updates the call', async () => {
    const r = await result({ status: 'IN_PROGRESS', type: 'call.finished' });
    expect(r).toEqual({ acted: false, reason: 'not final' });
    expect(stored.status).toBe('DIALING');
  });

  it('an unknown outcome value is ignored (the call then needs a person)', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'SOMETHING_NEW', summary: 'x' });
    expect(stored.salesOutcome).toBe('UNCLEAR');
    expect(lastUpdate()).toMatchObject({ status: 'WAITING_HUMAN' });
  });

  it('every lookup includes the tenant, and an unknown call is ignored', async () => {
    await result({ status: 'COMPLETED', salesOutcome: 'UNCLEAR', summary: 'x' });
    for (const [args] of callFindFirst.mock.calls) expect(args.where.tenantId).toBe(TENANT);
    expect(enrollmentFind.mock.calls[0][0].where).toMatchObject({ id: 'en1', tenantId: TENANT });
    expect(leadFind.mock.calls[0][0].where).toMatchObject({ id: LEAD_ID, tenantId: TENANT });
    callFindFirst.mockResolvedValue(null);
    expect(await result({ status: 'COMPLETED' })).toEqual({ acted: false, reason: 'unknown call' });
  });

  it.each(['STOPPED', 'WAITING_HUMAN', 'COMPLETED'])('a result for an enrollment that is %s is recorded but does not change the plan', async (status) => {
    enrollmentFind.mockResolvedValue(enrollment({ status }));
    await result({ status: 'COMPLETED', salesOutcome: 'INTERESTED', summary: 'Yes' });
    expect(salesCallCreate).toHaveBeenCalledTimes(1);
    expect(eventTypes()).toEqual(['CALL_FINISHED']);
    expect(enrollmentUpdate).not.toHaveBeenCalled();
    expect(taskCreate).not.toHaveBeenCalled();
  });

  it('a do-not-call is honoured even when the enrollment has already ended', async () => {
    enrollmentFind.mockResolvedValue(enrollment({ status: 'STOPPED' }));
    await result({ status: 'COMPLETED', salesOutcome: 'DO_NOT_CALL', summary: 'stop' });
    expect(suppressionUpsert).toHaveBeenCalledTimes(1);
    expect(addDoNotCall).toHaveBeenCalledTimes(1);
  });
});
