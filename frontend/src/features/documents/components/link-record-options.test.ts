import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/clients/services/clients-service", () => ({ getClients: vi.fn() }));
vi.mock("@/features/leads/services/leads-service", () => ({ getLeads: vi.fn() }));
vi.mock("@/features/projects/services/projects-service", () => ({ getProjects: vi.fn() }));

import { toLinkRecordOption } from "./link-record-options";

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
});
