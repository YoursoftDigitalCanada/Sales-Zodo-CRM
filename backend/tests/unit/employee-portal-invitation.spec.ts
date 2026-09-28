import fs from 'fs';
import path from 'path';

const employeesRepositoryMock = {
  update: jest.fn(),
};

const usersServiceMock = {
  invite: jest.fn(),
};

const userFindUnique = jest.fn();
const roleFindFirst = jest.fn();

jest.mock('../../src/modules/employees/employees.repository', () => ({
  employeesRepository: employeesRepositoryMock,
}));

jest.mock('../../src/modules/users/users.service', () => ({
  usersService: usersServiceMock,
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    user: { findUnique: userFindUnique },
    role: { findFirst: roleFindFirst },
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

import { employeesService } from '../../src/modules/employees/employees.service';
import { createPortalAccessSchema } from '../../src/modules/employees/employees.validators';

const tenantId = 'tenant-sales-crm';
const actor = {
  employeeId: 'employee-owner',
  role: { name: 'Owner', isSystemRole: true },
};

const invitedUser = {
  id: 'user-invited',
  email: 'new.employee@external-software.example.com',
  firstName: 'New',
  lastName: 'Employee',
  employeeId: 'employee-invited',
};

const employee = {
  id: 'employee-invited',
  role: { id: 'role-staff', name: 'Staff' },
};

describe('employee CRM portal invitation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    userFindUnique.mockResolvedValue(null);
    roleFindFirst.mockResolvedValue({
      id: 'role-staff',
      tenantId,
      name: 'Staff',
      isDefault: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    employeesRepositoryMock.update.mockResolvedValue(employee);
    usersServiceMock.invite.mockResolvedValue({
      user: invitedUser,
      inviteEmailSent: true,
    });
  });

  it('accepts a generic external email and strips any caller-supplied password', () => {
    const result = createPortalAccessSchema.safeParse({
      body: {
        email: 'new.employee@external-software.example.com',
        firstName: 'New',
        lastName: 'Employee',
        password: 'must-never-be-handled-here',
      },
    });

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.data.body.email).toBe('new.employee@external-software.example.com');
    expect(result.data.body).not.toHaveProperty('password');
  });

  it('requires all employee, user, and role-assignment permissions at the route', () => {
    const routeSource = fs.readFileSync(
      path.resolve(__dirname, '../../src/modules/employees/employees.routes.ts'),
      'utf8',
    );

    expect(routeSource).toMatch(
      /router\.post\('\/create-portal-access',\s*requireAllPermissions\(\[\s*PERMISSIONS\.EMPLOYEES_CREATE,\s*PERMISSIONS\.USERS_CREATE,\s*PERMISSIONS\.ROLES_ASSIGN_PERMISSIONS,?\s*\]\)/m,
    );
  });

  it('selects a tenant-scoped Staff role and never passes a password', async () => {
    const result = await employeesService.createPortalAccess(tenantId, {
      email: 'New.Employee@external-software.example.com',
      firstName: 'New',
      lastName: 'Employee',
    }, actor);

    expect(userFindUnique).toHaveBeenCalledWith({
      where: { email: 'new.employee@external-software.example.com' },
    });
    expect(roleFindFirst).toHaveBeenCalledWith({
      where: {
        tenantId,
        name: { equals: 'Staff', mode: 'insensitive' },
      },
    });
    expect(usersServiceMock.invite).toHaveBeenCalledWith({
      email: 'new.employee@external-software.example.com',
      firstName: 'New',
      lastName: 'Employee',
      phone: null,
      department: null,
      position: 'Team Member',
      roleId: 'role-staff',
      sendInviteEmail: true,
    }, tenantId, actor);
    expect(usersServiceMock.invite.mock.calls[0][0]).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('temporaryPassword');
  });

  it('falls back to the tenant default non-system role when Staff is unavailable', async () => {
    roleFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: 'role-default',
        tenantId,
        name: 'Team Member',
        isDefault: true,
        isSystemRole: false,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      });

    await employeesService.createPortalAccess(tenantId, {
      email: 'new.employee@external-software.example.com',
      firstName: 'New',
      lastName: 'Employee',
    }, actor);

    expect(roleFindFirst).toHaveBeenNthCalledWith(2, {
      where: {
        tenantId,
        isSystemRole: false,
        isDefault: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    expect(usersServiceMock.invite).toHaveBeenCalledWith(
      expect.objectContaining({ roleId: 'role-default' }),
      tenantId,
      actor,
    );
  });

  it.each([
    [true, 'CRM invitation sent to new.employee@external-software.example.com'],
    [false, 'CRM access was created for new.employee@external-software.example.com, but the invitation email could not be delivered'],
  ])('surfaces invite delivery result when inviteEmailSent is %s', async (inviteEmailSent, message) => {
    usersServiceMock.invite.mockResolvedValue({
      user: invitedUser,
      inviteEmailSent,
      temporaryPassword: inviteEmailSent ? undefined : 'internal-fallback-only',
    });

    const result = await employeesService.createPortalAccess(tenantId, {
      email: invitedUser.email,
      firstName: invitedUser.firstName,
      lastName: invitedUser.lastName,
    }, actor);

    expect(result).toEqual(expect.objectContaining({
      success: true,
      inviteEmailSent,
      message,
    }));
    expect(result).not.toHaveProperty('temporaryPassword');
  });
});
