// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProspectingPage from "./Prospecting";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
const access = vi.hoisted(() => ({ canPerformAction: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: api }));
vi.mock("@/lib/access-control", () => ({ canPerformAction: access.canPerformAction }));

describe("Prospecting foundation", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    access.canPerformAction.mockReturnValue(true);
    api.get.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/status")
      ? { contextReady: true, providerConfigured: false, providerVerified: false, discoveryEnabled: false, sendingEnabled: false }
      : [] } }));
    api.post.mockResolvedValue({ data: { data: { id: "campaign-a", name: "Ontario roofing", maxCandidates: 20, maxPaidLookups: 0, maxCredits: 20, candidates: [] } } });
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
  async function render() { await act(async () => root.render(<ProspectingPage />)); }
  it("shows that discovery needs a key and never offers automatic send", async () => {
    await render();
    expect(container.textContent).toContain("People discovery: Configure a People Search key");
    expect(container.textContent).not.toContain("Send outreach");
  });
  it("previews discovered people before adding them to the review queue", async () => {
    const campaign = { id: "3990eab8-3e50-4632-9341-28115e8bf434", name: "Ontario roofing", status: "DRAFT", criteria: { regions: ["Ontario"], jobTitles: ["Owner"], industries: [] }, maxCandidates: 20, maxPaidLookups: 0, maxCredits: 0 };
    const preview = { query: { region: "Ontario", titles: ["Owner"], industries: [], page: 1 }, results: [{ id: "person123", firstName: "Ada", lastName: "Lovelace", company: "Acme", title: "Owner", region: "Ontario", industry: "", website: "" }], capacityLeft: 20, costCredits: 0, previewToken: "token" };
    api.get.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/status")
      ? { contextReady: true, providerConfigured: true, providerType: "apollo", discoveryEnabled: true }
      : url.endsWith("/candidates") ? { candidates: [], nextCursor: null }
      : url.endsWith(`/campaigns/${campaign.id}`) ? campaign : [campaign] } }));
    api.post.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/preview") ? preview : { id: "run-a" } } }));
    await render();
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Ontario roofing"))!.click());
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Preview people")!.click());
    expect(api.post).toHaveBeenCalledWith(`/prospecting/campaigns/${campaign.id}/discovery/preview`, preview.query);
    expect(container.textContent).toContain("Ada Lovelace");
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Confirm to review queue")!.click());
    expect(api.post).toHaveBeenCalledWith(`/prospecting/campaigns/${campaign.id}/discovery/confirm`, expect.objectContaining({ previewToken: "token", results: preview.results }));
  });
  it("hides provider, draft, and review controls from a viewer", async () => {
    access.canPerformAction.mockImplementation((_module: string, action: string) => action === "view");
    await render();
    expect(container.textContent).not.toContain("Save credential");
    expect(container.textContent).not.toContain("Save draft");
  });
  it("creates a draft with a credit cap and no discovery request", async () => {
    await render();
    const set = async (id: string, value: string) => { const field = container.querySelector(`#${id}`) as HTMLInputElement | HTMLTextAreaElement; await act(async () => { const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); }); };
    await set("campaign-name", "Ontario roofing");
    await set("campaign-regions", "Ontario");
    const save = [...container.querySelectorAll("button")].find(button => button.textContent === "Save draft")!;
    await act(async () => save.click());
    expect(api.post).toHaveBeenCalledWith("/prospecting/campaigns", expect.objectContaining({ maxCredits: 20, maxPaidLookups: 0 }));
    expect(api.post).toHaveBeenCalledTimes(1);
  });
  it("previews a CSV before confirmation and sends no provider request", async () => {
    const campaign = { id: "3990eab8-3e50-4632-9341-28115e8bf434", name: "Ontario roofing", status: "DRAFT", criteria: { regions: ["Ontario"] }, maxCandidates: 20, maxPaidLookups: 0, maxCredits: 0 };
    api.get.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/status")
      ? { contextReady: true, providerConfigured: false, providerVerified: false }
      : url.endsWith("/candidates") ? { candidates: [], nextCursor: null }
      : url.endsWith(`/campaigns/${campaign.id}`) ? campaign : [campaign] } }));
    api.post.mockImplementation(async (url: string) => ({ data: { data: url.endsWith("/preview")
      ? { acceptedCount: 1, rejectedCount: 0, capacityLeft: 20, previewToken: "token", errors: [] }
      : { id: "run-a", acceptedCount: 1 } } }));
    await render();
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent?.includes("Ontario roofing"))!.click());
    const fileInput = container.querySelector("#prospect-csv") as HTMLInputElement;
    const file = new File(["firstName,lastName,companyName,email,phone,region\nAda,Lovelace,Acme,ada@example.com,4165551212,Ontario"], "prospects.csv", { type: "text/csv" });
    await act(async () => { Object.defineProperty(fileInput, "files", { value: [file], configurable: true }); fileInput.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Preview CSV")!.click());
    expect(api.post).toHaveBeenCalledWith(`/prospecting/campaigns/${campaign.id}/imports/preview`, expect.any(FormData));
    expect(container.textContent).toContain("1 eligible");
    expect(api.post).toHaveBeenCalledTimes(1);
    await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Confirm import")!.click());
    expect(api.post).toHaveBeenCalledWith(`/prospecting/campaigns/${campaign.id}/imports`, expect.any(FormData));
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});
