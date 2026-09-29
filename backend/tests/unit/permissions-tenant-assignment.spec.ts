const permissionsRepositoryMock = {
  findRole: jest.fn(),
  findByIds: jest.fn(),
  findRolePermissions: jest.fn(),
  syncRolePermissions: jest.fn(),
};

jest.mock('../../src/modules/permissions/permissions.repository', () => ({
  permissionsRepository: permissionsRepositoryMock,
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

import { permissionsService } from '../../src/modules/permissions/permissions.service';

describe('tenant role permission assignment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    permissionsRepositoryMock.findRole.mockResolvedValue({
      id: 'role-a', name: 'Sales', isSystemRole: false,
    });
    permissionsRepositoryMock.findByIds.mockResolvedValue([{
      id: 'lead-view', code: 'leads.view', name: 'View Leads', module: 'leads', action: 'view',
    }]);
    permissionsRepositoryMock.findRolePermissions.mockResolvedValue([]);
    permissionsRepositoryMock.syncRolePermissions.mockResolvedValue([{
      id: 'lead-view', code: 'leads.view', name: 'View Leads', module: 'leads', action: 'view',
    }]);
  });

  it('assigns only a permission held by the delegated admin to the current tenant role', async () => {
    await permissionsService.assignPermissionsToRole(
      'role-a', 'tenant-a', ['lead-view'],
      { permissionCodes: ['leads.view'], isSystemOwner: false },
    );

    expect(permissionsRepositoryMock.findRole).toHaveBeenCalledWith('role-a', 'tenant-a');
    expect(permissionsRepositoryMock.syncRolePermissions).toHaveBeenCalledWith('role-a', 'tenant-a', ['lead-view']);
  });

  it('blocks permission assignment to a role outside the tenant', async () => {
    permissionsRepositoryMock.findRole.mockResolvedValue(null);

    await expect(permissionsService.assignPermissionsToRole(
      'role-b', 'tenant-a', ['lead-view'],
      { permissionCodes: ['leads.view'], isSystemOwner: false },
    )).rejects.toMatchObject({ statusCode: 404 });
    expect(permissionsRepositoryMock.syncRolePermissions).not.toHaveBeenCalled();
  });

  it('does not allow a delegated admin to add an unrelated module grant', async () => {
    await expect(permissionsService.assignPermissionsToRole(
      'role-a', 'tenant-a', ['lead-view'],
      { permissionCodes: ['payments.view'], isSystemOwner: false },
    )).rejects.toMatchObject({ statusCode: 403 });
    expect(permissionsRepositoryMock.syncRolePermissions).not.toHaveBeenCalled();
  });

  it('keeps built-in role permissions system-managed', async () => {
    permissionsRepositoryMock.findRole.mockResolvedValue({
      id: 'role-owner', name: 'Owner', isSystemRole: true,
    });

    await expect(permissionsService.assignPermissionsToRole(
      'role-owner', 'tenant-a', [],
      { permissionCodes: [], isSystemOwner: true },
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(permissionsRepositoryMock.syncRolePermissions).not.toHaveBeenCalled();
  });
});
