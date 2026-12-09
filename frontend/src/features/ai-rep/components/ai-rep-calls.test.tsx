// @vitest-environment jsdom
// AI Sales Rep Phase 2 task C6: Calls settings, the lead card's calls list and
// "Do not call", and the call drawer. Every state has a clear screen.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiRepCall, AiRepSettings } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(), updateSettings: vi.fn(), forLead: vi.fn(), enroll: vi.fn(), stop: vi.fn(),
  calls: vi.fn(), call: vi.fn(), recording: vi.fn(), doNotCall: vi.fn(),
  voiceConnection: vi.fn(), saveVoiceConnection: vi.fn(), removeVoiceConnection: vi.fn(), testVoiceConnection: vi.fn(),
  pauseAll: vi.fn(), resumeAll: vi.fn(),
}));
const perms = vi.hoisted(() => ({ isOwnerOrAdmin: true }));
const { confirmDialog, toast, updateLead } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn(), updateLead: vi.fn() }));

vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/features/leads", () => ({ updateLead }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.isOwnerOrAdmin, permissions: [] }),
  useCanPerformAction: () => true,
}));

import { LeadAiCard } from "./LeadAiCard";
import { CallsSettings } from "./CallsSettings";
import { CallDetailDrawer } from "./CallDetailDrawer";
import { callResultLabel, durationText, planProblem } from "../ai-rep-format";

const settings = (over: Partial<AiRepSettings> = {}): AiRepSettings =>
  ({
    id: "s1", tenantId: "t1", enabled: true, paused: false, mode: "APPROVE_FIRST", autoAssignNewLeads: false,
    knowledge: { pitch: "p", callToAction: "c", products: [{ name: "A", description: "" }] }, emailSteps: 4, stepGapDays: [0, 3, 7, 12],
    quietStart: "09:00", quietEnd: "18:00", sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
    plan: null, callsEnabled: false, callStart: "09:30", callEnd: "17:30", callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null,
    ...over,
  }) as AiRepSettings;

const call = (over: Partial<AiRepCall> = {}): AiRepCall => ({
  id: "c1", enrollmentId: "e1", leadId: "l1", attempt: 1, toNumber: "+14165550123", status: "COMPLETED", salesOutcome: "INTERESTED", callbackAt: null,
  durationSeconds: 143, summary: "Wants a quote", nextAction: "Send a quote", sentiment: "positive", hasRecording: true, resultHandledAt: "2026-12-09T15:00:00Z",
  salesCallId: "sc1", startedAt: "2026-12-09T14:55:00Z", endedAt: "2026-12-09T14:57:23Z", ...over,
});

let root: Root;
let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const typeInto = async (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const inputWithPlaceholder = (p: string) => document.body.querySelector(`input[placeholder="${p}"]`) as HTMLInputElement;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset(); toast.mockReset(); updateLead.mockReset();
  perms.isOwnerOrAdmin = true;
  api.getSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
  api.forLead.mockResolvedValue({ enrollment: null, events: [] });
  api.voiceConnection.mockResolvedValue({ connected: false, webhookPath: "/api/v1/public/ai-rep/voice-events/t1" });
  api.updateSettings.mockResolvedValue({ settings: settings(), knowledgeReady: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("format helpers", () => {
  it("words and durations", () => {
    expect(callResultLabel({ status: "COMPLETED", salesOutcome: "CALLBACK_REQUESTED" })).toBe("Asked for a call back");
    expect(callResultLabel({ status: "NO_ANSWER", salesOutcome: null })).toBe("No answer");
    expect(callResultLabel({ status: "WEIRD", salesOutcome: null })).toBe("Unknown");
    expect(durationText(143)).toBe("2:23");
    expect(durationText(null)).toBe("-");
  });
  it("plan rules match the server", () => {
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "CALL", day: 1 }])).toBeNull();
    expect(planProblem([])).toMatch(/at least one step/);
    expect(planProblem([{ channel: "EMAIL", day: 1 }])).toMatch(/day 0/);
    expect(planProblem([{ channel: "EMAIL", day: 0 }, { channel: "CALL", day: 5 }, { channel: "EMAIL", day: 2 }])).toMatch(/backwards/);
    expect(planProblem([{ channel: "CALL", day: 0 }])).toMatch(/at least one email/);
  });
});

