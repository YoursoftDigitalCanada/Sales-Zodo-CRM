// @vitest-environment jsdom
// QA round 3 for task 11: re-checks the fixes for T11-12 (Leads "Load more"
// error), T11-13 (Approvals "Load more" error) and T11-14 (disabled switch style).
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

const LEADS_CURSOR = "77777777-7777-4777-8777-777777777777";
const many = (n: number, prefix: string) =>
  Array.from({ length: n }, (_, i) =>
    enrollment({ id: `${prefix}${i}`, leadId: `${prefix}l${i}`, lead: { id: `${prefix}l${i}`, name: `Lead ${prefix}${i}`, companyName: null, email: null } }),
  );
const rowCount = () => document.body.querySelectorAll("tbody tr").length;
const wait = (ms = 50) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

// ============================================================
// T11-12: Leads tab, failed "Load more"
// ============================================================

describe("LeadsTab (round 3): failed Load more", () => {
  it("keeps all 100 rows, shows the error near Load more, and offers a retry", async () => {
    api.list.mockImplementation(async (p: { cursor?: string }) => {
      if (p.cursor) throw new Error("boom");
      return { items: many(100, "a"), nextCursor: LEADS_CURSOR };
    });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    expect(rowCount()).toBe(100);
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Could not load more leads"));
    expect(rowCount()).toBe(100);
    expect(text()).toContain("Lead a0");
    expect(text()).toContain("Lead a99");
    expect(text()).not.toContain("Could not load leads.");
    expect(button("Try loading more again")).toBeTruthy();
  });

  it("the retry asks only for the next page (no refetch of page one) and appends it", async () => {
    let failNext = true;
    api.list.mockImplementation(async (p: { cursor?: string }) => {
      if (p.cursor) {
        if (failNext) { failNext = false; throw new Error("boom"); }
        return { items: [enrollment({ id: "late", lead: { id: "late", name: "Grace Hopper", companyName: null, email: null } })], nextCursor: null };
      }
      return { items: many(3, "b"), nextCursor: LEADS_CURSOR };
    });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(button("Try loading more again")).toBeTruthy());
    const firstPageCalls = () => api.list.mock.calls.filter((c) => !c[0].cursor).length;
    expect(firstPageCalls()).toBe(1);
    await click(button("Try loading more again"));
    await vi.waitFor(() => expect(text()).toContain("Grace Hopper"));
    expect(firstPageCalls()).toBe(1);
    expect(rowCount()).toBe(4);
    expect(text()).not.toContain("Could not load more leads");
    expect(button("Load more")).toBeFalsy();
    expect(button("Try loading more again")).toBeFalsy();
  });

  it("while the retry is running the old error is hidden and the button says Loading", async () => {
    let release!: (v: unknown) => void;
    let calls = 0;
    api.list.mockImplementation((p: { cursor?: string }) => {
      if (!p.cursor) return Promise.resolve({ items: many(2, "c"), nextCursor: LEADS_CURSOR });
      calls += 1;
      if (calls === 1) return Promise.reject(new Error("boom"));
      return new Promise((r) => (release = r));
    });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(button("Try loading more again")).toBeTruthy());
    await click(button("Try loading more again"));
    await vi.waitFor(() => expect(button("Loading…")?.disabled).toBe(true));
    expect(text()).not.toContain("Could not load more leads");
    expect(rowCount()).toBe(2);
    await act(async () => release({ items: [], nextCursor: null }));
    await vi.waitFor(() => expect(button("Loading…")).toBeFalsy());
  });

  it("a failed background refresh keeps the rows and offers Try again", async () => {
    let fail = false;
    api.list.mockImplementation(async () => {
      if (fail) throw new Error("server down");
      return { items: many(5, "d"), nextCursor: null };
    });
    const client = await render(<LeadsTab />);
    await vi.waitFor(() => expect(rowCount()).toBe(5));
    fail = true;
    await act(async () => { await client.refetchQueries({ queryKey: ["ai-rep"] }).catch(() => undefined); });
    await vi.waitFor(() => expect(text()).toContain("Could not refresh leads"));
    expect(rowCount()).toBe(5);
    fail = false;
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).not.toContain("Could not refresh leads"));
    expect(rowCount()).toBe(5);
  });

  it("a failed first load still shows the full error with Try again (no table)", async () => {
    api.list.mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ items: many(1, "e"), nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load leads."));
    expect(rowCount()).toBe(0);
    await click(button("Try again"));
    await vi.waitFor(() => expect(rowCount()).toBe(1));
    expect(text()).not.toContain("Could not load");
  });

  it("a failed Load more on one search does not leak its error into a new search", async () => {
    api.list.mockImplementation(async (p: { cursor?: string; q?: string }) => {
      if (p.cursor) throw new Error("boom");
      if (p.q) return { items: [enrollment({ id: "s1" })], nextCursor: null };
      return { items: many(2, "f"), nextCursor: LEADS_CURSOR };
    });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Could not load more leads"));
    const input = document.body.querySelector(".search-input input") as HTMLInputElement;
    await setValue(input, "ada");
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    expect(text()).not.toContain("Could not load more leads");
    expect(text()).not.toContain("Could not load leads");
  });
});

