// src/pages/CreateInvoice.tsx
import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useForm, FormProvider, useFieldArray, Controller, useWatch, type FieldErrors } from "react-hook-form";
import { z } from "zod";
import { CurrencySchema } from "@contracts/enums";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "framer-motion";
// // import { Sidebar } from "@/components/Sidebar"; // Removed // Removed: global sidebar in App.tsx
import { Card } from "@/components/planora/tpl/ui";
import { Button, FinHead, FinPage, Icon as TplIcon } from "@/pages/finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import {
  Bell,
  Loader2,
  Search,
  Users,
  Building2,
  Clock,
  FileText,
  CalendarDays,
  Save,
  CheckCircle2,
  AlertCircle,
  Hash,
  Settings,
  Percent,
  Calculator,
  Phone,
  AtSign,
  Package,
  HelpCircle,
  Repeat,
  PlusCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createInvoice, downloadInvoicePdf, getInvoiceById, getInvoiceCreationDefaults, sendInvoice, updateInvoice } from "@/services/invoiceService";
import { printInvoiceDocument } from "@/features/invoices/utils/invoice-print";
import { createClient, getAllClients } from "@/features/clients/services/clients-service";
import { getLeadById, type LeadEntity } from "@/features/leads";
import { getProjectById, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getCompanyProfile, type CompanyProfile } from "@/features/settings/services/settings-service";
import { getServices } from "@/features/services";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";

// ============================================
// TYPES
// ============================================

interface Client {
  id: string | number;
  businessName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
  gstNumber?: string;
}

interface Product {
  id: string | number;
  name: string;
  description?: string;
  rate: number;
  unit?: string;
  taxable: boolean;
}

interface AppUser {
  firstName: string;
  lastName: string;
  businessName?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  gstNumber?: string;
}

interface ParsedCompanyAddress {
  address: string;
  city: string;
  province: string;
  postalCode: string;
  country: string;
}

interface LineItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  rate: number;
  taxType: string;
  amount: number;
  gst: number;
  pst: number;
  hst: number;
  total: number;
}

// ============================================
// CONSTANTS - Canadian Tax Rates by Province
// ============================================

const canadianProvinces = [
  { code: "AB", name: "Alberta", gst: 5, pst: 0, hst: 0, taxType: "GST" },
  { code: "BC", name: "British Columbia", gst: 5, pst: 7, hst: 0, taxType: "GST+PST" },
  { code: "MB", name: "Manitoba", gst: 5, pst: 7, hst: 0, taxType: "GST+PST" },
  { code: "NB", name: "New Brunswick", gst: 0, pst: 0, hst: 15, taxType: "HST" },
  { code: "NL", name: "Newfoundland and Labrador", gst: 0, pst: 0, hst: 15, taxType: "HST" },
  { code: "NS", name: "Nova Scotia", gst: 0, pst: 0, hst: 15, taxType: "HST" },
  { code: "NT", name: "Northwest Territories", gst: 5, pst: 0, hst: 0, taxType: "GST" },
  { code: "NU", name: "Nunavut", gst: 5, pst: 0, hst: 0, taxType: "GST" },
  { code: "ON", name: "Ontario", gst: 0, pst: 0, hst: 13, taxType: "HST" },
  { code: "PE", name: "Prince Edward Island", gst: 0, pst: 0, hst: 15, taxType: "HST" },
  { code: "QC", name: "Quebec", gst: 5, pst: 9.975, hst: 0, taxType: "GST+QST" },
  { code: "SK", name: "Saskatchewan", gst: 5, pst: 6, hst: 0, taxType: "GST+PST" },
  { code: "YT", name: "Yukon", gst: 5, pst: 0, hst: 0, taxType: "GST" },
];

const paymentTermsOptions = [
  { value: "due_on_receipt", label: "Due on Receipt", days: 0 },
  { value: "net_7", label: "Net 7", days: 7 },
  { value: "net_14", label: "Net 14", days: 14 },
  { value: "net_15", label: "Net 15", days: 15 },
  { value: "net_30", label: "Net 30", days: 30 },
  { value: "net_45", label: "Net 45", days: 45 },
  { value: "net_60", label: "Net 60", days: 60 },
  { value: "custom", label: "Custom", days: null },
];

const currencyOptions = [
  { value: "CAD", label: "CAD - Canadian Dollar", symbol: "$" },
  { value: "USD", label: "USD - US Dollar", symbol: "$" },
];

// Clients are fetched from the API in the component below

// ============================================
// ZOD SCHEMA
// ============================================

const lineItemSchema = z.object({
  id: z.string(),
  name: z.string().min(1, "Item name is required"),
  description: z.string().optional(),
  quantity: z.coerce.number().gt(0, "Quantity must be greater than 0"),
  rate: z.coerce.number().min(0, "Rate must be positive"),
  taxType: z.string(),
  amount: z.number(),
  gst: z.number(),
  pst: z.number(),
  hst: z.number(),
  total: z.number(),
});

const invoiceSchema = z.object({
  invoiceNumber: z.string().min(1, "Invoice number is required"),
  invoiceDate: z.string().min(1, "Invoice date is required"),
  dueDate: z.string().min(1, "Due date is required"),
  paymentTerms: z.string(),
  currency: z.string(),
  clientProvince: z.string(),
  gstEnabled: z.boolean().optional(),
  gstRate: z.coerce.number().min(0, "GST rate cannot be negative").max(100, "GST rate cannot be more than 100%").optional(),
  pstEnabled: z.boolean().optional(),
  pstRate: z.coerce.number().min(0, "PST rate cannot be negative").max(100, "PST rate cannot be more than 100%").optional(),
  hstEnabled: z.boolean().optional(),
  hstRate: z.coerce.number().min(0, "HST rate cannot be negative").max(100, "HST rate cannot be more than 100%").optional(),
  billedBy: z.object({
    businessName: z.string(),
    email: z.string(),
    phone: z.string(),
    address: z.string(),
    city: z.string(),
    province: z.string(),
    postalCode: z.string(),
    country: z.string(),
    gstNumber: z.string(),
  }),
  billedTo: z.object({
    businessName: z.string().min(1, "Client name is required"),
    email: z.string().email("Valid email required"),
    phone: z.string(),
    address: z.string(),
    city: z.string(),
    province: z.string(),
    postalCode: z.string(),
    country: z.string(),
    gstNumber: z.string(),
  }),
  items: z.array(lineItemSchema).min(1, "At least one item is required"),
  notes: z.string().optional(),
  terms: z.string().optional(),
  discount: z.coerce.number().min(0, "Discount cannot be negative").optional(),
  discountType: z.enum(["percentage", "fixed"]).optional(),
  sendReminder: z.boolean().optional(),
  isRecurring: z.boolean().optional(),
  recurringFrequency: z.string().optional(),
}).superRefine((data, ctx) => {
  // YYYY-MM-DD strings compare correctly as text.
  if (data.invoiceDate && data.dueDate && data.dueDate < data.invoiceDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["dueDate"], message: "Due date cannot be before the invoice date" });
  }
  if (data.discountType === "percentage" && Number(data.discount) > 100) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["discount"], message: "Percentage discount cannot be more than 100%" });
  }
});

type InvoiceFormData = z.infer<typeof invoiceSchema>;

/** Flattens react-hook-form errors into unique, human-readable messages. */
const collectFormErrorMessages = (errors: FieldErrors<InvoiceFormData>): string[] => {
  const messages: string[] = [];
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const maybe = node as { message?: unknown };
    if (typeof maybe.message === "string" && maybe.message) {
      messages.push(maybe.message);
      return;
    }
    Object.values(node as Record<string, unknown>).forEach((child) => {
      if (child && typeof child === "object" && !(child instanceof Element)) visit(child);
    });
  };
  visit(errors);
  return Array.from(new Set(messages));
};

const DEFAULT_INVOICE_TERMS =
  "Payment is due within the specified terms. Late payments may be subject to applicable fees. Please contact us if you have any questions about this invoice.";

type AutoSaveState = "idle" | "waiting" | "saving" | "saved" | "error";

// ============================================
// UTILITY FUNCTIONS
// ============================================

const getInitials = (name: string) => {
  if (!name) return "??";
  return name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);
};

const formatCurrency = (amount: number, currency = "CAD") => {
  if (!["CAD", "USD"].includes(currency)) currency = "CAD";
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 2,
  }).format(amount);
};

/**
 * Fallback only: the server's next free number (creation defaults) replaces it once loaded.
 * Uses the local date plus a time-based suffix so two quick drafts are unlikely to collide.
 */
const generateInvoiceNumber = (prefix = "INV-") => {
  const date = new Date();
  const year = date.getFullYear();
  const suffix = `${Date.now() % 100000}`.padStart(5, "0") + Math.floor(Math.random() * 10);
  return `${prefix}${year}-${suffix}`;
};

/** YYYY-MM-DD for the user's local calendar day (toISOString() would give the UTC day). */
const formatLocalDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const todayLocalDate = () => formatLocalDate(new Date());

/** Adds calendar days to a YYYY-MM-DD date without UTC/DST drift. */
const calculateDueDate = (invoiceDate: string, days: number) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(invoiceDate || "");
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(invoiceDate);
  if (Number.isNaN(date.getTime())) return todayLocalDate();
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
};

const getTaxTypeLabel = (taxRates: { gst: number; pst: number; hst: number }, provinceCode?: string) => {
  if (taxRates.hst > 0) return "HST";
  if (taxRates.gst > 0 && taxRates.pst > 0) {
    return provinceCode === "QC" ? "GST+QST" : "GST+PST";
  }
  if (taxRates.gst > 0) return "GST";
  if (taxRates.pst > 0) return provinceCode === "QC" ? "QST" : "PST";
  return "Tax";
};

const readText = (value: unknown) => {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
};

const toNumber = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

// Half-up rounding to cents, matching the backend's Prisma.Decimal ROUND_HALF_UP money math.
const roundMoney = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(value) * 100 + 1e-9)) / 100;
};

/**
 * Mirror of backend `calculateTotals` (invoices.repository.ts): each line rounded to cents,
 * discount capped at the subtotal and applied before tax, then ONE combined tax rate (rounded to
 * 2 dp, as stored in `taxRate Decimal(5,2)`) applied to the taxable amount and rounded to cents.
 * GST/PST components are split proportionally from that single tax amount for display.
 */
const calculateInvoiceTotals = (
  lineAmounts: number[],
  discountValue: number,
  discountType: string | undefined,
  taxRates: { gst: number; pst: number; hst: number },
) => {
  const subtotal = roundMoney(lineAmounts.reduce((sum, amount) => sum + roundMoney(amount), 0));
  const safeDiscountValue = Math.max(discountValue, 0);
  const rawDiscount = discountType === "percentage" ? (subtotal * safeDiscountValue) / 100 : safeDiscountValue;
  const discount = roundMoney(Math.min(Math.max(rawDiscount, 0), subtotal));
  const taxableAmount = roundMoney(subtotal - discount);
  const combinedRate = taxRates.hst > 0 ? taxRates.hst : taxRates.gst + taxRates.pst;
  const effectiveRate = roundMoney(combinedRate);
  const taxAmount = roundMoney((taxableAmount * effectiveRate) / 100);
  let gst = 0;
  let pst = 0;
  let hst = 0;
  if (taxRates.hst > 0) {
    hst = taxAmount;
  } else if (combinedRate > 0) {
    gst = roundMoney((taxAmount * taxRates.gst) / combinedRate);
    pst = roundMoney(taxAmount - gst);
  }
  return {
    subtotal,
    gst,
    pst,
    hst,
    discount,
    taxAmount,
    effectiveRate,
    total: roundMoney(taxableAmount + taxAmount),
  };
};

const toDateInputValue = (value: unknown) => {
  const text = readText(value);
  if (!text) return todayLocalDate();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const date = new Date(text);
  // Saved invoice dates are stored as UTC midnight of the chosen day, so read the UTC date part.
  return Number.isNaN(date.getTime()) ? todayLocalDate() : date.toISOString().split("T")[0];
};

const getProvinceCode = (value: unknown) => {
  const text = readText(value).toUpperCase();
  if (canadianProvinces.some((province) => province.code === text)) return text;
  const province = canadianProvinces.find((entry) => entry.name.toUpperCase() === text);
  return province?.code || "ON";
};

const canadianProvincePattern = /\b(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT|Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland and Labrador|Nova Scotia|Northwest Territories|Nunavut|Ontario|Prince Edward Island|Quebec|Saskatchewan|Yukon)\b/i;
const canadianPostalPattern = /\b([A-Z]\d[A-Z]\s?\d[A-Z]\d)\b/i;
const streetSuffixPattern = /(.*?\b(?:AVENUE|AVE|STREET|ST|ROAD|RD|DRIVE|DR|BOULEVARD|BLVD|LANE|LN|COURT|CT|CRESCENT|CRES|WAY|PLACE|PL|HIGHWAY|HWY)\.?)\s*(.*)$/i;

const normalizeAddressText = (value: unknown) =>
  readText(value)
    .replace(/\s+/g, " ")
    .replace(/([A-Z]\d[A-Z])\s?(\d[A-Z]\d)\s*(CANADA)$/i, "$1 $2 Canada")
    .replace(/\b(CANADA)$/i, "Canada")
    .trim();

const parseCompanyAddress = (value: unknown): ParsedCompanyAddress => {
  const text = normalizeAddressText(value);

  if (!text) {
    return {
      address: "",
      city: "",
      province: "ON",
      postalCode: "",
      country: "Canada",
    };
  }

  const segments = text
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  const firstSegment = segments[0] || text;
  const lastSegment = segments[segments.length - 1] || "";
  const postalMatch = text.match(canadianPostalPattern);
  const provinceMatch = text.match(canadianProvincePattern);

  let city = "";
  if (segments.length >= 3) {
    city = segments[1];
  } else if (segments.length === 2 && !provinceMatch) {
    city = segments[1];
  }

  let address = firstSegment;

  if (segments.length <= 1 && provinceMatch?.index !== undefined) {
    const beforeProvince = text.slice(0, provinceMatch.index).trim();
    const streetMatch = beforeProvince.match(streetSuffixPattern);

    if (streetMatch) {
      address = streetMatch[1].trim();
      city = streetMatch[2].trim();
    } else {
      address = beforeProvince;
    }
  }

  if (postalMatch?.[1] && city) {
    city = city.replace(postalMatch[1], "").trim();
  }

  return {
    address,
    city,
    province: getProvinceCode(provinceMatch?.[1] || ""),
    postalCode: postalMatch?.[1]?.toUpperCase() || "",
    country: /canada/i.test(lastSegment) ? "Canada" : "Canada",
  };
};

const getSelectedInvoiceAddress = (details: { formattedAddress?: string | null; addressLine1?: string | null }, fallback?: string) =>
  readText(details.addressLine1) || readText(details.formattedAddress) || readText(fallback);

