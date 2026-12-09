// @vitest-environment jsdom
// QA tests for the AI Sales Rep page (phase 1, task 11): every tab's loading,
// empty, error and happy states, admin / read-only behaviour, and the edge cases
// where the screen and the server's validation disagree.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
// Overview
// ============================================================

describe("OverviewTab", () => {
  it("shows a loading state first", async () => {
    api.getSettings.mockReturnValue(new Promise(() => undefined));
    api.overview.mockReturnValue(new Promise(() => undefined));
    await render(<OverviewTab onTab={vi.fn()} />);
    expect(text()).toContain("Loading the overview");
  });

  it("shows an error with a working retry", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    api.overview.mockRejectedValueOnce({ response: { data: { message: "Server down" } } }).mockResolvedValueOnce(overviewFixture());
    await render(<OverviewTab onTab={vi.fn()} />);
    await vi.waitFor(() => expect(text()).toContain("Could not load the overview. Server down"));
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("Latest activity"));
    expect(api.overview).toHaveBeenCalledTimes(2);
  });

  it("feature off by default: banner sends the user to Knowledge when knowledge is missing", async () => {
    const onTab = vi.fn();
    api.getSettings.mockResolvedValue(settingsResponse());
    api.overview.mockResolvedValue(overviewFixture());
    await render(<OverviewTab onTab={onTab} />);
    await vi.waitFor(() => expect(text()).toContain("AI Sales Rep is switched off"));
    expect(text()).toContain("Still missing: pitch, call to action, at least one product.");
    await click(button("Fill in knowledge"));
    expect(onTab).toHaveBeenCalledWith("knowledge");
  });

  it("feature off with ready knowledge: banner sends the user to Settings", async () => {
    const onTab = vi.fn();
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    api.overview.mockResolvedValue(overviewFixture());
    await render(<OverviewTab onTab={onTab} />);
    await vi.waitFor(() => expect(button("Open settings")).toBeTruthy());
    await click(button("Open settings"));
    expect(onTab).toHaveBeenCalledWith("settings");
  });

  it("no off banner when on; paused banner when paused; AI-not-configured banner", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ enabled: true, paused: true, knowledge: READY_KNOWLEDGE }, { aiConfigured: false }));
    api.overview.mockResolvedValue(overviewFixture());
    await render(<OverviewTab onTab={vi.fn()} />);
    await vi.waitFor(() => expect(text()).toContain("Everything is paused"));
    expect(text()).not.toContain("switched off");
    expect(text()).toContain("The AI service is not configured");
  });

  it("shows the six stat tiles and an empty activity list", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ enabled: true, knowledge: READY_KNOWLEDGE }));
    api.overview.mockResolvedValue(overviewFixture({ counts: {} }));
    await render(<OverviewTab onTab={vi.fn()} />);
    await vi.waitFor(() => expect(text()).toContain("Nothing yet"));
    for (const label of ["Being worked", "Waiting for approval", "Waiting for you", "Emails sent (7 days)", "Replies (7 days)", "Interested"]) {
      expect(text()).toContain(label);
    }
    expect(text()).toContain("4 today");
  });

  it("latest activity rows use plain wording and link to the lead", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ enabled: true, knowledge: READY_KNOWLEDGE }));
    api.overview.mockResolvedValue(
      overviewFixture({
        latestEvents: [
          { id: "ev1", enrollmentId: "e1", leadId: "lead/1", type: "EMAIL_SENT", summary: "Sent email 1 of 4 to Ada", createdAt: new Date().toISOString() },
          { id: "ev2", enrollmentId: "e1", leadId: "l2", type: "WEIRD_NEW_TYPE", summary: "Something", createdAt: new Date().toISOString() },
        ],
      }),
    );
    await render(<OverviewTab onTab={vi.fn()} />);
    await vi.waitFor(() => expect(text()).toContain("Sent email 1 of 4 to Ada"));
    expect(text()).toContain("Email sent");
    expect(text()).not.toContain("EMAIL_SENT");
    expect(text()).not.toContain("WEIRD_NEW_TYPE");
    const links = [...document.body.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(links).toContain("/leads/lead%2F1");
    expect(links).toContain("/leads/l2");
  });

  it("clicking the approval tile opens Approvals", async () => {
    const onTab = vi.fn();
    api.getSettings.mockResolvedValue(settingsResponse({ enabled: true, knowledge: READY_KNOWLEDGE }));
    api.overview.mockResolvedValue(overviewFixture());
    await render(<OverviewTab onTab={onTab} />);
    await vi.waitFor(() => expect(text()).toContain("Waiting for approval"));
    const tile = buttons().find((b) => b.textContent?.includes("Waiting for approval"));
    await click(tile);
    expect(onTab).toHaveBeenCalledWith("approvals");
  });
});

