import { describe, expect, it } from "vitest";
import { buildMonthlyTrend } from "./payments-data";

describe("payment trend data", () => {
  it("builds chronological monthly values from real records only", () => {
    const records = [
      { date: "2026-03-15", value: 300 },
      { date: "2026-01-04", value: 100 },
      { date: "2026-03-20", value: -25 },
      { date: "invalid", value: 999 },
    ];

    expect(buildMonthlyTrend(records, (record) => record.date, (record) => record.value))
      .toEqual([100, 275]);
  });

  it("returns no artificial points when there are no dated records", () => {
    expect(buildMonthlyTrend([], () => undefined, () => 1)).toEqual([]);
  });
});
