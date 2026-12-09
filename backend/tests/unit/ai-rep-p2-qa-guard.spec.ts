// QA (Phase 2, C3): the call guard at the edges: hours and days in two zones, DST change
// days, timezone sources, suppression formats, gap, attempts, daily maximum, tenant scope.
const connHealthy = jest.fn();
const suppressionFind = jest.fn();
const callFindFirst = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSuppression: { findUnique: (...a: unknown[]) => suppressionFind(...a) },
    aiRepCall: { findFirst: (...a: unknown[]) => callFindFirst(...a) },
    tenantSettings: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Asia/Kolkata' }) },
    aiRepEvent: { count: jest.fn() },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({ isPersonalEmail: () => false, outreachService: { isSuppressed: jest.fn() } }));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({ mailboxRepository: { getRuntimeConfig: jest.fn() } }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn() } }));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({ connectionHealthy: (...a: unknown[]) => connHealthy(...a) }));

import { checkCall, CallGuardSettings, nextWindowStart, addWorkingDays } from '../../src/modules/ai-rep/ai-rep.guard';

let seq = 0;
const settings: CallGuardSettings = {
  enabled: true, paused: false, callsEnabled: true, callStart: '09:30', callEnd: '17:30',
  callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: 'agent1',
};
const enr = (over: Record<string, unknown> = {}) => ({ id: `e${++seq}`, tenantId: `qa-tenant-${seq}`, ownerUserId: 'u1', callAttempts: 0, phoneBad: false, ...over });
const toronto = { id: 'l1', phone: '416-555-0123', country: 'Canada', timezone: 'America/Toronto' };
const kolkata = { id: 'l2', phone: '98765 43210', country: 'India', timezone: 'Asia/Kolkata' };
const iso = (r: any) => (r.retryAt ? r.retryAt.toISOString() : r);

beforeEach(() => {
  connHealthy.mockReset().mockResolvedValue(true);
  suppressionFind.mockReset().mockResolvedValue(null);
  callFindFirst.mockReset().mockResolvedValue(null);
});

