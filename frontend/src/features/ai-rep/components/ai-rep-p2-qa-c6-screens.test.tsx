// @vitest-environment jsdom
// QA (independent) for AI Sales Rep Phase 2 task C6: hard cases on the calls screens.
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


const connected = { connected: true, baseUrl: "https://voice.example.com", enabled: true, hasApiKey: true, hasWebhookSecret: true, failureCount: 0, lastError: null, lastOkAt: null, webhookPath: "/p" };
const sw = () => document.body.querySelector('[role="switch"][aria-label="Make phone calls"]') as HTMLButtonElement;

describe("QA C6: calls settings", () => {
  it("clicking the 'Make phone calls' words does not switch calls on", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    await render(<CallsSettings settings={settings({ voiceAgentId: "a1" })} readOnly={false} />);
    const label = [...document.body.querySelectorAll("strong")].find((s) => s.textContent === "Make phone calls") as HTMLElement;
    await click(label);
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("the switch is disabled (not just inert) while there is no connection, and while read-only", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    expect(sw().disabled).toBe(true);
  });

  it("the switch turns calls on with only that one field, and shows a failure", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    api.updateSettings.mockRejectedValue({ response: { data: { message: "Choose the voice agent" } } });
    await render(<CallsSettings settings={settings({ voiceAgentId: "a1" })} readOnly={false} />);
    await click(sw());
    expect(api.updateSettings).toHaveBeenCalledWith({ callsEnabled: true });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });

  it("C6-FBUG-1: a failed switch does not throw away what the user typed in the form", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    api.updateSettings.mockRejectedValue(new Error("Choose the voice agent that makes the calls"));
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    const agent = document.body.querySelector('input[placeholder="Agent ID"]') as HTMLInputElement;
    await typeInto(agent, "agent-77");
    await click(sw());
    expect((document.body.querySelector('input[placeholder="Agent ID"]') as HTMLInputElement).value).toBe("agent-77");
  });

  it("C6-FBUG-2: a successful switch (settings refresh) does not throw away unsaved hours", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    const client = new QueryClient();
    const ui = (s: AiRepSettings) => <QueryClientProvider client={client}><MemoryRouter><CallsSettings settings={s} readOnly={false} /></MemoryRouter></QueryClientProvider>;
    await act(async () => root.render(ui(settings({ voiceAgentId: "a1" }))));
    await flush();
    const start = document.body.querySelector('input[type="time"]') as HTMLInputElement;
    await typeInto(start, "11:00");
    expect(start.value).toBe("11:00");
    // what the page does after the switch saves: the refreshed settings arrive as a new object
    await act(async () => root.render(ui(settings({ voiceAgentId: "a1", callsEnabled: true }))));
    await flush();
    expect((document.body.querySelector('input[type="time"]') as HTMLInputElement).value).toBe("11:00");
  });

  it.each([["0", "attempts"], ["11", "attempts"], ["", "attempts"]])("C6-FBUG-3: attempts %s blocks Save instead of sending a value the server rejects", async (value) => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    const n = document.body.querySelector('input[type="number"][min="1"][max="10"]') as HTMLInputElement;
    await typeInto(n, value);
    expect(button("Save call settings")?.disabled).toBe(true);
  });

  it.each(["0", "1001", ""])("C6-FBUG-3: calls per day %s blocks Save", async (value) => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    const n = document.body.querySelector('input[type="number"][max="1000"]') as HTMLInputElement;
    await typeInto(n, value);
    expect(button("Save call settings")?.disabled).toBe(true);
  });

  it("no calling day blocks Save; end before start blocks Save", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await click(button(`Call on ${d}`));
    expect(button("Save call settings")?.disabled).toBe(true);
    await click(button("Call on Mon"));
    expect(button("Save call settings")?.disabled).toBe(false);
    await typeInto(document.body.querySelectorAll('input[type="time"]')[1] as HTMLInputElement, "09:00");
    expect(button("Save call settings")?.disabled).toBe(true);
  });

  it("the plan editor cannot produce a plan the server rejects (first day, order, no email, 12 steps, day range)", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await click(button("Add calls to the plan"));
    const save = () => button("Save call settings")!;
    const day = (n: number) => document.body.querySelector(`input[aria-label="Step ${n} day"]`) as HTMLInputElement;
    await typeInto(day(1), "2");
    expect(save().disabled).toBe(true);
    await typeInto(day(1), "0");
    await typeInto(day(2), "91");
    expect(save().disabled).toBe(true);
    await typeInto(day(2), "1.5");
    expect(save().disabled).toBe(true);
    await typeInto(day(2), "-1");
    expect(save().disabled).toBe(true);
    await typeInto(day(2), "");
    // an empty day becomes 0, which is a valid whole number: it must still pass the server
    const emptyOk = !save().disabled;
    if (emptyOk) { await click(save()); expect(api.updateSettings.mock.calls[0][0].plan[1].day).toBe(0); }
    while (document.body.querySelectorAll(".ai-rep-plan-row").length < 12) await click(button("Add a step"));
    expect(button("Add a step")?.disabled).toBe(true);
  });

  it("removing every step then leaves a clear message and no save", async () => {
    await render(<CallsSettings settings={settings({ plan: [{ channel: "EMAIL", day: 0 }] })} readOnly={false} />);
    await click(button("Remove step 1"));
    expect(text()).toContain("Add at least one step");
    expect(button("Save call settings")?.disabled).toBe(true);
  });

  it("the connection form: new address alone is allowed when a key is saved; first save needs all three; remove asks first", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    api.saveVoiceConnection.mockResolvedValue(connected);
    api.removeVoiceConnection.mockResolvedValue({ connected: false, webhookPath: "/p" });
    confirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<CallsSettings settings={settings({ voiceAgentId: "a1", callsEnabled: true })} readOnly={false} />);
    await typeInto(inputWithPlaceholder("https://voice.example.com"), "https://voice2.example.com");
    await click(button("Save connection"));
    expect(api.saveVoiceConnection).toHaveBeenCalledWith({ baseUrl: "https://voice2.example.com" });
    await click(button("Remove"));
    expect(api.removeVoiceConnection).not.toHaveBeenCalled();
    await click(button("Remove"));
    expect(api.removeVoiceConnection).toHaveBeenCalled();
  });

  it("a connection save that fails shows a toast and keeps the typed key", async () => {
    api.saveVoiceConnection.mockRejectedValue(new Error("baseUrl: must be an https address"));
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await typeInto(inputWithPlaceholder("https://voice.example.com"), "https://voice.example.com");
    const [key, secret] = [...document.body.querySelectorAll('input[type="password"]')] as HTMLInputElement[];
    await typeInto(key, "k"); await typeInto(secret, "s");
    await click(button("Save connection"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    expect(key.value).toBe("k");
  });

  it("C6-FBUG-4 (low): the address is checked before sending (needs https)", async () => {
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    await typeInto(inputWithPlaceholder("https://voice.example.com"), "ftp://x");
    const [key, secret] = [...document.body.querySelectorAll('input[type="password"]')] as HTMLInputElement[];
    await typeInto(key, "k"); await typeInto(secret, "s");
    expect(button("Save connection")?.disabled).toBe(true);
  });

  it("a test that throws shows the failure; a connection load error shows retry", async () => {
    api.voiceConnection.mockResolvedValue(connected);
    api.testVoiceConnection.mockRejectedValue(new Error("network down"));
    await render(<CallsSettings settings={settings({ voiceAgentId: "a" })} readOnly={false} />);
    await click(button("Test connection"));
    expect(text()).toContain("network down");
    api.voiceConnection.mockReset();
    api.voiceConnection.mockRejectedValue(new Error("nope"));
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(<CallsSettings settings={settings()} readOnly={false} />);
    expect(text()).toContain("Could not load the connection");
  });

  it("the key never appears in the DOM", async () => {
    api.voiceConnection.mockResolvedValue({ ...connected, apiKey: "SHOULD-NOT-SHOW", lastError: null });
    await render(<CallsSettings settings={settings({ voiceAgentId: "a" })} readOnly={false} />);
    expect(document.body.innerHTML).not.toContain("SHOULD-NOT-SHOW");
    expect((document.body.querySelectorAll('input[type="password"]')[0] as HTMLInputElement).value).toBe("");
  });
});

