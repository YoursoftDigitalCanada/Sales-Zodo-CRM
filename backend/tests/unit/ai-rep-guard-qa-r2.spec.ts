// QA (task 3, round 2): re-checks the fixes for T3-QA-1 (mailbox tenant),
// T3-QA-2 (notify once) and T3-QA-3 (jitter inside a short window), and the
// new edge cases those fixes introduce: per-tenant notice keys, re-arming
// after a failed notice, concurrent checks, legacy configs without tenantId,
// and the window-length cap on every deferral path.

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
import { check, GuardResult, GuardSettings, inWindow, nextWindowStart } from '../../src/modules/ai-rep/ai-rep.guard';

const MIN = 60_000;
const at = (iso: string) => new Date(iso);
const base: GuardSettings = {
  enabled: true, paused: false, quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1, maxPerTenantPerDay: 1000, allowPersonalEmails: false,
};
const lead = { id: 'l1', email: 'buyer@acme.com', timezone: 'America/Toronto', doNotContact: false };
const inside = at('2026-12-09T15:00:00Z'); // Wed 10:00 Toronto
const evening = at('2026-12-10T00:00:00Z'); // Wed 19:00 Toronto
const fullSmtp = (tenantId: string) => ({ tenantId, userId: 'u1', smtp: { host: 'smtp.x', user: 'u', pass: 'p' } });
let enrollment: { id: string; tenantId: string; ownerUserId: string };

const retryOf = (r: GuardResult): Date => {
  if (r.ok || !('retryAt' in r)) throw new Error(`expected retryAt, got ${JSON.stringify(r)}`);
  return r.retryAt;
};

beforeEach(() => {
  jest.resetAllMocks();
  enrollment = { id: `e-${randomUUID()}`, tenantId: `t-${randomUUID()}`, ownerUserId: `u-${randomUUID()}` };
  tenantSettingsFind.mockResolvedValue({ timezone: 'UTC' });
  eventCount.mockResolvedValue(0);
  suppressionFind.mockResolvedValue(null);
  getRuntimeConfig.mockImplementation(async () => fullSmtp(enrollment.tenantId));
  notifyCreate.mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('T3-QA-1: mailbox must belong to the enrollment tenant', () => {
  it('another tenant mailbox pauses (exact repro from round 1)', async () => {
    getRuntimeConfig.mockResolvedValue(fullSmtp('some-other-tenant'));
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ ok: false, block: 'PAUSE' });
  });

  it('a config with no tenantId pauses; the same-tenant config passes', async () => {
    getRuntimeConfig.mockResolvedValue({ smtp: { host: 'h', user: 'u', pass: 'p' } });
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    getRuntimeConfig.mockResolvedValue(fullSmtp(enrollment.tenantId));
    expect(await check(base, enrollment, lead, inside)).toEqual({ ok: true });
  });

  it('a tenantId that differs only by case or whitespace is not accepted', async () => {
    getRuntimeConfig.mockResolvedValue(fullSmtp(` ${enrollment.tenantId.toUpperCase()} `));
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
  });

  it('looks up the enrollment owner, and a lookup error pauses instead of throwing', async () => {
    getRuntimeConfig.mockRejectedValue(new Error('db down'));
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    expect(getRuntimeConfig).toHaveBeenCalledWith(enrollment.ownerUserId);
  });
});

