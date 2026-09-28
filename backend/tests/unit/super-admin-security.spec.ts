const mockAdminFindUnique = jest.fn();
const mockAdminCount = jest.fn();
const mockAdminCreate = jest.fn();
const mockAdminUpdate = jest.fn();
const mockAuditCreate = jest.fn();
const mockJwtVerify = jest.fn();
const mockJwtSign = jest.fn();
const mockBcryptHash = jest.fn();
const mockBcryptCompare = jest.fn();
const mockLoggerWarn = jest.fn();
const mockConfig = {
  admin: {
    jwtSecret: 'admin-secret',
    jwtExpiry: '4h',
    bootstrapEmail: undefined as string | undefined,
    bootstrapPassword: undefined as string | undefined,
  },
  app: { name: 'CRM' },
  settings: { encryptionKey: 'test-encryption-key-with-32-bytes' },
  bcrypt: { rounds: 12 },
};

jest.mock('../../src/config/database', () => ({
  prisma: {
    superAdmin: {
      findUnique: mockAdminFindUnique,
      count: mockAdminCount,
      create: mockAdminCreate,
      update: mockAdminUpdate,
    },
    adminAuditLog: { create: mockAuditCreate },
  },
}));

jest.mock('../../src/config', () => ({
  config: mockConfig,
}));

jest.mock('jsonwebtoken', () => ({
  __esModule: true,
  default: {
    verify: mockJwtVerify,
    sign: mockJwtSign,
  },
}));

jest.mock('bcryptjs', () => ({
  __esModule: true,
  default: {
    hash: mockBcryptHash,
    compare: mockBcryptCompare,
  },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: mockLoggerWarn,
  },
}));

import { AdminAuthService } from '../../src/modules/super-admin/admin-auth.service';
import { adminAuthenticate } from '../../src/modules/super-admin/admin.middleware';

function responseMock() {
  const response = {
    status: jest.fn(),
    json: jest.fn(),
  } as any;
  response.status.mockReturnValue(response);
  return response;
}

describe('super-admin security', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig.admin.bootstrapEmail = undefined;
    mockConfig.admin.bootstrapPassword = undefined;
  });

  it('does not create a default admin when bootstrap credentials are absent', async () => {
    await new AdminAuthService().seedSuperAdmin();

    expect(mockAdminCount).not.toHaveBeenCalled();
    expect(mockBcryptHash).not.toHaveBeenCalled();
    expect(mockAdminCreate).not.toHaveBeenCalled();
    expect(mockLoggerWarn).toHaveBeenCalledWith(expect.stringContaining('bootstrap skipped'));
  });

  it('creates the first admin only from explicit configured credentials', async () => {
    mockConfig.admin.bootstrapEmail = 'Owner@Example.com ';
    mockConfig.admin.bootstrapPassword = 'A-Strong-Password-123';
    mockAdminCount.mockResolvedValue(0);
    mockBcryptHash.mockResolvedValue('password-hash');

    await new AdminAuthService().seedSuperAdmin();

    expect(mockBcryptHash).toHaveBeenCalledWith('A-Strong-Password-123', 12);
    expect(mockAdminCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: 'owner@example.com',
        passwordHash: 'password-hash',
        role: 'SUPER_ADMIN',
      }),
    });
  });

  it('rejects a valid token when the admin has since been disabled', async () => {
    mockJwtVerify.mockReturnValue({ adminId: 'admin-1', email: 'admin@example.com', role: 'SUPER_ADMIN' });
    mockAdminFindUnique.mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'SUPER_ADMIN',
      isActive: false,
    });
    const req = { headers: { authorization: 'Bearer token' } } as any;
    const res = responseMock();
    const next = jest.fn();

    await adminAuthenticate(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('uses the current database role for protected requests', async () => {
    mockJwtVerify.mockReturnValue({ adminId: 'admin-1', email: 'old@example.com', role: 'SUPER_ADMIN' });
    mockAdminFindUnique.mockResolvedValue({
      id: 'admin-1',
      email: 'current@example.com',
      role: 'AUDITOR',
      isActive: true,
    });
    const req = { headers: { authorization: 'Bearer token' } } as any;
    const res = responseMock();
    const next = jest.fn();

    await adminAuthenticate(req, res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(req.admin).toBeUndefined();
    expect(next).not.toHaveBeenCalled();
  });

  it('does not issue an admin token when two-factor authentication is enabled without a code', async () => {
    mockAdminFindUnique.mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      passwordHash: 'hash',
      isActive: true,
      twoFactorEnabled: true,
      twoFactorSecret: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    });
    mockBcryptCompare.mockResolvedValue(true);
    mockAuditCreate.mockResolvedValue({});

    await expect(
      new AdminAuthService().login('admin@example.com', 'correct-password'),
    ).rejects.toThrow('Two-factor authentication code required');

    expect(mockJwtSign).not.toHaveBeenCalled();
    expect(mockAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'LOGIN_2FA_FAILED' }),
    });
  });
});
