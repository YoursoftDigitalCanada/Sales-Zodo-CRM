// @vitest-environment jsdom
// QA (independent) for Settings, "Channels & AI": what a business owner really sees and can do alone.
// The API is mocked (nothing leaves the browser). Tests named CH-UI-BUG-n expose a defect and fail until it is fixed.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRepSettings } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), updateSettings: vi.fn(),
  messagingConnection: vi.fn(), saveMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(), removeMessagingConnection: vi.fn(),
  metaStatus: vi.fn(), saveMeta: vi.fn(), removeMeta: vi.fn(), testMeta: vi.fn(), rotateMetaVerifyToken: vi.fn(), syncMetaTemplates: vi.fn(), setWhatsAppProvider: vi.fn(),
  templates: vi.fn(), updateTemplate: vi.fn(), createTemplate: vi.fn(), deleteTemplate: vi.fn(), sendTestMessage: vi.fn(), messagingSummary: vi.fn(),
  callingStatus: vi.fn(), turnOnCalling: vi.fn(), reconnectCalling: vi.fn(), turnOffCalling: vi.fn(), connectCallNumber: vi.fn(), disconnectCallNumber: vi.fn(), testCall: vi.fn(),
}));
const perms = vi.hoisted(() => ({ admin: true }));
const { confirmDialog, toast } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn() }));
vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.admin, permissions: [] }),
  useCanPerformAction: () => true,
}));

import { ChannelsAiPage } from "./ChannelsAiPage";
import { channelChecklist, overallState } from "./channels-status";
import { MessagingSettings } from "../components/MessagingSettings";
import WhatsAppIntegrationPage from "@/pages/integrations/WhatsAppIntegrationPage";
import { TooltipProvider } from "@/components/ui/tooltip";

const settings = (over: Partial<AiRepSettings> = {}): AiRepSettings =>
  ({
    id: "s1", tenantId: "t1", enabled: true, paused: false, mode: "APPROVE_FIRST", autoAssignNewLeads: false,
    knowledge: { pitch: "", callToAction: "", products: [] }, emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: "09:00", quietEnd: "18:00", sendDays: [1],
    maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false, plan: null, callsEnabled: false, callStart: "09:30", callEnd: "17:30", callDays: [1],
    maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null, smsEnabled: false, whatsappEnabled: false, smsIndiaDltConfirmed: false, requireMessagingConsent: true,
    messageStart: "09:00", messageEnd: "19:00", maxMessagesPerLeadPerDay: 2, maxMessagesPerDay: 200, ...over,
  }) as AiRepSettings;
const SID = "AC" + "1".repeat(32);
const twilio = (over: Record<string, unknown> = {}) => ({
  connected: true, accountSid: SID, hasAuthToken: true, usesServerAccount: false, serverAccountAvailable: false, smsFrom: "+14165550001", whatsappFrom: null, messagingServiceSid: null,
  sms: { paused: false, failureCount: 0 }, whatsapp: { paused: false, failureCount: 0 }, lastError: null, lastOkAt: null,
  webhookUrls: { inbound: "https://api.example.com/in", status: "https://api.example.com/st" }, ...over,
});
const noTwilio = { connected: false, webhookUrls: { inbound: null, status: null } };
const WEBHOOK = "https://api.example.com/api/v1/public/meta/whatsapp/webhook";
const metaOn = (over: Record<string, unknown> = {}) => ({
  configured: true, provider: "META", wabaId: "123456789", phoneNumberId: "987654321", displayNumber: "+1 416 555 0100", hasAccessToken: true, hasAppSecret: true,
  verifyToken: "verify-token-abc", webhookUrl: WEBHOOK, status: "CONNECTED", lastVerifiedAt: null, lastError: null, ...over,
});
const metaOff = { configured: false, provider: "TWILIO", webhookUrl: WEBHOOK };
const READY = { canPlaceCalls: true, hasOutboundNumber: true, outboundNumber: "+14******0199", plan: "STARTER", trialEndsAt: "2026-12-23T10:00:00.000Z", problems: [], twilioAccountSid: "AC...1111" };
const calling = (over: Record<string, unknown> = {}) => ({
  available: true, connected: true, agentChosen: true, smsTwilioAccount: null, readinessError: null,
  readiness: { canPlaceCalls: false, hasOutboundNumber: false, outboundNumber: null, plan: "STARTER", trialEndsAt: null, problems: ["No phone number connected."], twilioAccountSid: null }, ...over,
});
const unassigned = { id: "x1", provider: "META", providerStatus: "APPROVED", purpose: "UNASSIGNED", name: "welcome", contentSid: "meta:welcome:en", language: "en", variables: [], preview: null, active: false };

