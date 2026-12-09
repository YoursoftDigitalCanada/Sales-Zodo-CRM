// QA (task 3): edge cases for the AI Sales Rep guard.
// Uses the real isPersonalEmail/normalizeEmail and the real daily-limit
// counters (memory store, Redis mocked off); prisma, mailbox and
// notifications are mocked.

const tenantSettingsFind = jest.fn();
const eventCount = jest.fn();
const suppressionFind = jest.fn();
const getRuntimeConfig = jest.fn();
const notifyCreate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    tenantSettings: { findUnique: (...a: unknown[]) => tenantSettingsFind(...a) },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a) },
    emailSuppression: { findUnique: (...a: unknown[]) => suppressionFind(...a) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: (...a: unknown[]) => getRuntimeConfig(...a) },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: (...a: unknown[]) => notifyCreate(...a) },
}));

import { randomUUID } from 'crypto';
import {
  addWorkingDays, check, GuardResult, GuardSettings, inWindow, localParts, nextWindowStart,
  resolveTimeZone, validTimeZone,
} from '../../src/modules/ai-rep/ai-rep.guard';
import { DEFAULT_SETTINGS } from '../../src/modules/ai-rep/ai-rep.settings';

const MIN = 60_000;
const at = (iso: string) => new Date(iso);
const base: GuardSettings = {
  enabled: true, paused: false, quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1, maxPerTenantPerDay: 1000, allowPersonalEmails: false,
};
const lead = { id: 'l1', email: 'buyer@acme.com', timezone: 'America/Toronto', doNotContact: false };
// A fresh tenant per test so the in-memory daily counters never leak between tests.
let enrollment: { id: string; tenantId: string; ownerUserId: string };
const inside = at('2026-12-09T15:00:00Z'); // Wed 10:00 Toronto
const fullSmtp = (tenantId: string) => ({ tenantId, userId: 'u1', smtp: { host: 'smtp.x', user: 'u', pass: 'p' } });

const retryOf = (r: GuardResult): Date => {
  if (r.ok || !('retryAt' in r)) throw new Error(`expected retryAt, got ${JSON.stringify(r)}`);
  return r.retryAt;
};

