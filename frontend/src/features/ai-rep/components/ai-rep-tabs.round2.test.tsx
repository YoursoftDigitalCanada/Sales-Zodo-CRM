// @vitest-environment jsdom
// QA round 2 for task 11: checks around the fixes for T11-1..T11-11 (label
// clicks, gap rules, paging, length limits, half-filled rows, read-only switches).
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { AiRepEnrollment, AiRepSettings, SettingsResponse } from "../types";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  overview: vi.fn(),
  list: vi.fn(),
  enroll: vi.fn(),
  forLead: vi.fn(),
  approve: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  stop: vi.fn(),
  takeover: vi.fn(),
  pauseAll: vi.fn(),
  resumeAll: vi.fn(),
}));
const perms = vi.hoisted(() => ({ isOwnerOrAdmin: true }));
const { confirmDialog, toast } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn() }));

vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("../booking/booking-service", async (orig) => ({ ...(await orig<object>()), bookingApi: { availability: vi.fn(async () => ({ availability: { enabled: false }, workspaceHoursOn: false })), meetings: vi.fn(async () => ({ items: [] })) } }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.isOwnerOrAdmin, permissions: [] }),
}));

import { ApprovalsTab, KnowledgeTab, LeadsTab, OverviewTab, SettingsTab } from "./index";
import AISalesRepPage from "@/pages/ai/AISalesRep";

// ---------- fixtures ----------

const READY_KNOWLEDGE = {
  pitch: "We fix roofs fast.",
  callToAction: "a 15-minute call",
  products: [{ name: "Roof repair", description: "Leaks fixed in a day" }],
};

function settingsFixture(over: Partial<AiRepSettings> = {}): AiRepSettings {
  return {
    id: "s1",
    tenantId: "t1",
    enabled: false,
    paused: false,
    mode: "APPROVE_FIRST",
    autoAssignNewLeads: false,
    knowledge: { pitch: "", callToAction: "", products: [] },
    emailSteps: 4,
    stepGapDays: [0, 3, 7, 12],
    quietStart: "09:00",
    quietEnd: "18:00",
    sendDays: [1, 2, 3, 4, 5],
    maxPerLeadPerDay: 1,
    maxPerTenantPerDay: 100,
    allowPersonalEmails: false,
    ...over,
  } as AiRepSettings;
}

function settingsResponse(over: Partial<AiRepSettings> = {}, extra: Partial<SettingsResponse> = {}): SettingsResponse {
  return { settings: settingsFixture(over), knowledgeReady: false, aiConfigured: true, suggestedProducts: [], ...extra };
}

function enrollment(over: Partial<AiRepEnrollment> = {}): AiRepEnrollment {
  return {
    id: "e1",
    leadId: "l1",
    status: "ACTIVE",
    step: 1,
    emailSteps: 4,
    product: "Roof repair",
    nextActionType: "EMAIL",
    nextActionAt: new Date(Date.now() + 86_400_000).toISOString(),
    lastActionAt: null,
    outcome: null,
    stopReason: null,
    pendingDraft: null,
    lead: { id: "l1", name: "Ada Lovelace", companyName: "Engines Ltd", email: "ada@engines.example" },
    ...over,
  };
}

function overviewFixture(over: Record<string, unknown> = {}) {
  return {
    counts: { ACTIVE: 3, PENDING_APPROVAL: 2, WAITING_HUMAN: 1 },
    emailsSentToday: 4,
    emailsSent7Days: 17,
    replies7Days: 5,
    interested: 2,
    pendingApprovals: 2,
    latestEvents: [],
    ...over,
  };
}

// ---------- harness ----------

let root: Root;
let container: HTMLDivElement;
let location = "";

function LocationProbe() {
  const loc = useLocation();
  location = `${loc.pathname}${loc.search}`;
  return null;
}

async function render(ui: React.ReactNode, initial = "/ai/sales-rep") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[initial]}>
          <Routes>
            <Route path="*" element={<>{ui}<LocationProbe /></>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  return client;
}