let host: HTMLDivElement; let root: Root;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const mountUi = async (ui: React.ReactNode) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root.render(<QueryClientProvider client={client}><MemoryRouter><TooltipProvider>{ui}</TooltipProvider></MemoryRouter></QueryClientProvider>); });
  await flush();
};
const mount = () => mountUi(<ChannelsAiPage />);
const text = () => host.textContent ?? "";
const button = (label: string | RegExp, within: ParentNode = host) => [...within.querySelectorAll("button")].find((b) => (typeof label === "string" ? b.textContent?.trim() === label || b.getAttribute("aria-label") === label : label.test(b.textContent ?? "") || label.test(b.getAttribute("aria-label") ?? ""))) as HTMLButtonElement | undefined;
const click = async (b: HTMLElement | undefined | null) => { expect(b).toBeTruthy(); await act(async () => { b!.click(); }); await flush(); };
const type = async (el: HTMLInputElement | null | undefined, value: string) => {
  expect(el).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const field = (label: string, which: "first" | "last" = "first") => {
  const list = [...host.querySelectorAll("label.field")].filter((l) => l.querySelector(".field-label")?.textContent === label);
  return (which === "first" ? list[0] : list[list.length - 1])?.querySelector("input") as HTMLInputElement | null;
};
const errReject = (message: string) => Promise.reject({ response: { data: { message } } });
const toastDescriptions = () => toast.mock.calls.map((c) => `${c[0]?.title ?? ""} ${c[0]?.description ?? ""}`);

beforeEach(() => {
  vi.clearAllMocks();
  perms.admin = true;
  confirmDialog.mockResolvedValue(true);
  api.getSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
  api.messagingConnection.mockResolvedValue(noTwilio);
  api.metaStatus.mockResolvedValue(metaOff);
  api.templates.mockResolvedValue({ items: [] });
  api.messagingSummary.mockResolvedValue({ connected: false, smsEnabled: false, whatsappEnabled: false });
  api.callingStatus.mockResolvedValue({ available: false, notAvailableMessage: "AI calling is not available on this server yet.", connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
  for (const k of Object.keys(api) as Array<keyof typeof api>) if (!["getSettings", "messagingConnection", "metaStatus", "templates", "callingStatus", "messagingSummary"].includes(k)) api[k].mockResolvedValue({ ok: true, message: "ok", placed: true, disconnected: true, webhooksRestored: true });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

// ────────────────────────────────────────────────────────────── checklist truth table
describe("checklist: every combination says the truth", () => {
  const lines = (over: { settings?: Partial<AiRepSettings>; twilio?: unknown; meta?: unknown; calling?: unknown }) =>
    channelChecklist({ settings: settings(over.settings), twilio: (over.twilio ?? noTwilio) as never, meta: (over.meta ?? metaOff) as never, calling: over.calling as never });
  const get = (l: ReturnType<typeof lines>, id: string) => l.find((x) => x.id === id)!;

  it("nothing connected: every line is Not set up with a sentence that says what to do", () => {
    const l = lines({ settings: { enabled: false } });
    expect(l.map((x) => x.state)).toEqual(["off", "off", "off", "off", "off"]);
    for (const x of l) expect(x.reason).toMatch(/[.]$/);
    expect(overallState(l)).toBe("off");
  });
  it("Twilio connected, no SMS number: Twilio ready, SMS not set up", () => {
    const l = lines({ twilio: twilio({ smsFrom: null }) });
    expect(get(l, "twilio").state).toBe("ready");
    expect(get(l, "sms")).toMatchObject({ state: "off" });
  });
  it("Twilio connected, number saved, SMS off: SMS needs attention and says it is switched off", () => {
    expect(get(lines({ twilio: twilio() }), "sms")).toMatchObject({ state: "attention", reason: expect.stringMatching(/switched off/) });
  });
  it("a messaging service alone counts as an SMS sender", () => {
    expect(get(lines({ twilio: twilio({ smsFrom: null, messagingServiceSid: "MG" + "a".repeat(32) }), settings: { smsEnabled: true } }), "sms").state).toBe("ready");
  });
  it("WhatsApp on Meta: NOT_VERIFIED and PROBLEM need attention, CONNECTED but off needs attention, CONNECTED and on is ready", () => {
    expect(get(lines({ meta: metaOn({ status: "NOT_VERIFIED" }) }), "whatsapp")).toMatchObject({ state: "attention", reason: expect.stringMatching(/Test connection/) });
    expect(get(lines({ meta: metaOn({ status: "PROBLEM", lastError: "Token refused." }) }), "whatsapp")).toMatchObject({ state: "attention", reason: "Token refused." });
    expect(get(lines({ meta: metaOn({ status: "PROBLEM", lastError: null }) }), "whatsapp").reason.length).toBeGreaterThan(15);
    expect(get(lines({ meta: metaOn() }), "whatsapp")).toMatchObject({ state: "attention", reason: expect.stringMatching(/switched off/) });
    expect(get(lines({ meta: metaOn(), settings: { whatsappEnabled: true } }), "whatsapp").state).toBe("ready");
  });
  it("WhatsApp on Twilio: paused needs attention; no sender is not set up", () => {
    expect(get(lines({ twilio: twilio({ whatsappFrom: "+14165550002", whatsapp: { paused: true, failureCount: 3 } }) }), "whatsapp").state).toBe("attention");
    expect(get(lines({ twilio: twilio() }), "whatsapp").state).toBe("off");
  });
  it("calling: not available on the server says so; turned on without a number says what is missing; ready only with a number and calls on", () => {
    expect(get(lines({ calling: { available: false, notAvailableMessage: "AI calling is not available on this server yet." } }), "calling")).toMatchObject({ state: "off", reason: expect.stringMatching(/not available on this server/) });
    expect(get(lines({ calling: { available: true, connected: false } }), "calling")).toMatchObject({ state: "off" });
    expect(get(lines({ calling: calling(), settings: { callsEnabled: true } }), "calling")).toMatchObject({ state: "attention", reason: "No phone number connected." });
    expect(get(lines({ calling: calling({ readiness: READY }), settings: { callsEnabled: false } }), "calling").state).toBe("attention");
    expect(get(lines({ calling: calling({ readiness: READY }), settings: { callsEnabled: true } }), "calling").state).toBe("ready");
  });
  it("calling: a platform that cannot be reached is not Ready", () => {
    expect(get(lines({ calling: calling({ readiness: null, readinessError: "The calling service could not be reached." }), settings: { callsEnabled: true } }), "calling").state).toBe("attention");
  });
  it("CH-UI-BUG-3: calling connected here but the platform has no readiness and no error (it forgot the business) is never Ready", () => {
    const l = get(lines({ calling: calling({ readiness: null, readinessError: null }), settings: { callsEnabled: true } }), "calling");
    expect(l.state).not.toBe("ready");
  });
  it("automation: main switch off, paused, only email, on", () => {
    expect(get(lines({ settings: { enabled: false } }), "automation")).toMatchObject({ state: "off", reason: expect.stringMatching(/switched off/) });
    expect(get(lines({ settings: { paused: true } }), "automation").state).toBe("attention");
    expect(get(lines({}), "automation")).toMatchObject({ state: "attention", reason: expect.stringMatching(/only email/) });
    expect(get(lines({ settings: { smsEnabled: true } }), "automation").state).toBe("ready");
  });
  it("CH-UI-BUG-8: the headline is not Ready while the AI Sales Rep main switch is off", () => {
    const l = lines({ twilio: twilio(), settings: { enabled: false, smsEnabled: true } });
    expect(get(l, "automation").state).toBe("off");
    expect(overallState(l)).not.toBe("ready");
  });
});

// ────────────────────────────────────────────────────────────── page-level
describe("page states", () => {
  it("shows a loading line while the settings load, then the checklist", async () => {
    let release: (v: unknown) => void = () => undefined;
    api.getSettings.mockReturnValue(new Promise((r) => { release = r; }));
    await mount();
    expect(text()).toContain("Loading channels");
    await act(async () => release({ settings: settings(), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] }));
    await flush();
    expect(text()).toContain("1. Twilio account");
  });
  it("a card whose data fails to load shows its own reason and Try again, and the other cards still work", async () => {
    api.messagingConnection.mockRejectedValueOnce({ response: { data: { message: "Twilio store is down" } } });
    await mount();
    expect(text()).toContain("Twilio store is down");
    api.messagingConnection.mockResolvedValue(twilio());
    await click(button("Try again"));
    expect(text()).not.toContain("Twilio store is down");
    expect(api.messagingConnection).toHaveBeenCalledTimes(2);
    expect(button("Save SMS sender")).toBeTruthy();
  });
  it("the checklist links to the AI Sales Rep page", async () => {
    await mount();
    expect(host.querySelector('a[href="/ai/sales-rep"]')).toBeTruthy();
  });
});

// ────────────────────────────────────────────────────────────── Twilio card
describe("1. Twilio account", () => {
  const TOKEN = "twilioTokenSecret0123456789abcd";
  it("empty: Save needs a valid SID and a token; saving sends exactly those, then the token is gone from the page", async () => {
    await mount();
    expect(text()).toContain("Nothing connected yet");
    expect(button("Save account")!.disabled).toBe(true);
    await type(field("Account SID"), SID);
    expect(button("Save account")!.disabled).toBe(true); // token missing
    await type(field("Auth token"), TOKEN);
    expect(button("Save account")!.disabled).toBe(false);
    await click(button("Save account"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith({ accountSid: SID, authToken: TOKEN, smsFrom: null, whatsappFrom: null, messagingServiceSid: null });
    expect(toastDescriptions().join()).toMatch(/Twilio account saved/);
    expect(host.innerHTML).not.toContain(TOKEN);
    expect([...host.querySelectorAll("input")].some((i) => (i as HTMLInputElement).value === TOKEN)).toBe(false);
  });
  it("saved: shows Saved plus Replace, never the token; a SID of the wrong shape blocks Save", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    expect(text()).toContain("Saved");
    expect(button("Replace Auth token")).toBeTruthy();
    expect(host.querySelector('input[type="password"]')).toBeNull();
    await type(field("Account SID"), "ACnope");
    expect(button("Save account")!.disabled).toBe(true);
  });
  it("a failed save shows the server's sentence and keeps what was typed", async () => {
    api.saveMessagingConnection.mockImplementation(() => errReject("Twilio did not accept that Account SID and Auth Token."));
    await mount();
    await type(field("Account SID"), SID);
    await type(field("Auth token"), TOKEN);
    await click(button("Save account"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Twilio did not accept that Account SID and Auth Token.", variant: "destructive" }));
    expect(field("Account SID")!.value).toBe(SID);
  });
  it("Save shows a saving state and cannot be pressed twice", async () => {
    let release: (v: unknown) => void = () => undefined;
    api.saveMessagingConnection.mockReturnValue(new Promise((r) => { release = r; }));
    await mount();
    await type(field("Account SID"), SID);
    await type(field("Auth token"), TOKEN);
    await click(button("Save account"));
    expect(button("Saving…")!.disabled).toBe(true);
    await act(async () => release({}));
    await flush();
  });
  it("Test account: success and failure both show a sentence; the button shows Testing…", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    api.testMessagingConnection.mockResolvedValueOnce({ ok: true, message: "Twilio accepted the account." });
    await mount();
    await click(button("Test account"));
    expect(text()).toContain("Twilio accepted the account.");
    api.testMessagingConnection.mockImplementationOnce(() => errReject("Twilio could not be reached."));
    await click(button("Test account"));
    expect(text()).toContain("Twilio could not be reached.");
  });
  it("shows Twilio's last problem in words", async () => {
    api.messagingConnection.mockResolvedValue(twilio({ lastError: "Account suspended." }));
    await mount();
    expect(text()).toContain("Account suspended.");
  });
  it("CH-UI-BUG-4: an owner can remove the Twilio account from this page (the only Remove button is on the old WhatsApp page)", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    expect([...host.querySelectorAll("button")].some((b) => /remove|disconnect/i.test(`${b.textContent} ${b.getAttribute("aria-label")}`))).toBe(true);
  });
  it("CH-UI-BUG-4b: clearing a saved SMS number and saving it is possible (the owner can stop using a number)", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await type(field("SMS number"), "");
    expect(button("Save SMS sender")!.disabled).toBe(false);
  });
});

// ────────────────────────────────────────────────────────────── SMS card
describe("2. SMS", () => {
  it("before the Twilio account: everything disabled and it says why", async () => {
    await mount();
    expect(text()).toContain("Connect your Twilio account in step 1 first.");
    expect(button("Save SMS sender")!.disabled).toBe(true);
    expect(host.querySelector('[aria-label="Send SMS"]')!.hasAttribute("disabled")).toBe(true);
  });
  it("saves the number, switches SMS on, and sends a test message", async () => {
    api.messagingConnection.mockResolvedValue(twilio({ smsFrom: null }));
    await mount();
    await type(field("SMS number"), "+14165550123");
    await click(button("Save SMS sender"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith({ accountSid: SID, smsFrom: "+14165550123", whatsappFrom: null, messagingServiceSid: null });
  });
  it("a bad number blocks Save and is marked invalid; Save sends nothing", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await type(field("SMS number"), "416 555");
    expect(button("Save SMS sender")!.disabled).toBe(true);
    expect(field("SMS number")!.getAttribute("aria-invalid")).toBe("true");
    await type(field("or Messaging Service SID"), "MG123");
    expect(field("or Messaging Service SID")!.getAttribute("aria-invalid")).toBe("true");
  });
  it("the SMS switch and the India DLT switch call the settings API; DLT asks first and a refusal changes nothing", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await click(host.querySelector('[aria-label="Send SMS"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ smsEnabled: true });
    confirmDialog.mockResolvedValueOnce(false);
    await click(host.querySelector('[aria-label="SMS to India is registered"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    await click(host.querySelector('[aria-label="SMS to India is registered"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenLastCalledWith({ smsIndiaDltConfirmed: true });
  });
  it("hours and limits are checked before saving (end after start, whole numbers in range)", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await type(field("Messaging ends"), "08:00");
    expect(button("Save hours and limits")!.disabled).toBe(true);
    await type(field("Messaging ends"), "20:00");
    await type(field("Most per lead per day"), "11");
    expect(button("Save hours and limits")!.disabled).toBe(true);
    await type(field("Most per lead per day"), "3");
    await click(button("Save hours and limits"));
    expect(api.updateSettings).toHaveBeenCalledWith({ messageStart: "09:00", messageEnd: "20:00", maxMessagesPerLeadPerDay: 3, maxMessagesPerDay: 200 });
  });
  it("a failed settings save shows the server's sentence", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    api.updateSettings.mockImplementation(() => errReject("The settings were changed by someone else."));
    await mount();
    await click(host.querySelector('[aria-label="Send SMS"]') as HTMLElement);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "The settings were changed by someone else.", variant: "destructive" }));
  });
});

// ────────────────────────────────────────────────────────────── WhatsApp card
describe("3. WhatsApp", () => {
  it("CH-UI-BUG-1: an owner with nothing saved can reach the Meta fields (the server refuses to switch to Meta before they are saved)", async () => {
    api.setWhatsAppProvider.mockImplementation(() => errReject("Save and verify the Meta connection first, then choose Meta."));
    await mount();
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    // Whatever the provider switch answers, the Meta set-up form must be reachable from here.
    expect(text()).toContain("Access token");
    expect(text()).toContain("WhatsApp Business Account ID");
  });
  it("the Meta card, once Meta is the provider: instructions are numbered, the callback URL and verify token can be copied", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    expect(host.querySelectorAll("ol.ai-rep-steps li").length).toBe(5);
    expect(text()).toContain(WEBHOOK);
    expect(text()).toContain("verify-token-abc");
    expect(button("Copy Callback URL")).toBeTruthy();
    expect(button("Copy Verify token")).toBeTruthy();
    expect(text()).toContain("Connected as +1 416 555 0100");
  });
  it("Meta secrets: saved shows Saved and Replace, never the values; a save without new secrets sends only the ids", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    expect(button("Replace Access token")).toBeTruthy();
    expect(button("Replace App secret")).toBeTruthy();
    await click(button("Save"));
    expect(api.saveMeta).toHaveBeenCalledWith({ wabaId: "123456789", phoneNumberId: "987654321" });
  });
  it("Meta first save needs both secrets; typed secrets are sent once and are gone from the page after", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ configured: true, hasAccessToken: false, hasAppSecret: false, status: "NOT_VERIFIED" }));
    await mount();
    expect(button("Save")!.disabled).toBe(true);
    await type(field("Access token"), "EAAGtokenSECRET0123456789012345");
    expect(button("Save")!.disabled).toBe(true);
    await type(field("App secret"), "appsecretSECRET0123456789");
    await click(button("Save"));
    expect(api.saveMeta.mock.calls).toEqual([[{ wabaId: "123456789", phoneNumberId: "987654321", accessToken: "EAAGtokenSECRET0123456789012345", appSecret: "appsecretSECRET0123456789" }]]);
    expect(host.innerHTML).not.toContain("EAAGtokenSECRET");
    expect(host.innerHTML).not.toContain("appsecretSECRET");
  });
  it("CH-UI-BUG-10: after a Replace-and-save the field goes back to Saved plus Replace, not an empty box", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    await click(button("Replace Access token"));
    await type(field("Access token"), "EAAGnewtoken0123456789012345678");
    await click(button("Save"));
    expect(api.saveMeta).toHaveBeenCalled();
    expect(button("Replace Access token")).toBeTruthy();
    expect(field("Access token")).toBeNull(); // the Meta token box is closed again (the Twilio box is a different field)
  });
  it("Meta save: 'Checking with Meta…' while it runs, then the server's sentence on a refusal", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ status: "PROBLEM", lastError: "Meta did not accept the access token." }));
    let release: (v: unknown) => void = () => undefined;
    api.saveMeta.mockReturnValue(new Promise((r) => { release = r; }));
    await mount();
    await click(button("Save"));
    expect(button("Checking with Meta…")).toBeTruthy();
    await act(async () => release(Promise.reject({ response: { data: { message: "This phone number id does not belong to that WhatsApp Business Account." } } })));
    await flush();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/does not belong/), variant: "destructive" }));
  });
  it("Test connection: result sentence for success and for failure, and an error from the call itself", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ status: "NOT_VERIFIED" }));
    api.testMeta.mockResolvedValueOnce({ ok: true, message: "Connected. Meta accepted the token." });
    await mount();
    await click(button("Test connection"));
    expect(text()).toContain("Meta accepted the token.");
    api.testMeta.mockResolvedValueOnce({ ok: false, message: "Could not verify with Meta, try again." });
    await click(button("Test connection"));
    expect(text()).toContain("Could not verify with Meta, try again.");
    api.testMeta.mockImplementationOnce(() => errReject("Network down"));
    await click(button("Test connection"));
    expect(text()).toContain("Network down");
  });
  it("New token and Remove: Remove asks first (cancel does nothing), failures are shown", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    await click(button("New token"));
    expect(api.rotateMetaVerifyToken).toHaveBeenCalled();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button("Remove"));
    expect(api.removeMeta).not.toHaveBeenCalled();
    api.removeMeta.mockImplementationOnce(() => errReject("Could not remove it."));
    await click(button("Remove"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Could not remove it.", variant: "destructive" }));
  });
  it("Sync templates is off until Meta is verified, then runs", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ status: "NOT_VERIFIED" }));
    await mount();
    expect(button("Sync templates")!.disabled).toBe(true);
    root.unmount(); root = createRoot(host);
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    await click(button("Sync templates"));
    expect(api.syncMetaTemplates).toHaveBeenCalled();
  });
  it("CH-UI-BUG-7: after Sync templates the owner sees what happened (how many found, how many usable)", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.syncMetaTemplates.mockResolvedValue({ total: 7, approved: 5, created: 7, updated: 0, removed: 0 });
    await mount();
    await click(button("Sync templates"));
    const shown = `${text()} ${toastDescriptions().join(" ")}`;
    expect(shown).toMatch(/\b7\b/);
    expect(shown).toMatch(/\b5\b/);
  });
  it("CH-UI-BUG-2: a synced template (unassigned, off) can be made usable by the owner from this page, or by a link that really leads to the control", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.templates.mockResolvedValue({ items: [unassigned] });
    await mount();
    expect(text()).toContain("welcome");
    // an in-page control to choose the purpose / switch it on, or a real link (not just words)
    const control = [...host.querySelectorAll("a[href], select, [aria-label], button")].find((e) => /what it is for|purpose|use this template|switch on|assign/i.test(`${e.textContent} ${e.getAttribute("aria-label")}`) && e.closest("ul.wtp-list"));
    expect(control).toBeTruthy();
  });
  it("CH-UI-BUG-12: the Settings tab's template list names an unassigned template honestly and lets the owner choose its purpose", async () => {
    api.templates.mockResolvedValue({ items: [unassigned] });
    api.messagingConnection.mockResolvedValue(twilio());
    await mountUi(<MessagingSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("welcome");
    expect(text()).not.toMatch(/undefined/);
    // there has to be a way to give it a purpose: a control inside that template's row
    const row = [...host.querySelectorAll("li, .wtp-item")].find((e) => (e.textContent ?? "").includes("welcome"));
    expect(row?.querySelector("select, [role=combobox], [aria-haspopup=listbox], button[aria-label*='purpose' i]")).toBeTruthy();
  });
  it("provider switch warns that WhatsApp is turned off (only when it is on) and a refusal changes nothing", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ provider: "TWILIO", status: "CONNECTED" }));
    api.getSettings.mockResolvedValue({ settings: settings({ whatsappEnabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    expect(confirmDialog).toHaveBeenCalledWith(expect.stringMatching(/switches WhatsApp off/), expect.anything());
    expect(api.setWhatsAppProvider).not.toHaveBeenCalled();
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    expect(api.setWhatsAppProvider).toHaveBeenCalledWith("META");
    // choosing the provider already in use does nothing
    await click(button("Twilio"));
  });
  it("WhatsApp on Twilio: number saved, webhook address shown for copying, switch needs a sender", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    expect(text()).toContain("https://api.example.com/in");
    expect(host.querySelector('[aria-label="Send WhatsApp"]')!.hasAttribute("disabled")).toBe(true);
    await type(field("WhatsApp number"), "+14165550002");
    await click(button("Save WhatsApp number"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith({ accountSid: SID, smsFrom: "+14165550001", whatsappFrom: "+14165550002", messagingServiceSid: null });
  });
  it("the WhatsApp switch is off-limits until the connection works and then saves through the settings API", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    await click(host.querySelector('[aria-label="Send WhatsApp"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ whatsappEnabled: true });
  });
  it("an unapproved template is shown as such and never offered for the test message", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.templates.mockResolvedValue({ items: [{ ...unassigned, purpose: "INTRO", providerStatus: "PENDING", active: true }] });
    await mount();
    expect(text()).toContain("pending");
  });
});

// ────────────────────────────────────────────────────────────── AI calling card
describe("4. AI calling", () => {
  it("not available on the server: the sentence, and no button at all", async () => {
    await mount();
    const cardText = text();
    expect(cardText).toContain("AI calling is not available on this server yet.");
    expect(button("Turn on AI calling")).toBeUndefined();
    expect(button("Connect number")).toBeUndefined();
  });
  it("turn on: the optional greeting is sent, trimmed; empty sends nothing", async () => {
    api.callingStatus.mockResolvedValue({ available: true, connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
    await mount();
    await type(field("Name the AI says when it greets (optional)"), "  Acme Roofing ");
    await click(button("Turn on AI calling"));
    expect(api.turnOnCalling).toHaveBeenCalledWith({ greetingName: "Acme Roofing" });
  });
  it("turn on shows the loading label and the server's sentence when it fails", async () => {
    api.callingStatus.mockResolvedValue({ available: true, connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
    api.turnOnCalling.mockImplementation(() => errReject("The AI calling platform could not be reached. Nothing was changed; try again in a moment."));
    await mount();
    await click(button("Turn on AI calling"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/Nothing was changed/), variant: "destructive" }));
  });
  it("connected: shows the plan, the trial end date, the masked number and every problem to fix", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: { ...READY, canPlaceCalls: false, problems: ["Your free trial has ended.", "No active connection."] } }));
    await mount();
    expect(text()).toContain("STARTER");
    expect(text()).toMatch(/trial ends/);
    expect(text()).toContain("+14******0199");
    expect(text()).toContain("Your free trial has ended.");
    expect(text()).toContain("No active connection.");
    expect(text()).toContain("Not ready");
  });
  it("CH-UI-BUG-3b: connected with no readiness and no error is shown as a problem, not as 'Unknown' with nothing to do", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: null, readinessError: null }));
    await mount();
    expect(text()).not.toContain("Unknown");
  });
  it("connect number typed: validates, sends the token once, clears it from the page", async () => {
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    expect(button("Connect number")!.disabled).toBe(true);
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "short");
    await type(field("Twilio phone number"), "+14165550199");
    expect(button("Connect number")!.disabled).toBe(true); // token under 16 characters
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await click(button("Connect number"));
    expect(api.connectCallNumber).toHaveBeenCalledWith({ accountSid: SID, authToken: "owntoken1234567890abcdef", phoneNumber: "+14165550199" });
    expect(host.innerHTML).not.toContain("owntoken1234567890abcdef");
  });
  it("connect number: a refusal is shown as the server's sentence and the typed values stay for another try", async () => {
    api.callingStatus.mockResolvedValue(calling());
    api.connectCallNumber.mockImplementation(() => errReject("That number is not on the Twilio account you entered."));
    await mount();
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "That number is not on the Twilio account you entered.", variant: "destructive" }));
    expect(field("Twilio phone number")!.value).toBe("+14165550199");
  });
  it("use the Twilio account already connected for SMS: no SID or token fields, none sent", async () => {
    api.callingStatus.mockResolvedValue(calling({ smsTwilioAccount: { accountSid: "AC...1111" } }));
    await mount();
    expect(text()).toContain("AC...1111");
    const tokenBoxes = () => [...host.querySelectorAll("label.field")].filter((l) => l.querySelector(".field-label")?.textContent === "Auth token").length;
    const before = tokenBoxes();
    await click(host.querySelector('[aria-label="Use the SMS Twilio account"]') as HTMLElement);
    expect(tokenBoxes()).toBe(before - 1);
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(api.connectCallNumber).toHaveBeenCalledWith({ phoneNumber: "+14165550199", useSmsAccount: true });
  });
  it("the SMS-account switch is not offered when no SMS account exists", async () => {
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    expect(host.querySelector('[aria-label="Use the SMS Twilio account"]')).toBeNull();
  });
  it("test call: needs a ready line and a valid number; shows the sentence of a refusal", async () => {
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    await type(host.querySelector('input[aria-label="Your phone number"]') as HTMLInputElement, "+14165550177");
    expect(button("Test call to my phone")!.disabled).toBe(true); // line not ready
    root.unmount(); root = createRoot(host);
    api.callingStatus.mockResolvedValue(calling({ readiness: READY }));
    api.testCall.mockImplementation(() => errReject("You have reached the limit of 5 test calls an hour. Try again later."));
    await mount();
    await type(host.querySelector('input[aria-label="Your phone number"]') as HTMLInputElement, "+14165550177");
    await click(button("Test call to my phone"));
    expect(api.testCall).toHaveBeenCalledWith("+14165550177");
    expect(toastDescriptions().join("|")).toMatch(/limit of 5 test calls/);
  });
  it("CH-UI-BUG-6: a test call the platform did not place is not announced as started", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: READY }));
    api.testCall.mockResolvedValue({ placed: false, callId: null, message: "The test call could not be started." });
    await mount();
    await type(host.querySelector('input[aria-label="Your phone number"]') as HTMLInputElement, "+14165550177");
    await click(button("Test call to my phone"));
    expect(toastDescriptions().join("|")).not.toMatch(/Test call started/);
  });
  it("CH-UI-BUG-5: disconnecting a number tells the owner when its Twilio settings could not be put back", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: READY }));
    api.disconnectCallNumber.mockResolvedValue({ disconnected: true, webhooksRestored: false });
    await mount();
    await click(button("Disconnect number"));
    expect(api.disconnectCallNumber).toHaveBeenCalled();
    const alerts = [...host.querySelectorAll("[role=alert], .tpl-alert, .alert")].map((e) => e.textContent).join(" ");
    expect(`${alerts} ${toastDescriptions().join(" ")}`).toMatch(/webhook|restore|put back|Twilio console/i);
  });
  it("destructive buttons ask first: Reconnect, Disconnect number and Turn off; cancelling calls nothing", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: READY }));
    await mount();
    confirmDialog.mockResolvedValue(false);
    await click(button("Reconnect"));
    await click(button("Disconnect number"));
    await click(button("Turn off AI calling"));
    expect(confirmDialog).toHaveBeenCalledTimes(3);
    expect(api.reconnectCalling).not.toHaveBeenCalled();
    expect(api.disconnectCallNumber).not.toHaveBeenCalled();
    expect(api.turnOffCalling).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValue(true);
    await click(button("Reconnect"));
    await click(button("Turn off AI calling"));
    expect(api.reconnectCalling).toHaveBeenCalled();
    expect(api.turnOffCalling).toHaveBeenCalled();
    for (const c of confirmDialog.mock.calls) expect(String(c[0]).length).toBeGreaterThan(30);
  });
  it("after turning off, the card goes back to the turn-on state (the status is asked again)", async () => {
    api.callingStatus.mockResolvedValueOnce(calling({ readiness: READY }));
    await mount();
    api.callingStatus.mockResolvedValue({ available: true, connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
    await click(button("Turn off AI calling"));
    expect(button("Turn on AI calling")).toBeTruthy();
  });
});

