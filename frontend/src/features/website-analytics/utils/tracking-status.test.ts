import { describe, expect, it } from "vitest";
import { getWebsiteTrackingState } from "./tracking-status";

const now = Date.parse("2026-09-29T12:00:00.000Z");
const activeSite = { isActive: true, privacySettings: { trackingEnabled: true } };

describe("getWebsiteTrackingState", () => {
  it("identifies disabled tracking before considering historic visits", () => {
    expect(getWebsiteTrackingState({ ...activeSite, isActive: false }, new Date(now).toISOString(), now)).toBe("paused");
    expect(getWebsiteTrackingState({ ...activeSite, privacySettings: { trackingEnabled: false } }, new Date(now).toISOString(), now)).toBe("paused");
  });

  it("distinguishes first visit, recent visits, and old visits", () => {
    expect(getWebsiteTrackingState(activeSite, null, now)).toBe("awaiting");
    expect(getWebsiteTrackingState(activeSite, new Date(now - 60_000).toISOString(), now)).toBe("recent");
    expect(getWebsiteTrackingState(activeSite, new Date(now - 8 * 86_400_000).toISOString(), now)).toBe("quiet");
  });
});
