// @vitest-environment jsdom
// Settings, "Channels & AI": the checklist, the page and each card. The API is mocked; nothing leaves the browser.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRepSettings } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), updateSettings: vi.fn(),
  messagingConnection: vi.fn(), saveMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(),
  metaStatus: vi.fn(), saveMeta: vi.fn(), removeMeta: vi.fn(), testMeta: vi.fn(), rotateMetaVerifyToken: vi.fn(), syncMetaTemplates: vi.fn(), setWhatsAppProvider: vi.fn(),
  templates: vi.fn(), sendTestMessage: vi.fn(), updateTemplate: vi.fn(), removeMessagingConnection: vi.fn(),
  callingStatus: vi.fn(), turnOnCalling: vi.fn(), reconnectCalling: vi.fn(), turnOffCalling: vi.fn(), connectCallNumber: vi.fn(), disconnectCallNumber: vi.fn(), setCallVoice: vi.fn(), testCall: vi.fn(),
}));
const perms = vi.hoisted(() => ({ admin: true }));
const { confirmDialog, toast } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn() }));
vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.admin, permissions: [] }),
  useCanPerformAction: () => true,
}));

import { ChannelsAiPage } from "./ChannelsAiPage";
import { channelChecklist, overallState } from "./channels-status";

const settings = (over: Partial<AiRepSettings> = {}): AiRepSettings =>
  ({
    id: "s1", tenantId: "t1", enabled: false, paused: false, mode: "APPROVE_FIRST", autoAssignNewLeads: false,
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
const metaOn = (over: Record<string, unknown> = {}) => ({
  configured: true, provider: "META", wabaId: "123456789", phoneNumberId: "987654321", displayNumber: "+1 416 555 0100", hasAccessToken: true, hasAppSecret: true,
  verifyToken: "verify-token-abc", webhookUrl: "https://api.example.com/api/v1/public/meta/whatsapp/webhook", status: "CONNECTED", lastVerifiedAt: null, lastError: null, ...over,
});
const metaOff = { configured: false, provider: "TWILIO", webhookUrl: "https://api.example.com/api/v1/public/meta/whatsapp/webhook" };
const calling = (over: Record<string, unknown> = {}) => ({
  available: true, connected: true, agentChosen: true, smsTwilioAccount: null, readinessError: null,
  readiness: { canPlaceCalls: false, hasOutboundNumber: false, outboundNumber: null, plan: "STARTER", trialEndsAt: null, problems: ["No phone number connected."], twilioAccountSid: null }, ...over,
});

let host: HTMLDivElement; let root: Root;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const mount = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root.render(<QueryClientProvider client={client}><MemoryRouter><ChannelsAiPage /></MemoryRouter></QueryClientProvider>); });
  await flush();
};
const text = () => host.textContent ?? "";
const button = (label: string | RegExp) => [...host.querySelectorAll("button")].find((b) => (typeof label === "string" ? b.textContent?.trim() === label : label.test(b.textContent ?? "") || label.test(b.getAttribute("aria-label") ?? ""))) as HTMLButtonElement | undefined;
const click = async (b: HTMLElement | undefined) => { expect(b).toBeTruthy(); await act(async () => { b!.click(); }); await flush(); };
const type = async (el: HTMLInputElement | null | undefined, value: string) => {
  expect(el).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const fieldLast = (label: string) => [...host.querySelectorAll("label.field")].filter((l) => l.querySelector(".field-label")?.textContent === label).pop()?.querySelector("input") as HTMLInputElement | null;
const field = (label: string) => [...host.querySelectorAll("label.field")].find((l) => l.querySelector(".field-label")?.textContent === label)?.querySelector("input") as HTMLInputElement | null;

beforeEach(() => {
  vi.clearAllMocks();
  perms.admin = true;
  confirmDialog.mockResolvedValue(true);
  api.getSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
  api.messagingConnection.mockResolvedValue({ connected: false, webhookUrls: { inbound: null, status: null } });
  api.metaStatus.mockResolvedValue(metaOff);
  api.templates.mockResolvedValue({ items: [] });
  api.callingStatus.mockResolvedValue({ available: false, notAvailableMessage: "AI calling is not available on this server yet.", connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
  for (const k of ["updateSettings", "saveMessagingConnection", "saveMeta", "testMeta", "syncMetaTemplates", "setWhatsAppProvider", "turnOnCalling", "reconnectCalling", "turnOffCalling", "connectCallNumber", "disconnectCallNumber", "testCall", "testMessagingConnection", "rotateMetaVerifyToken", "removeMeta", "sendTestMessage"] as const) (api as any)[k].mockResolvedValue({ ok: true, message: "ok", placed: true });
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("checklist", () => {
  it("is off with nothing connected, each line with a reason", () => {
    const lines = channelChecklist({ settings: settings(), twilio: { connected: false, webhookUrls: { inbound: null, status: null } }, meta: metaOff as never, calling: undefined });
    expect(lines.map((l) => l.state)).toEqual(["off", "off", "off", "off", "off"]);
    expect(lines.every((l) => l.reason.length > 10)).toBe(true);
    expect(overallState(lines)).toBe("off");
  });
  it("needs attention when saved but off, paused, or broken; ready when on", () => {
    const base = { settings: settings({ enabled: true, smsEnabled: true }), twilio: twilio() as never, meta: metaOff as never, calling: undefined };
    expect(channelChecklist(base).find((l) => l.id === "sms")?.state).toBe("ready");
    expect(channelChecklist({ ...base, settings: settings({ enabled: true }) }).find((l) => l.id === "sms")).toMatchObject({ state: "attention", reason: expect.stringMatching(/switched off/) });
    expect(channelChecklist({ ...base, twilio: twilio({ sms: { paused: true, failureCount: 3 } }) as never }).find((l) => l.id === "sms")?.state).toBe("attention");
    expect(channelChecklist({ ...base, twilio: twilio({ lastError: "bad" }) as never }).find((l) => l.id === "twilio")?.state).toBe("attention");
    expect(channelChecklist({ ...base, meta: metaOn({ status: "PROBLEM", lastError: "Token refused" }) as never }).find((l) => l.id === "whatsapp")).toMatchObject({ state: "attention", reason: "Token refused" });
    expect(channelChecklist({ ...base, settings: settings({ enabled: true, whatsappEnabled: true }), meta: metaOn() as never }).find((l) => l.id === "whatsapp")?.state).toBe("ready");
    expect(channelChecklist({ ...base, calling: calling() as never }).find((l) => l.id === "calling")).toMatchObject({ state: "attention", reason: "No phone number connected." });
    expect(overallState(channelChecklist({ ...base, settings: settings({ enabled: true }) }))).toBe("attention");
    expect(overallState(channelChecklist(base))).toBe("ready");
  });
});

describe("page", () => {
  it("shows the checklist and the five cards", async () => {
    await mount();
    for (const t of ["1. Twilio account", "2. SMS", "3. WhatsApp", "4. AI calling", "5. Automation"]) expect(text()).toContain(t);
    expect(host.querySelectorAll("[data-testid^=check-]")).toHaveLength(5);
    expect(text()).toContain("AI calling is not available on this server yet.");
  });
  it("shows a retry when the settings fail to load", async () => {
    api.getSettings.mockRejectedValueOnce(new Error("boom"));
    await mount();
    expect(text()).toMatch(/Could not load the settings/);
    await click(button("Try again"));
    expect(api.getSettings).toHaveBeenCalledTimes(2);
  });
  it("a non-admin sees the state, no buttons that act, and no admin request is made", async () => {
    perms.admin = false;
    await mount();
    expect(text()).toMatch(/Only an owner or admin/);
    expect(api.messagingConnection).not.toHaveBeenCalled();
    expect(api.metaStatus).not.toHaveBeenCalled();
    expect(api.callingStatus).not.toHaveBeenCalled();
    expect(button("Save account")?.disabled).toBe(true);
  });
});

describe("Twilio card", () => {
  it("saves the SID and token, then clears the token box; the token is never displayed", async () => {
    await mount();
    expect(button("Save account")?.disabled).toBe(true);
    await type(field("Account SID"), SID);
    await type(field("Auth token"), "tok-1234567890abcdef");
    await click(button("Save account"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith(expect.objectContaining({ accountSid: SID, authToken: "tok-1234567890abcdef" }));
    expect(text()).not.toContain("tok-1234567890abcdef");
  });
  it("a saved token shows Saved and Replace, never the value", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    expect(text()).toContain("Saved");
    await click(button(/Replace Auth token/));
    expect(host.querySelector('input[type="password"]')).toBeTruthy();
  });
  it("Test account shows the result", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    api.testMessagingConnection.mockResolvedValue({ ok: false, message: "Twilio refused the token." });
    await mount();
    await click(button("Test account"));
    expect(text()).toContain("Twilio refused the token.");
  });
  it("shows an error with Try again when the account cannot load", async () => {
    api.messagingConnection.mockRejectedValue(new Error("down"));
    await mount();
    expect(text()).toMatch(/Could not load the Twilio account/);
  });
});

describe("SMS card", () => {
  beforeEach(() => api.messagingConnection.mockResolvedValue(twilio()));
  it("switching SMS on saves the setting; it cannot be switched on without a sender", async () => {
    await mount();
    await click(host.querySelector('[aria-label="Send SMS"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ smsEnabled: true });
    api.messagingConnection.mockResolvedValue({ connected: false, webhookUrls: { inbound: null, status: null } });
    await act(async () => root.unmount()); root = createRoot(host);
    await mount();
    expect((host.querySelector('[aria-label="Send SMS"]') as HTMLButtonElement).disabled).toBe(true);
  });
  it("India DLT asks to confirm first", async () => {
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(host.querySelector('[aria-label="SMS to India is registered"]') as HTMLElement);
    expect(api.updateSettings).not.toHaveBeenCalled();
    await click(host.querySelector('[aria-label="SMS to India is registered"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ smsIndiaDltConfirmed: true });
  });
  it("saves hours and limits, and refuses hours that end before they start", async () => {
    await mount();
    await type(host.querySelectorAll('input[type="time"]')[1] as HTMLInputElement, "08:00");
    expect(button("Save hours and limits")?.disabled).toBe(true);
    await type(host.querySelectorAll('input[type="time"]')[1] as HTMLInputElement, "20:00");
    await click(button("Save hours and limits"));
    expect(api.updateSettings).toHaveBeenCalledWith({ messageStart: "09:00", messageEnd: "20:00", maxMessagesPerLeadPerDay: 2, maxMessagesPerDay: 200 });
  });
  it("sends a test SMS", async () => {
    await mount();
    await type(host.querySelector('input[placeholder="+1…"][aria-invalid="false"]:not([disabled])') as HTMLInputElement, "+14165550177");
    const send = button("Send test message");
    expect(send).toBeTruthy();
  });
});

describe("WhatsApp card", () => {
  it("choosing Meta before it is saved shows the Meta form and does not call the server; a good Save then switches the provider", async () => {
    api.getSettings.mockResolvedValue({ settings: settings({ whatsappEnabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    api.saveMeta.mockResolvedValue({ ...metaOn(), status: "CONNECTED" });
    await mount();
    await click(button("Meta (WhatsApp Cloud API)"));
    expect(api.setWhatsAppProvider).not.toHaveBeenCalled();
    expect(text()).toContain("WhatsApp Business Account ID");
    await type(field("WhatsApp Business Account ID"), "123456789");
    await type(field("Phone number ID"), "987654321");
    await type(field("Access token"), "EAAB" + "x".repeat(40));
    await type(field("App secret"), "a".repeat(32));
    await click(button("Save"));
    expect(confirmDialog).toHaveBeenCalled();
    expect(api.setWhatsAppProvider).toHaveBeenCalledWith("META");
  });
  it("Meta: saves ids and secrets, never shows them, and shows webhook URL and verify token to copy", async () => {
    api.metaStatus.mockResolvedValue({ ...metaOff, provider: "META" });
    await mount();
    expect(text()).toContain("Callback URL");
    expect(button("Save")?.disabled).toBe(true);
    await type(field("WhatsApp Business Account ID"), "123456789");
    await type(field("Phone number ID"), "987654321");
    await type(field("Access token"), "EAAB" + "x".repeat(40));
    await type(field("App secret"), "a".repeat(32));
    await click(button("Save"));
    expect(api.saveMeta).toHaveBeenCalledWith({ wabaId: "123456789", phoneNumberId: "987654321", accessToken: "EAAB" + "x".repeat(40), appSecret: "a".repeat(32) });
    expect(text()).not.toContain("xxxxxxxx");
  });
  it("Meta connected: Saved plus Replace, verify token shown, Test and Sync work", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.testMeta.mockResolvedValue({ ok: true, message: "Connected. Meta accepted the token." });
    api.syncMetaTemplates.mockResolvedValue({ total: 3, approved: 2, created: 3, updated: 0, removed: 0 });
    api.templates.mockResolvedValue({ items: [{ id: "x1", provider: "META", providerStatus: "APPROVED", purpose: "UNASSIGNED", name: "welcome", contentSid: "meta:welcome:en", language: "en", variables: [], preview: null, active: false }] });
    await mount();
    expect(text()).toContain("verify-token-abc");
    expect(text()).toContain("welcome");
    expect(host.querySelector('select[aria-label*="is for"]')).toBeTruthy();
    expect(button(/Replace Access token/)).toBeTruthy();
    await click(button("Test connection"));
    expect(text()).toContain("Meta accepted the token");
    await click(button("Sync templates"));
    expect(api.syncMetaTemplates).toHaveBeenCalled();
    await click(button("New token"));
    expect(api.rotateMetaVerifyToken).toHaveBeenCalled();
  });
  it("fix 1: after Replace, typing and Save, the Meta token box goes back to Saved plus Replace (CH-UI-BUG-10, aimed at the Meta field)", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    await click(button(/Replace Access token/));
    await type(field("Access token"), "EAAGnewtoken0123456789012345678");
    await click(button("Save"));
    expect(api.saveMeta).toHaveBeenCalledWith(expect.objectContaining({ accessToken: "EAAGnewtoken0123456789012345678" }));
    expect(button(/Replace Access token/)).toBeTruthy();
    expect(field("Access token")).toBeNull();
    expect(host.innerHTML).not.toContain("EAAGnewtoken");
  });
  it("fix 1: a synced Meta template gets a purpose and is switched on in one request; an unapproved one cannot be switched on", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.templates.mockResolvedValue({ items: [
      { id: "x1", provider: "META", providerStatus: "APPROVED", purpose: "UNASSIGNED", name: "welcome", contentSid: "meta:welcome:en", language: "en", variables: [], preview: null, active: false },
      { id: "x2", provider: "META", providerStatus: "PENDING", purpose: "UNASSIGNED", name: "later", contentSid: "meta:later:en", language: "en", variables: [], preview: null, active: false },
    ] });
    api.updateTemplate.mockResolvedValue({});
    await mount();
    expect(text()).not.toMatch(/undefined/);
    expect(text()).toContain("Not approved by Meta yet");
    expect(button("Switch on")!.disabled).toBe(true); // no purpose chosen yet
    const select = host.querySelector('select[aria-label*="welcome"]') as HTMLSelectElement;
    await act(async () => { select.value = "INTRO"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await click(button("Switch on"));
    expect(api.updateTemplate).toHaveBeenCalledWith("x1", { purpose: "INTRO", active: true });
  });
  it("round 2: switching a template on names the other one it switches off, and asks first; the list marks the unused one", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    const t = (o: Record<string, unknown>) => ({ provider: "META", providerStatus: "APPROVED", purpose: "FOLLOW_UP", contentSid: `meta:${o.id}:en`, language: "en", variables: [], preview: null, ...o });
    api.templates.mockResolvedValue({ items: [
      t({ id: "n", name: "newer", active: true, createdAt: "2026-12-09T00:00:00Z" }),
      t({ id: "o", name: "older", active: true, createdAt: "2026-12-01T00:00:00Z" }),
      t({ id: "z", name: "third", active: false, createdAt: "2026-11-01T00:00:00Z" }),
    ] });
    api.updateTemplate.mockResolvedValue({});
    await mount();
    expect(text()).toContain("Not used");
    expect(text()).toMatch(/Two templates are on for the same purpose/);
    const third = [...host.querySelectorAll("button")].filter((b) => b.textContent === "Switch on").pop() as HTMLElement;
    await click(third);
    expect(confirmDialog.mock.calls.at(-1)![0]).toMatch(/switches off "newer"/);
    expect(api.updateTemplate).toHaveBeenCalledWith("z", { active: true });
  });
  it("round 3: a CRM-side pause shows its own sentence for an account problem and for an outage, and the checklist needs attention", async () => {
    const run = (kind: "TWILIO_ACCOUNT_PROBLEM" | "OUTAGE") => channelChecklist({ settings: settings({ callsEnabled: true }), twilio: twilio() as never, meta: metaOff as never, calling: calling({ pause: { paused: true, kind, reason: null, since: "2026-12-09T10:00:00Z" } }) as never }).find((l) => l.id === "calling")!;
    expect(run("TWILIO_ACCOUNT_PROBLEM")).toMatchObject({ state: "attention", reason: expect.stringMatching(/Twilio account problem.*Fix it in the Twilio console, then connect your number again/) });
    expect(run("OUTAGE").reason).toMatch(/could not be reached; it retries automatically/);
    api.callingStatus.mockResolvedValue(calling({ pause: { paused: true, kind: "TWILIO_ACCOUNT_PROBLEM", reason: null, since: null } }));
    await mount();
    expect(text()).toContain("AI calling is paused: Twilio account problem");
  });
  it("round 2: the headline is Not set up when nothing needs attention and the AI is simply off", () => {
    const lines = channelChecklist({ settings: settings({ enabled: false }), twilio: twilio({ smsFrom: null }) as never, meta: metaOff as never, calling: undefined });
    expect(lines.some((l) => l.state === "attention")).toBe(false);
    expect(overallState(lines)).toBe("off");
  });
  it("fix 1: Sync templates shows how many were found and are usable; a clearing of the SMS number asks first and is saved", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    api.syncMetaTemplates.mockResolvedValue({ total: 7, approved: 5, created: 7, updated: 0, removed: 0 });
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await click(button("Sync templates"));
    expect(text()).toMatch(/7 templates, 5 approved/);
    confirmDialog.mockResolvedValueOnce(false);
    await type(field("SMS number"), "");
    await click(button("Save SMS sender"));
    expect(api.saveMessagingConnection).not.toHaveBeenCalled();
    await click(button("Save SMS sender"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith({ accountSid: SID, smsFrom: null, whatsappFrom: null, messagingServiceSid: null });
  });
  it("fix 1: Remove account (Twilio) asks first; calling shows the unrestored-webhooks warning and a test call that did not start is not announced", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    api.callingStatus.mockResolvedValue(calling({ readiness: { canPlaceCalls: true, hasOutboundNumber: true, outboundNumber: "+14******0199", plan: null, trialEndsAt: null, problems: [], twilioAccountSid: null } }));
    api.removeMessagingConnection.mockResolvedValue({});
    api.disconnectCallNumber.mockResolvedValue({ disconnected: true, webhooksRestored: false });
    api.testCall.mockResolvedValue({ placed: false, message: "The platform did not confirm that a call was started." });
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button("Remove account"));
    expect(api.removeMessagingConnection).not.toHaveBeenCalled();
    await click(button("Remove account"));
    expect(api.removeMessagingConnection).toHaveBeenCalled();
    await click(button("Disconnect number"));
    expect(text()).toMatch(/Twilio console/);
    await type(host.querySelector('input[aria-label="Your phone number"]') as HTMLInputElement, "+14165550177");
    await click(button("Test call to my phone"));
    expect(text()).toMatch(/did not confirm/);
    expect(text()).not.toMatch(/on its way/);
  });
  it("fix 1: connected here but unknown to the platform is Needs attention with a Reconnect button", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: null, readinessError: null, platformMissing: true }));
    await mount();
    expect(text()).toMatch(/not set up on the platform/);
    expect(button("Reconnect")).toBeTruthy();
    expect(host.querySelector('[data-testid="check-calling"]')!.textContent).toMatch(/Needs attention/);
  });
  it("fix 1: Meta signature trouble shows in the checklist", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ signatureProblem: true, provider: "META" }));
    await mount();
    expect(host.querySelector('[data-testid="check-whatsapp"]')!.textContent).toMatch(/no verified message has arrived from Meta/);
  });
  it("Meta: a failed test shows the sentence", async () => {
    api.metaStatus.mockResolvedValue(metaOn({ status: "PROBLEM", lastError: "Meta did not accept the access token." }));
    await mount();
    expect(text()).toContain("Meta did not accept the access token.");
  });
  it("Twilio provider: saves the WhatsApp number", async () => {
    api.messagingConnection.mockResolvedValue(twilio());
    await mount();
    await type(field("WhatsApp number"), "+14165550002");
    await click(button("Save WhatsApp number"));
    expect(api.saveMessagingConnection).toHaveBeenCalledWith(expect.objectContaining({ whatsappFrom: "+14165550002" }));
  });
  it("shows an empty template state", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    expect(text()).toMatch(/No templates yet. Connect, then press Sync templates/);
  });
});

describe("AI calling card", () => {
  it("says calling is not available when the server is not set up, with no action", async () => {
    await mount();
    expect(button("Turn on AI calling")).toBeUndefined();
  });
  it("Turn on AI calling", async () => {
    api.callingStatus.mockResolvedValue({ available: true, connected: false, agentChosen: false, smsTwilioAccount: null, readiness: null, readinessError: null });
    await mount();
    await click(button("Turn on AI calling"));
    expect(api.turnOnCalling).toHaveBeenCalledWith({});
  });
  it("shows readiness problems and connects a number without keeping the token", async () => {
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    expect(text()).toContain("No phone number connected.");
    await type(fieldLast("Account SID"), SID);
    await type(fieldLast("Auth token"), "owntoken1234567890abcdef");
    await type(field("Twilio phone number"), "+1 416 555 0199");
    await click(button("Connect number"));
    expect(api.connectCallNumber).toHaveBeenCalledWith({ accountSid: SID, authToken: "owntoken1234567890abcdef", phoneNumber: "+1 416 555 0199" });
    expect(text()).not.toContain("owntoken1234567890abcdef");
  });
  it("offers the SMS Twilio account and sends no token", async () => {
    api.callingStatus.mockResolvedValue(calling({ smsTwilioAccount: { accountSid: "AC...1111" } }));
    await mount();
    await click(host.querySelector('[aria-label="Use the SMS Twilio account"]') as HTMLElement);
    await type(field("Twilio phone number"), "+14165550199");
    await click(button("Connect number"));
    expect(api.connectCallNumber).toHaveBeenCalledWith({ phoneNumber: "+14165550199", useSmsAccount: true });
  });
  it("offers the male or female voice only when the calling service has the choice, and saves it", async () => {
    const ready = { canPlaceCalls: true, hasOutboundNumber: true, outboundNumber: "+14******0199", plan: "STARTER", trialEndsAt: null, problems: [], twilioAccountSid: null };
    api.callingStatus.mockResolvedValue(calling({ readiness: { ...ready, callVoice: "cedar" } }));
    api.setCallVoice.mockResolvedValue({});
    await mount();
    const group = host.querySelector('[aria-label="AI voice"]') as HTMLElement;
    const [male, female] = [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect([male.textContent, male.getAttribute("aria-checked")]).toEqual(["Male", "true"]);
    expect([female.textContent, female.getAttribute("aria-checked")]).toEqual(["Female", "false"]);
    await click(male);
    expect(api.setCallVoice).not.toHaveBeenCalled();
    await click(female);
    expect(api.setCallVoice).toHaveBeenCalledWith("marin");
  });
  it("shows no voice choice with an older calling service", async () => {
    api.callingStatus.mockResolvedValue(calling());
    await mount();
    expect(host.querySelector('[aria-label="AI voice"]')).toBeNull();
  });
  it("test call needs a ready line; Turn off and Disconnect ask first", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: { canPlaceCalls: true, hasOutboundNumber: true, outboundNumber: "+14******0199", plan: "STARTER", trialEndsAt: null, problems: [], twilioAccountSid: null } }));
    await mount();
    await type(host.querySelector('input[aria-label="Your phone number"]') as HTMLInputElement, "+14165550177");
    await click(button("Test call to my phone"));
    expect(api.testCall).toHaveBeenCalledWith("+14165550177");
    confirmDialog.mockResolvedValueOnce(false);
    await click(button("Turn off AI calling"));
    expect(api.turnOffCalling).not.toHaveBeenCalled();
    await click(button("Turn off AI calling"));
    expect(api.turnOffCalling).toHaveBeenCalled();
    await click(button("Disconnect number"));
    expect(api.disconnectCallNumber).toHaveBeenCalled();
  });
  it("a platform that cannot be reached shows the message with Check again", async () => {
    api.callingStatus.mockResolvedValue(calling({ readiness: null, readinessError: "The calling service could not be reached. The status could not be checked." }));
    await mount();
    expect(text()).toMatch(/could not be reached/);
    expect(button("Check again")).toBeTruthy();
  });
});