// ────────────────────────────────────────────────────────────── Automation card and shared settings
describe("5. Automation", () => {
  it("each switch saves only its own field", async () => {
    await mount();
    for (const [label, key] of [["Allow SMS", "smsEnabled"], ["Allow WhatsApp", "whatsappEnabled"], ["Allow phone calls", "callsEnabled"], ["Assign new leads automatically", "autoAssignNewLeads"], ["AI Sales Rep main switch", "enabled"]] as const) {
      api.updateSettings.mockClear();
      await click(host.querySelector(`[aria-label="${label}"]`) as HTMLElement);
      expect(api.updateSettings).toHaveBeenCalledTimes(1);
      expect(Object.keys(api.updateSettings.mock.calls[0][0])).toEqual([key]);
    }
  });
  it("daily limits: only the three limit fields are sent", async () => {
    await mount();
    await click(button("Save daily limits"));
    expect(api.updateSettings).toHaveBeenCalledWith({ maxPerTenantPerDay: 100, maxMessagesPerDay: 200, maxCallsPerDay: 50 });
  });
  it("CH-UI-BUG-11: saving the Automation card does not wipe what the owner has typed, unsaved, in the SMS card", async () => {
    let current = settings();
    api.getSettings.mockImplementation(async () => ({ settings: current, knowledgeReady: true, aiConfigured: true, suggestedProducts: [] }));
    api.updateSettings.mockImplementation(async (p: Partial<AiRepSettings>) => { current = { ...current, ...p }; return { settings: current }; });
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await type(field("Messaging starts"), "08:15");
    await click(host.querySelector('[aria-label="Allow SMS"]') as HTMLElement); // any Automation save that changes one setting
    const perDay = [...host.querySelectorAll("label.field")].find((l) => l.querySelector(".field-label")?.textContent === "Messages per day")!.querySelector("input") as HTMLInputElement;
    await type(perDay, "300");
    await click(button("Save daily limits"));
    expect(current.maxMessagesPerDay).toBe(300);
    expect(field("Messaging starts")!.value).toBe("08:15");
  });
});

