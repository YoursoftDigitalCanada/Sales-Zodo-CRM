const employeesRepositoryMock = {
  findById: jest.fn(),
  update: jest.fn(),
};
const usersServiceMock = {
  assertMembershipRemovalAllowed: jest.fn(),
  assertRoleAssignmentAllowed: jest.fn(),
};
const refreshTokenUpdateMany = jest.fn();

jest.mock('../../src/modules/employees/employees.repository', () => ({
  employeesRepository: employeesRepositoryMock,
}));

jest.mock('../../src/modules/users/users.service', () => ({
  usersService: usersServiceMock,
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    refreshToken: { updateMany: refreshTokenUpdateMany },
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
});
