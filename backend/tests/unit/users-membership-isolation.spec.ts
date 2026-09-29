const updateEmployee = jest.fn();
const updateUser = jest.fn();
const updateRefreshToken = jest.fn();
const findUser = jest.fn();
const transaction = jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({
  employee: { updateMany: updateEmployee },
  user: { updateMany: updateUser },
  refreshToken: { updateMany: updateRefreshToken },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    $transaction: transaction,
    user: { findFirst: findUser },
  },
}));

import { usersRepository } from '../../src/modules/users/users.repository';
import { toUserResponseDto } from '../../src/modules/users/users.dto';

describe('tenant-scoped employee status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateEmployee.mockResolvedValue({ count: 1 });
    findUser.mockResolvedValue({
      id: 'shared-user', email: 'shared@example.com', status: 'ACTIVE',
      firstName: 'Shared', lastName: 'User', phone: null, avatar: null,
      emailVerified: true, lastLoginAt: new Date(),
      createdAt: new Date(), updatedAt: new Date(),
      employees: [{
        id: 'employee-a', isActive: false, employmentStatus: 'suspended',
        department: null, position: null,
        role: { id: 'role-a', name: 'Sales', isSystemRole: false },
      }],
    });
  });

  it('suspends only the requested tenant membership', async () => {
    const user = await usersRepository.updateStatus('shared-user', 'tenant-a', 'SUSPENDED');

    expect(updateEmployee).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', userId: 'shared-user' },
      data: { isActive: false, employmentStatus: 'suspended' },
    });
    expect(findUser).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'shared-user', employees: { some: { tenantId: 'tenant-a' } } },
    }));
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateRefreshToken).not.toHaveBeenCalled();
    expect(toUserResponseDto(user as any).status).toBe('SUSPENDED');
  });

  it('removes only the requested tenant membership', async () => {
    await usersRepository.deactivateMembership('shared-user', 'tenant-a');

    expect(updateEmployee).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', userId: 'shared-user' },
      data: { isActive: false, employmentStatus: 'inactive' },
    });
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateRefreshToken).not.toHaveBeenCalled();
  });

  it('does not change a user without a membership in the requested tenant', async () => {
    updateEmployee.mockResolvedValue({ count: 0 });

    await expect(usersRepository.updateStatus('shared-user', 'tenant-b', 'SUSPENDED'))
      .rejects.toThrow('User not found or access denied');
    expect(findUser).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });
});
