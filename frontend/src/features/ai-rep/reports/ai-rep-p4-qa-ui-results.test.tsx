// @vitest-environment jsdom
// QA Phase 4 round 2: the Results tab as a person meets it. Only the network layer is mocked (reportsApi); the numbers on
// screen are compared with the numbers the API gave, charts for text alternatives, the CSV for what it really contains.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyReport, sampleReport } from "./reports-fixture";

const api = vi.hoisted(() => ({ results: vi.fn(), settings: vi.fn(), saveSettings: vi.fn() }));
const perms = vi.hoisted(() => ({ admin: true }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("./reports-service", () => ({ reportsApi: api }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ usePermissionSnapshot: () => ({ isOwnerOrAdmin: perms.admin, permissions: [] }), useCanPerformAction: () => true }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({
  aiRepApi: new Proxy({}, { get: () => () => new Promise(() => undefined) }),
}));
vi.mock("@/features/ai-rep/booking/booking-service", async () => {
  const actual = await vi.importActual<typeof import("@/features/ai-rep/booking/booking-service")>("@/features/ai-rep/booking/booking-service");
  return { ...actual, bookingApi: new Proxy({}, { get: () => () => new Promise(() => undefined) }) };
});

import { ResultsTab } from "./ResultsTab";
import { buildResultsCsv, csvCell, csvFileName, downloadCsv } from "./reports-csv";
import AISalesRepPage from "@/pages/ai/AISalesRep";

let root: Root;
let host: HTMLDivElement;
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const flush = async () => { for (let i = 0; i < 6; i++) await wait(0); };
async function mount(ui: React.ReactNode = <ResultsTab />, at = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>); });
  await flush();
}
const text = () => host.textContent ?? "";
const btn = (label: string | RegExp) => [...host.querySelectorAll("button")].find((b) => (typeof label === "string" ? b.textContent?.trim() === label : label.test(b.textContent ?? ""))) as HTMLButtonElement | undefined;
const click = async (el: Element | undefined | null) => { if (!el) throw new Error("not found"); await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true })); }); await flush(); };
const setValue = async (el: HTMLInputElement, value: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const card = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement;
const rows = (el: Element) => [...el.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => (td.textContent ?? "").trim()));

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.clearAllMocks();
  perms.admin = true;
  api.results.mockResolvedValue(sampleReport());
  api.settings.mockResolvedValue({ currency: "USD", prices: { email: 0.01, callMinute: null, sms: null, whatsapp: null }, warn: { email: 0.02, message: 0.03 } });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("Results tab: the numbers on screen are the API's numbers", () => {
  it("funnel, email, calls, messages, products, steps, opt-outs, meetings, tools, cost and work counts all match", async () => {
    await mount();
    await wait(1700); // KPI and funnel numbers count up
    expect(api.results).toHaveBeenCalledWith({ days: 30 });
    expect(rows(card("results-funnel"))).toEqual([
      ["Enrolled", "40", "100%", "—"],
      ["Contacted", "30", "75%", "75%"],
      ["Replied or answered", "12", "30%", "40%"],
      ["Interested", "6", "15%", "50%"],
      ["Meeting booked", "3", "7.5%", "50%"],
      ["Won", "1", "2.5%", "33.3%"],
    ]);
    const kpis = [...host.querySelectorAll(".ct-kpi")].map((k) => k.textContent ?? "");
    expect(kpis.join("|")).toMatch(/Leads enrolled\s*40/);
    expect(kpis.join("|")).toMatch(/Replied or answered\s*12/);
    expect(kpis.join("|")).toMatch(/Meetings booked\s*3/);
    expect(kpis.join("|")).toMatch(/Actions the AI took\s*80/);
    const email = card("results-email").textContent!;
    expect(email).toContain("50"); expect(email).toContain("4 automatic replies"); expect(email).toContain("50%"); expect(email).toContain("10 of 20 tracked"); expect(email).toContain("30%"); expect(email).toContain("9 of 30 leads");
    const calls = card("results-calls").textContent!;
    expect(calls).toContain("10"); expect(calls).toContain("40%"); expect(calls).toContain("4 answered"); expect(calls).toContain("1 min 35 s"); expect(calls).toContain("7 min in all");
    expect(calls).toMatch(/Interested2/); expect(calls).toMatch(/Not interested1/);
    const msgs = card("results-messages").textContent!;
    expect(msgs).toMatch(/WhatsApp\s*Sent8/); expect(msgs).toContain("75%"); expect(msgs).toContain("2 of 8 leads");
    expect(rows(card("results-products"))).toEqual([
      ["Roof repair", "25", "20", "40%", "4 (16%)", "2"],
      ["No product chosen", "15", "10", "40%", "2 (13.3%)", "1"],
    ]);
    expect(rows(card("results-steps"))).toEqual([["Email 1", "30", "6", "20%"], ["Email 2", "20", "3", "15%"], ["Call 1", "10", "4", "40%"]]);
    expect(rows(card("results-optouts")).map((r) => r.slice(0, 5))).toEqual([
      ["Email", "30", "3", "10%", "2%"], ["Call", "10", "0", "0%", "3%"], ["SMS", "0", "0", "Not measured", "3%"], ["WhatsApp", "8", "0", "0%", "3%"],
    ]);
    expect(text()).toMatch(/Opt-outs are above the warning level for Email \(10%, limit 2%\)/);
    expect(card("results-meetings").textContent).toMatch(/Booked3/);
    expect(card("results-meetings").textContent).toMatch(/Cancelled1/);
    expect(card("results-meetings").textContent).toMatch(/AI over email1/);
    expect(card("results-meetings").textContent).toMatch(/AI on a call2/);
    expect(card("results-tools").textContent).toContain("3 of 3");
    expect(card("results-tools").textContent).toContain("1 of 2");
    expect(card("results-saved").textContent).toContain("80 actions");
    expect(text()).toContain("2026-12-01 to 2026-12-07 · 7 days · times in America/Toronto");
  });

  it("says Not measured for the AI model tokens, in the screen and nowhere invents a figure", async () => {
    await mount();
    const tokens = rows(card("results-cost")).find((r) => r[0] === "AI model tokens")!;
    expect(tokens).toEqual(["AI model tokens", "Not measured", "Not measured", "Not measured"]);
    expect(card("results-cost").textContent).toContain("Estimate");
    expect(rows(card("results-cost")).find((r) => r[0] === "Emails")).toEqual(["Emails", "50 emails", "$0.01", "$0.50"]);
  });

  it("a cost line that has a quantity but no price does not claim the quantity was not measured", async () => {
    // P4-UI-R2-BUG-2: Calls were measured (7 minutes); only the price is missing.
    await mount();
    const calls = rows(card("results-cost")).find((r) => r[0] === "Calls")!;
    expect(calls[1]).toBe("7 minutes");
    expect(calls[2]).toBe("Not entered");
    expect(calls[3]).not.toBe("Not measured");
  });
});

