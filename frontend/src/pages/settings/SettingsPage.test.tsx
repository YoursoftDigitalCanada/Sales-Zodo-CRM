// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { svc, confirmDialog, toast } = vi.hoisted(() => ({
  svc: {
    getGeneralSettings: vi.fn(),
    getCompanyProfile: vi.fn(),
    getBillingSettings: vi.fn(),
    getBillingInvoices: vi.fn(),
    getEmailSettings: vi.fn(),
    getSecuritySettings: vi.fn(),
    getNotificationSettings: vi.fn(),
    getSessions: vi.fn(),
    getAuditLogs: vi.fn(),
    getTeamMembers: vi.fn(),
    getRoles: vi.fn(),
    updateSecuritySettings: vi.fn(),
    updateSmtpSettings: vi.fn(),
    revokeSession: vi.fn(),
    updateBillingSettings: vi.fn(),
    cancelPendingBillingChange: vi.fn(),
  },
  confirmDialog: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/features/settings/services/settings-service", () => {
  const others = [
    "cancelBillingSubscription", "exportAuditLogs", "inviteUser", "reactivateBillingSubscription", "removeUser", "sendTestEmail",
    "updateCompanyProfile", "updateEmailTemplates", "updateGeneralSettings", "updateImapSettings",
    "updateNotificationSettings", "updateUserRole", "uploadCompanyLogo", "uploadEmailSignatureAsset", "removeEmailSignatureAsset",
  ];
  return { ...Object.fromEntries(others.map((name) => [name, vi.fn().mockResolvedValue(null)])), ...svc };
});
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useHasPermission: () => true }));
const setTheme = vi.fn();
vi.mock("next-themes", () => ({ useTheme: () => ({ setTheme }) }));
const branding = { updateBranding: vi.fn() };
vi.mock("@/features/settings/context/workspace-branding", () => ({ useWorkspaceBranding: () => branding }));
vi.mock("@/features/users", () => ({
  getMyEmployeeProfile: vi.fn().mockResolvedValue({ user: { firstName: "Ada", lastName: "L", email: "ada@example.com" }, address: {} }),
  updateMyEmployeeProfile: vi.fn(),
}));
vi.mock("@/features/auth/services/auth-service", () => ({ logoutCurrentSession: vi.fn() }));
vi.mock("@/features/ai-rep/channels/ChannelsAiPage", () => ({ ChannelsAiPage: () => null }));
vi.mock("@/components/address/AddressAutocompleteInput", () => ({ default: () => null }));

import SettingsPage from "./SettingsPage";

const security = { enforce2FA: false, passwordMinLength: 8, sessionTimeoutMinutes: 30, ipWhitelist: [] as string[] };

