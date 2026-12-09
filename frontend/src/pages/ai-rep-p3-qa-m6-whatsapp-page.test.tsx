// @vitest-environment jsdom
// QA (independent) for AI Sales Rep Phase 3 task M6: the WhatsApp integration page and the lead/client WhatsApp button
// now read from the server. Every button does something real or says why not; nothing comes from the browser's storage.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  messagingSummary: vi.fn(), saveMessagingConnection: vi.fn(), removeMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(),
  templates: vi.fn(), sendTestMessage: vi.fn(), leadMessaging: vi.fn(), conversation: vi.fn(),
}));
const { confirmDialog, toast } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn() }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("../features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true, usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }) }));

import WhatsAppIntegrationPage from "./integrations/WhatsAppIntegrationPage";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { leadMessagingNumber } from "@/features/whatsapp/whatsapp-store";

let root: Root; let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><TooltipProvider>{ui}</TooltipProvider></MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement, value: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

const summary = (over: Record<string, unknown> = {}) => ({ connected: true, smsFrom: "+14165550001", whatsappFrom: "+14165550002", smsEnabled: true, whatsappEnabled: true, smsPaused: false, whatsappPaused: false, lastOkAt: null, ...over });

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset(); toast.mockReset(); localStorage.clear();
  api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
  api.templates.mockResolvedValue({ items: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("QA M6: WhatsApp integration page", () => {
  it("shows no connection when the server has none, even if the old browser storage holds a mock one", async () => {
    localStorage.setItem("zodo.whatsapp.integrations.v1", JSON.stringify({ byTenant: { "default-tenant": { connections: [{ id: "wa-1", provider: "meta", phoneNumber: "+910000000000", status: "connected", lastSyncTime: "2026-01-01", providerLabel: "Meta", descriptor: "x" }] } } }));
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("No WhatsApp connection yet");
    expect(text()).not.toContain("+910000000000");
  });

  it("a load error is shown with the reason and a Try again that asks the server again", async () => {
    api.messagingSummary.mockRejectedValue({ response: { data: { message: "Server is down" } } });
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("Could not load the connection");
    expect(text()).toContain("Server is down");
    api.messagingSummary.mockResolvedValue(summary());
    await click(button("Try again"));
    expect(text()).toContain("+14165550002");
  });

  it("the Meta card has no dead button and says it is not available", async () => {
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("Not available yet");
    expect(button("Connect via Meta")).toBeUndefined();
    const metaButtons = [...document.body.querySelectorAll("button")].filter((b) => /meta/i.test(b.textContent ?? ""));
    expect(metaButtons).toHaveLength(0);
  });

  it("Connect Twilio saves on the server (account, token, WhatsApp number), shows the server's refusal, and never shows the token", async () => {
    await render(<WhatsAppIntegrationPage />);
    await click(button("Connect Twilio"));
    expect(button("Connect")!.disabled).toBe(true);
    await setValue(document.body.querySelector("#wa-sid") as HTMLInputElement, "AC" + "1".repeat(32));
    await setValue(document.body.querySelector("#wa-token") as HTMLInputElement, "very-secret-token");
    await setValue(document.body.querySelector("#wa-number") as HTMLInputElement, "whatsapp:+1 (416) 555-0100");
    expect(button("Connect")!.disabled).toBe(false);
    api.saveMessagingConnection.mockRejectedValueOnce({ response: { data: { message: "That sender number is already used by another account." } } });
    await click(button("Connect"));
    expect(text()).toContain("already used by another account");
    expect(api.saveMessagingConnection).toHaveBeenCalledWith({ accountSid: "AC" + "1".repeat(32), authToken: "very-secret-token", whatsappFrom: "+14165550100" });
    api.saveMessagingConnection.mockResolvedValue({ connected: true });
    await click(button("Connect"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "WhatsApp connected" }));
    expect(text()).not.toContain("very-secret-token");
  });

  it("with a connection: the number comes from the server; Check Connection, Send Test Message and Disconnect all do real work", async () => {
    api.messagingSummary.mockResolvedValue(summary());
    api.testMessagingConnection.mockResolvedValue({ ok: false, message: "The messaging account did not accept the account id and token." });
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("+14165550002");
    await click(button("Check Connection"));
    expect(api.testMessagingConnection).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "The account did not answer", variant: "destructive" }));
    await click(button("Send Test Message"));
    expect(text()).toContain("Sends one real message to the number you type");
    expect(button("Send test message")).toBeTruthy();
    expect(button("Send test message")!.disabled).toBe(true); // no number typed yet
    confirmDialog.mockResolvedValue(false);
    await click(button("Disconnect"));
    expect(api.removeMessagingConnection).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValue(true);
    api.removeMessagingConnection.mockResolvedValue({ connected: false });
    await click(button("Disconnect"));
    expect(api.removeMessagingConnection).toHaveBeenCalled();
  });

  it("a paused sender is shown as Paused with its reason", async () => {
    api.messagingSummary.mockResolvedValue(summary({ whatsappPaused: true }));
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("Paused");
    expect(text()).toContain("Paused after repeated provider errors");
  });

  it("M6-FBUG-3: when a number is already connected the page cannot offer to connect another one (the server keeps one WhatsApp number and a second connect would replace it)", async () => {
    localStorage.setItem("tenant", JSON.stringify({ plan: "premium" }));
    api.messagingSummary.mockResolvedValue(summary());
    await render(<WhatsAppIntegrationPage />);
    expect(text()).toContain("+14165550002");
    expect(button("Connect Twilio")!.disabled).toBe(true);
  });
});