// ============================================================
// T11-13: Approvals tab, failed "Load more"
// ============================================================

describe("ApprovalsTab (round 3): failed Load more", () => {
  const draft = (id: string, status: "PENDING_APPROVAL" | "WAITING_HUMAN", name: string) =>
    enrollment({ id, status, pendingDraft: { subject: `Hi ${name}`, bodyText: "Body" }, lead: { id: `l-${id}`, name, companyName: null, email: null } });
  const PC = "88888888-8888-4888-8888-888888888888";
  const WC = "99999999-9999-4999-8999-999999999999";

  it("keeps the cards, shows the error near Load more, and the cards can still be approved", async () => {
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.cursor) throw new Error("boom");
      return p.status === "PENDING_APPROVAL"
        ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: PC }
        : { items: [draft("w1", "WAITING_HUMAN", "Waiter")], nextCursor: null };
    });
    api.approve.mockResolvedValue({});
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Could not load more drafts"));
    expect(text()).toContain("Page One");
    expect(text()).toContain("Waiter");
    expect(text()).not.toContain("Could not load drafts.");
    expect(button("Try loading more again")).toBeTruthy();
    const approveButtons = buttons().filter((b) => b.textContent?.trim() === "Approve and send");
    expect(approveButtons.length).toBe(2);
    expect(approveButtons.every((b) => !b.disabled)).toBe(true);
    await click(approveButtons[0]);
    await vi.waitFor(() => expect(api.approve).toHaveBeenCalledWith("p1", undefined));
  });

  it("an unsaved edit in a card survives a failed Load more", async () => {
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.cursor) throw new Error("boom");
      return p.status === "PENDING_APPROVAL"
        ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: PC }
        : { items: [], nextCursor: null };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    const subject = document.body.querySelector(".ai-rep-draft input") as HTMLInputElement;
    await setValue(subject, "My edited subject");
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Could not load more drafts"));
    expect((document.body.querySelector(".ai-rep-draft input") as HTMLInputElement).value).toBe("My edited subject");
  });

  it("the retry loads the next page of both lists with the same cursors, without duplicates", async () => {
    let failNext = true;
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.cursor) {
        if (failNext) { failNext = false; throw new Error("boom"); }
        return p.status === "PENDING_APPROVAL"
          ? { items: [draft("p2", "PENDING_APPROVAL", "Page Two")], nextCursor: null }
          : { items: [draft("w2", "WAITING_HUMAN", "Waiter Two")], nextCursor: null };
      }
      return p.status === "PENDING_APPROVAL"
        ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: PC }
        : { items: [draft("w1", "WAITING_HUMAN", "Waiter")], nextCursor: WC };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(button("Try loading more again")).toBeTruthy());
    await click(button("Try loading more again"));
    await vi.waitFor(() => expect(text()).toContain("Page Two"));
    expect(text()).toContain("Waiter Two");
    expect([...document.body.querySelectorAll(".ai-rep-draft")].filter((c) => c.textContent?.includes("Page One")).length).toBe(1);
    expect(document.body.querySelectorAll(".ai-rep-draft").length).toBe(4);
    expect(api.list).toHaveBeenCalledWith({ status: "PENDING_APPROVAL", limit: 100, cursor: PC });
    expect(api.list).toHaveBeenCalledWith({ status: "WAITING_HUMAN", limit: 100, cursor: WC });
    expect(api.list.mock.calls.filter((c) => !c[0].cursor).length).toBe(2);
    expect(text()).not.toContain("Could not load more drafts");
    expect(button("Load more")).toBeFalsy();
  });

  it("a failed Load more on an empty first page keeps 'Nothing to approve' and shows the error", async () => {
    api.list.mockImplementation(async (p: { status: string; cursor?: string }) => {
      if (p.cursor) throw new Error("boom");
      return p.status === "WAITING_HUMAN"
        ? { items: [enrollment({ id: "h", status: "WAITING_HUMAN", pendingDraft: null })], nextCursor: WC }
        : { items: [], nextCursor: null };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(button("Load more")).toBeTruthy());
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Could not load more drafts"));
    expect(text()).toContain("Nothing to approve");
    expect(button("Try loading more again")).toBeTruthy();
  });

  it("a failed background refresh keeps the cards and offers Try again", async () => {
    let fail = false;
    api.list.mockImplementation(async (p: { status: string }) => {
      if (fail) throw new Error("server down");
      return p.status === "PENDING_APPROVAL" ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: null } : { items: [], nextCursor: null };
    });
    const client = await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Page One"));
    fail = true;
    await act(async () => { await client.refetchQueries({ queryKey: ["ai-rep"] }).catch(() => undefined); });
    await vi.waitFor(() => expect(text()).toContain("Could not refresh drafts"));
    expect(text()).toContain("Page One");
    fail = false;
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).not.toContain("Could not refresh drafts"));
    expect(text()).toContain("Page One");
  });

  it("a failed first load still shows the full error with Try again", async () => {
    let fail = true;
    api.list.mockImplementation(async (p: { status: string }) => {
      if (fail) throw new Error("boom");
      return p.status === "PENDING_APPROVAL" ? { items: [draft("p1", "PENDING_APPROVAL", "Page One")], nextCursor: null } : { items: [], nextCursor: null };
    });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load drafts."));
    fail = false;
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("Page One"));
    await wait();
    expect(text()).not.toContain("Could not");
  });
});

