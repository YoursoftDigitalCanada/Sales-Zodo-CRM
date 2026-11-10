// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserRecentActivity } from "./UserRecentActivity";

const { getAuditLogs } = vi.hoisted(() => ({ getAuditLogs: vi.fn() }));
vi.mock("@/features/settings/services/settings-service", () => ({ getAuditLogs }));

describe("user recent activity", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    getAuditLogs.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("loads the selected user's SMTP event directly, regardless of other users' newer logs", async () => {
    getAuditLogs.mockResolvedValueOnce([{ id: "smtp-1", action: "UPDATE", module: "settings", description: "Updated SMTP settings", createdAt: "2026-11-10T10:00:00.000Z" }]);
    await act(async () => root.render(<UserRecentActivity userId="user-1" formatTime={() => "2h ago"} />));

    await vi.waitFor(() => expect(container.textContent).toContain("Updated SMTP settings"));
    expect(getAuditLogs).toHaveBeenCalledWith({ userId: "user-1", page: 1, limit: 10, sortBy: "createdAt", sortOrder: "desc" });
    expect(container.textContent).not.toContain("No activity recorded yet");
  });

  it("shows a retryable error instead of claiming the user has no activity", async () => {
    getAuditLogs.mockRejectedValueOnce(new Error("network error"));
    getAuditLogs.mockResolvedValueOnce([]);
    await act(async () => root.render(<UserRecentActivity userId="user-1" formatTime={() => "now"} />));

    await vi.waitFor(() => expect(container.textContent).toContain("Could not load activity"));
    expect(container.textContent).not.toContain("No activity recorded yet");
    const retry = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Retry"));
    await act(async () => retry?.click());
    await vi.waitFor(() => expect(container.textContent).toContain("No activity recorded yet"));
  });
});
