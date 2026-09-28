const mockFindUserById = jest.fn();
const mockUserUpdate = jest.fn();
const mockEmployeeUpdateMany = jest.fn();
const mockRefreshTokenUpdateMany = jest.fn();
const mockTransaction = jest.fn();
const mockVerifyPasswordResetToken = jest.fn();
const mockHashPassword = jest.fn();

jest.mock('../../src/modules/auth/auth.repository', () => ({
  authRepository: {
    findUserById: mockFindUserById,
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    user: { update: mockUserUpdate },
    employee: { updateMany: mockEmployeeUpdateMany },
    refreshToken: { updateMany: mockRefreshTokenUpdateMany },
    $transaction: mockTransaction,
  },
}));

jest.mock('../../src/common/utils/jwt', () => ({
  generateAccessToken: jest.fn(),
  generatePasswordResetToken: jest.fn(),
  generateRefreshToken: jest.fn(),
  verifyPasswordResetToken: mockVerifyPasswordResetToken,
  verifyRefreshToken: jest.fn(),
  getTokenExpiry: jest.fn(),
}));

jest.mock('../../src/common/utils/password', () => ({
  hashPassword: mockHashPassword,
  comparePassword: jest.fn(),
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: {
    assertIpAllowed: jest.fn(),
  },
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: {
    sendSignupEmail: jest.fn(),
  },
}));

import { AuthService } from '../../src/modules/auth/auth.service';

describe('AuthService password reset', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTransaction.mockResolvedValue(undefined);
    mockUserUpdate.mockReturnValue(Promise.resolve({}));
    mockEmployeeUpdateMany.mockReturnValue(Promise.resolve({ count: 1 }));
    mockRefreshTokenUpdateMany.mockReturnValue(Promise.resolve({ count: 0 }));
    mockHashPassword.mockResolvedValue('hashed-new-password');
  });

  it('activates a pending user after invite password setup without changing memberships', async () => {
    const service = new AuthService();
    const passwordChangedAt = null;

    mockVerifyPasswordResetToken.mockReturnValue({
      userId: 'user-1',
      email: 'new.user@example.com',
      passwordChangedAt,
      type: 'password-reset',
    });
    mockFindUserById.mockResolvedValue({
      id: 'user-1',
      email: 'new.user@example.com',
      status: 'PENDING_VERIFICATION',
      passwordChangedAt,
      emailVerifiedAt: null,
    });

    const result = await service.resetPassword('valid-token', 'StrongPass1!');

    expect(result).toEqual({ email: 'new.user@example.com' });
    expect(mockUserUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: expect.objectContaining({
        passwordHash: 'hashed-new-password',
        emailVerified: true,
        status: 'ACTIVE',
      }),
    });
    expect(mockEmployeeUpdateMany).not.toHaveBeenCalled();
    expect(mockRefreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date), revokedReason: 'PASSWORD_RESET' },
    });
  });

  it('preserves suspended user and membership state while revoking sessions', async () => {
    const service = new AuthService();
    const passwordChangedAt = new Date('2026-09-01T00:00:00.000Z');

    mockVerifyPasswordResetToken.mockReturnValue({
      userId: 'user-suspended',
      email: 'suspended@example.com',
      passwordChangedAt: passwordChangedAt.toISOString(),
      type: 'password-reset',
    });
    mockFindUserById.mockResolvedValue({
      id: 'user-suspended',
      email: 'suspended@example.com',
      status: 'SUSPENDED',
      passwordChangedAt,
      emailVerified: true,
      emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    await service.resetPassword('valid-token', 'StrongPass1!');

    expect(mockUserUpdate).toHaveBeenCalledWith({
      where: { id: 'user-suspended' },
      data: {
        passwordHash: 'hashed-new-password',
        passwordChangedAt: expect.any(Date),
      },
    });
    expect(mockEmployeeUpdateMany).not.toHaveBeenCalled();
    expect(mockRefreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-suspended', revokedAt: null },
      data: { revokedAt: expect.any(Date), revokedReason: 'PASSWORD_RESET' },
    });
  });
});
