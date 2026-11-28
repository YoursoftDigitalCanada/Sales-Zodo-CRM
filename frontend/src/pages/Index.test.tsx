// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Index from "./Index";

const { fetchDashboardData, loadAllDeals, loadAllDashboardLeads, getNotifications, canAccessModule } = vi.hoisted(() => ({
  fetchDashboardData: vi.fn(),
  loadAllDeals: vi.fn(),
  loadAllDashboardLeads: vi.fn(),
  getNotifications: vi.fn(),
  canAccessModule: vi.fn(),
}));

vi.mock("@/features/dashboard", () => ({ fetchDashboardData }));
vi.mock("./deal-list", () => ({ loadAllDeals, loadAllDashboardLeads }));
vi.mock("@/features/notifications", () => ({ getNotifications, markAllAsRead: vi.fn() }));
vi.mock("@/features/leads", () => ({ updateLeadStatus: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/useIsMobile", () => ({ default: () => ({ isMobile: false }) }));
vi.mock("@/features/settings/context/workspace-branding", () => ({
  useWorkspaceBranding: () => ({ branding: { companyName: "Test CRM" } }),
}));
vi.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }) }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/access-control", () => ({
  canAccessFeature: () => true,
  canAccessModule,
  canPerformAction: () => true,
}));
vi.mock("@/lib/public-product-config", () => ({ isRoofingProductVariant: false }));

describe("Sales dashboard deal KPIs", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-29T12:00:00.000Z"));
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetchDashboardData.mockReset();
    loadAllDeals.mockReset();
    loadAllDashboardLeads.mockReset().mockResolvedValue(null);
    getNotifications.mockReset().mockResolvedValue([]);
    canAccessModule.mockReset().mockReturnValue(true);
  });

  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("uses tenant-fetched Deals for open, won, stage values, and win trend while Leads only supply New Leads", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [
        { id: "lead-won", firstName: "Converted", lastName: "Lead", status: "WON", temperature: "WARM", potentialValue: 99000, createdAt: "2026-09-20T00:00:00.000Z", updatedAt: "2026-09-28T00:00:00.000Z" },
        { id: "lead-new", firstName: "New", lastName: "Lead", status: "NEW", temperature: "WARM", createdAt: "2026-09-28T00:00:00.000Z", updatedAt: "2026-09-28T00:00:00.000Z" },
      ],
      projects: [{ id: "deal-demo", name: "Demo deal", status: "ACTIVE", dealStatus: "Demo Scheduled", contractValue: 42500 }],
      invoices: [{ id: "invoice-1", status: "SENT", amountDue: 8000, total: 8000, dueDate: "2026-10-01T00:00:00.000Z", invoiceNumber: "INV-1" }],
      quotes: [], inspections: [], clients: [], pendingTasks: 5,
      revenueAvailable: false, revenueCollected: 0, revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([
      { id: "deal-demo", name: "Demo deal", status: "ACTIVE", dealStatus: "Demo Scheduled", dealValue: 42500, createdAt: "2026-09-24T00:00:00.000Z" },
      { id: "deal-proposal", name: "Proposal deal", status: "ACTIVE", dealStatus: "Proposal Sent", expectedDealValue: 20000 },
      { id: "deal-won-1", name: "Won one", status: "COMPLETED", dealStatus: "Won", dealValue: 15000, closedDate: "2026-09-27T00:00:00.000Z" },
      { id: "deal-won-2", name: "Won two", status: "COMPLETED", dealStatus: "Won", dealValue: 12000, closedDate: "2026-09-26T00:00:00.000Z" },
      { id: "deal-won-prior", name: "Prior win", status: "COMPLETED", dealStatus: "Won", dealValue: 10000, closedDate: "2026-09-19T00:00:00.000Z" },
      { id: "deal-lost", name: "Lost deal", status: "CANCELLED", dealStatus: "Lost", dealValue: 5000 },
    ]);

    await act(async () => root.render(<Index />));

    const kpiSection = [...container.querySelectorAll("section")].find((section) => section.textContent?.includes("Open Deals") && section.textContent?.includes("Won Deals"));
    expect(kpiSection).toBeDefined();
    const kpi = (label: string) => [...kpiSection!.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
    expect(kpi("New Leads")?.textContent).toContain("1");
    expect(kpi("Open Deals")?.textContent).toContain("2");
    expect(kpi("Won Deals")?.textContent).toContain("3");
    expect(kpi("Won Deals")?.textContent).toContain("+100%");
    expect(kpi("Open Tasks")?.textContent).toContain("5");
    expect(kpi("Tasks Due")).toBeUndefined();
    expect(loadAllDeals).toHaveBeenCalledOnce();

    const pipelineHeading = [...container.querySelectorAll("h2")].find((heading) => heading.textContent === "Sales Pipeline");
    const pipeline = pipelineHeading?.parentElement?.parentElement?.parentElement;
    expect(pipeline?.textContent).toContain("2 open deals · $62,500 pipeline value");
    expect(pipeline?.textContent).toContain("Demo deal");
    expect(pipeline?.textContent).toContain("$42,500");
    expect(pipeline?.textContent).not.toContain("Converted Lead");
    expect(pipeline?.querySelector('button')?.textContent).toContain("Open Pipeline");
    expect(pipeline?.children[1]?.children[1]?.textContent).toContain("Demo deal");
    expect(pipeline?.children[1]?.children[4]?.textContent).toContain("3");
  });

  it("shows empty dashboard data without fabricated tasks, activities, or lead sources", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: true, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([]);

    await act(async () => root.render(<Index />));

    expect(container.textContent).toContain("No upcoming activities.");
    expect(container.textContent).toContain("No open tasks.");
    expect(container.textContent).toContain("No lead sources yet.");
    expect(container.textContent).not.toContain("Website100%");
    expect(container.textContent).not.toContain("May 16");
    expect(container.textContent).not.toContain("09:30 AM");
  });

  it("hides inaccessible dashboard widgets and dead-end AI actions for a restricted employee", async () => {
    canAccessModule.mockImplementation((module: string) => ["dashboard", "projects"].includes(module));
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: false, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([]);

    await act(async () => root.render(<Index />));

    expect(container.textContent).toContain("Sales Pipeline");
    expect(container.textContent).toContain("Recent Deals");
    expect(container.textContent).not.toContain("Upcoming Activities");
    expect(container.textContent).not.toContain("Sales Highlights");
    expect(container.textContent).not.toContain("Deal Sources");
    expect(container.textContent).not.toContain("Let AI work for you");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Ask AI")).toBe(false);
  });
});