// ============================================================
// T11-14: disabled switches look disabled
// ============================================================

describe("SettingsTab (round 3): disabled switch style", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
  const uiCss = () => read("../../../styles/planora/tpl/ui.css");

  function ruleBody(css: string, selector: string): string | null {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = new RegExp(`(^|\\n|,)\\s*${esc}\\s*(,[^{]*)?\\{([^}]*)\\}`).exec(css);
    return m ? m[3] : null;
  }

  it("ui.css gives a disabled .toggle reduced opacity and a not-allowed cursor", () => {
    const body = ruleBody(uiCss(), ".pl-tpl .toggle:disabled");
    expect(body).not.toBeNull();
    const opacity = /opacity:\s*([\d.]+)/.exec(body!)?.[1];
    expect(Number(opacity)).toBeLessThan(1);
    expect(body).toMatch(/cursor:\s*not-allowed/);
  });

  it("no later or more specific rule in the shared or AI Rep CSS resets the disabled look", () => {
    const css = [uiCss(), read("../ai-rep.css")].join("\n");
    const disabledAt = css.indexOf(".pl-tpl .toggle:disabled");
    const after = css.slice(disabledAt + 1);
    // Any later toggle rule that sets opacity or cursor would undo the disabled look.
    const later = [...after.matchAll(/([^{}]*\.toggle[^{}]*)\{([^}]*)\}/g)].filter(([, sel]) => !/:disabled|\[disabled\]/.test(sel));
    for (const [, sel, body] of later) {
      expect(`${sel.trim()} => ${/opacity|cursor/.test(body) ? "sets opacity/cursor" : "ok"}`).toBe(`${sel.trim()} => ok`);
    }
  });

  it("in the browser cascade, a disabled switch is dimmed and a live one is not", async () => {
    const style = document.createElement("style");
    style.textContent = uiCss();
    document.head.appendChild(style);
    try {
      perms.isOwnerOrAdmin = false;
      api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
      const wrap = document.createElement("div");
      wrap.className = "pl-tpl";
      document.body.appendChild(wrap);
      container.remove();
      wrap.appendChild(container);
      await render(<SettingsTab />);
      await vi.waitFor(() => expect(text()).toContain("How it works"));
      const switches = [...container.querySelectorAll("button.toggle")] as HTMLButtonElement[];
      expect(switches.length).toBeGreaterThan(0);
      for (const sw of switches) {
        // switches inside the read-only fieldset are disabled through the fieldset
        expect(sw.matches(":disabled")).toBe(true);
        const cs = getComputedStyle(sw);
        expect(Number(cs.opacity)).toBeLessThan(1);
        expect(cs.cursor).toBe("not-allowed");
      }
      const live = document.createElement("button");
      live.className = "toggle md";
      wrap.appendChild(live);
      const liveStyle = getComputedStyle(live);
      expect(liveStyle.opacity === "" || Number(liveStyle.opacity) === 1).toBe(true);
      expect(liveStyle.cursor).not.toBe("not-allowed");
    } finally {
      style.remove();
    }
  });
});
