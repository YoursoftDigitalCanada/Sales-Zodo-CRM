const employeesRepositoryMock = {
  findById: jest.fn(),
  update: jest.fn(),
};
const usersServiceMock = {
  assertMembershipRemovalAllowed: jest.fn(),
  assertRoleAssignmentAllowed: jest.fn(),
};
const refreshTokenUpdateMany = jest.fn();
const clientFindMany = jest.fn();
const projectFindMany = jest.fn();
const userAccessFindMany = jest.fn();
const prismaTransaction = jest.fn();

jest.mock('../../src/modules/employees/employees.repository', () => ({
  employeesRepository: employeesRepositoryMock,
}));

jest.mock('../../src/modules/users/users.service', () => ({
  usersService: usersServiceMock,
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    refreshToken: { updateMany: refreshTokenUpdateMany },
    client: { findMany: clientFindMany },
    project: { findMany: projectFindMany },
    userAccess: { findMany: userAccessFindMany },
    $transaction: prismaTransaction,
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

import { employeesService } from '../../src/modules/employees/employees.service';

const employeeFixture = {
  id: 'employee-2',
  userId: 'user-2',
  tenantId: 'tenant-1',
  roleId: 'role-sales',
  employeeNumber: 'EMP-2',
  department: 'Sales',
  position: 'Representative',
  hireDate: null,
  isActive: true,
  employmentStatus: 'active',
  employmentType: 'full-time',
  salary: null,
  profileData: {},
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  user: {
    id: 'user-2',
    firstName: 'Sales',
    lastName: 'Agent',
    email: 'agent@example.com',
    avatar: null,
    phone: '+15552223333',
  },
  role: { id: 'role-sales', name: 'Sales', isSystemRole: false },
  employeeDocuments: [],
};

describe('EmployeesService membership status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    employeesRepositoryMock.findById.mockResolvedValue(employeeFixture);
    employeesRepositoryMock.update.mockImplementation(async (_id, _tenantId, data) => ({
      ...employeeFixture,
      ...data,
    }));
    refreshTokenUpdateMany.mockResolvedValue({ count: 1 });
    clientFindMany.mockResolvedValue([]);
    projectFindMany.mockResolvedValue([]);
    userAccessFindMany.mockResolvedValue([]);
  });

  it('turns an inactive employment status into account deactivation and session revocation', async () => {
    const actor = { employeeId: 'owner-1', role: { name: 'Owner', isSystemRole: true } };

    await employeesService.update(
      employeeFixture.id,
      employeeFixture.tenantId,
      { employmentStatus: 'inactive' },
      actor,
    );

    expect(usersServiceMock.assertMembershipRemovalAllowed).toHaveBeenCalledWith(
      employeeFixture.userId,
      employeeFixture.tenantId,
      actor,
    );
    expect(employeesRepositoryMock.update).toHaveBeenCalledWith(
      employeeFixture.id,
      employeeFixture.tenantId,
      expect.objectContaining({ employmentStatus: 'inactive', isActive: false }),
    );
    expect(refreshTokenUpdateMany).toHaveBeenCalledWith({
      where: { userId: employeeFixture.userId, revokedAt: null },
      data: { revokedAt: expect.any(Date), revokedReason: 'EMPLOYEE_DEACTIVATED' },
    });
  });

  it('re-checks role policy before reactivating an employee', async () => {
    employeesRepositoryMock.findById.mockResolvedValue({ ...employeeFixture, isActive: false });

    await employeesService.update(
      employeeFixture.id,
      employeeFixture.tenantId,
      { employmentStatus: 'active' },
      { employeeId: 'owner-1', role: { name: 'Owner', isSystemRole: true } },
    );

    expect(usersServiceMock.assertRoleAssignmentAllowed).toHaveBeenCalledWith(
      employeeFixture.role.id,
      employeeFixture.tenantId,
      expect.any(Object),
      employeeFixture.userId,
    );
  });

  it('rejects cross-tenant client access before replacing existing grants', async () => {
    clientFindMany.mockResolvedValue([{ id: 'client-1' }]);

    await expect(employeesService.setAccess(
      employeeFixture.id,
      employeeFixture.tenantId,
      { clientIds: ['client-1', 'client-other-tenant'] },
    )).rejects.toThrow('client access records do not belong to this organization');

    expect(clientFindMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['client-1', 'client-other-tenant'] },
        tenantId: employeeFixture.tenantId,
      },
      select: { id: true },
    });
    expect(prismaTransaction).not.toHaveBeenCalled();
  });

  it('rejects cross-tenant project access before replacing existing grants', async () => {
    projectFindMany.mockResolvedValue([]);

    await expect(employeesService.setAccess(
      employeeFixture.id,
      employeeFixture.tenantId,
      { projectIds: ['project-other-tenant'] },
    )).rejects.toThrow('project access records do not belong to this organization');

    expect(prismaTransaction).not.toHaveBeenCalled();
  });

  it('does not return poisoned access rows linked to another tenant', async () => {
    userAccessFindMany.mockResolvedValue([
      {
        clientId: 'client-1',
        projectId: null,
        client: { id: 'client-1', clientName: 'Allowed', tenantId: 'tenant-1' },
        project: null,
      },
      {
        clientId: 'client-2',
        projectId: null,
        client: { id: 'client-2', clientName: 'Foreign', tenantId: 'tenant-2' },
        project: null,
      },
    ]);

    await expect(employeesService.getAccess(employeeFixture.id, employeeFixture.tenantId)).resolves.toEqual({
      employeeId: employeeFixture.id,
      clients: [{ id: 'client-1', name: 'Allowed' }],
      projects: [],
    });
  });
});