describe("Results tab: charts", () => {
  it("the hour and weekday charts have a text alternative with the values", async () => {
    // P4-UI-R2-BUG-3: the bars are plain divs; the value shows only in a mouse hover tip.
    await mount();
    const charts = [...card("results-time").querySelectorAll(".bars")];
    expect(charts).toHaveLength(2);
    for (const chart of charts) {
      const labelled = chart.getAttribute("role") === "img" && Boolean(chart.getAttribute("aria-label"));
      const hasTable = Boolean(chart.parentElement?.querySelector("table, ul, dl"));
      expect([chart.outerHTML.slice(0, 60), labelled || hasTable]).toEqual([chart.outerHTML.slice(0, 60), true]);
    }
  });

  it("days with no calls are not drawn as a measured 0% answer rate", async () => {
    // P4-UI-R2-BUG-4: six weekdays have answerRate null (no calls) but the chart plots them as 0%.
    await mount();
    const weekday = [...card("results-time").querySelectorAll(".bars")][1];
    expect(weekday.querySelectorAll(".bars-col").length).toBe(1); // only Thursday had calls
  });

  it("the funnel and the steps chart are backed by tables with the same numbers", async () => {
    await mount();
    expect(card("results-funnel").querySelectorAll(".funnel li").length).toBe(6);
    expect(card("results-steps").querySelector("table")).not.toBeNull();
  });

  it("every table can scroll sideways on a narrow screen instead of overflowing the page", async () => {
    // P4-UI-R2-BUG-5: the funnel and step tables are white-space: nowrap and not inside an overflow-x: auto box.
    await mount();
    for (const table of [...host.querySelectorAll("table.ai-rep-table")]) {
      expect([table.querySelector("th")?.textContent, Boolean(table.closest(".ai-rep-scroll"))]).toEqual([table.querySelector("th")?.textContent, true]);
    }
  });
});