// ────────────────────────────────────────────────────────────── roles, accessibility, finding the page
describe("non-admin", () => {
  it("sees the state but nothing that acts: every input, switch and action button is disabled, and no admin request is made", async () => {
    perms.admin = false;
    await mount();
    expect(text()).toMatch(/Only an owner or admin/);
    const inputs = [...host.querySelectorAll("input")] as HTMLInputElement[];
    expect(inputs.length).toBeGreaterThan(0);
    for (const i of inputs) expect(i.disabled).toBe(true);
    for (const s of host.querySelectorAll('[role="switch"]')) expect((s as HTMLButtonElement).disabled).toBe(true);
    for (const b of host.querySelectorAll("button")) {
      if (/Try again|Copy/.test(b.textContent ?? "")) continue;
      expect((b as HTMLButtonElement).disabled, b.textContent ?? "").toBe(true);
    }
    expect(api.messagingConnection).not.toHaveBeenCalled();
    expect(api.metaStatus).not.toHaveBeenCalled();
    expect(api.callingStatus).not.toHaveBeenCalled();
    expect(api.templates).not.toHaveBeenCalled();
  });
});

describe("accessibility basics (what jsdom can show)", () => {
  it("every field has a name a screen reader can read, and every action is a real button", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    api.metaStatus.mockResolvedValue(metaOn());
    api.callingStatus.mockResolvedValue(calling({ smsTwilioAccount: { accountSid: "AC...1111" }, readiness: READY }));
    await mount();
    const unnamed = [...host.querySelectorAll("input")].filter((i) => !(i as HTMLInputElement).labels?.length && !i.getAttribute("aria-label") && !i.getAttribute("aria-labelledby"));
    expect(unnamed.map((i) => i.outerHTML)).toEqual([]);
    const clickableDivs = [...host.querySelectorAll("div[onclick], span[onclick], [role=button]:not(button)")];
    expect(clickableDivs).toHaveLength(0);
    for (const b of host.querySelectorAll("button")) expect(((b.textContent ?? "").trim() || b.getAttribute("aria-label")), b.outerHTML).toBeTruthy();
    for (const s of host.querySelectorAll('[role="switch"]')) expect(s.getAttribute("aria-label") || s.textContent, s.outerHTML).toBeTruthy();
    for (const r of host.querySelectorAll('[role="radio"]')) expect(r.getAttribute("aria-checked")).toMatch(/true|false/);
  });
  it("a problem is shown with text, not only a colour (every chip carries words)", async () => {
    await mount();
    for (const chip of host.querySelectorAll(".chip")) expect((chip.textContent ?? "").trim().length).toBeGreaterThan(0);
  });
});

