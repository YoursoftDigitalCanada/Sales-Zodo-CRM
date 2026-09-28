import { describe, expect, it } from 'vitest';
import { hasAnyPermissionCode } from './access-control';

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