// ============================================================
// Leads
// ============================================================

describe("LeadsTab", () => {
  it("loading, then empty state with a link to the leads list", async () => {
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("No leads yet"));
    expect([...document.body.querySelectorAll("a")].some((a) => a.getAttribute("href") === "/leads")).toBe(true);
    expect(api.list).toHaveBeenCalledWith({ status: undefined, q: undefined, limit: 100 });
  });

  it("error state with a working retry", async () => {
    api.list.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ items: [], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load leads. boom"));
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("No leads yet"));
  });

  it("rows show words, never raw codes, and 'n of total' for the step", async () => {
    api.list.mockResolvedValue({
      items: [
        enrollment({ id: "a", status: "PENDING_APPROVAL", step: 0 }),
        enrollment({ id: "b", status: "WAITING_HUMAN", outcome: "INTERESTED", step: 2 }),
        enrollment({ id: "c", status: "COMPLETED", outcome: "NO_RESPONSE", step: 4, nextActionAt: null }),
        enrollment({ id: "d", status: "STOPPED", outcome: "OPTED_OUT", step: 9, lead: null }),
      ],
      nextCursor: null,
    });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    for (const raw of ["PENDING_APPROVAL", "WAITING_HUMAN", "COMPLETED", "STOPPED", "INTERESTED", "NO_RESPONSE", "OPTED_OUT"]) {
      expect(text()).not.toContain(raw);
    }
    expect(text()).toContain("Waiting for your approval");
    expect(text()).toContain("Needs you");
    expect(text()).toContain("Finished");
    expect(text()).toContain("Opted out");
    expect(text()).toContain("0 of 4");
    expect(text()).toContain("4 of 4");
    expect(text()).toContain("Lead removed");
  });

  it("finished rows have no action menu; paused rows offer Resume", async () => {
    api.list.mockResolvedValue({
      items: [enrollment({ id: "p", status: "PAUSED" }), enrollment({ id: "c", status: "COMPLETED" })],
      nextCursor: null,
    });
    api.resume.mockResolvedValue({});
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    const menus = buttons().filter((b) => b.getAttribute("aria-label") === "Lead actions");
    expect(menus).toHaveLength(1);
    await click(menus[0]);
    const items = [...document.body.querySelectorAll("[role=menuitem]")].map((m) => m.textContent);
    expect(items).toEqual(["Resume", "Stop", "Take over"]);
    await click([...document.body.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Resume"));
    await vi.waitFor(() => expect(api.resume).toHaveBeenCalledWith("p"));
  });

  it("Stop asks for confirmation and does nothing when cancelled", async () => {
    api.list.mockResolvedValue({ items: [enrollment({ id: "x" })], nextCursor: null });
    confirmDialog.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    api.stop.mockResolvedValue({});
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    const open = async () => click(buttons().find((b) => b.getAttribute("aria-label") === "Lead actions"));
    await open();
    await click([...document.body.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Stop"));
    await vi.waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(1));
    expect(api.stop).not.toHaveBeenCalled();
    await open();
    await click([...document.body.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Stop"));
    await vi.waitFor(() => expect(api.stop).toHaveBeenCalledWith("x"));
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ destructive: true });
  });

  it("Take over asks for confirmation", async () => {
    api.list.mockResolvedValue({ items: [enrollment({ id: "x" })], nextCursor: null });
    confirmDialog.mockResolvedValue(true);
    api.takeover.mockResolvedValue({});
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(buttons().find((b) => b.getAttribute("aria-label") === "Lead actions"));
    await click([...document.body.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Take over"));
    await vi.waitFor(() => expect(api.takeover).toHaveBeenCalledWith("x"));
    expect(confirmDialog).toHaveBeenCalledTimes(1);
  });

  it("a failed action shows the server's message in a toast", async () => {
    api.list.mockResolvedValue({ items: [enrollment({ id: "x" })], nextCursor: null });
    api.pause.mockRejectedValue({ response: { data: { success: false, message: "Only a lead being worked on can be paused" } } });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(buttons().find((b) => b.getAttribute("aria-label") === "Lead actions"));
    await click([...document.body.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Pause"));
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Only a lead being worked on can be paused" })),
    );
  });

  it("search is debounced, trimmed and passed as q", async () => {
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("No leads yet"));
    const input = document.body.querySelector(".search-input input") as HTMLInputElement;
    await setValue(input, "  ada  ");
    await vi.waitFor(() => expect(api.list).toHaveBeenLastCalledWith({ status: undefined, q: "ada", limit: 100 }));
    await vi.waitFor(() => expect(text()).toContain("No leads match"));
  });

  // BUG: the API rejects q longer than 120 characters (listSchema q.max(120)),
  // so a long paste turns the whole table into an error instead of a search.
  it("a very long search never sends more than the API accepts (120 chars)", async () => {
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("No leads yet"));
    const input = document.body.querySelector(".search-input input") as HTMLInputElement;
    await setValue(input, "x".repeat(500));
    await new Promise((r) => setTimeout(r, 400));
    const lastQ = api.list.mock.calls.at(-1)?.[0]?.q as string | undefined;
    expect((lastQ ?? "").length).toBeLessThanOrEqual(120);
  });

  // BUG: the API pages at 100 rows and returns nextCursor, but the tab ignores
  // it, so leads past the first 100 can never be seen or acted on.
  it("offers a way to see more when the API says there are more rows", async () => {
    api.list.mockResolvedValue({ items: [enrollment({ id: "x" })], nextCursor: "11111111-1111-4111-8111-111111111111" });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    expect(button(/load more|show more|next/i)).toBeTruthy();
  });

  it("Load more asks for the next page with the cursor and adds the rows", async () => {
    const cursor = "11111111-1111-4111-8111-111111111111";
    api.list
      .mockResolvedValueOnce({ items: [enrollment({ id: "x" })], nextCursor: cursor })
      .mockResolvedValueOnce({ items: [enrollment({ id: "y", lead: { id: "l2", name: "Grace Hopper", companyName: "Navy", email: "g@navy.example" } })], nextCursor: null });
    await render(<LeadsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(button("Load more"));
    await vi.waitFor(() => expect(text()).toContain("Grace Hopper"));
    expect(api.list).toHaveBeenLastCalledWith({ status: undefined, q: undefined, limit: 100, cursor });
    expect(text()).toContain("Ada Lovelace");
    expect(button("Load more")).toBeFalsy();
  });
});

// ============================================================
// Approvals
// ============================================================

describe("ApprovalsTab", () => {
  it("empty state when nothing waits", async () => {
    api.list.mockResolvedValue({ items: [], nextCursor: null });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Nothing to approve"));
    expect(api.list).toHaveBeenCalledWith({ status: "PENDING_APPROVAL", limit: 100 });
    expect(api.list).toHaveBeenCalledWith({ status: "WAITING_HUMAN", limit: 100 });
  });

  it("error state with retry", async () => {
    api.list.mockRejectedValueOnce(new Error("nope")).mockResolvedValue({ items: [], nextCursor: null });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load drafts. nope"));
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("Nothing to approve"));
  });

  it("shows only rows with a draft; handovers without a draft are not cards", async () => {
    api.list.mockImplementation(async ({ status }: { status: string }) =>
      status === "PENDING_APPROVAL"
        ? { items: [enrollment({ id: "a", status: "PENDING_APPROVAL", pendingDraft: { subject: "Hello Ada", bodyText: "Body A" } })], nextCursor: null }
        : {
            items: [
              enrollment({ id: "b", status: "WAITING_HUMAN", pendingDraft: { subject: "Re: price", bodyText: "Answer", kind: "REPLY" }, lead: { id: "l2", name: "Bob", companyName: null, email: "bob@x.example" } }),
              enrollment({ id: "c", status: "WAITING_HUMAN", pendingDraft: null, lead: { id: "l3", name: "Carol", companyName: null, email: null } }),
              enrollment({ id: "d", status: "WAITING_HUMAN", pendingDraft: { subject: "", bodyText: "" }, lead: { id: "l4", name: "Dan", companyName: null, email: null } }),
            ],
            nextCursor: null,
          },
    );
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    expect(text()).toContain("Bob");
    expect(text()).not.toContain("Carol");
    expect(text()).not.toContain("Dan");
    expect(text()).toContain("Reply to their message");
    expect(text()).toContain("An unsubscribe line is added");
  });

  it("approve without edits sends no edits; with edits sends trimmed edits", async () => {
    api.list.mockImplementation(async ({ status }: { status: string }) =>
      status === "PENDING_APPROVAL"
        ? { items: [enrollment({ id: "a", status: "PENDING_APPROVAL", pendingDraft: { subject: "Hello Ada", bodyText: "Body A" } })], nextCursor: null }
        : { items: [], nextCursor: null },
    );
    api.approve.mockResolvedValue({});
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(button("Approve and send"));
    await vi.waitFor(() => expect(api.approve).toHaveBeenCalledWith("a", undefined));

    const subject = document.body.querySelector(".ai-rep-draft input") as HTMLInputElement;
    await setValue(subject, "  New subject  ");
    await click(button("Approve and send"));
    await vi.waitFor(() => expect(api.approve).toHaveBeenLastCalledWith("a", { subject: "New subject", body: "Body A" }));
  });

  it("approve is disabled when subject or body is blank", async () => {
    api.list.mockImplementation(async ({ status }: { status: string }) =>
      status === "PENDING_APPROVAL"
        ? { items: [enrollment({ id: "a", status: "PENDING_APPROVAL", pendingDraft: { subject: "S", bodyText: "B" } })], nextCursor: null }
        : { items: [], nextCursor: null },
    );
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    const body = document.body.querySelector(".ai-rep-draft textarea") as HTMLTextAreaElement;
    await setValue(body, "   ");
    expect(button("Approve and send")?.disabled).toBe(true);
  });

  it("Stop on a draft asks first, then stops", async () => {
    api.list.mockImplementation(async ({ status }: { status: string }) =>
      status === "PENDING_APPROVAL"
        ? { items: [enrollment({ id: "a", status: "PENDING_APPROVAL", pendingDraft: { subject: "S", bodyText: "B" } })], nextCursor: null }
        : { items: [], nextCursor: null },
    );
    confirmDialog.mockResolvedValue(true);
    api.stop.mockResolvedValue({});
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(button("Stop"));
    await vi.waitFor(() => expect(api.stop).toHaveBeenCalledWith("a"));
  });

  it("a send the guard refuses shows the reason", async () => {
    api.list.mockImplementation(async ({ status }: { status: string }) =>
      status === "PENDING_APPROVAL"
        ? { items: [enrollment({ id: "a", status: "PENDING_APPROVAL", pendingDraft: { subject: "S", bodyText: "B" } })], nextCursor: null }
        : { items: [], nextCursor: null },
    );
    api.approve.mockRejectedValue({ response: { data: { message: "Cannot send: Lead is marked do not contact" } } });
    await render(<ApprovalsTab />);
    await vi.waitFor(() => expect(text()).toContain("Ada Lovelace"));
    await click(button("Approve and send"));
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Cannot send: Lead is marked do not contact" })),
    );
  });
});

// ============================================================
// Knowledge
// ============================================================

describe("KnowledgeTab", () => {
  it("loading, then error with retry", async () => {
    api.getSettings.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(settingsResponse());
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load the knowledge. offline"));
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("Your business"));
  });

  it("empty knowledge shows what is missing, and saves cleaned knowledge", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    api.updateSettings.mockResolvedValue({ settings: settingsFixture(), knowledgeReady: false });
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(text()).toContain("Still missing: pitch, call to action, at least one product."));
    await setValue(document.body.querySelector("textarea") as HTMLTextAreaElement, "  We fix roofs.  ");
    await vi.waitFor(() => expect(text()).toContain("Still missing: call to action, at least one product."));
    await click(button("Add product"));
    await setValue(document.body.querySelector('input[aria-label="Product 1 name"]') as HTMLInputElement, "Roofing");
    await setValue(document.body.querySelector('input[maxlength="160"]') as HTMLInputElement, "a call");
    await vi.waitFor(() => expect(text()).toContain("The business knowledge is ready."));
    await click(button("Save knowledge"));
    await vi.waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
    const sent = api.updateSettings.mock.calls[0][0].knowledge;
    expect(sent.pitch).toBe("We fix roofs.");
    expect(sent.callToAction).toBe("a call");
    expect(sent.products).toEqual([{ name: "Roofing", description: "" }]);
  });

  it("'Use my services list' fills the products from the suggestions (max 20)", async () => {
    const suggestions = Array.from({ length: 25 }, (_, i) => ({ name: `Service ${i + 1}`, description: "" }));
    api.getSettings.mockResolvedValue(settingsResponse({}, { suggestedProducts: suggestions }));
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Use my services list")).toBeTruthy());
    await click(button("Use my services list"));
    expect(document.body.querySelectorAll('input[aria-label$=" name"]')).toHaveLength(20);
    expect(button("Add product")?.disabled).toBe(true);
  });

  it("read-only for non-admins: no save, inputs disabled, no services button", async () => {
    perms.isOwnerOrAdmin = false;
    api.getSettings.mockResolvedValue(settingsResponse({}, { suggestedProducts: [{ name: "X", description: "" }] }));
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(text()).toContain("Only an owner or admin can change the business knowledge"));
    expect(button("Save knowledge")).toBeFalsy();
    expect(button("Use my services list")).toBeFalsy();
    const fieldsets = [...document.body.querySelectorAll("fieldset")];
    expect(fieldsets.length).toBeGreaterThan(0);
    expect(fieldsets.every((f) => f.disabled)).toBe(true);
  });

  it("a server validation error on save is shown", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    api.updateSettings.mockRejectedValue({ response: { data: { message: "knowledge.bookingLink: must be an https link" } } });
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Save knowledge"));
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "knowledge.bookingLink: must be an https link" })),
    );
  });

  // BUG: the server limits offers to 240, benefits to 160 and "never answer"
  // topics to 200 characters, but these inputs accept any length, so the save
  // fails with a server error after the user typed everything.
  it("list inputs enforce the server's length limits", async () => {
    api.getSettings.mockResolvedValue(
      settingsResponse({
        knowledge: { ...READY_KNOWLEDGE, products: [{ name: "Roof", description: "", benefits: ["b"] }], offers: ["o"], neverSay: ["n"] },
      }),
    );
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    const offer = [...document.body.querySelectorAll("input")].find((i) => i.value === "o")!;
    const benefit = [...document.body.querySelectorAll("input")].find((i) => i.value === "b")!;
    const never = [...document.body.querySelectorAll("input")].find((i) => i.value === "n")!;
    expect(offer.maxLength).toBe(240);
    expect(benefit.maxLength).toBe(160);
    expect(never.maxLength).toBe(200);
  });

  // BUG: a question typed without an answer (or an objection without an
  // answer) is silently thrown away on save, with no message to the user.
  it("does not silently drop a half-filled question on save", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    api.updateSettings.mockResolvedValue({ settings: settingsFixture({ knowledge: READY_KNOWLEDGE }), knowledgeReady: true });
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    await click(button("Add question"));
    await setValue(document.body.querySelector('input[aria-label="Question 1"]') as HTMLInputElement, "Do you work weekends?");
    await click(button("Save knowledge"));
    await new Promise((r) => setTimeout(r, 50));
    const saved = api.updateSettings.mock.calls[0]?.[0]?.knowledge;
    const droppedSilently = saved !== undefined && (saved.faqs ?? []).length === 0 && !/answer/i.test(JSON.stringify(toast.mock.calls));
    expect(droppedSilently).toBe(false);
  });

  // BUG: Field renders a <label> around the whole list. With no rows yet, the
  // first control inside that label is the "Add" button, so clicking the
  // label text or its hint ("Offers", "Up to 5") adds an empty row.
  it("clicking a list's label text does not add a row", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    await render(<KnowledgeTab />);
    await vi.waitFor(() => expect(button("Save knowledge")).toBeTruthy());
    const before = document.body.querySelectorAll("input").length;
    await click(fieldLabel("Offers"));
    await click(fieldLabel("Common questions"));
    expect(document.body.querySelectorAll("input").length).toBe(before);
  });
});

