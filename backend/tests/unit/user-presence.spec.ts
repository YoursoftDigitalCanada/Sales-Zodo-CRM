import { summarizePresence } from '../../src/modules/users/user-presence';
import { toUserResponseDto } from '../../src/modules/users/users.dto';

const now = new Date('2026-11-10T12:00:00.000Z');
const session = (overrides: Record<string, unknown> = {}) => ({
  createdAt: new Date('2026-11-10T11:00:00.000Z'),
  lastSeenAt: new Date('2026-11-10T11:59:30.000Z'),
  expiresAt: new Date('2026-11-10T13:00:00.000Z'),
  revokedAt: null,
  forceLogoutAt: null,
  ...overrides,
});

describe('user presence', () => {
  it('uses a recent valid session rather than login recency', () => {
    expect(summarizePresence([session()], null, now).isOnline).toBe(true);
    expect(summarizePresence([session({ lastSeenAt: new Date('2026-11-10T11:57:00.000Z') })], null, now).isOnline).toBe(false);
  });

  it('goes offline after logout or forced expiry', () => {
    expect(summarizePresence([session({ revokedAt: now })], now, now).isOnline).toBe(false);
    expect(summarizePresence([session({ forceLogoutAt: now })], null, now).isOnline).toBe(false);
    expect(summarizePresence([session({ expiresAt: now })], null, now).isOnline).toBe(false);
  });

  it('stays online while another device remains active', () => {
    const presence = summarizePresence([session({ revokedAt: now }), session()], now, now);
    expect(presence.isOnline).toBe(true);
    expect(presence.lastLogoutAt).toEqual(now);
  });

  it('keeps the original login time when a refresh token rotates', () => {
    const loginAt = new Date('2026-11-10T10:00:00.000Z');
    const presence = summarizePresence([session({ createdAt: new Date('2026-11-10T11:59:00.000Z') })], null, now);
    const user = toUserResponseDto({
      id: 'user-1', email: 'user@example.com', firstName: 'Test', lastName: 'User',
      avatar: null, phone: null, status: 'ACTIVE', emailVerified: true,
      lastLoginAt: loginAt, createdAt: loginAt, updatedAt: loginAt,
    }, presence);
    expect(user.onlineSince).toEqual(loginAt);
  });
});
