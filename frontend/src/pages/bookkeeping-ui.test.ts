import { describe, expect, it } from "vitest";
import { localDateInput, receiptFileError, simpleCreateFormError, transactionCurrency } from "./bookkeeping-ui";

describe("bookkeeping form helpers", () => {
  it("uses the local calendar day for date inputs", () => {
    expect(localDateInput(new Date(2026, 11, 21, 23, 30))).toBe("2026-12-21");
    expect(localDateInput(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05");
  });

  it("only accepts image or PDF receipts up to 10 MB", () => {
    expect(receiptFileError(new File(["x"], "r.png", { type: "image/png" }))).toBeNull();
    expect(receiptFileError(new File(["x"], "r.pdf", { type: "application/pdf" }))).toBeNull();
    expect(receiptFileError(new File(["x"], "r.exe", { type: "application/octet-stream" }))).toMatch(/image or a PDF/);
    const big = new File(["x"], "big.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    expect(receiptFileError(big)).toMatch(/10 MB/);
  });

  it("validates required and minimum values for quick-create dialogs", () => {
    const fields = [
      { key: "name", label: "Name", required: true },
      { key: "amount", label: "Amount", type: "number", required: true, min: 0.01 },
    ];
    expect(simpleCreateFormError(fields, {})).toBe("Name is required");
    expect(simpleCreateFormError(fields, { name: "  " })).toBe("Name is required");
    expect(simpleCreateFormError(fields, { name: "Rent" })).toBe("Amount is required");
    expect(simpleCreateFormError(fields, { name: "Rent", amount: "-5" })).toBe("Amount must be greater than 0");
    expect(simpleCreateFormError(fields, { name: "Rent", amount: "1200" })).toBeNull();
  });

  it("posts a manual transaction in its account's currency, not the workspace currency", () => {
    const accounts = [
      { id: "chq", currency: "CAD", isActive: true },
      { id: "visa", currency: "cad", isActive: true },
      { id: "usd", currency: "USD", isActive: true },
      { id: "old", currency: "EUR", isActive: false },
    ];
    expect(transactionCurrency(accounts, "usd", "USD")).toBe("USD");
    expect(transactionCurrency(accounts, "visa", "USD")).toBe("CAD");
    // No account picked yet: the books' (most common active) currency wins over the workspace one.
    expect(transactionCurrency(accounts, null, "USD")).toBe("CAD");
    expect(transactionCurrency(accounts, "missing", "USD")).toBe("CAD");
    // No accounts at all: fall back to the workspace currency.
    expect(transactionCurrency([], null, "USD")).toBe("USD");
  });
});