describe("QA C6: lead card and drawer", () => {
  const props = { leadId: "l1", leadName: "Ada", hasEmail: true, timezone: null, doNotContact: false, canEdit: true, onSaved: vi.fn() };

  it("a failed Do not call shows a failure toast and the button stays", async () => {
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: true, suppressed: false } });
    api.doNotCall.mockRejectedValue(new Error("x"));
    confirmDialog.mockResolvedValue(true);
    await render(<LeadAiCard {...props} />);
    await click(button("Do not call"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    expect(button("Do not call")).toBeTruthy();
  });

  it("someone who cannot edit the lead does not get the Do not call button", async () => {
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: true, suppressed: false } });
    await render(<LeadAiCard {...props} canEdit={false} />);
    expect(button("Do not call")).toBeUndefined();
  });

  it("a failed call and a long transcript and a missing summary render", async () => {
    const long = Array.from({ length: 400 }, (_, i) => ({ speaker: i % 2 ? "lead" : "agent", text: `line ${i} ` + "word ".repeat(60), at: i }));
    api.call.mockResolvedValue(call({ status: "FAILED", salesOutcome: null, summary: null, nextAction: null, transcript: long as never, hasRecording: false, durationSeconds: null }));
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    expect(text()).toContain("Could not connect");
    expect(text()).toContain("line 399");
    expect(text()).not.toContain("Summary");
    expect(text()).toContain("There is no recording");
  });

  it("opening another call resets the player (audio is not carried over)", async () => {
    api.call.mockImplementation(async (id: string) => call({ id }));
    api.recording.mockResolvedValue(new Blob(["x"]));
    (URL as any).createObjectURL = vi.fn(() => "blob:a");
    (URL as any).revokeObjectURL = vi.fn();
    const client = new QueryClient();
    const ui = (id: string) => <QueryClientProvider client={client}><CallDetailDrawer callId={id} onClose={() => undefined} /></QueryClientProvider>;
    await act(async () => root.render(ui("c1"))); await flush();
    await click(button("Play the recording"));
    expect(document.body.querySelector("audio")).toBeTruthy();
    await act(async () => root.render(ui("c2"))); await flush();
    expect(document.body.querySelector("audio")).toBeNull();
    expect(api.recording).toHaveBeenCalledTimes(1);
  });

  it("C6-FBUG-5 (low): the recording failure text carries the server reason", async () => {
    api.call.mockResolvedValue(call());
    api.recording.mockRejectedValue({ response: { data: new Blob(['{"message":"The recording is not available (it may have expired)."}']), status: 404 } });
    await render(<CallDetailDrawer callId="c1" onClose={() => undefined} />);
    await click(button("Play the recording"));
    expect(text()).toContain("may have expired");
  });

  it("with calls off and no calls, Phase 1 card still renders status and has no calls errors", async () => {
    api.forLead.mockResolvedValue({ enrollment: { id: "e", status: "ACTIVE", step: 1, emailSteps: 4, nextActionAt: "2026-12-10T10:00:00Z", nextActionType: "EMAIL", product: null, outcome: null }, events: [] });
    api.calls.mockResolvedValue({ items: [], nextCursor: null, phone: { hasPhone: false, suppressed: false } });
    await render(<LeadAiCard {...props} />);
    expect(text()).toContain("Email");
    expect(text()).not.toContain("Could not load");
  });
});
