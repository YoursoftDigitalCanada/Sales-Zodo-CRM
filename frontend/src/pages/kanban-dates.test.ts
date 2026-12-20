import { describe, expect, it } from "vitest";
import { dueDateToApi, parseDueDate, serverErrorMessage } from "./kanban-dates";

describe("kanban due dates", () => {
  it("sends a picked day as noon UTC and an empty value as null", () => {
    expect(dueDateToApi("2026-12-21")).toBe("2026-12-21T12:00:00.000Z");
    expect(dueDateToApi("")).toBeNull();
    expect(dueDateToApi(undefined)).toBeNull();
  });

  it("reads the stored calendar day regardless of time zone", () => {
    for (const stored of ["2026-12-21T00:00:00.000Z", "2026-12-21T12:00:00.000Z", "2026-12-21"]) {
      const date = parseDueDate(stored)!;
      expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 21]);
    }
    expect(parseDueDate(null)).toBeNull();
  });

  it("prefers the server message", () => {
    expect(serverErrorMessage({ response: { data: { message: "Invalid date" } } }, "fallback")).toBe("Invalid date");
    expect(serverErrorMessage(new Error("x"), "fallback")).toBe("fallback");
  });
});
