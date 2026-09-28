jest.mock('../../src/modules/tasks/tasks.controller', () => ({
  tasksController: {
    create: jest.fn(),
    getMany: jest.fn(),
    getKanban: jest.fn(),
    getStatistics: jest.fn(),
    getById: jest.fn(),
    update: jest.fn(),
    updateStatus: jest.fn(),
    assign: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn((_req, _res, next) => next()),
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

jest.mock('../../src/common/middleware/data-access.middleware', () => ({
  loadDataAccess: jest.fn((_req, _res, next) => next()),
}));

jest.mock('../../src/common/middleware/entity-access.middleware', () => ({
  requireAccessibleTask: jest.fn(() => jest.fn((_req, _res, next) => next())),
}));

import router from '../../src/modules/tasks/tasks.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

type HttpMethod = 'get' | 'post' | 'put' | 'delete';

function route(method: HttpMethod, path: string) {
  const layer = (router as any).stack.find((candidate: any) => (
    candidate.route?.path === path && candidate.route?.methods?.[method]
  ));

  if (!layer?.route) {
    throw new Error(`Missing ${method.toUpperCase()} ${path} route`);
  }

  return layer.route;
}

function request(permissions: string[]) {
  return {
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    user: { userId: 'user-1' },
  } as any;
}

const pipelineRoutes: Array<{
  method: HttpMethod;
  path: string;
  pipelinePermission: string;
  genericPermission: string;
}> = [
  {
    method: 'get',
    path: '/kanban',
    pipelinePermission: PERMISSIONS.TASK_PIPELINE_VIEW,
    genericPermission: PERMISSIONS.TASKS_VIEW,
  },
  {
    method: 'post',
    path: '/kanban',
    pipelinePermission: PERMISSIONS.TASK_PIPELINE_CREATE,
    genericPermission: PERMISSIONS.TASKS_CREATE,
  },
  {
    method: 'put',
    path: '/kanban/:id',
    pipelinePermission: PERMISSIONS.TASK_PIPELINE_UPDATE,
    genericPermission: PERMISSIONS.TASKS_UPDATE,
  },
  {
    method: 'delete',
    path: '/kanban/:id',
    pipelinePermission: PERMISSIONS.TASK_PIPELINE_DELETE,
    genericPermission: PERMISSIONS.TASKS_DELETE,
  },
];

describe('task pipeline route permission surface', () => {
  it.each(pipelineRoutes)(
    'allows $pipelinePermission on $method $path',
    async ({ method, path, pipelinePermission }) => {
      const guard = route(method, path).stack[0].handle;
      const next = jest.fn();

      await guard(request([pipelinePermission]), {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith();
    },
  );

  it.each(pipelineRoutes)(
    'does not let $genericPermission authorize $method $path',
    async ({ method, path, genericPermission, pipelinePermission }) => {
      const guard = route(method, path).stack[0].handle;
      const next = jest.fn();

      await guard(request([genericPermission]), {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        statusCode: 403,
        message: expect.stringContaining(pipelinePermission),
      }));
    },
  );

  it.each([
    {
      method: 'post' as const,
      path: '/kanban',
      pipelinePermission: PERMISSIONS.TASK_PIPELINE_CREATE,
    },
    {
      method: 'put' as const,
      path: '/kanban/:id',
      pipelinePermission: PERMISSIONS.TASK_PIPELINE_UPDATE,
    },
  ])(
    'requires tasks.assign when $method $path supplies assignedToId',
    async ({ method, path, pipelinePermission }) => {
      const assignmentGuard = route(method, path).stack[1].handle;
      const next = jest.fn();
      const req = request([pipelinePermission]);
      req.body = { assignedToId: '11111111-1111-4111-8111-111111111111' };

      await assignmentGuard(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        statusCode: 403,
        message: expect.stringContaining(PERMISSIONS.TASKS_ASSIGN),
      }));
    },
  );

  it.each([
    {
      method: 'post' as const,
      path: '/kanban',
      pipelinePermission: PERMISSIONS.TASK_PIPELINE_CREATE,
    },
    {
      method: 'put' as const,
      path: '/kanban/:id',
      pipelinePermission: PERMISSIONS.TASK_PIPELINE_UPDATE,
    },
  ])(
    'allows assignedToId on $method $path when tasks.assign is granted',
    async ({ method, path, pipelinePermission }) => {
      const assignmentGuard = route(method, path).stack[1].handle;
      const next = jest.fn();
      const req = request([pipelinePermission, PERMISSIONS.TASKS_ASSIGN]);
      req.body = { assignedToId: '11111111-1111-4111-8111-111111111111' };

      await assignmentGuard(req, {}, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith();
    },
  );

  it('registers every task pipeline route before the generic task id routes', () => {
    const routeLayers = (router as any).stack.filter((layer: any) => layer.route);
    const indexOf = (method: HttpMethod, path: string) => routeLayers.findIndex((layer: any) => (
      layer.route.path === path && layer.route.methods?.[method]
    ));

    expect(indexOf('get', '/kanban')).toBeLessThan(indexOf('get', '/:id'));
    expect(indexOf('put', '/kanban/:id')).toBeLessThan(indexOf('put', '/:id'));
    expect(indexOf('delete', '/kanban/:id')).toBeLessThan(indexOf('delete', '/:id'));
  });
});
