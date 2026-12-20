import api from "@/lib/axios";
import { withPaymentIntent } from "@/lib/payment-intent";
import { extractApiArray, extractApiData } from "@/types/api";
import type { CreateInvoiceDto, UpdateInvoiceDto, InvoiceQueryDto, RecurringFrequency } from "@contracts/invoice";
import type { Currency } from "@contracts/enums";

export interface InvoiceEntity {
  id: string;
  [key: string]: unknown;
}

export interface InvoiceDetailEntity extends InvoiceEntity {
  invoiceNumber: string;
  status: string;
  issueDate: string;
  dueDate: string;
  currency: Currency;
  subtotal: number;
  taxRate?: number | null;
  taxAmount: number;
  discountAmount: number;
  total: number;
  amountPaid: number;
  amountDue: number;
  sentAt?: string | null;
  viewedAt?: string | null;
  paidAt?: string | null;
  notes?: string | null;
  terms?: string | null;
  businessName?: string | null;
  businessEmail?: string | null;
  businessPhone?: string | null;
  businessAddress?: Record<string, string | null> | null;
  businessGstHstNumber?: string | null;
  clientBusinessName?: string | null;
  clientEmail?: string | null;
  clientPhone?: string | null;
  clientAddress?: Record<string, string | null> | null;
  clientGstHstNumber?: string | null;
  sendReminder?: boolean;
  isRecurring?: boolean;
  recurringFrequency?: RecurringFrequency | null;
  nextRecurringAt?: string | null;
  recurringParentId?: string | null;
  client?: {
    id: string;
    clientName: string;
    companyName?: string | null;
    primaryEmail?: string | null;
    primaryPhone?: string | null;
    streetAddress?: string | null;
    city?: string | null;
    province?: string | null;
    postalCode?: string | null;
    country?: string | null;
  } | null;
  contact?: {
    id: string;
    contactName: string;
    email?: string | null;
    officePhone?: string | null;
    mobilePhone?: string | null;
  } | null;
  quote?: { id: string; quoteNumber: string } | null;
  project?: { id: string; name?: string | null; projectNumber?: string | null } | null;
  contract?: { id: string; contractNumber: string; title: string } | null;
  quoteId?: string | null;
  projectId?: string | null;
  contractId?: string | null;
  contactId?: string | null;
  items: Array<{
    id?: string;
    itemName?: string | null;
    description: string;
    details?: string | null;
    quantity: number;
    unitPrice: number;
    amount: number;
    taxRate?: number | null;
    sortOrder?: number;
  }>;
  payments?: Array<{
    id: string;
    amount: number;
    paymentMethod: string;
    paymentDate: string;
    reference?: string | null;
    notes?: string | null;
    status?: string;
    refundAmount?: number;
    refundedAt?: string | null;
    voidedAt?: string | null;
  }>;
  createdAt: string;
}

export interface RecordInvoicePaymentPayload {
  amount: number;
  paymentMethod: "CASH" | "CREDIT_CARD" | "DEBIT_CARD" | "BANK_TRANSFER" | "E_TRANSFER" | "CHECK" | "PAYPAL" | "STRIPE" | "OTHER";
  paymentDate?: string;
  reference?: string | null;
  notes?: string | null;
}

export interface InvoiceCreationDefaults {
  invoicePrefix: string;
  /** Next free invoice number for the tenant (absent on older backends). */
  nextInvoiceNumber?: string | null;
  paymentTermsDays: number;
  terms: string | null;
  currency: Currency;
}

export async function getInvoiceCreationDefaults(): Promise<InvoiceCreationDefaults> {
  const response = await api.get('/invoices/defaults');
  return extractApiData<InvoiceCreationDefaults>(response.data);
}

async function fetchInvoicePdfBlob(id: number | string): Promise<Blob> {
  const response = await api.get(`/invoices/${id}/pdf`, { responseType: "blob" });
  return new Blob([response.data], { type: "application/pdf" });
}

