jest.mock('../../src/modules/timeline/timeline.controller', () => ({
  timelineController: { getEntityTimeline: jest.fn(), getRelatedTimeline: jest.fn() },
}));
jest.mock('../../src/common/middleware/auth.middleware', () => ({
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  requireEntityTimelineModules,
  requireRelatedTimelineModules,
} from '../../src/modules/timeline/timeline.routes';

function request(entityType: string, enabledModules: unknown, contextTenantId = 'tenant-1') {
  return {
    params: { entityType, entityId: 'entity-1' },
    tenant: { id: 'tenant-1', settings: { enabledModules } },
    context: { tenantId: contextTenantId },
  } as any;
}

describe('timeline entity-module gates', () => {
  it('blocks invoice history when only broad finance is enabled', () => {
    const next = jest.fn();
    requireEntityTimelineModules(request('Invoice', ['finance', 'leads']), {} as any, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('allows invoice history only with its explicit module', () => {
    const next = jest.fn();
    requireEntityTimelineModules(request('Invoice', ['invoices']), {} as any, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('requires every module whose records appear in a related client timeline', () => {
    const blocked = jest.fn();
    requireRelatedTimelineModules(request('Client', ['clients', 'leads', 'projects', 'finance']), {} as any, blocked);
    expect(blocked.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });

    const allowed = jest.fn();
    requireRelatedTimelineModules(request('Client', ['clients', 'leads', 'projects', 'invoices']), {} as any, allowed);
    expect(allowed).toHaveBeenCalledWith();
  });

  it('requires clients for a lead timeline that includes its converted client', () => {
    const next = jest.fn();
    requireRelatedTimelineModules(request('Lead', ['leads']), {} as any, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('fails closed on mismatched tenant context or malformed module settings', () => {
    const mismatch = jest.fn();
    requireEntityTimelineModules(request('Lead', ['leads'], 'tenant-2'), {} as any, mismatch);
    expect(mismatch.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });

    const malformed = jest.fn();
    requireEntityTimelineModules(request('Lead', ['leads', 42]), {} as any, malformed);
    expect(malformed.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });
});
