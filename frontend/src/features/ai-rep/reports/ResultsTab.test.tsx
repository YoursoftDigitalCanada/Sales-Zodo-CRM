// @vitest-environment jsdom
// The Results tab: loading, error, empty and filled states; the period choice; the prices form; the CSV export; who may see it.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyReport, sampleReport } from "./reports-fixture";

const api = vi.hoisted(() => ({ results: vi.fn(), settings: vi.fn(), saveSettings: vi.fn() }));
const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
const perms = vi.hoisted(() => ({ isOwnerOrAdmin: true }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock("./reports-service", () => ({ reportsApi: api }));
vi.mock("./reports-csv", () => ({ downloadCsv: csv.downloadCsv }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.isOwnerOrAdmin, permissions: [] }) }));

import { ResultsTab } from "./ResultsTab";
import { isEmptyReport } from "./reports-format";

let root: Root;
let host: HTMLDivElement;
const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
async function mount(ui = <ResultsTab />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  });
  await flush();
}
const text = () => host.textContent ?? "";
const button = (label: RegExp | string) => [...host.querySelectorAll("button")].find((b) => (typeof label === "string" ? b.textContent?.trim() === label : label.test(b.textContent ?? ""))) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => { el!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  await flush();
};
const setValue = async (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
  perms.isOwnerOrAdmin = true;
  api.results.mockResolvedValue(sampleReport());
  api.settings.mockResolvedValue({ currency: "USD", prices: { email: 0.01, callMinute: null, sms: null, whatsapp: null }, warn: { email: 0.02, message: 0.03 } });
  api.saveSettings.mockImplementation(async (s) => s);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ResultsTab", () => {
  it("shows a loading state first, then the numbers", async () => {
    let release: (v: unknown) => void = () => undefined;
    api.results.mockReturnValueOnce(new Promise((r) => { release = r; }));
    await mount();
    expect(text()).toContain("Counting the results");
    await act(async () => release(sampleReport()));
    await flush();
    expect(text()).not.toContain("Counting the results");
    expect(host.querySelector('[data-testid="results-funnel"]')).toBeTruthy();
    expect(text()).toContain("Leads enrolled");
    expect(text()).toContain("2026-12-01 to 2026-12-07");
  });

  it("asks for the last 30 days at first and shows the funnel, email, calls and messages", async () => {
    await mount();
    expect(api.results).toHaveBeenCalledWith({ days: 30 });
    const funnel = host.querySelector('[data-testid="results-funnel"]')!.textContent!;
    for (const w of ["Enrolled", "Contacted", "Replied or answered", "Interested", "Meeting booked", "Won", "75%", "40%"]) expect(funnel).toContain(w);
    expect(host.querySelector('[data-testid="results-email"]')!.textContent).toContain("50%"); // open rate
    expect(host.querySelector('[data-testid="results-calls"]')!.textContent).toContain("1 min 35 s");
    expect(host.querySelector('[data-testid="results-calls"]')!.textContent).toContain("Interested");
    expect(host.querySelector('[data-testid="results-messages"]')!.textContent).toContain("Not measured"); // SMS delivery rate
  });

  it("includes meetings from the booking service and the lookups during calls", async () => {
    await mount();
    const m = host.querySelector('[data-testid="results-meetings"]')!.textContent!;
    expect(m).toContain("AI on a call");
    expect(m).toContain("AI over email");
    const t = host.querySelector('[data-testid="results-tools"]')!.textContent!;
    expect(t).toContain("Product details and price");
    expect(t).toContain("1 of 2"); // book_meeting: one of two answered
    expect(t).toContain("Needed a person to follow up");
  });

  it("warns when opt-outs are above the level, and says tokens are not measured in the cost estimate", async () => {
    await mount();
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("Email (10%, limit 2%)");
    const cost = host.querySelector('[data-testid="results-cost"]')!.textContent!;
    expect(cost).toContain("Estimate");
    expect(cost).toContain("AI model tokens");
    expect(cost).toContain("Not measured");
    expect(cost).toContain("Not entered");
    expect(cost).toContain("$0.50");
  });

  it("has an empty state when nothing happened, and no charts", async () => {
    api.results.mockResolvedValue(emptyReport());
    await mount();
    expect(text()).toContain("Nothing happened in this period");
    expect(host.querySelector('[data-testid="results-funnel"]')).toBeNull();
    expect(isEmptyReport(emptyReport())).toBe(true);
    expect(isEmptyReport(sampleReport())).toBe(false);
  });

  it("shows the error with a Try again that asks again", async () => {
    api.results.mockRejectedValueOnce(new Error("boom"));
    await mount();
    expect(text()).toContain("Could not load the results");
    await click(button("Try again"));
    expect(api.results).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-testid="results-funnel"]')).toBeTruthy();
  });

  it("changes the period with the presets and with a custom range, and does not ask for a wrong range", async () => {
    await mount();
    await click(button("7 days"));
    expect(api.results).toHaveBeenLastCalledWith({ days: 7 });
    await click(button("Custom"));
    expect(text()).toContain("Choose the dates");
    const callsBefore = api.results.mock.calls.length;
    const from = host.querySelector('input[aria-label="From date"]') as HTMLInputElement;
    const to = host.querySelector('input[aria-label="To date"]') as HTMLInputElement;
    await setValue(to, "2026-12-01");
    await setValue(from, "2026-12-09");
    await flush();
    expect(api.results.mock.calls.length).toBe(callsBefore); // from after to: nothing asked
    expect(text()).toContain("Must not be before the start");
    await setValue(from, "2026-11-01");
    await flush();
    expect(api.results).toHaveBeenLastCalledWith({ from: "2026-11-01", to: "2026-12-01" });
  });

  it("exports the CSV of the numbers on screen; the button is off until they are loaded", async () => {
    let release: (v: unknown) => void = () => undefined;
    api.results.mockReturnValueOnce(new Promise((r) => { release = r; }));
    await mount();
    expect(button(/Export CSV/)!.disabled).toBe(true);
    await act(async () => release(sampleReport()));
    await flush();
    await click(button(/Export CSV/));
    expect(csv.downloadCsv).toHaveBeenCalledTimes(1);
    expect(csv.downloadCsv.mock.calls[0][0].range.from).toBe("2026-12-01");
  });

  it("edits the prices in a form, refuses a bad value, saves, and asks for fresh numbers", async () => {
    await mount();
    await click(button(/Prices/));
    await flush();
    expect(api.settings).toHaveBeenCalled();
    const dialog = document.querySelector('[role="dialog"]')!;
    const email = dialog.querySelector('input[aria-label="Email price"]') as HTMLInputElement;
    expect(email.value).toBe("0.01");
    const save = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Save") as HTMLButtonElement;
    await setValue(email, "-3");
    expect(save.disabled).toBe(true);
    await setValue(email, "0.02");
    const calls = dialog.querySelector('input[aria-label="Calls price"]') as HTMLInputElement;
    await setValue(calls, "0.1");
    expect(save.disabled).toBe(false);
    const before = api.results.mock.calls.length;
    await click(save);
    expect(api.saveSettings).toHaveBeenCalledWith({ currency: "USD", prices: { email: 0.02, callMinute: 0.1, sms: null, whatsapp: null }, warn: { email: 0.02, message: 0.03 } });
    expect(api.results.mock.calls.length).toBeGreaterThan(before);
  });
});