beforeEach(() => {
  jest.resetAllMocks();
  enrollment = { id: `e-${randomUUID()}`, tenantId: `t-${randomUUID()}`, ownerUserId: 'u1' };
  tenantSettingsFind.mockResolvedValue({ timezone: 'UTC' });
  eventCount.mockResolvedValue(0);
  suppressionFind.mockResolvedValue(null);
  getRuntimeConfig.mockImplementation(async () => fullSmtp(enrollment.tenantId));
  notifyCreate.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('feature off by default', () => {
  it('DEFAULT_SETTINGS are off and the guard does nothing but retry in 15 minutes', async () => {
    expect(DEFAULT_SETTINGS.enabled).toBe(false);
    const s = { ...base, ...DEFAULT_SETTINGS } as unknown as GuardSettings;
    const r = await check(s, enrollment, { ...lead, doNotContact: true }, inside);
    expect(retryOf(r).getTime() - inside.getTime()).toBe(15 * MIN);
    expect(suppressionFind).not.toHaveBeenCalled();
    expect(getRuntimeConfig).not.toHaveBeenCalled();
    expect(notifyCreate).not.toHaveBeenCalled();
    expect(eventCount).not.toHaveBeenCalled();
  });

  it('paused wins even when enabled, and consumes no tenant quota', async () => {
    const s = { ...base, paused: true, maxPerTenantPerDay: 1 };
    for (let i = 0; i < 3; i++) expect(retryOf(await check(s, enrollment, lead, inside))).toBeInstanceOf(Date);
    // Quota is still intact once unpaused.
    expect(await check({ ...s, paused: false }, enrollment, lead, inside)).toEqual({ ok: true });
  });
});

describe('check order and opted-out leads', () => {
  it('do-not-contact beats every other reason (suppressed, personal, no mailbox, outside window)', async () => {
    suppressionFind.mockResolvedValue({ id: 's' });
    getRuntimeConfig.mockResolvedValue(null);
    const r = await check(base, enrollment, { ...lead, email: 'x@gmail.com', doNotContact: true }, at('2026-12-12T04:00:00Z'));
    expect(r).toMatchObject({ ok: false, block: 'STOP', outcome: 'OPTED_OUT' });
    expect(notifyCreate).not.toHaveBeenCalled();
  });

  it('suppressed beats personal and mailbox', async () => {
    suppressionFind.mockResolvedValue({ id: 's' });
    getRuntimeConfig.mockResolvedValue(null);
    expect(await check(base, enrollment, { ...lead, email: 'x@gmail.com' }, inside)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
  });

  it('personal beats mailbox; mailbox beats the sending window', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    expect(await check(base, enrollment, { ...lead, email: 'x@gmail.com' }, inside)).toMatchObject({ block: 'STOP', outcome: 'UNREACHABLE' });
    expect(await check(base, enrollment, lead, at('2026-12-12T04:00:00Z'))).toMatchObject({ block: 'PAUSE' });
  });

  it('suppression lookup is scoped to the enrollment tenant and uses the normalized address', async () => {
    suppressionFind.mockResolvedValue({ id: 's' });
    const r = await check(base, enrollment, { ...lead, email: '  Buyer@ACME.com ' }, inside);
    expect(r).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
    expect(suppressionFind.mock.calls[0][0].where.tenantId_email).toEqual({ tenantId: enrollment.tenantId, email: 'buyer@acme.com' });
  });

  it('personal address detection is case and whitespace insensitive', async () => {
    for (const email of ['BOB@GMAIL.COM', '  bob@Hotmail.CA  ', 'a@icloud.com']) {
      expect(await check(base, enrollment, { ...lead, email }, inside)).toMatchObject({ block: 'STOP', outcome: 'UNREACHABLE' });
    }
    // Lookalike business domains are not personal.
    expect(await check(base, enrollment, { ...lead, email: 'bob@gmail.company.com' }, inside)).toEqual({ ok: true });
  });

  it('doNotContact null/undefined is treated as false', async () => {
    expect(await check(base, enrollment, { ...lead, doNotContact: null }, inside)).toEqual({ ok: true });
    expect(await check(base, enrollment, { id: 'l1', email: 'a@b.com', timezone: 'America/Toronto' }, inside)).toEqual({ ok: true });
  });

  it('an empty or missing email never hits the suppression table with an empty key', async () => {
    for (const email of [null, undefined, '', '   ']) {
      await check(base, enrollment, { ...lead, email }, inside);
    }
    expect(suppressionFind).not.toHaveBeenCalled();
  });

  it('a suppression lookup failure throws; it never returns ok', async () => {
    suppressionFind.mockRejectedValue(new Error('db down'));
    await expect(check(base, enrollment, lead, inside)).rejects.toThrow('db down');
  });

  it('no block or deferral ever consumes the tenant quota', async () => {
    const s = { ...base, maxPerTenantPerDay: 1 };
    await check(s, enrollment, { ...lead, doNotContact: true }, inside);
    suppressionFind.mockResolvedValueOnce({ id: 's' });
    await check(s, enrollment, lead, inside);
    await check(s, enrollment, { ...lead, email: 'x@gmail.com' }, inside);
    getRuntimeConfig.mockResolvedValueOnce(null);
    await check(s, enrollment, lead, inside);
    await check(s, enrollment, lead, at('2026-12-10T00:00:00Z')); // outside window
    eventCount.mockResolvedValueOnce(5);
    await check(s, enrollment, lead, inside); // per-lead cap
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
  });
});

describe('owner mailbox', () => {
  it('rejects a mailbox config that belongs to another tenant', async () => {
    getRuntimeConfig.mockResolvedValue(fullSmtp('some-other-tenant'));
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ ok: false, block: 'PAUSE' });
  });

  it('pauses when smtp pass is missing (partially configured mailbox)', async () => {
    getRuntimeConfig.mockResolvedValue({ tenantId: enrollment.tenantId, smtp: { host: 'h', user: 'u', pass: '' } });
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    getRuntimeConfig.mockResolvedValue({ tenantId: enrollment.tenantId });
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
  });

  it('notifies the right owner and tenant, with no secrets in the notification', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    await check(base, enrollment, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(1);
    const n = notifyCreate.mock.calls[0][0];
    expect(n).toMatchObject({ userId: 'u1', tenantId: enrollment.tenantId, actionUrl: '/settings/email' });
    expect(JSON.stringify(n)).not.toMatch(/pass|smtp\.x/i);
  });

  it('notifies the owner once, not once per check, while the mailbox stays missing', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    // Same owner: the same enrollment re-checked, and other enrollments of the same owner.
    await check(base, enrollment, lead, inside);
    await check(base, enrollment, lead, new Date(inside.getTime() + MIN));
    await check(base, { ...enrollment, id: `${enrollment.id}-2` }, lead, new Date(inside.getTime() + 2 * MIN));
    await check(base, { ...enrollment, id: `${enrollment.id}-3` }, lead, new Date(inside.getTime() + 3 * MIN));
    expect(notifyCreate).toHaveBeenCalledTimes(1);
  });
});

