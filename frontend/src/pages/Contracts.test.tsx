// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContractsPage from "./Contracts";

const { apiGet, createContract, getClients, getContractContacts, getContracts, getDealById, getDeals, getQuoteById, getQuotes, toastError } = vi.hoisted(() => ({
  apiGet: vi.fn(), createContract: vi.fn(), getClients: vi.fn(), getContractContacts: vi.fn(),
  getContracts: vi.fn(), getDealById: vi.fn(), getDeals: vi.fn(), getQuoteById: vi.fn(),
  getQuotes: vi.fn(), toastError: vi.fn(),
}));

vi.mock("@/features/contracts", () => ({
  createContract, getContractContacts, getContracts,
}));
vi.mock("@/features/clients/services/clients-service", () => ({ getClients }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDealById, getDeals }));
vi.mock("@/features/quotes/services/quotes-service", () => ({ getQuoteById, getQuotes }));
vi.mock("@/lib/axios", () => ({ default: { get: apiGet } }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: () => true,
  useHasPermission: () => true,
}));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

describe("contract proposal prefill", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    apiGet.mockReset();
    createContract.mockReset().mockResolvedValue({ id: "contract-1" });
    getClients.mockReset().mockResolvedValue([]);
    getContractContacts.mockReset().mockResolvedValue([]);
    getContracts.mockReset().mockResolvedValue({ data: [] });
    getDealById.mockReset().mockResolvedValue({
      id: "deal-1", name: "Acme opportunity", quoteId: null,
      client: { id: "client-1", clientName: "Acme" },
    });
    getDeals.mockReset().mockResolvedValue([]);
    getQuoteById.mockReset().mockResolvedValue({
      id: "quote-1", quoteNumber: "PRO-001", linkedProjectId: "deal-1",
      client: { id: "client-1", clientName: "Acme" }, total: 1200,
      currency: "CAD", terms: "Net 30",
    });
    getQuotes.mockReset().mockResolvedValue({ data: [] });
    toastError.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const renderAt = async (query: string) => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[`/contracts?${query}`]}>
        <ContractsPage />
      </MemoryRouter>,
    ));
  };

  it("prefills the canonical quote despite a null Deal.quoteId", async () => {
    await renderAt("dealId=deal-1&quoteId=quote-1&proposalId=mirror-1&create=1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));

    expect(getDealById).toHaveBeenCalledWith("deal-1");
    expect(getQuoteById).toHaveBeenCalledWith("quote-1");
    expect(apiGet).not.toHaveBeenCalledWith(expect.stringContaining("/proposals/"));
    expect(toastError).not.toHaveBeenCalled();

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const titleInput = dialog.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(titleInput, "Service agreement");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "Save Contract")!;
    await act(async () => save.click());

    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({
      clientId: "client-1", projectId: "deal-1", quoteId: "quote-1", value: 1200,
    }));
  });

  it("rejects a quote linked to a different deal even when Deal.quoteId is null", async () => {
    getQuoteById.mockResolvedValueOnce({
      id: "quote-1", quoteNumber: "PRO-001", linkedProjectId: "deal-other",
      client: { id: "client-1", clientName: "Acme" }, total: 1200,
    });
    await renderAt("dealId=deal-1&quoteId=quote-1&create=1");

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("The Proposal does not belong to the selected Deal."));
    expect(document.body.querySelector('[role="dialog"]')?.textContent).not.toContain("PRO-001");
    expect(createContract).not.toHaveBeenCalled();
  });

  it("does not prefill a quote rejected by the tenant-scoped quote API", async () => {
    getQuoteById.mockRejectedValueOnce({ response: { data: { message: "Proposal does not belong to this tenant" } } });
    await renderAt("dealId=deal-1&quoteId=quote-foreign&create=1");

    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Proposal does not belong to this tenant"));
    expect(getQuoteById).toHaveBeenCalledWith("quote-foreign");
    expect(document.body.querySelector('[role="dialog"]')?.textContent).not.toContain("PRO-001");
    expect(createContract).not.toHaveBeenCalled();
  });

  it("resolves a legacy proposal mirror ID to its tenant-scoped quote", async () => {
    apiGet.mockResolvedValueOnce({ data: { data: { quoteId: "quote-1", projectId: "deal-1" } } });
    await renderAt("proposalId=mirror-1&create=1");

    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    expect(apiGet).toHaveBeenCalledWith("/proposals/mirror-1");
    expect(getQuoteById).toHaveBeenCalledWith("quote-1");
    expect(toastError).not.toHaveBeenCalled();
  });
});
