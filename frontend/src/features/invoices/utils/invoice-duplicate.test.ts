import { describe, expect, it } from "vitest";
import type { InvoiceDetailEntity } from "../services/invoice-service";
import { buildDuplicateInvoicePayload } from "./invoice-duplicate";

const source = {
  id: "inv-1",
  invoiceNumber: "INV-2026-0001",
  status: "SENT",
  issueDate: "2026-11-01T00:00:00.000Z",
  dueDate: "2026-11-15T00:00:00.000Z",
  currency: "CAD",
  subtotal: 200,
  taxRate: 13,
  taxAmount: 23.4,
  discountAmount: 20,
  total: 203.4,
  amountPaid: 0,
  amountDue: 203.4,
  terms: "Net 14",
  notes: "Thanks",
  clientEmail: "billing@example.test",
  taxRates: [{ name: "HST", rate: 13 }],
  client: { id: "client-1", clientName: "Acme" },
  contact: null,
  items: [{ itemName: "Roof repair", description: "Roof repair", quantity: 2, unitPrice: 100, amount: 200, taxRate: null }],
  createdAt: "2026-11-01T00:00:00.000Z",
} as unknown as InvoiceDetailEntity;

describe("buildDuplicateInvoicePayload", () => {
  it("copies tax, discount, terms and items so backend totals match the source", () => {
    const now = new Date("2026-12-05T12:00:00.000Z");
    const payload = buildDuplicateInvoicePayload(source, { invoicePrefix: "AC-", now });

    expect(payload.taxRate).toBe(13);
    expect(payload.taxRates).toEqual([{ name: "HST", rate: 13 }]);
    expect(payload.discountAmount).toBe(20);
    expect(payload.terms).toBe("Net 14");
    expect(payload.clientId).toBe("client-1");
    expect(payload.invoiceNumber.startsWith("AC-2026-")).toBe(true);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]).toMatchObject({ itemName: "Roof repair", quantity: 2, unitPrice: 100, amount: 200 });
    // Keeps the 14-day payment window from today rather than reusing the old (past) due date.
    expect(payload.dueDate).toBe(new Date(now.getTime() + 14 * 86400000).toISOString());
  });

  it("uses the tenant's next invoice number when the API provides one", () => {
    const payload = buildDuplicateInvoicePayload(source, { invoicePrefix: "AC-", invoiceNumber: "AC-00042" });
    expect(payload.invoiceNumber).toBe("AC-00042");
  });

  it("copies the reminder setting instead of turning reminders back on", () => {
    expect(buildDuplicateInvoicePayload({ ...source, sendReminder: false } as InvoiceDetailEntity).sendReminder).toBe(false);
    expect(buildDuplicateInvoicePayload({ ...source, sendReminder: true } as InvoiceDetailEntity).sendReminder).toBe(true);
    // Older invoices without the field keep the backend default (on).
    expect(buildDuplicateInvoicePayload(source).sendReminder).toBe(true);
  });

  it("does not copy recurrence onto the duplicate", () => {
    const payload = buildDuplicateInvoicePayload({ ...source, isRecurring: true, recurringFrequency: "monthly" } as InvoiceDetailEntity);
    expect(payload).not.toHaveProperty("isRecurring");
    expect(payload).not.toHaveProperty("recurringFrequency");
  });
});
