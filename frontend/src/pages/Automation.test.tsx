// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutomationPage from "./Automation";

const service = vi.hoisted(() => ({
  getAutomationRules: vi.fn(), getAutomationRuns: vi.fn(), getAutomationReminders: vi.fn(),
  getAutomationReviewKeys: vi.fn(), getFailedAutomationEvents: vi.fn(),
  retryAutomationRun: vi.fn(), cancelAutomationReminder: vi.fn(), disableAutomationRule: vi.fn(),
  enableAutomationRule: vi.fn(), deleteAutomationRule: vi.fn(), updateAutomationRule: vi.fn(),
}));
const auth = vi.hoisted(() => ({ isStoredEmployeeAdmin: vi.fn() }));

vi.mock("@/features/automation", () => ({
  ...service,
  resolveAutomationReviewKey: vi.fn(), retryFailedAutomationEvent: vi.fn(),
  seedAutomationDefaults: vi.fn(),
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
    expect(container.querySelector('[role="tab"]')?.textContent).toBe("Overview");
    expect([...container.querySelectorAll('[role="tab"]')].some((tab) => tab.textContent === "Repair")).toBe(false);
    expect(service.getAutomationReviewKeys).not.toHaveBeenCalled();
    expect(service.getFailedAutomationEvents).not.toHaveBeenCalled();
  });

  it("shows uncertain side effects and failed events in the admin repair tab", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(true);
    await renderPage();
    const repairTab = [...container.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "Repair") as HTMLButtonElement;
    expect(repairTab).toBeTruthy();
    await act(async () => repairTab.click());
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

  const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  const openTab = async (label: string) => {
    const tab = [...container.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.startsWith(label)) as HTMLButtonElement;
    await act(async () => tab.click());
  };

  it("asks before retrying a failed run, because it can resend emails", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    service.getAutomationRuns.mockResolvedValue([{
      id: "run-1", status: "FAILED", triggerType: "lead.created", entityType: "lead", entityId: "3f2a1b9c-0000-4000-8000-000000000000",
      input: { idempotencyKey: "k" }, createdAt: "2026-09-28T10:00:00.000Z",
    }]);
    service.retryAutomationRun.mockResolvedValue({});
    await renderPage();
    await openTab("Runs");
    await vi.waitFor(() => expect(button("Retry")).toBeTruthy());
    expect(container.textContent).toContain("Lead #3f2a1b");
    await act(async () => button("Retry")!.click());
    expect(service.retryAutomationRun).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Retry this automation run?");
    await act(async () => button("Retry run")!.click());
    expect(service.retryAutomationRun).toHaveBeenCalledWith("run-1");
  });

  it("asks before cancelling a scheduled reminder", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    service.getAutomationReminders.mockResolvedValue([{
      id: "rem-1", status: "SCHEDULED", reminderType: "proposal_followup", entityType: "proposal", entityId: "p-1", channel: "EMAIL",
      scheduledFor: "2026-09-30T10:00:00.000Z",
    }]);
    service.cancelAutomationReminder.mockResolvedValue({});
    await renderPage();
    await openTab("Reminders");
    await vi.waitFor(() => expect(button("Cancel")).toBeTruthy());
    await act(async () => button("Cancel")!.click());
    expect(service.cancelAutomationReminder).not.toHaveBeenCalled();
    await act(async () => button("Cancel reminder")!.click());
    expect(service.cancelAutomationReminder).toHaveBeenCalledWith("rem-1");
  });

  it("disables a rule's toggle while it is switching, so a double click sends one call", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    service.getAutomationRules.mockResolvedValue([{ id: "rule-1", name: "Lead follow-up", triggerType: "lead.created", isActive: true, actions: [] }]);
    let finish: () => void = () => {};
    service.disableAutomationRule.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    await renderPage();
    const toggle = await vi.waitFor(() => {
      const el = container.querySelector('[role="switch"]') as HTMLButtonElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    await act(async () => { toggle.click(); });
    await act(async () => { toggle.click(); });
    expect(service.disableAutomationRule).toHaveBeenCalledTimes(1);
    expect(toggle.disabled).toBe(true);
    await act(async () => finish());
    expect(service.enableAutomationRule).not.toHaveBeenCalled();
  });

  it("deletes a rule only after confirming", async () => {
    auth.isStoredEmployeeAdmin.mockReturnValue(false);
    service.getAutomationRules.mockResolvedValue([{ id: "rule-1", name: "Lead follow-up", triggerType: "lead.created", isActive: true, actions: [] }]);
    service.deleteAutomationRule.mockResolvedValue(undefined);
    await renderPage();
    await vi.waitFor(() => expect(button("Delete")).toBeTruthy());
    await act(async () => button("Delete")!.click());
    expect(service.deleteAutomationRule).not.toHaveBeenCalled();
    await act(async () => button("Delete rule")!.click());
    expect(service.deleteAutomationRule).toHaveBeenCalledWith("rule-1");
  });
});
