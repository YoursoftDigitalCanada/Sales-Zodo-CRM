const mockRefreshTokenCreate = jest.fn();
const mockRefreshTokenFindUnique = jest.fn();
const mockRefreshTokenUpdate = jest.fn();
const mockRefreshTokenUpdateMany = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    refreshToken: {
      create: mockRefreshTokenCreate,
      findUnique: mockRefreshTokenFindUnique,
      update: mockRefreshTokenUpdate,
      updateMany: mockRefreshTokenUpdateMany,
    },
  },
}));

import { authRepository } from '../../src/modules/auth/auth.repository';
import { hashRefreshToken } from '../../src/modules/auth/refresh-token-security';

describe('refresh token storage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores only a deterministic digest for newly issued refresh tokens', async () => {
    mockRefreshTokenCreate.mockResolvedValue({ id: 'session-1' });

    await authRepository.createRefreshToken({
      token: 'raw-refresh-token',
      userId: 'user-1',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    });

    expect(mockRefreshTokenCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        token: hashRefreshToken('raw-refresh-token'),
      }),
    });
    expect(mockRefreshTokenCreate.mock.calls[0][0].data.token).not.toContain('raw-refresh-token');
  });

  it('looks up a digest first and upgrades a legacy plaintext row', async () => {
    mockRefreshTokenFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'legacy-session', token: 'legacy-token', user: { employees: [] } });
    mockRefreshTokenUpdateMany.mockResolvedValue({ count: 1 });

    const result = await authRepository.findRefreshToken('legacy-token');

    expect(mockRefreshTokenFindUnique.mock.calls[0][0].where).toEqual({
      token: hashRefreshToken('legacy-token'),
    });
    expect(mockRefreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { id: 'legacy-session', token: 'legacy-token' },
      data: { token: hashRefreshToken('legacy-token') },
    });
    expect(result?.token).toBe(hashRefreshToken('legacy-token'));
  });

  it('stores a digest instead of the replacement token during rotation', async () => {
    mockRefreshTokenFindUnique.mockResolvedValue({
      id: 'session-1',
      token: hashRefreshToken('old-token'),
      user: { employees: [] },
    });
    mockRefreshTokenUpdate.mockResolvedValue({ id: 'session-1' });

    await authRepository.revokeRefreshToken('old-token', 'new-token');

    expect(mockRefreshTokenUpdate).toHaveBeenCalledWith({
      where: { id: 'session-1' },
      data: {
        revokedAt: expect.any(Date),
        replacedBy: hashRefreshToken('new-token'),
      },
    });
  });
});
