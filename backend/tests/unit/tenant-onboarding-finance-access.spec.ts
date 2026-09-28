import { FINANCE_MODULE_SLUGS, getFullAccessDefinition, getPlanDefinition } from '../../src/modules/auth/signup-access';
import { resolveTenantOnboardingAccess } from '../../src/modules/tenants/tenant-onboarding.config';

describe('Finance module access during tenant onboarding', () => {
  it.each(['basic', 'standard', 'premium'] as const)('%s grants finance child modules when selected', (plan) => {
    const planModules = getPlanDefinition(plan).enabledModules;
    const tenantModules = resolveTenantOnboardingAccess(plan, ['finance']).enabledModules;

    for (const moduleSlug of FINANCE_MODULE_SLUGS) {
      expect(planModules).toContain(moduleSlug);
      expect(tenantModules).toContain(moduleSlug);
    }
  });

  it('does not grant finance child modules when the finance group is not selected', () => {
    const modules = resolveTenantOnboardingAccess('basic', ['leads']).enabledModules;

    for (const moduleSlug of FINANCE_MODULE_SLUGS) {
      expect(modules).not.toContain(moduleSlug);
    }
  });

  it('includes finance children in legacy full-access definitions', () => {
    const modules = getFullAccessDefinition().enabledModules;

    for (const moduleSlug of FINANCE_MODULE_SLUGS) {
      expect(modules).toContain(moduleSlug);
    }
  });
});
