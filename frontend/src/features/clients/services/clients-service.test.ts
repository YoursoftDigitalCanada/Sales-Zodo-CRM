import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAllClients, loadAllClients, loadAllPages } from "./clients-service";

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { get: apiGet } }));

const rows = (start: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: String(start + i) }));

describe("loadAllClients", () => {
  beforeEach(() => apiGet.mockReset());

  it("pages 100 at a time until the server reports no next page", async () => {
    apiGet
      .mockResolvedValueOnce({ data: { data: rows(0, 100), meta: { hasNextPage: true } } })
      .mockResolvedValueOnce({ data: { data: rows(100, 100), meta: { hasNextPage: true } } })
      .mockResolvedValueOnce({ data: { data: rows(200, 20), meta: { hasNextPage: false } } });
    const result = await loadAllClients({ params: { search: "acme" } });
    expect(result.items).toHaveLength(220);
    expect(result.capped).toBe(false);
    expect(apiGet).toHaveBeenNthCalledWith(1, "/clients", { params: { search: "acme", page: 1, limit: 100 } });
    expect(apiGet).toHaveBeenNthCalledWith(3, "/clients", { params: { search: "acme", page: 3, limit: 100 } });
  });

  it("falls back to a full page meaning more when there is no meta", async () => {
    apiGet
      .mockResolvedValueOnce({ data: { data: rows(0, 100) } })
      .mockResolvedValueOnce({ data: { data: [] } });
    const result = await loadAllClients();
    expect(result).toEqual({ items: rows(0, 100), capped: false });
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("stops at the cap and reports it when more records exist", async () => {
    apiGet.mockResolvedValue({ data: { data: rows(0, 100), meta: { hasNextPage: true } } });
    const result = await loadAllClients({ cap: 250 });
    expect(result.items).toHaveLength(250);
    expect(result.capped).toBe(true);
    expect(apiGet).toHaveBeenCalledTimes(3);
  });

  it("is not capped when the last page lands exactly on the cap", async () => {
    apiGet
      .mockResolvedValueOnce({ data: { data: rows(0, 100), meta: { hasNextPage: true } } })
      .mockResolvedValueOnce({ data: { data: rows(100, 100), meta: { hasNextPage: false } } });
    expect((await loadAllClients({ cap: 200 })).capped).toBe(false);
  });
});

describe("getAllClients", () => {
  beforeEach(() => apiGet.mockReset());

  it("returns the array with a capped flag", async () => {
    apiGet.mockResolvedValue({ data: { data: rows(0, 100), meta: { hasNextPage: true } } });
    const clients = await getAllClients(undefined, 100);
    expect(clients).toHaveLength(100);
    expect(clients.capped).toBe(true);
  });
});

describe("loadAllPages", () => {
  beforeEach(() => apiGet.mockReset());

  it("reads doubly nested list payloads such as /contacts", async () => {
    apiGet.mockResolvedValueOnce({ data: { data: { data: rows(0, 3), meta: { hasNextPage: false } } } });
    const result = await loadAllPages("/contacts", { params: { sortBy: "contactName" } });
    expect(result).toEqual({ items: rows(0, 3), capped: false });
    expect(apiGet).toHaveBeenCalledWith("/contacts", { params: { sortBy: "contactName", page: 1, limit: 100 } });
  });
});
