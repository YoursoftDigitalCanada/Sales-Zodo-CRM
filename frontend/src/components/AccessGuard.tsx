import type { FeatureId } from "@/lib/enabled-features";
import { getEnabledFeatures, subscribeEnabledFeatures } from "@/lib/enabled-features";
import {
  canAccessPermission,
  canPerformAction,
  getDefaultAuthorizedRoute,
  getRoutePermissionCodes,
  hasTenantAccessForPermissionCode,
  hasTenantAccessForPermissionModule,
  subscribeToPermissionChanges,
} from "@/lib/access-control";
import type { PermissionAction } from "@/lib/access-control";
import { getStoredTenant } from "@/features/auth/lib/auth-storage";
import { hasTenantModuleAccess } from "@/lib/tenant-module-access";
import { useEffect, useReducer, type PropsWithChildren } from "react";
import { useLocation } from "react-router-dom";
import { BlockedRouteRedirect } from "@/components/BlockedRouteRedirect";

export function AccessGuard({
  featureId,
  permission,
  anyOf,
  permissionModule,
  tenantModules,
  action = "view",
  fallbackTo,
  children,
}: PropsWithChildren<{
  featureId?: FeatureId | FeatureId[];
  permission?: string;
  anyOf?: string[];
  permissionModule?: string;
  tenantModules?: readonly string[];
  action?: PermissionAction;
  fallbackTo?: string;
}>) {
  const location = useLocation();
  // Re-check when the stored access changes (for example the workspace lost a module after a
  // plan downgrade, NEW-069), so an open page is blocked without waiting for a navigation.
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const offPermissions = subscribeToPermissionChanges(recheck);
    const offFeatures = subscribeEnabledFeatures(recheck);
    return () => {
      offPermissions();
      offFeatures();
    };
  }, []);
  const enabled = new Set(getEnabledFeatures());
  const requiredFeatures = featureId ? (Array.isArray(featureId) ? featureId : [featureId]) : [];

  const hasFeatureAccess = requiredFeatures.length === 0
    || requiredFeatures.some((feature) => enabled.has(feature));
  const enabledModules = getStoredTenant()?.enabledModules;
  const hasTenantAccess = hasTenantModuleAccess(tenantModules, enabledModules);
  const routePermissionCodes = getRoutePermissionCodes(location.pathname);
  const canAccessCode = (code: string) =>
    canAccessPermission(code) && hasTenantAccessForPermissionCode(code, enabledModules);

  const hasPermissionAccess = routePermissionCodes
    ? routePermissionCodes.some(canAccessCode)
    : permission
    ? canAccessCode(permission)
    : anyOf && anyOf.length > 0
      ? anyOf.some(canAccessCode)
      : permissionModule
        ? canPerformAction(permissionModule, action)
          && hasTenantAccessForPermissionModule(permissionModule, enabledModules)
        : true;

  if (!hasFeatureAccess || !hasPermissionAccess || !hasTenantAccess) {
    const nextFallback = fallbackTo || getDefaultAuthorizedRoute();
    return <BlockedRouteRedirect to={nextFallback} reason={!hasFeatureAccess || !hasTenantAccess ? "feature" : "permission"} />;
  }

  return children;
}
