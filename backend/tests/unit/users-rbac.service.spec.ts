const usersRepositoryMock = {
  findByEmail: jest.fn(),
  findById: jest.fn(),
  findRoleById: jest.fn(),
  updateRole: jest.fn(),
  updateStatus: jest.fn(),
  countActiveSystemOwners: jest.fn(),
  countActiveRoleMembers: jest.fn(),
};

jest.mock('../../src/modules/users/users.repository', () => ({
  usersRepository: usersRepositoryMock,
}));

jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: { assertUsageWithinPlan: jest.fn() },
}));

jest.mock('../../src/modules/settings/settings.repository', () => ({
  settingsRepository: { ensure: jest.fn() },
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendSignupEmail: jest.fn() },
}));

import { usersService } from '../../src/modules/users/users.service';

const regularMembership = {
  id: 'user-2',
  employees: [{
    id: 'employee-2',
    isActive: true,
    role: { id: 'role-sales', name: 'Sales', isSystemRole: false },
  }],
};

describe('UsersService membership RBAC', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usersRepositoryMock.findByEmail.mockResolvedValue(null);
    usersRepositoryMock.findById.mockResolvedValue(regularMembership);
    usersRepositoryMock.updateRole.mockResolvedValue(regularMembership);
    usersRepositoryMock.updateStatus.mockResolvedValue(regularMembership);
    usersRepositoryMock.countActiveRoleMembers.mockResolvedValue(0);
  });

  it('blocks non-owners from assigning a protected Admin role', async () => {
    usersRepositoryMock.findRoleById.mockResolvedValue({
      id: 'role-admin',
      name: 'Admin',
      isSystemRole: true,
    });

    await expect(usersService.updateRole(
      'user-2',
      'tenant-1',
      'role-admin',
      { employeeId: 'employee-1', role: { name: 'Manager', isSystemRole: true } },
    )).rejects.toMatchObject({ statusCode: 403 });
    expect(usersRepositoryMock.updateRole).not.toHaveBeenCalled();
  });

  it('blocks delegated role assignment when the target role exceeds the actor grants', async () => {
    usersRepositoryMock.findRoleById.mockResolvedValue({
      id: 'role-finance',
      name: 'Finance',
      isSystemRole: false,
      permissions: [{ permission: { code: 'bookkeeping.view' } }],
    });

    await expect(usersService.updateRole(
      'user-2',
      'tenant-1',
      'role-finance',
      { employeeId: 'manager-1', role: { name: 'Manager', isSystemRole: false }, permissions: ['users.update', 'roles.assign-permissions'] },
    )).rejects.toMatchObject({ statusCode: 403 });
    expect(usersRepositoryMock.updateRole).not.toHaveBeenCalled();
  });

  it('lets a delegated manager assign a role within their own grants', async () => {
    usersRepositoryMock.findRoleById.mockResolvedValue({
      id: 'role-sales',
      name: 'Sales',
      isSystemRole: false,
      permissions: [{ permission: { code: 'leads.view' } }],
    });
    usersRepositoryMock.findById.mockResolvedValue({
      ...regularMembership,
      employees: [{ ...regularMembership.employees[0], role: { id: 'role-old', name: 'Old', isSystemRole: false } }],
    });

    await usersService.updateRole(
      'user-2',
      'tenant-1',
      'role-sales',
      { employeeId: 'manager-1', role: { name: 'Manager', isSystemRole: false }, permissions: ['leads.view'] },
    );
    expect(usersRepositoryMock.updateRole).toHaveBeenCalledWith('user-2', 'tenant-1', 'role-sales');
  });

  it('does not send a reinvitation when sendInviteEmail is false', async () => {
    usersRepositoryMock.findByEmail.mockResolvedValue({ id: 'user-2' });
    const result = await usersService.invite({
      email: 'rep@example.com', roleId: 'role-sales', sendInviteEmail: false,
    } as any, 'tenant-1');

    expect(result.inviteEmailSent).toBe(false);
    expect(require('../../src/common/services/tenant-mailer.service').tenantMailerService.sendSignupEmail).not.toHaveBeenCalled();
  });

  it('does not allow the last active workspace Owner to be suspended', async () => {
    usersRepositoryMock.findById.mockResolvedValue({
      id: 'owner-1',
      employees: [{
        id: 'employee-owner',
        isActive: true,
        role: { id: 'role-owner', name: 'Owner', isSystemRole: true },
      }],
    });
    usersRepositoryMock.countActiveSystemOwners.mockResolvedValue(1);

    await expect(usersService.updateStatus(
      'owner-1',
      'tenant-1',
      'SUSPENDED' as any,
      { employeeId: 'employee-owner', role: { name: 'Owner', isSystemRole: true } },
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(usersRepositoryMock.updateStatus).not.toHaveBeenCalled();
  });

  it('enforces one active Lead Dispatcher per workspace', async () => {
    usersRepositoryMock.findRoleById.mockResolvedValue({
      id: 'role-dispatcher',
      name: 'Lead Dispatcher',
      isSystemRole: false,
    });
    usersRepositoryMock.countActiveRoleMembers.mockResolvedValue(1);

    await expect(usersService.updateRole(
      'user-2',
      'tenant-1',
      'role-dispatcher',
      { employeeId: 'employee-owner', role: { name: 'Owner', isSystemRole: true } },
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(usersRepositoryMock.updateRole).not.toHaveBeenCalled();
  });

  it('enforces dispatcher uniqueness for employee-management role changes', async () => {
    usersRepositoryMock.findRoleById.mockResolvedValue({
      id: 'role-dispatcher',
      name: 'Lead Dispatcher',
      isSystemRole: false,
    });
    usersRepositoryMock.countActiveRoleMembers.mockResolvedValue(1);

    await expect(usersService.assertRoleAssignmentAllowed(
      'role-dispatcher',
      'tenant-1',
      { employeeId: 'employee-owner', role: { name: 'Owner', isSystemRole: true } },
      'user-2',
    )).rejects.toMatchObject({ statusCode: 400 });
  });

  it('prevents system Admins from removing another system Admin through employee management', async () => {
    usersRepositoryMock.findById.mockResolvedValue({
      id: 'admin-2',
      employees: [{
        id: 'employee-admin-2',
        isActive: true,
        role: { id: 'role-admin', name: 'Admin', isSystemRole: true },
      }],
    });

    await expect(usersService.assertMembershipRemovalAllowed(
      'admin-2',
      'tenant-1',
      { employeeId: 'employee-admin-1', role: { name: 'Admin', isSystemRole: true } },
    )).rejects.toMatchObject({ statusCode: 403 });
  });
});
