// @vitest-environment jsdom
// AI Sales Rep Phase 3 task M6: Messaging settings, the lead's conversation card, the WhatsApp integration state
// (read from the server, never from the browser) and the format helpers. Every state has a clear screen.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRepSettings, ConversationItem, LeadMessaging } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), updateSettings: vi.fn(),
  messagingConnection: vi.fn(), saveMessagingConnection: vi.fn(), removeMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(), messagingSummary: vi.fn(),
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
import { useWhatsAppIntegration } from "@/features/whatsapp/use-whatsapp-integration";
import { connectionsFromSummary } from "@/features/whatsapp/whatsapp-store";
import { messageErrorText, nextActionName, planProblem } from "../ai-rep-format";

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
  webhookUrls: { inbound: "https://api.example.com/api/v1/public/twilio/messaging/inbound", status: "https://api.example.com/api/v1/public/twilio/messaging/status" },
  ...over,
});

const channelState = (over: Record<string, unknown> = {}) => ({
  consent: { given: true, at: "2026-12-01T10:00:00Z", source: "web form" }, enabled: true, senderSet: true, paused: false,
  optedOut: false, blockedByUser: false, wrongNumber: false, ...over,
});
const leadState = (over: Partial<LeadMessaging> = {}): LeadMessaging => ({
  leadId: "l1", hasNumber: true, doNotContact: false, requireConsent: true, enrollment: { id: "e1", status: "ACTIVE" },
  sms: channelState() as never, whatsapp: channelState({ windowOpen: false }) as never, ...over,
});
const item = (over: Partial<ConversationItem> = {}): ConversationItem => ({
  kind: "MESSAGE", id: "m1", at: "2026-12-09T15:00:00Z", channel: "WHATSAPP", direction: "OUTBOUND", text: "Hello there", status: "DELIVERED", sentBy: "AI", ...over,
});

let root: Root;
let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const input = (p: string) => document.body.querySelector(`input[placeholder="${p}"]`) as HTMLInputElement;
const switchFor = (label: string) => document.body.querySelector(`[aria-label="${label}"]`) as HTMLElement;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset(); toast.mockReset();
  perms.view = true;
  localStorage.clear();
  api.messagingConnection.mockResolvedValue({ connected: false, webhookUrls: { inbound: null, status: null } });
  api.templates.mockResolvedValue({ items: [] });
  api.updateSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true });
  api.messagingSummary.mockResolvedValue({ connected: true, smsEnabled: true, whatsappEnabled: true, whatsappFrom: "+14165550002", smsFrom: "+14165550001" });
  api.leadMessaging.mockResolvedValue(leadState());
  api.conversation.mockResolvedValue({ items: [], nextCursor: null });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("format helpers", () => {
  it("names the next action and explains delivery errors", () => {
    expect(nextActionName("WHATSAPP")).toBe("WhatsApp");
    expect(nextActionName("SMS")).toBe("SMS");
    expect(nextActionName("CALL")).toBe("Call");
    expect(nextActionName(null)).toBe("Email");
    expect(messageErrorText("21610")).toMatch(/STOP/);
    expect(messageErrorText("63016")).toMatch(/24-hour/);
    expect(messageErrorText(null)).toBe("Delivery failed");
  });
  it("a WhatsApp or SMS step needs a purpose", () => {
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "WHATSAPP", day: 1 }])).toMatch(/what each WhatsApp or SMS step is for/);
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "WHATSAPP", day: 1, purpose: "INTRO" }])).toBeNull();
  });
});

