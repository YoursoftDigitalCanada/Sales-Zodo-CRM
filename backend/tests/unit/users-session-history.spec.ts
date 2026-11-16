const findMany = jest.fn();
const count = jest.fn();
const getById = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: { auditLog: { findMany, count } },
}));
jest.mock('../../src/modules/users/users.service', () => ({
  usersService: { getById },
}));

import { usersController } from '../../src/modules/users/users.controller';

function request(role: string, isSystemRole = true) {
  return {
    employee: { role: { name: role, isSystemRole } },
    context: { tenantId: 'tenant-a' },
    params: { id: 'staff-1' },
    query: { page: '2' },
  } as any;
}

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res as any;
}

describe('workspace session history', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getById.mockResolvedValue({ id: 'staff-1' });
    findMany.mockResolvedValue([]);
    count.mockResolvedValue(0);
  });

  it('rejects staff even if they can view users', async () => {
    const next = jest.fn();
    await usersController.getSessionHistory(request('Sales'), response(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    expect(findMany).not.toHaveBeenCalled();
  });

  it('scopes owner history to the requested tenant and member', async () => {
    const next = jest.fn();
    const res = response();
    await usersController.getSessionHistory(request('Owner'), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(getById).toHaveBeenCalledWith('staff-1', 'tenant-a');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', userId: 'staff-1', module: 'auth' }),
      skip: 25,
      take: 25,
    }));
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
