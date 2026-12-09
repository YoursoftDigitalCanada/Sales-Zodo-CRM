// @vitest-environment jsdom
// QA for AI Sales Rep Phase 1 Task 12: the lead page card (switch, status, events,
// "Do not contact" and time zone), the leads-list chip and the per-lead status hook.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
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
const perms = vi.hoisted(() => ({ isOwnerOrAdmin: true, permissions: [] as string[] }));
const { confirmDialog, toast, updateLead } = vi.hoisted(() => ({ confirmDialog: vi.fn(), toast: vi.fn(), updateLead: vi.fn() }));

vi.mock("../services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/features/leads", () => ({ updateLead }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.isOwnerOrAdmin, permissions: perms.permissions }),
  useCanPerformAction: () => perms.isOwnerOrAdmin || perms.permissions.includes("sales_assistant.view"),
}));

import { LeadAiCard, AiRepLeadChip, useAiRepStatuses } from "./index";

// ---------- fixtures ----------

const READY = {
  pitch: "We fix roofs fast.",
  callToAction: "a 15-minute call",
  products: [{ name: "Roof repair", description: "Leaks fixed in a day" }],
};

function settings(over: Partial<AiRepSettings> = {}): SettingsResponse {
  return {
    settings: {
      id: "s1", tenantId: "t1", enabled: true, paused: false, mode: "APPROVE_FIRST", autoAssignNewLeads: false,
      knowledge: READY, emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: "09:00", quietEnd: "18:00",
      sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
      ...over,
    } as AiRepSettings,
    knowledgeReady: true,
    aiConfigured: true,
    suggestedProducts: [],
  };
}

function enrollment(over: Partial<AiRepEnrollment> = {}): AiRepEnrollment {
  return {
    id: "e1", leadId: "l1", status: "ACTIVE", step: 1, emailSteps: 4, product: "Roof repair",
    nextActionType: "EMAIL", nextActionAt: new Date(Date.now() + 86_400_000).toISOString(),
    lastActionAt: null, outcome: null, stopReason: null, pendingDraft: null,
    lead: { id: "l1", name: "Ada Lovelace", companyName: "Engines Ltd", email: "ada@engines.example" },
    ...over,
  } as AiRepEnrollment;
}

// ---------- harness ----------

let root: Root;
let container: HTMLDivElement;

async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await flush();
  return client;
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const text = () => document.body.textContent ?? "";
const switchNamed = (label: string) => document.body.querySelector(`[role="switch"][aria-label="${label}"]`) as HTMLButtonElement | null;
const click = async (el: Element | null | undefined) => {
  if (!el) throw new Error("element not found");
  await act(async () => { (el as HTMLElement).click(); });
  await flush();
};
const tzInput = () => document.body.querySelector(".ai-rep-lead-tz input") as HTMLInputElement;
const typeInto = async (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const blur = async (el: HTMLInputElement) => {
  await act(async () => { el.focus(); el.blur(); });
  await flush();
};

const baseProps = {
  leadId: "l1",
  leadName: "Ada Lovelace",
  hasEmail: true,
  timezone: null as string | null,
  doNotContact: false,
  canEdit: true,
  onSaved: vi.fn(),
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  confirmDialog.mockReset();
  toast.mockReset();
  updateLead.mockReset();
  baseProps.onSaved = vi.fn();
  perms.isOwnerOrAdmin = true;
  perms.permissions = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

// ---------- feature off / permissions ----------

describe("LeadAiCard: feature off and permissions", () => {
  it("renders nothing and asks nothing about the lead while the feature is off", async () => {
    api.getSettings.mockResolvedValue(settings({ enabled: false }));
    await render(<LeadAiCard {...baseProps} />);
    expect(text()).not.toContain("AI Sales Rep");
    expect(api.forLead).not.toHaveBeenCalled();
  });

  it("makes no AI Sales Rep request at all for a user without the sales assistant permission", async () => {
    perms.isOwnerOrAdmin = false;
    api.getSettings.mockResolvedValue(settings());
    await render(<LeadAiCard {...baseProps} />);
    expect(api.getSettings).not.toHaveBeenCalled();
    expect(api.forLead).not.toHaveBeenCalled();
    expect(text()).not.toContain("AI Sales Rep");
  });

  it("still shows an existing do-not-contact mark while the feature is off, without the AI switch", async () => {
    api.getSettings.mockResolvedValue(settings({ enabled: false }));
    await render(<LeadAiCard {...baseProps} doNotContact />);
    expect(text()).toContain("Do not contact");
    expect(switchNamed("AI Sales Rep for this lead")).toBeNull();
    expect(api.forLead).not.toHaveBeenCalled();
  });

  it("a settings error hides the card instead of breaking the lead page", async () => {
    api.getSettings.mockRejectedValue(new Error("boom"));
    await render(<LeadAiCard {...baseProps} />);
    expect(text()).not.toContain("AI Sales Rep");
  });

  it("read-only users see no switches and a disabled time zone field", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: enrollment(), events: [] });
    await render(<LeadAiCard {...baseProps} canEdit={false} timezone="Europe/London" />);
    expect(switchNamed("AI Sales Rep for this lead")).toBeNull();
    expect(switchNamed("Do not contact")).toBeNull();
    expect(tzInput().disabled).toBe(true);
    expect(tzInput().value).toBe("Europe/London");
  });
});