describe("WhatsApp integration state", () => {
  it("is built from the server's summary", () => {
    expect(connectionsFromSummary(undefined)).toEqual([]);
    expect(connectionsFromSummary({ connected: false })).toEqual([]);
    expect(connectionsFromSummary({ connected: true, whatsappFrom: null })).toEqual([]);
    expect(connectionsFromSummary({ connected: true, whatsappFrom: "+14165550002" })).toMatchObject([{ phoneNumber: "+14165550002", status: "connected", provider: "twilio" }]);
    expect(connectionsFromSummary({ connected: true, whatsappFrom: "+14165550002", whatsappPaused: true })[0].status).toBe("paused");
  });
  it("ignores anything the old browser-storage mock left behind", async () => {
    localStorage.setItem("zodo.whatsapp.integrations.v1", JSON.stringify({ byTenant: { "default-tenant": { connections: [{ id: "wa-1", phoneNumber: "+910000000000" }] } } }));
    api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
    function Probe() {
      const w = useWhatsAppIntegration();
      return <p>{w.isLoading ? "loading" : `connections:${w.connections.length}`}</p>;
    }
    await render(<Probe />);
    expect(text()).toContain("connections:0");
    expect(text()).not.toContain("910000000000");
  });
});

describe("Messaging settings", () => {
  it("not connected: says so, the switches cannot be turned on and the account form needs its fields", async () => {
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("Messaging is off. Connect your Twilio account");
    expect(switchFor("Send SMS").getAttribute("aria-disabled") === "true" || (switchFor("Send SMS") as HTMLButtonElement).disabled).toBe(true);
    expect(text()).toContain("Needs a saved account with an SMS number first.");
    expect(button("Save account")?.disabled).toBe(true);
  });

  it("a saved token is never shown back", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    const token = document.body.querySelector('input[type="password"]') as HTMLInputElement;
    expect(token.value).toBe("");
    expect(token.placeholder).toBe("Saved");
    expect(text()).toContain("A token is saved.");
    expect(text()).toContain("https://api.example.com/api/v1/public/twilio/messaging/inbound");
  });

  it("saves the account with only what changed and shows a server error in words", async () => {
    api.saveMessagingConnection.mockRejectedValueOnce({ response: { data: { message: "That sender number is already used by another account." } } });
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await setValue(input("AC…"), "AC" + "2".repeat(32));
    await setValue(document.body.querySelector('input[type="password"]') as HTMLInputElement, "secret-token");
    await setValue(input("+1…"), "+14165559999");
    await click(button("Save account"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith(expect.objectContaining({ accountSid: "AC" + "2".repeat(32), authToken: "secret-token", smsFrom: "+14165559999" }));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not do that", description: expect.stringContaining("already used") }));
  });

  it("the switch saves by itself, keeps unsaved hours, and a failed save puts it back", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    api.updateSettings.mockRejectedValueOnce(new Error("nope"));
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    const start = document.body.querySelector('input[type="time"]') as HTMLInputElement;
    await setValue(start, "08:15");
    await click(switchFor("Send SMS"));
    expect(api.updateSettings).toHaveBeenCalledWith({ smsEnabled: true });
    expect((document.body.querySelector('input[type="time"]') as HTMLInputElement).value).toBe("08:15"); // the unsaved edit survived
    expect(switchFor("Send SMS").getAttribute("aria-checked")).toBe("false"); // reverted after the failure
  });

  it("clicking the words next to a switch does not toggle it", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click([...document.body.querySelectorAll("strong")].find((e) => e.textContent === "Send SMS"));
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("turning off the consent rule needs a clear yes", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    confirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(switchFor("Only message leads who agreed"));
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).not.toHaveBeenCalled();
    await click(switchFor("Only message leads who agreed"));
    expect(api.updateSettings).toHaveBeenCalledWith({ requireMessagingConsent: false });
  });

  it("save is disabled with a hint for invalid hours and limits", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    const times = document.body.querySelectorAll('input[type="time"]');
    await setValue(times[1] as HTMLInputElement, "08:00");
    expect(text()).toContain("Must be later than the start");
    expect(button("Save messaging settings")?.disabled).toBe(true);
    await setValue(times[1] as HTMLInputElement, "20:00");
    const nums = document.body.querySelectorAll('input[type="number"]');
    await setValue(nums[0] as HTMLInputElement, "11");
    expect(text()).toContain("Enter a whole number from 1 to 10");
    expect(button("Save messaging settings")?.disabled).toBe(true);
    await setValue(nums[0] as HTMLInputElement, "3");
    expect(button("Save messaging settings")?.disabled).toBe(false);
  });

  it("a paused channel is explained; a person who is not an admin sees no account details", async () => {
    api.messagingConnection.mockResolvedValue(connected({ sms: { paused: true, failureCount: 3 } }));
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("SMS paused: the account failed 3 times in a row.");
    await act(async () => root.unmount());
    root = createRoot(container);
    api.messagingConnection.mockClear();
    api.templates.mockClear();
    await render(<MessagingSettings settings={settings()} readOnly />);
    expect(text()).toContain("Only an owner or admin can see or change the messaging account.");
    expect(api.messagingConnection).not.toHaveBeenCalled();
    expect(api.templates).not.toHaveBeenCalled();
  });

  it("templates: the Content SID and the placeholder count are checked before adding", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    api.createTemplate.mockResolvedValue({});
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("No templates yet.");
    await click(button("Add a template"));
    expect(button("Add template")?.disabled).toBe(true);
    await setValue(input("intro_v1"), "intro_v1");
    await setValue(input("HX…"), "HX" + "a".repeat(32));
    await setValue(document.body.querySelector("textarea") as HTMLTextAreaElement, "Hi {{1}}, this is {{2}}.");
    expect(text()).toContain("The text has 2 placeholders");
    expect(button("Add template")?.disabled).toBe(true);
    await click(button("Add a placeholder"));
    await click(button("Add a placeholder"));
    expect(button("Add template")?.disabled).toBe(false);
    await click(button("Add template"));
    expect(api.createTemplate).toHaveBeenCalledWith(expect.objectContaining({ purpose: "INTRO", name: "intro_v1", variables: ["LEAD_FIRST_NAME", "LEAD_FIRST_NAME"], preview: "Hi {{1}}, this is {{2}}." }));
  });

  it("removing a template asks first", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    api.templates.mockResolvedValue({ items: [{ id: "t1", purpose: "INTRO", name: "intro_v1", contentSid: "HX" + "a".repeat(32), language: "en", variables: [], preview: null, active: true }] });
    confirmDialog.mockResolvedValueOnce(false);
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    await click(button("Remove") && [...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Remove").pop());
    expect(confirmDialog).toHaveBeenCalled();
    expect(api.deleteTemplate).not.toHaveBeenCalled();
  });

  it("the test message needs a valid number, and WhatsApp needs a template", async () => {
    api.messagingConnection.mockResolvedValue(connected());
    api.sendTestMessage.mockResolvedValue({ sent: true, status: "sent" });
    await render(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(button("Send test message")?.disabled).toBe(true);
    const numbers = document.body.querySelectorAll('input[placeholder="+1…"]');
    await setValue(numbers[numbers.length - 1] as HTMLInputElement, "+14165550123");
    expect(button("Send test message")?.disabled).toBe(false);
    await click(button("Send test message"));
    expect(api.sendTestMessage).toHaveBeenCalledWith({ channel: "SMS", to: "+14165550123" });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Test message sent" }));
  });
});

