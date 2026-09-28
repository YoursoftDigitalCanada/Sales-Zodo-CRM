jest.mock('../../src/modules/auth/auth.manager', () => ({
  authManager: { getSessionById: jest.fn(), touchSession: jest.fn() },
}));

jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: { getSessionTimeoutMinutes: jest.fn() },
}));

jest.mock('../../src/config/database', () => ({
  prisma: { refreshToken: { update: jest.fn() }, employee: { findFirst: jest.fn() } },
}));

import { authenticate } from '../../src/common/middleware/auth.middleware';

describe('authentication token transport', () => {
  it('rejects access tokens supplied in the query string', async () => {
    const request = {
      headers: {},
      query: { access_token: 'secret-token-that-must-not-be-logged-in-a-url' },
    } as any;
    const next = jest.fn();

    await authenticate(request, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
    expect(request.user).toBeUndefined();
  });
});