// ---------- status display ----------

describe("LeadAiCard: status", () => {
  it("shows friendly wording, the step, product and next action; never a raw code", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({
      enrollment: enrollment({ status: "WAITING_HUMAN", outcome: "INTERESTED", step: 2 }),
      events: [{ id: "v1", type: "HANDOVER", summary: "They want a call", createdAt: new Date().toISOString() }],
    });
    await render(<LeadAiCard {...baseProps} />);
    expect(text()).toContain("Needs you");
    expect(text()).toContain("2 of 4");
    expect(text()).toContain("Roof repair");
    expect(text()).toContain("They want a call");
    for (const raw of ["WAITING_HUMAN", "INTERESTED", "HANDOVER"]) expect(text()).not.toContain(raw);
    expect(switchNamed("AI Sales Rep for this lead")?.getAttribute("aria-checked")).toBe("true");
  });

  it("shows at most five events", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({
      enrollment: enrollment(),
      events: Array.from({ length: 9 }, (_, i) => ({ id: `v${i}`, type: "EMAIL_SENT", summary: `event-${i}`, createdAt: new Date().toISOString() })),
    });
    await render(<LeadAiCard {...baseProps} />);
    expect(document.body.querySelectorAll(".ai-rep-lead-events li").length).toBe(5);
  });

  it("a stopped enrollment shows the switch off", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: enrollment({ status: "STOPPED", outcome: "OPTED_OUT" }), events: [] });
    await render(<LeadAiCard {...baseProps} />);
    expect(switchNamed("AI Sales Rep for this lead")?.getAttribute("aria-checked")).toBe("false");
    expect(text()).toContain("Stopped");
  });

  it("says why a lead without email cannot be added", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: null, events: [] });
    await render(<LeadAiCard {...baseProps} hasEmail={false} />);
    expect(text()).toContain("no email address");
  });

  it("a forLead error does not break the card", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockRejectedValue(new Error("Lead not found"));
    await render(<LeadAiCard {...baseProps} />);
    expect(text()).toContain("Do not contact");
  });
});

// ---------- the AI switch ----------

describe("LeadAiCard: switch", () => {
  it("switching on enrols the lead and refreshes the card", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValueOnce({ enrollment: null, events: [] }).mockResolvedValue({ enrollment: enrollment(), events: [] });
    api.enroll.mockResolvedValue({ results: [{ leadId: "l1", enrolled: true }] });
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("AI Sales Rep for this lead"));
    expect(api.enroll).toHaveBeenCalledWith(["l1"]);
    expect(text()).toContain("Working");
  });

  it("a skipped enrolment shows the reason as an error", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: null, events: [] });
    api.enroll.mockResolvedValue({ results: [{ leadId: "l1", enrolled: false, reason: "Lead is marked do not contact" }] });
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("AI Sales Rep for this lead"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Lead is marked do not contact" }));
  });

  it("switching off asks first and stops only after a yes", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: enrollment(), events: [] });
    api.stop.mockResolvedValue(enrollment({ status: "STOPPED" }));
    confirmDialog.mockResolvedValueOnce(false);
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("AI Sales Rep for this lead"));
    expect(api.stop).not.toHaveBeenCalled();
    confirmDialog.mockResolvedValueOnce(true);
    await click(switchNamed("AI Sales Rep for this lead"));
    expect(api.stop).toHaveBeenCalledWith("e1");
  });

  it("a double click on the switch enrols once", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: null, events: [] });
    let resolve!: (v: unknown) => void;
    api.enroll.mockReturnValue(new Promise((r) => { resolve = r; }));
    await render(<LeadAiCard {...baseProps} />);
    const sw = switchNamed("AI Sales Rep for this lead");
    await act(async () => { sw!.click(); });
    await flush();
    await act(async () => { sw!.click(); });
    await act(async () => { resolve({ results: [{ leadId: "l1", enrolled: true }] }); });
    await flush();
    expect(api.enroll).toHaveBeenCalledTimes(1);
  });
});

// ---------- do not contact ----------

