// src/pages/InvoicePage.tsx
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Avatar, Card, Progress, Segmented } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, FinSearch, FinToolbar, Icon, statusTone } from "./finance-tpl/kit";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import {
  getInvoices,
  getInvoiceById,
  getInvoiceCreationDefaults,
  deleteInvoice,
  createInvoice,
  downloadInvoicePdf,
  saveInvoicePdfToDocuments,
  recordInvoicePayment,
  sendInvoice,
  exportInvoicesCsv,
  importInvoicesCsv,
  importInvoicePdfs,
} from "@/services/invoiceService";
import { printInvoiceDocument } from "@/features/invoices/utils/invoice-print";
import { buildDuplicateInvoicePayload } from "@/features/invoices/utils/invoice-duplicate";
import { DuplicateInvoiceDialog, duplicateInvoiceDraftPath } from "@/components/invoices/DuplicateInvoiceDialog";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import {
  Loader2,
  Eye,
  Pencil,
  Trash2,
  Building2,
  Download,
  Upload,
  Copy,
  FileText,
  Send,
  Mail,
  Printer,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock3,
  Receipt,
  CreditCard,
  Wallet,
  BanknoteIcon,
  CircleDot,
  FileDown,
  History,
  AlertTriangle,
  DollarSign,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { useInvoiceCreateShortcut } from "@/features/invoices/hooks/useInvoiceCreateShortcut";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";

// ============================================
// TYPES
// ============================================

interface Invoice {
  id: string;
  invoiceNumber: string;
  clientId?: string;
  clientName: string;
  clientEmail?: string;
  invoiceDate: string;
  dueDate?: string;
  status: string;
  subtotal?: number;
  tax?: number;
  taxRate?: number;
  taxRates?: Array<{ name?: string; rate?: number }>;
  taxProvince?: string;
  discount?: number;
  total: number;
  amountPaid?: number;
  amountDue?: number;
  notes?: string;
  items?: InvoiceItem[];
  createdAt?: string;
  sentAt?: string;
  paidAt?: string;
  payments?: InvoicePayment[];
  lastSent?: string;
  paymentMethod?: string;
  currency?: string;
}

interface InvoiceItem {
  id: string | number;
  description: string;
  quantity: number;
  rate: number;
  amount: number;
}

interface InvoicePayment {
  id: string;
  amount: number;
  paymentMethod: string;
  paymentDate: string;
  reference?: string | null;
  notes?: string | null;
  status?: string;
  refundAmount?: number;
}

interface InvoiceActivityItem {
  id: string;
  action: string;
  invoice: string;
  amount: number;
  currency: string;
  timestamp: string;
  type: "payment" | "sent" | "created";
}

// ============================================
// CONSTANTS
// ============================================

const statusOptions = [
  { value: "all", label: "All Status", icon: CircleDot },
  { value: "draft", label: "Draft", icon: FileText, color: "slate" },
  { value: "sent", label: "Sent", icon: Send, color: "blue" },
  { value: "viewed", label: "Viewed", icon: Eye, color: "purple" },
  { value: "paid", label: "Paid", icon: CheckCircle2, color: "green" },
  { value: "partial", label: "Partially Paid", icon: Clock3, color: "amber" },
  { value: "overdue", label: "Overdue", icon: AlertTriangle, color: "red" },
  { value: "cancelled", label: "Cancelled", icon: XCircle, color: "slate" },
];

const dateFilterOptions = [
  { value: "all", label: "All Time" },
  { value: "today", label: "Today" },
  { value: "week", label: "This Week" },
  { value: "month", label: "This Month" },
  { value: "quarter", label: "This Quarter" },
  { value: "year", label: "This Year" },
];

const monthOptions = [
  { value: 0, label: "Jan" },
  { value: 1, label: "Feb" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Apr" },
  { value: 4, label: "May" },
  { value: 5, label: "Jun" },
  { value: 6, label: "Jul" },
  { value: 7, label: "Aug" },
  { value: 8, label: "Sep" },
  { value: 9, label: "Oct" },
  { value: 10, label: "Nov" },
  { value: 11, label: "Dec" },
];

const sortOptions = [
  { value: "date-desc", label: "Newest First" },
  { value: "date-asc", label: "Oldest First" },
  { value: "due-date-asc", label: "Due Date: Soonest" },
  { value: "amount-desc", label: "Amount: High to Low" },
  { value: "amount-asc", label: "Amount: Low to High" },
  { value: "number-asc", label: "Invoice Number: A-Z" },
] as const;

type InvoiceSort = (typeof sortOptions)[number]["value"];

const mobileStatusTabs = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
] as const;

const backendStatusToUi: Record<string, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  VIEWED: "Viewed",
  PAID: "Paid",
  PARTIALLY_PAID: "Partial",
  OVERDUE: "Overdue",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

const paymentMethodMap: Record<string, "CASH" | "CREDIT_CARD" | "DEBIT_CARD" | "CHECK" | "BANK_TRANSFER" | "E_TRANSFER" | "OTHER"> = {
  cash: "CASH",
  card: "CREDIT_CARD",
  debit_card: "DEBIT_CARD",
  cheque: "CHECK",
  bank_transfer: "BANK_TRANSFER",
  e_transfer: "E_TRANSFER",
  upi: "E_TRANSFER",
};

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount?: number, currency = "CAD") => {
  const value = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: currency || "CAD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency || "CAD"} ${value.toFixed(2)}`;
  }
};

