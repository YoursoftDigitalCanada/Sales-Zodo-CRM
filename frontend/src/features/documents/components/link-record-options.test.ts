import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/clients/services/clients-service", () => ({ getClients: vi.fn() }));
vi.mock("@/features/leads/services/leads-service", () => ({ getLeads: vi.fn() }));
vi.mock("@/features/projects/services/projects-service", () => ({ getProjects: vi.fn() }));
const apiGet = vi.fn();
vi.mock("@/lib/axios", () => ({ default: { get: (...args: unknown[]) => apiGet(...args) } }));

import { SEARCHABLE_LINK_TYPES, searchRecords, toLinkRecordOption } from "./link-record-options";

describe("link record options", () => {
  it("labels leads by person name with company and email as detail", () => {
    expect(toLinkRecordOption("Lead", { id: "l1", firstName: "Ana", lastName: "Ruiz", companyName: "Acme", email: "ana@acme.test" }))
      .toEqual({ id: "l1", label: "Ana Ruiz", detail: "Acme · ana@acme.test" });
  });

  it("labels accounts by client name and deals by name and number", () => {
    expect(toLinkRecordOption("Client", { Id: 7, ClientName: "Acme Roofing" })).toEqual({ id: "7", label: "Acme Roofing", detail: undefined });
    expect(toLinkRecordOption("Deal", { id: "p1", name: "Roof job", projectNumber: "P-12" })).toEqual({ id: "p1", label: "Roof job", detail: "P-12" });
  });

  it("skips records without an id", () => {
    expect(toLinkRecordOption("Client", { name: "No id" })).toBeNull();
  });

  it("labels contacts by name and finance records by number and title", () => {
    expect(toLinkRecordOption("Contact", { id: "c1", firstName: "Priya", lastName: "Shah", email: "p@x.test", jobTitle: "CFO" }))
      .toEqual({ id: "c1", label: "Priya Shah", detail: "CFO · p@x.test" });
    expect(toLinkRecordOption("Invoice", { id: "i1", invoiceNumber: "INV-7", client: { clientName: "Acme" } }))
      .toEqual({ id: "i1", label: "INV-7", detail: "Acme" });
    expect(toLinkRecordOption("Contract", { id: "k1", contractNumber: "C-2", title: "MSA", status: "SIGNED" }))
      .toEqual({ id: "k1", label: "C-2 · MSA", detail: "SIGNED" });
  });

  it("searches contacts, quotes, proposals, contracts and invoices through their list endpoints", async () => {
    for (const type of ["Contact", "Quote", "Proposal", "Contract", "Invoice"]) expect(SEARCHABLE_LINK_TYPES.has(type)).toBe(true);
    expect(SEARCHABLE_LINK_TYPES.has("Payment")).toBe(false);
    apiGet.mockResolvedValueOnce({ data: { success: true, data: [{ id: "q1", quoteNumber: "Q-9" }] } });
    await expect(searchRecords("Quote", "Q-9")).resolves.toEqual([{ id: "q1", label: "Q-9", detail: undefined }]);
    expect(apiGet).toHaveBeenCalledWith("/quotes", { params: { search: "Q-9", limit: 8 } });
  });
});
