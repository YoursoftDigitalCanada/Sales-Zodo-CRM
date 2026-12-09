const connHealthy = jest.fn();
const suppressionFind = jest.fn();
const callFindFirst = jest.fn();
const consume = jest.fn();
const readUsage = jest.fn();
const recordUsage = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSuppression: { findUnique: (...a: unknown[]) => suppressionFind(...a) },
    aiRepCall: { findFirst: (...a: unknown[]) => callFindFirst(...a) },
    tenantSettings: { findUnique: jest.fn() },
    aiRepEvent: { count: jest.fn() },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-limits', () => ({
  consumeLimit: (...a: unknown[]) => consume(...a),
  readUsage: (...a: unknown[]) => readUsage(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({
  isPersonalEmail: () => false,
  outreachService: { isSuppressed: jest.fn() },
}));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({ mailboxRepository: { getRuntimeConfig: jest.fn() } }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn() } }));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({ connectionHealthy: (...a: unknown[]) => connHealthy(...a) }));

import { TooManyRequestsError } from '../../src/common/errors/HttpErrors';
import { callTimeZone, checkCall, releaseCallSlot, CallGuardSettings } from '../../src/modules/ai-rep/ai-rep.guard';

const settings: CallGuardSettings = {
  enabled: true, paused: false, callsEnabled: true, callStart: '09:30', callEnd: '17:30',
  callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: 'agent1',
};
const enrollment = { id: 'e1', tenantId: 't1', ownerUserId: 'u1', callAttempts: 0, phoneBad: false };
const lead = { id: 'l1', phone: '416-555-0123', mobileNo: null, country: 'Canada', timezone: 'America/Toronto', doNotContact: false };

// 2026-12-09 is a Wednesday. Toronto UTC-5, Kolkata UTC+5:30 in December.
const toronto11 = new Date('2026-12-09T16:00:00Z'); // 11:00 Toronto, 21:30 Kolkata

beforeEach(() => {
  jest.resetAllMocks();
  connHealthy.mockResolvedValue(true);
  suppressionFind.mockResolvedValue(null);
  callFindFirst.mockResolvedValue(null);
  consume.mockResolvedValue(undefined);
  readUsage.mockResolvedValue(0);
});

