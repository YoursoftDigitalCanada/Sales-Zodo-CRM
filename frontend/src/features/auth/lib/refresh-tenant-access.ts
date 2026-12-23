import {
  APP_FEATURE_IDS,
  getFeatureAccessFromTenant,
  normalizeEnabledFeatures,
  setAvailableFeatures,
  setEnabledFeatures,
} from "@/lib/enabled-features";
import { getStoredTenant, updateStoredAccessContext } from "./auth-storage";

const ACCESS_KEYS = ["plan", "availableModules", "enabledModules", "availableFeatures", "enabledFeatures"] as const;

/**
 * Store the tenant that /permissions/current returned (NEW-069), so modules unlocked after
 * sign-in (for example once a plan payment is confirmed) reach the sidebar and route guards
 * on the next access sync or reload, without signing in again. Fields the server did not send
 * keep their stored value. The feature lists are rebuilt the way sign-in builds them, only
 * when the tenant's access actually changed.
 */
export function applyFreshTenantAccess(fresh: unknown): boolean {
  if (!fresh || typeof fresh !== "object" || Array.isArray(fresh)) return false;
  const stored = (getStoredTenant() ?? {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...stored, ...(fresh as Record<string, unknown>) };
  const accessChanged = ACCESS_KEYS.some((key) => JSON.stringify(stored[key]) !== JSON.stringify(merged[key]));

  updateStoredAccessContext({ tenant: merged });

  if (accessChanged) {
    const availableFeatures = getFeatureAccessFromTenant(merged) ?? [...APP_FEATURE_IDS];
    const enabledFeatures = normalizeEnabledFeatures(merged.enabledFeatures);
    setAvailableFeatures(availableFeatures);
    setEnabledFeatures(enabledFeatures.length > 0 ? enabledFeatures : availableFeatures);
  }
  return accessChanged;
}
