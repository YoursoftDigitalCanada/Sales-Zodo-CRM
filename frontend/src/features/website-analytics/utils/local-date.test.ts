import { describe, expect, it } from "vitest";
import { localDay, localDayAgo, localDayEnd, localDayStart } from "./local-date";

describe("local analytics dates", () => {
  it("uses the local calendar day and covers the whole day", () => {
    const evening = new Date(2026, 10, 28, 23, 30);
    expect(localDay(evening)).toBe("2026-11-28");
    expect(localDayAgo(7, evening)).toBe("2026-11-21");
    expect(new Date(localDayStart("2026-11-28")).getTime()).toBe(new Date(2026, 10, 28, 0, 0, 0).getTime());
    expect(new Date(localDayEnd("2026-11-28")).getTime()).toBe(new Date(2026, 10, 28, 23, 59, 59, 999).getTime());
  });
});