describe("Calls settings", () => {
  it("no connection: says so, calls cannot be switched on, and the key field is empty", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("Connect the AI calling service below");
    expect(text()).toContain("Not connected");
    const toggle = document.body.querySelector('[role="switch"][aria-label="Make phone calls"]') as HTMLButtonElement;
    expect(toggle.disabled || toggle.getAttribute("aria-disabled") === "true").toBe(true);
    expect(text()).toContain("Emails only");
  });

  it("saving the connection sends the address, key and secret, then clears the fields", async () => {
    api.saveVoiceConnection.mockResolvedValue({ connected: true, baseUrl: "https://voice.example.com", enabled: true, hasApiKey: true, hasWebhookSecret: true, failureCount: 0, lastError: null, lastOkAt: null, webhookPath: "/x" });
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    expect(button("Save connection")?.disabled).toBe(true);
    await typeInto(inputWithPlaceholder("https://voice.example.com"), "https://voice.example.com");
    const [key, secret] = [...document.body.querySelectorAll('input[type="password"]')] as HTMLInputElement[];
    await typeInto(key, "k-1");
    await typeInto(secret, "s-1");
    await click(button("Save connection"));
    expect(api.saveVoiceConnection).toHaveBeenCalledWith({ baseUrl: "https://voice.example.com", apiKey: "k-1", webhookSecret: "s-1" });
    expect(key.value).toBe("");
  });

  it("a saved connection never shows the key; the test button shows the answer", async () => {
    api.voiceConnection.mockResolvedValue({ connected: true, baseUrl: "https://voice.example.com", enabled: true, hasApiKey: true, hasWebhookSecret: true, failureCount: 0, lastError: null, lastOkAt: "2026-12-09T15:00:00Z", webhookPath: "/api/v1/public/ai-rep/voice-events/t1" });
    api.testVoiceConnection.mockResolvedValue({ ok: false, message: "The AI calling service did not accept the key." });
    await render(<CallsSettings settings={settings({ voiceAgentId: "agent1" })} readOnly={false} />);
    expect(text()).toContain("A key is saved");
    expect(text()).toContain("/api/v1/public/ai-rep/voice-events/t1");
    await click(button("Test connection"));
    expect(text()).toContain("did not accept the key");
  });

  it("repeated failures show that calls are paused", async () => {
    api.voiceConnection.mockResolvedValue({ connected: true, baseUrl: "https://v.example.com", enabled: true, hasApiKey: true, hasWebhookSecret: true, failureCount: 3, lastError: "x", lastOkAt: null, webhookPath: "/p" });
    await render(<CallsSettings settings={settings({ callsEnabled: true, voiceAgentId: "a" })} readOnly={false} />);
    expect(text()).toContain("Calls are paused because");
  });

  it("the plan editor adds steps, blocks a bad plan and saves the call settings", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await click(button("Add calls to the plan"));
    expect(document.body.querySelectorAll(".ai-rep-plan-row").length).toBe(6);
    await typeInto(document.body.querySelector('input[aria-label="Step 3 day"]') as HTMLInputElement, "0");
    expect(text()).toContain("Days must not go backwards");
    expect(button("Save call settings")?.disabled).toBe(true);
    await typeInto(document.body.querySelector('input[aria-label="Step 3 day"]') as HTMLInputElement, "3");
    expect(button("Save call settings")?.disabled).toBe(false);
    await click(button("Save call settings"));
    const patch = api.updateSettings.mock.calls[0][0];
    expect(patch.plan).toHaveLength(6);
    expect(patch).toMatchObject({ callStart: "09:30", callEnd: "17:30", callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null });
    await click(button("Emails only"));
    await click(button("Save call settings"));
    expect(api.updateSettings.mock.calls[1][0].plan).toBeNull();
  });

  it("read-only users cannot see or change the connection or save", async () => {
    perms.isOwnerOrAdmin = false;
    await render(<CallsSettings settings={settings()} readOnly />);
    expect(text()).toContain("Only an owner or admin can see or change the connection");
    expect(button("Save call settings")).toBeUndefined();
    expect(api.voiceConnection).not.toHaveBeenCalled();
  });
});

