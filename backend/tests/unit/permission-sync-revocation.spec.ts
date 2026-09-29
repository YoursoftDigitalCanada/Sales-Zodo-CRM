const findPermissions = jest.fn();
const createPermissions = jest.fn();
const updatePermission = jest.fn();
const findRoles = jest.fn();
const findRolePermissions = jest.fn();
const createRolePermissions = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    permission: {
      findMany: findPermissions,
      createMany: createPermissions,
      update: updatePermission,
    },
    role: { findMany: findRoles },
    rolePermission: {
      findMany: findRolePermissions,
      createMany: createRolePermissions,
    },
  },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { PERMISSION_DEFINITIONS } from '../../src/common/constants/permissions';
import { permissionSyncService } from '../../src/common/services/permission-sync.service';

describe('permission sync after one-time RBAC backfill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    const permissions = PERMISSION_DEFINITIONS.map((definition, index) => ({
      id: `permission-${index}`,
      ...definition,
    }));
    findPermissions.mockResolvedValueOnce(permissions).mockResolvedValueOnce(permissions);
    findRoles.mockResolvedValue([{
      id: 'custom-role', tenantId: 'tenant-a', name: 'Sales Representative',
      isSystemRole: false, isDefault: false,
    }]);
    findRolePermissions.mockResolvedValue([{
      roleId: 'custom-role',
      permission: { code: 'invoices.view' },
    }]);
  });

  it('does not restore a revoked independent permission from a legacy source grant', async () => {
    await permissionSyncService.sync();

    expect(createRolePermissions).not.toHaveBeenCalled();
    expect(createPermissions).not.toHaveBeenCalled();
    expect(updatePermission).not.toHaveBeenCalled();
  });
});
