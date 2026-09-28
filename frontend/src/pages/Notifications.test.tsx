// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "./Notifications";

const { getNotificationPage, getNotificationCounts } = vi.hoisted(() => ({ getNotificationPage: vi.fn(), getNotificationCounts: vi.fn() }));
vi.mock("@/features/notifications", () => ({
  getNotificationPage, getNotificationCounts,
  markNotificationAsRead: vi.fn(), markManyAsRead: vi.fn(), markAllAsRead: vi.fn(), deleteNotification: vi.fn(),
}));
vi.mock("@/hooks/useIsMobile", () => ({ default: () => ({ isMobile: false }) }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

describe("Notifications failure state", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    getNotificationPage.mockReset();
    getNotificationCounts.mockReset().mockResolvedValue({ total: 1, unread: 1 });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows a retry state instead of falsely claiming the inbox is empty", async () => {
    getNotificationPage.mockRejectedValueOnce(new Error("network unavailable"));
    getNotificationPage.mockResolvedValueOnce({
      data: [{ id: "n1", title: "Recovered", message: "Back online", type: "INFO", isRead: false, createdAt: new Date().toISOString() }],
      meta: { page: 1, total: 1, hasNextPage: false },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => root.render(
      <QueryClientProvider client={client}><MemoryRouter><NotificationsPage /></MemoryRouter></QueryClientProvider>,
    ));
    await vi.waitFor(() => expect(container.textContent).toContain("Notifications could not be loaded"));
    expect(container.textContent).not.toContain("No matching notifications");

    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Retry"));
    await act(async () => retry?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("Recovered"));
  });
});
