const tenantsServiceMock = {
  getMany: jest.fn(),
  getById: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  updateBusinessType: jest.fn(),
  getOnboarding: jest.fn(),
  completeOnboarding: jest.fn(),
};

const sendSuccess = jest.fn();
const sendNoContent = jest.fn();

jest.mock('../../src/modules/tenants/tenants.service', () => ({
  tenantsService: tenantsServiceMock,
}));

jest.mock('../../src/common/utils/responseFormatter', () => ({
  sendSuccess,
  sendNoContent,
}));

import { tenantsController } from '../../src/modules/tenants/tenants.controller';

function request(overrides: Record<string, unknown> = {}) {
  return {
    context: { tenantId: 'tenant-1', userId: 'user-1' },
    params: {},
    query: {},
    body: {},
    ...overrides,
  } as any;
}

describe('ordinary tenant authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    tenantsServiceMock.getMany.mockResolvedValue({ data: [], meta: { total: 0 } });
    tenantsServiceMock.getById.mockResolvedValue({ id: 'tenant-1' });
    tenantsServiceMock.update.mockResolvedValue({ id: 'tenant-1' });
    tenantsServiceMock.delete.mockResolvedValue(undefined);
    tenantsServiceMock.getOnboarding.mockResolvedValue({});
    tenantsServiceMock.completeOnboarding.mockResolvedValue({});
  });

  it('scopes tenant listings to the trusted request context', async () => {
    const next = jest.fn();
    await tenantsController.getMany(request({ query: { page: 1 } }), {} as any, next);

    expect(tenantsServiceMock.getMany).toHaveBeenCalledWith('tenant-1', { page: 1 });
    expect(next).not.toHaveBeenCalled();
  });

  it('does not honor another tenant id in an ordinary detail route', async () => {
    const next = jest.fn();
    await tenantsController.getById(request({ params: { id: 'tenant-2' } }), {} as any, next);

    expect(tenantsServiceMock.getById).not.toHaveBeenCalled();
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 404 });
  });

  it('uses the context tenant for ordinary updates and deletes', async () => {
    const next = jest.fn();
    const req = request({ params: { id: 'tenant-1' }, body: { name: 'Updated' } });

    await tenantsController.update(req, {} as any, next);
    await tenantsController.delete(req, {} as any, next);

    expect(tenantsServiceMock.update).toHaveBeenCalledWith('tenant-1', { name: 'Updated' });
    expect(tenantsServiceMock.delete).toHaveBeenCalledWith('tenant-1');
    expect(next).not.toHaveBeenCalled();
  });

  it('uses req.context rather than a conflicting JWT field for onboarding', async () => {
    const next = jest.fn();
    const req = request({ user: { tenantId: 'tenant-2' }, body: { modules: ['crm'] } });

    await tenantsController.getOnboarding(req, {} as any, next);
    await tenantsController.completeOnboarding(req, {} as any, next);

    expect(tenantsServiceMock.getOnboarding).toHaveBeenCalledWith('tenant-1');
    expect(tenantsServiceMock.completeOnboarding).toHaveBeenCalledWith('tenant-1', { modules: ['crm'] });
    expect(next).not.toHaveBeenCalled();
  });
});
