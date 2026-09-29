// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultAuthorizedRoute, hasAnyPermissionCode, hasPermissionCode } from './access-control';

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('hasAnyPermissionCode', () => {
  it('does not let an undefined optional entry bypass a real permission requirement', () => {
    expect(hasAnyPermissionCode([undefined, 'roles.view'], [], false)).toBe(false);
    expect(hasAnyPermissionCode([undefined, 'roles.view'], ['roles.view'], false)).toBe(true);
  });

  it('allows a list with no concrete permission requirements', () => {
    expect(hasAnyPermissionCode([], [], false)).toBe(true);
    expect(hasAnyPermissionCode([undefined], [], false)).toBe(true);
  });
});

describe('granular page access', () => {
  it('does not let another module grant a code through a legacy alias', () => {
    expect(hasPermissionCode('calls.view', ['tasks.view'], false)).toBe(false);
    expect(hasPermissionCode('forms.view', ['leads.view'], false)).toBe(false);
    expect(hasPermissionCode('payments.view', ['invoices.view'], false)).toBe(false);
    expect(hasPermissionCode('forms.view', ['forms.view'], false)).toBe(true);
  });

  it.each([
    { permission: 'roles.view', module: 'team', route: '/roles' },
    { permission: 'forms.view', module: 'leads', route: '/leads/sources/forms' },
    { permission: 'task_pipeline.view', module: 'tasks', route: '/pipeline' },
    { permission: 'payments.view', module: 'payments', route: '/payments' },
  ])('chooses an authorized fallback for $permission', ({ permission, module, route }) => {
    localStorage.setItem('permissions', JSON.stringify([permission]));
    localStorage.setItem('tenant', JSON.stringify({ enabledModules: [module] }));
    expect(getDefaultAuthorizedRoute()).toBe(route);
  });

  it('does not choose a route whose tenant module is disabled', () => {
    localStorage.setItem('permissions', JSON.stringify(['forms.view']));
    localStorage.setItem('tenant', JSON.stringify({ enabledModules: [] }));
    expect(getDefaultAuthorizedRoute()).toBe('/login');
  });
});
