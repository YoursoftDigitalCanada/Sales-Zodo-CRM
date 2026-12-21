import type { FeatureId } from "@/lib/enabled-features";
import { getEnabledFeatures } from "@/lib/enabled-features";
import { getDefaultAuthorizedRoute } from "@/lib/access-control";
import type { PropsWithChildren } from "react";
import { BlockedRouteRedirect } from "@/components/BlockedRouteRedirect";

export function FeatureGuard({
  featureId,
  fallbackTo,
  children,
}: PropsWithChildren<{
  featureId: FeatureId | FeatureId[];
  fallbackTo?: string;
}>) {
  const enabled = getEnabledFeatures();
  const enabledSet = new Set(enabled);
  const required = Array.isArray(featureId) ? featureId : [featureId];

  const allowed = required.some((f) => enabledSet.has(f));
  if (!allowed) {
    const nextFallback = fallbackTo || getDefaultAuthorizedRoute();
    return <BlockedRouteRedirect to={nextFallback} reason="feature" />;
  }

  return children;
}