describe('T3-QA-2: missing-mailbox notice is sent once per owner', () => {
  it('exact repro: 4 checks of the same owner -> 1 notice', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    await check(base, enrollment, lead, inside);
    await check(base, enrollment, lead, new Date(inside.getTime() + MIN));
    await check(base, { ...enrollment, id: `${enrollment.id}-2` }, lead, new Date(inside.getTime() + 2 * MIN));
    await check(base, { ...enrollment, id: `${enrollment.id}-3` }, lead, new Date(inside.getTime() + 3 * MIN));
    expect(notifyCreate).toHaveBeenCalledTimes(1);
  });

  it('concurrent checks for one owner still send a single notice', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    let release!: () => void;
    notifyCreate.mockImplementation(() => new Promise<void>((r) => { release = r; }));
    const runs = Array.from({ length: 5 }, (_, i) => check(base, { ...enrollment, id: `${enrollment.id}-${i}` }, lead, inside));
    await new Promise((r) => setImmediate(r));
    release();
    const results = await Promise.all(runs);
    results.forEach((r) => expect(r).toMatchObject({ block: 'PAUSE' }));
    expect(notifyCreate).toHaveBeenCalledTimes(1);
  });

  it('two different owners in one tenant each get their own notice', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    await check(base, enrollment, lead, inside);
    await check(base, { ...enrollment, id: 'e-other', ownerUserId: `${enrollment.ownerUserId}-b` }, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(2);
    expect(notifyCreate.mock.calls.map((c) => c[0].userId)).toEqual([enrollment.ownerUserId, `${enrollment.ownerUserId}-b`]);
  });

  it('the same user id in two tenants is notified in each tenant (keys are tenant scoped)', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    const otherTenant = { ...enrollment, id: 'e-t2', tenantId: `${enrollment.tenantId}-2` };
    await check(base, enrollment, lead, inside);
    await check(base, otherTenant, lead, inside);
    expect(notifyCreate.mock.calls.map((c) => c[0].tenantId)).toEqual([enrollment.tenantId, otherTenant.tenantId]);
  });

  it('a failed notice is retried on the next check, then not repeated', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    notifyCreate.mockRejectedValueOnce(new Error('notify down'));
    expect(await check(base, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    await check(base, enrollment, lead, inside);
    await check(base, enrollment, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(2);
  });

  it('a mailbox from another tenant also gives one notice, and a reconnect re-arms it', async () => {
    getRuntimeConfig.mockResolvedValue(fullSmtp('other-tenant'));
    await check(base, enrollment, lead, inside);
    await check(base, enrollment, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(1);
    getRuntimeConfig.mockResolvedValue(fullSmtp(enrollment.tenantId));
    await check(base, enrollment, lead, inside);
    getRuntimeConfig.mockResolvedValue(null);
    await check(base, enrollment, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(2);
  });

  it('blocks earlier in the order (do-not-contact) never notify about the mailbox', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    await check(base, enrollment, { ...lead, doNotContact: true }, inside);
    expect(notifyCreate).not.toHaveBeenCalled();
  });

  it('feature off: no mailbox lookup and no notice', async () => {
    getRuntimeConfig.mockResolvedValue(null);
    await check({ ...base, enabled: false }, enrollment, lead, inside);
    expect(getRuntimeConfig).not.toHaveBeenCalled();
    expect(notifyCreate).not.toHaveBeenCalled();
  });
});

describe('T3-QA-3: retryAt stays inside the window', () => {
  const windows: Array<[string, string]> = [['09:00', '09:01'], ['09:00', '09:10'], ['09:00', '09:40'], ['09:00', '09:41'], ['23:30', '23:59'], ['00:00', '00:05']];

  it.each(windows)('window %s-%s with Math.random -> 0.999999 (exact round-1 repro included)', async (qs, qe) => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    const s = { ...base, quietStart: qs, quietEnd: qe };
    const r = retryOf(await check(s, enrollment, lead, evening));
    expect(inWindow(s, 'America/Toronto', r)).toBe(true);
    expect(r.getTime()).toBeGreaterThanOrEqual(nextWindowStart(s, 'America/Toronto', evening).getTime());
  });

  it('round-1 repro exact value: 09:00-09:10 gives Thu 09:00..09:09 Toronto', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999);
    const r = retryOf(await check({ ...base, quietStart: '09:00', quietEnd: '09:10' }, enrollment, lead, evening));
    expect(r.getTime()).toBeGreaterThanOrEqual(at('2026-12-10T14:00:00Z').getTime());
    expect(r.getTime()).toBeLessThan(at('2026-12-10T14:10:00Z').getTime());
  });

  it('a long window still uses the full 0..40 minute spread', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    const r = retryOf(await check(base, enrollment, lead, evening));
    expect(r.toISOString()).toBe('2026-12-10T14:40:00.000Z');
  });

  it('per-lead limit deferral respects a short window', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    eventCount.mockResolvedValue(1);
    const s = { ...base, quietStart: '09:00', quietEnd: '09:05' };
    const now = at('2026-12-09T14:02:00Z'); // Wed 09:02 Toronto, inside
    const r = retryOf(await check(s, enrollment, lead, now));
    expect(inWindow(s, 'America/Toronto', r)).toBe(true);
    expect(r.getTime()).toBeGreaterThan(now.getTime());
  });

  it('per-tenant limit deferral respects a short window', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.999999);
    const s = { ...base, quietStart: '09:00', quietEnd: '09:05', maxPerTenantPerDay: 1 };
    const now = at('2026-12-09T14:02:00Z');
    expect(await check(s, enrollment, lead, now)).toEqual({ ok: true });
    const r = retryOf(await check(s, { ...enrollment, id: 'e-2' }, { ...lead, id: 'l2' }, now));
    expect(inWindow(s, 'America/Toronto', r)).toBe(true);
  });

  it('a randomised sweep of windows and zones never lands outside the window', async () => {
    const zones = ['America/Toronto', 'Asia/Kolkata', 'Asia/Kathmandu', 'Pacific/Chatham', 'UTC'];
    let seed = 7;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    const pad = (n: number) => String(n).padStart(2, '0');
    const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    const random = jest.spyOn(Math, 'random');
    for (let i = 0; i < 200; i++) {
      const start = 1 * 60 + Math.floor(rand() * 20 * 60); // avoid 00:00-01:00 DST-gap noise
      const len = 1 + Math.floor(rand() * 90);
      const s = { ...base, quietStart: hhmm(start), quietEnd: hhmm(Math.min(start + len, 23 * 60 + 59)) };
      const zone = zones[i % zones.length];
      random.mockReturnValue(rand());
      const now = new Date(at('2026-12-01T00:00:00Z').getTime() + Math.floor(rand() * 30 * 24 * 60) * MIN);
      const r = await check(s, { ...enrollment, id: `e-${i}` }, { ...lead, timezone: zone }, now);
      if (r.ok) continue;
      const retry = retryOf(r);
      expect({ i, zone, s: `${s.quietStart}-${s.quietEnd}`, inside: inWindow(s, zone, retry) })
        .toEqual({ i, zone, s: `${s.quietStart}-${s.quietEnd}`, inside: true });
    }
  });
});
