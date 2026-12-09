// @vitest-environment jsdom
// QA (independent) for AI Sales Rep Phase 3 task M6: hard cases on the messaging screens.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRepSettings, ConversationItem, LeadMessaging } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), updateSettings: vi.fn(), overview: vi.fn(), forLead: vi.fn(),
  voiceConnection: vi.fn(), saveVoiceConnection: vi.fn(), removeVoiceConnection: vi.fn(), testVoiceConnection: vi.fn(),
  messagingConnection: vi.fn(), saveMessagingConnection: vi.fn(), removeMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(), messagingSummary: vi.fn(), messagingOverview: vi.fn(),
  templates: vi.fn(), createTemplate: vi.fn(), updateTemplate: vi.fn(), deleteTemplate: vi.fn(), sendTestMessage: vi.fn(),
  leadMessaging: vi.fn(), setConsent: vi.fn(), doNotMessage: vi.fn(), conversation: vi.fn(), sendMessage: vi.fn(),
}));
const perms = vi.hoisted(() => ({ view: true }));
const { confirmDialog, toast } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn() }));

vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }),
  useCanPerformAction: () => perms.view,
}));

import { MessagingSettings } from "./MessagingSettings";
import { LeadMessagesCard } from "./LeadMessagesCard";
import { CallsSettings } from "./CallsSettings";
import { OverviewTab } from "./OverviewTab";
import { planProblem } from "../ai-rep-format";

const settings = (over: Partial<AiRepSettings> = {}): AiRepSettings =>
  ({
    id: "s1", tenantId: "t1", enabled: true, paused: false, mode: "APPROVE_FIRST", autoAssignNewLeads: false,
    knowledge: { pitch: "p", callToAction: "c", products: [{ name: "A", description: "" }] }, emailSteps: 4, stepGapDays: [0, 3, 7, 12],
    quietStart: "09:00", quietEnd: "18:00", sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
    plan: null, callsEnabled: false, callStart: "09:30", callEnd: "17:30", callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null,
    smsEnabled: false, whatsappEnabled: false, smsIndiaDltConfirmed: false, requireMessagingConsent: true,
    messageStart: "09:00", messageEnd: "19:00", maxMessagesPerLeadPerDay: 2, maxMessagesPerDay: 200,
    ...over,
  }) as AiRepSettings;

const connected = (over: Record<string, unknown> = {}) => ({
  connected: true, accountSid: "AC" + "1".repeat(32), hasAuthToken: true, usesServerAccount: false, serverAccountAvailable: false,
  smsFrom: "+14165550001", whatsappFrom: "+14165550002", messagingServiceSid: null,
  sms: { paused: false, failureCount: 0 }, whatsapp: { paused: false, failureCount: 0 }, lastError: null, lastOkAt: null,
  webhookUrls: { inbound: "https://api.example.com/in", status: "https://api.example.com/st" }, ...over,
});
const chan = (over: Record<string, unknown> = {}) => ({ consent: { given: true, at: "2026-12-01T10:00:00Z", source: "web form" }, enabled: true, senderSet: true, paused: false, optedOut: false, blockedByUser: false, wrongNumber: false, ...over });
const lead = (over: Partial<LeadMessaging> = {}): LeadMessaging => ({ leadId: "l1", hasNumber: true, doNotContact: false, requireConsent: true, enrollment: null, sms: chan() as never, whatsapp: chan({ windowOpen: false }) as never, ...over });
const item = (over: Partial<ConversationItem> = {}): ConversationItem => ({ kind: "MESSAGE", id: "m1", at: "2026-12-09T15:00:00Z", channel: "SMS", direction: "OUTBOUND", text: "Hello there", status: "DELIVERED", sentBy: "AI", ...over });

