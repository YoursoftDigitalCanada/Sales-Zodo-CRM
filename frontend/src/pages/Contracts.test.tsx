// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContractsPage from "./Contracts";

const { apiGet, createContract, deleteContract, downloadContractPdf, getClients, getContractById, getContractContacts, getContracts, getDealById, getDeals, getQuoteById, getQuotes, sendContract, toastError, toastSuccess } = vi.hoisted(() => ({
  apiGet: vi.fn(), createContract: vi.fn(), getClients: vi.fn(), getContractContacts: vi.fn(),
  deleteContract: vi.fn(), downloadContractPdf: vi.fn(), getContractById: vi.fn(),
  getContracts: vi.fn(), getDealById: vi.fn(), getDeals: vi.fn(), getQuoteById: vi.fn(),
  getQuotes: vi.fn(), sendContract: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn(),
}));

vi.mock("@/features/contracts", () => ({
  createContract, deleteContract, downloadContractPdf, getContractById, getContractContacts, getContracts, sendContract,
}));
vi.mock("@/lib/access-control", () => ({ canAccessFeature: (feature: string) => feature !== "files" }));
vi.mock("@/features/clients/services/clients-service", () => ({ getClients }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDealById, getDeals }));
vi.mock("@/features/quotes/services/quotes-service", () => ({ getQuoteById, getQuotes }));
vi.mock("@/lib/axios", () => ({ default: { get: apiGet } }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: () => true,
  useHasPermission: () => true,
}));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

function CreatorDestination() {
  const location = useLocation();
  return <div data-testid="creator-url">{location.pathname}{location.search}</div>;
}

describe("contract list actions", () => {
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
    getContractById.mockReset();
    deleteContract.mockReset().mockResolvedValue(undefined);
    downloadContractPdf.mockReset().mockResolvedValue(new Blob(["%PDF-1.4"], { type: "application/pdf" }));
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:contract-pdf") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    sendContract.mockReset().mockResolvedValue({ id: "contract-1", status: "SENT" });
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
    toastSuccess.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const renderAt = async (query: string) => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[`/contracts?${query}`]}>
        <Routes>
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contracts/new" element={<CreatorDestination />} />
        </Routes>
      </MemoryRouter>,
    ));
  };

  it("opens the full creator for a legacy Deal and Proposal create link", async () => {
    await renderAt("dealId=deal-1&quoteId=quote-1&proposalId=mirror-1&create=1");
    await vi.waitFor(() => expect(document.querySelector('[data-testid="creator-url"]')?.textContent)
      .toBe("/contracts/new?dealId=deal-1&quoteId=quote-1&proposalId=mirror-1"));
    expect(createContract).not.toHaveBeenCalled();
  });

  it("opens the full creator from the contracts toolbar", async () => {
    await renderAt("");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Create Contract"));
    const create = [...document.body.querySelectorAll("button")].find((item) => item.textContent?.includes("Create Contract"));
    await act(async () => create?.click());
    await vi.waitFor(() => expect(document.querySelector('[data-testid="creator-url"]')?.textContent).toBe("/contracts/new"));
  });

  it("resends to the saved signing recipient with a stable request ID", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => "7258d396-afdb-4abd-9ecb-84951d49304c" });
    getContracts.mockResolvedValueOnce({ data: [{
      id: "contract-1", contractNumber: "CT-00001", title: "Sales Contract", status: "SENT",
      client: { id: "client-1", clientName: "Acme", primaryEmail: "company@example.com" },
      contact: { id: "contact-1", contactName: "Buyer", email: "old@example.com" },
      signingRecipientEmail: "actual@example.com", signingEmailSentAt: "2026-05-01T10:00:00.000Z",
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z",
    }] });
    await renderAt("");
    await vi.waitFor(() => expect(document.body.querySelector('button[aria-label="Send CT-00001"]')).not.toBeNull());

    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Send CT-00001"]')!.click());
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("actual@example.com");

    await act(async () => {
      [...dialog.querySelectorAll("button")].find((button) => button.textContent?.includes("Resend Contract"))!.click();
    });
    expect(sendContract).toHaveBeenCalledWith("contract-1", "actual@example.com", "7258d396-afdb-4abd-9ecb-84951d49304c");
    expect(toastSuccess).toHaveBeenCalledWith("Contract email accepted for delivery to actual@example.com");
  });

  it("opens a signed PDF from the contract when Documents is disabled and retains the signed contract", async () => {
    getContracts.mockResolvedValue({ data: [{
      id: "contract-1", contractNumber: "CT-00003", title: "Internship Agreement", kind: "CONTRACTOR", status: "ACTIVE",
      contactId: "contact-1", contact: { id: "contact-1", contactName: "Test Test" },
      signedFileId: "signed-file-1", signerName: "Signer", signedAt: "2026-10-18T00:00:00.000Z",
      startDate: "2025-09-01T00:00:00.000Z", endDate: "2026-01-01T00:00:00.000Z",
      value: 150, currency: "CAD", createdAt: "2026-10-18T00:00:00.000Z", updatedAt: "2026-10-18T00:00:00.000Z",
    }] });
    await renderAt("contractId=contract-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Signed copy saved to Documents"));
    expect(document.body.querySelector('a[href="/contacts?contactId=contact-1"]')).not.toBeNull();
    expect([...document.body.querySelectorAll("button")].some((button) => button.textContent === "View PDF")).toBe(true);
    expect([...document.body.querySelectorAll("button")].some((button) => button.textContent === "Delete")).toBe(false);
    expect([...document.body.querySelectorAll("button")].some((button) => button.textContent === "Save to Documents")).toBe(false);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const download = [...document.body.querySelectorAll("button")].find((button) => button.textContent === "Download signed PDF");
    await act(async () => download?.click());
    await vi.waitFor(() => expect(anchorClick).toHaveBeenCalledOnce());
    const view = [...document.body.querySelectorAll("button")].find((button) => button.textContent === "View document");
    await act(async () => view?.click());
    await vi.waitFor(() => expect(downloadContractPdf).toHaveBeenCalledWith("contract-1"));
    await vi.waitFor(() => expect(document.body.querySelector('iframe[title="Contract CT-00003 PDF"]')).not.toBeNull());
  });
});
