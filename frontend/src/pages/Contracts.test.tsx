// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContractsPage from "./Contracts";

const { apiGet, apiPost, createContract, declineContract, deleteContract, downloadContractPdf, getClients, getContractById, getContractContacts, getContracts, getDealById, getDeals, getQuoteById, getQuotes, sendContract, toastError, toastSuccess } = vi.hoisted(() => ({
  apiGet: vi.fn(), apiPost: vi.fn(), createContract: vi.fn(), getClients: vi.fn(), getContractContacts: vi.fn(),
  declineContract: vi.fn(), deleteContract: vi.fn(), downloadContractPdf: vi.fn(), getContractById: vi.fn(),
  getContracts: vi.fn(), getDealById: vi.fn(), getDeals: vi.fn(), getQuoteById: vi.fn(),
  getQuotes: vi.fn(), sendContract: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn(),
}));

vi.mock("@/features/contracts", () => ({
  createContract, declineContract, deleteContract, downloadContractPdf, getContractById, getContractContacts, getContracts, sendContract,
}));
vi.mock("@/lib/access-control", () => ({ canAccessFeature: (feature: string) => feature !== "files" }));
vi.mock("@/features/clients/services/clients-service", () => ({ getClients, getAllClients: getClients }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDealById, getDeals }));
vi.mock("@/features/quotes/services/quotes-service", () => ({ getQuoteById, getQuotes }));
vi.mock("@/lib/axios", () => ({ default: { get: apiGet, post: apiPost } }));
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
    apiPost.mockReset().mockResolvedValue({ data: {} });
    createContract.mockReset().mockResolvedValue({ id: "contract-1" });
    getClients.mockReset().mockResolvedValue([]);
    getContractContacts.mockReset().mockResolvedValue([]);
    getContracts.mockReset().mockResolvedValue({ data: [] });
    getContractById.mockReset();
    deleteContract.mockReset().mockResolvedValue(undefined);
    declineContract.mockReset();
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

  it("confirms decline with an optional reason from contract detail", async () => {
    const contract = { id: "contract-1", contractNumber: "CT-001", title: "Service agreement", status: "SENT", signingStatus: "OWNER_ISSUED",
      customerSignedAt: "2026-05-02T10:30:00.000Z", client: { id: "client-1", clientName: "Acme" }, contact: null,
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z", value: 2500, currency: "CAD",
      createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-02T00:00:00.000Z" };
    const declined = { ...contract, status: "CANCELLED", declinedAt: "2026-05-03T00:00:00.000Z", declinedByRole: "TEAM", declineReason: "Terms changed" };
    getContracts.mockResolvedValueOnce({ data: [contract] }).mockResolvedValue({ data: [declined] });
    declineContract.mockResolvedValue(declined);
    await renderAt("contractId=contract-1");
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("CT-001"));
    await act(async () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Decline")?.click());
    expect(declineContract).not.toHaveBeenCalled();
    const reason = document.body.querySelector<HTMLTextAreaElement>('#crm-decline-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(reason, "Terms changed");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.includes("Confirm decline"))?.click());
    expect(declineContract).toHaveBeenCalledWith("contract-1", "Terms changed");
    expect(document.body.textContent).toContain("Declined");
    expect(document.body.textContent).toContain("Terms changed");
    expect(document.body.textContent).toContain("Download customer-signed PDF");
  });

  it("resends to the saved signing recipient with a stable request ID", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => "7258d396-afdb-4abd-9ecb-84951d49304c" });
    getContracts.mockResolvedValueOnce({ data: [{
      id: "contract-1", contractNumber: "CT-00001", title: "Sales Contract", status: "SENT",
      client: { id: "client-1", clientName: "Acme", primaryEmail: "company@example.com" },
      contact: { id: "contact-1", contactName: "Buyer", email: "old@example.com" },
      signingRecipientEmail: "actual@example.com", ownerSignerEmail: "owner@example.com", signingEmailSentAt: "2026-05-01T10:00:00.000Z",
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z",
    }] });
    await renderAt("");
    await vi.waitFor(() => expect(document.body.querySelector('button[aria-label="Send CT-00001"]')).not.toBeNull());

    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Send CT-00001"]')!.click());
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("actual@example.com");
    expect(dialog.querySelector<HTMLInputElement>('#contract-owner-email')?.value).toBe("owner@example.com");

    await act(async () => {
      [...dialog.querySelectorAll("button")].find((button) => button.textContent?.includes("Resend Contract"))!.click();
    });
    expect(sendContract).toHaveBeenCalledWith("contract-1", "actual@example.com", "owner@example.com", "7258d396-afdb-4abd-9ecb-84951d49304c");
    expect(toastSuccess).toHaveBeenCalledWith("Contract email accepted for delivery to actual@example.com");
  });

  it("distinguishes sent, link opened, PDF viewed, awaiting company, and fully signed progress", async () => {
    const base = {
      title: "Sales Contract", client: { id: "client-1", clientName: "Acme" }, contact: null,
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-01T00:00:00.000Z",
    };
    getContracts.mockResolvedValueOnce({ data: [
      { ...base, id: "sent", contractNumber: "CT-SENT", status: "SENT", signingStatus: "ISSUED" },
      { ...base, id: "opened", contractNumber: "CT-OPENED", status: "SENT", signingStatus: "OPENED", customerOpenedAt: "2026-05-02T00:00:00.000Z" },
      { ...base, id: "viewed", contractNumber: "CT-VIEWED", status: "SENT", signingStatus: "VIEWED", customerViewedAt: "2026-05-02T00:00:00.000Z" },
      { ...base, id: "pending-invite", contractNumber: "CT-PENDING", status: "SENT", signingStatus: "OWNER_ISSUED", customerSignedAt: "2026-05-03T00:00:00.000Z" },
      { ...base, id: "waiting", contractNumber: "CT-WAIT", status: "SENT", signingStatus: "OWNER_ISSUED", customerSignedAt: "2026-05-03T00:00:00.000Z", ownerSigningEmailSentAt: "2026-05-03T01:00:00.000Z" },
      { ...base, id: "signed", contractNumber: "CT-SIGNED", status: "ACTIVE", signingStatus: "SIGNED", customerSignedAt: "2026-05-03T00:00:00.000Z", signedAt: "2026-05-04T00:00:00.000Z" },
    ] });
    await renderAt("");
    await vi.waitFor(() => expect(document.body.textContent).toContain("CT-SIGNED"));
    const row = (number: string) => [...document.body.querySelectorAll("tr")].find((item) => item.textContent?.includes(number))!;
    expect(row("CT-SENT").textContent).toContain("Sent");
    expect(row("CT-OPENED").textContent).toContain("Opened");
    expect(row("CT-OPENED").textContent).not.toContain("Viewed PDF");
    expect(row("CT-VIEWED").textContent).toContain("Viewed");
    expect(row("CT-VIEWED").textContent).toContain("Viewed PDF");
    expect(row("CT-PENDING").textContent).toContain("Company invite pending");
    expect(row("CT-WAIT").textContent).toContain("Awaiting company");
    expect(row("CT-WAIT").textContent).toContain("Customer signed");
    expect(row("CT-SIGNED").textContent).toContain("Fully signed");
    // UX-472: the template amber chip text is below 4.5:1 in light mode, so the list chip uses deeper text.
    const waitChip = [...row("CT-WAIT").querySelectorAll(".chip")].find((chip) => chip.textContent?.includes("Awaiting company"));
    expect(waitChip?.className).toContain("!text-[#7a4a0c]");
    expect(document.body.querySelector('button[aria-label="Send CT-WAIT"]')).toBeNull();
    expect(document.body.querySelector('button[aria-label="Remind company signer for CT-PENDING"]')).toBeNull();
    expect(document.body.querySelector('button[aria-label="Remind company signer for CT-WAIT"]')).not.toBeNull();
    expect(document.body.querySelector('button[aria-label="Remind company signer for CT-OPENED"]')).toBeNull();
    expect(document.body.querySelector('button[aria-label="Remind company signer for CT-SIGNED"]')).toBeNull();
    expect(document.body.querySelector('button[aria-label="Send CT-OPENED"]')).not.toBeNull();
    expect(document.body.querySelector('button[aria-label="Send CT-VIEWED"]')).not.toBeNull();
  });

  it("shows customer and company milestones without resend or hidden value in detail", async () => {
    getContracts.mockResolvedValueOnce({ data: [{
      id: "contract-1", contractNumber: "CT-00004", title: "Private agreement", status: "SENT", signingStatus: "OWNER_VIEWED",
      client: { id: "client-1", clientName: "Acme" }, contact: null,
      signingEmailSentAt: "2026-05-01T00:00:00.000Z", customerOpenedAt: "2026-05-01T10:00:00.000Z", customerViewedAt: "2026-05-02T00:00:00.000Z",
      customerSignedAt: "2026-05-03T00:00:00.000Z", ownerSigningEmailSentAt: "2026-05-03T01:00:00.000Z", ownerViewedAt: "2026-05-04T00:00:00.000Z", signerName: "Buyer Person",
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, showValue: false, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-04T00:00:00.000Z",
    }] });
    await renderAt("contractId=contract-1");
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Signing progress"));
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Awaiting company");
    expect(dialog.textContent).toContain("Fully signed at");
    expect(dialog.textContent).toContain("Customer signer");
    expect(dialog.textContent).toContain("Customer opened");
    expect(dialog.textContent).toContain("Customer viewed PDF");
    expect(dialog.textContent).toContain("Customer signed");
    expect(dialog.textContent).toContain("Company opened");
    expect(dialog.textContent).toContain("Company viewed PDF");
    expect(dialog.textContent).toContain("Company signed");
    expect(dialog.querySelectorAll("ol li svg")).toHaveLength(6);
    expect(dialog.textContent).not.toContain("Resend");
    expect([...dialog.querySelectorAll("button")].some((button) => button.textContent?.includes("Remind company signer"))).toBe(true);
    expect(dialog.textContent).not.toContain("$2,500.00");
    expect(document.body.querySelector('button[aria-label="Send CT-00004"]')).toBeNull();
    expect(document.body.textContent).not.toContain("$2,500.00");
    expect(sendContract).not.toHaveBeenCalled();
  });

  it("reminds only the company signer with a stable request ID across retries", async () => {
    vi.stubGlobal("crypto", { randomUUID: () => "7258d396-afdb-4abd-9ecb-84951d49304c" });
    getContracts.mockResolvedValue({ data: [{
      id: "contract-1", contractNumber: "CT-OWNER", title: "Sales Contract", status: "SENT", signingStatus: "OWNER_OPENED",
      client: { id: "client-1", clientName: "Acme" }, contact: null,
      customerSignedAt: "2026-05-03T00:00:00.000Z", ownerSigningEmailSentAt: "2026-05-03T01:00:00.000Z", ownerOpenedAt: "2026-05-04T00:00:00.000Z",
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-04T00:00:00.000Z",
    }] });
    apiPost.mockRejectedValueOnce({ response: { data: { message: "Mail unavailable" } } });
    await renderAt("");
    await vi.waitFor(() => expect(document.body.querySelector('button[aria-label="Remind company signer for CT-OWNER"]')).not.toBeNull());
    const reminder = () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Remind company signer for CT-OWNER"]')!;
    await act(async () => reminder().click());
    expect(toastError).toHaveBeenCalledWith("Mail unavailable");
    await act(async () => reminder().click());
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiPost).toHaveBeenNthCalledWith(1, "/contracts/contract-1/resend-owner", { requestId: "7258d396-afdb-4abd-9ecb-84951d49304c" });
    expect(apiPost).toHaveBeenNthCalledWith(2, "/contracts/contract-1/resend-owner", { requestId: "7258d396-afdb-4abd-9ecb-84951d49304c" });
    expect(sendContract).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenCalledWith("Company signer reminded");
  });

  it("keeps PDF viewed pending when the customer only opened the signing link", async () => {
    getContracts.mockResolvedValueOnce({ data: [{
      id: "contract-opened", contractNumber: "CT-OPENED", title: "Sales Contract", status: "SENT", signingStatus: "OPENED",
      client: { id: "client-1", clientName: "Acme" }, contact: null,
      signingEmailSentAt: "2026-05-01T00:00:00.000Z", customerOpenedAt: "2026-05-02T00:00:00.000Z",
      startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
      value: 2500, currency: "CAD", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-02T00:00:00.000Z",
    }] });
    await renderAt("contractId=contract-opened");
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Signing progress"));
    const milestones = [...document.body.querySelectorAll("[role=dialog] ol li")];
    expect(milestones.find((item) => item.textContent?.includes("Customer opened"))?.querySelector("svg")).not.toBeNull();
    expect(milestones.find((item) => item.textContent?.includes("Customer viewed PDF"))?.querySelector("svg")).toBeNull();
  });

  it("opens a signed PDF from the contract when Documents is disabled and retains the signed contract", async () => {
    getContracts.mockResolvedValue({ data: [{
      id: "contract-1", contractNumber: "CT-00003", title: "Internship Agreement", kind: "CONTRACTOR", status: "ACTIVE",
      contactId: "contact-1", contact: { id: "contact-1", contactName: "Test Test" },
      signedFileId: "signed-file-1", signerName: "Signer", ownerSignerName: "Company Owner", signedAt: "2026-10-18T00:00:00.000Z",
      startDate: "2025-09-01T00:00:00.000Z", endDate: "2026-01-01T00:00:00.000Z",
      value: 150, currency: "CAD", createdAt: "2026-10-18T00:00:00.000Z", updatedAt: "2026-10-18T00:00:00.000Z",
    }] });
    await renderAt("contractId=contract-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Signed copy saved to Documents"));
    expect(document.body.querySelector('a[href="/contacts?contactId=contact-1"]')).not.toBeNull();
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Company signerCompany Owner");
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

  const listContract = (index: number, extra: Record<string, unknown> = {}) => ({
    id: `contract-${index}`, contractNumber: `CT-${String(index).padStart(3, "0")}`, title: `Agreement ${index}`, status: "DRAFT",
    client: { id: "client-1", clientName: "Acme" }, contact: null,
    startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z", value: 100, currency: "CAD",
    createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-05-02T00:00:00.000Z", ...extra,
  });

  it("totals pipeline value per currency, shows calendar dates as stored, and pages long lists", async () => {
    getContracts.mockResolvedValue({ data: [
      listContract(1, { value: 1000, currency: "CAD" }),
      listContract(2, { value: 500, currency: "USD" }),
      ...Array.from({ length: 28 }, (_, index) => listContract(index + 3, { value: 0 })),
    ] });
    await renderAt("");
    await vi.waitFor(() => expect(document.body.textContent).toContain("CT-001"));
    expect(document.body.textContent).toContain("$1,000.00 + US$500.00");
    expect(document.body.textContent).toContain(new Date(2026, 4, 1).toLocaleDateString());
    expect(document.body.textContent).toContain("Page 1 of 2");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(25);
    await act(async () => [...document.body.querySelectorAll("button")].find((button) => button.textContent === "Next")?.click());
    expect(document.body.textContent).toContain("Page 2 of 2");
    expect(document.body.querySelectorAll("tbody tr")).toHaveLength(5);
  });

  it("keeps the delete dialog open with a pending state until the request finishes", async () => {
    let finish: () => void = () => {};
    deleteContract.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    getContracts.mockResolvedValue({ data: [listContract(1)] });
    await renderAt("contractId=contract-1");
    await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("CT-001"));
    await act(async () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Delete")?.click());
    const confirm = [...document.body.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Delete");
    await act(async () => confirm?.click());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Deleting..."));
    await act(async () => confirm?.click());
    expect(deleteContract).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    await vi.waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Contract deleted successfully"));
  });
});
