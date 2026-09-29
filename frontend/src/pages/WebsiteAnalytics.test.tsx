// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebsiteAnalyticsPage from "./WebsiteAnalytics";

const service = vi.hoisted(() => ({
  getWebsiteAnalyticsSites: vi.fn(),
  getWebsiteSessions: vi.fn(),
  getWebsiteAnalyticsReportOverview: vi.fn(),
  createWebsiteLiveEventSource: vi.fn(),
}));

vi.mock("rrweb-player", () => ({ default: vi.fn() }));
vi.mock("@/features/website-analytics", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...service,
}));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));

describe("Website Analytics route", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    service.getWebsiteAnalyticsSites.mockResolvedValue([]);
    service.getWebsiteSessions.mockResolvedValue([]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}><WebsiteAnalyticsPage /></QueryClientProvider>,
    ));
  }

  it("renders while the site list is pending and after it resolves empty", async () => {
    let resolveSites: (sites: unknown[]) => void = () => {};
    service.getWebsiteAnalyticsSites.mockReturnValue(new Promise((resolve) => { resolveSites = resolve; }));

    await renderPage();
    expect(container.textContent).toContain("Loading websites...");

    await act(async () => resolveSites([]));
    await vi.waitFor(() => expect(container.textContent).toContain("No websites connected yet"));
  });

  it("shows a retryable error when the site request fails", async () => {
    service.getWebsiteAnalyticsSites.mockRejectedValue(new Error("rate limited"));

    await renderPage();
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("Websites could not be loaded"));
    expect(container.textContent).not.toContain("No websites connected yet");
    expect(container.querySelector('[role="alert"] button')?.textContent).toContain("Retry");
  });

  it("does not fetch inactive analysis tabs on the default websites tab", async () => {
    service.getWebsiteAnalyticsSites.mockResolvedValue([{
      id: "site-1", name: "Example", domain: "example.com", isActive: true,
      privacySettings: {}, metrics: { totalSessions: 0 },
    }]);

    await renderPage();
    await vi.waitFor(() => expect(container.textContent).toContain("Example"));
    await vi.waitFor(() => expect(service.getWebsiteSessions).toHaveBeenCalledWith({ siteId: "site-1", limit: 1 }));
    expect(service.getWebsiteAnalyticsReportOverview).not.toHaveBeenCalled();
    expect(service.createWebsiteLiveEventSource).not.toHaveBeenCalled();
  });
});
