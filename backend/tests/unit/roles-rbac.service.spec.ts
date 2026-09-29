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

  const grantActor = {
    permissionCodes: ['leads.view', 'roles.assign-permissions'],
    isSystemOwner: false,
  };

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

  it('does not let a delegated role manager grant a permission they do not hold', async () => {
    permissionsRepositoryMock.findByIds.mockResolvedValue([{ id: 'finance-view', code: 'bookkeeping.view' }]);

    await expect(rolesService.create('tenant-1', {
      name: 'Sales Representative', permissionIds: ['finance-view'],
    }, grantActor)).rejects.toMatchObject({ statusCode: 403 });
    expect(rolesRepositoryMock.create).not.toHaveBeenCalled();
  });

  it('allows a tenant owner to grant an independent Sales CRM permission', async () => {
    permissionsRepositoryMock.findByIds.mockResolvedValue([{ id: 'finance-view', code: 'bookkeeping.view' }]);
    rolesRepositoryMock.create.mockResolvedValue({
      id: 'tenant-1-role', name: 'Accountant', tenantId: 'tenant-1',
      permissions: [{ permission: { id: 'finance-view', code: 'bookkeeping.view', name: 'View Bookkeeping' } }],
    });

    const role = await rolesService.create('tenant-1', {
      name: 'Accountant', permissionIds: ['finance-view'],
    }, { permissionCodes: [], isSystemOwner: true });

    expect(role.permissions).toEqual([{ id: 'finance-view', code: 'bookkeeping.view', name: 'View Bookkeeping' }]);
    expect(rolesRepositoryMock.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ permissionIds: ['finance-view'] }));
  });

  it('rejects roofing permission grants on a Sales CRM deployment', async () => {
    permissionsRepositoryMock.findByIds.mockResolvedValue([{ id: 'roof-view', code: 'roof-estimator.view' }]);

    await expect(rolesService.create('tenant-1', {
      name: 'Sales Representative', permissionIds: ['roof-view'],
    }, { permissionCodes: [], isSystemOwner: true })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('allows preserving an existing grant without permitting new privilege escalation', async () => {
    rolesRepositoryMock.findById.mockResolvedValue({
      id: 'role-sales', tenantId: 'tenant-1', name: 'Sales', isSystemRole: false,
      permissions: [{ permission: { id: 'finance-view', code: 'bookkeeping.view' } }],
    });
    permissionsRepositoryMock.findByIds.mockResolvedValue([{ id: 'finance-view', code: 'bookkeeping.view' }]);
    rolesRepositoryMock.update.mockResolvedValue({ id: 'role-sales', name: 'Sales', permissions: [] });

    await rolesService.update('role-sales', 'tenant-1', {
      permissionIds: ['finance-view'],
    }, grantActor);

    expect(rolesRepositoryMock.update).toHaveBeenCalled();
  });

  it('does not update a role from another tenant', async () => {
    rolesRepositoryMock.findById.mockResolvedValue(null);
    await expect(rolesService.update('role-other', 'tenant-1', { name: 'Other' }, grantActor))
      .rejects.toMatchObject({ statusCode: 404 });
    expect(rolesRepositoryMock.update).not.toHaveBeenCalled();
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
