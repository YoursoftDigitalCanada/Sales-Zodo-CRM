import { describe, expect, it } from "vitest";
import { buildMonthlyTrend, maxPaymentAmount, totalsByCurrency } from "./payments-data";

describe("payment trend data", () => {
  it("builds chronological monthly values from real records only", () => {
    const records = [
      { date: "2026-03-15", value: 300 },
      { date: "2026-01-04", value: 100 },
      { date: "2026-03-20", value: -25 },
      { date: "invalid", value: 999 },
    ];

    expect(buildMonthlyTrend(records, (record) => record.date, (record) => record.value))
      .toEqual([100, 0, 275]);
  });

  it("keeps empty months as zero and only the last seven months", () => {
    const records = [
      { date: "2025-01-10", value: 1 },
      { date: "2025-12-10", value: 2 },
    ];
    expect(buildMonthlyTrend(records, (record) => record.date, (record) => record.value))
      .toEqual([0, 0, 0, 0, 0, 0, 2]);
  });

  it("sums totals per currency", () => {
    const totals = totalsByCurrency(
      [{ c: "CAD", v: 10 }, { c: "usd", v: 5 }, { c: "", v: 2 }],
      (record) => record.c,
      (record) => record.v,
    );
    expect(Object.fromEntries(totals)).toEqual({ CAD: 12, USD: 5 });
  });

  it("allows up to the balance due, plus the original amount when editing", () => {
    expect(maxPaymentAmount("150.10")).toBe(150.1);
    expect(maxPaymentAmount(0, "200")).toBe(200);
  });

  it("returns no artificial points when there are no dated records", () => {
    expect(buildMonthlyTrend([], () => undefined, () => 1)).toEqual([]);
  });
});