describe('calling hours and days at the boundaries', () => {
  // Wed 2026-12-09: Toronto UTC-5, Kolkata UTC+5:30
  it('Toronto: 09:29 not yet (retry 09:30), 09:30 ok, 17:29 ok, 17:30 closed (retry next morning)', async () => {
    expect(iso(await checkCall(settings, enr(), toronto, new Date('2026-12-09T14:29:00Z')))).toBe('2026-12-09T14:30:00.000Z');
    expect((await checkCall(settings, enr(), toronto, new Date('2026-12-09T14:30:00Z'))).ok).toBe(true);
    expect((await checkCall(settings, enr(), toronto, new Date('2026-12-09T22:29:00Z'))).ok).toBe(true);
    expect(iso(await checkCall(settings, enr(), toronto, new Date('2026-12-09T22:30:00Z')))).toBe('2026-12-10T14:30:00.000Z');
  });

  it('Kolkata: 09:29 not yet, 09:30 ok, 17:29 ok, 17:30 closed', async () => {
    expect((await checkCall(settings, enr(), kolkata, new Date('2026-12-09T03:59:00Z'))).ok).toBe(false);
    expect((await checkCall(settings, enr(), kolkata, new Date('2026-12-09T04:00:00Z'))).ok).toBe(true);
    expect((await checkCall(settings, enr(), kolkata, new Date('2026-12-09T11:59:00Z'))).ok).toBe(true);
    expect(iso(await checkCall(settings, enr(), kolkata, new Date('2026-12-09T12:00:00Z')))).toBe('2026-12-10T04:00:00.000Z');
  });

  it('weekend: Friday evening and all of Saturday and Sunday retry on Monday 09:30 local', async () => {
    for (const at of ['2026-12-11T23:00:00Z', '2026-12-12T16:00:00Z', '2026-12-13T16:00:00Z']) {
      expect(iso(await checkCall(settings, enr(), toronto, new Date(at)))).toBe('2026-12-14T14:30:00.000Z');
    }
  });

  it('a zone where the local day differs from UTC: Toronto Monday 21:00Z Sunday is still Sunday local', async () => {
    // Mon 2026-12-14 02:00Z = Sunday 21:00 Toronto
    expect(iso(await checkCall(settings, enr(), toronto, new Date('2026-12-14T02:00:00Z')))).toBe('2026-12-14T14:30:00.000Z');
  });

  it('custom days: Saturday-only calling', async () => {
    const sat = { ...settings, callDays: [6] };
    expect((await checkCall(sat, enr(), toronto, new Date('2026-12-12T16:00:00Z'))).ok).toBe(true);
    expect((await checkCall(sat, enr(), toronto, new Date('2026-12-11T16:00:00Z'))).ok).toBe(false);
  });

  describe('daylight saving change days', () => {
    it('Toronto spring forward (Sun 2027-03-14): Friday 17:30 EST retries Monday 09:30 EDT (13:30Z)', async () => {
      expect(iso(await checkCall(settings, enr(), toronto, new Date('2027-03-12T22:30:00Z')))).toBe('2027-03-15T13:30:00.000Z');
      expect((await checkCall(settings, enr(), toronto, new Date('2027-03-15T13:29:00Z'))).ok).toBe(false);
      expect((await checkCall(settings, enr(), toronto, new Date('2027-03-15T13:30:00Z'))).ok).toBe(true);
    });
    it('Toronto fall back (Sun 2026-11-01): Friday 17:30 EDT retries Monday 09:30 EST (14:30Z)', async () => {
      expect(iso(await checkCall(settings, enr(), toronto, new Date('2026-10-30T21:30:00Z')))).toBe('2026-11-02T14:30:00.000Z');
      expect((await checkCall(settings, enr(), toronto, new Date('2026-11-02T14:29:00Z'))).ok).toBe(false);
      expect((await checkCall(settings, enr(), toronto, new Date('2026-11-02T14:30:00Z'))).ok).toBe(true);
    });
    it('calling on the DST change day itself (Sunday allowed): window start is 09:30 local on both changes', async () => {
      const all = { ...settings, callDays: [0, 1, 2, 3, 4, 5, 6] };
      expect(nextWindowStart({ sendDays: all.callDays, quietStart: '09:30' }, 'America/Toronto', new Date('2027-03-13T23:00:00Z')).toISOString()).toBe('2027-03-14T13:30:00.000Z');
      expect(nextWindowStart({ sendDays: all.callDays, quietStart: '09:30' }, 'America/Toronto', new Date('2026-10-31T23:00:00Z')).toISOString()).toBe('2026-11-01T14:30:00.000Z');
      expect((await checkCall(all, enr(), toronto, new Date('2027-03-14T13:30:00Z'))).ok).toBe(true);
      expect((await checkCall(all, enr(), toronto, new Date('2027-03-14T13:29:00Z'))).ok).toBe(false);
    });
    it('southern hemisphere zone (Auckland, DST starts Sun 2026-09-27): Friday close to Monday open', async () => {
      const nz = { id: 'l3', phone: '021 123 4567', country: 'New Zealand', timezone: 'Pacific/Auckland' };
      // Fri 2026-09-25 17:30 NZST (UTC+12) = 05:30Z; Mon 09:30 NZDT (UTC+13) = Sun 20:30Z
      expect(iso(await checkCall(settings, enr(), nz, new Date('2026-09-25T05:30:00Z')))).toBe('2026-09-27T20:30:00.000Z');
    });
    it('addWorkingDays across the spring change keeps the wall clock: Fri 10:00 EST + 1 working day = Mon 10:00 EDT', () => {
      const r = addWorkingDays(new Date('2027-03-12T15:00:00Z'), 1, { sendDays: [1, 2, 3, 4, 5] }, 'America/Toronto');
      expect(r.toISOString()).toBe('2027-03-15T14:00:00.000Z');
    });
  });
});

