// @vitest-environment jsdom
// Fix round 1 (M6): the lead messages card shows a load error instead of vanishing, explains a missing consent before
// sending, and marks emails of another mailbox.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadMessaging } from "../types";

const api = vi.hoisted(() => ({ messagingSummary: vi.fn(), leadMessaging: vi.fn(), conversation: vi.fn(), sendMessage: vi.fn(), setConsent: vi.fn(), doNotMessage: vi.fn() }));
vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog: vi.fn() }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));

import { LeadMessagesCard } from "./LeadMessagesCard";

const chan = (over: Record<string, unknown> = {}) => ({ consent: { given: true, at: null, source: null }, enabled: true, senderSet: true, paused: false, optedOut: false, blockedByUser: false, wrongNumber: false, repliedBefore: false, ...over });
const lead = (over: Partial<LeadMessaging> = {}): LeadMessaging => ({ leadId: "l1", hasNumber: true, doNotContact: false, requireConsent: true, enrollment: null, sms: chan() as never, whatsapp: chan({ windowOpen: true }) as never, ...over });

let root: Root; let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><LeadMessagesCard leadId="l1" canEdit /></MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label) as HTMLButtonElement | undefined;
const setText = async (value: string) => {
  const el = document.body.querySelector("textarea") as HTMLTextAreaElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.messagingSummary.mockResolvedValue({ connected: true, smsEnabled: true, whatsappEnabled: true });
  api.leadMessaging.mockResolvedValue(lead());
  api.conversation.mockResolvedValue({ items: [], nextCursor: null });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("fix: a failed summary request is shown, not hidden", () => {
  it("shows a load error with Try again, and the card appears after a successful retry", async () => {
    api.messagingSummary.mockRejectedValueOnce({ response: { data: { message: "Server is down" } } });
    await render();
    expect(text()).toContain("Could not check WhatsApp and SMS");
    expect(text()).toContain("Server is down");
    await act(async () => { button("Try again")!.click(); });
    await flush();
    expect(text()).toContain("WhatsApp and SMS");
    expect(text()).not.toContain("Could not check");
  });
  it("still renders nothing when messaging is simply not connected", async () => {
    api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
    await render();
    expect(container.textContent).toBe("");
  });
});

describe("fix: the reply box says before sending when the server would refuse", () => {
  it("no consent and the lead never wrote: reason shown and Send disabled", async () => {
    api.leadMessaging.mockResolvedValue(lead({ sms: chan({ consent: { given: false, at: null, source: null } }) as never }));
    await render();
    await setText("hello");
    expect(text()).toContain("No SMS consent is recorded");
    expect(button("Send")!.disabled).toBe(true);
  });
  it("no consent but the lead has written before: a person may reply", async () => {
    api.leadMessaging.mockResolvedValue(lead({ sms: chan({ consent: { given: false, at: null, source: null }, repliedBefore: true }) as never }));
    await render();
    await setText("hello");
    expect(text()).not.toContain("consent is recorded for this lead");
    expect(button("Send")!.disabled).toBe(false);
  });
  it("the consent rule switched off: no consent needed", async () => {
    api.leadMessaging.mockResolvedValue(lead({ requireConsent: false, sms: chan({ consent: { given: false, at: null, source: null } }) as never }));
    await render();
    await setText("hello");
    expect(button("Send")!.disabled).toBe(false);
  });
});

describe("fix: emails of another mailbox", () => {
  it("are shown as such, with a note instead of the text", async () => {
    api.conversation.mockResolvedValue({ items: [{ kind: "EMAIL", id: "e1", at: "2026-12-09T15:00:00Z", channel: "EMAIL", direction: "OUTBOUND", title: "Email from another mailbox", text: "", status: "SENT", restricted: true }], nextCursor: null });
    await render();
    expect(text()).toContain("Email from another mailbox");
    expect(text()).toContain("visible only in the owner's mailbox");
  });
});