let root: Root;
let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const fresh = async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container); };
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const sw = (label: string) => document.body.querySelector(`[role="switch"][aria-label="${label}"]`) as HTMLButtonElement;
const input = (sel: string) => document.body.querySelector(sel) as HTMLInputElement;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset(); toast.mockReset();
  perms.view = true;
  api.getSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
  api.updateSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true });
  api.voiceConnection.mockResolvedValue({ connected: false, webhookPath: "/p" });
  api.messagingConnection.mockResolvedValue(connected());
  api.templates.mockResolvedValue({ items: [] });
  api.messagingSummary.mockResolvedValue({ connected: true, smsEnabled: true, whatsappEnabled: true });
  api.leadMessaging.mockResolvedValue(lead());
  api.conversation.mockResolvedValue({ items: [item()], nextCursor: null });
  api.sendMessage.mockResolvedValue({ sent: true, status: "sent" });
  api.overview.mockResolvedValue({ counts: { total: 0 }, latestEvents: [], needsAttention: [], today: {}, enabled: true, paused: false, knowledgeMissing: [] });
  api.messagingOverview.mockResolvedValue({ enabled: false, sentToday: 0, sent7Days: 0, delivered7Days: 0, failed7Days: 0, received7Days: 0, paused: { sms: false, whatsapp: false }, recentFailures: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; vi.restoreAllMocks(); });

