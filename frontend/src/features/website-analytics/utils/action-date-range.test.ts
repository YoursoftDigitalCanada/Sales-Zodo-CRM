import { describe, expect, it } from "vitest";
import { getWebsiteAnalyticsActionDateRange, localDate, localDateDaysBefore, localDayStartIso, localDayEndIso } from "./action-date-range";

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
    expect(range.dateTo).toBe(new Date("2026-09-07T23:59:59.999").toISOString());
  });
});


describe("website analytics local date boundaries", () => {
  it("uses the viewer's calendar day, including near midnight", () => {
    const reference = new Date("2026-11-27T02:30:00.000Z");
    const day = localDate(reference);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone === "America/Toronto") expect(day).toBe("2026-11-26");
    if (zone === "Asia/Calcutta" || zone === "Asia/Kolkata") expect(day).toBe("2026-11-27");
    expect(localDayStartIso(day)).toBe(new Date(`${day}T00:00:00`).toISOString());
    expect(localDayEndIso(day)).toBe(new Date(`${day}T23:59:59.999`).toISOString());
  });

  it("subtracts calendar days across daylight saving changes", () => {
    const reference = new Date(2026, 2, 9, 12);
    expect(localDateDaysBefore(reference, 1)).toBe("2026-03-08");
    expect(localDateDaysBefore(reference, 7)).toBe("2026-03-02");
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === "America/Toronto") {
      const start = new Date(localDayStartIso("2026-03-08")).getTime();
      const nextStart = new Date(localDayStartIso("2026-03-09")).getTime();
      expect(nextStart - start).toBe(23 * 60 * 60 * 1000);
    }
  });
});
