import { describe, expect, it, vi } from "vitest";

const get = vi.fn();
vi.mock("@/lib/axios", () => ({ default: { get: (...args: unknown[]) => get(...args) } }));

import { getLoggableProjectIds } from "./time-tracking-service";

describe("getLoggableProjectIds", () => {
  it("returns the ids of the deals the user is a member of (NEW-019)", async () => {
    get.mockResolvedValue({ data: { success: true, data: [{ id: "deal-1", name: "A" }, { id: "deal-2" }, { name: "no id" }] } });
    await expect(getLoggableProjectIds()).resolves.toEqual(["deal-1", "deal-2"]);
    expect(get).toHaveBeenCalledWith("/crew/time/projects");
  });
});