describe('timezone sources', () => {
  it('lead without a timezone and with a many-zone country is skipped, never judged in the tenant zone (Kolkata here)', async () => {
    const r: any = await checkCall(settings, enr(), { id: 'x', phone: '416-555-0123', country: 'Canada' }, new Date('2026-12-09T15:00:00Z'));
    expect(r).toMatchObject({ ok: false, skip: true });
  });
  it('lead without a timezone but a single-zone country uses that zone', async () => {
    const r: any = await checkCall(settings, enr(), { id: 'x', phone: '07911 123456', country: 'United Kingdom' }, new Date('2026-12-09T10:00:00Z'));
    expect(r).toMatchObject({ ok: true, timeZone: 'Europe/London' });
  });
  it('an invalid timezone string falls back to the country, or skips', async () => {
    expect(await checkCall(settings, enr(), { id: 'x', phone: '416-555-0123', country: 'Canada', timezone: 'Mars/Phobos' }, new Date('2026-12-09T15:00:00Z'))).toMatchObject({ skip: true });
    expect(await checkCall(settings, enr(), { id: 'x', phone: '98765 43210', country: 'India', timezone: 'Mars/Phobos' }, new Date('2026-12-09T05:00:00Z'))).toMatchObject({ ok: true, timeZone: 'Asia/Kolkata' });
  });
});

describe('phone suppression, any written format of the same number', () => {
  const formats = ['(416) 555-0123', '416.555.0123', '+1 416 555 0123', '1-416-555-0123', '4165550123 ext 22', '001 416 555 0123', ' 416 555 0123 x9 '];
  for (const phone of formats) {
    it(`"${phone}" looks up +14165550123 in this tenant only`, async () => {
      const e = enr();
      suppressionFind.mockResolvedValue({ id: 's' });
      const r: any = await checkCall(settings, e, { ...toronto, phone }, new Date('2026-12-09T15:00:00Z'));
      expect(r).toMatchObject({ skip: true, reason: expect.stringMatching(/do-not-call/) });
      expect(suppressionFind).toHaveBeenCalledWith(expect.objectContaining({
        where: { tenantId_channel_value: { tenantId: e.tenantId, channel: 'PHONE', value: '+14165550123' } },
      }));
    });
  }
  it('mobileNo is used when phone is not dialable, and that number is the one checked', async () => {
    const e = enr();
    await checkCall(settings, e, { ...toronto, phone: 'n/a', mobileNo: '647 555 0199' }, new Date('2026-12-09T15:00:00Z'));
    expect(suppressionFind.mock.calls[0][0].where.tenantId_channel_value.value).toBe('+16475550199');
  });
});

describe('phone numbers written with a national trunk digit after the country code', () => {
  it('C2-BUG-3: "+44 (0)20 7946 0958" is dialled as +442079460958, not +4402079460958', async () => {
    const r: any = await checkCall(settings, enr(), { id: 'x', phone: '+44 (0)20 7946 0958', country: 'United Kingdom', timezone: 'Europe/London' }, new Date('2026-12-09T10:00:00Z'));
    expect(r.ok).toBe(true);
    expect(r.to).toBe('+442079460958');
  });
});

