import { describe, expect, it } from "vitest";
import { getWebsiteAnalyticsActionDateRange } from "./action-date-range";

describe("getWebsiteAnalyticsActionDateRange", () => {
  it("uses valid bounds for all-time analysis", () => {
    expect(getWebsiteAnalyticsActionDateRange("", "", new Date("2026-09-29T12:00:00.000Z"))).toEqual({
      dateFrom: "1970-01-01T00:00:00.000Z",
      dateTo: "2026-09-29T12:00:00.000Z",
    });
  });

  it("uses the selected local dates as inclusive bounds", () => {
    const range = getWebsiteAnalyticsActionDateRange("2026-09-01", "2026-09-07");
    expect(range.dateFrom).toBe(new Date("2026-09-01T00:00:00").toISOString());
    expect(range.dateTo).toBe(new Date("2026-09-07T23:59:59").toISOString());
  });
});