describe("Results tab: periods and states", () => {
  it("the presets ask for 7, 30 and 90 days; a custom period needs both dates in order", async () => {
    await mount();
    for (const [label, days] of [["7 days", 7], ["90 days", 90], ["30 days", 30]] as const) {
      await click(btn(label));
      expect(api.results).toHaveBeenLastCalledWith({ days });
    }
    api.results.mockClear();
    await click(btn("Custom"));
    expect(text()).toContain("Choose the dates");
    expect(api.results).not.toHaveBeenCalled();
    const from = host.querySelector('input[aria-label="From date"]') as HTMLInputElement;
    const to = host.querySelector('input[aria-label="To date"]') as HTMLInputElement;
    await setValue(from, "2026-12-10");
    await setValue(to, "2026-12-01");
    expect(api.results).not.toHaveBeenCalled();
    expect(text()).toContain("Must not be before the start");
    await setValue(to, "2026-12-12");
    expect(api.results).toHaveBeenLastCalledWith({ from: "2026-12-10", to: "2026-12-12" });
  });

  it("a custom period longer than the 366 days the server allows is stopped on the screen with a clear message", async () => {
    // P4-UI-R2-BUG-6: today the request is sent, the server answers 400, and a pointless "Try again" is offered.
    api.results.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 400, data: { message: "The range is at most 366 days" } } }));
    await mount();
    await click(btn("Custom"));
    await setValue(host.querySelector('input[aria-label="From date"]') as HTMLInputElement, "2024-01-01");
    await setValue(host.querySelector('input[aria-label="To date"]') as HTMLInputElement, "2026-01-01");
    expect(api.results).not.toHaveBeenCalledWith({ from: "2024-01-01", to: "2026-01-01" });
    expect(text()).toMatch(/366/);
  });

  it("shows loading, then the error with a working Try again, then an honest empty state", async () => {
    api.results.mockReturnValue(new Promise(() => undefined));
    await mount();
    expect(text()).toContain("Counting the results…");
    expect(btn(/Export CSV/)?.disabled).toBe(true);
    api.results.mockReset();
    api.results.mockRejectedValueOnce(Object.assign(new Error("x"), { response: { status: 500, data: { message: "Server is down" } } })).mockResolvedValue(emptyReport());
    await mount(<ResultsTab key="b" />);
    expect(text()).toContain("Could not load the results");
    expect(btn(/Export CSV/)?.disabled).toBe(true);
    await click(btn("Try again"));
    expect(text()).toContain("Nothing happened in this period");
    expect(text()).toContain("between 2026-12-01 and 2026-12-07");
    expect(host.querySelector('[data-testid="results-funnel"]')).toBeNull();
  });

  it("a quiet period with only a booked meeting is not called empty", async () => {
    const r = emptyReport();
    r.meetings = { booked: 1, cancelled: 0, bySource: { LINK: 1 }, bookedOnCalls: 0 };
    api.results.mockResolvedValue(r);
    await mount();
    expect(text()).not.toContain("Nothing happened");
  });

  it("zero calls says so instead of drawing empty charts", async () => {
    const r = sampleReport();
    r.channels.calls = { placed: 0, answered: 0, answerRate: null, averageSeconds: null, totalMinutes: 0, outcomes: {} };
    api.results.mockResolvedValue(r);
    await mount();
    expect(card("results-time").querySelector(".bars")).toBeNull();
    expect(text()).toContain("No calls yet");
    expect(card("results-calls").textContent).toContain("Not measured"); // average length
  });
});

describe("Results tab: who sees it", () => {
  it("a non-admin has no Results tab, and ?tab=results does not open it or call the API", async () => {
    perms.admin = false;
    await mount(<AISalesRepPage />, "/ai/sales-rep?tab=results");
    expect([...host.querySelectorAll('[role="tab"], button')].some((b) => b.textContent?.trim() === "Results")).toBe(false);
    expect(host.querySelector('[data-testid="results-tab"]')).toBeNull();
    expect(api.results).not.toHaveBeenCalled();
    perms.admin = true;
    await mount(<AISalesRepPage key="admin" />, "/ai/sales-rep?tab=results");
    expect(host.querySelector('[data-testid="results-tab"]')).not.toBeNull();
  });
});

describe("Results tab: prices", () => {
  it("loads the saved prices, refuses bad ones, and saves what was typed", async () => {
    api.saveSettings.mockImplementation(async (s: unknown) => s);
    await mount();
    await click(btn(/Prices/));
    expect((document.querySelector('input[aria-label="Email price"]') as HTMLInputElement).value).toBe("0.01");
    const save = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save") as HTMLButtonElement;
    const price = document.querySelector('input[aria-label="Calls price"]') as HTMLInputElement;
    for (const bad of ["abc", "-1", "100001"]) {
      await setValue(price, bad);
      expect([bad, save().disabled]).toEqual([bad, true]);
    }
    await setValue(price, "0.25");
    expect(save().disabled).toBe(false);
    const cur = document.querySelector('input[aria-label="Currency"]') as HTMLInputElement;
    await setValue(cur, "eur");
    await act(async () => { save().click(); });
    await flush();
    expect(api.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ currency: "EUR", prices: expect.objectContaining({ callMinute: 0.25, email: 0.01 }) }));
  });
});

