import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchDashboardData } from "./dashboard-service";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/axios", () => ({ default: { get } }));

describe("dashboard collection revenue", () => {
  // Braces matter: a function returned from beforeEach runs as teardown, which would call the mock.
  beforeEach(() => {
    get.mockReset();
  });

  it("uses tenant summary net collections, including partial payments, for the KPI periods", async () => {
    get.mockResolvedValue({
      data: {
        data: {
          revenueAvailable: true,
          revenueCollected: "5000.00",
          revenueCurrentPeriod: "5000.00",
          revenuePreviousPeriod: "2000.00",
          leads: [{ id: "lead-1", status: "WON", potentialValue: 100000 }],
          invoices: [{ id: "invoice-1", status: "PARTIALLY_PAID", total: 10000 }],
        },
      },
    });

    const result = await fetchDashboardData({ canViewInvoices: true });

    expect(result.revenueAvailable).toBe(true);
    expect(result.revenueCollected).toBe(5000);
    expect(result.revenueCurrentPeriod).toBe(5000);
    expect(result.revenuePreviousPeriod).toBe(2000);
    expect(get).toHaveBeenCalledWith("/dashboard/summary", {
      params: expect.objectContaining({ includeInvoices: "true" }),
    });
  });

  it("does not expose collection revenue without invoice access", async () => {
    get.mockResolvedValue({ data: { data: { revenueAvailable: true, revenueCollected: 5000, revenueCurrentPeriod: 5000 } } });

    const result = await fetchDashboardData({ canViewInvoices: false });

    expect(result.revenueAvailable).toBe(false);
    expect(result.revenueCollected).toBe(0);
    expect(result.revenueCurrentPeriod).toBe(0);
    expect(get).toHaveBeenCalledWith("/dashboard/summary", {
      params: expect.objectContaining({ includeInvoices: "false" }),
    });
  });

  it("marks revenue unavailable when an older summary lacks collection fields", async () => {
    get.mockResolvedValue({ data: { data: { invoices: [{ id: "invoice-1", status: "PAID", total: 10000 }] } } });

    const result = await fetchDashboardData({ canViewInvoices: true });

    expect(result.revenueAvailable).toBe(false);
  });

  it("throws when the summary and every fallback request fail, so the page can show its error state", async () => {
    get.mockImplementation(() => Promise.reject(new Error("Network Error")));

    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await expect(fetchDashboardData({})).rejects.toThrow(/could not be loaded/);
  });

  it("still returns data when only some fallback requests fail", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    get.mockImplementation((url: string) =>
      url === "/leads" ? Promise.resolve({ data: { data: [{ id: "lead-1" }] } }) : Promise.reject(new Error("boom")),
    );

    const result = await fetchDashboardData({});

    expect(result.leads).toHaveLength(1);
  });
  it("names the summary and each fallback list that failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    get.mockImplementation((url: string) =>
      url === "/projects" ? Promise.resolve({ data: { data: [{ id: "deal-1" }] } }) : Promise.reject(new Error("boom")),
    );

    const result = await fetchDashboardData({});

    expect(result.failedSources).toEqual(expect.arrayContaining(["dashboard summary", "leads", "invoices", "tasks"]));
    expect(result.failedSources).not.toContain("deals");
  });

  it("reports no failed sources when the summary loads", async () => {
    get.mockResolvedValue({ data: { data: { leads: [] } } });

    const result = await fetchDashboardData({});

    expect(result.failedSources).toEqual([]);
  });
});
