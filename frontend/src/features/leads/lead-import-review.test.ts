import { describe, expect, it } from "vitest";
import { buildLeadImportPayload, mappedImportRow } from "./lead-import-review";

const sources = [{ id: "11111111-1111-4111-8111-111111111111", name: "Google Ads" }];
const employees = [{ id: "22222222-2222-4222-8222-222222222222", name: "Sales Rep" }];

describe("lead import review", () => {
  it("maps columns into the CRM schema and resolves source and assignee", () => {
    const fields = mappedImportRow(
      { Contact: "Sam Lee", Email: "sam@example.com", Phone: "4165551234", Company: "Sam Roofing", Source: "Google Ads", Rep: "Sales Rep" },
      { Contact: "fullName", Email: "email", Phone: "phone", Company: "companyName", Source: "leadSource", Rep: "assignedTo" },
    );
    const result = buildLeadImportPayload(fields, employees, sources, true);
    expect(result.errors).toEqual([]);
    expect(result.lead).toMatchObject({ firstName: "Sam", lastName: "Lee", leadSourceId: sources[0].id, assignedToId: employees[0].id });
  });

  it("blocks missing required data and unresolved lookup values", () => {
    const result = buildLeadImportPayload({ fullName: "Sam", email: "bad", leadSource: "Unknown" }, employees, sources, true);
    expect(result.lead).toBeUndefined();
    expect(result.errors.join(" ")).toMatch(/Unknown lead source/);
    expect(result.errors.join(" ")).toMatch(/lastName|Last name/);
  });

  it("blocks assignee values without assignment permission", () => {
    const result = buildLeadImportPayload({ firstName: "Sam", lastName: "Lee", email: "sam@example.com", phone: "4165551234", companyName: "Sam Roofing", assignedTo: "Sales Rep" }, employees, sources, false);
    expect(result.lead).toBeUndefined();
    expect(result.errors.join(" ")).toMatch(/permission/);
  });
});
