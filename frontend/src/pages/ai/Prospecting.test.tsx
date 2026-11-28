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
  it("shows disabled discovery and no automatic send action", async () => {
    await render();
    expect(container.textContent).toContain("Prospect discovery and email sending: Disabled");
    expect(container.textContent).not.toContain("Start discovery");
    expect(container.textContent).not.toContain("Send outreach");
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
});
