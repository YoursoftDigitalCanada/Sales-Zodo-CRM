// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "./Notifications";

const { getNotificationPage, getNotificationCounts, deleteNotification, confirmDialog } = vi.hoisted(() => ({
  getNotificationPage: vi.fn(), getNotificationCounts: vi.fn(), deleteNotification: vi.fn(), confirmDialog: vi.fn(),
}));
vi.mock("@/features/notifications", () => ({
  getNotificationPage, getNotificationCounts,
  markNotificationAsRead: vi.fn(), markManyAsRead: vi.fn(), markAllAsRead: vi.fn(), deleteNotification,
}));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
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

describe("Notifications delete and selection", () => {
  let root: Root;
  let container: HTMLDivElement;
  const items = [
    { id: "n1", title: "First", message: "one", type: "INFO", isRead: true, createdAt: new Date().toISOString() },
    { id: "n2", title: "Second", message: "two", type: "INFO", isRead: true, createdAt: new Date().toISOString() },
  ];

  beforeEach(async () => {
    getNotificationPage.mockReset().mockResolvedValue({ data: items, meta: { page: 1, total: 2, hasNextPage: false } });
    getNotificationCounts.mockReset().mockResolvedValue({ total: 2, unread: 0 });
    deleteNotification.mockReset().mockResolvedValue(undefined);
    confirmDialog.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}><MemoryRouter><NotificationsPage /></MemoryRouter></QueryClientProvider>,
    ));
    await vi.waitFor(() => expect(container.textContent).toContain("Second"));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("asks before deleting one notification and keeps it when cancelled", async () => {
    confirmDialog.mockResolvedValueOnce(false);
    const del = container.querySelector<HTMLButtonElement>('button[aria-label="Delete First"]')!;
    await act(async () => del.click());
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(deleteNotification).not.toHaveBeenCalled();
  });

  it("selects all shown and confirms the bulk delete", async () => {
    const selectAll = container.querySelector<HTMLButtonElement>('.nt-selectall button[role="checkbox"]')!;
    await act(async () => selectAll.click());
    expect(container.textContent).toContain("2 selected");

    confirmDialog.mockResolvedValueOnce(true);
    const bulkDelete = [...container.querySelectorAll<HTMLButtonElement>(".bulkbar button")].find((b) => b.textContent?.includes("Delete"))!;
    await act(async () => bulkDelete.click());
    expect(confirmDialog).toHaveBeenCalledWith(expect.stringContaining("2 selected notifications"), expect.anything());
    expect(deleteNotification).toHaveBeenCalledTimes(2);
  });
});