// ============================================================
// Settings
// ============================================================

describe("SettingsTab", () => {
  it("loading then error with retry", async () => {
    api.getSettings.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("Could not load settings. offline"));
    await click(button("Try again"));
    await vi.waitFor(() => expect(text()).toContain("How it works"));
  });

  it("feature off by default; switching on with missing knowledge shows the server error and reverts", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    api.updateSettings.mockRejectedValue({ response: { data: { message: "Fill in the business knowledge before switching AI Sales Rep on." } } });
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("How it works"));
    const toggle = document.body.querySelector('[aria-label="Switch AI Sales Rep on or off"]') as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(text()).toContain("Fill in the business knowledge first");
    await click(toggle);
    await vi.waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ enabled: true }));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    await vi.waitFor(() =>
      expect((document.body.querySelector('[aria-label="Switch AI Sales Rep on or off"]') as HTMLElement).getAttribute("aria-checked")).toBe("false"),
    );
  });

  it("pause everything calls pause-all, and resume-all when on", async () => {
    api.getSettings.mockResolvedValueOnce(settingsResponse()).mockResolvedValue(settingsResponse({ paused: true }));
    api.pauseAll.mockResolvedValue(settingsFixture({ paused: true }));
    api.resumeAll.mockResolvedValue(settingsFixture());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("How it works"));
    await click(document.body.querySelector('[aria-label="Pause everything"]'));
    await vi.waitFor(() => expect(api.pauseAll).toHaveBeenCalled());
    await vi.waitFor(() =>
      expect((document.body.querySelector('[aria-label="Pause everything"]') as HTMLElement).getAttribute("aria-checked")).toBe("true"),
    );
    await click(document.body.querySelector('[aria-label="Pause everything"]'));
    await vi.waitFor(() => expect(api.resumeAll).toHaveBeenCalled());
  });

  it("save sends the full patch with sorted days and parsed gaps", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ sendDays: [5, 1, 3] }));
    api.updateSettings.mockResolvedValue({ settings: settingsFixture(), knowledgeReady: false });
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await click(buttons().find((b) => b.textContent === "Autopilot"));
    await click(button("Save settings"));
    await vi.waitFor(() => expect(api.updateSettings).toHaveBeenCalled());
    expect(api.updateSettings.mock.calls[0][0]).toEqual({
      mode: "AUTOPILOT",
      autoAssignNewLeads: false,
      emailSteps: 4,
      stepGapDays: [0, 3, 7, 12],
      quietStart: "09:00",
      quietEnd: "18:00",
      sendDays: [1, 3, 5],
      maxPerLeadPerDay: 1,
      maxPerTenantPerDay: 100,
      allowPersonalEmails: false,
    });
    // `enabled` and `paused` are never part of a plain save.
    expect(api.updateSettings.mock.calls[0][0]).not.toHaveProperty("enabled");
    expect(api.updateSettings.mock.calls[0][0]).not.toHaveProperty("paused");
  });

  // BUG: jumping the number of emails by more than one (4 -> 6) builds the new
  // gaps from the old list, so the last gap restarts at 0 + 4: "0, 3, 7, 12, 16, 4".
  // That list is not increasing, Save stays enabled, and the server rejects it.
  it("raising the number of emails from 4 to 6 in one go builds increasing gaps", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const steps = document.body.querySelector('input[type="number"][max="6"]') as HTMLInputElement;
    await setValue(steps, "6");
    const gaps = document.body.querySelector('input[placeholder="0, 3, 7, 12"]') as HTMLInputElement;
    expect(gaps.value).toBe("0, 3, 7, 12, 16, 20");
  });

  it("the number of emails is clamped to 1..6 and mismatched gaps block saving", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const steps = document.body.querySelector('input[type="number"][max="6"]') as HTMLInputElement;
    const gaps = document.body.querySelector('input[placeholder="0, 3, 7, 12"]') as HTMLInputElement;
    await setValue(steps, "5");
    expect(gaps.value).toBe("0, 3, 7, 12, 16");
    await setValue(steps, "99");
    expect(steps.value).toBe("6");
    await setValue(steps, "");
    expect(gaps.value).toBe("0");
    await setValue(gaps, "0, 3");
    expect(button("Save settings")?.disabled).toBe(true);
  });

  it("an end time before the start, or no sending days, blocks saving", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ sendDays: [1] }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const [start] = [...document.body.querySelectorAll('input[type="time"]')] as HTMLInputElement[];
    await setValue(start, "19:00");
    expect(button("Save settings")?.disabled).toBe(true);
    await setValue(start, "09:00");
    expect(button("Save settings")?.disabled).toBe(false);
    await click(buttons().find((b) => b.textContent === "Mon"));
    expect(button("Save settings")?.disabled).toBe(true);
  });

  // BUG: the hint says the gaps must start at 0 and increase, and the server
  // rejects anything else, but Save stays enabled for "5, 3, 1, 0".
  it("gaps that do not start at 0 or do not increase block saving", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const gaps = document.body.querySelector('input[placeholder="0, 3, 7, 12"]') as HTMLInputElement;
    await setValue(gaps, "5, 3, 1, 0");
    expect(button("Save settings")?.disabled).toBe(true);
  });

  // BUG: the "Sending days" Field is a <label> wrapping the day buttons, so a
  // click on the words "Sending days" presses the first button and silently
  // switches Sunday on or off.
  it("clicking the 'Sending days' label does not toggle Sunday", async () => {
    api.getSettings.mockResolvedValue(settingsResponse());
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    const sun = buttons().find((b) => b.textContent === "Sun")!;
    expect(sun.getAttribute("aria-pressed")).toBe("false");
    await click(fieldLabel("Sending days"));
    expect(buttons().find((b) => b.textContent === "Sun")!.getAttribute("aria-pressed")).toBe("false");
  });

  // Same label problem for the Mode switch: clicking "Mode" flips Autopilot back to Approve first.
  it("clicking the 'Mode' label does not change the mode", async () => {
    api.getSettings.mockResolvedValue(settingsResponse({ mode: "AUTOPILOT" }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(button("Save settings")).toBeTruthy());
    await click(fieldLabel("Mode"));
    expect(buttons().find((b) => b.textContent === "Autopilot")!.getAttribute("aria-selected")).toBe("true");
  });

  it("non-admins see everything read-only and cannot change anything", async () => {
    perms.isOwnerOrAdmin = false;
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("Only an owner or admin can change these settings"));
    expect(button("Save settings")).toBeFalsy();
    await click(document.body.querySelector('[aria-label="Switch AI Sales Rep on or off"]'));
    await click(document.body.querySelector('[aria-label="Pause everything"]'));
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(api.pauseAll).not.toHaveBeenCalled();
  });

  // BUG: for non-admins the two switches at the top are not in the disabled
  // fieldset; they look live but do nothing when clicked ("no buttons that do
  // nothing").
  it("non-admins get disabled switches, not live-looking ones that do nothing", async () => {
    perms.isOwnerOrAdmin = false;
    api.getSettings.mockResolvedValue(settingsResponse({ knowledge: READY_KNOWLEDGE }));
    await render(<SettingsTab />);
    await vi.waitFor(() => expect(text()).toContain("Only an owner or admin"));
    for (const label of ["Switch AI Sales Rep on or off", "Pause everything"]) {
      const el = document.body.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
      expect(el.disabled || el.getAttribute("aria-disabled") === "true").toBe(true);
    }
  });
});