describe('attempts, minimum gap, daily maximum, tenant scope', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  it('per-lead attempts: 2 of 3 allowed, 3 of 3 skipped', async () => {
    expect((await checkCall(settings, enr({ callAttempts: 2 }), toronto, now)).ok).toBe(true);
    expect(await checkCall(settings, enr({ callAttempts: 3 }), toronto, now)).toMatchObject({ skip: true });
  });
  it('minimum gap of 1 working day (calendar): a call last Friday 10:00 blocks Saturday and Sunday and the Monday morning before 09:30, and frees Monday 09:30', async () => {
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-11T15:00:00Z'), salesOutcome: null });
    const e = enr();
    expect(iso(await checkCall(settings, e, toronto, new Date('2026-12-12T16:00:00Z')))).toBe('2026-12-14T14:30:00.000Z');
    expect(iso(await checkCall(settings, e, toronto, new Date('2026-12-14T14:29:00Z')))).toBe('2026-12-14T14:30:00.000Z');
    expect((await checkCall(settings, e, toronto, new Date('2026-12-14T14:30:00Z'))).ok).toBe(true);
    expect(callFindFirst.mock.calls[0][0].where).toMatchObject({ tenantId: e.tenantId, leadId: 'l1', status: { notIn: ['FAILED', 'CANCELLED'] } });
  });
  it('gap after an afternoon call on a Wednesday: Thursday 09:30 is allowed, Wednesday evening is not', async () => {
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-09T19:00:00Z'), salesOutcome: null }); // Wed 14:00 Toronto
    expect((await checkCall(settings, enr(), toronto, new Date('2026-12-10T14:30:00Z'))).ok).toBe(true);
    expect((await checkCall(settings, enr(), toronto, new Date('2026-12-10T14:29:00Z'))).ok).toBe(false);
  });
  it('a callback the lead asked for is not held back by the gap', async () => {
    callFindFirst.mockResolvedValue({ startedAt: new Date('2026-12-09T14:50:00Z'), salesOutcome: 'CALLBACK_REQUESTED' });
    expect((await checkCall(settings, enr(), toronto, now)).ok).toBe(true);
  });
  it('daily maximum: the 3rd call of a maximum of 2 is not placed and retried at the next window start', async () => {
    const e = enr();
    const s = { ...settings, maxCallsPerDay: 2 };
    expect((await checkCall(s, e, toronto, now)).ok).toBe(true);
    expect((await checkCall(s, e, toronto, now)).ok).toBe(true);
    expect(iso(await checkCall(s, e, toronto, now))).toBe('2026-12-10T14:30:00.000Z');
  });
  it('the pre-check (consumeTenantLimit false) does not use up the daily maximum', async () => {
    const e = enr();
    const s = { ...settings, maxCallsPerDay: 1 };
    for (let i = 0; i < 5; i++) expect((await checkCall({ ...s, consumeTenantLimit: false }, e, toronto, now)).ok).toBe(true);
    expect((await checkCall(s, e, toronto, now)).ok).toBe(true);
    expect((await checkCall({ ...s, consumeTenantLimit: false }, e, toronto, now)).ok).toBe(false);
  });
  it('the daily maximum is per tenant: another tenant is unaffected', async () => {
    const s = { ...settings, maxCallsPerDay: 1 };
    expect((await checkCall(s, enr(), toronto, now)).ok).toBe(true);
    expect((await checkCall(s, enr(), toronto, now)).ok).toBe(true);
  });
  it('a failed gap lookup of another lead is impossible: the gap query always carries the lead id', async () => {
    await checkCall(settings, enr(), toronto, now);
    expect(callFindFirst.mock.calls[0][0].where.leadId).toBe('l1');
  });
});

describe('order of the rules', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  it('feature off or paused: look again in 15 minutes, nothing else is read', async () => {
    const r: any = await checkCall({ ...settings, enabled: false }, enr(), toronto, now);
    expect(r.retryAt.toISOString()).toBe('2026-12-09T15:15:00.000Z');
    expect(connHealthy).not.toHaveBeenCalled();
  });
  it('unhealthy connection, no agent, calls off, doNotContact, phoneBad: each is its own refusal', async () => {
    connHealthy.mockResolvedValue(false);
    expect(await checkCall(settings, enr(), toronto, now)).toMatchObject({ skip: true, reason: expect.stringMatching(/connection/) });
    connHealthy.mockResolvedValue(true);
    expect(await checkCall({ ...settings, voiceAgentId: '' }, enr(), toronto, now)).toMatchObject({ skip: true });
    expect(await checkCall({ ...settings, callsEnabled: false }, enr(), toronto, now)).toMatchObject({ skip: true });
    expect(await checkCall(settings, enr(), { ...toronto, doNotContact: true }, now)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
    expect(await checkCall(settings, enr({ phoneBad: true }), toronto, now)).toMatchObject({ skip: true });
  });
});