const buildInvoiceAddressLines = (party: InvoiceFormData["billedBy"] | InvoiceFormData["billedTo"]) => {
  const address = readText(party.address);
  const locality = [party.city, party.province, party.postalCode].map(readText).filter(Boolean).join(", ");
  const country = readText(party.country);
  const normalizedAddress = address.toLowerCase();
  const hasLocalityInAddress = Boolean(locality) && locality.toLowerCase().split(/[,\s]+/).filter(Boolean).every((part) => normalizedAddress.includes(part));
  const hasCountryInAddress = Boolean(country) && normalizedAddress.includes(country.toLowerCase());

  return [
    address,
    locality && !hasLocalityInAddress ? locality : "",
    country && !hasCountryInAddress ? country : "",
  ].filter(Boolean);
};

const renderInvoiceAddressLines = (party: InvoiceFormData["billedBy"] | InvoiceFormData["billedTo"]) =>
  buildInvoiceAddressLines(party).map((line, index) => (
    <p key={`${line}-${index}`} className="text-sm text-muted-foreground">{line}</p>
  ));

const RECURRING_FREQUENCY_VALUES = ["weekly", "biweekly", "monthly", "quarterly", "yearly"] as const;
type RecurringFrequencyValue = (typeof RECURRING_FREQUENCY_VALUES)[number];
const toRecurringFrequency = (value: unknown): RecurringFrequencyValue =>
  (RECURRING_FREQUENCY_VALUES as readonly string[]).includes(String(value))
    ? (String(value) as RecurringFrequencyValue)
    : "monthly";

/** Reads the saved reminder/recurring settings of an invoice into form values (edit hydration). */
const readInvoiceScheduleSettings = (
  invoice: unknown,
  fallback: Pick<InvoiceFormData, "sendReminder" | "recurringFrequency">,
): Pick<InvoiceFormData, "sendReminder" | "isRecurring" | "recurringFrequency"> => {
  const record = invoice && typeof invoice === "object" ? (invoice as Record<string, unknown>) : {};
  return {
    sendReminder: typeof record.sendReminder === "boolean" ? record.sendReminder : (fallback.sendReminder ?? true),
    isRecurring: record.isRecurring === true,
    recurringFrequency: toRecurringFrequency(record.recurringFrequency ?? fallback.recurringFrequency),
  };
};

/**
 * Map a saved invoice (GET /invoices/:id) to the editor's form values. Used to edit an invoice and
 * to prefill "Open as draft to review" duplicates.
 */
const mapInvoiceToFormValues = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  invoice: any,
  currentValues: InvoiceFormData,
): { values: InvoiceFormData; clientId: string | null } => {
  const client = invoice?.client && typeof invoice.client === "object" ? invoice.client : null;
  const businessAddress = invoice?.businessAddress && typeof invoice.businessAddress === "object" ? invoice.businessAddress : null;
  const clientAddress = invoice?.clientAddress && typeof invoice.clientAddress === "object" ? invoice.clientAddress : null;
  const parsedBusinessAddress = parseCompanyAddress([
    businessAddress?.address,
    businessAddress?.city,
    businessAddress?.province,
    businessAddress?.postalCode,
    businessAddress?.country,
  ].filter(Boolean).join(", "));
  const invoiceDateValue = toDateInputValue(invoice?.issueDate || invoice?.invoiceDate);
  const dueDateValue = toDateInputValue(invoice?.dueDate);
  const provinceCode = getProvinceCode(invoice?.taxProvince || clientAddress?.province || client?.province || currentValues.billedTo.province);
  const provinceTax = canadianProvinces.find((entry) => entry.code === provinceCode) || canadianProvinces.find((entry) => entry.code === "ON")!;
  const savedTaxRows = Array.isArray(invoice?.taxRates) ? invoice.taxRates : null;
  const savedTaxRateByName = (pattern: RegExp) => {
    const match = savedTaxRows?.find((row: any) => pattern.test(readText(row?.name)));
    return match ? toNumber(match.rate) : 0;
  };
  const savedGstRate = savedTaxRows ? savedTaxRateByName(/gst/i) : provinceTax.gst;
  const savedPstRate = savedTaxRows ? savedTaxRateByName(/pst|qst/i) : provinceTax.pst;
  const savedHstRate = savedTaxRows ? savedTaxRateByName(/hst/i) : provinceTax.hst;
  const reviewItems = mapInvoiceItemsToFormItems(
    Array.isArray(invoice?.items) ? invoice.items : [],
    { gst: savedHstRate > 0 ? 0 : savedGstRate, pst: savedHstRate > 0 ? 0 : savedPstRate, hst: savedHstRate },
  );

  return {
    clientId: readText(client?.id) || null,
    values: {
      ...currentValues,
      invoiceNumber: readText(invoice?.invoiceNumber) || currentValues.invoiceNumber,
      invoiceDate: invoiceDateValue,
      dueDate: dueDateValue,
      paymentTerms: readText(invoice?.paymentTerms) || inferPaymentTerms(invoiceDateValue, dueDateValue),
      currency: readText(invoice?.currency) || currentValues.currency,
      clientProvince: provinceCode,
      gstEnabled: savedHstRate > 0 ? false : savedGstRate > 0,
      gstRate: savedHstRate > 0 ? 0 : savedGstRate,
      pstEnabled: savedHstRate > 0 ? false : savedPstRate > 0,
      pstRate: savedHstRate > 0 ? 0 : savedPstRate,
      hstEnabled: savedHstRate > 0,
      hstRate: savedHstRate,
      billedBy: {
        businessName: readText(invoice?.businessName) || currentValues.billedBy.businessName,
        email: readText(invoice?.businessEmail) || currentValues.billedBy.email,
        phone: readText(invoice?.businessPhone) || currentValues.billedBy.phone,
        address: parsedBusinessAddress.address || currentValues.billedBy.address,
        city: readText(businessAddress?.city) || parsedBusinessAddress.city || currentValues.billedBy.city,
        province: getProvinceCode(businessAddress?.province || parsedBusinessAddress.province || currentValues.billedBy.province),
        postalCode: readText(businessAddress?.postalCode) || parsedBusinessAddress.postalCode || currentValues.billedBy.postalCode,
        country: readText(businessAddress?.country) || parsedBusinessAddress.country || currentValues.billedBy.country,
        gstNumber: readText(invoice?.businessGstHstNumber) || currentValues.billedBy.gstNumber,
      },
      billedTo: {
        businessName: readText(invoice?.clientBusinessName || client?.clientName || client?.companyName) || currentValues.billedTo.businessName,
        email: readText(invoice?.clientEmail || client?.primaryEmail) || currentValues.billedTo.email,
        phone: readText(invoice?.clientPhone || client?.primaryPhone) || currentValues.billedTo.phone,
        address: readText(clientAddress?.address || client?.streetAddress) || currentValues.billedTo.address,
        city: readText(clientAddress?.city || client?.city) || currentValues.billedTo.city,
        province: getProvinceCode(clientAddress?.province || client?.province || provinceCode),
        postalCode: readText(clientAddress?.postalCode || client?.postalCode) || currentValues.billedTo.postalCode,
        country: readText(clientAddress?.country || client?.country) || currentValues.billedTo.country,
        gstNumber: readText(invoice?.clientGstHstNumber) || currentValues.billedTo.gstNumber,
      },
      items: reviewItems.length > 0 ? reviewItems : currentValues.items,
      notes: readText(invoice?.notes) || currentValues.notes || "",
      terms: readText(invoice?.terms) || currentValues.terms || "",
      discount: toNumber(invoice?.discountAmount),
      discountType: "fixed",
      ...readInvoiceScheduleSettings(invoice, currentValues),
    },
  };
};

const getProjectInvoice = (project: ProjectEntity, invoiceId: string) =>
  (project.invoices || []).find((invoice) => readText(invoice.id) === invoiceId) || null;

const findMatchingClient = (clients: Client[], billedTo: InvoiceFormData["billedTo"]) => {
  const email = billedTo.email.trim().toLowerCase();
  const businessName = billedTo.businessName.trim().toLowerCase();

  return clients.find((client) => {
    if (email && client.email.trim().toLowerCase() === email) return true;
    return businessName ? client.businessName.trim().toLowerCase() === businessName : false;
  }) || null;
};

const hasValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const canAutoSaveInvoiceDraft = (data: InvoiceFormData) =>
  Boolean(
    readText(data.invoiceNumber)
    && readText(data.invoiceDate)
    && readText(data.dueDate)
    && readText(data.billedTo.businessName)
    && hasValidEmail(readText(data.billedTo.email)),
  );

const normalizeAutoSaveInvoiceData = (data: InvoiceFormData): InvoiceFormData => {
  const normalizedItems = (data.items || []).map((item) => ({
    ...item,
    name: readText(item.name) || "Draft invoice item",
    description: readText(item.description),
    quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
    rate: Number(item.rate) >= 0 ? Number(item.rate) : 0,
    amount: Number(item.amount) >= 0 ? Number(item.amount) : 0,
    total: Number(item.total) >= 0 ? Number(item.total) : 0,
  }));

  return {
    ...data,
    billedTo: {
      ...data.billedTo,
      businessName: readText(data.billedTo.businessName),
      email: readText(data.billedTo.email),
      phone: readText(data.billedTo.phone),
      address: readText(data.billedTo.address),
      city: readText(data.billedTo.city),
      province: readText(data.billedTo.province) || "ON",
      postalCode: readText(data.billedTo.postalCode),
      country: readText(data.billedTo.country) || "Canada",
      gstNumber: readText(data.billedTo.gstNumber),
    },
    items: normalizedItems.length > 0 ? normalizedItems : [{
      id: crypto.randomUUID(),
      name: "Draft invoice item",
      description: "",
      quantity: 1,
      rate: 0,
      taxType: "HST",
      amount: 0,
      gst: 0,
      pst: 0,
      hst: 0,
      total: 0,
    }],
  };
};

const mapInvoiceItemsToFormItems = (
  items: Array<Record<string, unknown>>,
  taxRates: { gst: number; pst: number; hst: number },
): LineItem[] =>
  items.map((item, index) => {
    const quantity = toNumber(item.quantity) || 1;
    const rate = toNumber(item.unitPrice);
    const amount = quantity * rate;
    const itemName = readText(item.itemName) || readText(item.description) || `Line Item ${index + 1}`;
    return {
      id: readText(item.id) || crypto.randomUUID(),
      name: itemName,
      description: readText(item.details),
      quantity,
      rate,
      taxType: taxRates.hst > 0 ? "HST" : taxRates.pst > 0 ? "GST+PST" : "GST",
      amount,
      gst: taxRates.hst > 0 ? 0 : (amount * taxRates.gst) / 100,
      pst: (amount * taxRates.pst) / 100,
      hst: (amount * taxRates.hst) / 100,
      total: amount + (taxRates.hst > 0 ? (amount * taxRates.hst) / 100 : ((amount * taxRates.gst) / 100) + ((amount * taxRates.pst) / 100)),
    };
  });

const inferPaymentTerms = (invoiceDate: string, dueDate: string) => {
  const invoiceTime = new Date(invoiceDate).getTime();
  const dueTime = new Date(dueDate).getTime();
  if (Number.isNaN(invoiceTime) || Number.isNaN(dueTime)) return "net_30";
  const diffInDays = Math.round((dueTime - invoiceTime) / (1000 * 60 * 60 * 24));
  const exact = paymentTermsOptions.find((option) => option.days === diffInDays);
  return exact?.value || "custom";
};

const currencyWordPrefix = (currency?: string) => (currency === "USD" ? "US " : currency === "CAD" ? "Canadian " : "");

const numberToWords = (num: number, currency?: string): string => {
  const unit = `${currencyWordPrefix(currency)}Dollar`;
  if (num === 0) return `Zero ${unit}s`;

  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const scales = ["", "Thousand", "Million", "Billion"];

  const convertGroup = (n: number): string => {
    if (n === 0) return "";
    if (n < 20) return ones[n];
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
    return ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + convertGroup(n % 100) : "");
  };

  const dollars = Math.floor(num);
  const cents = Math.round((num - dollars) * 100);

  let result = "";
  let scaleIndex = 0;
  let remaining = dollars;

  while (remaining > 0) {
    const group = remaining % 1000;
    if (group > 0) {
      result = convertGroup(group) + (scales[scaleIndex] ? " " + scales[scaleIndex] : "") + (result ? " " + result : "");
    }
    remaining = Math.floor(remaining / 1000);
    scaleIndex++;
  }

  if (!result) result = "Zero";
  result += ` ${unit}` + (dollars !== 1 ? "s" : "");
  if (cents > 0) {
    result += " and " + convertGroup(cents) + " Cent" + (cents !== 1 ? "s" : "");
  }

  return result;
};

// ============================================
// SECTION CARD COMPONENT
// ============================================

const SectionCard = ({
  title,
  icon: Icon,
  children,
  className,
  headerAction,
}: {
  title: string;
  icon: LucideIcon;
  children: React.ReactNode;
  className?: string;
  headerAction?: React.ReactNode;
}) => {
  return (
    <Card className={cn("fin-card fin-form-card", className)} d={200}>
      <header className="card-head">
        <div>
          <h3 className="fin-sec-title">
            <span className="ct-kpi-ic fin-sec-ic" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
              <Icon size={16} />
            </span>
            {title}
          </h3>
        </div>
        {headerAction ? <div className="card-actions">{headerAction}</div> : null}
      </header>
      <div className="fin-form-body">{children}</div>
    </Card>
  );
};

// ============================================
// ADDRESS BLOCK COMPONENT
// ============================================