// ───────────────────────────────────────────────────────── CSV
describe("CSV export", () => {
  it("neutralises = + - @ tab and carriage return at the start of text, quotes commas, quotes and new lines", () => {
    for (const bad of ["=1+1", "+1", "-1+2", "@SUM(A1)", "\tcmd", "\rcmd", "=HYPERLINK(\"http://x\")"]) {
      const cell = csvCell(bad);
      expect([bad, cell.replace(/^"/, "").startsWith("'")]).toEqual([bad, true]);
    }
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
    expect(csvCell(-5)).toBe("-5"); // a real negative number is not text
    expect(csvCell(null)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
    expect(csvCell("plain")).toBe("plain");
  });

  it("a product name a lead could influence cannot run as a formula, through the whole report", () => {
    const r = sampleReport();
    r.products[0].product = "=cmd|' /C calc'!A0";
    r.products[1].product = "@evil, \"inc\"";
    const csv = buildResultsCsv(r);
    expect(csv).toContain("'=cmd|' /C calc'!A0");
    expect(csv).toContain('"\'@evil, ""inc"""');
    for (const line of csv.split("\r\n")) expect(line.split(",")[0].replace(/^"/, "")).not.toMatch(/^[=+@\t\r]/);
  });

  it("holds the same numbers as the screen, with Not measured spelt out, CRLF lines and a file name with the dates", () => {
    const r = sampleReport();
    const csv = buildResultsCsv(r);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("AI Sales Rep results,2026-12-01 to 2026-12-07,America/Toronto");
    const section = (title: string) => { const i = lines.indexOf(title); const out: string[] = []; for (let j = i + 2; lines[j]; j++) out.push(lines[j]); return out; };
    expect(section("Funnel")).toEqual(["Enrolled,40,100,not measured", "Contacted,30,75,75", "Replied or answered,12,30,40", "Interested,6,15,50", "Meeting booked,3,7.5,50", "Won,1,2.5,33.3"]);
    expect(section("By step")).toEqual(["EMAIL,1,30,6,20", "EMAIL,2,20,3,15", "CALL,1,10,4,40"]);
    expect(section("Meetings")).toEqual(["3,1,2"]);
    const cost = section("Cost estimate (USD)");
    expect(cost).toContain("AI model tokens,not measured,token,not entered,not measured");
    expect(cost).toContain("Emails,50,email,0.01,0.5");
    expect(section("Calls by weekday (lead local time)")).toEqual(["Thursday,10,4,40"]);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csvFileName(r)).toBe("ai-sales-rep-results-2026-12-01-to-2026-12-07.csv");
  });

  it("the Export CSV button downloads exactly that file with a byte order mark and the dated name", async () => {
    const created: Blob[] = [];
    const names: string[] = [];
    (URL as any).createObjectURL = vi.fn((b: Blob) => { created.push(b); return "blob:x"; });
    (URL as any).revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    await mount();
    await act(async () => { btn(/Export CSV/)!.click(); });
    expect(names).toEqual(["ai-sales-rep-results-2026-12-01-to-2026-12-07.csv"]);
    const bytes = await new Promise<Uint8Array>((res) => { const fr = new FileReader(); fr.onload = () => res(new Uint8Array(fr.result as ArrayBuffer)); fr.readAsArrayBuffer(created[0]); });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(buildResultsCsv(sampleReport()));
    expect(created[0].type).toContain("text/csv");
    click.mockRestore();
    void downloadCsv;
  });
});

// ───────────────────────────────────────────────────────── no made-up data
describe("no made-up data", () => {
  it("the Results sources contain no sample figures, and the fixture is not imported by any screen code", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.resolve(__dirname);
    for (const f of ["ResultsTab.tsx", "reports-format.ts", "reports-service.ts", "reports-csv.ts"]) {
      const code = fs.readFileSync(path.join(dir, f), "utf8");
      expect([f, /reports-fixture|sampleReport|lorem|dummy|Math\.random|faker/i.test(code)]).toEqual([f, false]);
    }
  });
});