describe('sending window', () => {
  it('boundaries: start is inside, end is outside', async () => {
    const toronto = (hhmm: string) => at(`2026-12-09T${String(Number(hhmm.slice(0, 2)) + 5).padStart(2, '0')}:${hhmm.slice(3)}:00Z`);
    expect(inWindow(base, 'America/Toronto', toronto('09:00'))).toBe(true);
    expect(inWindow(base, 'America/Toronto', toronto('08:59'))).toBe(false);
    expect(inWindow(base, 'America/Toronto', toronto('17:59'))).toBe(true);
    expect(inWindow(base, 'America/Toronto', toronto('18:00'))).toBe(false);
  });

  it('weekend-only sendDays and an empty sendDays (falls back to weekdays)', () => {
    const weekend = { ...base, sendDays: [0, 6] };
    expect(inWindow(weekend, 'UTC', at('2026-12-12T10:00:00Z'))).toBe(true); // Sat
    expect(inWindow(weekend, 'UTC', at('2026-12-09T10:00:00Z'))).toBe(false); // Wed
    expect(nextWindowStart(weekend, 'UTC', at('2026-12-09T10:00:00Z')).toISOString()).toBe('2026-12-12T09:00:00.000Z');
    expect(inWindow({ ...base, sendDays: [] }, 'UTC', at('2026-12-09T10:00:00Z'))).toBe(true);
    expect(inWindow({ ...base, sendDays: [7, -1, 1.5] as number[] }, 'UTC', at('2026-12-09T10:00:00Z'))).toBe(true);
  });

  it('Kolkata: Friday evening rolls to Monday 09:00 IST; Sunday night UTC that is Monday IST stays Monday', () => {
    // Fri 2026-12-11 19:00 IST = 13:30Z
    expect(nextWindowStart(base, 'Asia/Kolkata', at('2026-12-11T13:30:00Z')).toISOString()).toBe('2026-12-14T03:30:00.000Z');
    // Sun 2026-12-13 20:00Z = Mon 01:30 IST
    expect(nextWindowStart(base, 'Asia/Kolkata', at('2026-12-13T20:00:00Z')).toISOString()).toBe('2026-12-14T03:30:00.000Z');
  });

  it('fall-back DST in Toronto: Friday evening -> Monday 09:00 EST', () => {
    // Fri 2027-11-05 19:00 EDT = 23:00Z; DST ends Sun Nov 7.
    expect(nextWindowStart(base, 'America/Toronto', at('2027-11-05T23:00:00Z')).toISOString()).toBe('2027-11-08T14:00:00.000Z');
  });

  it('Europe/London spring-forward: Friday evening -> Monday 09:00 BST', () => {
    expect(nextWindowStart(base, 'Europe/London', at('2027-03-26T19:00:00Z')).toISOString()).toBe('2027-03-29T08:00:00.000Z');
  });

  it('a window start inside a DST gap still gives a valid future instant on that day', () => {
    const s = { ...base, quietStart: '02:30', sendDays: [0, 1, 2, 3, 4, 5, 6] };
    // Sat 2027-03-13 12:00 EST; 02:30 does not exist on Sun Mar 14 in Toronto.
    const from = at('2027-03-13T17:00:00Z');
    const next = nextWindowStart(s, 'America/Toronto', from);
    expect(Number.isNaN(next.getTime())).toBe(false);
    expect(next.getTime()).toBeGreaterThan(from.getTime());
    expect(localParts(next, 'America/Toronto')).toMatchObject({ day: 14 });
  });

  it('property: nextWindowStart is the earliest allowed window start after `from` across many zones', () => {
    const zones = ['America/Toronto', 'Asia/Kolkata', 'Asia/Kathmandu', 'Pacific/Kiritimati', 'Pacific/Pago_Pago',
      'Pacific/Chatham', 'Australia/Lord_Howe', 'Europe/London', 'America/St_Johns', 'UTC'];
    const settingsList = [base, { ...base, quietStart: '07:45', sendDays: [2, 4] }, { ...base, quietStart: '00:00', sendDays: [0] }];
    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    for (const zone of zones) {
      for (const s of settingsList) {
        for (let i = 0; i < 12; i++) {
          const from = new Date(Date.UTC(2026, 0, 1) + Math.floor(rand() * 730) * 86_400_000 + Math.floor(rand() * 96) * 15 * MIN);
          const next = nextWindowStart(s, zone, from);
          expect(next.getTime()).toBeGreaterThan(from.getTime());
          const p = localParts(next, zone);
          const [h, m] = s.quietStart.split(':').map(Number);
          expect({ zone, from: from.toISOString(), hour: p.hour, minute: p.minute, allowed: s.sendDays.includes(p.weekday) })
            .toEqual({ zone, from: from.toISOString(), hour: h, minute: m, allowed: true });
          // No earlier window start between from and next (step 15 min; all offsets here are multiples of 15).
          for (let t = Math.ceil((from.getTime() + 1) / (15 * MIN)) * 15 * MIN; t < next.getTime(); t += 15 * MIN) {
            const q = localParts(new Date(t), zone);
            const isStart = q.hour === h && q.minute === m && s.sendDays.includes(q.weekday);
            if (isStart) throw new Error(`earlier window start ${new Date(t).toISOString()} missed for ${zone} from ${from.toISOString()}`);
          }
        }
      }
    }
  });

  it('a deferred retryAt always lands inside the sending window, even for a short window', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999);
    const short = { ...base, quietStart: '09:00', quietEnd: '09:10' };
    const r = retryOf(await check(short, enrollment, lead, at('2026-12-10T00:00:00Z'))); // Wed 19:00 Toronto
    expect(inWindow(short, 'America/Toronto', r)).toBe(true);
  });

  it('jitter is 0..40 whole minutes after the window start', async () => {
    const start = at('2026-12-10T14:00:00Z').getTime();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(retryOf(await check(base, enrollment, lead, at('2026-12-10T00:00:00Z'))).getTime()).toBe(start);
    (Math.random as jest.Mock).mockReturnValue(0.9999999);
    expect(retryOf(await check(base, enrollment, lead, at('2026-12-10T00:00:00Z'))).getTime()).toBe(start + 40 * MIN);
  });
});