const text = () => document.body.textContent ?? "";
const buttons = () => [...document.body.querySelectorAll("button")] as HTMLButtonElement[];
const button = (label: string | RegExp) =>
  buttons().find((b) => (typeof label === "string" ? b.textContent?.trim() === label || b.getAttribute("aria-label") === label : label.test(b.textContent ?? "")));
const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error("element not found");
  await act(async () => {
    (el as HTMLElement).click();
  });
};
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const fieldLabel = (labelText: string) =>
  [...document.body.querySelectorAll(".field-label")].find((el) => el.textContent?.trim() === labelText) as HTMLElement | undefined;

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset();
  toast.mockReset();
  perms.isOwnerOrAdmin = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});


// ============================================================
// Settings: gap rules and label clicks after the fixes
// ============================================================

const gapsInput = () => document.body.querySelector('input[placeholder="0, 3, 7, 12"]') as HTMLInputElement;
const stepsInput = () => document.body.querySelector('input[type="number"][max="6"]') as HTMLInputElement;

describe("SettingsTab (round 2)", () => {
  it("a gap above 60 days blocks saving and the hint says 'up to 60'", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await setValue(gapsInput(), "0, 3, 7, 61");
    expect(button("Save settings")?.disabled).toBe(true);
    expect(text()).toContain("up to 60");
    await setValue(gapsInput(), "0, 3, 7, 60");
    expect(button("Save settings")?.disabled).toBe(false);
  });

  it("equal neighbouring gaps (not strictly increasing) block saving", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await setValue(gapsInput(), "0, 3, 3, 12");
    expect(button("Save settings")?.disabled).toBe(true);
    expect(gapsInput().getAttribute("aria-invalid")).toBe("true");
  });

  it("junk in the gaps (letters, negatives, decimals, empty parts) blocks saving", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    for (const bad of ["0, a, 7, 12", "0, -3, 7, 12", "0, 3.5, 7, 12", "0, , 7, 12", ""]) {
      await setValue(gapsInput(), bad);
      expect(button("Save settings")?.disabled).toBe(true);
    }
  });

  it("raising the number of emails near the 60-day cap still builds valid gaps when room is left", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ emailSteps: 3, stepGapDays: [0, 30, 55] }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await setValue(stepsInput(), "5");
    expect(gapsInput().value).toBe("0, 30, 55, 59, 60");
    expect(button("Save settings")?.disabled).toBe(false);
  });

  it("lowering then raising the number of emails keeps the saved gaps valid", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await setValue(stepsInput(), "2");
    expect(gapsInput().value).toBe("0, 3");
    await setValue(stepsInput(), "5");
    expect(gapsInput().value).toBe("0, 3, 7, 11, 15");
    expect(button("Save settings")?.disabled).toBe(false);
  });

  it("clicking the hint under 'Sending days' or 'Mode' changes nothing", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ mode: "AUTOPILOT" }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    for (const hint of [...document.body.querySelectorAll(".field-hint")]) await click(hint);
    expect(buttons().find((b) => b.textContent === "Sun")!.getAttribute("aria-pressed")).toBe("false");
    expect(buttons().find((b) => b.textContent === "Autopilot")!.getAttribute("aria-selected")).toBe("true");
  });

  it("the Sending days and Mode groups are named for screen readers", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const names = [...document.body.querySelectorAll('[role="group"][aria-labelledby]')].map(
      (g) => document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent,
    );
    expect(names).toEqual(expect.arrayContaining(["Mode", "Sending days"]));
  });

  it("the pause switch cannot be double-fired while the request is running", async () => {
    let resolve!: (v: unknown) => void;
    api.getSettings.mockResolvedValue(settingsResponse());
    api.pauseAll.mockImplementation(() => new Promise((r) => (resolve = r)));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("How it works"));
    const sw = () => document.body.querySelector('[aria-label="Pause everything"]') as HTMLButtonElement;
    await click(sw());
    await vi.waitFor(() => expect(sw().disabled).toBe(true));
    await click(sw());
    expect(api.pauseAll).toHaveBeenCalledTimes(1);
    expect(api.resumeAll).not.toHaveBeenCalled();
    await act(async () => resolve(settingsFixture({ paused: true })));
  });

  it("admins get enabled switches (the fix did not disable them for everyone)", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    for (const label of ["Switch AI Sales Rep on or off", "Pause everything"]) {
      expect((document.body.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement).disabled).toBe(false);
    }
  });

  // The switches are now disabled for non-admins, but nothing in the CSS makes a
  // disabled .toggle look different, so they still look live (T11-10 "look live").
  it("a disabled switch looks different from a live one (some CSS targets a disabled .toggle)", () => {
    const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
    const css = [
      read("../../../styles/planora/tpl/ui.css"),
      read("../ai-rep.css"),
    ].join("\n");
    expect(/\.toggle(\[disabled\]|:disabled)|:disabled\s+\.toggle|\.toggle\[aria-disabled/.test(css)).toBe(true);
  });
});

