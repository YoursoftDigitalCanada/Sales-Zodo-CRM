export function hasTenantModuleAccess(
  requiredModules: readonly string[] | undefined,
  enabledModules: unknown,
): boolean {
  if (!requiredModules?.length) return true;
  if (!Array.isArray(enabledModules)) return false;
  return requiredModules.some((module) => enabledModules.includes(module));
}