describe('timezones', () => {
  it('validTimeZone handles blanks, padding and case', () => {
    for (const z of [null, undefined, '', '   ', 'Mars/Base', 'GMT+99']) expect(validTimeZone(z as string)).toBeNull();
    expect(validTimeZone('  Asia/Kolkata ')).toBe('Asia/Kolkata');
    expect(localParts(inside, 'america/toronto')).toMatchObject({ hour: 10 });
  });

  it('localParts reports hour 0 at midnight (never 24)', () => {
    expect(localParts(at('2026-12-09T05:00:00Z'), 'America/Toronto')).toMatchObject({ hour: 0, minute: 0, day: 9 });
    expect(localParts(at('2026-12-31T23:59:00Z'), 'UTC')).toMatchObject({ year: 2026, month: 12, day: 31, hour: 23, minute: 59, weekday: 4 });
  });

  it('resolveTimeZone queries only the enrollment tenant and survives a DB error', async () => {
    tenantSettingsFind.mockResolvedValue({ timezone: 'Asia/Kolkata' });
    expect(await resolveTimeZone('tenant-A', { timezone: null })).toBe('Asia/Kolkata');
    expect(tenantSettingsFind.mock.calls[0][0].where).toEqual({ tenantId: 'tenant-A' });
    tenantSettingsFind.mockRejectedValue(new Error('down'));
    expect(await resolveTimeZone('tenant-A', { timezone: 'Bad/Zone' })).toBe('UTC');
    tenantSettingsFind.mockResolvedValue(null);
    expect(await resolveTimeZone('tenant-A', { timezone: undefined })).toBe('UTC');
  });

  it('a valid lead zone does not even read the tenant zone', async () => {
    expect(await resolveTimeZone('tenant-A', { timezone: ' Asia/Kolkata ' })).toBe('Asia/Kolkata');
    expect(tenantSettingsFind).not.toHaveBeenCalled();
  });
});

