jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn(),
  loadEmployee: jest.fn(),
}));

jest.mock('../../src/modules/employees/employees.controller', () => ({
  employeesController: new Proxy({}, { get: () => jest.fn() }),
}));

jest.mock('../../src/modules/employees/employees.service', () => ({
  employeesService: { getAttendanceOwnerId: jest.fn() },
}));

jest.mock('../../src/modules/employees/employees-upload.middleware', () => ({
  uploadEmployeeAvatar: jest.fn(),
  uploadEmployeeDocument: jest.fn(),
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn() },
}));

import router from '../../src/modules/employees/employees.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const route = (router as any).stack.find(
  (layer: any) => layer.route?.path === '/:id/access' && layer.route.methods?.put,
)?.route;

async function checkAccessPermission(permissions: string[], body: Record<string, unknown> = {}) {
  const next = jest.fn();
  await route.stack[0].handle({
    body,
    permissions,
    user: { userId: 'user-1' },
    employee: { role: { name: 'Sales Manager', isSystemRole: false } },
  } as any, {} as any, next);
  return next;
}

describe('PUT /employees/:id/access permissions', () => {
  it('registers the access replacement route', () => {
    expect(route).toBeDefined();
  });

  it.each([
    { permissions: [PERMISSIONS.EMPLOYEES_UPDATE] },
    { permissions: [PERMISSIONS.EMPLOYEES_UPDATE, PERMISSIONS.CLIENTS_ASSIGN] },
    { permissions: [PERMISSIONS.EMPLOYEES_UPDATE, PERMISSIONS.PROJECTS_MANAGE_MEMBERS] },
    { permissions: [PERMISSIONS.CLIENTS_ASSIGN, PERMISSIONS.PROJECTS_MANAGE_MEMBERS] },
  ])('rejects incomplete grants even when the request omits a grant list: $permissions', async ({ permissions }) => {
    const next = await checkAccessPermission(permissions, { clientIds: [] });
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('accepts all three explicit grants', async () => {
    const next = await checkAccessPermission([
      PERMISSIONS.EMPLOYEES_UPDATE,
      PERMISSIONS.CLIENTS_ASSIGN,
      PERMISSIONS.PROJECTS_MANAGE_MEMBERS,
    ], { clientIds: [], projectIds: [] });
    expect(next).toHaveBeenCalledWith();
  });

  it('keeps the existing trusted system Admin bypass', async () => {
    const next = jest.fn();
    await route.stack[0].handle({
      permissions: [],
      user: { userId: 'admin-user' },
      employee: { role: { name: 'Admin', isSystemRole: true } },
    } as any, {} as any, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('does not treat a custom role named Admin as a system administrator', async () => {
    const next = jest.fn();
    await route.stack[0].handle({
      permissions: [],
      user: { userId: 'custom-admin-user' },
      employee: { role: { name: 'Admin', isSystemRole: false } },
    } as any, {} as any, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });
});
