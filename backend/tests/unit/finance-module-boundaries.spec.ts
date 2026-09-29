jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { moduleGuard } from '../../src/common/middleware/module.middleware';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';

describe('independent finance module gates', () => {
  function check(path: string, enabledModules: string[], contextTenantId = TENANT_ID) {
    const req = {
      originalUrl: `/api/v1/${path}`,
      tenant: { id: TENANT_ID, settings: { enabledModules } },
      context: { tenantId: contextTenantId },
    } as any;
    const next = jest.fn();
    moduleGuard(req, {} as any, next);
    return next;
  }

  it.each(['invoices', 'bookkeeping', 'v1/bookkeeping'])('does not let finance open %s', (path) => {
    expect(check(path, ['finance']).mock.calls[0][0]).toMatchObject({
      code: 'MODULE_DISABLED',
      statusCode: 403,
    });
  });

  it('allows each child module independently', () => {
    expect(check('invoices', ['invoices'])).toHaveBeenCalledWith();
    expect(check('bookkeeping', ['bookkeeping'])).toHaveBeenCalledWith();
    expect(check('invoices', ['bookkeeping']).mock.calls[0][0]).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it('rejects a cross-tenant context even with the child grant', () => {
    expect(check('invoices', ['invoices'], 'another-tenant').mock.calls[0][0]).toMatchObject({
      code: 'MODULE_DISABLED',
    });
  });

  it('does not expose the legacy estimate wallet as a finance resource', () => {
    expect(check('wallet', ['finance']).mock.calls[0][0]).toMatchObject({
      code: 'MODULE_DISABLED',
    });
  });
});
