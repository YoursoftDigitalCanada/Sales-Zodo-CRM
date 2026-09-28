import { describe, expect, it } from 'vitest';
import { hasTenantModuleAccess } from './tenant-module-access';

describe('hasTenantModuleAccess', () => {
  it('matches the backend any-of module gate', () => {
    expect(hasTenantModuleAccess(['finance', 'invoices'], ['finance'])).toBe(true);
    expect(hasTenantModuleAccess(['reports'], ['analytics'])).toBe(false);
  });

  it('fails closed when the tenant module context is missing', () => {
    expect(hasTenantModuleAccess(['reports'], undefined)).toBe(false);
    expect(hasTenantModuleAccess(['reports'], 'reports')).toBe(false);
    expect(hasTenantModuleAccess(undefined, undefined)).toBe(true);
  });
});
