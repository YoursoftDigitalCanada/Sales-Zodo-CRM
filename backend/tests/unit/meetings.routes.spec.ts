jest.mock('../../src/modules/meetings/meetings.controller', () => ({
  meetingsController: {
    getMany: jest.fn(),
    create: jest.fn(),
    getById: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn((_req, _res, next) => next()),
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

import router from '../../src/modules/meetings/meetings.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

function route(method: string, path: string) {
  return (router as any).stack.find((layer: any) => (
    layer.route?.path === path && layer.route?.methods?.[method]
  )).route;
}

function request(permissions: string[]) {
  return {
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    user: { userId: 'user-1' },
  } as any;
}

describe('meetings route permission surface', () => {
  it.each([
    ['get', '/', PERMISSIONS.MEETINGS_VIEW],
    ['post', '/', PERMISSIONS.MEETINGS_CREATE],
    ['get', '/:id', PERMISSIONS.MEETINGS_VIEW],
    ['put', '/:id', PERMISSIONS.MEETINGS_UPDATE],
    ['delete', '/:id', PERMISSIONS.MEETINGS_DELETE],
  ])('requires the exact meeting permission for %s %s', async (method, path, permission) => {
    const guard = route(method, path).stack[0].handle;
    const denied = jest.fn();
    const allowed = jest.fn();

    await guard(request([PERMISSIONS.CALENDAR_VIEW, PERMISSIONS.CALENDAR_CREATE, PERMISSIONS.CALENDAR_UPDATE, PERMISSIONS.CALENDAR_DELETE]), {}, denied);
    await guard(request([permission]), {}, allowed);

    expect(denied.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allowed).toHaveBeenCalledWith();
  });
});
