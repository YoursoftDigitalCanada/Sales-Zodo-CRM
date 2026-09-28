import { describe, expect, it } from "vitest";
import { buildLinkedDealDraft } from "./deal-create-context";

describe("linked Deal creation", () => {
  const account = { id: "account-1", clientName: "Northstar" };
  const contact = {
    id: "contact-1",
    contactName: "Avery Chen",
    email: "avery@example.invalid",
    mobilePhone: "555-0100",
    company: { id: "account-1", clientName: "Northstar" },
  };

  it("prefills the verified account and contact without changing the create action", () => {
    expect(buildLinkedDealDraft("account-1", "contact-1", account, contact)).toMatchObject({
      id: "",
      clientId: "account-1",
      contactId: "contact-1",
      organizationName: "Northstar",
      firstName: "Avery",
      lastName: "Chen",
      email: "avery@example.invalid",
    });
  });

  it("rejects inaccessible or mismatched link targets", () => {
    expect(() => buildLinkedDealDraft("account-1", "", undefined)).toThrow("Account unavailable");
    expect(() => buildLinkedDealDraft("account-1", "contact-1", account, { ...contact, company: { id: "account-2" } })).toThrow("another account");
    expect(() => buildLinkedDealDraft("account-1", "contact-1", account, { ...contact, id: "contact-2" })).toThrow("Contact unavailable");
    expect(() => buildLinkedDealDraft("", "contact-1", undefined, contact)).toThrow("Account unavailable");
  });

  it("allows an unlinked create request to start with an empty draft", () => {
    expect(buildLinkedDealDraft("", "")).toMatchObject({ id: "", clientId: "", contactId: "" });
  });
});