// ============================================================
// Knowledge: half-filled rows, Tone label, limits
// ============================================================

describe("KnowledgeTab (round 2)", () => {
  const ready = () => api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));

  it("clicking the 'Tone' label does not change the tone", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: { ...READY_KNOWLEDGE, tone: "formal" } }));
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(fieldLabel("Tone"));
    expect(buttons().find((b) => b.textContent === "Formal")!.getAttribute("aria-selected")).toBe("true");
  });

  it("clicking 'Objections', 'Never answer these' or a product's 'Benefits' label adds nothing", async () => {
    ready();
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    const before = document.body.querySelectorAll("input, textarea").length;
    await click(fieldLabel("Objections"));
    await click(fieldLabel("Never answer these"));
    await click(fieldLabel("Benefits"));
    expect(document.body.querySelectorAll("input, textarea").length).toBe(before);
  });

  it("an objection without an answer blocks saving and says which row", async () => {
    ready();
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add objection"));
    await setValue(document.body.querySelector('input[aria-label="Objection 1"]') as HTMLInputElement, "Too expensive");
    expect(button("Save knowledge")?.disabled).toBe(true);
    expect(text()).toContain("Objection 1 needs an answer");
  });

  it("an answer without its question blocks saving", async () => {
    ready();
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add question"));
    await setValue(document.body.querySelector('textarea[aria-label="Answer 1"]') as HTMLTextAreaElement, "Yes, Saturdays");
    expect(button("Save knowledge")?.disabled).toBe(true);
    expect(text()).toContain("Question 1 needs the question");
  });

  it("a product with details but no name blocks saving instead of being dropped", async () => {
    ready();
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button(/Add product/));
    const n = document.body.querySelectorAll('textarea[aria-label$="description"]').length;
    await setValue(document.body.querySelector(`textarea[aria-label="Product ${n} description"]`) as HTMLTextAreaElement, "Gutter cleaning");
    expect(button("Save knowledge")?.disabled).toBe(true);
    expect(text()).toContain(`Product ${n} needs a name`);
  });

  it("an empty or whitespace-only extra row does not block saving and is dropped", async () => {
    ready();
    api.updateSettings.mockResolvedValue({ settings: settingsFixture({ knowledge: READY_KNOWLEDGE }), knowledgeReady: true });
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add question"));
    await setValue(document.body.querySelector('input[aria-label="Question 1"]') as HTMLInputElement, "   ");
    const offers = fieldLabel("Offers")!.closest('[role="group"]')!;
    await click([...offers.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Add"));
    await setValue(offers.querySelector("input") as HTMLInputElement, "  ");
    expect(button("Save knowledge")?.disabled).toBe(false);
    await click(button("Save knowledge"));
    await vi.waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
    const saved = api.updateSettings.mock.calls[0][0].knowledge;
    expect(saved.faqs).toEqual([]);
    expect(saved.offers).toEqual([]);
  });

  it("finishing the half-filled row re-enables Save and the question is sent", async () => {
    ready();
    api.updateSettings.mockResolvedValue({ settings: settingsFixture({ knowledge: READY_KNOWLEDGE }), knowledgeReady: true });
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add question"));
    await setValue(document.body.querySelector('input[aria-label="Question 1"]') as HTMLInputElement, " Weekends? ");
    expect(button("Save knowledge")?.disabled).toBe(true);
    await setValue(document.body.querySelector('textarea[aria-label="Answer 1"]') as HTMLTextAreaElement, "Yes ");
    expect(button("Save knowledge")?.disabled).toBe(false);
    await click(button("Save knowledge"));
    await vi.waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
    expect(api.updateSettings.mock.calls[0][0].knowledge.faqs).toEqual([{ question: "Weekends?", answer: "Yes" }]);
  });

  it("removing the half-filled row re-enables Save", async () => {
    ready();
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add objection"));
    await setValue(document.body.querySelector('input[aria-label="Objection 1"]') as HTMLInputElement, "Too expensive");
    expect(button("Save knowledge")?.disabled).toBe(true);
    const remove = buttons().find((b) => /remove/i.test(b.getAttribute("aria-label") ?? "") && /objection/i.test(b.getAttribute("aria-label") ?? ""));
    await click(remove);
    expect(button("Save knowledge")?.disabled).toBe(false);
  });

  it("every knowledge input has a maxLength matching the server schema", async () => {
    api.getSettings.mockResolvedValue(
      settingsResponse({
        knowledge: {
          ...READY_KNOWLEDGE,
          products: [{ name: "Roof", description: "d", idealFor: "i", price: "p", benefits: ["b"] }],
          offers: ["o"],
          faqs: [{ question: "q", answer: "a" }],
          objections: [{ objection: "x", answer: "y" }],
          neverSay: ["n"],
          bookingLink: "https://x.example",
        },
      }),
    );
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    const fields = [...document.body.querySelectorAll("input:not([type=number]):not([type=checkbox]), textarea")] as (HTMLInputElement | HTMLTextAreaElement)[];
    const unlimited = fields.filter((f) => f.maxLength < 0).map((f) => f.getAttribute("aria-label") || f.placeholder || f.value);
    expect(unlimited).toEqual([]);
    const byLabel = (l: string) => (document.body.querySelector(`[aria-label="${l}"]`) as HTMLInputElement).maxLength;
    expect(byLabel("Product 1 name")).toBe(80);
    expect(byLabel("Question 1")).toBe(300);
    expect(byLabel("Answer 1")).toBe(1000);
    expect(byLabel("Objection 1")).toBe(300);
    expect(byLabel("Objection answer 1")).toBe(1000);
  });

  it("read-only users never see the 'finish these rows' warning or a Save button", async () => {
    perms.isOwnerOrAdmin = false;
    api.getSettings.mockResolvedValue(
      settingsResponse({ knowledge: { ...READY_KNOWLEDGE, faqs: [{ question: "Weekends?", answer: "" }] } }),
    );
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(text()).toContain("Common questions"));
    expect(button("Save knowledge")).toBeFalsy();
    expect(text()).not.toContain("Finish or remove");
  });
});

