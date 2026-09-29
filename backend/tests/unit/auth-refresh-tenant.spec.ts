const mockFindUserByEmail = jest.fn();
const mockFindRefreshToken = jest.fn();
const mockCreateRefreshToken = jest.fn();
const mockRevokeRefreshToken = jest.fn();
const mockRevokeAllUserRefreshTokens = jest.fn();
const mockUpdateUser = jest.fn();
const mockVerifyRefreshToken = jest.fn();
const mockGenerateAccessToken = jest.fn();
const mockGenerateRefreshToken = jest.fn();
const mockGetTokenExpiry = jest.fn();
const mockComparePassword = jest.fn();
const mockAssertIpAllowed = jest.fn();
const mockGetSessionTimeoutMinutes = jest.fn();
const mockScheduleForcedLogoutForOtherSessions = jest.fn();

jest.mock('../../src/modules/auth/auth.repository', () => ({
  authRepository: {
    findUserByEmail: mockFindUserByEmail,
    findRefreshToken: mockFindRefreshToken,
    createRefreshToken: mockCreateRefreshToken,
    revokeRefreshToken: mockRevokeRefreshToken,
    revokeAllUserRefreshTokens: mockRevokeAllUserRefreshTokens,
    updateUser: mockUpdateUser,
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    $transaction: jest.fn(),
  },
}));

jest.mock('../../src/common/utils/jwt', () => ({
  generateAccessToken: mockGenerateAccessToken,
  generatePasswordResetToken: jest.fn(),
  generateRefreshToken: mockGenerateRefreshToken,
  verifyPasswordResetToken: jest.fn(),
  verifyRefreshToken: mockVerifyRefreshToken,
  getTokenExpiry: mockGetTokenExpiry,
}));

jest.mock('../../src/common/utils/password', () => ({
  hashPassword: jest.fn(),
  comparePassword: mockComparePassword,
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: {
    assertIpAllowed: mockAssertIpAllowed,
    getSessionTimeoutMinutes: mockGetSessionTimeoutMinutes,
  },
}));

jest.mock('../../src/modules/auth/auth.manager', () => ({
  authManager: {
    scheduleForcedLogoutForOtherSessions: mockScheduleForcedLogoutForOtherSessions,
  },
}));

jest.mock('../../src/modules/tenants/onboarding.service', () => ({
  onboardingService: { seedTenant: jest.fn() },
}));

jest.mock('../../src/modules/auth/signup-otp.service', () => ({
  signupOtpService: {},
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendSignupEmail: jest.fn() },
}));

import { AuthService } from '../../src/modules/auth/auth.service';

function membership(id: string, tenantId: string, status = 'ACTIVE') {
  return {
    id,
    tenantId,
    isActive: true,
    department: null,
    position: null,
    role: {
      id: `role-${tenantId}`,
      name: `Role ${tenantId}`,
      isSystemRole: false,
      permissions: [],
    },
    tenant: {
      id: tenantId,
      name: `Tenant ${tenantId}`,
      slug: `tenant-${tenantId}`,
      status,
      settings: { enabledModules: ['leads'], uiFeatures: ['leads'] },
      subscriptionTier: 'standard',
      onboardingCompleted: true,
      logo: null,
      subscription: null,
    },
  };
}

