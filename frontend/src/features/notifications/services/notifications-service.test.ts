import { beforeEach, describe, expect, it, vi } from "vitest";
import { getNotificationPage } from "./notifications-service";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { get } }));

describe("notification pagination contract", () => {
  beforeEach(() => get.mockReset());

  it("passes server-supported filters and keeps pagination metadata", async () => {
    get.mockResolvedValue({ data: { data: [{ id: "n1" }], meta: { page: 2, total: 125, hasNextPage: true } } });

    await expect(getNotificationPage({ page: 2, limit: 50, isRead: false, type: "WARNING" })).resolves.toEqual({
      data: [{ id: "n1" }],
      meta: { page: 2, total: 125, hasNextPage: true },
    });
    expect(get).toHaveBeenCalledWith("/notifications", { params: { page: 2, limit: 50, isRead: false, type: "WARNING" } });
  });

  it("fails closed when paging metadata is missing", async () => {
    get.mockResolvedValue({ data: { data: [{ id: "n1" }] } });
    await expect(getNotificationPage({ page: 1, limit: 50 })).rejects.toThrow("pagination data is unavailable");
  });

  it("does not turn malformed list data into a false empty state", async () => {
    get.mockResolvedValue({ data: { data: null, meta: { page: 1, total: 1, hasNextPage: false } } });
    await expect(getNotificationPage({ page: 1, limit: 50 })).rejects.toThrow("pagination data is unavailable");
  });
});
