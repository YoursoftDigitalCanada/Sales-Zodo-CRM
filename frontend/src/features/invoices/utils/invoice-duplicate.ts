import type { CreateInvoiceDto } from "@contracts/invoice";
import type { InvoiceDetailEntity } from "../services/invoice-service";

const DAY_MS = 86400000;

const optionalText = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined);

const optionalAddress = (value: unknown) =>
  value && typeof value === "object" ? (value as CreateInvoiceDto["clientAddress"]) : undefined;

/**
 * Build the POST /invoices payload that copies an existing invoice.
 *
 * Every billing field the backend uses to calculate totals (line items, discount, then tax at
 * `taxRate`) is copied so the duplicate's server-side totals match the source invoice. The new
 * invoice is dated today, keeps the source's issue -> due payment window and its reminder setting.
 */
export function buildDuplicateInvoicePayload(
  invoice: InvoiceDetailEntity,
  options: { invoicePrefix?: string; invoiceNumber?: string | null; now?: Date } = {},
): CreateInvoiceDto {
  const raw = invoice as InvoiceDetailEntity & Record<string, unknown>;
  const now = options.now ?? new Date();
  const prefix = options.invoicePrefix || "INV-";
  const issued = new Date(invoice.issueDate || invoice.createdAt || now).getTime();
  const due = new Date(invoice.dueDate || now).getTime();
  const termDays = Number.isFinite(due - issued) && due > issued ? Math.round((due - issued) / DAY_MS) : 30;
  const taxRates = Array.isArray(raw.taxRates)
    ? (raw.taxRates as Array<{ name?: unknown; rate?: unknown }>)
        .filter((row) => Number.isFinite(Number(row?.rate)))
        .map((row) => ({ name: String(row.name ?? ""), rate: Number(row.rate) }))
    : [];

  return {
    clientId: invoice.client?.id || optionalText(raw.clientId) || undefined,
    contactId: invoice.contact?.id || optionalText(raw.contactId) || undefined,
    projectId: invoice.project?.id || optionalText(raw.projectId) || undefined,
    // Prefer the tenant's next number from GET /invoices/creation-defaults; the timestamp form is
    // only a fallback for older APIs that don't return one.
    invoiceNumber: options.invoiceNumber?.trim() || `${prefix}${now.getFullYear()}-${now.getTime().toString().slice(-6)}`,
    issueDate: now.toISOString(),
    invoiceDate: now.toISOString(),
    paymentTerms: optionalText(raw.paymentTerms) ?? null,
    dueDate: new Date(now.getTime() + termDays * DAY_MS).toISOString(),
    currency: invoice.currency || "CAD",
    taxProvince: optionalText(raw.taxProvince) ?? null,
    taxRate: invoice.taxRate ?? null,
    taxRates,
    discountAmount: Number(invoice.discountAmount || 0),
    businessName: invoice.businessName ?? null,
    businessEmail: invoice.businessEmail ?? null,
    businessPhone: invoice.businessPhone ?? null,
    businessAddress: optionalAddress(invoice.businessAddress),
    businessGstHstNumber: invoice.businessGstHstNumber ?? null,
    clientBusinessName: invoice.clientBusinessName ?? null,
    clientEmail: invoice.clientEmail ?? null,
    clientPhone: invoice.clientPhone ?? null,
    clientAddress: optionalAddress(invoice.clientAddress),
    clientGstHstNumber: invoice.clientGstHstNumber ?? null,
    notes: invoice.notes ?? null,
    terms: invoice.terms ?? null,
    // Keep the source's reminder choice; the backend defaults a missing value to "on". Recurrence
    // is not copied on purpose: a duplicate is a one-off invoice, not a second schedule.
    sendReminder: typeof invoice.sendReminder === "boolean" ? invoice.sendReminder : true,
    items: (invoice.items || []).map((item, index) => {
      const label = item.itemName || item.description || `Item ${index + 1}`;
      return {
        itemName: label,
        description: item.description || label,
        details: item.details ?? null,
        quantity: Number(item.quantity || 0),
        unitPrice: Number(item.unitPrice || 0),
        amount: Number(item.amount || 0),
        taxRate: item.taxRate ?? null,
        sortOrder: index,
      };
    }),
  };
}