// ============================================================
// Page
// ============================================================

describe("AISalesRepPage", () => {
  beforeEach(() => {
    api.getSettings.mockResolvedValue(settingsResponse());
    api.overview.mockResolvedValue(overviewFixture());
    api.list.mockResolvedValue({ items: [], nextCursor: null });
  });

  it("renders six tabs for an owner or admin (Results added in Phase 4), defaults to Overview and shows the approvals count", async () => {
    await render(<AISalesRepPage />);
    await vi.waitFor(() => expect(text()).toContain("Latest activity"));
    const tabs = [...document.body.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs).toEqual(["Overview", "Leads", "Approvals2", "Knowledge", "Results", "Settings"]);
    expect(text()).toContain("AI Sales Rep");
  });

  it("a rep sees five tabs: Results is business-wide and is not offered, and ?tab=results falls back to Overview", async () => {
    perms.isOwnerOrAdmin = false;
    await render(<AISalesRepPage />, "/ai/sales-rep?tab=results");
    await vi.waitFor(() => expect(text()).toContain("Latest activity"));
    const tabs = [...document.body.querySelectorAll('[role="tab"]')].map((t) => t.textContent);
    expect(tabs).toEqual(["Overview", "Leads", "Approvals2", "Knowledge", "Settings"]);
    expect(document.body.querySelector('[data-testid="results-tab"]')).toBeNull();
  });

  it("an unknown ?tab falls back to Overview", async () => {
    await render(<AISalesRepPage />, "/ai/sales-rep?tab=../../admin");
    await vi.waitFor(() => expect(text()).toContain("Latest activity"));
  });

  it("?tab=settings opens Settings and switching tabs updates the URL", async () => {
    await render(<AISalesRepPage />, "/ai/sales-rep?tab=settings");
    await vi.waitFor(() => expect(text()).toContain("How it works"));
    await click([...document.body.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Leads"));
    expect(location).toBe("/ai/sales-rep?tab=leads");
    await click([...document.body.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Overview"));
    expect(location).toBe("/ai/sales-rep");
  });
});