describe("Lead card calls", () => {
  const props = { leadId: "l1", leadName: "Ada", hasEmail: true, timezone: null, doNotContact: false, canEdit: true, onSaved: vi.fn() };

  it("no calls yet and calls off: a clear line", async () => {
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: true, suppressed: false } });
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("No calls yet. Phone calls are switched off");
    expect(button("Do not call")).toBeTruthy();
  });

  it("no calls yet with calls on", async () => {
    api.getSettings.mockResolvedValue({ settings: settings({ callsEnabled: true }), knowledgeReady: true, aiConfigured: true, suggestedProducts: [] });
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: false, suppressed: false } });
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("No calls yet for this lead.");
    expect(text()).toContain("No phone number on this lead.");
    expect(button("Do not call")).toBeUndefined();
  });

  it("lists calls with outcome, duration and summary; an open call shows 'in progress'", async () => {
    api.calls.mockResolvedValue({
      items: [call(), call({ id: "c2", status: "DIALING", salesOutcome: null, durationSeconds: null, summary: null, resultHandledAt: null })],
      nextCursor: null, phone: { hasPhone: true, suppressed: false },
    });
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("Interested");
    expect(text()).toContain("2:23");
    expect(text()).toContain("Wants a quote");
    expect(text()).toContain("Call in progress");
  });

  it("a failed load shows a message with a retry", async () => {
    api.calls.mockRejectedValue(new Error("boom"));
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("Could not load calls");
    expect(button("Try again")).toBeTruthy();
  });

  it("'Do not call' asks first, then tells the server; cancelling does nothing", async () => {
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: true, suppressed: false } });
    api.doNotCall.mockResolvedValue({ suppressed: 1, platformTold: true });
    confirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<LeadAiCard {...props} />);
    await click(button("Do not call"));
    expect(api.doNotCall).not.toHaveBeenCalled();
    await click(button("Do not call"));
    expect(api.doNotCall).toHaveBeenCalledWith("l1");
  });

  it("an already suppressed number shows the state instead of the button", async () => {
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: true, suppressed: true } });
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("Do not call is on");
  });

  it("opens the call drawer from Details", async () => {
    api.calls.mockResolvedValue({ items: [call()], nextCursor: null, phone: { hasPhone: true, suppressed: false } });
    api.call.mockResolvedValue(call({ transcript: [{ speaker: "agent", text: "Hello Ada", at: 1 }, { speaker: "lead", text: "Hi" }] }));
    await render(<LeadAiCard {...props} />);
    await click(button("Details"));
    expect(api.call).toHaveBeenCalledWith("c1");
    expect(text()).toContain("Hello Ada");
  });
});

describe("Call drawer", () => {
  it("shows summary, transcript and loads the recording only when asked", async () => {
    api.call.mockResolvedValue(call({ transcript: [{ speaker: "agent", text: "Hello", at: 12.4 }] }));
    api.recording.mockResolvedValue(new Blob(["x"], { type: "audio/mpeg" }));
    const create = vi.fn(() => "blob:test");
    (URL as any).createObjectURL = create;
    (URL as any).revokeObjectURL = vi.fn();
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    expect(text()).toContain("Wants a quote");
    expect(text()).toContain("Hello");
    expect(text()).toContain("0:12");
    expect(api.recording).not.toHaveBeenCalled();
    await click(button("Play the recording"));
    expect(api.recording).toHaveBeenCalledWith("c1");
    expect(document.body.querySelector("audio")?.getAttribute("src")).toBe("blob:test");
  });

  it("a recording that cannot be loaded says so", async () => {
    api.call.mockResolvedValue(call());
    api.recording.mockRejectedValue(new Error("gone"));
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    await click(button("Play the recording"));
    expect(text()).toContain("The recording could not be loaded");
  });

  it("an open call explains that it is in progress; no transcript and no recording read clearly", async () => {
    api.call.mockResolvedValue(call({ status: "DIALING", salesOutcome: null, hasRecording: false, summary: null, transcript: null, resultHandledAt: null }));
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    expect(text()).toContain("The call is in progress");
    expect(text()).toContain("Available after the call.");
    expect(text()).toContain("The transcript appears when the call has ended.");
  });

  it("E2E-BUG-4: a transcript the CRM had to cut says so; a whole one does not", async () => {
    api.call.mockResolvedValue(call({ transcriptShortened: true }));
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    expect(text()).toContain("Transcript shortened");
    api.call.mockResolvedValue(call({ transcriptShortened: false }));
    await render(<CallDetailDrawer callId="c2" onClose={() => undefined} />);
    expect(text()).not.toContain("Transcript shortened");
  });

  it("an error has a retry; a closed drawer requests nothing", async () => {
    api.call.mockRejectedValue(new Error("nope"));
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    expect(text()).toContain("Could not load this call");
    expect(button("Try again")).toBeTruthy();
    api.call.mockReset();
    await render(<CallDetailDrawer callId={null} onClose={() => undefined} />);
    expect(api.call).not.toHaveBeenCalled();
  });
});
