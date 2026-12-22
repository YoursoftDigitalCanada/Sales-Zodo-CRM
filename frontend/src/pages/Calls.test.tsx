// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CallsPage from "./Calls";

const { getCalls, getLeads, getLeadById, getDeals, getAIContacts, toast, loadAllPages } = vi.hoisted(() => ({
  getCalls: vi.fn(), getLeads: vi.fn(), getLeadById: vi.fn(), getDeals: vi.fn(), getAIContacts: vi.fn(), toast: vi.fn(), loadAllPages: vi.fn(),
}));
vi.mock("@/features/engagement/services/engagement-service", () => ({ getCalls, logCall: vi.fn(), updateCall: vi.fn(), deleteCall: vi.fn() }));
vi.mock("@/features/leads/services/leads-service", () => ({ getLeads, getLeadById }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDeals, getDealById: vi.fn() }));
vi.mock("@/features/sales-ai", () => ({ getAIContacts }));
vi.mock("@/features/clients/services/clients-service", () => ({ loadAllPages }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));

describe("call deep links", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    getCalls.mockResolvedValue([]);
    getLeads.mockResolvedValue([]);
    getLeadById.mockResolvedValue({ id: "lead-101", firstName: "Linked", lastName: "Lead" });
    getDeals.mockResolvedValue([]);
    loadAllPages.mockResolvedValue({ items: [], capped: false });
    getAIContacts.mockResolvedValue([]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it("opens a linked lead outside the first options page", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/calls?targetType=Lead&targetId=lead-101"]}><CallsPage /></MemoryRouter>
      </QueryClientProvider>,
    ));

    await vi.waitFor(() => expect(document.body.textContent).toContain("Record the call outcome"));
    expect(getLeadById).toHaveBeenCalledWith("lead-101");
    // Every lead is loaded (not just the first 100), so a call can link to any of them.
    expect(loadAllPages).toHaveBeenCalledWith("/leads");
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Linked CRM record could not be verified" }));
  });

  it("shows a dash in the direction filter while calls are unavailable (NEW-030)", async () => {
    getCalls.mockRejectedValue(new Error("offline"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/calls"]}><CallsPage /></MemoryRouter>
      </QueryClientProvider>,
    ));

    await vi.waitFor(() => expect(document.body.textContent).toContain("Calls could not be loaded"));
    const all = [...container.querySelectorAll("button")].find((button) => button.textContent?.startsWith("All"));
    expect(all?.textContent).toBe("All—");
    expect(container.textContent).not.toMatch(/0 of 0 calls/);
  });
});