const AddressBlock = ({
  title,
  prefix,
  control,
  setValue,
  register,
  errors,
  onSelectClient,
  onAddNewClient,
  showClientSelector = false,
  clients = [],
  disabled = false,
}: {
  title: string;
  prefix: "billedBy" | "billedTo";
  control: any;
  setValue: any;
  register: any;
  errors: any;
  onSelectClient?: (client: Client) => void;
  onAddNewClient?: () => void;
  showClientSelector?: boolean;
  clients?: Client[];
  disabled?: boolean;
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  const filteredClients = clients.filter((client) =>
    client.businessName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    client.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const isBilledTo = prefix === "billedTo";
  const fieldId = (field: string) => `invoice-${prefix}-${field}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="font-medium text-foreground flex items-center gap-2">
          {isBilledTo ? <Users size={16} className="text-warning" /> : <Building2 size={16} className="text-primary" />}
          {title}
        </h4>
        {showClientSelector && (
          <DropdownMenu open={isDropdownOpen} onOpenChange={setIsDropdownOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="rounded-md text-xs" disabled={disabled}>
                <Search size={12} className="mr-1" />
                Select Organization
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-80 rounded-md p-2">
              <div className="relative mb-2">
                <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  // Keep typed letters in the search box: Radix menu typeahead would otherwise grab them.
                  onKeyDown={(e) => {
                    if (!["Escape", "Tab", "ArrowDown", "ArrowUp"].includes(e.key)) e.stopPropagation();
                  }}
                  aria-label="Search organizations"
                  placeholder="Search organizations..."
                  className="h-8 pl-7 text-xs rounded-md"
                />
              </div>
              <div className="max-h-48 overflow-y-auto">
                {filteredClients.map((client) => (
                  <DropdownMenuItem
                    key={client.id}
                    onClick={() => {
                      onSelectClient?.(client);
                      setIsDropdownOpen(false);
                    }}
                    className="rounded-md cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-md bg-subtle flex items-center justify-center text-foreground text-xs font-semibold">
                        {getInitials(client.businessName)}
                      </div>
                      <div>
                        <p className="text-sm font-medium">{client.businessName}</p>
                        <p className="text-xs text-muted-foreground">{client.email}</p>
                      </div>
                    </div>
                  </DropdownMenuItem>
                ))}
                {filteredClients.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">No organizations found</p>
                )}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="rounded-md text-primary cursor-pointer"
                onSelect={() => {
                  setIsDropdownOpen(false);
                  onAddNewClient?.();
                }}
              >
                <PlusCircle size={14} className="mr-2" />
                Add New Organization
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-3">
        <div className="sm:col-span-2 md:col-span-1 xl:col-span-2 space-y-1">
          <Label htmlFor={fieldId("businessName")} className="text-xs text-muted-foreground">Business Name *</Label>
          <div className="relative">
            <Building2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              {...register(`${prefix}.businessName`)}
              id={fieldId("businessName")}
              placeholder="Business Name"
              disabled={disabled}
              className={cn(
                "h-10 pl-9 rounded-md border-border text-sm",
                errors?.[prefix]?.businessName && "border-destructive"
              )}
            />
          </div>
          {errors?.[prefix]?.businessName && (
            <p className="text-xs text-destructive">{errors[prefix].businessName.message}</p>
          )}
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("email")} className="text-xs text-muted-foreground">Email</Label>
          <div className="relative">
            <AtSign size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              {...register(`${prefix}.email`)}
              id={fieldId("email")}
              type="email"
              placeholder="email@example.com"
              disabled={disabled}
              aria-invalid={Boolean(errors?.[prefix]?.email)}
              className={cn(
                "h-10 pl-9 rounded-md border-border text-sm",
                errors?.[prefix]?.email && "border-destructive"
              )}
            />
          </div>
          {errors?.[prefix]?.email && (
            <p className="text-xs text-destructive">{errors[prefix].email.message}</p>
          )}
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("phone")} className="text-xs text-muted-foreground">Phone</Label>
          <div className="relative">
            <Phone size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              {...register(`${prefix}.phone`)}
              id={fieldId("phone")}
              placeholder="+1 (000) 000-0000"
              disabled={disabled}
              className="h-10 pl-9 rounded-md border-border text-sm"
            />
          </div>
        </div>

        <div className="sm:col-span-2 md:col-span-1 xl:col-span-2 space-y-1">
          <Label htmlFor={fieldId("address")} className="text-xs text-muted-foreground">Address</Label>
          <Controller
            name={`${prefix}.address`}
            control={control}
            render={({ field }) => (
              <AddressAutocompleteInput
                id={fieldId("address")}
                name={field.name}
                value={field.value || ""}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                placeholder="Street Address"
                disabled={disabled}
                className="h-10 rounded-md border-border text-sm"
                onSelectAddress={(details) => {
                  const provinceCode = getProvinceCode(details.state);
                  field.onChange(getSelectedInvoiceAddress(details, field.value));
                  setValue(`${prefix}.city`, details.city || "", { shouldDirty: true });
                  setValue(`${prefix}.province`, provinceCode, { shouldDirty: true });
                  setValue(`${prefix}.postalCode`, details.postalCode || "", { shouldDirty: true });
                  setValue(`${prefix}.country`, details.country || "Canada", { shouldDirty: true });
                  if (isBilledTo) {
                    setValue("clientProvince", provinceCode, { shouldDirty: true });
                  }
                }}
              />
            )}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("city")} className="text-xs text-muted-foreground">City</Label>
          <Input
            {...register(`${prefix}.city`)}
            id={fieldId("city")}
            placeholder="City"
            disabled={disabled}
            className="h-10 rounded-md border-border text-sm"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("province")} className="text-xs text-muted-foreground">Province</Label>
          <Controller
            name={`${prefix}.province`}
            control={control}
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(value) => {
                  field.onChange(value);
                  if (isBilledTo) {
                    setValue("clientProvince", value, { shouldDirty: true });
                  }
                }}
                disabled={disabled}
              >
                <SelectTrigger id={fieldId("province")} className="h-10 rounded-md border-border text-sm">
                  <SelectValue placeholder="Select Province" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {canadianProvinces.map((prov) => (
                    <SelectItem key={prov.code} value={prov.code} className="rounded-md">
                      {prov.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("postalCode")} className="text-xs text-muted-foreground">Postal Code</Label>
          <Input
            {...register(`${prefix}.postalCode`)}
            id={fieldId("postalCode")}
            placeholder="A1A 1A1"
            disabled={disabled}
            className="h-10 rounded-md border-border text-sm"
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={fieldId("gstNumber")} className="text-xs text-muted-foreground">GST/HST Number</Label>
          <Input
            {...register(`${prefix}.gstNumber`)}
            id={fieldId("gstNumber")}
            placeholder="123456789RT0001"
            disabled={disabled}
            className="h-10 rounded-md border-border text-sm"
          />
        </div>
      </div>
    </div>
  );
};

// ============================================
// LINE ITEM ROW COMPONENT
// ============================================

const LineItemRow = ({
  index,
  register,
  watch,
  setValue,
  remove,
  errors,
  taxRates,
  currency,
}: {
  index: number;
  register: any;
  watch: any;
  setValue: any;
  remove: () => void;
  errors: any;
  taxRates: { gst: number; pst: number; hst: number; taxType: string };
  currency: string;
}) => {
  const quantity = watch(`items.${index}.quantity`) || 0;
  const rate = watch(`items.${index}.rate`) || 0;
  const amount = roundMoney(toNumber(quantity) * toNumber(rate));

  // Per-line tax, rounded to cents (shown before any invoice-level discount).
  const gst = taxRates.hst > 0 ? 0 : roundMoney((amount * taxRates.gst) / 100);
  const pst = roundMoney((amount * taxRates.pst) / 100);
  const hst = roundMoney((amount * taxRates.hst) / 100);
  const total = roundMoney(amount + gst + pst + hst);
  const rowErrors = errors?.items?.[index];
  const lineNumber = index + 1;

  useEffect(() => {
    setValue(`items.${index}.amount`, amount);
    setValue(`items.${index}.gst`, gst);
    setValue(`items.${index}.pst`, pst);
    setValue(`items.${index}.hst`, hst);
    setValue(`items.${index}.total`, total);
  }, [quantity, rate, taxRates, setValue, index, amount, gst, pst, hst, total]);

  return (
    <motion.tr
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="group border-b border-border last:border-0 hover:bg-subtle/50"
    >
      {/* Line number */}
      <td className="py-3 px-2 w-8 text-center text-xs text-muted-foreground tabular-nums" aria-hidden="true">
        {lineNumber}
      </td>

      {/* Item Name */}
      <td className="py-3 px-2 min-w-[200px]">
        <div className="space-y-1">
          <div className="relative">
            <Input
              {...register(`items.${index}.name`)}
              placeholder="Item name"
              aria-label={`Line ${lineNumber} item name`}
              aria-invalid={Boolean(rowErrors?.name)}
              className={cn(
                "h-9 rounded-md border-border text-sm",
                rowErrors?.name && "border-destructive"
              )}
            />
          </div>
          {rowErrors?.name?.message ? <p className="text-xs text-destructive">{rowErrors.name.message}</p> : null}
          <Input
            {...register(`items.${index}.description`)}
            placeholder="Description (optional)"
            aria-label={`Line ${lineNumber} description`}
            className="h-8 rounded-md border-border text-xs text-muted-foreground"
          />
        </div>
      </td>

      {/* Quantity */}
      <td className="py-3 px-2 w-24">
        <Input
          type="number"
          {...register(`items.${index}.quantity`)}
          min={0}
          step="any"
          aria-label={`Line ${lineNumber} quantity`}
          aria-invalid={Boolean(rowErrors?.quantity)}
          className={cn("h-9 rounded-md border-border text-sm text-center", rowErrors?.quantity && "border-destructive")}
        />
        {rowErrors?.quantity?.message ? <p className="mt-1 text-xs text-destructive">{rowErrors.quantity.message}</p> : null}
      </td>

      {/* Rate */}
      <td className="py-3 px-2 w-32">
        <div className="relative">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
          <Input
            type="number"
            step="0.01"
            {...register(`items.${index}.rate`)}
            min={0}
            aria-label={`Line ${lineNumber} rate`}
            aria-invalid={Boolean(rowErrors?.rate)}
            className={cn("h-9 pl-7 rounded-md border-border text-sm", rowErrors?.rate && "border-destructive")}
          />
        </div>
        {rowErrors?.rate?.message ? <p className="mt-1 text-xs text-destructive">{rowErrors.rate.message}</p> : null}
      </td>

      {/* Amount */}
      <td className="py-3 px-2 w-28 text-right">
        <span className="text-sm font-medium text-foreground">{formatCurrency(amount, currency)}</span>
      </td>

      {/* Tax */}
      <td className="py-3 px-2 w-28 text-right">
        <span className="text-sm text-muted-foreground">
          {taxRates.hst > 0
            ? formatCurrency(hst, currency)
            : formatCurrency(gst + pst, currency)
          }
        </span>
      </td>

      {/* Total */}
      <td className="py-3 px-2 w-32 text-right">
        <span className="text-sm font-bold text-foreground">{formatCurrency(total, currency)}</span>
      </td>

      {/* Actions */}
      <td className="py-3 px-2 w-12">
        <Button type="button" variant="ghost" size="icon" onClick={remove} aria-label={`Remove line item ${index + 1}`} className="fin-icon-danger-hover">
          <TplIcon name="trash" size={15} />
        </Button>
      </td>
    </motion.tr>
  );
};

// ============================================
// LINE ITEMS TABLE COMPONENT
// ============================================

const LineItemsTable = ({
  control,
  register,
  watch,
  setValue,
  errors,
  taxRates,
  products,
  currency,
  invoiceTotal,
  hasDiscount,
}: {
  control: any;
  register: any;
  watch: any;
  setValue: any;
  errors: any;
  taxRates: { gst: number; pst: number; hst: number; taxType: string };
  products: Product[];
  currency: string;
  invoiceTotal: number;
  hasDiscount: boolean;
}) => {
  const { fields, append, remove } = useFieldArray({
    control,
    name: "items",
  });

  const handleAddItem = () => {
    append({
      id: crypto.randomUUID(),
      name: "",
      description: "",
      quantity: 1,
      rate: 0,
      taxType: taxRates.taxType,
      amount: 0,
      gst: 0,
      pst: 0,
      hst: 0,
      total: 0,
    });
  };

  const appendProduct = (product: Product) => {
    append({
      id: crypto.randomUUID(),
      name: product.name,
      description: product.description || "",
      quantity: 1,
      rate: product.rate,
      taxType: taxRates.taxType,
      amount: 0,
      gst: 0,
      pst: 0,
      hst: 0,
      total: 0,
    });
  };

  const QUICK_ADD_LIMIT = 5;
  const watchedItems: Array<{ total?: number }> = watch("items") || [];
  const lineTotalsSum = roundMoney(watchedItems.reduce((sum, row) => sum + toNumber(row?.total), 0));
  const showLineTotalsNote = watchedItems.length > 0 && (hasDiscount || Math.abs(lineTotalsSum - invoiceTotal) >= 0.01);

  return (
    <div className="space-y-4">
      {/* Quick Add Products */}
      <div className="flex items-center gap-2 flex-wrap">
        <span className="muted fin-label">Quick Add:</span>
        {products.slice(0, QUICK_ADD_LIMIT).map((product) => (
          <button
            key={product.id}
            type="button"
            onClick={() => appendProduct(product)}
            className="filter-chip fin-quick-add"
          >
            + {product.name}
          </button>
        ))}
        {products.length > QUICK_ADD_LIMIT ? (
          <Select
            value=""
            onValueChange={(value) => {
              const product = products.find((entry) => String(entry.id) === value);
              if (product) appendProduct(product);
            }}
          >
            <SelectTrigger className="h-8 w-auto min-w-[160px] rounded-md border-border text-xs" aria-label="Add another service">
              <SelectValue placeholder={`All services (${products.length})`} />
            </SelectTrigger>
            <SelectContent className="rounded-md max-h-60">
              {products.map((product) => (
                <SelectItem key={product.id} value={String(product.id)} className="rounded-md">
                  {product.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {products.length === 0 ? <span className="text-xs text-muted-foreground">No active Services yet. Add an item manually or create one in Services.</span> : null}
      </div>

      {/* Table */}
      <div className="table-wrap fin-items-table">
        <table className="table min-w-[760px]">
          <thead>
            <tr className="bg-subtle/80 border-b border-border">
              <th className="py-3 px-2 w-8 text-center text-xs font-semibold text-muted-foreground">#</th>
              <th className="py-3 px-2 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Item Description
              </th>
              <th className="py-3 px-2 text-center text-xs font-semibold text-muted-foreground uppercase tracking-wider w-24">
                Qty
              </th>
              <th className="py-3 px-2 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider w-32">
                Rate
              </th>
              <th className="py-3 px-2 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider w-28">
                Amount
              </th>
              <th className="py-3 px-2 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider w-28">
                {taxRates.hst > 0 ? "HST" : taxRates.pst > 0 ? "Tax" : "GST"}
              </th>
              <th className="py-3 px-2 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider w-32">
                Total
              </th>
              <th className="py-3 px-2 w-12"></th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence>
              {fields.map((field, index) => (
                <LineItemRow
                  key={field.id}
                  index={index}
                  register={register}
                  watch={watch}
                  setValue={setValue}
                  remove={() => remove(index)}
                  errors={errors}
                  taxRates={taxRates}
                  currency={currency}
                />
              ))}
            </AnimatePresence>
          </tbody>
        </table>

        {/* Add Item Button */}
        <div className="fin-add-row">
          <button type="button" onClick={handleAddItem} className="fin-add-line">
            <TplIcon name="plus" size={16} stroke={2.4} />
            <span>Add Line Item</span>
          </button>
        </div>
      </div>
      {showLineTotalsNote ? (
        <p className="text-xs text-muted-foreground">
          Line tax and totals are shown before the discount and rounded per line. The Invoice Summary total is the amount billed.
        </p>
      ) : null}
    </div>
  );
};

// ============================================
// INVOICE PREVIEW COMPONENT
// ============================================

const InvoicePreview = ({
  data,
  totals,
  taxRates,
  brandLogoUrl,
  brandName,
}: {
  data: InvoiceFormData;
  totals: { subtotal: number; gst: number; pst: number; hst: number; discount: number; total: number };
  taxRates: { gst: number; pst: number; hst: number; taxType: string };
  brandLogoUrl?: string | null;
  brandName?: string;
}) => {
  const previewBrandName = brandName?.trim() || data.billedBy.businessName || "Your Business";

  return (
    <div className="bg-card rounded-md shadow-card p-4 sm:p-8 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex justify-between items-start gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground">INVOICE</h1>
          <p className="text-muted-foreground mt-1 break-all">{data.invoiceNumber}</p>
        </div>
        <div className="text-right">
          <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-md border border-border bg-background text-foreground font-bold text-xl">
            {brandLogoUrl ? (
              <img
                src={brandLogoUrl}
                alt={`${previewBrandName} logo`}
                className="h-full w-full object-contain p-2"
              />
            ) : (
              getInitials(previewBrandName || "YB")
            )}
          </div>
        </div>
      </div>

      {/* Dates */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 p-4 bg-subtle rounded-md">
        <div>
          <p className="text-xs text-muted-foreground uppercase">Invoice Date</p>
          <p className="font-semibold text-foreground">{data.invoiceDate}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase">Due Date</p>
          <p className="font-semibold text-foreground">{data.dueDate}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase">Amount Due</p>
          <p className="font-bold text-primary text-lg">{formatCurrency(totals.total, data.currency)}</p>
        </div>
      </div>

      {/* Addresses */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 mb-8 break-words">
        <div>
          <p className="text-xs text-muted-foreground uppercase mb-2">From</p>
          <p className="font-semibold text-foreground">{data.billedBy.businessName}</p>
          {renderInvoiceAddressLines(data.billedBy)}
          <p className="text-sm text-muted-foreground">{data.billedBy.email}</p>
          {data.billedBy.gstNumber && (
            <p className="text-xs text-muted-foreground mt-1">GST/HST: {data.billedBy.gstNumber}</p>
          )}
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase mb-2">Bill To</p>
          <p className="font-semibold text-foreground">{data.billedTo.businessName}</p>
          {renderInvoiceAddressLines(data.billedTo)}
          <p className="text-sm text-muted-foreground">{data.billedTo.email}</p>
          {data.billedTo.gstNumber && (
            <p className="text-xs text-muted-foreground mt-1">GST/HST: {data.billedTo.gstNumber}</p>
          )}
        </div>
      </div>

      {/* Items Table */}
      <div className="overflow-x-auto mb-8">
      <table className="w-full">
        <thead>
          <tr className="border-b-2 border-primary">
            <th className="py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Description</th>
            <th className="py-3 text-center text-xs font-semibold text-muted-foreground uppercase w-16">Qty</th>
            <th className="py-3 text-right text-xs font-semibold text-muted-foreground uppercase w-24">Rate</th>
            <th className="py-3 text-right text-xs font-semibold text-muted-foreground uppercase w-28">Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item, index) => (
            <tr key={index} className="border-b border-border">
              <td className="py-3">
                <p className="font-medium text-foreground">{item.name}</p>
                {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
              </td>
              <td className="py-3 text-center text-muted-foreground">{item.quantity}</td>
              <td className="py-3 text-right text-muted-foreground">{formatCurrency(toNumber(item.rate), data.currency)}</td>
              <td className="py-3 text-right font-medium text-foreground">{formatCurrency(roundMoney(toNumber(item.quantity) * toNumber(item.rate)), data.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {/* Totals */}
      <div className="flex justify-end">
        <div className="w-full sm:w-72 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="text-foreground">{formatCurrency(totals.subtotal, data.currency)}</span>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-sm text-destructive">
              <span>Discount</span>
              <span>-{formatCurrency(totals.discount, data.currency)}</span>
            </div>
          )}
          {taxRates.hst > 0 ? (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">HST ({taxRates.hst}%)</span>
              <span className="text-foreground">{formatCurrency(totals.hst, data.currency)}</span>
            </div>
          ) : (
            <>
              {taxRates.gst > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">GST ({taxRates.gst}%)</span>
                  <span className="text-foreground">{formatCurrency(totals.gst, data.currency)}</span>
                </div>
              )}
              {taxRates.pst > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    {data.clientProvince === "QC" ? "QST" : "PST"} ({taxRates.pst}%)
                  </span>
                  <span className="text-foreground">{formatCurrency(totals.pst, data.currency)}</span>
                </div>
              )}
            </>
          )}
          <div className="flex justify-between pt-2 border-t border-border">
            <span className="font-bold text-foreground">Total ({data.currency})</span>
            <span className="font-bold text-xl text-primary">{formatCurrency(totals.total, data.currency)}</span>
          </div>
        </div>
      </div>

      {/* Total in Words */}
      <div className="mt-6 p-4 bg-subtle rounded-md">
        <p className="text-xs text-muted-foreground uppercase mb-1">Amount in Words</p>
        <p className="text-sm text-foreground italic">{numberToWords(totals.total, data.currency)}</p>
      </div>

      {/* Notes & Payment Instructions */}
      {(data.notes || data.terms) && (
        <div className="mt-6 space-y-4">
          {data.notes && (
            <div>
              <p className="text-xs text-muted-foreground uppercase mb-1">Notes</p>
              <p className="whitespace-pre-line text-sm text-muted-foreground">{data.notes}</p>
            </div>
          )}
          {data.terms && (
            <div className="rounded-md border border-border bg-background p-4">
              <p className="text-xs text-muted-foreground uppercase mb-2">Payment Instructions / Terms</p>
              <p className="whitespace-pre-line text-sm leading-6 text-muted-foreground">{data.terms}</p>
            </div>
          )}
        </div>
      )}

      {/* Footer */}
      <div className="mt-8 pt-6 border-t border-border text-center">
        <p className="text-sm text-muted-foreground">Thank you for your business!</p>
      </div>
    </div>
  );
};

/** Subscribes to every form field so the preview updates as the user types. */
const LiveInvoicePreview = ({
  control,
  ...props
}: Omit<React.ComponentProps<typeof InvoicePreview>, "data" | "brandName"> & {
  control: any;
  brandName?: string;
}) => {
  const data = useWatch({ control }) as InvoiceFormData;
  return (
    <InvoicePreview
      {...props}
      data={{ ...data, items: data.items || [], billedBy: data.billedBy, billedTo: data.billedTo }}
      brandName={props.brandName || data.billedBy?.businessName}
    />
  );
};

// ============================================
// MAIN COMPONENT
// ============================================

const CreateInvoicePage = () => {
  const navigate = useNavigate();
  const { id: routeInvoiceId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const { branding: workspaceBranding } = useWorkspaceBranding();
  const linkedProjectId = searchParams.get("dealId") || searchParams.get("projectId");
  const linkedLeadId = searchParams.get("leadId");
  const linkedContactId = searchParams.get("contactId");
  const linkedQuoteId = searchParams.get("quoteId") || searchParams.get("proposalId");
  const linkedContractId = searchParams.get("contractId");
  const preselectClientId = searchParams.get("clientId");
  const requestedInvoiceId = searchParams.get("invoiceId") || routeInvoiceId;
  const isProjectReviewMode = Boolean(linkedProjectId && requestedInvoiceId);
  const isEditMode = Boolean(requestedInvoiceId) && !isProjectReviewMode;
  /** "Open as draft to review" duplicate (UX-399): prefilled from this invoice, nothing is saved until the user saves. */
  const duplicateSourceId = !requestedInvoiceId && !linkedProjectId ? searchParams.get("duplicateOf") : null;
  const pageTitle = isProjectReviewMode
    ? "Review Deal Invoice"
    : isEditMode
      ? "Edit Invoice"
      : duplicateSourceId
        ? "Duplicate Invoice"
        : linkedProjectId ? "Create Deal Invoice" : "Create Invoice";
  const canUpdateInvoices = useCanPerformAction("invoices", "update");
  const invoiceContextKey = JSON.stringify([linkedProjectId, linkedLeadId, linkedContactId, linkedQuoteId, linkedContractId, requestedInvoiceId, duplicateSourceId]);

  // State
  const [user, setUser] = useState<AppUser | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingLinkedInvoice, setIsLoadingLinkedInvoice] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [activeTab, setActiveTab] = useState("details");
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [linkedProjectName, setLinkedProjectName] = useState("");
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string | null>(null);
  const [duplicateSourceNumber, setDuplicateSourceNumber] = useState("");
  const [autoSaveState, setAutoSaveState] = useState<AutoSaveState>("idle");
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<Date | null>(null);
  const [autoSaveError, setAutoSaveError] = useState("");
  const autoSaveStateRef = React.useRef<AutoSaveState>("idle");
  autoSaveStateRef.current = autoSaveState;
  const [hasCompletedSave, setHasCompletedSave] = useState(false);
  /** Autosave only after the user has edited a field themselves (not on programmatic prefills). */
  const userEditedRef = React.useRef(false);
  const preselectedClientRef = React.useRef<string | null>(null);
  const selectedClientIdRef = React.useRef<string | null>(null);
  const autoSaveTimerRef = React.useRef<number | null>(null);
  const autoSaveInFlightRef = React.useRef(false);
  const autoSavePromiseRef = React.useRef<Promise<void> | null>(null);
  const isSavingRef = React.useRef(false);
  const hasCompletedSaveRef = React.useRef(false);
  const lastAutoSaveSignatureRef = React.useRef("");
  const linkedInvoiceIdRef = React.useRef<string | null>(null);
  const loadedInvoiceIdRef = React.useRef<string | null>(null);
  const createdDraftRef = React.useRef<{ id: string; contextKey: string } | null>(null);
  const invoiceContextKeyRef = React.useRef(invoiceContextKey);
  invoiceContextKeyRef.current = invoiceContextKey;
  const isHydratingInvoiceRef = React.useRef(false);

  // Form
  const methods = useForm<InvoiceFormData>({
    resolver: zodResolver(invoiceSchema),
    defaultValues: {
      invoiceNumber: generateInvoiceNumber(),
      invoiceDate: todayLocalDate(),
      dueDate: calculateDueDate(todayLocalDate(), 30),
      paymentTerms: "net_30",
      currency: "CAD",
      clientProvince: "ON",
      gstEnabled: false,
      gstRate: 0,
      pstEnabled: false,
      pstRate: 0,
      hstEnabled: true,
      hstRate: 13,
      billedBy: {
        businessName: "",
        email: "",
        phone: "",
        address: "",
        city: "",
        province: "ON",
        postalCode: "",
        country: "Canada",
        gstNumber: "",
      },
      billedTo: {
        businessName: "",
        email: "",
        phone: "",
        address: "",
        city: "",
        province: "ON",
        postalCode: "",
        country: "Canada",
        gstNumber: "",
      },
      items: [
        {
          id: crypto.randomUUID(),
          name: "",
          description: "",
          quantity: 1,
          rate: 0,
          taxType: "HST",
          amount: 0,
          gst: 0,
          pst: 0,
          hst: 0,
          total: 0,
        },
      ],
      notes: "",
      terms: DEFAULT_INVOICE_TERMS,
      discount: 0,
      discountType: "fixed",
      sendReminder: true,
      isRecurring: false,
      recurringFrequency: "monthly",
    },
  });

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    getValues,
    reset,
    setError,
    clearErrors,
    formState: { errors, isDirty },
  } = methods;

  // A new invoice that autosave already stored as a DRAFT stays in the invoice list when the user
  // leaves; say so instead of implying everything is discarded (UX-419).
  const autoSavedDraftTime = !requestedInvoiceId && linkedInvoiceId && lastAutoSavedAt
    ? lastAutoSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;
  const { navigate: guardedNavigate, confirmLeave } = useUnsavedChangesGuard(isDirty && !hasCompletedSave, {
    message: autoSavedDraftTime
      ? `A draft of this invoice was autosaved at ${autoSavedDraftTime} and stays in your invoice list. Changes made after that are not saved. Leave this page?`
      : "You have unsaved changes to this invoice. Leave without saving and discard them?",
    ...(autoSavedDraftTime ? { title: "Leave this invoice?", confirmLabel: "Leave page" } : {}),
  });
  const backTarget = linkedProjectId ? `/deals?dealId=${encodeURIComponent(linkedProjectId)}` : "/invoice";
  const leavePage = async () => {
    if (isDirty && !hasCompletedSave && !(await confirmLeave())) return;
    void guardedNavigate(backTarget);
  };

  const clientProvince = watch("clientProvince");
  const paymentTerms = watch("paymentTerms");
  const invoiceDate = watch("invoiceDate");
  const items = useWatch({ control, name: "items" });
  const discount = useWatch({ control, name: "discount" }) || 0;
  const discountType = useWatch({ control, name: "discountType" });
  const gstEnabled = useWatch({ control, name: "gstEnabled" });
  const gstRate = useWatch({ control, name: "gstRate" });
  const pstEnabled = useWatch({ control, name: "pstEnabled" });
  const pstRate = useWatch({ control, name: "pstRate" });
  const hstEnabled = useWatch({ control, name: "hstEnabled" });
  const hstRate = useWatch({ control, name: "hstRate" });
  const watchedCurrency = useWatch({ control, name: "currency" }) || "CAD";
  const watchedInvoiceNumber = useWatch({ control, name: "invoiceNumber" });
  // A "number already used" error from the server goes away once the number is changed.
  const invoiceNumberServerError = errors.invoiceNumber?.type === "server";
  React.useEffect(() => {
    if (invoiceNumberServerError) clearErrors("invoiceNumber");
    // only when the number itself changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedInvoiceNumber]);

  // Get tax rates for selected province
  const taxRates = useMemo(() => {
    const resolvedGst = gstEnabled ? toNumber(gstRate) : 0;
    const resolvedPst = pstEnabled ? toNumber(pstRate) : 0;
    const resolvedHst = hstEnabled ? toNumber(hstRate) : 0;
    return {
      gst: resolvedHst > 0 ? 0 : resolvedGst,
      pst: resolvedHst > 0 ? 0 : resolvedPst,
      hst: resolvedHst,
      taxType: getTaxTypeLabel(
        {
          gst: resolvedHst > 0 ? 0 : resolvedGst,
          pst: resolvedHst > 0 ? 0 : resolvedPst,
          hst: resolvedHst,
        },
        clientProvince,
      ),
    };
  }, [clientProvince, gstEnabled, gstRate, hstEnabled, hstRate, pstEnabled, pstRate]);

  // Calculate totals
  const totals = useMemo(() => {
    const lineAmounts = (items || []).map((item) => toNumber(item?.quantity) * toNumber(item?.rate));
    return calculateInvoiceTotals(lineAmounts, toNumber(discount), discountType, taxRates);
  }, [items, discount, discountType, taxRates]);

  // Effects
  useEffect(() => {
    linkedInvoiceIdRef.current = null;
    loadedInvoiceIdRef.current = null;
    createdDraftRef.current = null;
    lastAutoSaveSignatureRef.current = "";
    hasCompletedSaveRef.current = false;
    setLinkedInvoiceId(null);
  }, [invoiceContextKey]);

  useEffect(() => {
    let cancelled = false;

    getCompanyProfile()
      .then((profile) => {
        if (!cancelled) {
          setCompanyProfile(profile);
        }
      })
      .catch((error) => {
        console.error("Failed to load company profile:", error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Duplicates load the creation defaults together with the source invoice (below).
    if (requestedInvoiceId || duplicateSourceId) return;
    let cancelled = false;
    const initialNumber = getValues("invoiceNumber");
    const initialDueDate = getValues("dueDate");

    getInvoiceCreationDefaults()
      .then((defaults) => {
        if (cancelled || isHydratingInvoiceRef.current) return;
        if (getValues("invoiceNumber") === initialNumber) {
          setValue("invoiceNumber", defaults.nextInvoiceNumber || generateInvoiceNumber(defaults.invoicePrefix || "INV-"));
        }
        if (getValues("dueDate") === initialDueDate) {
          const days = defaults.paymentTermsDays;
          const option = paymentTermsOptions.find((term) => term.days === days);
          setValue("paymentTerms", option?.value || "custom");
          setValue("dueDate", calculateDueDate(getValues("invoiceDate"), days));
        }
        if (defaults.terms && getValues("terms") === DEFAULT_INVOICE_TERMS) {
          setValue("terms", defaults.terms);
        }
        if (getValues("currency") === "CAD" && defaults.currency === "USD") {
          setValue("currency", "USD");
        }
      })
      .catch(() => {
        if (!cancelled) toast({
          title: "Invoice defaults unavailable",
          description: "Review the invoice number and due date before saving.",
          variant: "destructive",
        });
      });

    return () => { cancelled = true; };
  }, [duplicateSourceId, getValues, requestedInvoiceId, setValue, toast]);

  useEffect(() => {
    if (!companyProfile || isEditMode || duplicateSourceId) {
      return;
    }

    const parsedAddress = parseCompanyAddress([
      companyProfile.address,
      companyProfile.city,
      companyProfile.province,
      companyProfile.postalCode,
      companyProfile.country,
    ].filter(Boolean).join(", "));
    const currentValues = getValues("billedBy");

    setValue("billedBy.businessName", companyProfile.companyName || currentValues.businessName || "");
    setValue("billedBy.email", companyProfile.email || currentValues.email || "");
    setValue("billedBy.phone", companyProfile.phone || currentValues.phone || "");
    setValue("billedBy.address", parsedAddress.address || currentValues.address || "");
    setValue("billedBy.city", companyProfile.city || parsedAddress.city || currentValues.city || "");
    setValue("billedBy.province", getProvinceCode(companyProfile.province || parsedAddress.province || currentValues.province));
    setValue("billedBy.postalCode", companyProfile.postalCode || parsedAddress.postalCode || currentValues.postalCode || "");
    setValue("billedBy.country", companyProfile.country || parsedAddress.country || currentValues.country || "Canada");
    setValue("billedBy.gstNumber", companyProfile.taxId || currentValues.gstNumber || "");

    const tenantInvoiceFooter = String(companyProfile.invoiceDefaultFooter || "").trim();
    const currentTerms = String(getValues("terms") || "").trim();
    if (tenantInvoiceFooter && (!currentTerms || currentTerms === DEFAULT_INVOICE_TERMS)) {
      setValue("terms", tenantInvoiceFooter);
    }
  }, [companyProfile, duplicateSourceId, getValues, isEditMode, setValue]);

  useEffect(() => {
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        const parsed = JSON.parse(storedUser);
        setUser(parsed);
        // Legacy fallback for older workspaces without company profile data yet.
        if (parsed.businessName && !companyProfile && !isEditMode && !duplicateSourceId) {
          setValue("billedBy.businessName", parsed.businessName);
          setValue("billedBy.email", parsed.email || "");
          setValue("billedBy.phone", parsed.phone || "");
          setValue("billedBy.address", parsed.address || "");
          setValue("billedBy.city", parsed.city || "");
          setValue("billedBy.province", parsed.province || "ON");
          setValue("billedBy.postalCode", parsed.postalCode || "");
          setValue("billedBy.gstNumber", parsed.gstNumber || "");
        }
      } catch (e) {
        console.error("Failed to parse user data");
      }
    }
  }, [companyProfile, duplicateSourceId, isEditMode, setValue]);

  useEffect(() => {
    if (!linkedProjectId) return;

    let cancelled = false;
    setIsLoadingLinkedInvoice(true);

    getProjectById(linkedProjectId)
      .then((project) => {
        if (cancelled) return;

        const invoice = requestedInvoiceId ? getProjectInvoice(project, requestedInvoiceId) : null;
        if (requestedInvoiceId && !invoice) {
          throw new Error("Requested invoice does not belong to this deal");
        }
        const provinceCode = getProvinceCode(project.client?.province || project.territory);
        const provinceTax = canadianProvinces.find((entry) => entry.code === provinceCode) || canadianProvinces.find((entry) => entry.code === "ON")!;
        const invoiceDateValue = invoice ? toDateInputValue(invoice.issueDate) : todayLocalDate();
        const dueDateValue = invoice ? toDateInputValue(invoice.dueDate) : calculateDueDate(invoiceDateValue, 30);
        const reviewItems = mapInvoiceItemsToFormItems(
          Array.isArray(invoice?.items) ? (invoice.items as Array<Record<string, unknown>>) : [],
          { gst: provinceTax.gst, pst: provinceTax.pst, hst: provinceTax.hst },
        );

        selectedClientIdRef.current = readText(project.client?.id) || null;
        setLinkedProjectName(readText(project.name) || "Linked Deal");
        if (requestedInvoiceId) {
          linkedInvoiceIdRef.current = requestedInvoiceId;
          loadedInvoiceIdRef.current = requestedInvoiceId;
          setLinkedInvoiceId(requestedInvoiceId);
        }

        const currentValues = getValues();
        isHydratingInvoiceRef.current = true;
        reset({
          ...currentValues,
          invoiceNumber: readText(invoice?.invoiceNumber) || currentValues.invoiceNumber,
          invoiceDate: invoiceDateValue,
          dueDate: dueDateValue,
          paymentTerms: inferPaymentTerms(invoiceDateValue, dueDateValue),
          currency:
            readText(invoice?.currency) ||
            readText(project.currency) ||
            readText(project.quote?.currency) ||
            currentValues.currency,
          clientProvince: provinceCode,
          billedBy: {
            ...currentValues.billedBy,
            province: getProvinceCode(currentValues.billedBy.province),
          },
          billedTo: {
            businessName: readText(project.client?.clientName) || currentValues.billedTo.businessName,
            email: readText(project.client?.primaryEmail) || currentValues.billedTo.email,
            phone: readText(project.client?.primaryPhone) || currentValues.billedTo.phone,
            address: readText(project.client?.streetAddress) || readText(project.location) || currentValues.billedTo.address,
            city: readText(project.client?.city) || currentValues.billedTo.city,
            province: provinceCode,
            postalCode: readText(project.client?.postalCode) || currentValues.billedTo.postalCode,
            country: readText(project.client?.country) || currentValues.billedTo.country,
            gstNumber: readText(project.client?.gstHstNumber) || currentValues.billedTo.gstNumber,
          },
          items: reviewItems.length > 0 ? reviewItems : currentValues.items,
          notes: readText(invoice?.notes) || readText(project.description) || currentValues.notes || "",
          terms: readText(invoice?.terms) || readText(project.quote?.terms) || currentValues.terms || "",
          discount: toNumber(invoice?.discountAmount),
          discountType: "fixed",
          ...readInvoiceScheduleSettings(invoice, currentValues),
        });
        window.setTimeout(() => {
          isHydratingInvoiceRef.current = false;
        }, 0);
      })
      .catch((error) => {
        console.error("Failed to load linked project invoice:", error);
        if (!cancelled) {
          toast({
            title: requestedInvoiceId ? "Invoice review unavailable" : "Linked deal unavailable",
            description: requestedInvoiceId
              ? "The requested invoice was not found on this deal."
              : "The linked deal could not be loaded right now.",
            variant: "destructive",
          });
          if (requestedInvoiceId) navigate(`/deals?dealId=${encodeURIComponent(linkedProjectId)}`);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingLinkedInvoice(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [getValues, linkedProjectId, navigate, requestedInvoiceId, reset, toast]);

  useEffect(() => {
    if (!requestedInvoiceId || linkedProjectId) return;

    let cancelled = false;
    setIsLoadingLinkedInvoice(true);

    getInvoiceById(requestedInvoiceId)
      .then((invoice: any) => {
        if (cancelled) return;
        if (readText(invoice?.id) !== requestedInvoiceId) {
          throw new Error("Requested invoice did not match the loaded invoice");
        }

        const { values, clientId } = mapInvoiceToFormValues(invoice, getValues());
        selectedClientIdRef.current = clientId;
        linkedInvoiceIdRef.current = requestedInvoiceId;
        loadedInvoiceIdRef.current = requestedInvoiceId;
        setLinkedInvoiceId(requestedInvoiceId);

        isHydratingInvoiceRef.current = true;
        reset(values);
        window.setTimeout(() => {
          isHydratingInvoiceRef.current = false;
        }, 0);
      })
      .catch((error) => {
        console.error("Failed to load invoice:", error);
        if (!cancelled) {
          toast({
            title: "Invoice unavailable",
            description: "The invoice could not be loaded right now.",
            variant: "destructive",
          });
          navigate("/invoice");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingLinkedInvoice(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [getValues, linkedProjectId, navigate, requestedInvoiceId, reset, toast]);

  useEffect(() => {
    if (!duplicateSourceId) return;

    let cancelled = false;
    setIsLoadingLinkedInvoice(true);

    Promise.all([getInvoiceById(duplicateSourceId), getInvoiceCreationDefaults().catch(() => null)])
      .then(([invoice, defaults]) => {
        if (cancelled) return;
        if (readText(invoice?.id) !== duplicateSourceId) {
          throw new Error("Requested invoice did not match the loaded invoice");
        }
        const { values, clientId } = mapInvoiceToFormValues(invoice, getValues());
        // Same rules as "Save copy now" (buildDuplicateInvoicePayload): dated today, the source's
        // payment window, the tenant's next number, its reminder setting, and no recurrence.
        const sourceIssued = new Date(`${values.invoiceDate}T00:00:00`).getTime();
        const sourceDue = new Date(`${values.dueDate}T00:00:00`).getTime();
        const termDays = Number.isFinite(sourceDue - sourceIssued) && sourceDue > sourceIssued
          ? Math.round((sourceDue - sourceIssued) / 86400000)
          : 30;
        const invoiceDateValue = todayLocalDate();
        const dueDateValue = calculateDueDate(invoiceDateValue, termDays);

        selectedClientIdRef.current = clientId;
        setDuplicateSourceNumber(readText(invoice?.invoiceNumber));
        isHydratingInvoiceRef.current = true;
        reset({
          ...values,
          invoiceNumber: defaults?.nextInvoiceNumber || generateInvoiceNumber(defaults?.invoicePrefix || "INV-"),
          invoiceDate: invoiceDateValue,
          dueDate: dueDateValue,
          paymentTerms: inferPaymentTerms(invoiceDateValue, dueDateValue),
          isRecurring: false,
        });
        window.setTimeout(() => {
          isHydratingInvoiceRef.current = false;
        }, 0);
      })
      .catch((error) => {
        console.error("Failed to load invoice to duplicate:", error);
        if (!cancelled) {
          toast({
            title: "Invoice unavailable",
            description: "The invoice to duplicate could not be loaded right now.",
            variant: "destructive",
          });
          navigate("/invoice");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLinkedInvoice(false);
      });

    return () => {
      cancelled = true;
    };
  }, [duplicateSourceId, getValues, navigate, reset, toast]);

  useEffect(() => {
    if (!linkedLeadId || isEditMode || linkedProjectId) return;

    let cancelled = false;
    setIsLoadingLinkedInvoice(true);

    getLeadById(linkedLeadId)
      .then((lead: LeadEntity) => {
        if (cancelled) return;

        const currentValues = getValues();
        const firstName = readText(lead.firstName);
        const lastName = readText(lead.lastName);
        const personName = [firstName, lastName].filter(Boolean).join(" ");
        const organizationName = readText(lead.companyName)
          || readText(lead.organization)
          || readText(lead.company)
          || readText(lead.clientName)
          || personName
          || currentValues.billedTo.businessName;
        const provinceCode = getProvinceCode(lead.province || lead.state || currentValues.billedTo.province);
        const convertedClientId = readText(lead.convertedToClientId || lead.clientId || lead.organizationId);

        if (convertedClientId) {
          selectedClientIdRef.current = convertedClientId;
        }

        reset({
          ...currentValues,
          billedTo: {
            businessName: organizationName,
            email: readText(lead.email) || currentValues.billedTo.email,
            phone: readText(lead.phone || lead.mobileNo || lead.mobilePhone) || currentValues.billedTo.phone,
            address: readText(lead.streetAddress || lead.address || lead.location) || currentValues.billedTo.address,
            city: readText(lead.city) || currentValues.billedTo.city,
            province: provinceCode,
            postalCode: readText(lead.postalCode || lead.zip) || currentValues.billedTo.postalCode,
            country: readText(lead.country) || currentValues.billedTo.country,
            gstNumber: currentValues.billedTo.gstNumber,
          },
          clientProvince: provinceCode,
          notes: currentValues.notes || (personName ? `Lead contact: ${personName}` : ""),
        });
      })
      .catch((error) => {
        console.error("Failed to load linked lead:", error);
        if (!cancelled) {
          toast({
            title: "Lead unavailable",
            description: "The linked lead could not be loaded right now.",
            variant: "destructive",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLinkedInvoice(false);
      });

    return () => {
      cancelled = true;
    };
  }, [getValues, isEditMode, linkedLeadId, linkedProjectId, reset, toast]);

  // Fetch real organizations from API
  useEffect(() => {
    const fetchClients = async () => {
      try {
        const data = await getAllClients();
        const mapped: Client[] = (data || []).map((c: any) => {
          const parsedAddress = parseCompanyAddress(c.streetAddress || c.address || "");
          const province = getProvinceCode(c.province || parsedAddress.province);

          return {
            id: c.id || c.Id || 0,
            businessName: c.clientName || c.ClientName || c.companyName || c.name || "",
            email: c.primaryEmail || c.contactEmail || c.email || "",
            phone: c.primaryPhone || c.contactNo || c.phone || "",
            address: parsedAddress.address || readText(c.streetAddress || c.address),
            city: readText(c.city) || parsedAddress.city,
            province,
            postalCode: readText(c.postalCode) || parsedAddress.postalCode,
            country: readText(c.country) || parsedAddress.country || "Canada",
            gstNumber: c.gstHstNumber || "",
          };
        });
        setClients(mapped);
      } catch (err) {
        console.error("Failed to load organizations:", err);
      }
    };
    fetchClients();
  }, []);

  useEffect(() => {
    let cancelled = false;

    getServices({ limit: "100" })
      .then((services) => {
        if (cancelled) return;
        setProducts(
          services
            .filter((service) => service.isActive)
            .map((service) => ({
              id: service.id,
              name: service.name,
              description: service.description,
              rate: Number(service.basePrice || 0),
              unit: service.durationMinutes ? "service" : "item",
              taxable: true,
            })),
        );
      })
      .catch((error) => {
        console.error("Failed to load invoice services:", error);
        if (!cancelled) setProducts([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Update due date when payment terms change
  useEffect(() => {
    const term = paymentTermsOptions.find((t) => t.value === paymentTerms);
    if (term && term.days !== null && invoiceDate) {
      setValue("dueDate", calculateDueDate(invoiceDate, term.days));
    }
  }, [paymentTerms, invoiceDate, setValue]);

  useEffect(() => {
    if (isHydratingInvoiceRef.current) return;
    const province = canadianProvinces.find((p) => p.code === clientProvince);
    if (!province) return;

    setValue("gstEnabled", province.gst > 0);
    setValue("gstRate", province.gst || 0);
    setValue("pstEnabled", province.pst > 0);
    setValue("pstRate", province.pst || 0);
    setValue("hstEnabled", province.hst > 0);
    setValue("hstRate", province.hst || 0);
  }, [clientProvince, setValue]);

  // Handlers
  const handleSelectClient = (client: Client) => {
    const parsedAddress = parseCompanyAddress(client.address);
    const provinceCode = getProvinceCode(client.province || parsedAddress.province);

    selectedClientIdRef.current = String(client.id);
    setValue("billedTo.businessName", client.businessName);
    setValue("billedTo.email", client.email);
    setValue("billedTo.phone", client.phone);
    setValue("billedTo.address", parsedAddress.address || client.address);
    setValue("billedTo.city", client.city || parsedAddress.city);
    setValue("billedTo.province", provinceCode);
    setValue("billedTo.postalCode", client.postalCode || parsedAddress.postalCode);
    setValue("billedTo.country", client.country || parsedAddress.country || "Canada");
    setValue("billedTo.gstNumber", client.gstNumber || "");
    setValue("clientProvince", provinceCode);
  };

  // ?clientId=<id> (e.g. "Create Invoice" from an organization page): preselect it on a new invoice.
  useEffect(() => {
    if (!preselectClientId || requestedInvoiceId || linkedProjectId) return;
    if (preselectedClientRef.current === preselectClientId) return;
    const client = clients.find((entry) => String(entry.id) === preselectClientId);
    if (!client) return;
    preselectedClientRef.current = preselectClientId;
    handleSelectClient(client);
    // handleSelectClient only uses stable form setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, linkedProjectId, preselectClientId, requestedInvoiceId]);

  // "New Organization": start a blank Billed To block. persistInvoice() creates the organization
  // through the clients API on save when no existing organization matches the entered details.
  const handleNewOrganization = () => {
    selectedClientIdRef.current = null;
    setValue("billedTo.businessName", "");
    setValue("billedTo.email", "");
    setValue("billedTo.phone", "");
    setValue("billedTo.address", "");
    setValue("billedTo.city", "");
    setValue("billedTo.postalCode", "");
    setValue("billedTo.gstNumber", "");
    setValue("billedTo.country", "Canada");
    toast({
      title: "New organization",
      description: "Enter the organization's details below. It will be created when you save the invoice.",
    });
  };

  const describeSaveError = (error: unknown, fallback: string) => {
    const body = (error as { response?: { data?: { message?: unknown; code?: unknown } } })?.response?.data;
    // A taken invoice number comes back as the generic Prisma duplicate message; say it in words
    // and mark the Invoice Number field (NEW-042).
    if (body?.code === "DUPLICATE_ENTRY" && typeof body.message === "string" && body.message.includes("invoiceNumber")) {
      const message = `Invoice number ${getValues("invoiceNumber") || ""} is already used. Pick a different number.`.replace("  ", " ");
      setError("invoiceNumber", { type: "server", message });
      return message;
    }
    const apiMessage = body?.message;
    if (typeof apiMessage === "string" && apiMessage.trim()) return apiMessage;
    if (error instanceof Error && (error.message.includes("permission") || error.message.includes("not available for editing") || error.message.includes("editable draft") || error.message.includes("Organization could not"))) {
      return error.message;
    }
    return fallback;
  };

  const buildInvoicePayload = (data: InvoiceFormData, clientId: string) => {
    // Backend stores a single invoice-level taxRate (Decimal(5,2)) and applies it after the discount.
    const effectiveTaxRate = totals.effectiveRate;
    const appliedTaxRates = [
      ...(taxRates.gst > 0 ? [{ name: "GST", rate: taxRates.gst }] : []),
      ...(taxRates.pst > 0 ? [{ name: data.clientProvince === "QC" ? "QST" : "PST", rate: taxRates.pst }] : []),
      ...(taxRates.hst > 0 ? [{ name: "HST", rate: taxRates.hst }] : []),
    ];
    return {
      invoiceNumber: data.invoiceNumber,
      invoiceDate: new Date(data.invoiceDate).toISOString(),
      dueDate: new Date(data.dueDate).toISOString(),
      currency: CurrencySchema.parse(data.currency),
      taxProvince: data.clientProvince,
      taxRate: effectiveTaxRate,
      taxRates: appliedTaxRates,
      discountAmount: totals.discount,
      paymentTerms: inferPaymentTerms(data.invoiceDate, data.dueDate),
      businessName: data.billedBy.businessName,
      businessEmail: data.billedBy.email || null,
      businessPhone: data.billedBy.phone || null,
      businessAddress: {
        address: data.billedBy.address || null,
        city: data.billedBy.city || null,
        province: data.billedBy.province || null,
        postalCode: data.billedBy.postalCode || null,
        country: data.billedBy.country || null,
      },
      businessGstHstNumber: data.billedBy.gstNumber || null,
      clientId,
      contactId: linkedContactId || undefined,
      quoteId: linkedQuoteId || undefined,
      projectId: linkedProjectId || undefined,
      contractId: linkedContractId || undefined,
      clientBusinessName: data.billedTo.businessName || null,
      clientEmail: data.billedTo.email || null,
      clientPhone: data.billedTo.phone || null,
      clientAddress: {
        address: data.billedTo.address || null,
        city: data.billedTo.city || null,
        province: data.billedTo.province || null,
        postalCode: data.billedTo.postalCode || null,
        country: data.billedTo.country || null,
      },
      clientGstHstNumber: data.billedTo.gstNumber || null,
      items: data.items.map((item) => ({
        itemName: item.name,
        description: item.description || null,
        details: item.description || null,
        quantity: item.quantity,
        rate: item.rate,
        taxApplied: (item.gst || 0) > 0 || (item.pst || 0) > 0 || (item.hst || 0) > 0,
        lineTotal: roundMoney(toNumber(item.quantity) * toNumber(item.rate)),
      })),
      notes: data.notes || null,
      terms: data.terms || null,
      // The deal-review screen hides these controls, so it leaves the saved settings untouched.
      ...(isProjectReviewMode
        ? {}
        : {
            sendReminder: data.sendReminder ?? true,
            isRecurring: data.isRecurring === true,
            recurringFrequency: data.isRecurring ? toRecurringFrequency(data.recurringFrequency) : null,
          }),
    };
  };

  const resolveUpdateTarget = () => {
    const currentId = linkedInvoiceIdRef.current;
    if (requestedInvoiceId) {
      if (!canUpdateInvoices || loadedInvoiceIdRef.current !== requestedInvoiceId || currentId !== requestedInvoiceId) {
        throw new Error("This invoice is not available for editing.");
      }
      return { id: requestedInvoiceId, createdDraft: false };
    }

    if (!currentId) return null;
    const draft = createdDraftRef.current;
    if (!canUpdateInvoices || !draft || draft.id !== currentId || draft.contextKey !== invoiceContextKey) {
      throw new Error("This draft is not available for editing.");
    }
    return { id: currentId, createdDraft: true };
  };

  const rememberCreatedDraft = (invoice: Awaited<ReturnType<typeof createInvoice>>) => {
    const id = readText(invoice?.id);
    if (invoiceContextKeyRef.current !== invoiceContextKey || !id) {
      throw new Error("The new invoice could not be confirmed as an editable draft.");
    }
    linkedInvoiceIdRef.current = id;
    setLinkedInvoiceId(id);
    if (readText(invoice?.status).toUpperCase() !== "DRAFT" || invoice?.sentAt || invoice?.viewedAt || invoice?.paidAt) {
      throw new Error("The new invoice could not be confirmed as an editable draft.");
    }
    createdDraftRef.current = { id, contextKey: invoiceContextKey };
    return id;
  };

  const saveInvoiceDraftSilently = async (rawData: InvoiceFormData) => {
    if (requestedInvoiceId || linkedProjectId || duplicateSourceId || !canUpdateInvoices || isSavingRef.current || hasCompletedSaveRef.current || autoSaveInFlightRef.current) {
      return;
    }
    if (!canAutoSaveInvoiceDraft(rawData)) {
      setAutoSaveState("waiting");
      return;
    }
    // Pre-check so new organizations never trigger a silent draft (see the try block below).
    if (!selectedClientIdRef.current && !findMatchingClient(clients, normalizeAutoSaveInvoiceData(rawData).billedTo)) {
      setAutoSaveState("waiting");
      return;
    }

    const data = normalizeAutoSaveInvoiceData(rawData);
    let updateTarget: ReturnType<typeof resolveUpdateTarget>;
    try {
      updateTarget = resolveUpdateTarget();
    } catch (error) {
      console.error("Invoice autosave target unavailable:", error);
      setAutoSaveState("error");
      return;
    }
    const signature = JSON.stringify({
      linkedInvoiceId: updateTarget?.id,
      invoiceNumber: data.invoiceNumber,
      invoiceDate: data.invoiceDate,
      dueDate: data.dueDate,
      currency: data.currency,
      billedBy: data.billedBy,
      billedTo: data.billedTo,
      items: data.items,
      notes: data.notes,
      terms: data.terms,
      discount: data.discount,
      discountType: data.discountType,
      taxRates,
    });

    if (signature === lastAutoSaveSignatureRef.current) {
      return;
    }

    autoSaveInFlightRef.current = true;
    setAutoSaveState("saving");

    try {
      // Autosave never creates organizations: a new organization is only created on an explicit save.
      const matchedClient = selectedClientIdRef.current ? null : findMatchingClient(clients, data.billedTo);
      const resolvedClientId = selectedClientIdRef.current || (matchedClient ? String(matchedClient.id) : null);
      if (!resolvedClientId) {
        setAutoSaveState("waiting");
        return;
      }

      selectedClientIdRef.current = resolvedClientId;
      const apiPayload = buildInvoicePayload(data, resolvedClientId);
      if (invoiceContextKeyRef.current !== invoiceContextKey) return;
      updateTarget = resolveUpdateTarget();
      const savedInvoice = updateTarget
        ? await updateInvoice(updateTarget.id, { ...apiPayload, status: "DRAFT" })
        : await createInvoice(apiPayload);
      if (!updateTarget) {
        rememberCreatedDraft(savedInvoice);
        // The first autosave creates a real invoice record; announce it at every width.
        toast({
          title: "Draft saved",
          description: "This invoice was saved as a draft and now appears in your invoice list. Changes keep autosaving.",
        });
      }

      lastAutoSaveSignatureRef.current = signature;
      setLastAutoSavedAt(new Date());
      setAutoSaveError("");
      setAutoSaveState("saved");
    } catch (error) {
      console.error("Invoice autosave failed:", error);
      const reason = describeSaveError(error, "The draft could not be saved.");
      setAutoSaveError(reason);
      if (autoSaveStateRef.current !== "error") {
        toast({
          title: "Draft autosave failed",
          description: `${reason} Your changes are still on this page. Use Save Draft to try again.`,
          variant: "destructive",
        });
      }
      setAutoSaveState("error");
    } finally {
      autoSaveInFlightRef.current = false;
    }
  };
  const saveInvoiceDraftSilentlyRef = React.useRef(saveInvoiceDraftSilently);
  saveInvoiceDraftSilentlyRef.current = saveInvoiceDraftSilently;

  useEffect(() => {
    // A duplicate opened for review is never saved until the user clicks Save (UX-399).
    if (requestedInvoiceId || linkedProjectId || duplicateSourceId || !canUpdateInvoices) {
      return undefined;
    }

    const subscription = watch((value, info) => {
      if (info?.type) userEditedRef.current = true; // typed by the user; setValue/reset carry no type
      if (!userEditedRef.current) return;
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }

      autoSaveTimerRef.current = window.setTimeout(() => {
        const promise = saveInvoiceDraftSilentlyRef.current(value as InvoiceFormData);
        autoSavePromiseRef.current = promise;
        void promise.finally(() => {
          if (autoSavePromiseRef.current === promise) autoSavePromiseRef.current = null;
        });
      }, 2500);
    });

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
      subscription.unsubscribe();
    };
  }, [canUpdateInvoices, duplicateSourceId, linkedProjectId, requestedInvoiceId, watch]);

  const persistInvoice = async (data: InvoiceFormData, options?: { send?: boolean }) => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    setIsSaving(true);
    try {
      if (options?.send && !canUpdateInvoices) {
        throw new Error("Sending invoices requires update permission.");
      }
      if (autoSavePromiseRef.current) await autoSavePromiseRef.current;
      resolveUpdateTarget();

      const matchedClient = selectedClientIdRef.current ? null : findMatchingClient(clients, data.billedTo);
      let resolvedClientId = selectedClientIdRef.current || (matchedClient ? String(matchedClient.id) : null);

      if (!resolvedClientId) {
        const createdOrganization = await createClient({
          clientName: data.billedTo.businessName.trim(),
          companyName: data.billedTo.businessName.trim(),
          clientType: "BUSINESS",
          primaryEmail: data.billedTo.email.trim(),
          primaryPhone: data.billedTo.phone.trim() || "N/A",
          status: "ACTIVE",
          lifecycleStage: "PROSPECT",
          currency: data.currency,
          streetAddress: data.billedTo.address || null,
          organizationAddress: data.billedTo.address || null,
          city: data.billedTo.city || null,
          province: data.billedTo.province || null,
          postalCode: data.billedTo.postalCode || null,
          country: data.billedTo.country || "Canada",
          gstHstNumber: data.billedTo.gstNumber || null,
          leadSource: linkedLeadId ? "Invoice from Lead" : "Invoice",
        });
        resolvedClientId = readText(createdOrganization.id);
        setClients((current) => [
          {
            id: resolvedClientId,
            businessName: data.billedTo.businessName.trim(),
            email: data.billedTo.email.trim(),
            phone: data.billedTo.phone.trim() || "N/A",
            address: data.billedTo.address,
            city: data.billedTo.city,
            province: data.billedTo.province,
            postalCode: data.billedTo.postalCode,
            country: data.billedTo.country || "Canada",
            gstNumber: data.billedTo.gstNumber,
          },
          ...current,
        ]);
      }

      if (!resolvedClientId) {
        throw new Error("Organization could not be created for this invoice");
      }

      selectedClientIdRef.current = resolvedClientId;

      const apiPayload = buildInvoicePayload(data, resolvedClientId);
      const updateTarget = resolveUpdateTarget();
      const savedInvoice = updateTarget
        ? await updateInvoice(updateTarget.id, updateTarget.createdDraft ? { ...apiPayload, status: "DRAFT" } : apiPayload)
        : await createInvoice(apiPayload);
      const savedInvoiceId = updateTarget?.id || rememberCreatedDraft(savedInvoice);

      if (options?.send && savedInvoiceId) {
        await sendInvoice(savedInvoiceId, data.billedTo.email || undefined);
      }

      hasCompletedSaveRef.current = true;
      setHasCompletedSave(true);
      toast({
        title: options?.send ? "Invoice Sent!" : updateTarget ? "Invoice Updated!" : "Invoice Created!",
        description: options?.send
          ? `Invoice ${data.invoiceNumber} was reviewed and sent successfully.`
          : updateTarget
            ? `Invoice ${data.invoiceNumber} has been updated successfully.`
            : `Invoice ${data.invoiceNumber} has been saved successfully.`,
      });

      void guardedNavigate(linkedProjectId ? `/deals` : "/invoice");
    } catch (error) {
      console.error("Save Error:", error);
      toast({
        title: "Error",
        description: describeSaveError(
          error,
          options?.send ? "Failed to send invoice. Please try again." : "Failed to save invoice. Please try again.",
        ),
        variant: "destructive",
      });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const onSave = async (data: InvoiceFormData) => {
    await persistInvoice(data);
  };

  // Without this, a failed validation (e.g. missing/invalid client email) does nothing visible.
  const onInvalid = (formErrors: FieldErrors<InvoiceFormData>) => {
    const messages = collectFormErrorMessages(formErrors);
    toast({
      title: "Please fix the highlighted fields",
      description: messages.length > 0 ? messages.join(" · ") : "Some required fields are missing or invalid.",
      variant: "destructive",
    });
  };

  const handleSaveAndSend = async () => {
    await handleSubmit(async (data) => {
      if (!data.billedTo.email) {
        toast({
          title: "Email Required",
          description: "Please enter a client email address to send the invoice.",
          variant: "destructive",
        });
        return;
      }
      await persistInvoice(data, { send: true });
    }, onInvalid)();
  };

  const handleDownloadPDF = async () => {
    if (!linkedInvoiceId) {
      toast({
        title: "Save required",
        description: "Save the invoice first to download its PDF.",
      });
      return;
    }

    try {
      await downloadInvoicePdf(linkedInvoiceId, `${getValues("invoiceNumber") || "invoice"}.pdf`);
      toast({
        title: "Downloaded",
        description: "Your invoice PDF is ready.",
      });
    } catch (error) {
      console.error("Failed to download invoice PDF:", error);
      toast({
        title: "Error",
        description: describeSaveError(error, "Failed to download invoice PDF."),
        variant: "destructive",
      });
    }
  };

  const handlePrintPreview = async () => {
    try {
      const formValues = getValues();
      const summaryLines = [
        { label: "Subtotal", amount: totals.subtotal, tone: "muted" as const },
        ...(totals.discount > 0
          ? [{ label: "Discount", amount: -totals.discount, tone: "positive" as const }]
          : []),
        ...(taxRates.hst > 0
          ? [{ label: `HST (${taxRates.hst}%)`, amount: totals.hst }]
          : [
              ...(taxRates.gst > 0 ? [{ label: `GST (${taxRates.gst}%)`, amount: totals.gst }] : []),
              ...(taxRates.pst > 0 ? [{ label: `${formValues.clientProvince === "QC" ? "QST" : "PST"} (${taxRates.pst}%)`, amount: totals.pst }] : []),
            ]),
      ];

      await printInvoiceDocument({
        invoiceNumber: formValues.invoiceNumber,
        invoiceDate: formValues.invoiceDate,
        dueDate: formValues.dueDate,
        currency: formValues.currency,
        amountDue: totals.total,
        amountDueLabel: "Amount Due",
        brandLogoUrl: companyProfile?.logoUrl || workspaceBranding?.logoUrl || null,
        brandName: companyProfile?.companyName || workspaceBranding?.companyName || formValues.billedBy.businessName,
        billedBy: formValues.billedBy,
        billedTo: formValues.billedTo,
        items: formValues.items.map((item) => ({
          description: item.name,
          details: item.description,
          quantity: item.quantity,
          rate: item.rate,
          amount: item.amount,
        })),
        summaryLines,
        total: totals.total,
        notes: formValues.notes,
        terms: formValues.terms,
      });
    } catch (error) {
      console.error("Failed to print invoice:", error);
      toast({
        title: "Error",
        description: "Failed to open the invoice for printing.",
        variant: "destructive",
      });
    }
  };

  // ============================================
  // RENDER
  // ============================================

  return (
    <FinPage className="fin-editor-page">
        <FinHead
          page="/invoice"
          eyebrow="Invoices"
          title={pageTitle}
          sub={
            isProjectReviewMode
                          ? "Review the selected deal invoice and send when ready."
                          : isEditMode
                            ? "Update the existing invoice details and keep the same billing pattern."
                            : duplicateSourceId
                              ? `Review the copy${duplicateSourceNumber ? ` of ${duplicateSourceNumber}` : ""}. Nothing is saved until you click Save Draft or Save & Send.`
                            : linkedProjectId
                              ? "Fill in the details for a new invoice linked to this deal."
                            : "Fill in the details to generate a new invoice"
          }
        >
              <Button
                variant="outline"
                size="icon"
                onClick={() => void leavePage()}
                aria-label="Back"
                title="Back"
              >
                <TplIcon name="arrowLeft" size={17} />
              </Button>
              {!requestedInvoiceId && !linkedProjectId && !duplicateSourceId && canUpdateInvoices && (
                <div
                  className="fin-autosave max-lg:!inline-flex max-lg:!h-10 max-lg:!px-3"
                  role="status"
                  title={autoSaveState === "error" ? autoSaveError : "Autosaves drafts for existing organizations"}
                >
                  {autoSaveState === "saving" ? <Loader2 size={14} className="animate-spin text-primary" /> : null}
                  {autoSaveState === "saved" ? <CheckCircle2 size={14} className="text-success" /> : null}
                  {autoSaveState === "error" ? <AlertCircle size={14} className="text-destructive" /> : null}
                  {autoSaveState === "waiting" || autoSaveState === "idle" ? <Clock size={14} className="text-muted-foreground" /> : null}
                  <span>
                    {autoSaveState === "saving"
                      ? "Saving draft..."
                      : autoSaveState === "saved"
                        ? `Draft saved${lastAutoSavedAt ? ` ${lastAutoSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`
                        : autoSaveState === "error"
                          ? "Autosave failed"
                          : (
                            <>
                              <span className="max-lg:hidden">Autosaves drafts for existing organizations</span>
                              <span className="lg:hidden">Autosave on</span>
                            </>
                          )}
                  </span>
                </div>
              )}
              <Button
                type="button"
                variant={showPreview ? "secondary" : "outline"}
                onClick={() => setShowPreview(!showPreview)}
                disabled={isLoadingLinkedInvoice}
                aria-pressed={showPreview}
              >
                <TplIcon name="eye" size={16} />
                Preview
              </Button>
              <Button type="button" variant="outline" onClick={handleDownloadPDF} disabled={isLoadingLinkedInvoice}>
                <TplIcon name="download" size={16} />
                PDF
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleSubmit(onSave, onInvalid)}
                disabled={isSaving || isLoadingLinkedInvoice || (Boolean(requestedInvoiceId) && !canUpdateInvoices)}
              >
                {isSaving ? <TplIcon name="refresh" size={16} className="fin-spin" /> : <TplIcon name="check" size={16} />}
                {requestedInvoiceId ? "Save Changes" : "Save Draft"}
              </Button>
              <Button
                type="button"
                onClick={handleSaveAndSend}
                disabled={isSaving || isLoadingLinkedInvoice || !canUpdateInvoices}
                title={!canUpdateInvoices ? "Sending invoices requires update permission" : undefined}
              >
                <TplIcon name="send" size={16} />
                {isProjectReviewMode ? "Review & Send" : isEditMode ? "Update & Send" : "Save & Send"}
              </Button>
        </FinHead>

        <div className="fin-editor">
          <FormProvider {...methods}>
            <form onSubmit={handleSubmit(onSave, onInvalid)}>
              <div className={cn("grid gap-6 grid-cols-1", showPreview && "xl:grid-cols-2")}>
                {/* Form Section */}
                <div className="space-y-6 min-w-0">
                  {linkedProjectId ? (
                    <div className="fin-alert fin-alert-block">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em]">Linked Deal</p>
                      <p className="mt-2 text-sm font-semibold text-foreground">{linkedProjectName || "Linked deal"}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {isProjectReviewMode
                          ? "Core deal values are locked here. Review line items, tax, discounts, and notes before sending."
                          : "This will create a new invoice linked to the deal."}
                      </p>
                    </div>
                  ) : null}

                  {/* Invoice Details Card */}
                  <SectionCard title="Invoice Details" icon={FileText}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                      {/* Invoice Number */}
                      <div className="space-y-1 min-w-0">
                        <Label htmlFor="invoice-number" className="text-xs text-muted-foreground">Invoice Number *</Label>
                        <div className="relative">
                          <Hash size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            {...register("invoiceNumber")}
                            id="invoice-number"
                            disabled={isProjectReviewMode}
                            title={watchedInvoiceNumber}
                            aria-invalid={Boolean(errors.invoiceNumber)}
                            aria-describedby={errors.invoiceNumber?.message ? "invoice-number-error" : undefined}
                            className={cn(
                              "h-10 pl-9 rounded-md border-border text-sm font-medium text-ellipsis",
                              errors.invoiceNumber && "border border-[#af1d35] ring-1 ring-[#af1d35] dark:border-destructive dark:ring-destructive",
                            )}
                          />
                        </div>
                        {errors.invoiceNumber?.message ? (
                          <p id="invoice-number-error" role="alert" className="text-xs text-[#af1d35] dark:text-destructive">{errors.invoiceNumber.message}</p>
                        ) : null}
                      </div>

                      {/* Invoice Date */}
                      <div className="space-y-1 min-w-0">
                        <Label htmlFor="invoice-date" className="text-xs text-muted-foreground">Invoice Date *</Label>
                        <div className="relative">
                          <CalendarDays size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            type="date"
                            {...register("invoiceDate")}
                            id="invoice-date"
                            disabled={isProjectReviewMode}
                            className="h-10 pl-9 rounded-md border-border text-sm"
                          />
                        </div>
                      </div>

                      {/* Payment Terms */}
                      <div className="space-y-1 min-w-0">
                        <Label htmlFor="invoice-payment-terms" className="text-xs text-muted-foreground">Payment Terms</Label>
                        <Controller
                          name="paymentTerms"
                          control={control}
                          render={({ field }) => (
                            <Select value={field.value} onValueChange={field.onChange} disabled={isProjectReviewMode}>
                              <SelectTrigger id="invoice-payment-terms" className="h-10 rounded-md border-border text-sm">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="rounded-md">
                                {paymentTermsOptions.map((term) => (
                                  <SelectItem key={term.value} value={term.value} className="rounded-md">
                                    {term.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                      </div>

                      {/* Due Date */}
                      <div className="space-y-1 min-w-0">
                        <Label htmlFor="invoice-due-date" className="text-xs text-muted-foreground">Due Date *</Label>
                        <div className="relative">
                          <CalendarDays size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            type="date"
                            {...register("dueDate")}
                            id="invoice-due-date"
                            disabled={isProjectReviewMode}
                            aria-invalid={Boolean(errors.dueDate)}
                            className={cn("h-10 pl-9 rounded-md border-border text-sm", errors.dueDate && "border-destructive")}
                          />
                        </div>
                        {errors.dueDate?.message ? <p className="text-xs text-destructive">{errors.dueDate.message}</p> : null}
                      </div>

                      {/* Currency */}
                      <div className="space-y-1 min-w-0">
                        <Label htmlFor="invoice-currency" className="text-xs text-muted-foreground">Currency</Label>
                        <Controller
                          name="currency"
                          control={control}
                          render={({ field }) => (
                            <Select value={field.value} onValueChange={field.onChange} disabled={isProjectReviewMode}>
                              <SelectTrigger id="invoice-currency" className="h-10 rounded-md border-border text-sm" title={currencyOptions.find((option) => option.value === field.value)?.label}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="rounded-md">
                                {currencyOptions.map((currency) => (
                                  <SelectItem key={currency.value} value={currency.value} className="rounded-md">
                                    {currency.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                      </div>

                      {/* Client Province (for tax calculation) */}
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1">
                          <Label htmlFor="invoice-tax-province" className="text-xs text-muted-foreground">Tax Province</Label>
                          <button
                            type="button"
                            className="relative group inline-flex rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            aria-label="Tax Province help"
                            aria-describedby="invoice-tax-province-help"
                          >
                            <HelpCircle size={12} className="text-muted-foreground cursor-help" />
                            {/* Planora solid/on-solid tokens: --card here is a hex token, so hsl(var(--card)) is invalid. */}
                            <span
                              id="invoice-tax-province-help"
                              role="tooltip"
                              className="pointer-events-none absolute bottom-full left-1/2 z-10 -translate-x-1/2 mb-2 px-2 py-1 bg-[color:var(--pl-solid)] text-[color:var(--pl-on-solid)] shadow-md text-xs rounded-md opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity whitespace-nowrap"
                            >
                              Province used for tax calculation
                            </span>
                          </button>
                        </div>
                        <Controller
                          name="clientProvince"
                          control={control}
                          render={({ field }) => (
                            <Select value={field.value} onValueChange={field.onChange}>
                              <SelectTrigger id="invoice-tax-province" className="h-10 rounded-md border-border text-sm">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="rounded-md max-h-60">
                                {canadianProvinces.map((prov) => (
                                  <SelectItem key={prov.code} value={prov.code} className="rounded-md">
                                    <div className="flex items-center justify-between w-full">
                                      <span>{prov.name}</span>
                                      <span className="text-xs text-muted-foreground ml-2">
                                        {prov.taxType}
                                      </span>
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                      </div>

                      {/* Tax Controls */}
                      <div className="sm:col-span-2 rounded-md border border-primary/20 bg-primary/5 p-3">
                        <div className="mb-3 flex items-center gap-2">
                          <Percent size={14} className="text-primary" />
                          <span className="text-xs font-medium text-primary">Tax Controls</span>
                        </div>
                        <div className="grid gap-3 md:grid-cols-3">
                          <div className="rounded-card border border-border bg-card p-3">
                            <div className="mb-2 flex items-center justify-between">
                              <Label htmlFor="invoice-gst-enabled" className="text-xs font-medium text-foreground">GST</Label>
                              <Controller
                                name="gstEnabled"
                                control={control}
                                render={({ field }) => (
                                  <Checkbox
                                    id="invoice-gst-enabled"
                                    checked={Boolean(field.value)}
                                    onCheckedChange={(checked) => {
                                      const nextChecked = Boolean(checked);
                                      field.onChange(nextChecked);
                                      if (nextChecked) {
                                        setValue("hstEnabled", false);
                                      }
                                    }}
                                  />
                                )}
                              />
                            </div>
                            <div className="relative">
                              <Input
                                type="number"
                                step="0.001"
                                {...register("gstRate")}
                                aria-label="GST rate (percent)"
                                aria-invalid={Boolean(errors.gstRate)}
                                disabled={!gstEnabled || hstEnabled}
                                className="h-10 rounded-md border-border pr-8 text-sm"
                              />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                            </div>
                          </div>
                          <div className="rounded-card border border-border bg-card p-3">
                            <div className="mb-2 flex items-center justify-between">
                              <Label htmlFor="invoice-pst-enabled" className="text-xs font-medium text-foreground">{clientProvince === "QC" ? "QST" : "PST"}</Label>
                              <Controller
                                name="pstEnabled"
                                control={control}
                                render={({ field }) => (
                                  <Checkbox
                                    id="invoice-pst-enabled"
                                    checked={Boolean(field.value)}
                                    onCheckedChange={(checked) => {
                                      const nextChecked = Boolean(checked);
                                      field.onChange(nextChecked);
                                      if (nextChecked) {
                                        setValue("hstEnabled", false);
                                      }
                                    }}
                                  />
                                )}
                              />
                            </div>
                            <div className="relative">
                              <Input
                                type="number"
                                step="0.001"
                                {...register("pstRate")}
                                aria-label="PST rate (percent)"
                                aria-invalid={Boolean(errors.pstRate)}
                                disabled={!pstEnabled || hstEnabled}
                                className="h-10 rounded-md border-border pr-8 text-sm"
                              />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                            </div>
                          </div>
                          <div className="rounded-card border border-border bg-card p-3">
                            <div className="mb-2 flex items-center justify-between">
                              <Label htmlFor="invoice-hst-enabled" className="text-xs font-medium text-foreground">HST</Label>
                              <Controller
                                name="hstEnabled"
                                control={control}
                                render={({ field }) => (
                                  <Checkbox
                                    id="invoice-hst-enabled"
                                    checked={Boolean(field.value)}
                                    onCheckedChange={(checked) => {
                                      const nextChecked = Boolean(checked);
                                      field.onChange(nextChecked);
                                      if (nextChecked) {
                                        setValue("gstEnabled", false);
                                        setValue("pstEnabled", false);
                                      }
                                    }}
                                  />
                                )}
                              />
                            </div>
                            <div className="relative">
                              <Input
                                type="number"
                                step="0.001"
                                {...register("hstRate")}
                                aria-label="HST rate (percent)"
                                aria-invalid={Boolean(errors.hstRate)}
                                disabled={!hstEnabled}
                                className="h-10 rounded-md border-border pr-8 text-sm"
                              />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                            </div>
                          </div>
                        </div>
                        {[errors.gstRate, errors.pstRate, errors.hstRate].map((error) => error?.message).filter(Boolean).map((message) => (
                          <p key={message} className="mt-2 text-xs text-destructive">{message}</p>
                        ))}
                        <p className="mt-3 text-xs text-muted-foreground">
                          Pick a province to preload tax defaults, then adjust or disable GST, {clientProvince === "QC" ? "QST" : "PST"}, and HST manually.
                        </p>
                      </div>
                    </div>
                  </SectionCard>

                  {/* Addresses Section */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Billed By */}
                    <SectionCard title="Your Business Details" icon={Building2}>
                      <AddressBlock
                        title="Billed By"
                        prefix="billedBy"
                        control={control}
                        setValue={setValue}
                        register={register}
                        errors={errors}
                        disabled={isProjectReviewMode}
                      />
                    </SectionCard>

                    {/* Billed To */}
                    <SectionCard
                      title="Organization Details"
                      icon={Users}
                      headerAction={!isProjectReviewMode ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={handleNewOrganization}
                          className="text-primary hover:text-primary/80 hover:bg-primary/5"
                        >
                          <PlusCircle size={14} className="mr-1" />
                          New Organization
                        </Button>
                      ) : undefined}
                    >
                      <AddressBlock
                        title="Billed To"
                        prefix="billedTo"
                        control={control}
                        setValue={setValue}
                        register={register}
                        errors={errors}
                        showClientSelector={!isProjectReviewMode}
                        clients={clients}
                        onSelectClient={handleSelectClient}
                        onAddNewClient={handleNewOrganization}
                        disabled={isProjectReviewMode}
                      />
                    </SectionCard>
                  </div>

                  {/* Line Items */}
                  <SectionCard title="Invoice Items" icon={Package}>
                    <LineItemsTable
                      control={control}
                      register={register}
                      watch={watch}
                      setValue={setValue}
                      errors={errors}
                      taxRates={taxRates}
                      products={products}
                      currency={watchedCurrency}
                      invoiceTotal={totals.total}
                      hasDiscount={totals.discount > 0}
                    />
                  </SectionCard>

                  {/* Summary & Additional Options */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Notes & Terms */}
                    <SectionCard title="Notes & Terms" icon={FileText}>
                      <div className="space-y-4">
                        <div className="space-y-1">
                          <Label htmlFor="invoice-notes" className="text-xs text-muted-foreground">Notes to Client</Label>
                          <Textarea
                            {...register("notes")}
                            id="invoice-notes"
                            placeholder="Add any notes for your customer, delivery scope, billing context, or special instructions..."
                            rows={3}
                            className="rounded-md border-border text-sm resize-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="invoice-terms" className="text-xs text-muted-foreground">Payment Instructions / Terms</Label>
                          <Textarea
                            {...register("terms")}
                            id="invoice-terms"
                            placeholder="Bank details, e-transfer email, payment conditions, late fees, or other invoice footer text..."
                            rows={5}
                            className="rounded-md border-border text-sm resize-none"
                          />
                        </div>
                      </div>
                    </SectionCard>

                    {/* Invoice Summary */}
                    <SectionCard title="Invoice Summary" icon={Calculator}>
                      <div className="space-y-4">
                        {/* Discount */}
                        <div className="flex items-center gap-3">
                          <div className="flex-1 space-y-1">
                            <Label htmlFor="invoice-discount" className="text-xs text-muted-foreground">Discount</Label>
                            <div className="flex gap-2">
                              <Input
                                type="number"
                                step="0.01"
                                min={0}
                                {...register("discount")}
                                id="invoice-discount"
                                placeholder="0.00"
                                aria-invalid={Boolean(errors.discount)}
                                className={cn("h-10 rounded-md border-border text-sm", errors.discount && "border-destructive")}
                              />
                              <Controller
                                name="discountType"
                                control={control}
                                render={({ field }) => (
                                  <Select value={field.value} onValueChange={field.onChange}>
                                    <SelectTrigger className="h-10 w-24 rounded-md border-border text-sm" aria-label="Discount type">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-md">
                                      <SelectItem value="fixed" className="rounded-md">$</SelectItem>
                                      <SelectItem value="percentage" className="rounded-md">%</SelectItem>
                                    </SelectContent>
                                  </Select>
                                )}
                              />
                            </div>
                            {errors.discount?.message ? <p className="text-xs text-destructive">{errors.discount.message}</p> : null}
                          </div>
                        </div>

                        {/* Totals */}
                        <div className="p-4 bg-subtle rounded-md space-y-3">
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">Subtotal</span>
                            <span className="font-medium text-foreground">{formatCurrency(totals.subtotal, watchedCurrency)}</span>
                          </div>

                          {totals.discount > 0 && (
                            <div className="flex justify-between text-sm text-destructive">
                              <span>Discount</span>
                              <span>-{formatCurrency(totals.discount, watchedCurrency)}</span>
                            </div>
                          )}

                          {taxRates.hst > 0 ? (
                            <div className="flex justify-between text-sm">
                              <span className="text-muted-foreground">HST ({taxRates.hst}%)</span>
                              <span className="font-medium text-foreground">{formatCurrency(totals.hst, watchedCurrency)}</span>
                            </div>
                          ) : (
                            <>
                              {taxRates.gst > 0 && (
                                <div className="flex justify-between text-sm">
                                  <span className="text-muted-foreground">GST ({taxRates.gst}%)</span>
                                  <span className="font-medium text-foreground">{formatCurrency(totals.gst, watchedCurrency)}</span>
                                </div>
                              )}
                              {taxRates.pst > 0 && (
                                <div className="flex justify-between text-sm">
                                  <span className="text-muted-foreground">
                                    {clientProvince === "QC" ? "QST" : "PST"} ({taxRates.pst}%)
                                  </span>
                                  <span className="font-medium text-foreground">{formatCurrency(totals.pst, watchedCurrency)}</span>
                                </div>
                              )}
                            </>
                          )}

                          <div className="pt-3 border-t border-border">
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-foreground">Total ({watchedCurrency})</span>
                              <span className="text-2xl font-bold text-primary">
                                {formatCurrency(totals.total, watchedCurrency)}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Amount in Words */}
                        <div className="p-3 bg-primary/5 rounded-md border border-primary/20">
                          <p className="text-xs text-muted-foreground uppercase mb-1">Amount in Words</p>
                          <p className="text-sm text-foreground font-medium italic">
                            {numberToWords(totals.total, watchedCurrency)}
                          </p>
                        </div>
                      </div>
                    </SectionCard>
                  </div>

                  {!isProjectReviewMode ? (
                    <>
                      {/* Additional Options */}
                      <SectionCard title="Additional Options" icon={Settings}>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                          {/* Send Reminder */}
                          <div className="flex items-center justify-between p-4 bg-subtle rounded-md">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-md bg-warning/10 flex items-center justify-center">
                                <Bell size={18} className="text-warning" />
                              </div>
                              <div>
                                <p className="font-medium text-foreground text-sm">Payment Reminders</p>
                                <p className="text-xs text-muted-foreground">Email the client before the due date and when it is overdue</p>
                              </div>
                            </div>
                            <Controller
                              name="sendReminder"
                              control={control}
                              render={({ field }) => (
                                <Checkbox
                                  checked={field.value ?? true}
                                  onCheckedChange={(checked) => field.onChange(checked === true)}
                                  aria-label="Send payment reminders"
                                  className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                                />
                              )}
                            />
                          </div>

                          {/* Recurring Invoice */}
                          <div className="space-y-3">
                            <div className="flex items-center justify-between p-4 bg-subtle rounded-md">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
                                  <Repeat size={18} className="text-primary" />
                                </div>
                                <div>
                                  <p className="font-medium text-foreground text-sm">Recurring Invoice</p>
                                  <p className="text-xs text-muted-foreground">Create a new draft copy of this invoice on a schedule</p>
                                </div>
                              </div>
                              <Controller
                                name="isRecurring"
                                control={control}
                                render={({ field }) => (
                                  <Checkbox
                                    checked={field.value === true}
                                    onCheckedChange={(checked) => field.onChange(checked === true)}
                                    aria-label="Make this a recurring invoice"
                                    className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                                  />
                                )}
                              />
                            </div>

                            {watch("isRecurring") && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="space-y-1 pl-4"
                              >
                                <Label htmlFor="invoice-recurring-frequency" className="text-xs text-muted-foreground">Frequency</Label>
                                <Controller
                                  name="recurringFrequency"
                                  control={control}
                                  render={({ field }) => (
                                    <Select value={field.value} onValueChange={field.onChange}>
                                      <SelectTrigger id="invoice-recurring-frequency" className="h-10 rounded-md border-border text-sm">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent className="rounded-md">
                                        <SelectItem value="weekly" className="rounded-md">Weekly</SelectItem>
                                        <SelectItem value="biweekly" className="rounded-md">Bi-weekly</SelectItem>
                                        <SelectItem value="monthly" className="rounded-md">Monthly</SelectItem>
                                        <SelectItem value="quarterly" className="rounded-md">Quarterly</SelectItem>
                                        <SelectItem value="yearly" className="rounded-md">Yearly</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  )}
                                />
                              </motion.div>
                            )}
                          </div>
                        </div>
                      </SectionCard>

                      {/* Signature Section */}
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="bg-card rounded-card border border-border p-6"
                      >
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-foreground mb-1">Signature</h3>
                            <p className="text-xs text-muted-foreground">
                              Digital signing is not available for invoices yet. Sign a printed copy on the line if your process needs a signature.
                            </p>
                          </div>
                          <div className="w-full sm:w-64" aria-hidden="true">
                            <div className="h-20 border-b-2 border-dashed border-border mb-2" />
                            <p className="text-xs text-muted-foreground text-right">Authorized Signature</p>
                          </div>
                        </div>
                      </motion.div>
                    </>
                  ) : null}

                  {/* Action Buttons (Mobile) */}
                  <div className="flex gap-3 md:hidden">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void leavePage()}
                      className="flex-1 rounded-md"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={isSaving || isLoadingLinkedInvoice || (Boolean(requestedInvoiceId) && !canUpdateInvoices)}
                      className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
                    >
                      {isSaving ? (
                        <Loader2 size={16} className="animate-spin mr-2" />
                      ) : (
                        <Save size={16} className="mr-2" />
                      )}
                      {isProjectReviewMode ? "Save Review" : "Save Invoice"}
                    </Button>
                  </div>
                </div>

                {/* Preview Section */}
                {showPreview && (
                  <motion.div
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 20 }}
                    className="min-w-0 xl:sticky xl:top-24 xl:self-start"
                  >
                    <div className="card fin-card fin-live-preview">
                      <header className="card-head">
                        <div><h3>Live Preview</h3></div>
                        <div className="card-actions">
                          <Button type="button" variant="ghost" size="icon" onClick={handlePrintPreview} aria-label="Print preview" title="Print">
                            <TplIcon name="file" size={16} />
                          </Button>
                          <Button type="button" variant="ghost" size="icon" onClick={() => void handleDownloadPDF()} aria-label="Download PDF" title="Download PDF">
                            <TplIcon name="download" size={16} />
                          </Button>
                        </div>
                      </header>
                      <div className="xl:max-h-[calc(100vh-200px)] xl:overflow-y-auto rounded-md">
                          <LiveInvoicePreview
                            control={control}
                            totals={totals}
                            taxRates={taxRates}
                            brandLogoUrl={companyProfile?.logoUrl || workspaceBranding?.logoUrl || null}
                            brandName={companyProfile?.companyName || workspaceBranding?.companyName || undefined}
                          />
                      </div>
                    </div>
                  </motion.div>
                )}
              </div>
            </form>
          </FormProvider>
        </div>
    </FinPage>
  );
};

export default CreateInvoicePage;
