const loadEmployeeMock = jest.fn();

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  loadEmployee: loadEmployeeMock,
}));

jest.mock('../../src/modules/crew/crew.service', () => ({
  crewService: {},
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import router, {
  isGenericCrewRoute,
  requireCrewRouteModule,
} from '../../src/modules/crew/crew.routes';

describe('crew route permissions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.PRODUCT_VARIANT;
    delete process.env.PUBLIC_PRODUCT_VARIANT;
    delete process.env.VITE_PUBLIC_PRODUCT_VARIANT;
    delete process.env.ENABLE_LEGACY_ROOFING_WORKFLOWS;
  });

  it('loads the verified employee before crew handlers', () => {
    const firstLayer = (router as any).stack[0];
    expect(firstLayer.handle).toBe(loadEmployeeMock);
  });

  it('places an authorization middleware in front of every crew handler', () => {
    const routeLayers = (router as any).stack.filter((layer: any) => layer.route);

    expect(routeLayers.length).toBeGreaterThan(0);
    for (const layer of routeLayers) {
      expect(layer.route.stack.length).toBeGreaterThanOrEqual(2);
    }
  });

  it.each([
    '/time/entries',
    '/time/projects',
    '/time/clock-in',
    '/leave/requests',
    '/leave/request',
    '/profile',
    '/stats/personal',
    '/availability',
  ])('keeps generic employee route %s available without roofing', (path) => {
    expect(isGenericCrewRoute(path)).toBe(true);
    const next = jest.fn();

    requireCrewRouteModule({
      path,
      tenant: { id: 'tenant-sales', settings: { enabledModules: ['team', 'time-tracking'] } },
      context: { tenantId: 'tenant-sales' },
    } as any, {} as any, next);

    expect(next).toHaveBeenCalledWith();
  });

  it('does not let team access substitute for time-tracking access', () => {
    const next = jest.fn();
    requireCrewRouteModule({
      path: '/time/entries',
      tenant: { id: 'tenant-sales', settings: { enabledModules: ['team'] } },
      context: { tenantId: 'tenant-sales' },
    } as any, {} as any, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it.each([
    '/jobs',
    '/jobs/project-1/photos',
    '/checklists',
    '/equipment',
    '/materials/requests',
    '/safety/incidents',
    '/schedule',
    '/profile-job-site',
    '/availability-roofing',
  ])('requires explicit roofing access for crew route %s', (path) => {
    expect(isGenericCrewRoute(path)).toBe(false);
    const next = jest.fn();

    requireCrewRouteModule({
      path,
      tenant: { id: 'tenant-sales', settings: { enabledModules: ['team', 'time-tracking'] } },
      context: { tenantId: 'tenant-sales', userId: 'user-1' },
    } as any, {} as any, next);

    expect(next.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 403,
      code: 'MODULE_DISABLED',
    });
  });

  it('allows job-site crew routes only when deployment and tenant enable roofing', () => {
    process.env.PRODUCT_VARIANT = 'roofing';
    const next = jest.fn();

    requireCrewRouteModule({
      path: '/jobs',
      tenant: { id: 'tenant-roof', settings: { enabledModules: ['roofing-automation'] } },
      context: { tenantId: 'tenant-roof', userId: 'user-1' },
    } as any, {} as any, next);

    expect(next).toHaveBeenCalledWith();
  });
});
