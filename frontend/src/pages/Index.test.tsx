// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Index from "./Index";

const { fetchDashboardData, loadAllDeals, getNotifications, canAccessModule, getTasks, getCalendarEvents, getEmployees, getInvoices, getCalls } = vi.hoisted(() => ({
  fetchDashboardData: vi.fn(),
  loadAllDeals: vi.fn(),
  getNotifications: vi.fn(),
  canAccessModule: vi.fn(),
  getTasks: vi.fn(),
  getCalendarEvents: vi.fn(),
  getEmployees: vi.fn(),
  getInvoices: vi.fn(),
  getCalls: vi.fn(),
}));

vi.mock("@/features/dashboard", () => ({ fetchDashboardData }));
vi.mock("./deal-list", () => ({ loadAllDeals }));
vi.mock("@/features/notifications", () => ({
  getNotifications,
  markAllAsRead: vi.fn(),
  markNotificationAsRead: vi.fn(),
  deleteNotification: vi.fn(),
}));
vi.mock("@/features/tasks", () => ({ getTasks, updateTaskStatus: vi.fn() }));
vi.mock("@/features/calendar", () => ({ getCalendarEvents }));
vi.mock("@/features/users", () => ({ getEmployees }));
vi.mock("@/features/invoices", () => ({ getInvoices }));
vi.mock("@/features/engagement/services/engagement-service", () => ({ getCalls }));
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
  canAccessAnyPermission: () => true,
  canAccessPermission: () => true,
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
    // CountUp writes final values straight away when motion is reduced.
    document.documentElement.dataset.motion = "reduced";
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetchDashboardData.mockReset();
    loadAllDeals.mockReset();
    getNotifications.mockReset().mockResolvedValue([]);
    getTasks.mockReset().mockResolvedValue([]);
    getCalendarEvents.mockReset().mockResolvedValue([]);
    getEmployees.mockReset().mockResolvedValue([]);
    getInvoices.mockReset().mockResolvedValue([]);
    getCalls.mockReset().mockResolvedValue([]);
    canAccessModule.mockReset().mockReturnValue(true);
  });

  afterEach(async () => {
    if (root) await act(async () => root.unmount());
    container?.remove();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.motion;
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

    const kpiSection = container.querySelector('section[aria-label="Key metrics"]');
    expect(kpiSection).not.toBeNull();
    const kpi = (label: string) => [...kpiSection!.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
    expect(kpi("New leads")?.textContent).toContain("1");
    // Deals won counts wins in the last 7 days, the same window as its delta.
    expect(kpi("Deals won")?.textContent).toContain("2");
    expect(kpi("Deals won")?.textContent).toContain("100%");
    expect(kpi("Win rate")?.textContent).toContain("75.0%");
    expect(kpi("Tasks Due")).toBeUndefined();
    expect(loadAllDeals).toHaveBeenCalledOnce();

    // Open tasks: the backend's pending-task count, on the Today tasks card.
    const tasksCard = container.querySelector(".tasks-card");
    expect([...(tasksCard?.querySelectorAll("button") ?? [])].some((button) => button.textContent?.trim() === "5 open")).toBe(true);

    const pipelineHeading = [...container.querySelectorAll("h3")].find((heading) => heading.textContent === "Sales pipeline");
    const pipeline = pipelineHeading?.closest("section");
    expect(pipeline?.textContent).toContain("2 open deals · $62,500 pipeline value");
    expect(pipeline?.textContent).toContain("Demo deal");
    expect(pipeline?.textContent).toContain("$42,500");
    expect(pipeline?.textContent).not.toContain("Converted Lead");
    const pipelineButtons = [...(pipeline?.querySelectorAll("button") ?? [])];
    expect(pipelineButtons.find((button) => button.textContent?.includes("Open pipeline"))).toBeDefined();
    expect(pipelineButtons.find((button) => button.textContent?.includes("Demo deal"))?.textContent).toContain("$42,500");
    expect(pipelineButtons.find((button) => button.textContent?.includes("Won one"))).toBeDefined();
  });

  it("shows empty dashboard data without fabricated tasks, activities, or lead sources", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: true, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([]);

    await act(async () => root.render(<Index />));

    expect(container.textContent).toContain("No meetings");
    expect(container.textContent).toContain("Nothing due today");
    expect(container.textContent).toContain("0 open");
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

    expect(container.textContent).toContain("Sales pipeline");
    expect(container.textContent).toContain("Recent deals");
    expect(container.textContent).not.toContain("No meetings");
    expect(container.textContent).not.toContain("Today tasks");
    expect(container.textContent).not.toContain("Sales highlights");
    expect(container.textContent).not.toContain("Lead sources");
    expect(container.textContent).not.toContain("Let AI work for you");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Ask AI")).toBe(false);
  });

  it("shows an error card with retry instead of zeros when the dashboard summary fails", async () => {
    fetchDashboardData.mockRejectedValueOnce(new Error("Network down"));
    loadAllDeals.mockResolvedValue([]);

    await act(async () => root.render(<Index />));

    expect(container.textContent).toContain("Couldn’t load the dashboard");
    const kpiSection = container.querySelector('section[aria-label="Key metrics"]');
    expect(kpiSection?.textContent).toContain("Couldn’t load");
    expect(kpiSection?.textContent).not.toContain("$0");
    expect(container.textContent).toContain("Pipeline unavailable");

    fetchDashboardData.mockResolvedValueOnce({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: true, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent === "Retry");
    await act(async () => retry?.click());
    expect(fetchDashboardData).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain("Couldn’t load the dashboard");
  });

  it("asks for at most 100 invoices, the API's page limit", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: true, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([]);

    await act(async () => root.render(<Index />));

    expect(getInvoices).toHaveBeenCalledWith(expect.objectContaining({ limit: 100 }));
  });
  it("names failed summary sources and shows — instead of zeros for their KPIs", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: false, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
      failedSources: ["dashboard summary", "leads"],
    });
    loadAllDeals.mockResolvedValue(null);
    getTasks.mockRejectedValue(new Error("500"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    await act(async () => root.render(<Index />));

    const notice = container.querySelector(".dash-status.warn");
    expect(notice?.textContent).toContain("dashboard summary");
    expect(notice?.textContent).toContain("leads");
    expect(notice?.textContent).toContain("deals");
    expect(notice?.textContent).toContain("tasks");
    const kpiSection = container.querySelector('section[aria-label="Key metrics"]');
    const kpi = (label: string) => [...kpiSection!.querySelectorAll("button")].find((button) => button.textContent?.includes(label));
    expect(kpi("New leads")?.querySelector(".kpi-val")?.textContent).toBe("—");
    expect(kpi("Deals won")?.querySelector(".kpi-val")?.textContent).toBe("—");
    expect(kpi("Win rate")?.querySelector(".kpi-val")?.textContent).toBe("—");
    expect(container.querySelector(".hero-live")?.textContent).toContain("—");
    expect(container.querySelector(".hero-live")?.textContent).not.toContain("0 new leads");
  });

  it("pages through every task and invoice instead of stopping at the first page", async () => {
    fetchDashboardData.mockResolvedValue({
      leads: [], projects: [], invoices: [], quotes: [], inspections: [], clients: [],
      pendingTasks: 0, revenueAvailable: true, revenueCollected: 0,
      revenueCurrentPeriod: 0, revenuePreviousPeriod: 0,
    });
    loadAllDeals.mockResolvedValue([]);
    const rows = (page: number, size: number) => Array.from({ length: size }, (_, i) => ({ id: `t-${page}-${i}`, title: "Task", status: "TODO" }));
    getTasks.mockImplementation(({ page }: { page: number }) => Promise.resolve(rows(page, page < 6 ? 100 : 83)));

    await act(async () => root.render(<Index />));

    expect(getTasks).toHaveBeenCalledTimes(6);
    expect(getTasks).toHaveBeenLastCalledWith({ page: 6, limit: 100 });
    expect(container.textContent).not.toContain("Based on the latest");
  });
});