const parseInvoiceCalendarDate = (value?: string) => {
  if (!value) return null;
  const calendarMatch = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (calendarMatch) {
    const [, year, month, day] = calendarMatch;
    return new Date(Number(year), Number(month) - 1, Number(day), 12);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDate = (dateString: string) => {
  if (!dateString) return "-";
  const date = parseInvoiceCalendarDate(dateString);
  if (!date) return "-";
  return date.toLocaleDateString("en-CA", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const getRelativeTime = (dateString?: string) => {
  if (!dateString) return "-";
  const date = new Date(dateString);
  const now = new Date();
  const diffInDays = Math.floor(
    (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffInDays === 0) return "Today";
  if (diffInDays === 1) return "Yesterday";
  if (diffInDays < 7) return `${diffInDays} days ago`;
  if (diffInDays < 30) return `${Math.floor(diffInDays / 7)} weeks ago`;
  return formatDate(dateString);
};

const getDaysUntilDue = (dueDate?: string) => {
  if (!dueDate) return null;
  const due = parseInvoiceCalendarDate(dueDate);
  if (!due) return null;
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  const diffInDays = Math.floor(
    (due.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
  );
  return diffInDays;
};

const isOverdue = (dueDate?: string, status?: string) => {
  const normalizedStatus = status?.toLowerCase();
  if (normalizedStatus === "paid" || normalizedStatus === "cancelled") {
    return false;
  }
  if (normalizedStatus === "overdue") return true;
  if (!dueDate) return false;
  const due = parseInvoiceCalendarDate(dueDate);
  if (!due) return false;
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return due < today;
};

const getInvoiceDateRange = (filterDate: string) => {
  if (filterDate === "all") return {};

  const now = new Date();
  let startDate: Date;
  let endDate: Date;

  if (filterDate.startsWith("year:")) {
    const year = Number(filterDate.slice(5));
    if (!Number.isInteger(year)) return {};
    startDate = new Date(year, 0, 1);
    endDate = new Date(year, 11, 31, 23, 59, 59, 999);
  } else {
    switch (filterDate) {
      case "today":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        break;
      case "week":
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
        endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + 6);
        endDate.setHours(23, 59, 59, 999);
        break;
      case "month":
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        break;
      case "quarter": {
        const quarterStartMonth = Math.floor(now.getMonth() / 3) * 3;
        startDate = new Date(now.getFullYear(), quarterStartMonth, 1);
        endDate = new Date(now.getFullYear(), quarterStartMonth + 3, 0, 23, 59, 59, 999);
        break;
      }
      case "year":
        startDate = new Date(now.getFullYear(), 0, 1);
        endDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
        break;
      default:
        return {};
    }
  }

  return {
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  };
};

const compareInvoices = (sortBy: InvoiceSort) => (first: Invoice, second: Invoice) => {
  const invoiceTime = (value?: string, fallback = 0) => parseInvoiceCalendarDate(value)?.getTime() ?? fallback;
  switch (sortBy) {
    case "date-asc":
      return invoiceTime(first.invoiceDate) - invoiceTime(second.invoiceDate);
    case "due-date-asc":
      return invoiceTime(first.dueDate, Number.MAX_SAFE_INTEGER) - invoiceTime(second.dueDate, Number.MAX_SAFE_INTEGER);
    case "amount-desc":
      return (second.total || 0) - (first.total || 0);
    case "amount-asc":
      return (first.total || 0) - (second.total || 0);
    case "number-asc":
      return first.invoiceNumber.localeCompare(second.invoiceNumber, undefined, { numeric: true });
    case "date-desc":
    default:
      return invoiceTime(second.invoiceDate) - invoiceTime(first.invoiceDate);
  }
};

const normalizeInvoice = (inv: any): Invoice => {
  const rawStatus = (inv?.status || "Draft").toString().toUpperCase();
  return {
    id: String(inv?.id || ""),
    invoiceNumber: inv?.invoiceNumber || "",
    clientId: inv?.client?.id ? String(inv.client.id) : inv?.clientId ? String(inv.clientId) : undefined,
    clientName: inv?.clientBusinessName || inv?.client?.clientName || inv?.clientName || inv?.contact?.contactName || "Unknown Client",
    clientEmail: inv?.clientEmail || inv?.contact?.email || inv?.client?.primaryEmail || "",
    invoiceDate: inv?.issueDate || inv?.invoiceDate || inv?.createdAt || "",
    dueDate: inv?.dueDate || "",
    status: backendStatusToUi[rawStatus] || rawStatus,
    subtotal: Number(inv?.subtotal) || 0,
    tax: Number(inv?.taxAmount) || 0,
    taxRate: Number(inv?.taxRate) || 0,
    taxRates: Array.isArray(inv?.taxRates) ? inv.taxRates : [],
    taxProvince: inv?.taxProvince || "",
    discount: Number(inv?.discountAmount) || 0,
    total: Number(inv?.total) || 0,
    amountPaid: Number(inv?.amountPaid) || 0,
    amountDue: Number.isFinite(Number(inv?.amountDue))
      ? Math.max(Number(inv.amountDue), 0)
      : Math.max((Number(inv?.total) || 0) - (Number(inv?.amountPaid) || 0), 0),
    notes: inv?.notes || "",
    items: (inv?.items || []).map((item: any, index: number) => ({
      id: item?.id || item?.sortOrder || index,
      description: item?.description || "",
      quantity: Number(item?.quantity) || 0,
      rate: Number(item?.unitPrice ?? item?.rate) || 0,
      amount: Number(item?.amount) || 0,
    })),
    createdAt: inv?.createdAt || "",
    sentAt: inv?.sentAt || "",
    paidAt: inv?.paidAt || "",
    payments: Array.isArray(inv?.payments)
      ? inv.payments.map((payment: any) => ({
        id: String(payment?.id || ""),
        amount: Number(payment?.amount) || 0,
        paymentMethod: String(payment?.paymentMethod || "OTHER"),
        paymentDate: payment?.paymentDate || payment?.createdAt || "",
        reference: payment?.reference || null,
        notes: payment?.notes || null,
        status: payment?.status || "SUCCESSFUL",
        refundAmount: Number(payment?.refundAmount || 0),
      }))
      : [],
    lastSent: inv?.sentAt || "",
    currency: inv?.currency || "CAD",
  };
};

const getInvoiceOutstandingAmount = (invoice: Invoice) => {
  if (typeof invoice.amountDue === "number" && Number.isFinite(invoice.amountDue)) {
    return Math.max(invoice.amountDue, 0);
  }
  return Math.max((invoice.total || 0) - (invoice.amountPaid || 0), 0);
};

// Mirror the backend rules so actions the API would reject are never offered.
// DELETE /invoices/:id: only drafts that were never sent, viewed or paid and have no payments.
const canDeleteInvoiceRecord = (invoice: Invoice) =>
  invoice.status === "Draft" &&
  !invoice.sentAt &&
  !invoice.paidAt &&
  !(invoice.amountPaid && invoice.amountPaid > 0) &&
  !(invoice.payments && invoice.payments.length > 0);

// POST /invoices/:id/send: no payments and not Paid/Partial/Cancelled/Refunded.
const canSendInvoiceRecord = (invoice: Invoice) =>
  !["Paid", "Partial", "Cancelled", "Refunded"].includes(invoice.status) &&
  !(invoice.amountPaid && invoice.amountPaid > 0) &&
  !(invoice.payments && invoice.payments.length > 0);

// POST /invoices/:id/payments: not cancelled and the payment can't exceed the open balance.
const canRecordInvoicePayment = (invoice: Invoice) =>
  !["Paid", "Cancelled", "Refunded"].includes(invoice.status) && getInvoiceOutstandingAmount(invoice) > 0;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const invoiceCurrency = (invoice: Invoice) => (invoice.currency || "CAD").toUpperCase();

const apiErrorMessage = (error: unknown, fallback: string) => {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
};

const readText = (value: unknown) => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
};

const mapInvoiceToPrintableDocument = (invoice: any, brandLogoUrl?: string | null) => {
  const businessAddress =
    invoice?.businessAddress && typeof invoice.businessAddress === "object" ? invoice.businessAddress : {};
  const clientAddress =
    invoice?.clientAddress && typeof invoice.clientAddress === "object" ? invoice.clientAddress : {};
  const client =
    invoice?.client && typeof invoice.client === "object" ? invoice.client : null;

  const currency = readText(invoice?.currency) || "CAD";
  const subtotal = Number(invoice?.subtotal) || 0;
  const taxAmount = Number(invoice?.taxAmount) || 0;
  const taxRate = Number(invoice?.taxRate) || 0;
  const discountAmount = Number(invoice?.discountAmount) || 0;
  const total = Number(invoice?.total) || 0;
  const amountPaid = Number(invoice?.amountPaid) || 0;
  const amountDue = Math.max(Number(invoice?.amountDue ?? total - amountPaid) || 0, 0);

  return {
    invoiceNumber: readText(invoice?.invoiceNumber),
    invoiceDate: readText(invoice?.issueDate || invoice?.invoiceDate || invoice?.createdAt),
    dueDate: readText(invoice?.dueDate),
    currency,
    amountDue,
    amountDueLabel: "Amount Due",
    brandName: readText(invoice?.businessName) || "Your Business",
    brandLogoUrl: brandLogoUrl || null,
    billedBy: {
      businessName: readText(invoice?.businessName),
      email: readText(invoice?.businessEmail),
      phone: readText(invoice?.businessPhone),
      address: readText((businessAddress as Record<string, unknown>).address),
      city: readText((businessAddress as Record<string, unknown>).city),
      province: readText((businessAddress as Record<string, unknown>).province),
      postalCode: readText((businessAddress as Record<string, unknown>).postalCode),
      country: readText((businessAddress as Record<string, unknown>).country),
      gstNumber: readText(invoice?.businessGstHstNumber),
    },
    billedTo: {
      businessName:
        readText(invoice?.clientBusinessName) ||
        readText(invoice?.clientName) ||
        readText(client?.clientName) ||
        "Client",
      email: readText(invoice?.clientEmail) || readText(client?.primaryEmail),
      phone: readText(invoice?.clientPhone) || readText(client?.primaryPhone),
      address: readText((clientAddress as Record<string, unknown>).address) || readText(client?.streetAddress),
      city: readText((clientAddress as Record<string, unknown>).city) || readText(client?.city),
      province: readText((clientAddress as Record<string, unknown>).province) || readText(client?.province),
      postalCode: readText((clientAddress as Record<string, unknown>).postalCode) || readText(client?.postalCode),
      country: readText((clientAddress as Record<string, unknown>).country) || readText(client?.country),
      gstNumber: readText(invoice?.clientGstHstNumber),
    },
    items: Array.isArray(invoice?.items)
      ? invoice.items.map((item: any) => ({
          description: readText(item?.description || item?.itemName),
          quantity: Number(item?.quantity) || 0,
          rate: Number(item?.unitPrice ?? item?.rate) || 0,
          amount: Number(item?.amount ?? item?.lineTotal) || 0,
        }))
      : [],
    summaryLines: [
      { label: "Subtotal", amount: subtotal, tone: "muted" as const },
      ...(discountAmount > 0
        ? [{ label: "Discount", amount: -discountAmount, tone: "positive" as const }]
        : []),
      ...(taxAmount > 0
        ? [{ label: taxRate > 0 ? `Tax (${taxRate}%)` : "Tax", amount: taxAmount }]
        : []),
    ],
    total,
    afterTotalLines: amountPaid > 0
      ? [
          { label: "Paid", amount: -amountPaid, tone: "positive" as const },
          { label: "Balance Due", amount: amountDue },
        ]
      : [],
    notes: readText(invoice?.notes),
    terms: readText(invoice?.terms),
  };
};

// ============================================
// STAT CARD COMPONENT
// ============================================

// ============================================
// INVOICE ROW COMPONENT
// ============================================

const InvoiceRow = ({
  invoice,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onSend,
  onDownload,
  onSaveDocument,
  onDuplicate,
  onRecordPayment,
  onPrint,
  onHistory,
  canUpdate,
  canDelete,
  canSend,
  canMarkPaid,
  canCreate,
  pendingAction,
}: {
  invoice: Invoice;
  pendingAction?: string;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSend: () => void;
  onDownload: () => void;
  onSaveDocument: () => void;
  onDuplicate: () => void;
  onRecordPayment: () => void;
  onPrint: () => void;
  onHistory: () => void;
  canUpdate: boolean;
  canDelete: boolean;
  canSend: boolean;
  canMarkPaid: boolean;
  canCreate: boolean;
}) => {
  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const daysUntilDue = getDaysUntilDue(invoice.dueDate);
  const amountDue = getInvoiceOutstandingAmount(invoice);
  const overdueOpen = overdue && invoice.status !== "Paid";
  const showSend = canSend && canSendInvoiceRecord(invoice);
  const showPayment = canMarkPaid && canRecordInvoicePayment(invoice);
  const showDelete = canDelete && canDeleteInvoiceRecord(invoice);
  const isBusy = (action: string) => pendingAction === action;

  return (
    <motion.tr
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      data-state={isSelected ? "selected" : undefined}
      className="fin-click"
      onClick={onView}
      tabIndex={0}
      aria-label={`Open invoice ${invoice.invoiceNumber}`}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onView();
        }
      }}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${invoice.invoiceNumber}`} />
      </td>
      <td>
        <div className="person">
          <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": overdue ? "var(--red)" : "var(--accent)" } as CSSProperties}>
            <Icon name="receipt" size={18} />
          </span>
          <div className="person-text">
            <strong>{invoice.invoiceNumber}</strong>
            <small>{formatDate(invoice.invoiceDate)}</small>
          </div>
        </div>
      </td>
      <td>
        <div className="person">
          <Avatar name={invoice.clientName || "?"} size={32} />
          <div className="person-text">
            <strong>{invoice.clientName}</strong>
            {invoice.clientEmail && <small>{invoice.clientEmail}</small>}
          </div>
        </div>
      </td>
      <td className="nowrap">
        <div className="person-text">
          <strong className={cn(overdue && "fin-text-red")}>{invoice.dueDate ? formatDate(invoice.dueDate) : "-"}</strong>
          {daysUntilDue !== null && invoice.status !== "Paid" && (
            <small className={cn(overdue && "fin-text-red")}>
              {overdue
                ? `${Math.abs(daysUntilDue)} days overdue`
                : daysUntilDue === 0
                  ? "Due today"
                  : `Due in ${daysUntilDue} days`}
            </small>
          )}
        </div>
      </td>
      <td>
        <FinChip tone={overdueOpen ? "red" : statusTone(invoice.status)}>{overdueOpen ? "Overdue" : invoice.status}</FinChip>
      </td>
      <td className="num">
        <div className="person-text">
          <strong>{formatCurrency(invoice.total, invoice.currency)}</strong>
          {(invoice.amountPaid ?? 0) > 0 && (invoice.amountPaid ?? 0) < invoice.total && (
            <small className="fin-text-amber">Due: {formatCurrency(amountDue, invoice.currency)}</small>
          )}
        </div>
      </td>
      <td className="td-menu" onClick={(e) => e.stopPropagation()}>
        <div className="fin-row-actions">
          {showSend && invoice.status === "Draft" && (
            <Button variant="ghost" size="icon" onClick={onSend} title="Send Invoice" aria-label={`Send ${invoice.invoiceNumber}`}>
              <Icon name="send" size={16} />
            </Button>
          )}
          {showPayment && (invoice.status === "Sent" || invoice.status === "Partial" || invoice.status === "Overdue") && (
            <Button variant="ghost" size="icon" onClick={onRecordPayment} title="Record Payment" aria-label={`Record payment for ${invoice.invoiceNumber}`}>
              <Icon name="dollar" size={16} />
            </Button>
          )}
          <Button variant="ghost" size="icon" onClick={onDownload} disabled={isBusy("download")} title="Download PDF" aria-label={`Download ${invoice.invoiceNumber} PDF`}>
            <Icon name={isBusy("download") ? "refresh" : "download"} size={16} className={isBusy("download") ? "fin-spin" : undefined} />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${invoice.invoiceNumber}`}>
                <Icon name="dotsV" size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md">
                <Eye size={14} className="mr-2" />
                View Invoice
              </DropdownMenuItem>
              {canUpdate ? (
                <DropdownMenuItem onClick={onEdit} className="rounded-md">
                  <Pencil size={14} className="mr-2" />
                  Edit Invoice
                </DropdownMenuItem>
              ) : null}
              {canCreate ? (
                <DropdownMenuItem onClick={onDuplicate} disabled={isBusy("duplicate")} className="rounded-md">
                  {isBusy("duplicate") ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Copy size={14} className="mr-2" />}
                  {isBusy("duplicate") ? "Duplicating..." : "Duplicate"}
                </DropdownMenuItem>
              ) : null}
              {(canUpdate || canCreate) ? <DropdownMenuSeparator /> : null}
              {showSend ? (
                <DropdownMenuItem onClick={onSend} className="rounded-md">
                  <Send size={14} className="mr-2" />
                  Send Invoice
                </DropdownMenuItem>
              ) : null}
              {showPayment ? (
                <DropdownMenuItem onClick={onRecordPayment} className="rounded-md">
                  <CreditCard size={14} className="mr-2" />
                  Record Payment
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={onDownload} disabled={isBusy("download")} className="rounded-md">
                {isBusy("download") ? <Loader2 size={14} className="mr-2 animate-spin" /> : <FileDown size={14} className="mr-2" />}
                Download PDF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onSaveDocument} disabled={isBusy("save-document")} className="rounded-md">
                {isBusy("save-document") ? <Loader2 size={14} className="mr-2 animate-spin" /> : <FileText size={14} className="mr-2" />}
                {isBusy("save-document") ? "Saving to Documents..." : "Save PDF to Documents"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPrint} disabled={isBusy("print")} className="rounded-md">
                {isBusy("print") ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Printer size={14} className="mr-2" />}
                {isBusy("print") ? "Preparing print..." : "Print"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onHistory} className="rounded-md">
                <History size={14} className="mr-2" />
                View History
              </DropdownMenuItem>
              {showDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="rounded-md text-destructive focus:text-destructive focus:bg-destructive/10"
                    onClick={onDelete}
                  >
                    <Trash2 size={14} className="mr-2" />
                    Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </motion.tr>
  );
};

// ============================================
// INVOICE CARD COMPONENT (Grid View)
// ============================================

const InvoiceCard = ({
  invoice,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onSend,
  onDownload,
  onPrint,
  canUpdate,
  canDelete,
  canSend,
  pendingAction,
}: {
  invoice: Invoice;
  pendingAction?: string;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSend: () => void;
  onDownload: () => void;
  onPrint: () => void;
  canUpdate: boolean;
  canDelete: boolean;
  canSend: boolean;
}) => {
  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const overdueOpen = overdue && invoice.status !== "Paid";
  const tone = overdueOpen ? "red" : statusTone(invoice.status);
  const toneVar = tone === "neutral" ? "var(--muted)" : `var(--${tone})`;
  const showSend = canSend && canSendInvoiceRecord(invoice);
  const showDelete = canDelete && canDeleteInvoiceRecord(invoice);

  return (
    <Card
      as="article"
      className={cn("co-card fin-svc-card", isSelected && "hl")}
      d={240}
      style={{ "--lc": toneVar } as CSSProperties}
      onClick={onView}
      role="button"
      tabIndex={0}
      aria-label={`Open invoice ${invoice.invoiceNumber}`}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onView();
        }
      }}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ "--i": 0 } as CSSProperties}>
        <span className="ct-kpi-ic fin-svc-ic" style={{ "--kc": toneVar } as CSSProperties}>
          <Icon name="receipt" size={22} />
        </span>
        <div className="co-name">
          <h4>{invoice.invoiceNumber}</h4>
          <small>{invoice.clientName}</small>
        </div>
        <div className="fin-svc-menu" onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Actions for ${invoice.invoiceNumber}`}>
                <Icon name="dotsH" size={16} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md">
                <Eye size={14} className="mr-2" />
                View
              </DropdownMenuItem>
              {canUpdate ? (
                <DropdownMenuItem onClick={onEdit} className="rounded-md">
                  <Pencil size={14} className="mr-2" />
                  Edit
                </DropdownMenuItem>
              ) : null}
              {showSend ? (
                <DropdownMenuItem onClick={onSend} className="rounded-md">
                  <Send size={14} className="mr-2" />
                  Send
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={onDownload} disabled={pendingAction === "download"} className="rounded-md">
                <FileDown size={14} className="mr-2" />
                Download
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPrint} disabled={pendingAction === "print"} className="rounded-md">
                <Printer size={14} className="mr-2" />
                {pendingAction === "print" ? "Preparing print..." : "Print"}
              </DropdownMenuItem>
              {showDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="rounded-md text-destructive"
                    onClick={onDelete}
                  >
                    <Trash2 size={14} className="mr-2" />
                    Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <p className="fin-svc-price rv" style={{ "--i": 1 } as CSSProperties}>
        <strong>{formatCurrency(invoice.total, invoice.currency)}</strong>
      </p>
      <dl className="co-stats rv" style={{ "--i": 2 } as CSSProperties}>
        <div>
          <dt>Status</dt>
          <dd><FinChip tone={tone}>{overdueOpen ? "Overdue" : invoice.status}</FinChip></dd>
        </div>
        <div>
          <dt>Issued</dt>
          <dd>{formatDate(invoice.invoiceDate)}</dd>
        </div>
        <div>
          <dt>Due Date</dt>
          <dd className={cn(overdue && "fin-text-red")}>{invoice.dueDate ? formatDate(invoice.dueDate) : "-"}</dd>
        </div>
        <div>
          <dt>Outstanding</dt>
          <dd>{formatCurrency(getInvoiceOutstandingAmount(invoice), invoice.currency)}</dd>
        </div>
      </dl>
      <div className="co-foot fin-card-actions rv" style={{ "--i": 3 } as CSSProperties} onClick={(e) => e.stopPropagation()}>
        <span className="co-owner">
          <Checkbox checked={isSelected} onCheckedChange={onSelect} aria-label={`Select ${invoice.invoiceNumber}`} />
        </span>
        {showSend ? (
          <Button size="sm" onClick={onSend}>
            <Icon name="send" size={14} />Send
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={onDownload} disabled={pendingAction === "download"}>
          <Icon name={pendingAction === "download" ? "refresh" : "download"} size={14} className={pendingAction === "download" ? "fin-spin" : undefined} />PDF
        </Button>
      </div>
    </Card>
  );
};

const getMobileQuickActionLabel = (invoice: Invoice, canSend: boolean, canMarkPaid: boolean) =>
  invoice.status === "Draft" && canSend && canSendInvoiceRecord(invoice)
    ? "Send"
    : ["Sent", "Partial", "Overdue", "Viewed"].includes(invoice.status) && canMarkPaid && canRecordInvoicePayment(invoice)
      ? "Record Payment"
      : "View";

const MobileInvoiceCard = ({
  invoice,
  isSelected,
  onTap,
  onQuickAction,
  canSend,
  canMarkPaid,
}: {
  invoice: Invoice;
  isSelected: boolean;
  onTap: () => void;
  onQuickAction: () => void;
  canSend: boolean;
  canMarkPaid: boolean;
}) => {
  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const amountDue = getInvoiceOutstandingAmount(invoice);
  const quickActionLabel = getMobileQuickActionLabel(invoice, canSend, canMarkPaid);

  return (
    <Card
      as="article"
      role="button"
      tabIndex={0}
      className={cn("co-card fin-svc-card fin-m-card", isSelected && "hl")}
      d={120}
      onClick={onTap}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onTap();
        }
      }}
    >
      <div className="co-top">
        <span className="ct-kpi-ic fin-svc-ic" style={{ "--kc": overdue ? "var(--red)" : "var(--accent)" } as CSSProperties}>
          <Icon name="receipt" size={20} />
        </span>
        <div className="co-name">
          <h4>{invoice.invoiceNumber}</h4>
          <small>{invoice.clientName} · Due {invoice.dueDate ? formatDate(invoice.dueDate) : "-"}</small>
        </div>
        <FinChip tone={overdue && invoice.status !== "Paid" ? "red" : statusTone(invoice.status)} className="fin-svc-menu">
          {overdue && invoice.status !== "Paid" ? "Overdue" : invoice.status}
        </FinChip>
      </div>
      <dl className="co-stats">
        <div>
          <dt>Amount</dt>
          <dd>{formatCurrency(invoice.total, invoice.currency)}</dd>
        </div>
        <div>
          <dt>Outstanding</dt>
          <dd className={cn(amountDue <= 0 && "fin-text-green")}>{formatCurrency(amountDue, invoice.currency)}</dd>
        </div>
        <div>
          <dt>Invoice date</dt>
          <dd>{formatDate(invoice.invoiceDate)}</dd>
        </div>
      </dl>
      <div className="co-foot">
        <span className="co-owner">{isSelected ? "Selected" : ""}</span>
        <Button
          type="button"
          size="sm"
          variant={quickActionLabel === "View" ? "outline" : "default"}
          onClick={(event) => {
            event.stopPropagation();
            onQuickAction();
          }}
        >
          {quickActionLabel}
        </Button>
      </div>
    </Card>
  );
};

// ============================================
// RECORD PAYMENT DIALOG
// ============================================

const RecordPaymentDialog = ({
  isOpen,
  onClose,
  invoice,
  invoices,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice | null;
  invoices: Invoice[];
  onSubmit: (invoiceId: string, amount: number, method: string, notes: string) => Promise<boolean>;
}) => {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");

  const availableInvoices = useMemo(
    () => invoices.filter(canRecordInvoicePayment),
    [invoices],
  );

  const selectedInvoice = useMemo(() => {
    if (invoice) {
      return invoice;
    }

    return availableInvoices.find((entry) => entry.id === selectedInvoiceId) || null;
  }, [availableInvoices, invoice, selectedInvoiceId]);

  const amountDue = selectedInvoice ? getInvoiceOutstandingAmount(selectedInvoice) : 0;

  useEffect(() => {
    if (invoice) {
      setSelectedInvoiceId(invoice.id);
    } else if (availableInvoices.length > 0) {
      setSelectedInvoiceId((current) => current || availableInvoices[0].id);
    } else {
      setSelectedInvoiceId("");
    }
  }, [availableInvoices, invoice]);

  // Prefill the full balance only when the dialog opens or a different invoice is picked. The
  // invoice object is rebuilt on every list refresh, so keying on it would overwrite what the
  // user is typing.
  const amountDueRef = useRef(amountDue);
  amountDueRef.current = amountDue;
  const prefillKey = isOpen && selectedInvoice ? selectedInvoice.id : "";
  useEffect(() => {
    if (prefillKey) {
      setAmount(String(amountDueRef.current));
    }
  }, [prefillKey]);

  // Start every opening with a clean method and notes so nothing carries over to another invoice.
  useEffect(() => {
    if (isOpen) {
      setMethod("bank_transfer");
      setNotes("");
    }
  }, [isOpen]);

  const parsedAmount = parseFloat(amount);
  // With nothing outstanding any amount is an over-payment, which the backend rejects.
  const exceedsBalance = Number.isFinite(parsedAmount) && parsedAmount > amountDue + 0.005;

  const handleSubmit = async () => {
    if (!selectedInvoice || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || exceedsBalance) return;
    setIsSubmitting(true);
    let recorded = false;
    try {
      recorded = await onSubmit(selectedInvoice.id, Math.round(parsedAmount * 100) / 100, method, notes);
    } finally {
      setIsSubmitting(false);
    }
    // Keep the dialog open on failure so the user can correct and retry.
    if (!recorded) return;
    onClose();
    setAmount("");
    setMethod("bank_transfer");
    setNotes("");
    setSelectedInvoiceId("");
  };

  const paymentMethods = [
    { value: "bank_transfer", label: "Bank Transfer", icon: Building2 },
    { value: "e_transfer", label: "Interac e-Transfer", icon: Wallet },
    { value: "cash", label: "Cash", icon: BanknoteIcon },
    { value: "card", label: "Credit Card", icon: CreditCard },
    { value: "debit_card", label: "Debit Card", icon: CreditCard },
    { value: "cheque", label: "Cheque", icon: FileText },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !isSubmitting) onClose(); }}>
      <DialogContent className="sm:max-w-[450px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border from-success/10 to-transparent">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              Record Payment
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {selectedInvoice
                ? `Record a payment for invoice ${selectedInvoice.invoiceNumber}`
                : "Select an invoice and record its payment."}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-6 space-y-5">
          {!invoice && (
            <div className="space-y-2">
              <label htmlFor="invoice-payment-invoice" className="text-sm font-medium text-muted-foreground">
                Select Invoice <span className="text-destructive">*</span>
              </label>
              <Select value={selectedInvoiceId} onValueChange={setSelectedInvoiceId}>
                <SelectTrigger id="invoice-payment-invoice" className="h-12 rounded-md border-border">
                  <SelectValue placeholder="Choose an invoice" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {availableInvoices.map((entry) => {
                    const outstanding = getInvoiceOutstandingAmount(entry);
                    return (
                      <SelectItem key={entry.id} value={entry.id} className="rounded-md">
                        {entry.invoiceNumber} - {entry.clientName} - {formatCurrency(outstanding, entry.currency)}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Invoice Summary */}
          <div className="p-4 bg-background rounded-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-muted-foreground">Invoice Total</span>
              <span className="font-semibold text-foreground">
                {formatCurrency(selectedInvoice?.total, selectedInvoice?.currency)}
              </span>
            </div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-muted-foreground">Already Paid</span>
              <span className="font-semibold text-success">
                {formatCurrency(selectedInvoice?.amountPaid || 0, selectedInvoice?.currency)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-sm font-medium text-foreground">Amount Due</span>
              <span className="font-bold text-primary">
                {formatCurrency(amountDue, selectedInvoice?.currency)}
              </span>
            </div>
          </div>

          {/* Amount */}
          <div className="space-y-2">
            <label htmlFor="invoice-payment-amount" className="text-sm font-medium text-muted-foreground">
              Payment Amount <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <DollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="invoice-payment-amount"
                aria-invalid={exceedsBalance || undefined}
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 text-lg font-semibold"
              />
            </div>
            {exceedsBalance ? (
              <p className="text-xs text-destructive">
                Amount is more than the outstanding balance of {formatCurrency(amountDue, selectedInvoice?.currency)}.
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => setAmount(String(amountDue))}
              className="text-xs text-primary hover:underline"
            >
              Pay full amount ({formatCurrency(amountDue, selectedInvoice?.currency)})
            </button>
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <span id="invoice-payment-method-label" className="text-sm font-medium text-muted-foreground">Payment Method</span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="invoice-payment-method-label">
              {paymentMethods.map((pm) => (
                <motion.button
                  key={pm.value}
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setMethod(pm.value)}
                  aria-pressed={method === pm.value}
                  className={cn(
                    "flex items-center gap-2 p-3 rounded-md border transition-all text-left",
                    method === pm.value
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-border"
                  )}
                >
                  <pm.icon size={16} className={method === pm.value ? "text-primary" : "text-muted-foreground"} />
                  <span className={cn(
                    "text-sm font-medium",
                    method === pm.value ? "text-primary" : "text-muted-foreground"
                  )}>
                    {pm.label}
                  </span>
                </motion.button>
              ))}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-2">
            <label htmlFor="invoice-payment-notes" className="text-sm font-medium text-muted-foreground">Notes (optional)</label>
            <Input
              id="invoice-payment-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Transaction ID, reference number, etc."
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3">
          <Button variant="outline" onClick={onClose} disabled={isSubmitting} className="rounded-md">
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting || !selectedInvoice || !amount || !(parsedAmount > 0) || exceedsBalance}
            className="bg-success hover:bg-success text-foreground rounded-md"
          >
            {isSubmitting ? (
              <Loader2 size={16} className="animate-spin mr-2" />
            ) : (
              <CheckCircle2 size={16} className="mr-2" />
            )}
            Record Payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// SEND INVOICE DIALOG
// ============================================

const SendInvoiceDialog = ({
  isOpen,
  onClose,
  invoice,
  onSend,
}: {
  isOpen: boolean;
  onClose: () => void;
  invoice: Invoice | null;
  onSend: (invoiceId: string, email: string, message: string) => Promise<boolean>;
}) => {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    // Reset per invoice so a previous invoice's recipient is never reused.
    setEmail(invoice?.clientEmail || "");
    setMessage("");
  }, [invoice]);

  const trimmedEmail = email.trim();
  const emailInvalid = Boolean(trimmedEmail) && !EMAIL_PATTERN.test(trimmedEmail);

  const handleSend = async () => {
    if (!invoice || !trimmedEmail || emailInvalid) return;
    setIsSending(true);
    let sent = false;
    try {
      sent = await onSend(invoice.id, email.trim(), message);
    } finally {
      setIsSending(false);
    }
    if (!sent) return;
    onClose();
    setEmail("");
    setMessage("");
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[450px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              Send Invoice
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Send invoice {invoice?.invoiceNumber} to the client
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-6 space-y-5">
          {/* Invoice Preview */}
          <div className="p-4 bg-background rounded-md flex items-center gap-4">
            <div className="w-12 h-12 rounded-md bg-primary/10 flex items-center justify-center">
              <Receipt size={24} className="text-primary" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-foreground">{invoice?.invoiceNumber}</p>
              <p className="text-sm text-muted-foreground">{invoice?.clientName}</p>
            </div>
            <p className="text-lg font-bold text-primary">{formatCurrency(invoice?.total, invoice?.currency)}</p>
          </div>

          {/* Email */}
          <div className="space-y-2">
            <label htmlFor="invoice-send-email" className="text-sm font-medium text-muted-foreground">
              Recipient Email <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="invoice-send-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
                aria-invalid={emailInvalid || undefined}
                aria-describedby={emailInvalid ? "invoice-send-email-error" : undefined}
                className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            {emailInvalid ? (
              <p id="invoice-send-email-error" className="text-xs text-destructive">
                Enter a valid email address, like client@example.com.
              </p>
            ) : null}
          </div>

          {/* Custom Message */}
          <div className="space-y-2">
            <label htmlFor="invoice-send-message" className="text-sm font-medium text-muted-foreground">Personal Message (optional)</label>
            <textarea
              id="invoice-send-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Add a personal note to include in the email..."
              rows={3}
              className="w-full px-3 py-2 rounded-md border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none text-sm"
            />
          </div>

          {/* Info */}
          <div className="flex items-start gap-3 p-3 bg-info/10 rounded-md">
            <AlertCircle size={18} className="text-info mt-0.5" />
            <p className="text-xs text-info">
              A PDF copy of the invoice will be attached to the email automatically.
            </p>
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3">
          <Button variant="outline" onClick={onClose} className="rounded-md">
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={isSending || !trimmedEmail || emailInvalid}
            className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md "
          >
            {isSending ? (
              <Loader2 size={16} className="animate-spin mr-2" />
            ) : (
              <Send size={16} className="mr-2" />
            )}
            Send Invoice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// EMPTY STATE COMPONENT
// ============================================

const EmptyState = ({
  onAdd,
  canCreate,
  hasFilters = false,
  onClearFilters,
}: {
  onAdd: () => void;
  canCreate: boolean;
  hasFilters?: boolean;
  onClearFilters?: () => void;
}) => hasFilters ? (
  <FinEmpty
    icon="search"
    title="No invoices match your filters"
    body="Try a different search, status or period, or clear the filters to see every invoice."
    action={onClearFilters ? (
      <Button variant="outline" onClick={onClearFilters}>
        <Icon name="close" size={14} stroke={2.4} />
        Clear filters
      </Button>
    ) : null}
  />
) : (
  <FinEmpty
    icon="receipt"
    title="No invoices found"
    body="Create your first invoice to start tracking payments and revenue."
    action={canCreate ? (
      <Button onClick={onAdd}>
        <Icon name="plus" size={16} stroke={2.4} />
        Create Your First Invoice
      </Button>
    ) : null}
  />
);

function InvoiceImportDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}) {
  const { toast } = useToast();
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [pdfFiles, setPdfFiles] = useState<File[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importIssues, setImportIssues] = useState<Array<{ row?: number; rows?: number[]; reason: string }>>([]);
  // Bumped to remount the file inputs so they never show a file the dialog no longer holds.
  const [csvInputKey, setCsvInputKey] = useState(0);
  const [pdfInputKey, setPdfInputKey] = useState(0);
  const MAX_PDF_FILES = 10;

  const handleImport = async () => {
    if (!csvFile && pdfFiles.length === 0) {
      toast({
        title: "Choose files",
        description: "Upload a CSV to create invoices, or one or more PDFs to store invoice documents.",
        variant: "destructive",
      });
      return;
    }

    setIsImporting(true);
    const summaries: string[] = [];
    let hasSkippedRows = false;
    let importedSomething = false;
    let failure: { step: string; message: string } | null = null;
    try {
      // CSV and PDF imports are separate requests: each one that succeeds is cleared straight away
      // so a retry after a later failure never creates the same invoices twice.
      if (csvFile) {
        try {
          const result: any = await importInvoicesCsv(csvFile);
          importedSomething = true;
          summaries.push(`${result.importedCount || 0} invoices created`);
          if (result.aiImportedCount) summaries.push(`${result.aiImportedCount} created with AI mapping`);
          if (result.skippedCount) {
            hasSkippedRows = true;
            summaries.push(`${result.skippedCount} CSV rows skipped`);
          }
          setImportIssues(Array.isArray(result.skipped) ? result.skipped : []);
          setCsvFile(null);
          setCsvInputKey((key) => key + 1);
        } catch (error: any) {
          failure = { step: "CSV", message: error?.response?.data?.message || "Could not import the CSV file." };
        }
      }
      if (pdfFiles.length && !failure) {
        try {
          const result: any = await importInvoicePdfs(pdfFiles);
          importedSomething = true;
          summaries.push(`${result.convertedCount || result.importedCount || 0} PDFs converted with AI/CRM extraction`);
          if (result.reviewNeededCount) summaries.push(`${result.reviewNeededCount} drafts need review`);
          if (result.skippedCount) summaries.push(`${result.skippedCount} PDFs skipped`);
          setPdfFiles([]);
          setPdfInputKey((key) => key + 1);
        } catch (error: any) {
          failure = { step: "PDF", message: error?.response?.data?.message || "Could not import the PDF files." };
        }
      }
      if (failure) {
        toast({
          title: importedSomething ? `Partly imported: ${failure.step} import failed` : "Import failed",
          description: importedSomething
            ? `${summaries.join(" · ")}. ${failure.message} Only the files still selected will be imported on retry.`
            : failure.message,
          variant: "destructive",
        });
      } else {
        toast({
          title: "Import complete",
          description: summaries.join(" · "),
        });
        if (!hasSkippedRows) {
          onOpenChange(false);
        }
      }
      if (importedSomething) onImported();
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl rounded-2xl">
        <DialogHeader>
          <DialogTitle>Bulk Import Invoices</DialogTitle>
          <DialogDescription>
            CSV files create invoice records. PDFs use AI extraction when needed, create visible CRM invoice drafts, then regenerate with your CRM invoice template.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-subtle p-4">
            <label className="text-sm font-semibold text-foreground">Invoice CSV</label>
            <p className="mt-1 text-xs text-muted-foreground">
              Accepted columns include invoiceNumber, company, clientEmail, clientPhone, issueDate, dueDate, currency, description, quantity, unitPrice, lineTotal, total, taxRate, discount, status, amountPaid, notes, and terms. Use the same invoiceNumber on multiple rows to import multiple line items.
            </p>
            <Input
              key={`csv-${csvInputKey}`}
              type="file"
              accept=".csv,text/csv"
              className="mt-3"
              aria-label="Invoice CSV file"
              onChange={(event) => setCsvFile(event.target.files?.[0] || null)}
            />
            {csvFile ? <p className="mt-2 text-xs text-muted-foreground">Selected: {csvFile.name}</p> : null}
          </div>

          <div className="rounded-card border border-border bg-card p-4">
            <label className="text-sm font-semibold text-foreground">Invoice PDFs</label>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload up to 10 PDFs. We extract details from text and page images where possible, create or match invoice drafts, save the original PDF, and generate a clean CRM-format invoice PDF.
            </p>
            <Input
              key={`pdf-${pdfInputKey}`}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="mt-3"
              aria-label="Invoice PDF files"
              onChange={(event) => {
                const files = Array.from(event.target.files || []);
                if (files.length > MAX_PDF_FILES) {
                  toast({
                    title: "Too many PDFs",
                    description: `Choose up to ${MAX_PDF_FILES} PDFs at a time. You selected ${files.length}.`,
                    variant: "destructive",
                  });
                  setPdfFiles([]);
                  setPdfInputKey((key) => key + 1);
                  return;
                }
                setPdfFiles(files);
              }}
            />
            {pdfFiles.length ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Selected: {pdfFiles.length} PDF{pdfFiles.length === 1 ? "" : "s"}
              </p>
            ) : null}
          </div>

          {importIssues.length ? (
            <div className="max-h-44 overflow-auto rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning">
              <div className="mb-2 font-semibold">Rows needing review</div>
              <div className="space-y-1">
                {importIssues.slice(0, 12).map((issue, index) => (
                  <div key={`${issue.reason}-${index}`}>
                    Row{issue.rows && issue.rows.length > 1 ? "s" : ""} {issue.rows?.join(", ") || issue.row || "?"}: {issue.reason}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isImporting}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={isImporting}>
            {isImporting ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Upload size={16} className="mr-2" />}
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ============================================
// MAIN COMPONENT
// ============================================

const InvoicePage = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  const canCreateInvoices = useCanPerformAction("invoices", "create");
  useInvoiceCreateShortcut(); // shell top bar "Create Invoice"
  const canUpdateInvoices = useCanPerformAction("invoices", "update");
  const canDeleteInvoices = useCanPerformAction("invoices", "delete");
  const hasInvoiceSendPermission = useHasPermission("invoices.send");
  const hasInvoiceMarkPaidPermission = useHasPermission("invoices.mark-paid");
  const canCreatePayments = useCanPerformAction("payments", "create");
  // Backend gates POST /invoices/:id/send on invoices.update and POST /invoices/:id/payments on
  // payments.create, so only offer these actions when both the UI and API permissions are held.
  const canSendInvoices = hasInvoiceSendPermission && canUpdateInvoices;
  const canMarkInvoicesPaid = hasInvoiceMarkPaidPermission && canCreatePayments;

  const showPermissionDenied = useCallback((description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  }, [toast]);

  // State
  const { branding: workspaceBranding } = useWorkspaceBranding();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Per-invoice action in flight (`${invoiceId}:${action}`) so double clicks can't duplicate work.
  const [pendingActions, setPendingActions] = useState<Record<string, string>>({});
  const pendingActionsRef = useRef<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [selectedInvoices, setSelectedInvoices] = useState<string[]>([]);
  const [revenueMonth, setRevenueMonth] = useState<number>(new Date().getMonth());
  const [revenueYear, setRevenueYear] = useState<number>(new Date().getFullYear());
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterDate, setFilterDate] = useState("all");
  const [sortBy, setSortBy] = useState<InvoiceSort>("date-desc");
  const [mobileStatusTab, setMobileStatusTab] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );

  // Dialog State
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [bulkSendDialogOpen, setBulkSendDialogOpen] = useState(false);
  const [isBulkSending, setIsBulkSending] = useState(false);
  const bulkSendInFlightRef = useRef(false);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [invoiceForPayment, setInvoiceForPayment] = useState<Invoice | null>(null);
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [invoiceToSend, setInvoiceToSend] = useState<Invoice | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);

  // ============================================
  // EFFECTS
  // ============================================

  const loadInvoices = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const allInvoices: any[] = [];
      let page = 1;
      let pageData: any[] = [];
      do {
        pageData = await getInvoices({ page, limit: 100, sortBy: "issueDate", sortOrder: "desc" });
        allInvoices.push(...pageData);
        page += 1;
      } while (pageData.length === 100);
      setInvoices(allInvoices.map(normalizeInvoice));
    } catch (err) {
      console.error("Failed to load invoices:", err);
      setLoadError(apiErrorMessage(err, "We couldn't load your invoices. Check your connection and try again."));
      toast({
        title: "Error",
        description: "Failed to load invoices",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: loadInvoices,
  });

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
    // Bulk actions must only touch invoices the user can see.
    setSelectedInvoices([]);
  }, [filterDate, filterStatus, mobileStatusTab, searchTerm, sortBy, pageSize]);

  useEffect(() => {
    setSelectedInvoices([]);
  }, [currentPage]);

  const runInvoiceAction = useCallback(async (invoiceId: string, action: string, task: () => Promise<void>) => {
    const key = `${invoiceId}:${action}`;
    if (pendingActionsRef.current.has(key)) return;
    pendingActionsRef.current.add(key);
    setPendingActions((prev) => ({ ...prev, [invoiceId]: action }));
    try {
      await task();
    } finally {
      pendingActionsRef.current.delete(key);
      setPendingActions((prev) => {
        const next = { ...prev };
        if (next[invoiceId] === action) delete next[invoiceId];
        return next;
      });
    }
  }, []);

  const handleDeleteInvoice = async () => {
    if (!canDeleteInvoices) {
      showPermissionDenied("You no longer have permission to delete invoices.");
      return;
    }

    if (!invoiceToDelete) return;
    setIsDeleting(true);
    try {
      await deleteInvoice(invoiceToDelete.id);
      setInvoices((prev) => prev.filter((inv) => inv.id !== invoiceToDelete.id));
      toast({
        title: "Deleted",
        description: `Invoice ${invoiceToDelete.invoiceNumber} has been deleted.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to delete invoice"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
      setInvoiceToDelete(null);
    }
  };

  const handleRecordPayment = async (invoiceId: string, amount: number, method: string, notes: string): Promise<boolean> => {
    if (!canMarkInvoicesPaid) {
      showPermissionDenied("You no longer have permission to record invoice payments.");
      return false;
    }

    try {
      const updated = await recordInvoicePayment(invoiceId, {
        amount,
        paymentMethod: paymentMethodMap[method] || "OTHER",
        notes: notes || undefined,
      });
      const normalized = normalizeInvoice(updated);
      setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? normalized : inv)));
      toast({
        title: "Payment Recorded",
        description: `Payment of ${formatCurrency(amount, normalized.currency)} has been recorded.`,
      });
      return true;
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to record payment"),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleSendInvoice = async (invoiceId: string, email: string, message: string): Promise<boolean> => {
    if (!canSendInvoices) {
      showPermissionDenied("You no longer have permission to send invoices.");
      return false;
    }

    try {
      const updated = await sendInvoice(invoiceId, email || undefined, message || undefined);
      const normalized = normalizeInvoice(updated);
      setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? normalized : inv)));
      toast({
        title: "Invoice Sent",
        description: `Invoice has been sent to ${email}`,
      });
      return true;
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to send invoice"),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleDownloadPDF = (invoice: Invoice) => runInvoiceAction(invoice.id, "download", async () => {
    try {
      await downloadInvoicePdf(invoice.id, `${invoice.invoiceNumber}.pdf`);
      toast({
        title: "Downloaded",
        description: `${invoice.invoiceNumber} PDF downloaded successfully.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to download invoice PDF"),
        variant: "destructive",
      });
    }
  });

  const handleSavePdfToDocuments = (invoice: Invoice) => runInvoiceAction(invoice.id, "save-document", async () => {
    try {
      await saveInvoicePdfToDocuments(invoice.id);
      toast({
        title: "Saved to Documents",
        description: `${invoice.invoiceNumber} PDF is linked to this invoice.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to save invoice PDF to Documents"),
        variant: "destructive",
      });
    }
  });

  const handlePrintInvoice = (invoice: Invoice) => runInvoiceAction(invoice.id, "print", async () => {
    try {
      const detailedInvoice = await getInvoiceById(invoice.id);
      await printInvoiceDocument(mapInvoiceToPrintableDocument(detailedInvoice, workspaceBranding?.logoUrl));
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to open invoice for printing"),
        variant: "destructive",
      });
    }
  });

  /** Invoice whose Duplicate choice dialog is open (UX-399). */
  const [duplicateTarget, setDuplicateTarget] = useState<Invoice | null>(null);
  const handleDuplicate = (invoice: Invoice) => {
    if (!canCreateInvoices) {
      showPermissionDenied("You no longer have permission to create invoices.");
      return;
    }
    setDuplicateTarget(invoice);
  };
  const openDuplicateDraft = (invoice: Invoice) => navigate(duplicateInvoiceDraftPath(invoice.id));

  const duplicateInvoiceNow = (invoice: Invoice) => runInvoiceAction(invoice.id, "duplicate", async () => {
    if (!canCreateInvoices) {
      showPermissionDenied("You no longer have permission to create invoices.");
      return;
    }

    try {
      // Load the full record so every billing field (tax rate, terms, billing parties, line item
      // names) is copied and the backend recalculates the same totals as the source invoice.
      const [detailedInvoice, defaults] = await Promise.all([
        getInvoiceById(invoice.id),
        getInvoiceCreationDefaults().catch(() => null),
      ]);
      const invoicePrefix = defaults?.invoicePrefix || "INV-";
      if (!detailedInvoice.items?.length) {
        toast({
          title: "Nothing to duplicate",
          description: "This invoice has no line items to copy.",
          variant: "destructive",
        });
        return;
      }
      const result = await createInvoice(buildDuplicateInvoicePayload(detailedInvoice, {
          invoicePrefix,
          invoiceNumber: defaults?.nextInvoiceNumber,
        }));
      const newInvoice = normalizeInvoice(result);
      setInvoices((prev) => [newInvoice, ...prev]);
      toast({
        title: "Duplicated",
        description: `Invoice duplicated as ${newInvoice.invoiceNumber}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: apiErrorMessage(error, "Failed to duplicate invoice"),
        variant: "destructive",
      });
    }
  });

  // ============================================
  // FILTERING & SORTING
  // ============================================

  const filteredInvoices = useMemo(() => {
    let result = [...invoices];
    const activeStatusFilter = isMobile ? mobileStatusTab : filterStatus;

    // Search
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (inv) =>
          inv.invoiceNumber?.toLowerCase().includes(term) ||
          inv.clientName?.toLowerCase().includes(term) ||
          inv.clientEmail?.toLowerCase().includes(term)
      );
    }

    // Status Filter
    if (activeStatusFilter !== "all") {
      if (activeStatusFilter === "overdue") {
        result = result.filter((inv) => isOverdue(inv.dueDate, inv.status));
      } else {
        result = result.filter(
          (inv) => inv.status?.toLowerCase() === activeStatusFilter
        );
      }
    }

    // Date Filter
    if (filterDate !== "all") {
      const range = getInvoiceDateRange(filterDate);
      result = result.filter((inv) => {
        const invDate = parseInvoiceCalendarDate(inv.invoiceDate);
        if (!invDate) return false;
        return (!range.startDate || invDate >= new Date(range.startDate))
          && (!range.endDate || invDate <= new Date(range.endDate));
      });
    }

    result.sort(compareInvoices(sortBy));

    return result;
  }, [filterDate, filterStatus, invoices, isMobile, mobileStatusTab, searchTerm, sortBy]);

  const yearFilterOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>([currentYear]);
    invoices.forEach((invoice) => {
      const year = parseInvoiceCalendarDate(invoice.invoiceDate)?.getFullYear();
      if (typeof year === "number" && Number.isInteger(year)) years.add(year);
    });
    return [...years]
      .sort((first, second) => second - first)
      .map((year) => ({ value: `year:${year}`, label: `${year}` }));
  }, [invoices]);

  // Pagination
  const totalPages = Math.ceil(filteredInvoices.length / pageSize);
  useEffect(() => {
    // After deletes the current page can be past the end; move back to the last real page.
    const lastPage = Math.max(1, totalPages);
    if (currentPage > lastPage) setCurrentPage(lastPage);
  }, [currentPage, totalPages]);
  const paginatedInvoices = filteredInvoices.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Totals can only be added up within one currency: use the tenant's most common invoice currency
  // and leave other-currency invoices out of the sums (they're counted in the tile note).
  const summaryCurrency = useMemo(() => {
    const counts = new Map<string, number>();
    invoices.forEach((invoice) => {
      const code = invoiceCurrency(invoice);
      counts.set(code, (counts.get(code) || 0) + 1);
    });
    let best = "CAD";
    let bestCount = 0;
    counts.forEach((count, code) => {
      if (count > bestCount) {
        best = code;
        bestCount = count;
      }
    });
    return best;
  }, [invoices]);
  const formatSummary = useCallback((amount: number) => formatCurrency(amount, summaryCurrency), [summaryCurrency]);

  // Stats
  const stats = useMemo(() => {
    const otherCurrencyCount = filteredInvoices.filter(
      (invoice) => invoice.status !== "Cancelled" && invoiceCurrency(invoice) !== summaryCurrency,
    ).length;
    const activeInvoices = filteredInvoices.filter(
      (invoice) => invoice.status !== "Cancelled" && invoiceCurrency(invoice) === summaryCurrency,
    );
    const total = activeInvoices.reduce((acc, invoice) => acc + Math.max(invoice.total || 0, 0), 0);
    const paid = activeInvoices.reduce((acc, invoice) => {
      const recordedPaid = Math.max(invoice.amountPaid || 0, 0);
      return acc + (recordedPaid > 0 ? Math.min(recordedPaid, invoice.total || recordedPaid) : invoice.status === "Paid" ? invoice.total || 0 : 0);
    }, 0);
    const pending = activeInvoices
      .reduce((acc, invoice) => acc + getInvoiceOutstandingAmount(invoice), 0);
    const overdue = activeInvoices
      .filter((inv) => isOverdue(inv.dueDate, inv.status))
      .reduce((acc, inv) => acc + getInvoiceOutstandingAmount(inv), 0);
    const overdueCount = activeInvoices.filter((inv) => isOverdue(inv.dueDate, inv.status)).length;

    return { total, paid, pending, overdue, overdueCount, count: activeInvoices.length, otherCurrencyCount };
  }, [filteredInvoices, summaryCurrency]);

  /** Weekly "Collected" bar whose amount is shown below the chart (hover, tap or focus). */
  const [activeWeekBar, setActiveWeekBar] = useState<number | null>(null);
  const invoiceAnalytics = useMemo(() => {
    const isCurrentMonth = revenueMonth === new Date().getMonth() && revenueYear === new Date().getFullYear();
    const referenceDate = isCurrentMonth ? new Date() : new Date(revenueYear, revenueMonth + 1, 0);

    const currentMonthStart = new Date(revenueYear, revenueMonth, 1);
    const nextMonthStart = new Date(revenueYear, revenueMonth + 1, 1);
    const previousMonthStart = new Date(revenueYear, revenueMonth - 1, 1);
    const weekStart = new Date(referenceDate);
    weekStart.setDate(referenceDate.getDate() - ((referenceDate.getDay() + 6) % 7));
    weekStart.setHours(0, 0, 0, 0);

    const weeklyCollected = Array.from({ length: 7 }, (_, index) => {
      const day = new Date(weekStart);
      day.setDate(weekStart.getDate() + index);
      return {
        label: day.toLocaleDateString("en-CA", { weekday: "narrow" }),
        dayName: day.toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric" }),
        total: 0,
      };
    });

    const taxTotals = { GST: 0, PST: 0, QST: 0, HST: 0, Other: 0 };
    const paymentTotals: Record<string, number> = {};
    let currentMonthCollected = 0;
    let previousMonthCollected = 0;

    invoices.forEach((invoice) => {
      if (invoiceCurrency(invoice) !== summaryCurrency) return;
      const invoiceTax = Math.max(Number(invoice.tax || 0), 0);
      if (invoiceTax > 0) {
        const rows = Array.isArray(invoice.taxRates) ? invoice.taxRates.filter((row) => Number(row?.rate) > 0) : [];
        const totalRate = rows.reduce((sum, row) => sum + Number(row.rate || 0), 0);

        if (rows.length && totalRate > 0) {
          rows.forEach((row) => {
            const label = String(row.name || "").toUpperCase();
            const key = label.includes("HST")
              ? "HST"
              : label.includes("QST")
                ? "QST"
                : label.includes("PST")
                  ? "PST"
                  : label.includes("GST")
                    ? "GST"
                    : "Other";
            taxTotals[key] += invoiceTax * (Number(row.rate || 0) / totalRate);
          });
        } else if (invoice.taxRate === 13 || invoice.taxRate === 15) {
          taxTotals.HST += invoiceTax;
        } else if (invoice.taxRate === 12) {
          taxTotals.GST += invoiceTax * (5 / 12);
          taxTotals.PST += invoiceTax * (7 / 12);
        } else if (invoice.taxRate === 11) {
          taxTotals.GST += invoiceTax * (5 / 11);
          taxTotals.PST += invoiceTax * (6 / 11);
        } else if (invoice.taxRate === 14.975) {
          taxTotals.GST += invoiceTax * (5 / 14.975);
          taxTotals.QST += invoiceTax * (9.975 / 14.975);
        } else if (invoice.taxRate === 5) {
          taxTotals.GST += invoiceTax;
        } else {
          taxTotals.Other += invoiceTax;
        }
      }

      (invoice.payments || []).forEach((payment) => {
        const status = String(payment.status || "SUCCESSFUL").toUpperCase();
        if (["FAILED", "VOID", "VOIDED", "CANCELLED"].includes(status)) return;

        const netAmount = Math.max((Number(payment.amount) || 0) - (Number(payment.refundAmount) || 0), 0);
        if (netAmount <= 0) return;

        const paidAt = new Date(payment.paymentDate || invoice.paidAt || invoice.createdAt || "");
        if (!Number.isNaN(paidAt.getTime())) {
          if (paidAt >= currentMonthStart && paidAt < nextMonthStart) {
            currentMonthCollected += netAmount;
          }
          if (paidAt >= previousMonthStart && paidAt < currentMonthStart) {
            previousMonthCollected += netAmount;
          }
          if (paidAt >= weekStart) {
            const dayIndex = Math.floor((paidAt.getTime() - weekStart.getTime()) / 86400000);
            if (dayIndex >= 0 && dayIndex < 7) {
              weeklyCollected[dayIndex].total += netAmount;
            }
          }
        }

        const methodKey = String(payment.paymentMethod || "OTHER").toUpperCase();
        paymentTotals[methodKey] = (paymentTotals[methodKey] || 0) + netAmount;
      });
    });

    const monthTrend = previousMonthCollected > 0
      ? ((currentMonthCollected - previousMonthCollected) / previousMonthCollected) * 100
      : currentMonthCollected > 0
        ? 100
        : 0;
    const maxWeekly = Math.max(...weeklyCollected.map((entry) => entry.total), 0);
    const methodTotal = Object.values(paymentTotals).reduce((sum, value) => sum + value, 0);
    const methodLabels: Record<string, string> = {
      BANK_TRANSFER: "Bank Transfer",
      E_TRANSFER: "Interac e-Transfer",
      CREDIT_CARD: "Credit/Debit Card",
      DEBIT_CARD: "Debit Card",
      CASH: "Cash",
      CHECK: "Cheque",
      CHEQUE: "Cheque",
      STRIPE: "Stripe",
      PAYPAL: "PayPal",
      OTHER: "Other",
    };
    const methodColors = ["bg-primary", "bg-warning", "bg-primary", "bg-success", "bg-muted-foreground", "bg-info"];
    const paymentMethods = Object.entries(paymentTotals)
      .map(([method, amount], index) => ({
        method: methodLabels[method] || method.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase()),
        amount,
        percentage: methodTotal > 0 ? Math.round((amount / methodTotal) * 100) : 0,
        color: methodColors[index % methodColors.length],
      }))
      .sort((first, second) => second.amount - first.amount);

    return {
      currentMonthCollected,
      previousMonthCollected,
      monthTrend,
      weeklyCollected: weeklyCollected.map((entry) => ({
        ...entry,
        height: maxWeekly > 0 ? Math.max(8, Math.round((entry.total / maxWeekly) * 100)) : 4,
      })),
      taxTotals,
      paymentMethods,
    };
  }, [invoices, revenueMonth, revenueYear, summaryCurrency]);

  const recentInvoiceActivities = useMemo<InvoiceActivityItem[]>(() => {
    const activities: InvoiceActivityItem[] = [];

    invoices.forEach((invoice) => {
      (invoice.payments || []).forEach((payment) => {
        const status = String(payment.status || "SUCCESSFUL").toUpperCase();
        if (["FAILED", "VOID", "VOIDED", "CANCELLED"].includes(status) || !payment.paymentDate) return;
        activities.push({
          id: `payment:${payment.id}`,
          action: Number(payment.refundAmount || 0) > 0 ? "Payment updated" : "Payment received",
          invoice: invoice.invoiceNumber,
          amount: Math.max(Number(payment.amount || 0) - Number(payment.refundAmount || 0), 0),
          currency: invoiceCurrency(invoice),
          timestamp: payment.paymentDate,
          type: "payment",
        });
      });

      if (invoice.sentAt) {
        activities.push({
          id: `sent:${invoice.id}:${invoice.sentAt}`,
          action: "Invoice sent",
          invoice: invoice.invoiceNumber,
          amount: invoice.total,
          currency: invoiceCurrency(invoice),
          timestamp: invoice.sentAt,
          type: "sent",
        });
      }

      if (invoice.createdAt) {
        activities.push({
          id: `created:${invoice.id}`,
          action: "Invoice created",
          invoice: invoice.invoiceNumber,
          amount: invoice.total,
          currency: invoiceCurrency(invoice),
          timestamp: invoice.createdAt,
          type: "created",
        });
      }
    });

    return activities
      .filter((activity) => !Number.isNaN(new Date(activity.timestamp).getTime()))
      .sort((first, second) => new Date(second.timestamp).getTime() - new Date(first.timestamp).getTime())
      .slice(0, 4);
  }, [invoices]);

  // ============================================
  // HANDLERS
  // ============================================

  const selectedInvoiceRecords = useMemo(
    () => invoices.filter((invoice) => selectedInvoices.includes(invoice.id)),
    [invoices, selectedInvoices],
  );

  // Bulk send only targets invoices the backend accepts (no payments, not Paid/Partial/Cancelled/
  // Refunded) whose client has a valid email; the rest are skipped and reported to the user.
  const bulkSendPlan = useMemo(() => {
    const sendable: Invoice[] = [];
    let closed = 0;
    let noEmail = 0;
    selectedInvoiceRecords.forEach((invoice) => {
      if (!canSendInvoiceRecord(invoice)) {
        closed += 1;
      } else if (!EMAIL_PATTERN.test((invoice.clientEmail || "").trim())) {
        noEmail += 1;
      } else {
        sendable.push(invoice);
      }
    });
    const parts: string[] = [];
    if (closed) parts.push(`${closed} paid, part-paid or cancelled`);
    if (noEmail) parts.push(`${noEmail} with no client email`);
    const skipped = closed + noEmail;
    return {
      sendable,
      skippedSummary: skipped
        ? `${skipped} selected invoice${skipped === 1 ? " will be" : "s will be"} skipped (${parts.join(", ")}).`
        : "",
    };
  }, [selectedInvoiceRecords]);

  const bulkDeletable = useMemo(
    () => selectedInvoiceRecords.filter(canDeleteInvoiceRecord),
    [selectedInvoiceRecords],
  );

  const allOnPageSelected =
    paginatedInvoices.length > 0 && paginatedInvoices.every((inv) => selectedInvoices.includes(inv.id));

  const handleSelectAll = (checked: boolean) => {
    const pageIds = paginatedInvoices.map((inv) => inv.id);
    if (checked) {
      setSelectedInvoices((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      setSelectedInvoices((prev) => prev.filter((id) => !pageIds.includes(id)));
    }
  };

  const handleSelectInvoice = (id: string, checked: boolean) => {
    if (checked) {
      setSelectedInvoices((prev) => [...prev, id]);
    } else {
      setSelectedInvoices((prev) => prev.filter((i) => i !== id));
    }
  };

  const handleBulkDelete = async () => {
    if (!canDeleteInvoices) {
      showPermissionDenied("You no longer have permission to delete invoices.");
      return;
    }

    if (selectedInvoices.length === 0) return;
    const ids = bulkDeletable.map((invoice) => invoice.id);
    const skipped = selectedInvoices.length - ids.length;
    const skippedNote = skipped
      ? ` ${skipped} selected invoice${skipped === 1 ? " is" : "s are"} not a draft without payments and will be skipped.`
      : "";
    if (ids.length === 0) {
      toast({
        title: "Nothing to delete",
        description: "Only draft invoices that were never sent or paid can be deleted.",
        variant: "destructive",
      });
      return;
    }
    if (!await confirmDialog(`Delete ${ids.length} invoice${ids.length === 1 ? "" : "s"}? This cannot be undone.${skippedNote}`)) return;
    const results = await Promise.allSettled(ids.map((id) => deleteInvoice(id)));
    const deletedIds = ids.filter((_, index) => results[index].status === "fulfilled");
    const failed = ids.length - deletedIds.length;
    if (deletedIds.length) {
      setInvoices((prev) => prev.filter((inv) => !deletedIds.includes(inv.id)));
    }
    setSelectedInvoices((prev) => prev.filter((id) => !deletedIds.includes(id)));
    if (failed === 0) {
      toast({
        title: "Deleted",
        description: `${deletedIds.length} invoice${deletedIds.length === 1 ? " has" : "s have"} been deleted.${skippedNote}`,
      });
    } else {
      const firstError = results.find((result): result is PromiseRejectedResult => result.status === "rejected")?.reason;
      toast({
        title: deletedIds.length ? "Some invoices were not deleted" : "Error",
        description: `${deletedIds.length} deleted, ${failed} failed. ${apiErrorMessage(firstError, "")}`.trim(),
        variant: "destructive",
      });
    }
  };

  const handleBulkSend = async () => {
    if (!canSendInvoices) {
      showPermissionDenied("You no longer have permission to send invoices.");
      return;
    }

    if (selectedInvoices.length === 0 || bulkSendInFlightRef.current) return;
    const plan = bulkSendPlan;
    if (plan.sendable.length === 0) {
      setBulkSendDialogOpen(false);
      toast({
        title: "Nothing to send",
        description: plan.skippedSummary || "None of the selected invoices can be sent.",
        variant: "destructive",
      });
      return;
    }
    bulkSendInFlightRef.current = true;
    setIsBulkSending(true);
    const targets = plan.sendable;
    const ids = targets.map((invoice) => invoice.id);
    let results: PromiseSettledResult<unknown>[];
    try {
      results = await Promise.allSettled(
        targets.map((invoice) => sendInvoice(invoice.id, invoice.clientEmail?.trim() || undefined)),
      );
    } finally {
      bulkSendInFlightRef.current = false;
      setIsBulkSending(false);
      setBulkSendDialogOpen(false);
    }
    const sentIds = ids.filter((_, index) => results[index].status === "fulfilled");
    const failed = ids.length - sentIds.length;
    await loadInvoices();
    setSelectedInvoices((prev) => prev.filter((id) => !sentIds.includes(id)));
    const skippedNote = plan.skippedSummary ? ` ${plan.skippedSummary}` : "";
    if (failed === 0) {
      toast({
        title: "Invoices Sent",
        description: `${sentIds.length} invoice${sentIds.length === 1 ? " was" : "s were"} emailed to the client.${skippedNote}`,
      });
    } else {
      const firstError = results.find((result): result is PromiseRejectedResult => result.status === "rejected")?.reason;
      toast({
        title: sentIds.length ? "Some invoices were not sent" : "Failed to send selected invoices",
        description: `${sentIds.length} sent, ${failed} failed. ${apiErrorMessage(firstError, "")}${skippedNote}`.trim(),
        variant: "destructive",
      });
    }
  };

  const handleExport = async () => {
    const activeStatusFilter = isMobile ? mobileStatusTab : filterStatus;
    const exportStatusMap: Record<string, string> = {
      draft: "DRAFT",
      sent: "SENT",
      viewed: "VIEWED",
      paid: "PAID",
      partial: "PARTIALLY_PAID",
      overdue: "OVERDUE",
      cancelled: "CANCELLED",
    };
    try {
      await exportInvoicesCsv({
        search: searchTerm || undefined,
        status: activeStatusFilter !== "all" ? (exportStatusMap[activeStatusFilter] as any) : undefined,
        ...getInvoiceDateRange(filterDate),
        sortBy: sortBy === "number-asc" ? "invoiceNumber" : sortBy.startsWith("amount") ? "total" : sortBy === "due-date-asc" ? "dueDate" : "issueDate",
        sortOrder: sortBy.endsWith("-asc") ? "asc" : "desc",
      });
      toast({
        title: "Exported",
        description: "Invoices exported to CSV successfully.",
      });
    } catch (error) {
      toast({
        title: "Export failed",
        description: apiErrorMessage(error, "Could not export invoices."),
        variant: "destructive",
      });
    }
  };

  const openDeleteDialog = (invoice: Invoice) => {
    if (!canDeleteInvoices) {
      showPermissionDenied("You no longer have permission to delete invoices.");
      return;
    }

    setInvoiceToDelete(invoice);
    setDeleteDialogOpen(true);
  };

  const openSendDialog = (invoice: Invoice) => {
    if (!canSendInvoices) {
      showPermissionDenied("You no longer have permission to send invoices.");
      return;
    }

    setInvoiceToSend(invoice);
    setSendDialogOpen(true);
  };

  const openPaymentDialog = (invoice: Invoice) => {
    if (!canMarkInvoicesPaid) {
      showPermissionDenied("You no longer have permission to record invoice payments.");
      return;
    }

    setInvoiceForPayment(invoice);
    setPaymentDialogOpen(true);
  };

  const handleMobileQuickAction = (invoice: Invoice) => {
    const label = getMobileQuickActionLabel(invoice, canSendInvoices, canMarkInvoicesPaid);
    if (label === "Send") {
      openSendDialog(invoice);
      return;
    }
    if (label === "Record Payment") {
      openPaymentDialog(invoice);
      return;
    }
    navigate(`/invoice/${invoice.id}`);
  };

  // ============================================
  // RENDER
  // ============================================

  const hasInvoiceFilters = filterStatus !== "all" || filterDate !== "all" || sortBy !== "date-desc" || Boolean(searchTerm);
  const activeStatusFilterValue = isMobile ? mobileStatusTab : filterStatus;
  const hasNarrowingFilters = activeStatusFilterValue !== "all" || filterDate !== "all" || Boolean(searchTerm.trim());
  const clearAllFilters = () => {
    setSearchTerm("");
    setFilterStatus("all");
    setMobileStatusTab("all");
    setFilterDate("all");
    setSortBy("date-desc");
  };
  const listEmptyState = loadError ? (
    <FinEmpty
      icon="info"
      title="Could not load invoices"
      body={loadError}
      action={
        <Button variant="outline" onClick={() => void loadInvoices()}>
          <Icon name="refresh" size={15} />
          Retry
        </Button>
      }
    />
  ) : (
    <EmptyState
      onAdd={() => navigate("/invoice/create")}
      canCreate={canCreateInvoices}
      hasFilters={hasNarrowingFilters && invoices.length > 0}
      onClearFilters={clearAllFilters}
    />
  );
  const paymentMethodTones = ["var(--accent)", "var(--amber)", "var(--teal)", "var(--green)", "var(--muted)", "var(--blue)"];
  const showingFrom = filteredInvoices.length === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const showingTo = Math.min(currentPage * pageSize, filteredInvoices.length);
  const pageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
    if (totalPages <= 5 || currentPage <= 3) return i + 1;
    if (currentPage >= totalPages - 2) return totalPages - 4 + i;
    return currentPage - 2 + i;
  });
  const pager = (
    <div className="pager">
      <span>
        Showing <b>{showingFrom}-{showingTo}</b> of <b>{filteredInvoices.length}</b>
      </span>
      {!isMobile && (
        <span className="fin-per-page">
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v));
              setCurrentPage(1);
            }}
          >
            <SelectTrigger className="w-[76px]" aria-label="Invoices per page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-md">
              {[10, 20, 50, 100].map((size) => (
                <SelectItem key={size} value={String(size)} className="rounded-md">
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          per page
        </span>
      )}
      {totalPages > 1 && (
        <div className="pager-btns">
          {!isMobile && (
            <Button variant="outline" size="sm" onClick={() => setCurrentPage(1)} disabled={currentPage === 1} aria-label="First page">
              <Icon name="chevLeft" size={15} /><Icon name="chevLeft" size={15} className="fin-dbl" />
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} aria-label="Previous page">
            <Icon name="chevLeft" size={15} />
          </Button>
          {!isMobile && pageNumbers.map((pageNum) => (
            <Button
              key={pageNum}
              variant={currentPage === pageNum ? "default" : "outline"}
              size="sm"
              onClick={() => setCurrentPage(pageNum)}
              aria-current={currentPage === pageNum ? "page" : undefined}
            >
              {pageNum}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} aria-label="Next page">
            <Icon name="chevRight" size={15} />
          </Button>
          {!isMobile && (
            <Button variant="outline" size="sm" onClick={() => setCurrentPage(totalPages)} disabled={currentPage === totalPages} aria-label="Last page">
              <Icon name="chevRight" size={15} /><Icon name="chevRight" size={15} className="fin-dbl" />
            </Button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <div
        className="fin-ptr"
        onTouchStart={isMobile ? handlers.onTouchStart : undefined}
        onTouchMove={isMobile ? handlers.onTouchMove : undefined}
        onTouchEnd={isMobile ? handlers.onTouchEnd : undefined}
      >
        <FinPage>
          <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

          {isOffline && (
            <div role="status" className="fin-alert warn">
              <Icon name="info" size={16} />
              <span>You&apos;re offline. Showing the latest loaded invoice data until the connection comes back.</span>
            </div>
          )}

          <FinHead page="/invoice">
            <Button variant="outline" size="icon" onClick={loadInvoices} aria-label="Refresh invoices" title="Refresh">
              <Icon name="refresh" size={17} className={isLoading ? "fin-spin" : undefined} />
            </Button>
            {isMobile ? (
              <Button variant="outline" size="icon" onClick={() => setIsFilterDrawerOpen(true)} aria-label="Filter invoices">
                <Icon name="filter" size={17} />
              </Button>
            ) : (
              <>
                {canCreateInvoices ? (
                  <Button variant="outline" onClick={() => setImportDialogOpen(true)}>
                    <Icon name="upload" size={16} />
                    Import
                  </Button>
                ) : null}
                <Button variant="outline" onClick={handleExport}>
                  <Icon name="download" size={16} />
                  Export
                </Button>
                {canCreateInvoices ? (
                  <Button onClick={() => navigate("/invoice/create")}>
                    <Icon name="plus" size={16} stroke={2.4} />
                    New Invoice
                  </Button>
                ) : null}
              </>
            )}
          </FinHead>

          {/* KPI strip (template Contacts `.ct-kpis`) */}
          <FinKpis
            tiles={[
              {
                id: "total",
                label: `Total Invoiced (${summaryCurrency})`,
                value: stats.total,
                format: formatSummary,
                icon: "receipt",
                tone: "var(--accent)",
                note: stats.otherCurrencyCount
                  ? `${stats.count} invoices · ${stats.otherCurrencyCount} in other currencies not included`
                  : `${stats.count} invoices`,
              },
              {
                id: "paid",
                label: "Paid",
                value: stats.paid,
                format: formatSummary,
                icon: "checkCircle",
                tone: "var(--green)",
                note: invoiceAnalytics.monthTrend !== 0
                  ? `${invoiceAnalytics.monthTrend >= 0 ? "▲" : "▼"} ${Math.round(Math.abs(invoiceAnalytics.monthTrend))}% vs last month`
                  : "Received payments",
              },
              { id: "pending", label: "Pending", value: stats.pending, format: formatSummary, icon: "clock", tone: "var(--amber)", note: "Awaiting payment" },
              {
                id: "overdue",
                label: "Overdue",
                value: stats.overdue,
                format: formatSummary,
                icon: "info",
                tone: "var(--red)",
                note: `${stats.overdueCount} invoices overdue`,
                // Mobile filters by the status tabs, desktop by the status select.
                onClick: () => (isMobile ? setMobileStatusTab("overdue") : setFilterStatus("overdue")),
              },
              {
                id: "collection",
                label: "Collection Rate",
                value: `${stats.total > 0 ? Math.round((stats.paid / stats.total) * 100) : 0}%`,
                ring: stats.total > 0 ? Math.min(1, stats.paid / stats.total) : 0,
                tone: "var(--teal)",
                note: "Payment success rate",
              },
            ]}
          />

          {isMobile ? (
            <>
              <FinCard className="ct-table-card">
                <FinToolbar>
                  <FinSearch value={searchTerm} onChange={setSearchTerm} placeholder="Search invoices..." className="grow" />
                  <Button type="button" variant="outline" onClick={() => setIsFilterDrawerOpen(true)}>
                    <Icon name="filter" size={16} />
                    Filter
                  </Button>
                </FinToolbar>
                <div className="fin-filters">
                  <Tabs value={mobileStatusTab} onValueChange={setMobileStatusTab}>
                    <TabsList className="fin-tabs">
                      {mobileStatusTabs.map((tab) => (
                        <TabsTrigger key={tab.value} value={tab.value}>
                          {tab.label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                  <p className="muted fin-hint">
                    Swipe right to view, swipe left to delete a draft (or run its quick action), and long press any invoice to start multi-select.
                  </p>
                </div>

                {selectedInvoices.length > 0 && (
                  <div className="bulkbar">
                    <span className="grow">{selectedInvoices.length} selected</span>
                    {canSendInvoices ? (
                      <Button size="sm" onClick={() => setBulkSendDialogOpen(true)} disabled={isBulkSending}>
                        <Icon name="send" size={14} />
                        Send
                      </Button>
                    ) : null}
                    {canDeleteInvoices ? (
                      <Button size="sm" variant="destructive" onClick={handleBulkDelete}>
                        <Icon name="trash" size={14} />
                        Delete
                      </Button>
                    ) : null}
                  </div>
                )}

                {isLoading ? (
                  <FinLoading label="Loading invoices..." />
                ) : filteredInvoices.length === 0 ? (
                  listEmptyState
                ) : (
                  <div className="fin-m-list">
                    {paginatedInvoices.map((invoice) => {
                      const isSelected = selectedInvoices.includes(invoice.id);
                      const card = (
                        <MobileInvoiceCard
                          invoice={invoice}
                          isSelected={isSelected}
                          onTap={() => navigate(`/invoice/${invoice.id}`)}
                          onQuickAction={() => handleMobileQuickAction(invoice)}
                          canSend={canSendInvoices}
                          canMarkPaid={canMarkInvoicesPaid}
                        />
                      );

                      // Swipe-left deletes only drafts the backend can delete; for other invoices it
                      // runs the card's quick action instead.
                      const deletable = canDeleteInvoiceRecord(invoice);
                      const quickLabel = getMobileQuickActionLabel(invoice, canSendInvoices, canMarkInvoicesPaid);
                      return canDeleteInvoices ? (
                        <SwipeActionCard
                          key={invoice.id}
                          onView={() => navigate(`/invoice/${invoice.id}`)}
                          onDelete={() => (deletable ? openDeleteDialog(invoice) : handleMobileQuickAction(invoice))}
                          onLongPress={() => handleSelectInvoice(invoice.id, !isSelected)}
                          primaryLabel="View"
                          secondaryLabel={deletable ? "Delete" : quickLabel}
                          secondaryIcon={deletable ? Trash2 : quickLabel === "Send" ? Send : quickLabel === "Record Payment" ? CreditCard : Eye}
                        >
                          {card}
                        </SwipeActionCard>
                      ) : (
                        <div key={invoice.id}>{card}</div>
                      );
                    })}
                  </div>
                )}

                {pager}
              </FinCard>

              {canCreateInvoices ? (
                <Button
                  type="button"
                  size="icon"
                  onClick={() => navigate("/invoice/create")}
                  aria-label="Create invoice"
                  className="mobile-create-fab fin-fab"
                >
                  <Icon name="plus" size={22} stroke={2.4} />
                </Button>
              ) : null}
            </>
          ) : (
          <div className="fin-split">
            {/* Main column */}
            <FinCard className="ct-table-card">
              <FinToolbar>
                <FinSearch value={searchTerm} onChange={setSearchTerm} placeholder="Search invoices..." />
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger className="w-[150px]" aria-label="Filter by status">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {statusOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterDate} onValueChange={setFilterDate}>
                  <SelectTrigger className="w-[140px]" aria-label="Filter by period">
                    <SelectValue placeholder="Period" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {dateFilterOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                        {opt.label}
                      </SelectItem>
                    ))}
                    {yearFilterOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                        Year {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={sortBy} onValueChange={(value) => setSortBy(value as InvoiceSort)}>
                  <SelectTrigger className="w-[190px]" aria-label="Sort invoices">
                    <Icon name="sort" size={15} />
                    <SelectValue placeholder="Sort invoices" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {sortOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="rounded-md">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {hasInvoiceFilters && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSearchTerm("");
                      setFilterStatus("all");
                      setFilterDate("all");
                      setSortBy("date-desc");
                    }}
                  >
                    <Icon name="close" size={14} stroke={2.4} />
                    Clear
                  </Button>
                )}
                <span className="grow" />
                <Segmented
                  size="sm"
                  iconOnly
                  label="View"
                  value={viewMode}
                  onChange={(value: "table" | "grid") => setViewMode(value)}
                  items={[
                    { value: "table", label: "Table view", icon: "list" },
                    { value: "grid", label: "Grid view", icon: "grid" },
                  ]}
                />
              </FinToolbar>

              {selectedInvoices.length > 0 && (
                <div className="bulkbar">
                  <span className="grow">{selectedInvoices.length} selected</span>
                  {canSendInvoices ? (
                    <Button size="sm" variant="outline" onClick={() => setBulkSendDialogOpen(true)} disabled={isBulkSending}>
                      <Icon name="send" size={14} />
                      Send
                    </Button>
                  ) : null}
                  {canDeleteInvoices ? (
                    <Button size="sm" variant="destructive" onClick={handleBulkDelete}>
                      <Icon name="trash" size={14} />
                      Delete
                    </Button>
                  ) : null}
                </div>
              )}

              {isLoading ? (
                <FinLoading label="Loading invoices..." />
              ) : filteredInvoices.length === 0 ? (
                listEmptyState
              ) : viewMode === "table" ? (
                <>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th className="td-menu">
                            <Checkbox
                              checked={allOnPageSelected}
                              onCheckedChange={handleSelectAll}
                              aria-label="Select all invoices on this page"
                            />
                          </th>
                          <th>Invoice</th>
                          <th>Client</th>
                          <th>Due Date</th>
                          <th>Status</th>
                          <th className="num">Amount</th>
                          <th className="num">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        <AnimatePresence>
                          {paginatedInvoices.map((invoice) => (
                            <InvoiceRow
                              key={invoice.id}
                              invoice={invoice}
                              isSelected={selectedInvoices.includes(invoice.id)}
                              onSelect={(checked) => handleSelectInvoice(invoice.id, checked)}
                              onView={() => navigate(`/invoice/${invoice.id}`)}
                              onEdit={() => navigate(`/invoice/${invoice.id}/edit`)}
                              onDelete={() => openDeleteDialog(invoice)}
                              onSend={() => openSendDialog(invoice)}
                              onDownload={() => handleDownloadPDF(invoice)}
                              onSaveDocument={() => handleSavePdfToDocuments(invoice)}
                              onDuplicate={() => handleDuplicate(invoice)}
                              onRecordPayment={() => openPaymentDialog(invoice)}
                              onPrint={() => handlePrintInvoice(invoice)}
                              onHistory={() => navigate(`/invoice/${invoice.id}#activity`)}
                              pendingAction={pendingActions[invoice.id]}
                              canUpdate={canUpdateInvoices}
                              canDelete={canDeleteInvoices}
                              canSend={canSendInvoices}
                              canMarkPaid={canMarkInvoicesPaid}
                              canCreate={canCreateInvoices}
                            />
                          ))}
                        </AnimatePresence>
                      </tbody>
                    </table>
                  </div>
                  {pager}
                </>
              ) : (
                <>
                  <div className="co-grid">
                    {paginatedInvoices.map((invoice) => (
                      <InvoiceCard
                        key={invoice.id}
                        invoice={invoice}
                        isSelected={selectedInvoices.includes(invoice.id)}
                        onSelect={(checked) => handleSelectInvoice(invoice.id, checked)}
                        onView={() => navigate(`/invoice/${invoice.id}`)}
                        onEdit={() => navigate(`/invoice/${invoice.id}/edit`)}
                        onDelete={() => openDeleteDialog(invoice)}
                        onSend={() => openSendDialog(invoice)}
                        onDownload={() => handleDownloadPDF(invoice)}
                        onPrint={() => handlePrintInvoice(invoice)}
                        pendingAction={pendingActions[invoice.id]}
                        canUpdate={canUpdateInvoices}
                        canDelete={canDeleteInvoices}
                        canSend={canSendInvoices}
                      />
                    ))}
                  </div>
                  {pager}
                </>
              )}
            </FinCard>

            {/* Right rail */}
            <div className="fin-rail">
              {/* Revenue */}
              <FinCard
                title="Revenue"
                d={520}
                actions={
                  <>
                    <Select value={String(revenueMonth)} onValueChange={(v) => setRevenueMonth(Number(v))}>
                      <SelectTrigger className="fin-mini-select w-[76px]" aria-label="Revenue month">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {monthOptions.map(m => (
                          <SelectItem key={m.value} value={String(m.value)} className="text-xs rounded-md">{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={String(revenueYear)} onValueChange={(v) => setRevenueYear(Number(v))}>
                      <SelectTrigger className="fin-mini-select w-[80px]" aria-label="Revenue year">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {yearFilterOptions.map(y => (
                          <SelectItem key={y.value} value={y.value.replace("year:", "")} className="text-xs rounded-md">{y.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                }
              >
                <div className="fin-rev">
                  <strong>{formatSummary(invoiceAnalytics.currentMonthCollected)}</strong>
                  <small>Collected</small>
                  <span className={cn("fin-rev-trend", invoiceAnalytics.monthTrend >= 0 ? "fin-text-green" : "fin-text-red")}>
                    <Icon name={invoiceAnalytics.monthTrend >= 0 ? "arrowUpRight" : "arrowDownRight"} size={14} />
                    {invoiceAnalytics.previousMonthCollected > 0
                      ? `${invoiceAnalytics.monthTrend >= 0 ? "+" : "-"}${Math.abs(invoiceAnalytics.monthTrend).toFixed(0)}% from last month`
                      : invoiceAnalytics.currentMonthCollected > 0
                        ? "New collections this month"
                        : "No collections this month"}
                  </span>
                </div>
                <div className="fin-bars" role="list" aria-label="Collected this week">
                  {invoiceAnalytics.weeklyCollected.map((entry, index) => (
                    <div
                      key={index}
                      role="listitem"
                      tabIndex={0}
                      aria-label={`${entry.dayName}: ${formatSummary(entry.total)} collected`}
                      title={`${entry.dayName}: ${formatSummary(entry.total)}`}
                      data-active={activeWeekBar === index ? "true" : undefined}
                      // Hover, tap (click) and keyboard focus all show the day's amount below the bars.
                      onMouseEnter={() => setActiveWeekBar(index)}
                      onMouseLeave={(event) => {
                        if (document.activeElement !== event.currentTarget) setActiveWeekBar(null);
                      }}
                      onFocus={() => setActiveWeekBar(index)}
                      onClick={() => setActiveWeekBar(index)}
                      onBlur={() => setActiveWeekBar((current) => (current === index ? null : current))}
                      className={cn(
                        "fin-bars-col cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]",
                        index === 6 && "hl",
                        activeWeekBar === index && "[&_i]:!bg-[color:var(--accent)]",
                      )}
                    >
                      <span className="fin-bars-track" aria-hidden="true">
                        <i style={{ height: `${entry.height}%` }} />
                      </span>
                      <small aria-hidden="true">{entry.label}</small>
                    </div>
                  ))}
                </div>
                {/* Visible readout for touch and keyboard users; screen readers get each bar's aria-label. */}
                <p className="mt-2 min-h-[18px] text-xs text-[color:var(--muted)]" aria-hidden="true" data-testid="weekly-bars-readout">
                  {activeWeekBar !== null && invoiceAnalytics.weeklyCollected[activeWeekBar] ? (
                    <>
                      {invoiceAnalytics.weeklyCollected[activeWeekBar].dayName}:{" "}
                      <strong className="font-semibold text-[color:var(--ink)]">
                        {formatSummary(invoiceAnalytics.weeklyCollected[activeWeekBar].total)}
                      </strong>
                    </>
                  ) : (
                    <>
                      This week:{" "}
                      <strong className="font-semibold text-[color:var(--ink)]">
                        {formatSummary(invoiceAnalytics.weeklyCollected.reduce((sum, entry) => sum + entry.total, 0))}
                      </strong>
                      {" · Tap or focus a bar for the day"}
                    </>
                  )}
                </p>
              </FinCard>

              {/* Canadian Tax Summary */}
              <FinCard title="Taxes" actions={<span className="muted fin-card-note">From invoices</span>} d={580}>
                <div className="fin-dl fin-tax-grid">
                  {[
                    { label: "GST", amount: invoiceAnalytics.taxTotals.GST, tone: "var(--accent)" },
                    { label: "PST", amount: invoiceAnalytics.taxTotals.PST, tone: "var(--amber)" },
                    { label: "HST", amount: invoiceAnalytics.taxTotals.HST, tone: "var(--teal)" },
                    { label: "QST / Other", amount: invoiceAnalytics.taxTotals.QST + invoiceAnalytics.taxTotals.Other, tone: "var(--muted)" },
                  ].map((taxItem) => (
                    <div key={taxItem.label} className="fin-inset">
                      <small>{taxItem.label}</small>
                      <strong style={{ color: taxItem.tone }}>{formatSummary(taxItem.amount)}</strong>
                    </div>
                  ))}
                </div>
              </FinCard>

              {/* Overdue Invoices Alert */}
              {stats.overdueCount > 0 && (
                <div className="fin-alert danger">
                  <Icon name="info" size={18} />
                  <div className="fin-insight-text">
                    <strong>Overdue Invoices</strong>
                    <span>
                      {stats.overdueCount} invoice{stats.overdueCount > 1 ? "s" : ""} overdue totaling{" "}
                      <b>{formatSummary(stats.overdue)}</b>
                    </span>
                    <Button size="sm" variant="destructive" className="fin-alert-btn" onClick={() => setFilterStatus("overdue")}>
                      View Overdue
                    </Button>
                  </div>
                </div>
              )}

              {/* Quick Actions */}
              <FinCard title="Quick Actions" d={640}>
                <div className="fin-quick">
                  {[
                    canCreateInvoices ? { icon: "plus", label: "Create Invoice", tone: "var(--accent)", action: () => navigate("/invoice/create") } : null,
                    { icon: "file", label: "Create Proposal", tone: "var(--amber)", action: () => navigate("/proposals?action=create") },
                    canMarkInvoicesPaid
                      ? {
                          icon: "dollar",
                          label: "Record Payment",
                          tone: "var(--green)",
                          action: () => {
                            const candidates = invoices.filter((inv) => inv.status !== "Paid" && inv.status !== "Cancelled");
                            if (candidates.length === 0) {
                              toast({
                                title: "No unpaid invoices",
                                description: "There are no invoices ready for payment.",
                              });
                              return;
                            }
                            setInvoiceForPayment(null);
                            setPaymentDialogOpen(true);
                          },
                        }
                      : null,
                    { icon: "chart", label: "Generate Report", tone: "var(--teal)", action: () => navigate("/reports/revenue") },
                    { icon: "gear", label: "Billing Settings", tone: "var(--muted)", action: () => navigate("/settings/billing") },
                  ].filter((action): action is { icon: string; label: string; tone: string; action: () => void } => Boolean(action)).map((action) => (
                    <button key={action.label} type="button" className="fin-quick-item" onClick={action.action}>
                      <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": action.tone } as CSSProperties}>
                        <Icon name={action.icon} size={17} />
                      </span>
                      <span className="grow">{action.label}</span>
                      <Icon name="chevRight" size={15} />
                    </button>
                  ))}
                </div>
              </FinCard>

              {/* Recent Activity */}
              <FinCard
                title="Recent Activity"
                d={700}
                actions={
                  <Button variant="link" onClick={() => navigate("/notifications")} title="Open the notifications page">
                    All notifications
                  </Button>
                }
              >
                <div className="fin-activity">
                  {recentInvoiceActivities.map((activity) => {
                    const typeIcons: Record<string, { icon: string; tone: string }> = {
                      payment: { icon: "checkCircle", tone: "var(--green)" },
                      sent: { icon: "send", tone: "var(--blue)" },
                      created: { icon: "plus", tone: "var(--accent)" },
                    };
                    const { icon, tone } = typeIcons[activity.type];

                    return (
                      <div key={activity.id} className="fin-activity-item">
                        <span className="ct-kpi-ic fin-row-ic" style={{ "--kc": tone } as CSSProperties}>
                          <Icon name={icon} size={15} />
                        </span>
                        <div className="person-text grow">
                          <strong>{activity.action}</strong>
                          <small>
                            <span className="fin-text-accent">{activity.invoice}</span> · {formatCurrency(activity.amount, activity.currency)}
                          </small>
                        </div>
                        <small className="muted nowrap">{getRelativeTime(activity.timestamp)}</small>
                      </div>
                    );
                  })}
                  {recentInvoiceActivities.length === 0 ? (
                    <p className="muted fin-hint">No invoice activity yet.</p>
                  ) : null}
                </div>
              </FinCard>

              {/* Payment Methods Summary */}
              <FinCard title="Payment Methods" d={760}>
                <div className="fin-methods">
                  {(invoiceAnalytics.paymentMethods.length > 0 ? invoiceAnalytics.paymentMethods : [
                    { method: "No payments recorded", percentage: 0, amount: 0, color: "" },
                  ]).map((item, index) => (
                    <div key={index} className="fin-method">
                      <div className="fin-method-head">
                        <span className="muted">{item.method}</span>
                        <strong>
                          {item.percentage}% · {formatSummary(item.amount)}
                        </strong>
                      </div>
                      <Progress value={item.percentage} color={paymentMethodTones[index % paymentMethodTones.length]} />
                    </div>
                  ))}
                </div>
              </FinCard>

              {/* Pro Tip */}
              <div className="fin-alert">
                <Icon name="sparkle" size={16} />
                <div className="fin-insight-text">
                  <strong>Payment Reminders</strong>
                  <span>Sent invoices automatically email the client&apos;s primary address 2 days before, 1 day before, and on the due date.</span>
                  <Button variant="link" className="fin-alert-btn" onClick={() => navigate("/settings/notifications")}>
                    Notification Settings →
                  </Button>
                </div>
              </div>
            </div>
          </div>
          )}
        </FinPage>
      </div>

        <Drawer open={isMobile && isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
          <DrawerContent className="max-h-[85dvh] rounded-t-[24px] border-none bg-card px-0">
            <DrawerHeader className="px-5 pb-2 text-left">
              <DrawerTitle className="text-foreground">Filter Invoices</DrawerTitle>
              <DrawerDescription>
                Refine the invoice list by status, time period and sort order, or import and export invoices.
              </DrawerDescription>
            </DrawerHeader>
            <div className="space-y-5 px-5 pb-6 pt-2">
              <div className="space-y-2">
                <label htmlFor="invoice-mobile-status" className="text-sm font-medium text-muted-foreground">Status</label>
                <Select value={mobileStatusTab} onValueChange={setMobileStatusTab}>
                  <SelectTrigger id="invoice-mobile-status" className="h-11 rounded-xl border-border">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {statusOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label htmlFor="invoice-mobile-period" className="text-sm font-medium text-muted-foreground">Date range</label>
                <Select value={filterDate} onValueChange={setFilterDate}>
                  <SelectTrigger id="invoice-mobile-period" className="h-11 rounded-xl border-border">
                    <SelectValue placeholder="Period" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {dateFilterOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                    {yearFilterOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        Year {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label htmlFor="invoice-mobile-sort" className="text-sm font-medium text-muted-foreground">Sort invoices</label>
                <Select value={sortBy} onValueChange={(value) => setSortBy(value as InvoiceSort)}>
                  <SelectTrigger id="invoice-mobile-sort" className="h-11 rounded-xl border-border">
                    <SelectValue placeholder="Sort invoices" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {sortOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-muted-foreground">Export</label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleExport}
                  className="h-11 w-full rounded-xl border-border"
                >
                  <Download size={16} className="mr-2" />
                  Export current results
                </Button>
              </div>

              {canCreateInvoices ? (
                <div className="space-y-2">
                  <label className="text-sm font-medium text-muted-foreground">Import</label>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setIsFilterDrawerOpen(false);
                      setImportDialogOpen(true);
                    }}
                    className="h-11 w-full rounded-xl border-border"
                  >
                    <Upload size={16} className="mr-2" />
                    Import CSV or PDFs
                  </Button>
                </div>
              ) : null}
            </div>
            <DrawerFooter className="border-t border-border bg-card px-5 pb-6 pt-4">
              <Button
                type="button"
                variant="outline"
                className="h-11 rounded-xl"
                onClick={() => {
                  setFilterDate("all");
                  setSortBy("date-desc");
                  setMobileStatusTab("all");
                  setSearchTerm("");
                  setIsFilterDrawerOpen(false);
                }}
              >
                Clear filters
              </Button>
              <Button
                type="button"
                className="h-11 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active"
                onClick={() => setIsFilterDrawerOpen(false)}
              >
                Apply
              </Button>
            </DrawerFooter>
          </DrawerContent>
        </Drawer>

        {/* ============================================ */}
        {/* DIALOGS */}
        {/* ============================================ */}

        <InvoiceImportDialog
          open={importDialogOpen}
          onOpenChange={setImportDialogOpen}
          onImported={loadInvoices}
        />

        <DuplicateInvoiceDialog
          open={duplicateTarget !== null}
          invoiceNumber={duplicateTarget?.invoiceNumber}
          onOpenChange={(open) => {
            if (!open) setDuplicateTarget(null);
          }}
          onSaveNow={() => {
            if (duplicateTarget) void duplicateInvoiceNow(duplicateTarget);
          }}
          onOpenDraft={() => {
            if (duplicateTarget) openDuplicateDraft(duplicateTarget);
          }}
        />

        {/* Delete Confirmation Dialog */}
        <AlertDialog
          open={deleteDialogOpen}
          onOpenChange={(open) => {
            if (!isDeleting) setDeleteDialogOpen(open);
          }}
        >
          <AlertDialogContent className="rounded-md">
            <AlertDialogHeader>
              <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
                <Trash2 size={24} className="text-destructive" />
              </div>
              <AlertDialogTitle className="text-center text-foreground">
                Delete Invoice
              </AlertDialogTitle>
              <AlertDialogDescription className="text-center">
                Are you sure you want to delete invoice{" "}
                <span className="font-semibold text-foreground">
                  {invoiceToDelete?.invoiceNumber}
                </span>
                ? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-3 sm:justify-center">
              <AlertDialogCancel className="rounded-md" disabled={isDeleting}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  // Keep the dialog open (showing "Deleting...") until the request finishes.
                  event.preventDefault();
                  void handleDeleteInvoice();
                }}
                disabled={isDeleting}
                className="bg-destructive hover:bg-destructive rounded-md"
              >
                {isDeleting ? (
                  <>
                    <Loader2 size={16} className="animate-spin mr-2" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 size={16} className="mr-2" />
                    Delete Invoice
                  </>
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Bulk Send Confirmation Dialog */}
        <AlertDialog
          open={bulkSendDialogOpen}
          onOpenChange={(open) => {
            if (!isBulkSending) setBulkSendDialogOpen(open);
          }}
        >
          <AlertDialogContent className="rounded-md">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-center text-foreground">
                {bulkSendPlan.sendable.length > 0
                  ? `Send ${bulkSendPlan.sendable.length} invoice${bulkSendPlan.sendable.length === 1 ? "" : "s"}?`
                  : "No invoices can be sent"}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-center">
                {bulkSendPlan.sendable.length > 0 ? (
                  <>
                    Send {bulkSendPlan.sendable.length} invoice{bulkSendPlan.sendable.length === 1 ? "" : "s"} to{" "}
                    {bulkSendPlan.sendable.length === 1 ? "its client" : "their clients"} by email? Each client will receive an
                    email immediately.
                  </>
                ) : null}
                {bulkSendPlan.skippedSummary ? (
                  <span className="mt-2 block font-medium text-foreground">{bulkSendPlan.skippedSummary}</span>
                ) : null}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-3 sm:justify-center">
              <AlertDialogCancel className="rounded-md" disabled={isBulkSending}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={(event) => {
                  event.preventDefault();
                  void handleBulkSend();
                }}
                disabled={isBulkSending || bulkSendPlan.sendable.length === 0}
                className="rounded-md"
              >
                {isBulkSending ? (
                  <>
                    <Loader2 size={16} className="animate-spin mr-2" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Icon name="send" size={16} className="mr-2" />
                    Send {bulkSendPlan.sendable.length === 1 ? "Invoice" : "Invoices"}
                  </>
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Record Payment Dialog */}
        <RecordPaymentDialog
          isOpen={paymentDialogOpen}
          onClose={() => {
            setPaymentDialogOpen(false);
            setInvoiceForPayment(null);
          }}
          invoice={invoiceForPayment}
          invoices={invoices}
          onSubmit={handleRecordPayment}
        />

        {/* Send Invoice Dialog */}
        <SendInvoiceDialog
          isOpen={sendDialogOpen}
          onClose={() => {
            setSendDialogOpen(false);
            setInvoiceToSend(null);
          }}
          invoice={invoiceToSend}
          onSend={handleSendInvoice}
        />
    </>
  );
};

export default InvoicePage;
