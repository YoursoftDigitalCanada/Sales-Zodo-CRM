const rolesRepositoryMock = {
  create: jest.fn(),
  findById: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};
const permissionsRepositoryMock = { findByIds: jest.fn() };

jest.mock('../../src/modules/roles/roles.repository', () => ({
  rolesRepository: rolesRepositoryMock,
}));

jest.mock('../../src/modules/permissions/permissions.repository', () => ({
  permissionsRepository: permissionsRepositoryMock,
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

import { rolesService } from '../../src/modules/roles/roles.service';

describe('RolesService safeguards', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reserves built-in role names for system roles', async () => {
    await expect(rolesService.create('tenant-1', { name: 'Owner' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(rolesRepositoryMock.create).not.toHaveBeenCalled();
  });

  it('keeps built-in permission sets system-managed', async () => {
    rolesRepositoryMock.findById.mockResolvedValue({
      id: 'role-manager',
      name: 'Manager',
      isSystemRole: true,
      isDefault: false,
      _count: { employees: 1 },
    });

    await expect(rolesService.update('role-manager', 'tenant-1', { permissionIds: [] }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(rolesRepositoryMock.update).not.toHaveBeenCalled();
  });

  it('validates every permission before creating a custom role', async () => {
    permissionsRepositoryMock.findByIds.mockResolvedValue([{ id: 'permission-1' }]);

    await expect(rolesService.create('tenant-1', {
      name: 'Lead Dispatcher',
      permissionIds: ['permission-1', 'permission-missing'],
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(rolesRepositoryMock.create).not.toHaveBeenCalled();
  });

  it('requires assigned users to be moved before a custom role is deleted', async () => {
    rolesRepositoryMock.findById.mockResolvedValue({
      id: 'role-dispatcher',
      name: 'Lead Dispatcher',
      isSystemRole: false,
      isDefault: false,
      _count: { employees: 1 },
    });

    await expect(rolesService.delete('role-dispatcher', 'tenant-1'))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(rolesRepositoryMock.delete).not.toHaveBeenCalled();
  });
});
