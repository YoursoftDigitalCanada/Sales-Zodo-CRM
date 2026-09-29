// Keep the public helper while enforcing the same exact grants as the API.
export const PERMISSION_ALIASES: Record<string, string[]> = {};

export function expandPermissionAliases(permissionCode: string): string[] {
  return [permissionCode];
}

export function hasPermissionWithAliases(permissions: string[], permissionCode: string): boolean {
  return permissions.includes(permissionCode);
}
