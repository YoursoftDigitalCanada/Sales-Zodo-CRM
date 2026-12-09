// @vitest-environment jsdom
// QA (independent) for AI Sales Rep Phase 2 task C6: the "AI" chip and transcript drawer on the Calls page.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CallsPage from "./Calls";

const m = vi.hoisted(() => ({
  getCalls: vi.fn(), getLeads: vi.fn(), getLeadById: vi.fn(), getDeals: vi.fn(), getAIContacts: vi.fn(), toast: vi.fn(),
  aiCalls: vi.fn(), aiCall: vi.fn(), getSettings: vi.fn(), perm: { view: true },
}));
vi.mock("@/features/engagement/services/engagement-service", () => ({ getCalls: m.getCalls, logCall: vi.fn(), updateCall: vi.fn(), deleteCall: vi.fn() }));
vi.mock("@/features/leads/services/leads-service", () => ({ getLeads: m.getLeads, getLeadById: m.getLeadById }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDeals: m.getDeals, getDealById: vi.fn() }));
vi.mock("@/features/sales-ai", () => ({ getAIContacts: m.getAIContacts }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: (module: string) => (module === "sales_assistant" ? m.perm.view : true),
}));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({
  aiRepApi: { calls: m.aiCalls, call: m.aiCall, getSettings: m.getSettings, recording: vi.fn() },
}));

const salesCall = (id: string, over: Record<string, unknown> = {}) => ({
  id, direction: "Outbound", outcome: "Connected", callNotes: "n", nextAction: "Follow up", followUpDate: null, duration: 2, ...over,
});
const aiCall = (id: string, salesCallId: string | null) => ({
  id, enrollmentId: "e", leadId: "l", attempt: 1, toNumber: "+1", status: "COMPLETED", salesOutcome: "INTERESTED", callbackAt: null, durationSeconds: 60,
  summary: "s", nextAction: null, sentiment: null, hasRecording: false, resultHandledAt: "2026-12-09T00:00:00Z", salesCallId, startedAt: "2026-12-09T00:00:00Z", endedAt: null, transcript: [{ speaker: "agent", text: "Hello there" }],
});

let root: Root; let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><CallsPage /></MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f === "function" && (f as any).mockReset?.());
  m.perm.view = true;
  m.getLeads.mockResolvedValue([]); m.getDeals.mockResolvedValue([]); m.getAIContacts.mockResolvedValue([]);
  m.getSettings.mockResolvedValue({ settings: { enabled: true, callsEnabled: true } });
  m.getCalls.mockResolvedValue([salesCall("sc1"), salesCall("sc2")]);
  m.aiCalls.mockResolvedValue({ items: [aiCall("a1", "sc1")], nextCursor: null });
  m.aiCall.mockResolvedValue(aiCall("a1", "sc1"));
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("QA C6: Calls page AI chip", () => {
  it("only the matching call gets the AI chip and a transcript button that opens the drawer", async () => {
    await render();
    expect(document.body.querySelectorAll('[title="Placed by the AI Sales Rep"]').length).toBe(1);
    const btns = document.body.querySelectorAll('button[aria-label="Open the AI call transcript"]');
    expect(btns.length).toBe(1);
    await act(async () => { (btns[0] as HTMLElement).click(); });
    await flush();
    expect(m.aiCall).toHaveBeenCalledWith("a1");
    expect(text()).toContain("Hello there");
  });

  it("with the AI Sales Rep off nothing about AI calls is requested and the page looks as before", async () => {
    m.getSettings.mockResolvedValue({ settings: { enabled: false } });
    await render();
    expect(m.aiCalls).not.toHaveBeenCalled();
    expect(document.body.querySelector('[title="Placed by the AI Sales Rep"]')).toBeNull();
    expect(text()).toContain("Follow up");
  });

  it("a user without the AI permission triggers no AI request", async () => {
    m.perm.view = false;
    await render();
    expect(m.getSettings).not.toHaveBeenCalled();
    expect(m.aiCalls).not.toHaveBeenCalled();
  });

  it("when the AI calls request fails the page still lists the calls", async () => {
    m.aiCalls.mockRejectedValue(new Error("boom"));
    await render();
    expect(text()).toContain("2 of 2 calls");
    expect(document.body.querySelector('[title="Placed by the AI Sales Rep"]')).toBeNull();
  });

  it("C6-FBUG-6: an AI call beyond the newest 100 still gets its chip (the page reads only one page of 100)", async () => {
    m.getCalls.mockResolvedValue([salesCall("sc-old")]);
    const first = Array.from({ length: 100 }, (_, i) => aiCall(`n${i}`, `sc-new-${i}`));
    m.aiCalls.mockImplementation(async (p: { cursor?: string }) =>
      p?.cursor ? { items: [aiCall("old", "sc-old")], nextCursor: null } : { items: first, nextCursor: "n99" });
    await render();
    expect(document.body.querySelectorAll('[title="Placed by the AI Sales Rep"]').length).toBe(1);
  });
});
