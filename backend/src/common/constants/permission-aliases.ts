// Kept as a compatibility entry point for callers. Sales CRM permissions are
// independent; historical grants are copied once by the RBAC migration.
export const PERMISSION_ALIASES: Record<string, string[]> = {};

export function expandPermissionAliases(permissionCode: string): string[] {
  return [permissionCode];
}

export function hasPermissionWithAliases(permissions: string[], permissionCode: string): boolean {
  return permissions.includes(permissionCode);
}
