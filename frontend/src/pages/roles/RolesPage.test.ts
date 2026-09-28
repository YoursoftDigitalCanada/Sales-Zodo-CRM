import { describe, expect, it } from 'vitest';
import { isPermissionModuleVisible } from './permission-module-visibility';

describe('Sales CRM permission matrix visibility', () => {
  it.each([
    'leads',
    'forms',
    'projects',
    'payments',
    'bookkeeping',
    'roles',
    'audit',
  ])('shows the active Sales CRM module %s', (moduleName) => {
    expect(isPermissionModuleVisible(moduleName, false)).toBe(true);
  });

  it.each([
    'roof-estimator',
    'expenses',
    'bookings',
    'products',
    'categories',
    'orders',
    'applications',
  ])('hides inactive or legacy module %s from Sales CRM roles', (moduleName) => {
    expect(isPermissionModuleVisible(moduleName, false)).toBe(false);
  });

  it('retains the legacy catalog for an explicitly roofing-enabled deployment', () => {
    expect(isPermissionModuleVisible('roof-estimator', true)).toBe(true);
  });
});
