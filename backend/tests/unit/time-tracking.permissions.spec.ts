import { PERMISSION_DEFINITIONS, PERMISSIONS } from '../../src/common/constants/permissions';
import { ROLE_DEFINITIONS, SYSTEM_ROLES } from '../../src/common/constants/roles';

describe('time tracking permission catalog', () => {
  it('publishes view, create, update, and delete permissions', () => {
    const codes = new Set(PERMISSION_DEFINITIONS.map((definition) => definition.code));
    expect(codes.has(PERMISSIONS.TIME_TRACKING_VIEW)).toBe(true);
    expect(codes.has(PERMISSIONS.TIME_TRACKING_CREATE)).toBe(true);
    expect(codes.has(PERMISSIONS.TIME_TRACKING_UPDATE)).toBe(true);
    expect(codes.has(PERMISSIONS.TIME_TRACKING_DELETE)).toBe(true);
  });

  it('lets employees manage their entries without granting delete by default', () => {
    const employee = ROLE_DEFINITIONS.find((role) => role.name === SYSTEM_ROLES.EMPLOYEE);
    expect(employee?.permissions).toEqual(expect.arrayContaining([
      PERMISSIONS.TIME_TRACKING_VIEW,
      PERMISSIONS.TIME_TRACKING_CREATE,
      PERMISSIONS.TIME_TRACKING_UPDATE,
    ]));
    expect(employee?.permissions).not.toContain(PERMISSIONS.TIME_TRACKING_DELETE);
  });
});
