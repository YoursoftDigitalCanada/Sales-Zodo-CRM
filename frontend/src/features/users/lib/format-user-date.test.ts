import { describe, expect, it, vi } from "vitest";
import { formatUserDateTime } from "./format-user-date";

describe("formatUserDateTime", () => {
  it("handles missing and invalid activity timestamps", () => {
    expect(formatUserDateTime(null)).toBe("Never");
    expect(formatUserDateTime("not-a-date")).toBe("Unknown");
  });

  it("formats valid login activity without dateStyle/timeStyle options", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    expect(formatUserDateTime("2026-11-20T02:42:34.000Z")).toContain("2026");
    expect(spy).toHaveBeenCalledWith("en-US", expect.not.objectContaining({ dateStyle: expect.anything() }));
    spy.mockRestore();
  });

  it("falls back to UTC if locale formatting throws", () => {
    const spy = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => { throw new RangeError("Invalid option"); });
    expect(formatUserDateTime("2026-11-20T02:42:34.000Z")).toBe("2026-11-20 02:42 UTC");
    spy.mockRestore();
  });
});
