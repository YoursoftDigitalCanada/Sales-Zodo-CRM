// Channels fix round 2: how the call engine handles each answer of the platform to a call start (platform mocked, no network).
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
const connUpdate = jest.fn();
const callDelete = jest.fn();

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
      deleteMany: (...a: unknown[]) => callDelete(...a),
    },
    aiRepSuppression: { upsert: (...a: unknown[]) => suppressionUpsert(...a) },
    aiRepVoiceConnection: { updateMany: (...a: unknown[]) => connUpdate(...a) },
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

beforeEach(() => {
  for (const fn of [enrollmentFind, enrollmentUpdate, leadFind, leadUpdate, eventCount, eventFind, callFindFirst, callCreate, callCount, callUpdate,
    suppressionUpsert, getSettings, guardCheck, checkCall, releaseCallSlot, findNewReplies, chooseProduct, writeStepEmail, sendAsOwner, logEvent,
    isSuppressed, notify, getVoiceClient, recordVoiceSuccess, recordVoiceFailure, buildStartCallRequest, applyCallResult, failCallByTimeout,
    startCall, getCall, connUpdate, callDelete]) fn.mockReset();
  connUpdate.mockResolvedValue({ count: 1 });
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
  callDelete.mockResolvedValue({ count: 1 });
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


const lastCallUpdate = () => callUpdate.mock.calls.at(-1)![0].data;

describe('call start answers of the platform (fix round 2)', () => {
  it('503 CALL_UNCONFIRMED with a call id: recorded as started-unconfirmed with that id, waits for the webhook, no outage, no redial, slot kept', async () => {
    startCall.mockRejectedValue(new VoiceError('CALL_UNCONFIRMED', 'x', 503, 'CALL_UNCONFIRMED', { callId: 'plat9' }));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'call_started', detail: 'call1' });
    expect(callUpdate.mock.calls.map((c) => c[0].data)).toContainEqual(expect.objectContaining({ platformCallId: 'plat9', startUnconfirmed: true, unknownStarts: { increment: 1 } }));
    expect(recordVoiceFailure).not.toHaveBeenCalled();
    expect(releaseCallSlot).not.toHaveBeenCalled();
    expect(startCall).toHaveBeenCalledTimes(1);
    expect(lastUpdate()).toMatchObject({ nextActionType: 'CALL', nextActionAt: new Date(NOW.getTime() + 30 * MIN) });
    expect(notify).not.toHaveBeenCalled();
  });

  it('503 CALL_UNCONFIRMED without a call id: the key is kept for a retry with the SAME key and it still never counts as an outage', async () => {
    startCall.mockRejectedValue(new VoiceError('CALL_UNCONFIRMED', 'x', 503, 'CALL_UNCONFIRMED'));
    await processEnrollment('en1', NOW);
    expect(lastCallUpdate()).toMatchObject({ startUnconfirmed: true, unknownStarts: { increment: 1 } });
  });

  it('a stored unconfirmed start (no platform id) is replayed with the same idempotency key', async () => {
    callFindFirst.mockImplementation(async (a: { where: { startUnconfirmed?: boolean } }) => (a.where.startUnconfirmed ? { id: 'call7', attempt: 2, idempotencyKey: 'en1:attempt-2', unknownStarts: 1, startUnconfirmed: true, platformCallId: null } : null));
    await processEnrollment('en1', NOW);
    expect(buildStartCallRequest.mock.calls[0][0]).toMatchObject({ idempotencyKey: 'en1:attempt-2' });
    expect(callCreate).not.toHaveBeenCalled();
  });

  it('409 CALL_UNCONFIRMED_PENDING: no second call, the row is closed without using the lead attempt, looked at again in 5 minutes, no outage', async () => {
    startCall.mockRejectedValue(new VoiceError('CALL_UNCONFIRMED_PENDING', 'x', 409, 'CALL_UNCONFIRMED_PENDING', { callId: 'plat3' }));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'retry_later', detail: 'call_unconfirmed_pending' });
    expect(callDelete).toHaveBeenCalledTimes(1); // a re-check leaves no row behind
    expect(updates().some((d) => 'callAttempts' in d)).toBe(false);
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 5 * MIN) });
    expect(recordVoiceFailure).not.toHaveBeenCalled();
    expect(releaseCallSlot).toHaveBeenCalledWith(TENANT);
  });

  it('400 about the destination: this lead number is marked not callable; the tenant is never paused', async () => {
    startCall.mockRejectedValue(new VoiceError('BAD_DESTINATION', 'The number is unverified on a trial account', 400));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'retry_later', detail: 'bad_destination' });
    expect(enrollmentUpdate.mock.calls.map((c) => c[0].data)).toContainEqual({ phoneBad: true });
    expect(recordVoiceFailure).not.toHaveBeenCalled();
    expect(connUpdate).not.toHaveBeenCalled();
  });

  it('422 TWILIO_ACCOUNT_PROBLEM: calling pauses for the tenant (until the owner fixes it), the owner is pointed to Settings, Channels & AI, the lead attempt is not used', async () => {
    startCall.mockRejectedValue(new VoiceError('TWILIO_ACCOUNT_PROBLEM', 'Account suspended', 422, 'TWILIO_ACCOUNT_PROBLEM'));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'retry_later', detail: 'twilio_account_problem' });
    expect(connUpdate.mock.calls[0][0]).toMatchObject({ where: { tenantId: TENANT }, data: { failureCount: 3, lastError: expect.stringContaining('Twilio account problem') } });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({ tenantId: TENANT, type: 'WARNING', actionUrl: '/settings/channels', message: expect.stringContaining('Settings, Channels & AI') });
    expect(recordVoiceFailure).not.toHaveBeenCalled();
    expect(updates().some((d) => 'callAttempts' in d)).toBe(false);
  });

  it('429 RATE_LIMITED: backs off 10 minutes, counts nowhere', async () => {
    startCall.mockRejectedValue(new VoiceError('RATE_LIMITED', 'slow down', 429, 'RATE_LIMITED'));
    const r = await processEnrollment('en1', NOW);
    expect(r).toEqual({ outcome: 'retry_later', detail: 'rate_limited' });
    expect(lastUpdate()).toMatchObject({ nextActionAt: new Date(NOW.getTime() + 10 * MIN) });
    expect(recordVoiceFailure).not.toHaveBeenCalled();
    expect(releaseCallSlot).toHaveBeenCalledWith(TENANT);
  });
});