let host: HTMLDivElement;
let root: Root;
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const mount = async (path: string) => {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><SettingsPage /></MemoryRouter>);
  });
  await flush();
};
const text = () => host.textContent ?? "";
const button = (label: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  for (const fn of Object.values(svc)) fn.mockResolvedValue(null);
  svc.getSecuritySettings.mockResolvedValue(security);
  svc.getSessions.mockResolvedValue([]);
  svc.getAuditLogs.mockResolvedValue([]);
  svc.getTeamMembers.mockResolvedValue([]);
  svc.getRoles.mockResolvedValue([]);
  confirmDialog.mockResolvedValue(true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("settings load failures (UX-494)", () => {
  it("shows an error with a retry instead of Access restricted, and the retry reloads only what failed", async () => {
    svc.getGeneralSettings.mockRejectedValueOnce(new Error("500"));
    await mount("/settings/general");
    expect(text()).toContain("Couldn't load general workspace preferences");
    expect(text()).not.toContain("Access restricted");
    svc.getGeneralSettings.mockResolvedValue({ organizationName: "Acme", language: "en", currency: "CAD", dateFormat: "YYYY-MM-DD", timezone: "UTC", theme: "light" });
    svc.getSecuritySettings.mockClear();
    await act(async () => { button("Try again")!.click(); });
    await flush();
    expect(svc.getGeneralSettings).toHaveBeenCalledTimes(2);
    expect(svc.getSecuritySettings).not.toHaveBeenCalled();
    expect(text()).toContain("General preferences");
  });

  it("says when active sessions could not be loaded", async () => {
    svc.getSessions.mockRejectedValueOnce(new Error("network"));
    await mount("/settings/security");
    expect(text()).toContain("Active sessions could not be loaded");
  });
});

describe("security policy (UX-505, UX-506)", () => {
  it("rejects a bad IP and asks before saving a whitelist", async () => {
    await mount("/settings/security");
    const area = host.querySelector("textarea") as HTMLTextAreaElement;
    await setValue(area, "10.0.0.300");
    expect(text()).toContain("Not a valid IP address: 10.0.0.300");
    expect(button("Save changes")!.disabled).toBe(true);
    await setValue(area, "203.0.113.10");
    expect(button("Save changes")!.disabled).toBe(false);
    confirmDialog.mockResolvedValueOnce(false);
    await act(async () => { button("Save changes")!.click(); });
    await flush();
    expect(confirmDialog).toHaveBeenCalled();
    expect(svc.updateSecuritySettings).not.toHaveBeenCalled();
  });

  it("lets a number box be cleared and retyped without snapping back", async () => {
    await mount("/settings/security");
    const input = host.querySelector('input[aria-label="Password minimum length"]') as HTMLInputElement;
    await setValue(input, "");
    expect(input.value).toBe("");
    await setValue(input, "12");
    expect(input.value).toBe("12");
    await setValue(input, "4");
    expect(button("Save changes")!.disabled).toBe(true);
  });
});

describe("billing plan waits for payment (NEW-017)", () => {
  const anyButton = (label: string) =>
    [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
  const plans = [
    { key: "STARTER", name: "Starter", description: "", monthlyRate: 149, yearlyRate: 1609, features: [], limits: { users: 5, contacts: 1000, storageBytes: 1, apiCalls: 1 } },
    { key: "PROFESSIONAL", name: "Professional", description: "", monthlyRate: 249, yearlyRate: 2689, features: [], limits: { users: 20, contacts: 1000, storageBytes: 1, apiCalls: 1 } },
    { key: "ENTERPRISE", name: "Enterprise", description: "", monthlyRate: 399, yearlyRate: 4309, features: [], limits: { users: null, contacts: null, storageBytes: null, apiCalls: null } },
  ];
  const metric = { used: 1, limit: 10, percentage: 10 };
  const billing = (pendingChange: unknown = null) => ({
    key: "PROFESSIONAL", name: "Professional", description: "", billingCycle: "MONTHLY", status: "ACTIVE",
    monthlyRate: 249, yearlyRate: 2689, currentRate: 249, totalPaid: 249, nextBillingDate: null, subscribedSince: null,
    cancelledAt: null, pendingChange, features: [], availablePlans: plans,
    usage: { users: metric, contacts: metric, storage: { ...metric, usedBytes: 1, limitBytes: 10 }, apiCalls: metric },
  });
  const pending = { planType: "ENTERPRISE", name: "Enterprise", billingCycle: "MONTHLY", rate: 399, requestedAt: null };

  it("asks before requesting, says the plan activates after payment, and keeps the current plan", async () => {
    svc.getBillingSettings.mockResolvedValueOnce(billing()).mockResolvedValue(billing(pending));
    svc.getBillingInvoices.mockResolvedValue([]);
    svc.updateBillingSettings.mockResolvedValue(billing(pending));
    await mount("/settings/billing");

    await act(async () => anyButton("Change plan")!.click());
    await act(async () => anyButton("Choose Enterprise")!.click());
    expect(document.body.textContent).toContain("becomes active after payment is confirmed");
    expect(document.body.textContent).toContain("Nothing changes yet");
    await act(async () => anyButton("Request change")!.click());
    await flush();

    expect(svc.updateBillingSettings).toHaveBeenCalledWith({ planType: "ENTERPRISE", billingCycle: "MONTHLY" });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Plan change requested" }));
    const notice = host.querySelector('[data-testid="billing-pending-change"]');
    expect(notice?.textContent).toContain("Waiting for payment: Enterprise");
    expect(notice?.textContent).toContain("stays on Professional");
  });

  it("lets a pending request be withdrawn", async () => {
    svc.getBillingSettings.mockResolvedValueOnce(billing(pending)).mockResolvedValue(billing());
    svc.getBillingInvoices.mockResolvedValue([]);
    svc.cancelPendingBillingChange.mockResolvedValue(billing());
    await mount("/settings/billing");

    await act(async () => anyButton("Withdraw request")!.click());
    await flush();
    expect(svc.cancelPendingBillingChange).toHaveBeenCalled();
    expect(host.querySelector('[data-testid="billing-pending-change"]')).toBeNull();
  });
});
