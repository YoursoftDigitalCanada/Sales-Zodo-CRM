// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { designSaveError, designSendError, resolvePreviewText, starterPresets } from "@/features/contracts/components/contract-design";
import ContractCreator from "./ContractCreator";

const {
  apiGet, apiPatch, apiPost, createContract, createContractTemplate, deleteContractTemplate, downloadContractPdf, getContractById, getContractTemplates, importContractDraft, getClients, getDealById,
  getDeals, getQuoteById, getQuotes, sendContract, updateContract, updateContractTemplate, canPerformAction, toastError, toastSuccess,
} = vi.hoisted(() => ({
  apiGet: vi.fn(), apiPatch: vi.fn(), apiPost: vi.fn(), createContract: vi.fn(), createContractTemplate: vi.fn(), deleteContractTemplate: vi.fn(), downloadContractPdf: vi.fn(), getContractById: vi.fn(), getContractTemplates: vi.fn(), importContractDraft: vi.fn(),
  getClients: vi.fn(), getDealById: vi.fn(), getDeals: vi.fn(), getQuoteById: vi.fn(),
  getQuotes: vi.fn(), sendContract: vi.fn(), updateContract: vi.fn(), updateContractTemplate: vi.fn(), canPerformAction: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn(),
}));

vi.mock("@/features/contracts", () => ({
  createContract, createContractTemplate, deleteContractTemplate, downloadContractPdf, getContractById, getContractTemplates, importContractDraft, sendContract, updateContract, updateContractTemplate,
}));
vi.mock("@/features/contracts/components/ContractRichTextEditor", () => ({
  ContractRichTextEditor: ({ id, plainText, onChange, onFocus }: {
    id: string; plainText: string; onChange: (text: string, document: object) => void; onFocus: () => void;
  }) => <textarea id={id} value={plainText} onFocus={onFocus} onChange={(event) => {
    const text = event.target.value;
    onChange(text, { type: "doc", content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }] });
  }} />,
}));
vi.mock("@/features/clients/services/clients-service", () => ({ getClients }));
vi.mock("@/features/projects/services/projects-service", () => ({ getDealById, getDeals }));
vi.mock("@/features/quotes/services/quotes-service", () => ({ getQuoteById, getQuotes }));
vi.mock("@/lib/axios", () => ({ default: { get: apiGet, patch: apiPatch, post: apiPost } }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: canPerformAction }));
vi.mock("@/features/settings/context/workspace-branding", () => ({ useWorkspaceBranding: () => ({ branding: { companyName: "Yoursoft", logoUrl: null } }) }));
vi.mock("@/features/auth/lib/auth-storage", () => ({ getStoredTenant: () => ({ name: "Yoursoft" }) }));
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

const savedContract = {
  id: "contract-1", contractNumber: "CT-00001", title: "Agreement for PRO-001", status: "DRAFT",
  clientId: "client-1", client: { id: "client-1", clientName: "Acme", primaryEmail: "buyer@example.com" },
  contactId: null, contact: null, projectId: "deal-1", quoteId: "quote-1", value: 1200,
  currency: "CAD", startDate: "2026-05-01T00:00:00.000Z", endDate: "2026-06-01T00:00:00.000Z",
  description: "Implementation and support", terms: "Net 30", notes: null,
};

function button(text: string) {
  const found = [...document.body.querySelectorAll("button")].find((item) => item.textContent?.trim().toLowerCase().endsWith(text.toLowerCase()));
  if (!found) throw new Error(`Button not found: ${text}`);
  return found as HTMLButtonElement;
}

async function click(text: string) {
  await act(async () => button(text).click());
}

