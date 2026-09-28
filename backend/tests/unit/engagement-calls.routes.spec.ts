jest.mock('../../src/modules/engagement/engagement.controller', () => ({
  engagementController: {
    listTemplates: jest.fn(),
    createTemplate: jest.fn(),
    updateTemplate: jest.fn(),
    listSequences: jest.fn(),
    createSequence: jest.fn(),
    updateSequence: jest.fn(),
    startSequence: jest.fn(),
    stopSequence: jest.fn(),
    listCalls: jest.fn(),
    logCall: jest.fn(),
    updateCall: jest.fn(),
    deleteCall: jest.fn(),
    scheduleMeeting: jest.fn(),
    completeMeeting: jest.fn(),
    logNote: jest.fn(),
  },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn((_req, _res, next) => next()),
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

import router from '../../src/modules/engagement/engagement.routes';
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

describe('engagement call route permission surface', () => {
  it.each([
    ['get', '/calls', PERMISSIONS.CALLS_VIEW],
    ['post', '/calls', PERMISSIONS.CALLS_CREATE],
    ['put', '/calls/:id', PERMISSIONS.CALLS_UPDATE],
    ['delete', '/calls/:id', PERMISSIONS.CALLS_DELETE],
  ])('requires the exact call permission for %s %s', async (method, path, permission) => {
    const guard = route(method, path).stack[0].handle;
    const denied = jest.fn();
    const allowed = jest.fn();

    await guard(request([]), {}, denied);
    await guard(request([permission]), {}, allowed);

    expect(denied.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allowed).toHaveBeenCalledWith();
  });
});