describe("LeadAiCard: do not contact", () => {
  beforeEach(() => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: enrollment(), events: [] });
  });

  it("turning it on asks first; no means nothing is saved", async () => {
    confirmDialog.mockResolvedValue(false);
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("Do not contact"));
    expect(confirmDialog).toHaveBeenCalled();
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("yes saves only the flag and tells the lead page", async () => {
    confirmDialog.mockResolvedValue(true);
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("Do not contact"));
    expect(updateLead).toHaveBeenCalledWith("l1", { doNotContact: true });
    expect(baseProps.onSaved).toHaveBeenCalledWith({ doNotContact: true });
  });

  it("a failed save shows an error and does not tell the lead page it changed", async () => {
    confirmDialog.mockResolvedValue(true);
    updateLead.mockRejectedValue(new Error("nope"));
    await render(<LeadAiCard {...baseProps} />);
    await click(switchNamed("Do not contact"));
    expect(baseProps.onSaved).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("clicking the explanation text next to the switch does not change the flag", async () => {
    updateLead.mockResolvedValue({});
    confirmDialog.mockResolvedValue(true);
    await render(<LeadAiCard {...baseProps} doNotContact />);
    const hint = [...document.body.querySelectorAll(".ai-rep-lead-dnc small")].find((el) => el.textContent?.includes("Blocks every AI message"));
    await click(hint);
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("clicking the 'Do not contact' title text does not change the flag", async () => {
    updateLead.mockResolvedValue({});
    confirmDialog.mockResolvedValue(true);
    await render(<LeadAiCard {...baseProps} />);
    const title = [...document.body.querySelectorAll(".ai-rep-lead-dnc strong")].find((el) => el.textContent === "Do not contact");
    await click(title);
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(updateLead).not.toHaveBeenCalled();
  });

  // ---- Round 2 (T12-1 re-check) ----

  it("the switch is not inside a <label>, so no text around it can trigger it", async () => {
    await render(<LeadAiCard {...baseProps} doNotContact />);
    const sw = switchNamed("Do not contact");
    expect(sw).not.toBeNull();
    expect(sw!.closest("label")).toBeNull();
  });

  it("clicking the title or the row itself while the flag is on asks nothing and saves nothing", async () => {
    updateLead.mockResolvedValue({});
    confirmDialog.mockResolvedValue(true);
    await render(<LeadAiCard {...baseProps} doNotContact />);
    const title = [...document.body.querySelectorAll(".ai-rep-lead-dnc strong")].find((el) => el.textContent === "Do not contact");
    await click(title);
    await click(document.body.querySelector(".ai-rep-lead-dnc"));
    await click(document.body.querySelector(".ai-rep-lead-dnc > span"));
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("turning it off asks first; no means nothing is saved", async () => {
    confirmDialog.mockResolvedValue(false);
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} doNotContact />);
    await click(switchNamed("Do not contact"));
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(String(confirmDialog.mock.calls[0][0])).toContain("Ada Lovelace");
    expect(updateLead).not.toHaveBeenCalled();
    expect(baseProps.onSaved).not.toHaveBeenCalled();
  });

  it("turning it off after a yes saves false, tells the lead page and says so", async () => {
    confirmDialog.mockResolvedValue(true);
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} doNotContact />);
    await click(switchNamed("Do not contact"));
    expect(updateLead).toHaveBeenCalledTimes(1);
    expect(updateLead).toHaveBeenCalledWith("l1", { doNotContact: false });
    expect(baseProps.onSaved).toHaveBeenCalledWith({ doNotContact: false });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Do not contact removed" }));
  });

  it("the turn-off confirmation is not the destructive 'mark' one", async () => {
    confirmDialog.mockResolvedValue(false);
    await render(<LeadAiCard {...baseProps} doNotContact />);
    await click(switchNamed("Do not contact"));
    const opts = confirmDialog.mock.calls[0][1] ?? {};
    expect(opts.confirmLabel).not.toBe("Mark do not contact");
  });

  it("while the feature is off, removing an existing mark still asks first", async () => {
    api.getSettings.mockResolvedValue(settings({ enabled: false }));
    confirmDialog.mockResolvedValue(false);
    await render(<LeadAiCard {...baseProps} doNotContact />);
    await click(switchNamed("Do not contact"));
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("a second click while the save is still running sends nothing more", async () => {
    confirmDialog.mockResolvedValue(true);
    let resolve!: (v: unknown) => void;
    updateLead.mockReturnValue(new Promise((r) => { resolve = r; }));
    await render(<LeadAiCard {...baseProps} doNotContact />);
    await click(switchNamed("Do not contact"));
    await click(switchNamed("Do not contact"));
    await act(async () => { resolve({}); });
    await flush();
    expect(updateLead).toHaveBeenCalledTimes(1);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
  });

  it("a read-only user with the flag on sees 'On' and clicking the row does nothing", async () => {
    await render(<LeadAiCard {...baseProps} doNotContact canEdit={false} />);
    await click(document.body.querySelector(".ai-rep-lead-dnc"));
    expect(document.body.querySelector(".ai-rep-lead-dnc")?.textContent).toMatch(/On$/);
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(updateLead).not.toHaveBeenCalled();
  });
});

// ---------- time zone ----------

describe("LeadAiCard: time zone", () => {
  beforeEach(() => {
    api.getSettings.mockResolvedValue(settings());
    api.forLead.mockResolvedValue({ enrollment: null, events: [] });
  });

  it("saves a valid zone on blur (trimmed)", async () => {
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} />);
    await typeInto(tzInput(), "  America/Toronto ");
    await blur(tzInput());
    expect(updateLead).toHaveBeenCalledWith("l1", { timezone: "America/Toronto" });
    expect(baseProps.onSaved).toHaveBeenCalledWith({ timezone: "America/Toronto" });
  });

  it("an invalid zone is refused without a request", async () => {
    await render(<LeadAiCard {...baseProps} />);
    await typeInto(tzInput(), "Mars/Olympus");
    await blur(tzInput());
    expect(updateLead).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("clearing the field sends null", async () => {
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} timezone="Europe/London" />);
    await typeInto(tzInput(), "   ");
    await blur(tzInput());
    expect(updateLead).toHaveBeenCalledWith("l1", { timezone: null });
  });

  it("an unchanged value sends nothing", async () => {
    await render(<LeadAiCard {...baseProps} timezone="Europe/London" />);
    await typeInto(tzInput(), " Europe/London ");
    await blur(tzInput());
    expect(updateLead).not.toHaveBeenCalled();
  });

  it("a failed save puts the old value back", async () => {
    updateLead.mockRejectedValue(new Error("nope"));
    await render(<LeadAiCard {...baseProps} timezone="Europe/London" />);
    await typeInto(tzInput(), "Asia/Tokyo");
    await blur(tzInput());
    expect(tzInput().value).toBe("Europe/London");
    expect(baseProps.onSaved).not.toHaveBeenCalled();
  });

  it("Enter saves once (not twice)", async () => {
    updateLead.mockResolvedValue({});
    await render(<LeadAiCard {...baseProps} />);
    const input = tzInput();
    await act(async () => { input.focus(); });
    await typeInto(input, "Asia/Tokyo");
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await flush();
    expect(updateLead).toHaveBeenCalledTimes(1);
  });
});