async function fill(selector: string, value: string) {
  const input = document.body.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error(`Input not found: ${selector}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function selectTemplate(value: string) {
  const picker = document.body.querySelector<HTMLSelectElement>('select[aria-label="Document template"]');
  if (!picker) throw new Error("Template picker not found");
  await act(async () => { picker.value = value; picker.dispatchEvent(new Event("change", { bubbles: true })); });
}

async function fillTextarea(selector: string, value: string) {
  const input = document.body.querySelector<HTMLTextAreaElement>(selector);
  if (!input) throw new Error(`Textarea not found: ${selector}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function uploadFile(file: File) {
  const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Contract file"]');
  if (!input) throw new Error("Contract file input not found");
  await act(async () => {
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("Contract creator", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;
  let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("crypto", { randomUUID: () => "7258d396-afdb-4abd-9ecb-84951d49304c" });
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    originalScrollIntoView = Element.prototype.scrollIntoView;
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:contract-preview");
    URL.revokeObjectURL = vi.fn();
    apiGet.mockReset().mockResolvedValue({ data: { data: [] } });
    apiPatch.mockReset();
    apiPost.mockReset().mockResolvedValue({ data: { data: { id: "contractor-1", firstName: "Taylor", lastName: "Lee", email: "taylor@example.com", companyId: null } } });
    createContract.mockReset().mockResolvedValue(savedContract);
    createContractTemplate.mockReset().mockImplementation(async (input) => ({ id: "template-2", ...input }));
    deleteContractTemplate.mockReset().mockResolvedValue(undefined);
    getContractTemplates.mockReset().mockResolvedValue([]);
    importContractDraft.mockReset();
    updateContractTemplate.mockReset().mockImplementation(async (id, input) => ({ id, ...input }));
    canPerformAction.mockReset().mockReturnValue(true);
    updateContract.mockReset().mockResolvedValue(savedContract);
    getContractById.mockReset().mockResolvedValue(savedContract);
    downloadContractPdf.mockReset().mockResolvedValue(new Blob(["pdf"], { type: "application/pdf" }));
    getClients.mockReset().mockResolvedValue([{ id: "client-1", clientName: "Acme", primaryEmail: "buyer@example.com" }]);
    getDealById.mockReset().mockResolvedValue({ id: "deal-1", name: "Acme opportunity", quoteId: null, client: { id: "client-1", clientName: "Acme" } });
    getDeals.mockReset().mockResolvedValue([]);
    getQuoteById.mockReset().mockResolvedValue({
      id: "quote-1", quoteNumber: "PRO-001", linkedProjectId: "deal-1", total: 1200,
      currency: "CAD", terms: "Net 30", description: "Implementation and support",
      client: { id: "client-1", clientName: "Acme" }, contact: null,
    });
    getQuotes.mockReset().mockResolvedValue({ data: [] });
    sendContract.mockReset().mockResolvedValue({ ...savedContract, status: "SENT" });
    toastError.mockReset();
    toastSuccess.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalScrollIntoView) Element.prototype.scrollIntoView = originalScrollIntoView;
    else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    vi.unstubAllGlobals();
  });

  const renderAt = async (path: string) => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/contracts/new" element={<ContractCreator />} />
          <Route path="/contracts/:id/edit" element={<ContractCreator />} />
          <Route path="/contracts" element={<div>Contracts list</div>} />
        </Routes>
      </MemoryRouter>,
    ));
  };

  it("uses the linked Deal and Proposal, and saves an editable draft with scope", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    expect(getDealById).toHaveBeenCalledWith("deal-1");
    expect(getQuoteById).toHaveBeenCalledWith("quote-1");
    await click("Save draft");
    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({
      clientId: "client-1", projectId: "deal-1", quoteId: "quote-1", value: 1200,
      description: "Implementation and support", terms: "Net 30",
    }));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Edit contract"));
  });

  it("creates a draft from the Contracts list without a preselected sales record", async () => {
    await renderAt("/contracts/new");
    await vi.waitFor(() => expect(getClients).toHaveBeenCalled());
    await fill("#contract-title", "Software services agreement");
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Company *"]')!.click());
    await vi.waitFor(() => expect([...document.body.querySelectorAll('[role="option"]')].some((item) => item.textContent?.includes("Acme"))).toBe(true));
    const company = [...document.body.querySelectorAll('[role="option"]')].find((item) => item.textContent?.includes("Acme")) as HTMLElement;
    await act(async () => company.click());
    await click("Continue");
    await fill("#contract-value", "2500");
    await click("Save draft");

    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({
      title: "Software services agreement", clientId: "client-1", value: 2500,
      projectId: null, quoteId: null,
    }));
  });

  it("creates a contractor contact and draft without requiring a company", async () => {
    createContract.mockResolvedValueOnce({ ...savedContract, kind: "CONTRACTOR", clientId: null, client: null, projectId: null, quoteId: null, contactId: "contractor-1" });
    await renderAt("/contracts/new");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((item) => item.textContent?.includes("Contractor agreement"))!.click());
    expect(document.body.querySelector('button[aria-label="Company *"]')).toBeNull();
    await fill("#contract-title", "Independent contractor agreement");
    await click("Add contractor");
    await fill("#contractor-first-name", "Taylor");
    await fill("#contractor-last-name", "Lee");
    await fill("#contractor-email", "taylor@example.com");
    await fill("#contractor-phone", "+1 416 555 0123");
    await act(async () => {
      const submit = [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Add contractor");
      if (!submit) throw new Error("Add contractor dialog submit button not found");
      submit.click();
    });
    await vi.waitFor(() => expect(apiPost).toHaveBeenCalledWith("/contacts", expect.objectContaining({ firstName: "Taylor", email: "taylor@example.com" })));
    await click("Continue");
    await fill("#contract-value", "1500");
    await click("Save draft");

    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({ kind: "CONTRACTOR", clientId: null, contactId: "contractor-1", projectId: null, quoteId: null }));
  });

  it("requires an actual PDF preview before sending the signing email", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Review");
    expect(button("Send for signature").disabled).toBe(true);
    await click("Save and preview PDF");
    await vi.waitFor(() => expect(downloadContractPdf).toHaveBeenCalledWith("contract-1"));
    await vi.waitFor(() => expect(button("Send for signature").disabled).toBe(false));
    expect(document.body.textContent).toContain("Live document preview (layout approximation)");
    const openPdf = document.body.querySelector<HTMLAnchorElement>('a[target="_blank"][href="blob:contract-preview"]');
    expect(openPdf?.textContent).toContain("Open PDF");
    expect(openPdf?.rel).toContain("noopener");
    expect(document.body.querySelector('[aria-label="Live document preview"]')).not.toBeNull();
    expect(document.body.querySelector('iframe[title="Contract PDF preview"]')).toBeNull();
    await click("Send for signature");
    await vi.waitFor(() => expect(document.body.querySelector<HTMLInputElement>("#contract-recipient")?.value).toBe("buyer@example.com"));
    await click("Send contract");
    expect(sendContract).toHaveBeenCalledWith("contract-1", "buyer@example.com", "7258d396-afdb-4abd-9ecb-84951d49304c");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Contracts list"));
  });

  it("does not create a contract from a rejected tenant-scoped Proposal lookup", async () => {
    getQuoteById.mockRejectedValueOnce({ response: { data: { message: "Proposal does not belong to this tenant" } } });
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-foreign");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Proposal does not belong to this tenant"));
    expect(button("Save draft").disabled).toBe(true);
    expect(createContract).not.toHaveBeenCalled();
  });

  it("rejects a Proposal linked to another Deal before drafting", async () => {
    getQuoteById.mockResolvedValueOnce({
      id: "quote-1", quoteNumber: "PRO-001", linkedProjectId: "another-deal", total: 1200,
      client: { id: "client-1", clientName: "Acme" }, contact: null,
    });
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("The Proposal does not belong to the selected Deal."));
    expect(button("Save draft").disabled).toBe(true);
    expect(createContract).not.toHaveBeenCalled();
  });

  it("resolves a Proposal mirror to its tenant-scoped sales record", async () => {
    apiGet.mockResolvedValueOnce({ data: { data: { quoteId: "quote-1", projectId: "deal-1" } } });
    await renderAt("/contracts/new?proposalId=mirror-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    expect(apiGet).toHaveBeenCalledWith("/proposals/mirror-1");
    expect(getQuoteById).toHaveBeenCalledWith("quote-1");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("does not unlock Send when PDF generation fails", async () => {
    downloadContractPdf.mockRejectedValue(new Error("PDF service unavailable"));
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Review");
    await click("Save and preview PDF");
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Could not generate the contract PDF."));
    expect(button("Send for signature").disabled).toBe(true);
    expect(sendContract).not.toHaveBeenCalled();
  });

  it("applies a starter preset, resolves fields in the live preview, and saves canonical design", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    await selectTemplate("preset:service-agreement");
    expect(document.body.querySelector('[aria-label="Live document preview"]')?.textContent).toContain("Yoursoft and Acme");
    expect(document.body.querySelector('[aria-label="Live document preview"]')?.textContent).toContain("$1,200.00");
    await click("Save draft");
    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({
      design: expect.objectContaining({ version: 1, theme: expect.objectContaining({ pageSize: "A4", fontFamily: "helvetica" }),
        sections: expect.arrayContaining([expect.objectContaining({ type: "CLAUSE", title: "Services" })]) }),
    }));
  });

  it("adds, reorders, edits, and removes sections without accepting HTML", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    const add = document.body.querySelector<HTMLSelectElement>('select[aria-label="Add section"]')!;
    await act(async () => { add.value = "PARAGRAPH"; add.dispatchEvent(new Event("change", { bubbles: true })); });
    const sections = () => [...document.body.querySelectorAll<HTMLElement>("[data-section-id]")];
    expect(sections()).toHaveLength(4);
    const addedId = sections()[3].dataset.sectionId!;
    await fillTextarea(`#section-${addedId}-body`, "Additional agreed work");
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Move section 4 up"]')!.click());
    expect(sections()[2].dataset.sectionId).toBe(addedId);
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Remove section 4"]')!.click());
    expect(sections()).toHaveLength(3);
    await fillTextarea(`#section-${addedId}-body`, "<script>alert(1)</script>");
    await click("Save draft");
    expect(createContract).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining("plain text"));
  });

  it("offers field insertion at the active cursor", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    const heading = document.body.querySelector<HTMLInputElement>("#section-contract-heading-title")!;
    await act(async () => { heading.focus(); heading.setSelectionRange(0, 0); });
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Insert field in section 1"]')!.click());
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.includes("Counterparty name"))!.click());
    expect(heading.value).toBe("{{counterparty.name}}{{contract.title}}");
    expect(document.body.querySelector('[aria-label="Live document preview"]')?.textContent).toContain("AcmeAgreement for PRO-001");
  });

  it("lets a custom design send after PDF review even when legacy text fields are empty", async () => {
    getContractById.mockResolvedValueOnce({ ...savedContract, description: null, terms: null, design: starterPresets[0].design });
    await renderAt("/contracts/contract-1/edit");
    await vi.waitFor(() => expect(document.body.textContent).toContain("Edit contract"));
    await click("Review");
    expect(button("Send for signature").disabled).toBe(true);
    await click("Save and preview PDF");
    await vi.waitFor(() => expect(button("Send for signature").disabled).toBe(false));
    expect(updateContract).toHaveBeenCalledWith("contract-1", expect.objectContaining({ design: expect.objectContaining({ version: 1 }) }));
    await click("Edit document");
    await fillTextarea("#section-service-scope-body", "A revised service scope.");
    await click("Review");
    expect(button("Send for signature").disabled).toBe(true);
  });

  it("creates, updates, and deletes a tenant template with contract permissions", async () => {
    getContractTemplates.mockResolvedValueOnce([{ id: "template-1", name: "Existing template", kind: "SALES", design: starterPresets[0].design }]);
    await renderAt("/contracts/new");
    await click("Document");
    await vi.waitFor(() => expect(document.body.querySelector('option[value="tenant:template-1"]')).not.toBeNull());
    await selectTemplate("tenant:template-1");
    await click("Update template");
    await fill("#contract-template-name", "Revised template");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Update template")!.click());
    expect(updateContractTemplate).toHaveBeenCalledWith("template-1", expect.objectContaining({ name: "Revised template", kind: "SALES" }));
    await click("Delete template");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Delete template")!.click());
    expect(deleteContractTemplate).toHaveBeenCalledWith("template-1");
    await click("Save as template");
    await fill("#contract-template-name", "Reusable agreement");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Save template")!.click());
    expect(createContractTemplate).toHaveBeenCalledWith(expect.objectContaining({ name: "Reusable agreement", kind: "SALES", design: expect.objectContaining({ version: 1 }) }));
  });

  it("hides template mutations without the matching permissions", async () => {
    canPerformAction.mockImplementation((module: string, action: string) => module !== "contracts" || action === "view");
    getContractTemplates.mockResolvedValueOnce([{ id: "template-1", name: "Existing template", kind: "SALES", design: starterPresets[0].design }]);
    await renderAt("/contracts/new");
    await click("Document");
    await vi.waitFor(() => expect(document.body.querySelector('option[value="tenant:template-1"]')).not.toBeNull());
    await selectTemplate("tenant:template-1");
    expect([...document.body.querySelectorAll("button")].some((item) => item.textContent?.includes("Save as template"))).toBe(false);
    expect([...document.body.querySelectorAll("button")].some((item) => item.textContent?.includes("Update template"))).toBe(false);
    expect([...document.body.querySelectorAll("button")].some((item) => item.textContent?.includes("Delete template"))).toBe(false);
  });

  it("saves contractor templates in the contractor category", async () => {
    getContractTemplates.mockResolvedValueOnce([{ id: "sales-template", name: "Sales only", kind: "SALES", design: starterPresets[0].design }]);
    await renderAt("/contracts/new");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((item) => item.textContent?.includes("Contractor agreement"))!.click());
    await click("Document");
    expect(document.body.querySelector('option[value="tenant:sales-template"]')).toBeNull();
    await selectTemplate("preset:independent-contractor");
    await click("Save as template");
    await fill("#contract-template-name", "Contractor standard");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Save template")!.click());
    expect(createContractTemplate).toHaveBeenCalledWith(expect.objectContaining({ kind: "CONTRACTOR", name: "Contractor standard" }));
  });

  it("keeps theme choices in the saved design and confirms replacement after edits", async () => {
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Accent #1d4ed8"]')!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>("#contract-show-logo")!.click());
    await selectTemplate("preset:nda");
    expect(document.body.textContent).toContain("Replace document?");
    await act(async () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((item) => item.textContent?.trim() === "Cancel")!.click());
    expect(document.body.querySelector<HTMLSelectElement>('select[aria-label="Document template"]')?.value).toBe("");
    await click("Save draft");
    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({ design: expect.objectContaining({ theme: expect.objectContaining({ accentColor: "#1d4ed8", showLogo: false }) }) }));
  });

  it("requests every template page and uses the supported PATCH update route", async () => {
    const service = await vi.importActual<typeof import("@/features/contracts/services/contracts-service")>("@/features/contracts/services/contracts-service");
    apiGet.mockResolvedValueOnce({ data: { data: [{ id: "one" }], meta: { totalPages: 2 } } })
      .mockResolvedValueOnce({ data: { data: [{ id: "two" }], meta: { totalPages: 2 } } });
    expect((await service.getContractTemplates()).map((item) => item.id)).toEqual(["one", "two"]);
    expect(apiGet).toHaveBeenNthCalledWith(1, "/contracts/templates", { params: { page: 1, limit: 100 } });
    expect(apiGet).toHaveBeenNthCalledWith(2, "/contracts/templates", { params: { page: 2, limit: 100 } });
    apiPatch.mockResolvedValueOnce({ data: { id: "one", name: "Revised" } });
    expect(await service.updateContractTemplate("one", { name: "Revised", design: starterPresets[0].design })).toMatchObject({ name: "Revised" });
    expect(apiPatch).toHaveBeenCalledWith("/contracts/templates/one", expect.objectContaining({ name: "Revised" }));
  });

  it("matches send-time section rules and rejects unsupported tokens before saving", () => {
    const design = starterPresets[0].design;
    expect(designSaveError({ ...design, sections: [{ id: "bad", type: "CLAUSE", body: "{{contract.unknown}}" }] })).toContain("unsupported field token");
    expect(designSendError({ ...design, sections: [...design.sections, { id: "last-break", type: "PAGE_BREAK" }] })).toContain("Page breaks");
    expect(resolvePreviewText("For {{ counterparty.name }}", { "{{counterparty.name}}": "Acme" })).toBe("For Acme");
  });

  it("uploads PDF/TXT as multipart data and reports upload progress", async () => {
    const service = await vi.importActual<typeof import("@/features/contracts/services/contracts-service")>("@/features/contracts/services/contracts-service");
    const file = new File(["Agreement"], "agreement.txt", { type: "text/plain" });
    const result = { design: starterPresets[0].design, fields: { title: "Imported" }, warnings: [], reviewRequired: true, sourceFileName: file.name };
    apiPost.mockResolvedValueOnce({ data: { data: result } });
    const onProgress = vi.fn();
    expect(await service.importContractDraft(file, onProgress)).toEqual(result);
    const [url, body, config] = apiPost.mock.calls[0];
    expect(url).toBe("/contracts/import-draft");
    expect(body).toBeInstanceOf(FormData);
    expect(body.get("file")).toBe(file);
    config.onUploadProgress({ loaded: 50, total: 100 });
    expect(onProgress).toHaveBeenCalledWith(50);
  });

  it("reviews an imported contract before applying, warns about replacement, and keeps CRM links", async () => {
    getQuoteById.mockResolvedValueOnce({
      id: "quote-1", quoteNumber: "PRO-001", linkedProjectId: "deal-1", total: 1200,
      currency: "CAD", terms: "Net 30", description: "Implementation and support",
      client: { id: "client-1", clientName: "Acme" }, contact: { id: "contact-1", contactName: "Buyer", email: "buyer@example.com" },
    });
    importContractDraft.mockResolvedValue({
      design: starterPresets[2].design,
      fields: { title: "Imported NDA", kind: "CONTRACTOR", value: 5000, currency: "USD", startDate: "2026-10-18", endDate: "2026-12-18" },
      warnings: ["Check the liability clause."], reviewRequired: true, sourceFileName: "signed-source.pdf",
    });
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    expect(document.body.textContent).toContain("CRM's configured AI provider");
    expect(document.body.textContent).toContain("review-only");
    expect(document.body.textContent).toContain("the readable wording is preserved");
    expect(document.body.textContent).toContain("page layout may change");
    await fillTextarea("#section-contract-scope-body", "Unsaved original clause");
    await uploadFile(new File(["%PDF-1.4"], "signed-source.pdf", { type: "application/pdf" }));

    expect(importContractDraft).toHaveBeenCalledWith(expect.objectContaining({ name: "signed-source.pdf" }), expect.any(Function));
    expect(document.body.querySelector('[aria-label="Imported contract review"]')?.textContent).toContain("Check the liability clause.");
    expect(document.body.querySelector('[aria-label="Imported contract review"]')?.textContent).toContain("Imported NDA");
    expect(document.body.textContent).toContain("Its current type and CRM links will be kept.");
    expect(document.body.querySelector<HTMLTextAreaElement>("#section-contract-scope-body")?.value).toBe("Unsaved original clause");
    expect(createContract).not.toHaveBeenCalled();
    expect(updateContract).not.toHaveBeenCalled();
    expect(downloadContractPdf).not.toHaveBeenCalled();
    expect(sendContract).not.toHaveBeenCalled();

    await click("Apply imported draft");
    expect(document.body.textContent).toContain("Replace current draft?");
    await click("Keep current draft");
    expect(document.body.querySelector<HTMLTextAreaElement>("#section-contract-scope-body")?.value).toBe("Unsaved original clause");
    await click("Apply imported draft");
    await click("Replace with import");
    expect(document.body.querySelector('[aria-label="Imported contract review"]')).toBeNull();
    expect(document.body.querySelector('[aria-label="Live document preview"]')?.textContent).toContain("Imported NDA");
    await click("Review");
    expect(button("Send for signature").disabled).toBe(true);
    await click("Save draft");
    expect(createContract).toHaveBeenCalledWith(expect.objectContaining({
      kind: "SALES", title: "Imported NDA", clientId: "client-1", contactId: "contact-1", projectId: "deal-1", quoteId: "quote-1",
      value: 5000, currency: "USD", startDate: "2026-10-18", endDate: "2026-12-18",
      design: expect.objectContaining({ sections: expect.arrayContaining([expect.objectContaining({ id: "nda-heading" })]) }),
    }));
    expect(downloadContractPdf).not.toHaveBeenCalled();
    expect(sendContract).not.toHaveBeenCalled();
  });

  it("invalidates an existing generated PDF when imported content is applied", async () => {
    importContractDraft.mockResolvedValue({ design: starterPresets[0].design, fields: { title: "Replacement" }, warnings: [], reviewRequired: true, sourceFileName: "replacement.txt" });
    await renderAt("/contracts/contract-1/edit?preview=1");
    await vi.waitFor(() => expect(document.body.querySelector('a[target="_blank"][href="blob:contract-preview"]')).not.toBeNull());
    await click("Document");
    await uploadFile(new File(["New terms"], "replacement.txt", { type: "text/plain" }));
    await click("Apply imported draft");
    await click("Replace with import");
    await click("Review");
    expect(document.body.querySelector('a[target="_blank"][href="blob:contract-preview"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:contract-preview");
    expect(button("Send for signature").disabled).toBe(true);
    expect(updateContract).not.toHaveBeenCalled();
    expect(sendContract).not.toHaveBeenCalled();
  });

  it("keeps the current draft on invalid files and import errors", async () => {
    importContractDraft.mockRejectedValueOnce({ response: { data: { message: "Could not read this PDF." } } });
    await renderAt("/contracts/new?dealId=deal-1&quoteId=quote-1");
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-001"));
    await click("Document");
    await uploadFile(new File(["bad"], "contract.docx"));
    expect(document.body.textContent).toContain("Choose a PDF or plain text (.txt) contract.");
    expect(importContractDraft).not.toHaveBeenCalled();
    await uploadFile(new File(["%PDF-1.4"], "contract.pdf", { type: "application/pdf" }));
    expect(document.body.textContent).toContain("Could not read this PDF.");
    expect(document.body.querySelector('[aria-label="Imported contract review"]')).toBeNull();
    expect(document.body.querySelector<HTMLTextAreaElement>("#section-contract-scope-body")?.value).toBe("Implementation and support");
    expect(createContract).not.toHaveBeenCalled();
    expect(sendContract).not.toHaveBeenCalled();
  });
});
