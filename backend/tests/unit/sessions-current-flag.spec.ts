const getActiveSessions = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/modules/auth/auth.manager', () => ({ authManager: { getActiveSessions } }));

import { SessionsService } from '../../src/modules/sessions/sessions.service';

const agent = 'Mozilla/5.0 (Macintosh) Chrome/131.0';
const row = (id: string) => ({ id, userAgent: agent, ipAddress: '10.0.0.1', createdAt: new Date(), lastSeenAt: new Date(), forceLogoutAt: null });

describe('SessionsService current flag (NEW-060)', () => {
  beforeEach(() => getActiveSessions.mockReset());

  it('marks only the exact session as current when the session id is known', async () => {
    getActiveSessions.mockResolvedValue([row('new'), row('old')]);
    const sessions = await new SessionsService().getUserSessions('u1', { userAgent: agent, ipAddress: '10.0.0.1', sessionId: 'new' });
    expect(sessions.map((s) => [s.id, s.current])).toEqual([['new', true], ['old', false]]);
  });

  it('falls back to same browser and IP only when there is no session id', async () => {
    getActiveSessions.mockResolvedValue([row('a')]);
    const sessions = await new SessionsService().getUserSessions('u1', { userAgent: agent, ipAddress: '10.0.0.1' });
    expect(sessions[0].current).toBe(true);
  });
});
