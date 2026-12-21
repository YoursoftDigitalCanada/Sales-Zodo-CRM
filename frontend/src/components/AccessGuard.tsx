import type { FeatureId } from "@/lib/enabled-features";
import { getEnabledFeatures } from "@/lib/enabled-features";
import {
  canAccessPermission,
  canPerformAction,
  getDefaultAuthorizedRoute,
  getRoutePermissionCodes,
  hasTenantAccessForPermissionCode,
  hasTenantAccessForPermissionModule,
} from "@/lib/access-control";
import type { PermissionAction } from "@/lib/access-control";
import { getStoredTenant } from "@/features/auth/lib/auth-storage";
import { hasTenantModuleAccess } from "@/lib/tenant-module-access";
import type { PropsWithChildren } from "react";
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
