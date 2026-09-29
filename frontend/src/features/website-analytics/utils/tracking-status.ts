import type { WebsiteAnalyticsSite } from "../services/website-analytics-service";

export type WebsiteTrackingState = "paused" | "awaiting" | "recent" | "quiet";

export function getWebsiteTrackingState(
  site: Pick<WebsiteAnalyticsSite, "isActive" | "privacySettings">,
  lastVisit: string | null | undefined,
  now = Date.now(),
): WebsiteTrackingState {
  if (!site.isActive || site.privacySettings?.trackingEnabled === false) return "paused";
  if (!lastVisit) return "awaiting";

  const lastVisitAt = Date.parse(lastVisit);
  if (!Number.isFinite(lastVisitAt)) return "awaiting";
  return now - lastVisitAt <= 7 * 24 * 60 * 60 * 1000 ? "recent" : "quiet";
}