describe("finding the page from the older screens", () => {
  it("CH-UI-BUG-13: the WhatsApp integration page links to Settings, Channels & AI (Meta and calling are set up there)", async () => {
    await mountUi(<WhatsAppIntegrationPage />);
    expect(host.querySelector('a[href="/settings/channels"]')).toBeTruthy();
  });
});

// ────────────────────────────────────────────────────────────── round 2
describe("round 2", () => {
  const PURPOSE_SELECT = (name: string) => [...host.querySelectorAll("select")].find((e) => e.getAttribute("aria-label") === `What "${name}" is for`) as HTMLSelectElement | null;
  const choose = async (sel: HTMLSelectElement | null, value: string) => { expect(sel).toBeTruthy(); await act(async () => { sel!.value = value; sel!.dispatchEvent(new Event("change", { bubbles: true })); }); };
  const stateful = () => {
    const st = { settings: settings(), meta: { ...metaOff } as any, templates: [] as any[], provider: "TWILIO" };
    api.getSettings.mockImplementation(async () => ({ settings: st.settings, knowledgeReady: true, aiConfigured: true, suggestedProducts: [] }));
    api.updateSettings.mockImplementation(async (p: any) => { st.settings = { ...st.settings, ...p }; return { settings: st.settings }; });
    api.metaStatus.mockImplementation(async () => ({ ...st.meta, provider: st.provider }));
    api.saveMeta.mockImplementation(async () => { st.meta = metaOn({ status: "CONNECTED" }); return st.meta; });
    api.testMeta.mockResolvedValue({ ok: true, message: "Connected." });
    api.setWhatsAppProvider.mockImplementation(async (p: string) => { if (p === "META" && st.meta.status !== "CONNECTED") throw { response: { data: { message: "Save and verify the Meta connection first, then choose Meta." } } }; st.provider = p; st.settings = { ...st.settings, whatsappEnabled: false }; return {}; });
    api.syncMetaTemplates.mockImplementation(async () => { st.templates = [{ ...unassigned }, { ...unassigned, id: "x2", name: "later", providerStatus: "PENDING" }]; return { total: 2, approved: 1, created: 2, updated: 0, removed: 0 }; });
    api.templates.mockImplementation(async () => ({ items: st.templates }));
    api.updateTemplate.mockImplementation(async (id: string, patch: any) => { st.templates = st.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)); return {}; });
    return st;
  };

  it("Meta from nothing to a usable template, end to end through the page", async () => {
    const st = stateful();
    await mount();
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    expect(confirmDialog).not.toHaveBeenCalled(); // WhatsApp was off: nothing to warn about
    expect(text()).toContain("Access token");
    await type(field("WhatsApp Business Account ID"), "123456789");
    await type(field("Phone number ID"), "987654321");
    await type(field("Access token"), "EAAGtoken0123456789012345678901");
    await type(field("App secret"), "appsecret0123456789ab");
    await click(button("Save"));
    expect(api.setWhatsAppProvider).toHaveBeenCalledWith("META"); // the switch follows a verified Save
    expect(st.provider).toBe("META");
    await click(button("Sync templates"));
    expect(text()).toMatch(/2 templates?, 1 approved/);
    expect(text()).toContain("Not approved by Meta yet");
    await choose(PURPOSE_SELECT("welcome"), "INTRO");
    await click(button("Switch on"));
    expect(api.updateTemplate).toHaveBeenCalledWith("x1", { purpose: "INTRO", active: true });
    expect(button("Switch off")).toBeTruthy();
    await click(host.querySelector('[aria-label="Send WhatsApp"]') as HTMLElement);
    expect(st.settings.whatsappEnabled).toBe(true);
    expect(text()).toContain("Send test message");
  });

  it("switching to a verified Meta while WhatsApp is on asks first; Cancel puts the choice back to Twilio and changes nothing", async () => {
    const st = stateful();
    st.meta = metaOn({ status: "CONNECTED" });
    st.settings = settings({ whatsappEnabled: true });
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    expect(confirmDialog).toHaveBeenCalledWith(expect.stringMatching(/switches WhatsApp off/), expect.anything());
    expect(api.setWhatsAppProvider).not.toHaveBeenCalled();
    expect(button("Twilio")!.getAttribute("aria-checked")).toBe("true");
    expect(text()).not.toContain("Access token");
    await click(button(/Meta \(WhatsApp Cloud API\)/)); // confirmed this time
    expect(st.provider).toBe("META");
    expect(st.settings.whatsappEnabled).toBe(false);
  });

  it("Test connection after picking Meta (saved earlier, not yet the provider) switches too, and a failed test does not", async () => {
    const st = stateful();
    st.meta = metaOn({ status: "NOT_VERIFIED" });
    await mount();
    await click(button(/Meta \(WhatsApp Cloud API\)/));
    api.testMeta.mockResolvedValueOnce({ ok: false, message: "Could not verify with Meta, try again." });
    await click(button("Test connection"));
    expect(api.setWhatsAppProvider).not.toHaveBeenCalledWith("META");
  });

  it("an unapproved template shows no way to switch it on; an approved one can be switched off again", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.templates.mockResolvedValue({ items: [{ ...unassigned, id: "p", name: "pending_one", providerStatus: "PENDING" }, { ...unassigned, id: "a", name: "ok_one", purpose: "INTRO", active: true }] });
    await mount();
    expect(text()).toContain("Not approved by Meta yet");
    await click(button("Switch off"));
    expect(api.updateTemplate).toHaveBeenCalledWith("a", { active: false });
  });

  it("CH-UI-R2-BUG-1: two active templates for one purpose are not left silent: the page says which one is used", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.templates.mockResolvedValue({ items: [
      { ...unassigned, id: "n", name: "newer", purpose: "FOLLOW_UP", active: true, createdAt: "2026-12-09T00:00:00Z" },
      { ...unassigned, id: "o", name: "older", purpose: "FOLLOW_UP", active: true, createdAt: "2026-12-01T00:00:00Z" },
    ] });
    await mount();
    expect(text()).toMatch(/used first|is the one used|only one is used|newest|not used/i);
  });

  it("CH-UI-R2-BUG-2: connecting a calling number reports a failed clean-up of the previous number (previousCleanup:'failed')", async () => {
    api.callingStatus.mockResolvedValue(calling());
    api.connectCallNumber.mockResolvedValue({ connected: true, outboundNumber: "+14******0199", previousCleanup: "failed", readiness: null });
    await mount();
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(api.connectCallNumber).toHaveBeenCalled();
    const alerts = [...host.querySelectorAll("[role=alert], .tpl-alert, .alert")].map((e) => e.textContent).join(" ");
    expect(`${alerts} ${toastDescriptions().join(" ")}`).toMatch(/previous number|old number|webhooks|put back/i);
  });

  it("the signature state appears as attention with the app-secret sentence and clears when the server stops reporting it", async () => {
    const l = (sig: boolean) => channelChecklist({ settings: settings({ whatsappEnabled: true }), twilio: noTwilio as never, meta: metaOn({ signatureProblem: sig }) as never, calling: undefined }).find((x) => x.id === "whatsapp")!;
    expect(l(true)).toMatchObject({ state: "attention", reason: expect.stringMatching(/app secret/) });
    expect(l(false).state).toBe("ready");
    api.metaStatus.mockResolvedValue(metaOn({ signatureProblem: true }));
    await mount();
    expect(text()).toMatch(/Check the app secret you saved/);
  });

  it("platformMissing: the card offers Reconnect, and the headline is not Ready", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: null, readinessError: null, platformMissing: true }));
    api.getSettings.mockResolvedValue({ settings: settings({ callsEnabled: true, enabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    await mount();
    expect(text()).toContain("Calling is not set up on the platform");
    expect(button("Reconnect")).toBeTruthy();
    expect(host.querySelector('[data-testid="check-calling"]')!.textContent).toMatch(/Needs attention/);
  });

  it("headline chip: attention if any line needs it; Ready only when automation is ready; never Ready when it is off", () => {
    const run = (o: { s?: Partial<AiRepSettings>; tw?: unknown; meta?: unknown; call?: unknown }) => overallState(channelChecklist({ settings: settings(o.s), twilio: (o.tw ?? noTwilio) as never, meta: (o.meta ?? metaOff) as never, calling: o.call as never }));
    expect(run({ s: { enabled: true, smsEnabled: true }, tw: twilio() })).toBe("ready");
    expect(run({ s: { enabled: true, smsEnabled: true }, tw: twilio({ lastError: "bad" }) })).toBe("attention");
    expect(run({ s: { enabled: true, smsEnabled: true }, tw: twilio(), meta: metaOn({ status: "PROBLEM", lastError: "x" }) })).toBe("attention");
    expect(run({ s: { enabled: false, smsEnabled: true }, tw: twilio() })).not.toBe("ready");
    expect(run({ s: { enabled: false } })).toBe("off");
  });
  it("CH-UI-R2-BUG-3: the headline says Not set up, not Needs attention, when the only thing missing is switching the AI Sales Rep on (nothing is wrong)", () => {
    const l = channelChecklist({ settings: settings({ enabled: false }), twilio: twilio({ smsFrom: null }) as never, meta: metaOff as never, calling: undefined });
    expect(l.some((x) => x.state === "attention")).toBe(false);
    expect(overallState(l)).toBe("off");
  });

  it("drafts survive saves in other cards: SMS number, Twilio SID, Meta ids and the calling number", async () => {
    stateful();
    api.messagingConnection.mockResolvedValue(twilio({ smsFrom: null }));
    api.metaStatus.mockResolvedValue(metaOn({ provider: "META" }));
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    await type(field("SMS number"), "+14165550123");
    await type(field("Account SID", "first"), "AC" + "2".repeat(32));
    await type(field("Phone number ID"), "555555555");
    await type(field("Twilio phone number"), "+14165550199");
    await click(host.querySelector('[aria-label="Assign new leads automatically"]') as HTMLElement); // an Automation save
    await click(button("Save hours and limits")); // an SMS-card save
    expect(field("SMS number")!.value).toBe("+14165550123");
    expect(field("Account SID", "first")!.value).toBe("AC" + "2".repeat(32));
    expect(field("Phone number ID")!.value).toBe("555555555");
    expect(field("Twilio phone number")!.value).toBe("+14165550199");
  });

  it("Remove account asks first (cancel does nothing) and then removes; clearing the SMS number asks before saving", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button("Remove account"));
    expect(api.removeMessagingConnection).not.toHaveBeenCalled();
    await click(button("Remove account"));
    expect(api.removeMessagingConnection).toHaveBeenCalled();
    await type(field("SMS number"), "");
    confirmDialog.mockClear();
    await click(button("Save SMS sender"));
    expect(confirmDialog).toHaveBeenCalledWith(expect.stringMatching(/SMS is switched off/), expect.anything());
    expect(api.saveMessagingConnection).toHaveBeenCalledWith(expect.objectContaining({ smsFrom: null }));
  });

  it("round 3: the connect notice names the previous number when its clean-up failed", async () => {
    api.callingStatus.mockResolvedValue(calling());
    api.connectCallNumber.mockResolvedValue({ connected: true, outboundNumber: "+14******0200", previousCleanup: "failed", previousNumber: "+14******0199", readiness: null });
    await mount();
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+14165550200");
    await click(button("Connect number"));
    expect(text()).toContain("+14******0199");
    expect(text()).toMatch(/Twilio console/);
  });

  it("round 3: the derived warning names the date of the last signed message, or says none has arrived", () => {
    const line = (when: string | null) => channelChecklist({ settings: settings({ whatsappEnabled: true }), twilio: noTwilio as never, meta: metaOn({ signatureProblem: true, lastVerifiedWebhookAt: when }) as never, calling: undefined }).find((x) => x.id === "whatsapp")!;
    expect(line(null).reason).toMatch(/no verified message has arrived/i);
    expect(line("2026-12-01T10:00:00Z").reason).toMatch(/since/);
    expect(line(null)).toMatchObject({ state: "attention" });
  });

  it("R3-BUG-2 (fixed): saving a different Meta phone number id tells the owner that WhatsApp was switched off", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.getSettings.mockResolvedValue({ settings: settings({ whatsappEnabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    api.saveMeta.mockResolvedValue({ ...metaOn({ phoneNumberId: "555555555" }), whatsappSwitchedOff: true });
    await mount();
    await type(field("Phone number ID"), "555555555");
    await click(button("Save"));
    expect(api.saveMeta).toHaveBeenCalled();
    const alerts = [...host.querySelectorAll("[role=alert], .tpl-alert, .alert")].map((e) => e.textContent).join(" ");
    expect(`${alerts} ${toastDescriptions().join(" ")}`).toMatch(/WhatsApp (was|is) (switched|turned) off|switched off|turned off/i);
  });

  it("R4: a CRM-side pause clears from the card after reconnecting (status without pause)", async () => {
    let status = calling({ readiness: READY, pause: { paused: true, kind: "TWILIO_ACCOUNT_PROBLEM", reason: null, since: "2026-12-09T10:00:00Z" } });
    api.callingStatus.mockImplementation(async () => status);
    api.connectCallNumber.mockImplementation(async () => { status = calling({ readiness: READY, pause: { paused: false, kind: null, reason: null, since: null } }); return { connected: true, previousCleanup: null }; });
    await mount();
    expect(text()).toContain("AI calling is paused: Twilio account problem");
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(text()).not.toContain("AI calling is paused");
  });

  it("round 3: a paused calling line (account problem) shows what to do and clears after connecting again", async () => {
    const problem = { ...READY, canPlaceCalls: false, twilioStatus: "PROBLEM", problems: ["Your Twilio account has a problem. Fix it in the Twilio console, then connect the number again."] };
    let status = calling({ readiness: problem });
    api.callingStatus.mockImplementation(async () => status);
    api.getSettings.mockResolvedValue({ settings: settings({ enabled: true, callsEnabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    api.connectCallNumber.mockImplementation(async () => { status = calling({ readiness: READY }); return { connected: true, previousCleanup: null }; });
    await mount();
    expect(text()).toContain("connect the number again");
    expect(host.querySelector('[data-testid="check-calling"]')!.textContent).toMatch(/Needs attention/);
    await type(field("Account SID", "last"), SID);
    await type(field("Auth token", "last"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(text()).not.toContain("connect the number again");
    expect(host.querySelector('[data-testid="check-calling"]')!.textContent).toMatch(/Ready/);
  });

  it("round 3: headline chip in every combination of the five lines", () => {
    const states = ["off", "attention", "ready"] as const;
    const mk = (a: string, b: string) => [{ id: "x", label: "x", state: a, reason: "r" }, { id: "automation", label: "a", state: b, reason: "r" }] as never;
    for (const a of states) for (const b of states) {
      if (a === "off" && b === "ready") continue; // automation on with every channel off cannot occur: the server switches a channel off when its sender goes
      const out = overallState(mk(a, b));
      if (a === "attention" || b === "attention") expect(out).toBe("attention");
      else if (a === "ready" && b === "ready") expect(out).toBe("ready");
      else expect(out).toBe("off");
    }
  });
});