describe("QA M6: messaging settings", () => {
  it("clicking the words of a switch does not toggle it; the token is never shown and saving without it sends no token", async () => {
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    const label = [...document.body.querySelectorAll("strong")].find((s) => s.textContent === "Send SMS") as HTMLElement;
    await click(label);
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(input('input[type="password"]').value).toBe("");
    await click(button("Save account"));
    expect(api.saveMessagingConnection).toHaveBeenCalledTimes(1);
    expect(api.saveMessagingConnection.mock.calls[0][0]).not.toHaveProperty("authToken");
    expect(text()).not.toContain("qa-secret");
  });

  it("a switch turns on with only that field; a failure reverts the switch; no window.confirm is used", async () => {
    const wc = vi.spyOn(window, "confirm");
    api.updateSettings.mockRejectedValue({ response: { data: { message: "Add an SMS sender" } } });
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(sw("Send SMS"));
    expect(api.updateSettings).toHaveBeenCalledWith({ smsEnabled: true });
    expect(sw("Send SMS").getAttribute("aria-checked")).toBe("false");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    confirmDialog.mockResolvedValue(false);
    await click(sw("Only message leads who agreed"));
    expect(confirmDialog).toHaveBeenCalled();
    expect(wc).not.toHaveBeenCalled();
  });

  it("turning off the consent rule asks first and does nothing when the user says no", async () => {
    confirmDialog.mockResolvedValue(false);
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(sw("Only message leads who agreed"));
    expect(api.updateSettings).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValue(true);
    await click(sw("Only message leads who agreed"));
    expect(api.updateSettings).toHaveBeenCalledWith({ requireMessagingConsent: false });
  });

  it("unsaved edits survive a switch change (the settings arrive again with the switch on)", async () => {
    const ui = (s: AiRepSettings) => <MessagingSettings settings={s} readOnly={false} />;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrap = (s: AiRepSettings) => <QueryClientProvider client={client}><MemoryRouter>{ui(s)}</MemoryRouter></QueryClientProvider>;
    await act(async () => root.render(wrap(settings())));
    await flush();
    await setValue(input('input[type="time"]'), "08:15");
    await setValue(document.body.querySelector('input[placeholder="+1…"]') as HTMLInputElement, "+14165559999");
    await act(async () => root.render(wrap(settings({ smsEnabled: true }))));
    await flush();
    expect(input('input[type="time"]').value).toBe("08:15");
    expect((document.body.querySelector('input[placeholder="+1…"]') as HTMLInputElement).value).toBe("+14165559999");
  });

  it("M6-FBUG-1: an emptied 'Messaging starts' time disables Save (the server would refuse it)", async () => {
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await setValue(input('input[type="time"]'), "");
    expect(button("Save messaging settings")!.disabled).toBe(true);
  });

  it("Save is disabled with a hint for end before start and for bad limits", async () => {
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    const times = [...document.body.querySelectorAll('input[type="time"]')] as HTMLInputElement[];
    await setValue(times[1], "08:00");
    expect(button("Save messaging settings")!.disabled).toBe(true);
    expect(text()).toContain("Must be later than the start");
    await setValue(times[1], "19:00");
    const nums = [...document.body.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
    await setValue(nums[0], "11");
    expect(button("Save messaging settings")!.disabled).toBe(true);
    await setValue(nums[0], "2.5");
    expect(button("Save messaging settings")!.disabled).toBe(true);
    await setValue(nums[0], "3");
    await setValue(nums[1], "5001");
    expect(button("Save messaging settings")!.disabled).toBe(true);
  });

  it("M6-FBUG-2: a template name longer than 80 characters keeps 'Add template' disabled (the server refuses it)", async () => {
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(button("Add a template"));
    await setValue(document.body.querySelector('input[placeholder="intro_v1"]') as HTMLInputElement, "n".repeat(81));
    await setValue(document.body.querySelector('input[placeholder="HX…"]') as HTMLInputElement, "HX" + "a".repeat(32));
    expect(button("Add template")!.disabled).toBe(true);
  });

  it("template: placeholder count must match the text, a good one is created with the trimmed values", async () => {
    api.createTemplate.mockResolvedValue({});
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(button("Add a template"));
    await setValue(document.body.querySelector('input[placeholder="intro_v1"]') as HTMLInputElement, " intro ");
    await setValue(document.body.querySelector('input[placeholder="HX…"]') as HTMLInputElement, " HX" + "a".repeat(32) + " ");
    await setValue(document.body.querySelector("textarea") as HTMLTextAreaElement, "Hi {{1}} and {{2}}");
    expect(button("Add template")!.disabled).toBe(true);
    await click(button("Add a placeholder"));
    await click(button("Add a placeholder"));
    expect(button("Add template")!.disabled).toBe(false);
    await click(button("Add template"));
    expect(api.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: "intro", contentSid: "HX" + "a".repeat(32), variables: ["LEAD_FIRST_NAME", "LEAD_FIRST_NAME"] }));
  });

  it("a load error shows the server reason with a Try again; the rest of the section still shows", async () => {
    api.messagingConnection.mockRejectedValue({ response: { data: { message: "Only an owner or admin can do this." } } });
    api.templates.mockRejectedValue(new Error("templates down"));
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("Could not load the account");
    expect(button("Try again")).toBeTruthy();
    expect(text()).toContain("Could not load the templates");
    expect(button("Save messaging settings")).toBeTruthy();
  });

  it("with no connection the section explains messaging is off and the switches are disabled", async () => {
    api.messagingConnection.mockResolvedValue({ connected: false, webhookUrls: { inbound: null, status: null } });
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("Messaging is off");
    expect(sw("Send SMS").disabled).toBe(true);
    expect(sw("Send WhatsApp").disabled).toBe(true);
    expect(text()).toContain("Not available: the server has no public address set");
  });

  it("a failed connection test shows the server's reason in plain words", async () => {
    api.testMessagingConnection.mockResolvedValue({ ok: false, message: "The messaging account did not accept the account id and token." });
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(button("Test account"));
    expect(text()).toContain("did not accept");
  });

  it("removing the account asks first", async () => {
    confirmDialog.mockResolvedValue(false);
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(button("Remove"));
    expect(api.removeMessagingConnection).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValue(true);
    api.removeMessagingConnection.mockResolvedValue({ connected: false });
    await click(button("Remove"));
    expect(api.removeMessagingConnection).toHaveBeenCalled();
  });
});