function downloadPdfBlob(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function getInvoices(params?: Partial<InvoiceQueryDto>) {
  const response = await api.get("/invoices", { params: { limit: 100, ...params } });
  return extractApiArray<InvoiceEntity>(response.data);
}

export async function exportInvoicesCsv(params?: Partial<InvoiceQueryDto>): Promise<void> {
  const response = await api.get("/invoices/export/csv", { params, responseType: "blob" });
  const blob = new Blob([response.data], { type: "text/csv;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `invoices-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function importInvoicesCsv(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  const response = await api.post("/invoices/import/csv", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return extractApiData<InvoiceEntity>(response.data);
}

export async function importInvoicePdfs(files: File[]) {
  const formData = new FormData();
  files.forEach((file) => formData.append("files", file));
  const response = await api.post("/invoices/import/pdfs", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return extractApiData<InvoiceEntity>(response.data);
}

export async function getInvoiceById(id: string): Promise<InvoiceDetailEntity> {
  const response = await api.get(`/invoices/${id}`);
  return extractApiData<InvoiceDetailEntity>(response.data);
}

export async function createInvoice(data: CreateInvoiceDto) {
  const response = await api.post("/invoices", data);
  return extractApiData<InvoiceEntity>(response.data);
}

export async function updateInvoice(id: number | string, data: UpdateInvoiceDto) {
  const response = await api.put(`/invoices/${id}`, data);
  return extractApiData<InvoiceEntity>(response.data);
}

export async function sendInvoice(id: number | string, recipientEmail?: string, personalMessage?: string) {
  const response = await api.post(`/invoices/${id}/send`, {
    recipientEmail,
    personalMessage: personalMessage?.trim() || undefined,
  });
  return extractApiData<InvoiceEntity>(response.data);
}

export async function recordInvoicePayment(id: number | string, payload: RecordInvoicePaymentPayload) {
  return withPaymentIntent(`invoice:${id}`, payload, async (idempotencyKey) => {
    const response = await api.post(`/invoices/${id}/payments`, payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return extractApiData<InvoiceEntity>(response.data);
  });
}

export async function updateInvoicePaymentStatus(
  invoiceId: number | string,
  paymentId: number | string,
  payload: { status: "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "VOIDED"; refundAmount?: number; notes?: string | null },
): Promise<InvoiceDetailEntity> {
  const response = await api.patch(`/invoices/${invoiceId}/payments/${paymentId}/status`, payload);
  return extractApiData<InvoiceDetailEntity>(response.data);
}

export async function deleteInvoice(id: number | string): Promise<void> {
  await api.delete(`/invoices/${id}`);
}

export async function markInvoiceAsPaid(id: number | string): Promise<InvoiceEntity> {
  const response = await api.patch(`/invoices/${id}/paid`);
  return extractApiData<InvoiceEntity>(response.data);
}

export async function downloadInvoicePdf(id: number | string, fileName?: string): Promise<void> {
  const blob = await fetchInvoicePdfBlob(id);
  downloadPdfBlob(blob, fileName || `invoice-${id}.pdf`);
}

export async function saveInvoicePdfToDocuments(id: number | string): Promise<InvoiceEntity> {
  const response = await api.post(`/invoices/${id}/save-document`);
  return extractApiData<InvoiceEntity>(response.data);
}

export async function printInvoicePdf(id: number | string, fileName?: string): Promise<void> {
  const blob = await fetchInvoicePdfBlob(id);
  const url = window.URL.createObjectURL(blob);
  const printWindow = window.open(url, "_blank", "noopener,noreferrer");

  if (!printWindow) {
    downloadPdfBlob(blob, fileName || `invoice-${id}.pdf`);
    return;
  }

  window.setTimeout(() => {
    try {
      printWindow.focus();
      printWindow.print();
    } catch {
      downloadPdfBlob(blob, fileName || `invoice-${id}.pdf`);
    }
  }, 500);

  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 60_000);
}