describe('call guard (C3)', () => {
  it('allows a normal call and returns the E.164 number and the zone', async () => {
    const r = await checkCall(settings, enrollment, lead, toronto11);
    expect(r).toEqual({ ok: true, to: '+14165550123', timeZone: 'America/Toronto' });
    expect(consume).toHaveBeenCalledWith('calls', 'ai-rep:t1', 50);
  });

  it('retries in a few minutes when the AI Sales Rep is off or paused', async () => {
    for (const patch of [{ enabled: false }, { paused: true }]) {
      const r = await checkCall({ ...settings, ...patch }, enrollment, lead, toronto11) as { retryAt: Date };
      expect(r.retryAt.getTime()).toBe(toronto11.getTime() + 15 * 60_000);
    }
  });

  it('skips when calls are switched off or the connection is not healthy', async () => {
    expect(await checkCall({ ...settings, callsEnabled: false }, enrollment, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/switched off/) });
    connHealthy.mockResolvedValue(false);
    expect(await checkCall(settings, enrollment, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/connection/) });
    expect(connHealthy).toHaveBeenCalledWith('t1');
  });

  it('skips when no voice agent is chosen', async () => {
    expect(await checkCall({ ...settings, voiceAgentId: null }, enrollment, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/voice agent/) });
  });

  it('stops for a do-not-contact lead', async () => {
    expect(await checkCall(settings, enrollment, { ...lead, doNotContact: true }, toronto11)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
  });

  it('uses phone, then mobileNo; skips with a reason when neither can be dialled', async () => {
    const r = await checkCall(settings, enrollment, { ...lead, phone: 'n/a', mobileNo: '647 555 0100' }, toronto11);
    expect(r).toMatchObject({ ok: true, to: '+16475550100' });
    expect(await checkCall(settings, enrollment, { ...lead, phone: null, mobileNo: null }, toronto11)).toMatchObject({ skip: true, reason: 'Lead has no phone number' });
    expect(await checkCall(settings, enrollment, { ...lead, phone: '5550123' }, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/cannot be dialled/) });
  });

  it('skips a suppressed number (tenant-scoped lookup) and a number marked wrong', async () => {
    suppressionFind.mockResolvedValue({ id: 's1' });
    expect(await checkCall(settings, enrollment, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/do-not-call/) });
    expect(suppressionFind.mock.calls[0][0].where.tenantId_channel_value).toEqual({ tenantId: 't1', channel: 'PHONE', value: '+14165550123' });
    suppressionFind.mockResolvedValue(null);
    expect(await checkCall(settings, { ...enrollment, phoneBad: true }, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/wrong/) });
  });

  it('needs a known timezone: the lead\'s, or the single zone of the country; never a guess', async () => {
    const noZone = { ...lead, timezone: null, country: 'Canada' };
    expect(await checkCall(settings, enrollment, noZone, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/timezone/) });
    expect(await checkCall(settings, enrollment, { ...noZone, timezone: 'Not/AZone' }, toronto11)).toMatchObject({ skip: true });
    expect(callTimeZone({ timezone: null, country: 'India' })).toBe('Asia/Kolkata');
    const india = { id: 'l2', phone: '98765 43210', country: 'India', timezone: null };
    // 11:00 in Kolkata is 05:30 UTC
    expect(await checkCall(settings, enrollment, india, new Date('2026-12-09T05:30:00Z'))).toEqual({ ok: true, to: '+919876543210', timeZone: 'Asia/Kolkata' });
  });

  it('enforces the calling hours in the lead\'s local time, in two timezones', async () => {
    // Same instant: 11:00 in Toronto is inside the window, 21:30 in Kolkata is outside.
    const kolkata = { ...lead, phone: '98765 43210', country: 'India', timezone: 'Asia/Kolkata' };
    expect(await checkCall(settings, enrollment, lead, toronto11)).toMatchObject({ ok: true });
    const late = await checkCall(settings, enrollment, kolkata, toronto11) as { retryAt: Date };
    // next window start: Thursday 09:30 Kolkata = 04:00 UTC
    expect(late.retryAt.toISOString()).toBe('2026-12-10T04:00:00.000Z');
    // Toronto at 08:00 local (13:00 UTC) is before 09:30: retry today at 09:30 = 14:30 UTC
    const early = await checkCall(settings, enrollment, lead, new Date('2026-12-09T13:00:00Z')) as { retryAt: Date };
    expect(early.retryAt.toISOString()).toBe('2026-12-09T14:30:00.000Z');
    // Exactly 17:30 local is outside (end is exclusive): 22:30 UTC
    expect(await checkCall(settings, enrollment, lead, new Date('2026-12-09T22:30:00Z'))).toHaveProperty('retryAt');
    expect(await checkCall(settings, enrollment, lead, new Date('2026-12-09T22:29:00Z'))).toMatchObject({ ok: true });
  });

  it('enforces the calling days (a Saturday moves to Monday)', async () => {
    const saturday = new Date('2026-12-12T16:00:00Z'); // 11:00 Toronto
    const r = await checkCall(settings, enrollment, lead, saturday) as { retryAt: Date };
    expect(r.retryAt.toISOString()).toBe('2026-12-14T14:30:00.000Z');
    const everyDay = await checkCall({ ...settings, callDays: [0, 1, 2, 3, 4, 5, 6] }, enrollment, lead, saturday);
    expect(everyDay).toMatchObject({ ok: true });
  });

  it('skips once the per-lead attempts are used up', async () => {
    expect(await checkCall(settings, { ...enrollment, callAttempts: 3 }, lead, toronto11)).toMatchObject({ skip: true, reason: expect.stringMatching(/3 call attempts/) });
    expect(await checkCall(settings, { ...enrollment, callAttempts: 2 }, lead, toronto11)).toMatchObject({ ok: true });
  });

  it('keeps one working day between calls to a lead, ignoring failed calls', async () => {
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-09T14:30:00Z') }); // today 09:30 Toronto
    const r = await checkCall(settings, enrollment, lead, toronto11) as { retryAt: Date };
    expect(r.retryAt.toISOString()).toBe('2026-12-10T14:30:00.000Z');
    expect(callFindFirst.mock.calls[0][0].where).toMatchObject({ tenantId: 't1', leadId: 'l1', status: { notIn: ['FAILED', 'CANCELLED'] } });
    // a Friday call: the next working day is Monday
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-11T14:30:00Z') });
    const fri = await checkCall(settings, enrollment, lead, new Date('2026-12-11T16:00:00Z')) as { retryAt: Date };
    expect(fri.retryAt.toISOString()).toBe('2026-12-14T14:30:00.000Z');
    // yesterday's call is old enough
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-08T14:30:00Z') });
    expect(await checkCall(settings, enrollment, lead, toronto11)).toMatchObject({ ok: true });
  });

  it('the gap is calendar based: it ends when the calling window opens on the next working day', async () => {
    // Last call Tuesday 16:00 Toronto: the next working day is Wednesday, the gap ends at Wednesday 09:30, whatever the clock time of the call was.
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-08T21:00:00Z') });
    expect(await checkCall(settings, enrollment, lead, new Date('2026-12-09T15:00:00Z'))).toMatchObject({ ok: true });
    // Last call Friday 16:00: Saturday and Sunday are not working days, so the gap ends Monday 09:30 (14:30Z).
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-11T21:00:00Z') });
    const r = await checkCall(settings, enrollment, lead, new Date('2026-12-14T14:29:00Z')) as { retryAt: Date };
    expect(r.retryAt.toISOString()).toBe('2026-12-14T14:30:00.000Z');
    expect(await checkCall(settings, enrollment, lead, new Date('2026-12-14T14:30:00Z'))).toMatchObject({ ok: true });
  });

  it('applies the per-tenant daily maximum and pushes to the next window', async () => {
    consume.mockRejectedValue(new TooManyRequestsError('limit'));
    const r = await checkCall(settings, enrollment, lead, toronto11) as { retryAt: Date };
    expect(r.retryAt.toISOString()).toBe('2026-12-10T14:30:00.000Z');
    consume.mockRejectedValue(new Error('redis down'));
    await expect(checkCall(settings, enrollment, lead, toronto11)).rejects.toThrow('redis down');
  });

  it('the read-only pre-check does not consume the daily limit but still honours it', async () => {
    expect(await checkCall({ ...settings, consumeTenantLimit: false }, enrollment, lead, toronto11)).toMatchObject({ ok: true });
    expect(consume).not.toHaveBeenCalled();
    readUsage.mockResolvedValue(50);
    expect(await checkCall({ ...settings, consumeTenantLimit: false }, enrollment, lead, toronto11)).toHaveProperty('retryAt');
  });

  it('releaseCallSlot gives a counted call back', async () => {
    await releaseCallSlot('t1');
    expect(recordUsage).toHaveBeenCalledWith('calls', 'ai-rep:t1', -1);
  });
});