describe('AuthService tenant-bound sessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateAccessToken.mockReturnValue('new-access-token');
    mockGenerateRefreshToken.mockReturnValue('new-refresh-token');
    mockGetTokenExpiry.mockReturnValue(new Date(Date.now() + 60 * 60 * 1000));
    mockGetSessionTimeoutMinutes.mockResolvedValue(30);
    mockCreateRefreshToken.mockResolvedValue({});
    mockRevokeRefreshToken.mockResolvedValue({});
    mockScheduleForcedLogoutForOtherSessions.mockResolvedValue(undefined);
    mockAssertIpAllowed.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({});
  });

  it('refreshes into the tenant encoded in the token rather than the first membership', async () => {
    const tenantA = membership('employee-a', 'tenant-a');
    const tenantB = membership('employee-b', 'tenant-b');
    mockFindRefreshToken.mockResolvedValue({
      id: 'session-b',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: {
        id: 'user-1',
        email: 'user@example.com',
        status: 'ACTIVE',
        employees: [tenantA, tenantB],
      },
    });
    mockVerifyRefreshToken.mockReturnValue({
      type: 'refresh',
      userId: 'user-1',
      tenantId: 'tenant-b',
      employeeId: 'employee-b',
      sessionId: 'session-b',
    });

    await new AuthService().refreshToken('old-refresh-token', {
      ipAddress: '203.0.113.10',
      userAgent: 'QA browser',
    });

    expect(mockAssertIpAllowed).toHaveBeenCalledWith('tenant-b', '203.0.113.10');
    expect(mockGenerateAccessToken).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      tenantId: 'tenant-b',
      employeeId: 'employee-b',
      role: 'Role tenant-b',
    }));
    expect(mockRevokeRefreshToken).toHaveBeenCalledWith('old-refresh-token', 'new-refresh-token');
  });

  it('rejects a refresh token whose stored session binding does not match', async () => {
    mockFindRefreshToken.mockResolvedValue({
      id: 'stored-session',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: {
        id: 'user-1',
        email: 'user@example.com',
        status: 'ACTIVE',
        employees: [membership('employee-a', 'tenant-a')],
      },
    });
    mockVerifyRefreshToken.mockReturnValue({
      type: 'refresh',
      userId: 'user-1',
      tenantId: 'tenant-a',
      employeeId: 'employee-a',
      sessionId: 'different-session',
    });

    await expect(new AuthService().refreshToken('old-refresh-token', {})).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(mockGenerateAccessToken).not.toHaveBeenCalled();
  });

  it('rejects refresh when the token tenant membership is no longer active', async () => {
    mockFindRefreshToken.mockResolvedValue({
      id: 'session-b',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: {
        id: 'user-1',
        email: 'user@example.com',
        status: 'ACTIVE',
        employees: [membership('employee-a', 'tenant-a')],
      },
    });
    mockVerifyRefreshToken.mockReturnValue({
      type: 'refresh',
      userId: 'user-1',
      tenantId: 'tenant-b',
      employeeId: 'employee-b',
      sessionId: 'session-b',
    });

    await expect(new AuthService().refreshToken('old-refresh-token', {})).rejects.toMatchObject({
      statusCode: 401,
      message: expect.stringContaining('revoked'),
    });
    expect(mockGenerateAccessToken).not.toHaveBeenCalled();
  });

  it('rejects refresh for a suspended membership without revoking another tenant session', async () => {
    mockFindRefreshToken.mockResolvedValue({
      id: 'session-a', userId: 'user-1', revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      user: {
        id: 'user-1', email: 'user@example.com', status: 'ACTIVE',
        employees: [
          { ...membership('employee-a', 'tenant-a'), isActive: false },
          membership('employee-b', 'tenant-b'),
        ],
      },
    });
    mockVerifyRefreshToken.mockReturnValue({
      type: 'refresh', userId: 'user-1', tenantId: 'tenant-a',
      employeeId: 'employee-a', sessionId: 'session-a',
    });

    await expect(new AuthService().refreshToken('old-refresh-token', {})).rejects.toMatchObject({
      statusCode: 401,
      message: expect.stringContaining('inactive'),
    });
    expect(mockGenerateAccessToken).not.toHaveBeenCalled();
    expect(mockRevokeAllUserRefreshTokens).not.toHaveBeenCalled();
  });

  it('uses the active primary tenant membership at login', async () => {
    const tenantA = membership('employee-a', 'tenant-a');
    const tenantB = membership('employee-b', 'tenant-b');
    mockFindUserByEmail.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      firstName: 'QA',
      lastName: 'User',
      passwordHash: 'password-hash',
      status: 'ACTIVE',
      emailVerified: true,
      tenantId: 'tenant-b',
      employees: [tenantA, tenantB],
    });
    mockComparePassword.mockResolvedValue(true);

    const response = await new AuthService().login(
      { email: 'USER@example.com', password: 'StrongPass1!' },
      { ipAddress: '203.0.113.10' },
    );

    expect(response.tenant?.id).toBe('tenant-b');
    expect(mockGenerateAccessToken).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-b',
      employeeId: 'employee-b',
    }));
  });

  it('does not issue a session for a cancelled tenant', async () => {
    const cancelledTenant = membership('employee-cancelled', 'tenant-cancelled', 'CANCELLED');
    mockFindUserByEmail.mockResolvedValue({
      id: 'user-cancelled',
      email: 'cancelled@example.com',
      firstName: 'Cancelled',
      lastName: 'User',
      passwordHash: 'password-hash',
      status: 'ACTIVE',
      emailVerified: true,
      tenantId: 'tenant-cancelled',
      employees: [cancelledTenant],
    });
    mockComparePassword.mockResolvedValue(true);

    await expect(new AuthService().login(
      { email: 'cancelled@example.com', password: 'StrongPass1!' },
      {},
    )).rejects.toMatchObject({
      statusCode: 401,
      message: expect.stringContaining('cancelled'),
    });
    expect(mockGenerateAccessToken).not.toHaveBeenCalled();
  });
});