// ============================================================
// Leads and Approvals paging after the fix
// ============================================================

describe("LeadsTab (round 2)", () => {
  it("search with leading spaces and 500 characters sends exactly the first 120 non-space characters", async () => {
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("No leads yet"));
    const input = document.body.querySelector(".search-input input") as HTMLInputElement;
    await setValue(input, "   " + "ab".repeat(250));
    await vi.waitFor(() => expect(api.list.mock.calls.at(-1)?.[0]?.q).toBeTruthy());
    const q = api.list.mock.calls.at(-1)![0].q as string;
    expect(q.length).toBe(120);
    expect(q.startsWith("ab")).toBe(true);
    expect(text()).not.toContain("Could not load");
  });

  it("a search resets paging: the new search asks for page one with no cursor", async () => {
    const cursor = "22222222-2222-4222-8222-222222222222";
    api.list.mockImplementation(async (p: { q?: string; cursor?: string }) =>
      p.q ? { items: [enrollment({ id: "s" })], nextCursor: null } : p.cursor ? { items: [enrollment({ id: "y", lead: { id: "l2", name: "Grace Hopper", companyName: null, email: null } })], nextCursor: null } : { items: [enrollment({ id: "x" })], nextCursor: cursor },
    );
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Grace Hopper"));
    const input = document.body.querySelector(".search-input input") as HTMLInputElement;
    await setValue(input, "ada");
    await vi.waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ status: undefined, q: "ada", limit: 100 }));
    await vi.waitFor(() => expect(text()).not.toContain("Grace Hopper"));
  });

  // BUG (new in the fix): the table checks list.isError, which is also true when
  // only "Load more" failed, so a failed next page wipes the 100 rows already
  // shown and replaces them with "Could not load leads".
  it("an error while loading more keeps the rows already shown", async () => {
    const cursor = "33333333-3333-4333-8333-333333333333";
    api.list.mockResolvedValueOnce({ items: [enrollment({ id: "x" })], nextCursor: cursor }).mockRejectedValueOnce(new Error("boom"));
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await new Promise((r) => setTimeout(r, 50));
    expect(text()).toContain("Ada Lovelace");
  });
});

