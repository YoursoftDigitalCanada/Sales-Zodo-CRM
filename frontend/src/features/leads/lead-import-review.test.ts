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
    expect(result.errors.join(" ")).toMatch(/companyName|Company name/);
  });

  it("ties each problem to the column it came from so the row editor can show it", () => {
    const result = buildLeadImportPayload({ firstName: "Sam", email: "bad", phone: "4165551234", companyName: "Sam Roofing", leadSource: "Unknown" }, employees, sources, true);
    expect(result.fieldErrors.leadSource).toEqual(["Unknown lead source: Unknown"]);
    expect(result.fieldErrors.email?.length).toBeGreaterThan(0);
    const lastNameIssue = result.errors.find((error) => error.startsWith("lastName:"));
    if (lastNameIssue) expect(result.fieldErrors.lastName).toContain(lastNameIssue.replace(/^lastName: /, ""));
  });

  it("blocks assignee values without assignment permission", () => {
    const result = buildLeadImportPayload({ firstName: "Sam", lastName: "Lee", email: "sam@example.com", phone: "4165551234", companyName: "Sam Roofing", assignedTo: "Sales Rep" }, employees, sources, false);
    expect(result.lead).toBeUndefined();
    expect(result.errors.join(" ")).toMatch(/permission/);
  });

  it("prepares company-only prospects without inventing an email or contact", () => {
    const result = buildLeadImportPayload({ companyName: "Example Roofing", phone: "(604) 555-1212; (778) 555-1212" }, employees, sources, true);
    expect(result.errors).toEqual([]);
    expect(result.lead).toMatchObject({ firstName: "Example Roofing", lastName: "", email: "", phone: "(604) 555-1212", notes: "Additional phone numbers: (778) 555-1212" });
  });

  it("keeps a public contact's role separate from their name", () => {
    const result = buildLeadImportPayload({ fullName: "Sam Lee, Director", companyName: "Example Roofing", phone: "6045551212" }, employees, sources, true);
    expect(result.errors).toEqual([]);
    expect(result.lead).toMatchObject({ firstName: "Sam", lastName: "Lee", jobTitle: "Director" });
  });

  it("normalizes titles and initials without losing the salutation", () => {
    const titled = buildLeadImportPayload({ fullName: "Mr. Bhalvir Atwal, Director", companyName: "Example Roofing" }, employees, sources, true);
    const initials = buildLeadImportPayload({ fullName: "A.D. Baria, Manager", companyName: "Baria & Co" }, employees, sources, true);
    expect(titled.errors).toEqual([]);
    expect(titled.lead).toMatchObject({ firstName: "Bhalvir", lastName: "Atwal", salutation: "Mr." });
    expect(initials.errors).toEqual([]);
    expect(initials.lead).toMatchObject({ firstName: "A", lastName: "D Baria" });
  });

  it("keeps an ambiguous public contact in notes and imports the business without a fictional person", () => {
    const result = buildLeadImportPayload({ fullName: 'Guangbin "Benny" Zhou', companyName: "Example Roofing", phone: "6045551212" }, employees, sources, true);
    expect(result.errors).toEqual([]);
    expect(result.lead).toMatchObject({ firstName: "Example Roofing", lastName: "", notes: 'Public contact (unverified): Guangbin "Benny" Zhou' });
  });
});