// ---------- chip ----------

describe("AiRepLeadChip", () => {
  it.each([
    ["ACTIVE", "Working"],
    ["PENDING_APPROVAL", "Waiting for your approval"],
    ["PAUSED", "Paused"],
    ["WAITING_HUMAN", "Needs you"],
  ])("shows %s as %s", async (status, label) => {
    await render(<AiRepLeadChip status={status} />);
    expect(text()).toContain(label);
    expect(text()).not.toContain(status);
  });

  it.each(["STOPPED", "COMPLETED", null, undefined, "", "WHATEVER"])("shows nothing for %s", async (status) => {
    await render(<AiRepLeadChip status={status as string | null | undefined} />);
    expect(text()).toBe("");
  });
});

// ---------- per-lead statuses hook ----------

function StatusProbe({ ids }: { ids: string[] }) {
  const map = useAiRepStatuses(ids);
  return <div data-testid="probe">{JSON.stringify([...map.entries()])}</div>;
}

describe("useAiRepStatuses", () => {
  it("does nothing while the feature is off", async () => {
    api.getSettings.mockResolvedValue(settings({ enabled: false }));
    await render(<StatusProbe ids={["a", "b"]} />);
    expect(api.list).not.toHaveBeenCalled();
    expect(text()).toBe("[]");
  });

  it("does nothing for an empty page", async () => {
    api.getSettings.mockResolvedValue(settings());
    await render(<StatusProbe ids={[]} />);
    expect(api.list).not.toHaveBeenCalled();
  });

  it("asks once for at most 100 unique ids with a limit that covers them", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.list.mockResolvedValue({ items: [{ leadId: "id-3", status: "ACTIVE" }], nextCursor: null });
    const ids = Array.from({ length: 130 }, (_, i) => `id-${i}`);
    await render(<StatusProbe ids={[...ids, "id-3", "id-3"]} />);
    expect(api.list).toHaveBeenCalledTimes(1);
    const params = api.list.mock.calls[0][0];
    expect(params.leadIds.length).toBeLessThanOrEqual(100);
    expect(new Set(params.leadIds).size).toBe(params.leadIds.length);
    expect(params.limit).toBeGreaterThanOrEqual(params.leadIds.length);
    expect(text()).toContain('["id-3","ACTIVE"]');
  });

  it("a list error leaves the chips empty instead of breaking the leads list", async () => {
    api.getSettings.mockResolvedValue(settings());
    api.list.mockRejectedValue(new Error("boom"));
    await render(<StatusProbe ids={["a"]} />);
    expect(text()).toBe("[]");
  });
});
