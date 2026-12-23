// NEW-069: /permissions/current also returns the tenant's current plan and modules, so a
// signed-in client picks up modules unlocked after login without signing in again.

const tenantFindUnique = jest.fn();
jest.mock('../../src/config/database', () => ({ prisma: { tenant: { findUnique: tenantFindUnique } } }));

import { PermissionsController } from '../../src/modules/permissions/permissions.controller';
import { getPlanDefinition } from '../../src/modules/auth/signup-access';

const respond = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};
const req = (tenantId?: string): any => ({
  context: tenantId ? { tenantId } : undefined,
  permissions: ['dashboard:view'],
  employee: { id: 'e1', role: { id: 'r1', name: 'Owner', isSystemRole: true } },
});

describe('GET /permissions/current tenant (NEW-069)', () => {
  beforeEach(() => tenantFindUnique.mockReset());

  it('returns the tenant modules read fresh from the database, keeping the old fields', async () => {
    const premium = getPlanDefinition('premium');
    tenantFindUnique.mockResolvedValue({
      id: 't1', name: 'Acme', slug: 'acme', logo: null, onboardingCompleted: true, subscriptionTier: 'enterprise',
      settings: { plan: 'premium', enabledModules: premium.enabledModules, uiFeatures: premium.uiFeatures },
      subscription: { planType: 'ENTERPRISE' },
    });
    const res = respond();
    await new PermissionsController().getCurrent(req('t1'), res, jest.fn());

    const body = res.json.mock.calls[0][0];
    expect(tenantFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 't1' } }));
    expect(body.data.permissions).toEqual(['dashboard:view']);
    expect(body.data.employee).toEqual({ id: 'e1', role: { id: 'r1', name: 'Owner', isSystemRole: true } });
    expect(body.data.tenant).toMatchObject({ id: 't1', plan: 'premium', enabledModules: premium.enabledModules });
  });

  it('answers with tenant null when the lookup fails, so permissions still load', async () => {
    tenantFindUnique.mockRejectedValue(new Error('db down'));
    const res = respond();
    const next = jest.fn();
    await new PermissionsController().getCurrent(req('t1'), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].data).toMatchObject({ tenant: null, permissions: ['dashboard:view'] });
  });
});