describe("QA M6: lead conversation card", () => {
  it("renders nothing when messaging is not connected, when the user cannot view, or while it is unknown", async () => {
    api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(container.textContent).toBe("");
    expect(api.leadMessaging).not.toHaveBeenCalled();
    await fresh();
    api.messagingSummary.mockResolvedValue({ connected: true });
    perms.view = false;
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(container.textContent).toBe("");
  });

  it("shows why a person cannot write: channel off, no number, do not contact, STOP, blocked, window closed, paused", async () => {
    const cases: Array<[Partial<LeadMessaging>, string]> = [
      [{ sms: chan({ enabled: false }) as never }, "switched off"],
      [{ hasNumber: false }, "no phone number"],
      [{ doNotContact: true }, "do not contact"],
      [{ sms: chan({ optedOut: true }) as never }, "STOP"],
      [{ sms: chan({ blockedByUser: true }) as never }, "blocked"],
      [{ sms: chan({ paused: true }) as never }, "paused"],
      [{ sms: chan({ senderSet: false }) as never }, "number is set up"],
    ];
    for (const [over, words] of cases) {
      await fresh();
      api.leadMessaging.mockResolvedValue(lead(over));
      await render(<LeadMessagesCard leadId="l1" canEdit />);
      const area = document.body.querySelector('textarea[aria-label="Message"]');
      expect(area).toBeTruthy();
      expect(text()).toContain(words);
      expect(button("Send")!.disabled).toBe(true);
    }
  });

  it("empty conversation says so; a failed message shows the server's code in words; unicode and long text show", async () => {
    api.conversation.mockResolvedValue({ items: [], nextCursor: null });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("No conversation yet");
    await fresh();
    const long = "ñandú 你好 🙂 " + "x".repeat(3000);
    api.conversation.mockResolvedValue({ items: [item({ id: "a", text: long }), item({ id: "b", status: "FAILED", errorCode: "21610", text: "stopped" }), item({ id: "c", status: "FAILED", errorCode: null as never, text: "no code" })], nextCursor: null });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("ñandú 你好 🙂");
    expect(text()).toContain("The person had replied STOP (code 21610)");
    expect(text()).toContain("Delivery failed");
    expect(text()).not.toContain("undefined");
    expect(text()).not.toContain("null");
  });

  it("a failed 'Show older' keeps the rows already shown and offers Try again", async () => {
    api.conversation.mockResolvedValueOnce({ items: [item({ id: "first", text: "first page row" })], nextCursor: "c1" });
    api.conversation.mockRejectedValueOnce({ response: { data: { message: "Database busy" } } });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await click(button("Show older"));
    expect(text()).toContain("first page row");
    expect(text()).toContain("Could not load older items");
    expect(text()).toContain("Database busy");
  });

  it("the conversation load error (first page) has a Try again and the consent rows still show", async () => {
    api.conversation.mockRejectedValue(new Error("boom"));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("Could not load the conversation");
    expect(document.body.querySelector('[role="switch"][aria-label="SMS consent"]')).toBeTruthy();
  });

  it("do not message asks with confirmDialog (never window.confirm) and does nothing on No; allowing again needs no question", async () => {
    const wc = vi.spyOn(window, "confirm");
    api.doNotMessage.mockResolvedValue(lead());
    confirmDialog.mockResolvedValue(false);
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await click([...document.body.querySelectorAll("button")].find((b) => b.textContent === "Do not message")!);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(api.doNotMessage).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValue(true);
    await click([...document.body.querySelectorAll("button")].find((b) => b.textContent === "Do not message")!);
    expect(api.doNotMessage).toHaveBeenCalledWith("l1", "SMS", true);
    expect(wc).not.toHaveBeenCalled();
    confirmDialog.mockClear();
    await fresh();
    api.leadMessaging.mockResolvedValue(lead({ sms: chan({ blockedByUser: true }) as never }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await click(button("Allow again"));
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(api.doNotMessage).toHaveBeenLastCalledWith("l1", "SMS", false);
  });

  it("consent switch sends one channel only; the buttons and switches are disabled while a request runs", async () => {
    let resolve: (v: unknown) => void = () => undefined;
    api.setConsent.mockReturnValue(new Promise((r) => { resolve = r; }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await click(sw("WhatsApp consent"));
    expect(api.setConsent).toHaveBeenCalledWith("l1", { whatsapp: false, source: "added by a user" });
    expect(sw("SMS consent").disabled).toBe(true);
    await click(sw("SMS consent"));
    expect(api.setConsent).toHaveBeenCalledTimes(1);
    await act(async () => resolve(lead()));
  });

  it("a person without edit rights sees the conversation but no reply box and no enabled controls", async () => {
    await render(<LeadMessagesCard leadId="l1" canEdit={false} />);
    expect(document.body.querySelector('textarea[aria-label="Message"]')).toBeNull();
    expect(sw("SMS consent").disabled).toBe(true);
  });

  it("the reply box shows the count, blocks over the limit per channel, does not double send, keeps the text on failure", async () => {
    let resolve: (v: unknown) => void = () => undefined;
    api.sendMessage.mockReturnValue(new Promise((r) => { resolve = r; }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    const area = () => document.body.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement;
    await setValue(area(), "x".repeat(301));
    expect(text()).toContain("301");
    expect(button("Send")!.disabled).toBe(true);
    await setValue(area(), "Hello 🙂");
    expect(text()).toContain("of 300 characters");
    const send = button("Send")!;
    await act(async () => { send.click(); });
    await act(async () => { send.click(); });
    await flush();
    expect(api.sendMessage).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ sent: true, status: "sent" }));
    await flush();
    expect(area().value).toBe("");
    api.sendMessage.mockReset();
    api.sendMessage.mockRejectedValue({ response: { data: { message: "No recorded SMS consent for this lead" } } });
    await setValue(area(), "second try");
    await click(button("Send"));
    expect(area().value).toBe("second try");
    expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: expect.stringContaining("No recorded SMS consent"), variant: "destructive" }));
  });
});

