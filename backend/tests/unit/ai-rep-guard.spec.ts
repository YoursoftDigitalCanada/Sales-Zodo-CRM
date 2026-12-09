const tenantSettingsFind = jest.fn();
const eventCount = jest.fn();
const isSuppressed = jest.fn();
const getRuntimeConfig = jest.fn();
const notifyCreate = jest.fn();
const consume = jest.fn();
const readUsage = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    tenantSettings: { findUnique: (...a: unknown[]) => tenantSettingsFind(...a) },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-limits', () => ({
  consumeLimit: (...a: unknown[]) => consume(...a),
  readUsage: (...a: unknown[]) => readUsage(...a),
}));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({
  isPersonalEmail: (e: string) => /@(gmail|yahoo|hotmail)\./i.test(e),
  outreachService: { isSuppressed: (...a: unknown[]) => isSuppressed(...a) },
}));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: (...a: unknown[]) => getRuntimeConfig(...a) },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: (...a: unknown[]) => notifyCreate(...a) },
}));

import { TooManyRequestsError } from '../../src/common/errors/HttpErrors';
import {
  addWorkingDays, check, localParts, nextWindowStart, validTimeZone, GuardSettings,
} from '../../src/modules/ai-rep/ai-rep.guard';

const settings: GuardSettings = {
  enabled: true, paused: false, quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
};
const enrollment = { id: 'e1', tenantId: 't1', ownerUserId: 'u1' };
const lead = { id: 'l1', email: 'buyer@acme.com', timezone: 'America/Toronto', doNotContact: false };

// 2026-12-09 is a Wednesday. Toronto is UTC-5 in December, Kolkata UTC+5:30.
const at = (iso: string) => new Date(iso);

beforeEach(() => {
  jest.resetAllMocks();
  tenantSettingsFind.mockResolvedValue({ timezone: 'UTC' });
  eventCount.mockResolvedValue(0);
  isSuppressed.mockResolvedValue(false);
  getRuntimeConfig.mockResolvedValue({ tenantId: 't1', smtp: { host: 'h', user: 'u', pass: 'p' } });
  notifyCreate.mockResolvedValue(undefined);
  consume.mockResolvedValue(undefined);
  readUsage.mockResolvedValue(0);
});

describe('time helpers', () => {
  it('reads local parts in Toronto and Kolkata', () => {
    expect(localParts(at('2026-12-09T15:00:00Z'), 'America/Toronto')).toMatchObject({ day: 9, hour: 10, minute: 0, weekday: 3 });
    expect(localParts(at('2026-12-09T15:00:00Z'), 'Asia/Kolkata')).toMatchObject({ day: 9, hour: 20, minute: 30, weekday: 3 });
  });

  it('falls back to UTC for an invalid zone', () => {
    expect(validTimeZone('Mars/Base')).toBeNull();
    expect(localParts(at('2026-12-09T15:00:00Z'), 'Mars/Base')).toMatchObject({ hour: 15 });
  });

  it('next window start is today when before opening, tomorrow when after', () => {
    // 08:00 Toronto Wed -> 09:00 Toronto Wed = 14:00Z
    expect(nextWindowStart(settings, 'America/Toronto', at('2026-12-09T13:00:00Z')).toISOString()).toBe('2026-12-09T14:00:00.000Z');
    // 19:00 Toronto Wed -> 09:00 Toronto Thu
    expect(nextWindowStart(settings, 'America/Toronto', at('2026-12-10T00:00:00Z')).toISOString()).toBe('2026-12-10T14:00:00.000Z');
    // Kolkata: 20:30 Wed -> 09:00 IST Thu = 03:30Z
    expect(nextWindowStart(settings, 'Asia/Kolkata', at('2026-12-09T15:00:00Z')).toISOString()).toBe('2026-12-10T03:30:00.000Z');
  });

  it('rolls a Friday evening over the weekend to Monday', () => {
    // Fri 2026-12-11 19:00 Toronto = Sat 00:00Z
    expect(nextWindowStart(settings, 'America/Toronto', at('2026-12-12T00:00:00Z')).toISOString()).toBe('2026-12-14T14:00:00.000Z');
    // Saturday midday
    expect(nextWindowStart(settings, 'America/Toronto', at('2026-12-12T17:00:00Z')).toISOString()).toBe('2026-12-14T14:00:00.000Z');
  });

  it('handles the DST change in Toronto', () => {
    // Fri 2027-03-12 evening -> Mon 2027-03-15 09:00 EDT (UTC-4) = 13:00Z
    expect(nextWindowStart(settings, 'America/Toronto', at('2027-03-13T01:00:00Z')).toISOString()).toBe('2027-03-15T13:00:00.000Z');
  });

  it('adds working days, skipping weekends and keeping local time', () => {
    // Thu 10:00 Toronto + 2 working days = Mon 10:00 Toronto
    expect(addWorkingDays(at('2026-12-10T15:00:00Z'), 2, settings, 'America/Toronto').toISOString()).toBe('2026-12-14T15:00:00.000Z');
    // Wed + 3 working days = Mon
    expect(addWorkingDays(at('2026-12-09T15:00:00Z'), 3, settings, 'America/Toronto').toISOString()).toBe('2026-12-14T15:00:00.000Z');
    expect(addWorkingDays(at('2026-12-09T15:00:00Z'), 0, settings, 'America/Toronto').toISOString()).toBe('2026-12-09T15:00:00.000Z');
  });
});

