import { describe, expect, it } from "vitest";
import { invalidAddresses, isValidPort, normalizeLinkUrl, parseRecipients, validateMailboxForm } from "./mail-validation";

const baseForm = {
  smtpHost: "smtp.example.com",
  smtpPort: "587",
  smtpUsername: "ana@example.com",
  smtpPassword: "secret",
  senderEmail: "",
  imapHost: "",
  imapPort: "993",
  imapUsername: "",
  imapPassword: "",
};

describe("invalidAddresses", () => {
  it("accepts plain and named addresses split on commas and semicolons", () => {
    expect(invalidAddresses("ana@example.com; Bo <bo@example.co.uk>, ")).toEqual([]);
  });

  it("lists the entries that are not addresses", () => {
    expect(invalidAddresses("ana@example.com, abc, bo@example")).toEqual(["abc", "bo@example"]);
  });
});

describe("isValidPort", () => {
  it("only allows whole numbers from 1 to 65535", () => {
    expect(isValidPort("587")).toBe(true);
    expect(isValidPort("0")).toBe(false);
    expect(isValidPort("99999")).toBe(false);
    expect(isValidPort("")).toBe(false);
    expect(isValidPort("5.5")).toBe(false);
  });
});

describe("validateMailboxForm", () => {
  it("passes a complete SMTP-only account", () => {
    expect(validateMailboxForm(baseForm, true)).toEqual({});
  });

  it("requires an SMTP password for a new account but not for a saved one", () => {
    const form = { ...baseForm, smtpPassword: "" };
    expect(validateMailboxForm(form, true).smtpPassword).toBeTruthy();
    expect(validateMailboxForm(form, false).smtpPassword).toBeUndefined();
  });

  it("range-checks ports and requires both IMAP host and username", () => {
    const errors = validateMailboxForm({ ...baseForm, smtpPort: "0", imapHost: "imap.example.com", imapPort: "70000" }, false);
    expect(errors.smtpPort).toBeTruthy();
    expect(errors.imapPort).toBeTruthy();
    expect(errors.imapUsername).toBeTruthy();
  });

  it("checks the sender email format", () => {
    expect(validateMailboxForm({ ...baseForm, senderEmail: "not-an-email" }, true).senderEmail).toBeTruthy();
  });
});

describe("normalizeLinkUrl", () => {
  it("adds a scheme to bare domains and email addresses", () => {
    expect(normalizeLinkUrl("example.com/page")).toBe("https://example.com/page");
    expect(normalizeLinkUrl("ana@example.com")).toBe("mailto:ana@example.com");
    expect(normalizeLinkUrl("https://example.com")).toBe("https://example.com");
  });

  it("rejects unsafe schemes and non-links", () => {
    expect(normalizeLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeLinkUrl("hello world")).toBeNull();
    expect(normalizeLinkUrl("")).toBeNull();
  });
});

describe("parseRecipients (UX-531)", () => {
  it("splits Name <email> into the bare address and the name", () => {
    expect(parseRecipients("QA Person <qa-bcomms-dest@example.test>")).toEqual([
      { email: "qa-bcomms-dest@example.test", name: "QA Person" },
    ]);
  });

  it("keeps bare addresses and handles several entries, quotes and empty names", () => {
    expect(parseRecipients(' ana@x.com ; "Bo Li" <bo@x.com>, <cy@x.com>,, ')).toEqual([
      { email: "ana@x.com" },
      { email: "bo@x.com", name: "Bo Li" },
      { email: "cy@x.com" },
    ]);
  });

  it("returns nothing for an empty field", () => {
    expect(parseRecipients("")).toEqual([]);
  });
});