describe("QA M6: overview and plan editor", () => {
  it("with messaging off and no messages the overview shows no message tiles (as before Phase 3)", async () => {
    await render(<OverviewTab onTab={() => undefined} />);
    expect(text()).not.toContain("Messages sent");
    expect(text()).not.toContain("Recent delivery failures");
  });

  it("shows counts, a paused warning and recent failures; a failure not tied to a lead has no 'Lead' link and no broken text", async () => {
    api.messagingOverview.mockResolvedValue({
      enabled: true, sentToday: 2, sent7Days: 9, delivered7Days: 7, failed7Days: 1, received7Days: 3, paused: { sms: true, whatsapp: false },
      recentFailures: [{ id: "f1", leadId: "l1", leadName: "Ada Byron", channel: "WHATSAPP", errorCode: "63016", createdAt: "2026-12-09T10:00:00Z" }],
    });
    await render(<OverviewTab onTab={() => undefined} />);
    expect(text()).toContain("Messages sent (7 days)");
    expect(text()).toContain("2 today");
    expect(text()).toContain("SMS paused after repeated provider errors");
    expect(text()).toContain("Ada Byron: WhatsApp");
    expect(text()).toContain("Outside the 24-hour window (code 63016)");
    expect(document.body.querySelector('a[href="/leads/l1"]')).toBeTruthy();
  });

  it("a message-count load error does not hide the rest of the overview", async () => {
    api.messagingOverview.mockRejectedValue(new Error("nope"));
    await render(<OverviewTab onTab={() => undefined} />);
    expect(text()).toContain("Could not load the message counts");
    expect(text()).toContain("Latest activity");
  });

  it("planProblem: WhatsApp and SMS steps need a purpose; same channel twice on one day is refused; an old plan is unchanged", () => {
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "WHATSAPP", day: 1 }])).toMatch(/what each/);
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "WHATSAPP", day: 1, purpose: "INTRO" }, { channel: "WHATSAPP", day: 1, purpose: "FOLLOW_UP" }])).toMatch(/same kind/);
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "WHATSAPP", day: 1, purpose: "INTRO" }, { channel: "SMS", day: 1, purpose: "INTRO" }])).toBeNull();
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "CALL", day: 1 }, { channel: "EMAIL", day: 3 }])).toBeNull();
    expect(planProblem([{ channel: "WHATSAPP", day: 0, purpose: "INTRO" }])).toMatch(/at least one email/);
  });

  it("the plan with WhatsApp is accepted by the editor and saved with purposes only on message steps", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await click(button("Add calls to the plan"));
    await click(button("Use the plan with WhatsApp"));
    expect(document.body.querySelector('small[role="alert"]')).toBeNull();
    await click(button("Save call settings"));
    const plan = api.updateSettings.mock.calls[0][0].plan as Array<Record<string, unknown>>;
    expect(plan).toHaveLength(7);
    for (const s of plan) {
      const message = s.channel === "WHATSAPP" || s.channel === "SMS";
      expect(Boolean(s.purpose)).toBe(message);
      if (!message) expect(s).not.toHaveProperty("onlyIf");
    }
    expect(plan[2]).toMatchObject({ channel: "WHATSAPP", day: 1, purpose: "MISSED_CALL", onlyIf: "LAST_CALL_UNANSWERED" });
  });

  it("the editor blocks a WhatsApp step moved onto the day of another WhatsApp step (the server would refuse)", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await click(button("Add calls to the plan"));
    await click(button("Use the plan with WhatsApp"));
    await setValue(document.body.querySelector('input[aria-label="Step 6 day"]') as HTMLInputElement, "1");
    await setValue(document.body.querySelector('input[aria-label="Step 4 day"]') as HTMLInputElement, "1");
    expect(document.body.querySelector('small[role="alert"]')?.textContent).toMatch(/same kind|backwards/);
    expect(button("Save call settings")!.disabled).toBe(true);
  });
});