describe('per-lead daily limit', () => {
  it('counts only this enrollment and tenant, EMAIL_SENT + AUTO_REPLIED, since local midnight (Kolkata)', async () => {
    const kolkata = { ...lead, timezone: 'Asia/Kolkata' };
    await check({ ...base, maxPerLeadPerDay: 3 }, enrollment, kolkata, at('2026-12-09T05:00:00Z'));
    const where = eventCount.mock.calls[0][0].where;
    expect(where).toMatchObject({ enrollmentId: enrollment.id, tenantId: enrollment.tenantId });
    expect([...where.type.in].sort()).toEqual(['AUTO_REPLIED', 'EMAIL_SENT']);
    expect(where.createdAt.gte.toISOString()).toBe('2026-12-08T18:30:00.000Z');
  });

  it('local midnight is right on DST change days', async () => {
    const all = { ...base, sendDays: [0, 1, 2, 3, 4, 5, 6] };
    // Sun 2027-03-14 (spring forward) 10:00 EDT = 14:00Z; midnight was EST = 05:00Z.
    await check(all, enrollment, lead, at('2027-03-14T14:00:00Z'));
    expect(eventCount.mock.calls[0][0].where.createdAt.gte.toISOString()).toBe('2027-03-14T05:00:00.000Z');
    // Sun 2027-11-07 (fall back) 10:00 EST = 15:00Z; midnight was EDT = 04:00Z.
    await check(all, enrollment, lead, at('2027-11-07T15:00:00Z'));
    expect(eventCount.mock.calls[1][0].where.createdAt.gte.toISOString()).toBe('2027-11-07T04:00:00.000Z');
  });

  it('max 3: two sent -> ok; three sent -> next window (tomorrow)', async () => {
    const s = { ...base, maxPerLeadPerDay: 3 };
    eventCount.mockResolvedValueOnce(2);
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
    eventCount.mockResolvedValueOnce(3);
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(retryOf(await check(s, enrollment, lead, inside)).toISOString()).toBe('2026-12-10T14:00:00.000Z');
  });

  it('per-lead cap reached on Friday defers to Monday', async () => {
    eventCount.mockResolvedValueOnce(1);
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(retryOf(await check(base, enrollment, lead, at('2026-12-11T15:00:00Z'))).toISOString()).toBe('2026-12-14T14:00:00.000Z');
  });
});