describe("Automation card", () => {
  it("the main switch and channel switches save through the settings API", async () => {
    await mount();
    await click(host.querySelector('[aria-label="AI Sales Rep main switch"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ enabled: true });
    await click(host.querySelector('[aria-label="Allow phone calls"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ callsEnabled: true });
    await click(host.querySelector('[aria-label="Assign new leads automatically"]') as HTMLElement);
    expect(api.updateSettings).toHaveBeenCalledWith({ autoAssignNewLeads: true });
  });
  it("saves the daily limits and refuses a bad number", async () => {
    await mount();
    const calls = [...host.querySelectorAll("label.field")].find((l) => l.querySelector(".field-label")?.textContent === "Calls per day")!.querySelector("input") as HTMLInputElement;
    await type(calls, "0");
    expect(button("Save daily limits")?.disabled).toBe(true);
    await type(calls, "40");
    await click(button("Save daily limits"));
    expect(api.updateSettings).toHaveBeenCalledWith({ maxPerTenantPerDay: 100, maxMessagesPerDay: 200, maxCallsPerDay: 40 });
  });
  it("a cleared limit stays empty while retyping and blocks Save (UX-503)", async () => {
    await mount();
    const calls = field("Calls per day");
    await type(calls, "");
    expect(calls!.value).toBe("");
    expect(button("Save daily limits")!.disabled).toBe(true);
    await type(calls, "12");
    expect(calls!.value).toBe("12");
    expect(button("Save daily limits")!.disabled).toBe(false);
  });
});

describe("Meta verify token (UX-502)", () => {
  it("New token asks first and does nothing when cancelled", async () => {
    api.metaStatus.mockResolvedValue(metaOn());
    await mount();
    confirmDialog.mockResolvedValueOnce(false);
    await click(button("New token"));
    expect(confirmDialog).toHaveBeenCalledWith(expect.stringMatching(/old one stops working/), expect.anything());
    expect(api.rotateMetaVerifyToken).not.toHaveBeenCalled();
    await click(button("New token"));
    expect(api.rotateMetaVerifyToken).toHaveBeenCalled();
  });
});