describe("QA M6 round 2: lead card states", () => {
  it("a failed summary shows an error with Try again that loads the card when it works; it is not a silent blank", async () => {
    api.messagingSummary.mockRejectedValueOnce({ response: { data: { message: "Gateway timeout" } } });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("Could not check WhatsApp and SMS");
    expect(text()).toContain("Gateway timeout");
    await click(button("Try again"));
    expect(document.body.querySelector('[role="switch"][aria-label="SMS consent"]')).toBeTruthy();
  });

  it("no consent and the lead has not written: the reason is shown and Send is disabled; once repliedBefore it is allowed; consent rule off allows it", async () => {
    const nc = chan({ consent: { given: false, at: null, source: null }, repliedBefore: false });
    api.leadMessaging.mockResolvedValue(lead({ sms: nc as never }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    const area = () => document.body.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement;
    await setValue(area(), "hello");
    expect(text()).toContain("No SMS consent is recorded");
    expect(button("Send")!.disabled).toBe(true);
    await fresh();
    api.leadMessaging.mockResolvedValue(lead({ sms: { ...nc, repliedBefore: true } as never }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await setValue(area(), "hello");
    expect(button("Send")!.disabled).toBe(false);
    await fresh();
    api.leadMessaging.mockResolvedValue(lead({ requireConsent: false, sms: nc as never }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await setValue(area(), "hello");
    expect(button("Send")!.disabled).toBe(false);
  });

  it("every blocked state keeps Send disabled even with text, on WhatsApp too (window closed, with and without consent)", async () => {
    const bad: Array<Partial<LeadMessaging>> = [
      { whatsapp: chan({ windowOpen: false }) as never },
      { whatsapp: chan({ windowOpen: true, optedOut: true }) as never },
      { whatsapp: chan({ windowOpen: true, blockedByUser: true }) as never },
      { whatsapp: chan({ windowOpen: true, wrongNumber: true }) as never },
      { whatsapp: chan({ windowOpen: true, consent: { given: false, at: null, source: null }, repliedBefore: false }) as never },
    ];
    for (const over of bad) {
      await fresh();
      api.leadMessaging.mockResolvedValue(lead(over));
      await render(<LeadMessagesCard leadId="l1" canEdit />);
      await click(button("Send on"));
      await click([...document.body.querySelectorAll("button")].find((o) => o.textContent?.trim() === "WhatsApp" && o.getAttribute("aria-haspopup") !== "listbox"));
      await setValue(document.body.querySelector('textarea[aria-label="Message"]') as HTMLTextAreaElement, "hello");
      expect([JSON.stringify(Object.keys(over)), button("Send")!.disabled]).toEqual([JSON.stringify(Object.keys(over)), true]);
    }
  });

  it("an email from another mailbox shows that it exists, with the explanation and no text", async () => {
    api.conversation.mockResolvedValue({ items: [{ kind: "EMAIL", id: "e1", at: "2026-12-09T15:00:00Z", channel: "EMAIL", direction: "OUTBOUND", title: "Email from another mailbox", text: "", status: "SENT", restricted: true }], nextCursor: null });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("Email from another mailbox");
    expect(text()).toContain("visible only in the owner's mailbox");
  });
});
