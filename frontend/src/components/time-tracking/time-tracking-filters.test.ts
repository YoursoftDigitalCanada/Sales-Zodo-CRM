import { describe, expect, it } from "vitest";
import { availableTimeEntryPeriods, localDateKey } from "./utils";

describe("time tracking's current-month data window", () => {
  it("does not offer periods that require records outside the month API window", () => {
    expect(availableTimeEntryPeriods(new Date(2026, 9, 1, 12))).toEqual(["today", "thisMonth"]);
    expect(availableTimeEntryPeriods(new Date(2026, 8, 28, 12))).toEqual(["today", "yesterday", "thisWeek", "lastWeek", "thisMonth"]);
  });

  it("uses the local calendar date for manual entries", () => {
    expect(localDateKey(new Date(2026, 8, 28, 0, 15))).toBe("2026-09-28");
  });
});