describe("QA M6: the WhatsApp button", () => {
  it("on a client record (no lead) it is disabled and its reason says where to go", async () => {
    api.messagingSummary.mockResolvedValue(summary());
    await render(<WhatsAppActionButton contactName="Acme" phoneNumber="+14165550123" />);
    const b = button("WhatsApp")!;
    expect(b.disabled).toBe(true);
    await act(async () => { b.click(); });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it("on a lead with a number and a connected sender it opens the real conversation (no chat simulator, no local storage)", async () => {
    api.messagingSummary.mockResolvedValue(summary());
    api.leadMessaging.mockResolvedValue({ leadId: "l1", hasNumber: true, doNotContact: false, requireConsent: true, enrollment: null, sms: { consent: { given: true, at: null, source: null }, enabled: true, senderSet: true, paused: false, optedOut: false, blockedByUser: false, wrongNumber: false }, whatsapp: { consent: { given: true, at: null, source: null }, enabled: true, senderSet: true, paused: false, optedOut: false, blockedByUser: false, wrongNumber: false, windowOpen: true } });
    api.conversation.mockResolvedValue({ items: [{ kind: "MESSAGE", id: "m1", at: "2026-12-09T15:00:00Z", channel: "WHATSAPP", direction: "INBOUND", text: "Hi, interested", status: "RECEIVED", sentBy: "LEAD" }], nextCursor: null });
    await render(<WhatsAppActionButton contactName="Ada" phoneNumber="+14165550123" leadId="l1" />);
    expect(button("WhatsApp")!.disabled).toBe(false);
    await click(button("WhatsApp"));
    expect(api.conversation).toHaveBeenCalled();
    expect(text()).toContain("Hi, interested");
    expect(localStorage.length).toBe(0);
  });

  it("on a lead with no WhatsApp sender it is disabled", async () => {
    api.messagingSummary.mockResolvedValue(summary({ whatsappFrom: null }));
    await render(<WhatsAppActionButton contactName="Ada" phoneNumber="+14165550123" leadId="l1" />);
    expect(button("WhatsApp")!.disabled).toBe(true);
  });
});

describe("QA M6 round 2: honest page, reachable explanation, lead number", () => {
  it("no plan claims team assignment, analytics, automation or multiple numbers; one connected number reads 1/1 with the replace warning", async () => {
    for (const plan of ["basic", "standard", "premium"]) {
      localStorage.setItem("tenant", JSON.stringify({ plan }));
      await act(async () => root.unmount()); container.remove(); document.body.innerHTML = "";
      container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
      api.messagingSummary.mockResolvedValue(summary());
      await render(<WhatsAppIntegrationPage />);
      const t = text().toLowerCase();
      for (const w of ["team assignment", "analytics", "multiple numbers", "automation ready", "automation support", "premium only", "upgrade anytime"]) expect([plan, w, t.includes(w)]).toEqual([plan, w, false]);
      if (plan !== "basic") {
        expect(text()).toContain("1/1");
        expect(text()).toContain("Connecting another would replace it");
        expect(button("Connect Twilio")!.disabled).toBe(true);
      }
    }
  });

  it("the client-record button explanation is reachable by keyboard and by tap: focusable wrapper, Enter and click show it, Escape hides it", async () => {
    api.messagingSummary.mockResolvedValue(summary());
    await render(<WhatsAppActionButton contactName="Acme" phoneNumber="+14165550123" />);
    const wrap = document.body.querySelector('[role="group"][tabindex="0"]') as HTMLElement;
    expect(wrap).toBeTruthy();
    expect(wrap.getAttribute("aria-label")).toContain("kept on the lead");
    const note = () => document.body.querySelector('[role="note"]') as HTMLElement;
    expect(note().hidden).toBe(true);
    await act(async () => { wrap.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(note().hidden).toBe(false);
    expect(note().textContent).toContain("kept on the lead");
    await act(async () => { wrap.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(note().hidden).toBe(true);
    await act(async () => { wrap.click(); });
    expect(note().hidden).toBe(false);
  });

  it("leadMessagingNumber: mobile first, blank mobile falls back to phone, nothing gives null", () => {
    expect(leadMessagingNumber({ mobileNo: "+1 416", phone: "+2" })).toBe("+1 416");
    expect(leadMessagingNumber({ mobileNo: "   ", phone: " +2 " })).toBe("+2");
    expect(leadMessagingNumber({ mobileNo: null, phone: "+2" })).toBe("+2");
    expect(leadMessagingNumber({ mobileNo: "", phone: "  " })).toBeNull();
    expect(leadMessagingNumber({})).toBeNull();
  });
});
