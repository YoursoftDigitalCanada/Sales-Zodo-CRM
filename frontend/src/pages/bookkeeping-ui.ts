import type { BookkeepingRecord } from "@/features/bookkeeping";

/** yyyy-mm-dd for the user's local calendar day (toISOString() would give the UTC day). */
export const localDateInput = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** Returns an error message when the file can't be used as a receipt, otherwise null. */
export function receiptFileError(file: File) {
  const isImage = file.type.startsWith("image/") || /\.(heic|heif)$/i.test(file.name);
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (!isImage && !isPdf) return "Receipts must be an image or a PDF file.";
  if (file.size > MAX_RECEIPT_BYTES) return "Receipts must be 10 MB or smaller.";
  return null;
}

export type CreateDialogOption = string | { value: string; label: string };
export type CreateDialogField = {
  key: string;
  label: string;
  type?: string;
  options?: CreateDialogOption[] | ((form: BookkeepingRecord) => CreateDialogOption[]);
  onChange?: (form: BookkeepingRecord, value: string) => BookkeepingRecord;
  required?: boolean;
  /** Smallest allowed value for number fields. */
  min?: number;
};

/** Client-side check for SimpleCreateDialog fields. Returns the first problem, or null when the form can be sent. */
export function simpleCreateFormError(fields: CreateDialogField[], form: BookkeepingRecord) {
  for (const field of fields) {
    const raw = form[field.key];
    const blank = raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");
    if (field.required && blank) return `${field.label} is required`;
    if (!blank && field.type === "number") {
      const value = Number(raw);
      if (!Number.isFinite(value)) return `${field.label} must be a number`;
      if (field.min !== undefined && value < field.min) {
        return field.min > 0 ? `${field.label} must be greater than 0` : `${field.label} can't be less than ${field.min}`;
      }
    }
  }
  return null;
}

const isoCurrency = (value: unknown) =>
  typeof value === "string" && /^[A-Za-z]{3}$/.test(value.trim()) ? value.trim().toUpperCase() : null;

/**
 * Currency a manual transaction should post in. The ledger can only balance a posting in the
 * account's own currency, so: the chosen account's currency; else the books' currency (the most
 * common currency among active accounts); else the given fallback (the workspace currency).
 */
export function transactionCurrency(accounts: BookkeepingRecord[], accountId: string | null | undefined, fallback: string) {
  const chosen = accountId ? isoCurrency(accounts.find((account) => account.id === accountId)?.currency) : null;
  if (chosen) return chosen;
  const counts = new Map<string, number>();
  for (const account of accounts) {
    const code = account.isActive === false ? null : isoCurrency(account.currency);
    if (code) counts.set(code, (counts.get(code) || 0) + 1);
  }
  let books: string | null = null;
  for (const [code, count] of counts) if (!books || count > (counts.get(books) || 0)) books = code;
  return books || fallback;
}
