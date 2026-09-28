// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutomationPage from "./Automation";

const service = vi.hoisted(() => ({
  getAutomationRules: vi.fn(), getAutomationRuns: vi.fn(), getAutomationReminders: vi.fn(),
  getAutomationReviewKeys: vi.fn(), getFailedAutomationEvents: vi.fn(),
}));
const auth = vi.hoisted(() => ({ isStoredEmployeeAdmin: vi.fn() }));

vi.mock("@/features/automation", () => ({
  ...service,
  cancelAutomationReminder: vi.fn(), disableAutomationRule: vi.fn(), enableAutomationRule: vi.fn(),
  resolveAutomationReviewKey: vi.fn(), retryFailedAutomationEvent: vi.fn(),
  retryAutomationRun: vi.fn(), seedAutomationDefaults: vi.fn(),
}));
vi.mock("@/features/auth/lib/auth-storage", () => ({
  getStoredEmployee: () => ({ id: "employee-1" }), isStoredEmployeeAdmin: auth.isStoredEmployeeAdmin,
}));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: () => true, useHasPermission: () => true,
}));

describe("Automation repair queue", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    service.getAutomationRules.mockResolvedValue([]);
    service.getAutomationRuns.mockResolvedValue([]);
    service.getAutomationReminders.mockResolvedValue([]);
    service.getAutomationReviewKeys.mockResolvedValue([{
      id: "key-1", eventName: "proposal.sent", entityType: "Proposal", entityId: "proposal-1",
      actionType: "send-email", status: "NEEDS_REVIEW", error: "Acknowledgement lost",
      retryCount: 0, updatedAt: "2026-09-28T10:00:00.000Z",
    }]);
    service.getFailedAutomationEvents.mockResolvedValue([{
      id: "event-1", eventName: "invoice.sent", entityType: "Invoice", entityId: "invoice-1",
      attemptCount: 3, maxAttempts: 3, lastError: "SMTP unavailable", updatedAt: "2026-09-28T11:00:00.000Z",
    }]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderPage() {
    await act(async () => root.render(<MemoryRouter><AutomationPage /></MemoryRouter>));
  }

  it("does not expose or fetch the repair queue for non-admin employees", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    await renderPage();
    expect(container.querySelector('[role="tab"][data-state]')?.textContent).toBe("Overview");
    expect([...container.querySelectorAll('[role="tab"]')].some((tab) => tab.textContent === "Repair")).toBe(false);
    expect(service.getAutomationReviewKeys).not.toHaveBeenCalled();
    expect(service.getFailedAutomationEvents).not.toHaveBeenCalled();
  });

  it("shows uncertain side effects and failed events in the admin repair tab", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(true);
    await renderPage();
    const repairTab = [...container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "Repair") as HTMLButtonElement;
    expect(repairTab).toBeTruthy();
    await act(async () => repairTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    await vi.waitFor(() => expect(container.textContent).toContain("Acknowledgement lost"));
    expect(container.textContent).toContain("SMTP unavailable");
    expect(container.textContent).toContain("Do not retry until its outcome is verified");
    expect(service.getAutomationReviewKeys).toHaveBeenCalledTimes(1);
    expect(service.getFailedAutomationEvents).toHaveBeenCalledTimes(1);
  });

  it("shows a load error instead of presenting failed requests as an empty rule set", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    service.getAutomationRules.mockRejectedValueOnce(new Error("service unavailable"));
    await renderPage();
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toContain("Failed to load automation"));
    expect(container.textContent).not.toContain("No automation rules.");
  });
});