describe('per-tenant daily limit (real counters)', () => {
  it('allows exactly the cap, then defers to the next window', async () => {
    const s = { ...base, maxPerTenantPerDay: 2 };
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
    const r = await check(s, enrollment, lead, inside);
    expect(retryOf(r).getTime()).toBeGreaterThanOrEqual(at('2026-12-10T14:00:00Z').getTime());
  });

  it('one tenant hitting its cap does not affect another tenant', async () => {
    const s = { ...base, maxPerTenantPerDay: 1 };
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
    expect(await check(s, enrollment, lead, inside)).toMatchObject({ ok: false });
    const other = { ...enrollment, tenantId: `${enrollment.tenantId}-b` };
    getRuntimeConfig.mockResolvedValue(fullSmtp(other.tenantId));
    expect(await check(s, other, lead, inside)).toEqual({ ok: true });
  });

  it('concurrent checks never let more than the cap through', async () => {
    const s = { ...base, maxPerTenantPerDay: 4 };
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
      check(s, { ...enrollment, id: `${enrollment.id}-${i}` }, lead, inside)));
    expect(results.filter((r) => r.ok).length).toBe(4);
    expect(results.filter((r) => !r.ok && 'retryAt' in r).length).toBe(8);
  });

  it('a deferral after the cap does not burn quota for later (count is restored)', async () => {
    const s = { ...base, maxPerTenantPerDay: 1 };
    expect(await check(s, enrollment, lead, inside)).toEqual({ ok: true });
    for (let i = 0; i < 5; i++) expect(await check(s, enrollment, lead, inside)).toMatchObject({ ok: false });
    // Raising the cap to 2 lets exactly one more through (the 5 failed attempts were not counted).
    expect(await check({ ...s, maxPerTenantPerDay: 2 }, enrollment, lead, inside)).toEqual({ ok: true });
    expect(await check({ ...s, maxPerTenantPerDay: 2 }, enrollment, lead, inside)).toMatchObject({ ok: false });
  });
});

describe('addWorkingDays edge cases', () => {
  const tz = 'America/Toronto';
  it('Friday +1 = Monday; Saturday +1 = Monday; Sunday +1 = Monday', () => {
    expect(addWorkingDays(at('2026-12-11T15:00:00Z'), 1, base, tz).toISOString()).toBe('2026-12-14T15:00:00.000Z');
    expect(addWorkingDays(at('2026-12-12T15:00:00Z'), 1, base, tz).toISOString()).toBe('2026-12-14T15:00:00.000Z');
    expect(addWorkingDays(at('2026-12-13T15:00:00Z'), 1, base, tz).toISOString()).toBe('2026-12-14T15:00:00.000Z');
  });

  it('keeps local time across the DST change', () => {
    // Fri 2027-03-12 10:00 EST (15:00Z) + 1 = Mon 2027-03-15 10:00 EDT (14:00Z)
    expect(addWorkingDays(at('2027-03-12T15:00:00Z'), 1, base, tz).toISOString()).toBe('2027-03-15T14:00:00.000Z');
  });

  it('uses the lead local date, not the UTC date (Kolkata late night)', () => {
    // Wed 2026-12-09 20:00Z = Thu 01:30 IST; +1 working day = Fri 01:30 IST = Thu 20:00Z
    expect(addWorkingDays(at('2026-12-09T20:00:00Z'), 1, base, 'Asia/Kolkata').toISOString()).toBe('2026-12-10T20:00:00.000Z');
  });

  it('custom sendDays, year boundary, negative and huge values', () => {
    // Mon + 3 with [1,3,5] = Wed, Fri, Mon
    expect(addWorkingDays(at('2026-12-07T15:00:00Z'), 3, { sendDays: [1, 3, 5] }, tz).toISOString()).toBe('2026-12-14T15:00:00.000Z');
    // Thu 2026-12-31 + 1 = Fri 2027-01-01
    expect(addWorkingDays(at('2026-12-31T15:00:00Z'), 1, base, tz).toISOString()).toBe('2027-01-01T15:00:00.000Z');
    expect(addWorkingDays(inside, -5, base, tz).toISOString()).toBe(inside.toISOString());
    const far = addWorkingDays(inside, 1000, base, tz);
    expect(Number.isNaN(far.getTime())).toBe(false);
    expect(far.getTime()).toBeGreaterThan(inside.getTime());
  });
});
