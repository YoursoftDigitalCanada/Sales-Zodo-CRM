jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  requireAllPermissions,
  requireAnyPermission,
  requireAnyRole,
  requirePermission,
  requirePermissionForBodyFields,
  requirePermissionWhen,
  requireOwnershipOrPermission,
} from '../../src/common/middleware/permission.middleware';

describe('permission.middleware', () => {
  it('allows owner/admin-only handlers for owners', async () => {
    const middleware = requireAnyRole(['Owner', 'Admin']);
    const next = jest.fn();

    await middleware(
      {
        employee: {
          role: {
            name: 'Owner',
            isSystemRole: true,
          },
        },
        user: {
          userId: 'user-1',
        },
      } as any,
      {} as any,
      next
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('blocks users outside the allowed role list', async () => {
    const middleware = requireAnyRole(['Owner', 'Admin']);
    const next = jest.fn();

    await middleware(
      {
        employee: {
          role: {
            name: 'Sales',
          },
        },
        user: {
          userId: 'user-2',
        },
      } as any,
      {} as any,
      next
    );

    const error = next.mock.calls[0]?.[0];

    expect(error).toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('Owner, Admin'),
    });
  });

  it('allows owners through permission checks even when legacy role permissions are missing', async () => {
    const middleware = requirePermission('files.create');
    const next = jest.fn();

    await middleware(
      {
        permissions: [],
        employee: { role: { name: 'Owner', isSystemRole: true } },
        user: { userId: 'user-1' },
      } as any,
      {} as any,
      next
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('allows admins through any/all permission checks even when legacy role permissions are missing', async () => {
    const anyMiddleware = requireAnyPermission(['files.view', 'files.create']);
    const allMiddleware = requireAllPermissions(['files.view', 'files.create']);
    const anyNext = jest.fn();
    const allNext = jest.fn();
    const req = {
      permissions: [],
      employee: { role: { name: 'Admin', isSystemRole: true } },
      user: { userId: 'user-1' },
    } as any;

    await anyMiddleware(req, {} as any, anyNext);
    await allMiddleware(req, {} as any, allNext);

    expect(anyNext).toHaveBeenCalledWith();
    expect(allNext).toHaveBeenCalledWith();
  });

  it('still blocks non-admin users that do not have the required permission', async () => {
    const middleware = requirePermission('files.create');
    const next = jest.fn();

    await middleware(
      {
        permissions: ['files.view'],
        employee: { role: { name: 'Sales' } },
        user: { userId: 'user-2' },
      } as any,
      {} as any,
      next
    );

    const error = next.mock.calls[0]?.[0];

    expect(error).toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('files.create'),
    });
  });

  it('keeps independent meeting permissions separate from calendar permissions', async () => {
    const middleware = requirePermission('meetings.view');
    const next = jest.fn();

    await middleware(
      {
        permissions: ['calendar.view'],
        employee: { role: { name: 'Sales' } },
        user: { userId: 'user-3' },
      } as any,
      {} as any,
      next
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('meetings.view'),
    });
  });

  it('requires explicit grants for any/all permission checks', async () => {
    const anyMiddleware = requireAnyPermission(['payments.view', 'reports.view']);
    const allMiddleware = requireAllPermissions(['payments.view', 'reports.view']);
    const anyNext = jest.fn();
    const allNext = jest.fn();
    const req = {
      permissions: ['invoices.view', 'analytics.view'],
      employee: { role: { name: 'Sales' } },
      user: { userId: 'user-4' },
    } as any;

    await anyMiddleware(req, {} as any, anyNext);
    await allMiddleware(req, {} as any, allNext);

    expect(anyNext.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allNext.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('keeps Form Builder independent from lead-source access', async () => {
    const middleware = requirePermission('forms.view');
    const next = jest.fn();

    await middleware(
      {
        permissions: ['lead-sources.view'],
        employee: { role: { name: 'Sales' } },
        user: { userId: 'user-forms' },
      } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it.each(['leads.view', 'lead-sources.view'])(
    'does not let %s authorize Form submission reads and exports',
    async (legacyPermission) => {
      const next = jest.fn();
      await requirePermission('forms.submissions.view')({
        permissions: [legacyPermission],
        employee: { role: { name: 'Sales' } },
      } as any, {} as any, next);
      expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    },
  );

  it.each(['website_analytics.create', 'website_analytics.update', 'website_analytics.delete'])(
    'does not let analytics.export authorize %s',
    async (permission) => {
      const next = jest.fn();
      await requirePermission(permission)({
        permissions: ['analytics.export'],
        employee: { role: { name: 'Analyst' } },
      } as any, {} as any, next);
      expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    },
  );

  it.each(['forms.submissions.view', 'website_analytics.delete'])(
    'still allows explicit %s permission',
    async (permission) => {
      const next = jest.fn();
      await requirePermission(permission)({
        permissions: [permission],
        employee: { role: { name: 'Analyst' } },
      } as any, {} as any, next);
      expect(next).toHaveBeenCalledWith();
    },
  );

  it('allows system owners through ownership checks when legacy permissions are missing', async () => {
    const getResourceOwnerId = jest.fn();
    const middleware = requireOwnershipOrPermission('employees.update', getResourceOwnerId);
    const next = jest.fn();

    await middleware(
      {
        permissions: [],
        employee: { role: { name: 'Owner', isSystemRole: true } },
        user: { userId: 'owner-user', employeeId: 'owner-employee' },
      } as any,
      {} as any,
      next,
    );

    expect(next).toHaveBeenCalledWith();
    expect(getResourceOwnerId).not.toHaveBeenCalled();
  });

  it('does not grant administrator access to a custom role with a reserved name', async () => {
    const middleware = requirePermission('users.update');
    const next = jest.fn();

    await middleware(
      {
        permissions: [],
        employee: { role: { name: 'Admin', isSystemRole: false } },
        user: { userId: 'user-custom-admin' },
      } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('requires an extra permission only when a protected body field is supplied', async () => {
    const middleware = requirePermissionForBodyFields('leads.assign', ['assignedToId']);
    const allowedNext = jest.fn();
    const deniedNext = jest.fn();

    await middleware(
      { body: { firstName: 'Sam' }, permissions: [] } as any,
      {} as any,
      allowedNext,
    );
    await middleware(
      { body: { assignedToId: 'employee-2' }, permissions: [] } as any,
      {} as any,
      deniedNext,
    );

    expect(allowedNext).toHaveBeenCalledWith();
    expect(deniedNext.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('enforces route-specific conditional permissions for imported assignments', async () => {
    const middleware = requirePermissionWhen(
      'leads.assign',
      (req) => req.body.leads.some((lead: Record<string, unknown>) => 'assignedToId' in lead),
    );
    const next = jest.fn();

    await middleware(
      { body: { leads: [{ firstName: 'Sam', assignedToId: null }] }, permissions: [] } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });
});
