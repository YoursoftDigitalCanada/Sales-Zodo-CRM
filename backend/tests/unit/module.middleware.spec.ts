jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  moduleGuard,
  requireExplicitRoofingModule,
} from '../../src/common/middleware/module.middleware';
import { DEFAULT_ENABLED_MODULES } from '../../src/common/constants/modules.guard';

function runModuleGuard(path: string, enabledModules: string[]) {
  const next = jest.fn();

  moduleGuard(
    {
      originalUrl: `/api/v1${path}`,
      tenant: {
        id: 'tenant-1',
        slug: 'zodo',
        settings: { enabledModules, plan: 'enterprise' },
      },
      context: { tenantId: 'tenant-1', userId: 'user-1' },
      user: { userId: 'user-1' },
    } as any,
    {} as any,
    next,
  );

  return next;
}

function runExplicitRoofingGuard(settings: Record<string, unknown>) {
  const next = jest.fn();
  requireExplicitRoofingModule(
    {
      tenant: { id: 'tenant-1', settings },
      context: { tenantId: 'tenant-1', userId: 'user-1' },
    } as any,
    {} as any,
    next,
  );
  return next;
}

describe('module.middleware', () => {
  it('grants individual Sales finance modules to newly configured tenants', () => {
    expect(DEFAULT_ENABLED_MODULES).toEqual(expect.arrayContaining([
      'finance', 'invoices', 'payments', 'subscriptions', 'pricing-plans', 'bookkeeping', 'reports',
    ]));
  });
  beforeEach(() => {
    delete process.env.PRODUCT_VARIANT;
    delete process.env.PUBLIC_PRODUCT_VARIANT;
    delete process.env.VITE_PUBLIC_PRODUCT_VARIANT;
    delete process.env.ENABLE_LEGACY_ROOFING_WORKFLOWS;
  });

  it('allows invoice routes when the tenant enables the invoices child module', () => {
    const next = runModuleGuard('/invoices?limit=5', ['dashboard', 'invoices', 'payments']);

    expect(next).toHaveBeenCalledWith();
  });

  it('allows proposal routes when the tenant enables the quotes child module', () => {
    const next = runModuleGuard('/proposals?limit=5', ['dashboard', 'quotes', 'invoices']);

    expect(next).toHaveBeenCalledWith();
  });

  it('allows document routes when the tenant enables the legacy documents module slug', () => {
    const next = runModuleGuard('/documents?limit=100', ['dashboard', 'documents']);

    expect(next).toHaveBeenCalledWith();
  });

  it('allows document folder routes when the tenant enables the legacy documents module slug', () => {
    const next = runModuleGuard('/documents/folders?limit=100', ['dashboard', 'documents']);

    expect(next).toHaveBeenCalledWith();
  });

  it('keeps generic crew time routes available in Sales CRM when time tracking is enabled', () => {
    const next = runModuleGuard('/crew/time/entries?range=week', ['dashboard', 'time-tracking']);

    expect(next).toHaveBeenCalledWith();
  });

  it('requires the automation module even when the AI assistant is enabled', () => {
    const next = runModuleGuard('/automation/rules', ['dashboard', 'ai-assistant']);

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('allows automation routes when the automation module is enabled', () => {
    const next = runModuleGuard('/automation/rules', ['dashboard', 'automation']);

    expect(next).toHaveBeenCalledWith();
  });

  it('allows reports only when the tenant has the reports module enabled', () => {
    expect(runModuleGuard('/reports/overview', DEFAULT_ENABLED_MODULES)).toHaveBeenCalledWith();
    expect(runModuleGuard('/reports/overview', ['dashboard', 'analytics']).mock.calls[0]?.[0])
      .toMatchObject({ statusCode: 403 });
  });

  it('keeps notifications available as a core CRM module', () => {
    const next = runModuleGuard('/notifications', []);

    expect(next).toHaveBeenCalledWith();
  });

  it('requires the invoice child module even when finance is enabled', () => {
    const next = runModuleGuard('/invoices?limit=5', ['dashboard', 'leads']);
    const error = next.mock.calls[0]?.[0];

    expect(error).toMatchObject({
      statusCode: 403,
      message: expect.stringContaining('invoices'),
    });
    expect(runModuleGuard('/invoices?limit=5', ['dashboard', 'finance']).mock.calls[0]?.[0])
      .toMatchObject({ statusCode: 403, message: expect.stringContaining('invoices') });
  });

  it('blocks stale roof-estimator access in Sales CRM deployments even if the tenant setting still exists', () => {
    const next = runModuleGuard('/roof-estimator', ['dashboard', 'roof-estimator']);
    const error = next.mock.calls[0]?.[0];

    expect(error).toMatchObject({
      statusCode: 403,
      code: 'MODULE_DISABLED',
      message: expect.stringContaining('deployment'),
    });
  });

  it('allows roof-estimator only for explicit roofing deployments with the tenant module enabled', () => {
    process.env.PRODUCT_VARIANT = 'roofing';
    const next = runModuleGuard('/roof-estimator', ['dashboard', 'roof-estimator']);

    expect(next).toHaveBeenCalledWith();
  });

  it('fails closed when optional-module settings are missing', () => {
    const next = jest.fn();
    moduleGuard(
      {
        originalUrl: '/api/v1/leads',
        tenant: { id: 'tenant-1', slug: 'zodo', settings: {} },
        context: { tenantId: 'tenant-1', userId: 'user-1' },
        user: { userId: 'user-1' },
      } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('fails closed when enabledModules is malformed', () => {
    const next = jest.fn();
    moduleGuard(
      {
        originalUrl: '/api/v1/leads',
        tenant: { id: 'tenant-1', slug: 'zodo', settings: { enabledModules: ['leads', 42] } },
        context: { tenantId: 'tenant-1', userId: 'user-1' },
        user: { userId: 'user-1' },
      } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('keeps core routes available without optional-module settings', () => {
    const next = jest.fn();
    moduleGuard(
      {
        originalUrl: '/api/v1/settings',
        tenant: { id: 'tenant-1', slug: 'zodo', settings: {} },
        context: { tenantId: 'tenant-1', userId: 'user-1' },
        user: { userId: 'user-1' },
      } as any,
      {} as any,
      next,
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('fails closed for unmapped protected route prefixes', () => {
    const next = runModuleGuard('/not-classified', ['leads']);

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('fails closed when loaded tenant and trusted context do not match', () => {
    const next = jest.fn();
    moduleGuard(
      {
        originalUrl: '/api/v1/leads',
        tenant: { id: 'tenant-2', slug: 'other', settings: { enabledModules: ['leads'] } },
        context: { tenantId: 'tenant-1', userId: 'user-1' },
        user: { userId: 'user-1' },
      } as any,
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('requires the explicit roofing module instead of the legacy boolean flag', () => {
    process.env.PRODUCT_VARIANT = 'roofing';
    const blocked = runExplicitRoofingGuard({ legacyRoofingAutomationEnabled: true, enabledModules: ['leads'] });
    const allowed = runExplicitRoofingGuard({ enabledModules: ['leads', 'roofing-automation'] });

    expect(blocked.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
    expect(allowed).toHaveBeenCalledWith();
  });
});