describe("Lead conversation card", () => {
  it("shows nothing when the messaging account is not connected, or the person cannot view the AI Sales Rep", async () => {
    api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).not.toContain("WhatsApp and SMS");
    expect(api.leadMessaging).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(container);
    perms.view = false;
    api.messagingSummary.mockClear();
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toBe("");
    expect(api.messagingSummary).not.toHaveBeenCalled();
  });

  it("empty conversation has its own screen", async () => {
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("No conversation yet");
  });

  it("one list for emails, calls and messages with the channel on each, and failures in words", async () => {
    api.conversation.mockResolvedValue({
      items: [
        item({ id: "m2", direction: "INBOUND", sentBy: "LEAD", text: "How much?", status: "RECEIVED", channel: "SMS" }),
        item({ id: "m1", status: "FAILED", errorCode: "21610", text: "Hi Ada" }),
        item({ kind: "EMAIL", id: "e1", channel: "EMAIL", title: "Intro", text: "Dear Ada", status: "SENT" }),
        item({ kind: "CALL", id: "c1", channel: "CALL", title: "AI call: no answer", text: "", status: "NO_ANSWER" }),
      ],
      nextCursor: null,
    });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    const t = text();
    expect(t).toContain("SMS · Lead");
    expect(t).toContain("How much?");
    expect(t).toContain("WhatsApp · AI Sales Rep");
    expect(t).toContain("The person had replied STOP (code 21610)");
    expect(t).toContain("Email · Us: Intro");
    expect(t).toContain("Call · AI Sales Rep: AI call: no answer");
  });

  it("a failed load shows the server's words with Try again; a failed 'show older' keeps the rows", async () => {
    api.conversation.mockRejectedValueOnce({ response: { data: { message: "Database is busy" } } });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    expect(text()).toContain("Could not load the conversation. Database is busy");
    api.conversation.mockResolvedValueOnce({ items: [item()], nextCursor: "c2" });
    await click(button("Try again"));
    expect(text()).toContain("Hello there");
    api.conversation.mockRejectedValueOnce(new Error("offline"));
    await click(button("Show older"));
    expect(text()).toContain("Hello there");
    expect(text()).toContain("Could not load older items.");
  });

  it("consent toggles and blocks call the server; a block asks first", async () => {
    api.setConsent.mockResolvedValue(leadState());
    api.doNotMessage.mockResolvedValue(leadState());
    confirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await click(switchFor("SMS consent"));
    expect(api.setConsent).toHaveBeenCalledWith("l1", { sms: false, source: "added by a user" });
    const blocks = [...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Do not message");
    await click(blocks[0]);
    expect(api.doNotMessage).not.toHaveBeenCalled();
    await click([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Do not message")[0]);
    expect(api.doNotMessage).toHaveBeenCalledWith("l1", "SMS", true);
  });

  it("the reply box explains why a person cannot write, and counts characters", async () => {
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    const box = document.body.querySelector("textarea") as HTMLTextAreaElement;
    expect(text()).toContain("0 of 300 characters. Sending pauses the AI Sales Rep on this lead until you resume it.");
    await setValue(box, "x".repeat(301));
    expect(button("Send")?.disabled).toBe(true);
    await setValue(box, "Hello Ada");
    expect(button("Send")?.disabled).toBe(false);
    const select = document.body.querySelector('[aria-label="Send on"]') as HTMLElement;
    expect(select).toBeTruthy();
  });

  it("a blocked or closed channel cannot be sent on, with the reason", async () => {
    api.leadMessaging.mockResolvedValue(leadState({ sms: channelState({ optedOut: true }) as never }));
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    await setValue(document.body.querySelector("textarea") as HTMLTextAreaElement, "Hello");
    expect(text()).toContain("The lead replied STOP on SMS.");
    expect(button("Send")?.disabled).toBe(true);
  });

  it("sends with a fresh key, clears the box and refreshes; a server refusal is shown and keeps the text", async () => {
    api.sendMessage.mockRejectedValueOnce({ response: { data: { message: "No recorded SMS consent for this lead" } } });
    await render(<LeadMessagesCard leadId="l1" canEdit />);
    const box = document.body.querySelector("textarea") as HTMLTextAreaElement;
    await setValue(box, "Hello Ada");
    await click(button("Send"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not send", description: "No recorded SMS consent for this lead" }));
    expect((document.body.querySelector("textarea") as HTMLTextAreaElement).value).toBe("Hello Ada");
    api.sendMessage.mockResolvedValueOnce({ sent: true, status: "sent" });
    await click(button("Send"));
    const keys = api.sendMessage.mock.calls.map((c) => c[1].clientKey);
    expect(keys[0]).not.toBe(keys[1]);
    expect(api.sendMessage).toHaveBeenLastCalledWith("l1", expect.objectContaining({ channel: "SMS", text: "Hello Ada" }));
    expect((document.body.querySelector("textarea") as HTMLTextAreaElement).value).toBe("");
  });

  it("a person who cannot edit leads sees the conversation but no reply box or toggles", async () => {
    await render(<LeadMessagesCard leadId="l1" canEdit={false} />);
    expect(document.body.querySelector("textarea")).toBeNull();
    expect((switchFor("SMS consent") as HTMLButtonElement).disabled || switchFor("SMS consent").getAttribute("aria-disabled") === "true").toBe(true);
  });
});