describe("ApprovalsTab (round 2)", () => {
  const draft = (id: string, status: "PENDING_APPROVAL" | "WAITING_HUMAN", name: string) =>
    enrollment({ id, status, pendingDraft: { subject: `Hi ${name}`, bodyText: "Body" }, lead: { id: `l-${id}`, name, companyName: null, email: null } });

  it("Load more follows each list's own cursor and only asks lists that have more", async () => {
    const pc = "44444444-4444-4444-8444-444444444444";
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.status === "PENDING_APPROVAL") return p.cursor ? { items: [draft("p2", "PENDING_APPROVAL", "Page Two")], nextCursor: null } : { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: pc };
      return { items: [draft("w1", "WAITING_HUMAN", "Waiter")], nextCursor: null };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Page One"));
    expect(text()).toContain("Waiter");
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Page Two"));
    expect(api.list).toHaveBeenCalledWith({ status: "PENDING_APPROVAL", limit: 100, cursor: pc });
    expect(api.list).toHaveBeenCalledTimes(3);
    expect(button("Load more")).toBeFalsy();
    expect(text().match(/Waiter/g)?.length).toBe(1);
  });

  // BUG (new in the fix): same as Leads; a failed "Load more" replaces every
  // draft card with "Could not load drafts".
  it("an error while loading more keeps the drafts already shown", async () => {
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.cursor) throw new Error("boom");
      return p.status === "PENDING_APPROVAL"
        ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: "66666666-6666-4666-8666-666666666666" }
        : { items: [], nextCursor: null };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Page One"));
    await click(button("Load more"));
    await new Promise((r) => setTimeout(r, 50));
    expect(text()).toContain("Page One");
  });

  it("a first page with only handovers (no drafts) still offers Load more", async () => {
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) =>
      p.status === "WAITING_HUMAN" && !p.cursor
        ? { items: [enrollment({ id: "h", status: "WAITING_HUMAN", pendingDraft: null })], nextCursor: "55555555-5555-4555-8555-555555555555" }
        : p.cursor
          ? { items: [draft("w2", "WAITING_HUMAN", "Later Draft")], nextCursor: null }
          : { items: [], nextCursor: null },
    );
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Nothing to approve"));
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Later Draft"));
  });
});
