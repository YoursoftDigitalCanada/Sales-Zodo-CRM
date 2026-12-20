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