describe('check', () => {
  const inside = at('2026-12-09T15:00:00Z'); // Wed 10:00 Toronto

  it('allows a send inside the window', async () => {
    expect(await check(settings, enrollment, lead, inside)).toEqual({ ok: true });
    expect(consume).toHaveBeenCalledWith('emails', 'ai-rep:t1', 100);
  });

  it('retries in 15 minutes when disabled or paused', async () => {
    for (const patch of [{ enabled: false }, { paused: true }]) {
      const r: any = await check({ ...settings, ...patch }, enrollment, lead, inside);
      expect(r.ok).toBe(false);
      expect(r.retryAt.getTime() - inside.getTime()).toBe(15 * 60_000);
    }
    expect(consume).not.toHaveBeenCalled();
  });

  it('stops for do-not-contact, suppressed and personal addresses', async () => {
    expect(await check(settings, enrollment, { ...lead, doNotContact: true }, inside)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
    isSuppressed.mockResolvedValueOnce(true);
    expect(await check(settings, enrollment, lead, inside)).toMatchObject({ block: 'STOP', outcome: 'OPTED_OUT' });
    expect(await check(settings, enrollment, { ...lead, email: 'bob@gmail.com' }, inside)).toMatchObject({
      block: 'STOP', outcome: 'UNREACHABLE', reason: 'Personal email address: AI outreach is off for these',
    });
    expect(await check({ ...settings, allowPersonalEmails: true }, enrollment, { ...lead, email: 'bob@gmail.com' }, inside)).toEqual({ ok: true });
  });

  it('pauses and notifies when the mailbox is missing or fails', async () => {
    getRuntimeConfig.mockResolvedValueOnce(null);
    expect(await check(settings, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    expect(notifyCreate).toHaveBeenCalledTimes(1);
    getRuntimeConfig.mockRejectedValueOnce(new Error('boom'));
    notifyCreate.mockRejectedValueOnce(new Error('notify down'));
    expect(await check(settings, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
    getRuntimeConfig.mockResolvedValueOnce({ smtp: { host: '', user: '', pass: '' } });
    expect(await check(settings, enrollment, lead, inside)).toMatchObject({ block: 'PAUSE' });
  });

  it('notifies again after the mailbox was reconnected and then lost', async () => {
    const e = { id: 'e-renotify', tenantId: 't-renotify', ownerUserId: 'u-renotify' };
    getRuntimeConfig.mockResolvedValue(null);
    await check(settings, e, lead, inside);
    await check(settings, e, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(1);
    getRuntimeConfig.mockResolvedValue({ tenantId: e.tenantId, smtp: { host: 'h', user: 'u', pass: 'p' } });
    expect(await check(settings, e, lead, inside)).toEqual({ ok: true });
    getRuntimeConfig.mockResolvedValue(null);
    await check(settings, e, lead, inside);
    expect(notifyCreate).toHaveBeenCalledTimes(2);
  });

  it('defers outside the window with 0-40 minutes of jitter (Toronto)', async () => {
    const late = at('2026-12-10T00:00:00Z'); // Wed 19:00 Toronto
    const r: any = await check(settings, enrollment, lead, late);
    const start = at('2026-12-10T14:00:00Z').getTime();
    expect(r.ok).toBe(false);
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(start);
    expect(r.retryAt.getTime()).toBeLessThanOrEqual(start + 40 * 60_000);
    expect(consume).not.toHaveBeenCalled();
  });

  it('uses Kolkata time for a Kolkata lead', async () => {
    const kolkata = { ...lead, timezone: 'Asia/Kolkata' };
    // 15:00Z = 20:30 IST: outside
    expect(await check(settings, enrollment, kolkata, inside)).toMatchObject({ ok: false });
    // 05:00Z = 10:30 IST Wed: inside
    expect(await check(settings, enrollment, kolkata, at('2026-12-09T05:00:00Z'))).toEqual({ ok: true });
  });

  it('defers on a weekend and rolls to Monday', async () => {
    const sat = at('2026-12-12T16:00:00Z'); // Sat 11:00 Toronto
    const r: any = await check(settings, enrollment, lead, sat);
    const monday = at('2026-12-14T14:00:00Z').getTime();
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(monday);
    expect(r.retryAt.getTime()).toBeLessThanOrEqual(monday + 40 * 60_000);
  });

  it('falls back to the tenant zone, then UTC, for a bad lead timezone', async () => {
    tenantSettingsFind.mockResolvedValue({ timezone: 'Asia/Kolkata' });
    expect(await check(settings, enrollment, { ...lead, timezone: 'Nope/Zone' }, at('2026-12-09T05:00:00Z'))).toEqual({ ok: true });
    tenantSettingsFind.mockResolvedValue({ timezone: 'Also/Bad' });
    // UTC: 15:00Z is inside 09-18
    expect(await check(settings, enrollment, { ...lead, timezone: null }, inside)).toEqual({ ok: true });
    // UTC: 05:00Z is outside
    expect(await check(settings, enrollment, { ...lead, timezone: null }, at('2026-12-09T05:00:00Z'))).toMatchObject({ ok: false });
  });

  it('defers to the next window when the per-lead limit is reached', async () => {
    eventCount.mockResolvedValue(1);
    const r: any = await check(settings, enrollment, lead, inside);
    expect(r.ok).toBe(false);
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(at('2026-12-10T14:00:00Z').getTime());
    expect(eventCount.mock.calls[0][0].where.createdAt.gte.toISOString()).toBe('2026-12-09T05:00:00.000Z');
    expect(consume).not.toHaveBeenCalled();
  });

  it('defers to the next window when the tenant limit is reached, and rethrows other errors', async () => {
    consume.mockRejectedValueOnce(new TooManyRequestsError('cap'));
    const r: any = await check(settings, enrollment, lead, inside);
    expect(r.ok).toBe(false);
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(at('2026-12-10T14:00:00Z').getTime());
    consume.mockRejectedValueOnce(new Error('redis exploded'));
    await expect(check(settings, enrollment, lead, inside)).rejects.toThrow('redis exploded');
  });

  it('pre-check (consumeTenantLimit false) only reads the tenant usage: used up -> next window, never consumes', async () => {
    const pre = { ...settings, consumeTenantLimit: false };
    readUsage.mockResolvedValueOnce(99);
    expect(await check(pre, enrollment, lead, inside)).toEqual({ ok: true });
    readUsage.mockResolvedValueOnce(100);
    const r: any = await check(pre, enrollment, lead, inside);
    expect(r.ok).toBe(false);
    expect(r.retryAt.getTime()).toBeGreaterThanOrEqual(at('2026-12-10T14:00:00Z').getTime());
    expect(readUsage).toHaveBeenCalledWith('emails', 'ai-rep:t1');
    expect(consume).not.toHaveBeenCalled();
  });
});
