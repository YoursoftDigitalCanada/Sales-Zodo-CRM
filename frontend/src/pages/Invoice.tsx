// src/pages/InvoicePage.tsx
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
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
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { NotificationBell } from "@/components/NotificationBell";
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
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  ListCardSkeleton,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import {
  Bell,
  Plus,
  Loader2,
  Eye,
  Pencil,
  Trash2,
  Search,
  User,
  Users,
  Building2,
  MoreHorizontal,
  MoreVertical,
  Filter,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Upload,
  RefreshCw,
  X,
  Sparkles,
  ArrowUpDown,
  Copy,
  ExternalLink,
  Calendar,
  Star,
  StarOff,
  Clock,
  FileSpreadsheet,
  FileText,
  Columns,
  CalendarDays,
  DollarSign,
  TrendingUp,
  TrendingDown,
  ArrowUp,
  ArrowDown,
  Activity,
  Zap,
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
  PiggyBank,
  CircleDot,
  BadgeCheck,
  FileDown,
  FilePlus,
  History,
  AlertTriangle,
  IndianRupee,
  Hash,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";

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
  timestamp: string;
  type: "payment" | "sent" | "created";
}

interface AppUser {
  firstName: string;
  lastName: string;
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

const paymentMethodMap: Record<string, "CASH" | "CREDIT_CARD" | "CHECK" | "BANK_TRANSFER" | "E_TRANSFER" | "OTHER"> = {
  cash: "CASH",
  card: "CREDIT_CARD",
  cheque: "CHECK",
  bank_transfer: "BANK_TRANSFER",
  e_transfer: "E_TRANSFER",
  upi: "E_TRANSFER",
};

// ============================================
// UTILITY FUNCTIONS
// ============================================

const getInitials = (name: string) => {
  if (!name) return "??";
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const formatCurrency = (amount?: number, currency = "CAD") => {
  if (amount === undefined || amount === null) return "$0";
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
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
  return date.toLocaleDateString("en-IN", {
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

const getStatusConfig = (status: string) => {
  const configs: Record<string, { bg: string; text: string; dot: string; icon: LucideIcon }> = {
    draft: { bg: "bg-subtle", text: "text-muted-foreground", dot: "bg-muted-foreground", icon: FileText },
    sent: { bg: "bg-info", text: "text-primary", dot: "bg-primary", icon: Send },
    viewed: { bg: "bg-primary", text: "text-primary", dot: "bg-primary", icon: Eye },
    paid: { bg: "bg-success", text: "text-success", dot: "bg-success", icon: CheckCircle2 },
    partial: { bg: "bg-warning", text: "text-warning", dot: "bg-warning", icon: Clock3 },
    overdue: { bg: "bg-destructive", text: "text-destructive", dot: "bg-destructive", icon: AlertTriangle },
    cancelled: { bg: "bg-subtle", text: "text-muted-foreground", dot: "bg-muted-foreground", icon: XCircle },
  };
  return configs[status?.toLowerCase()] || configs.draft;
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
    clientName: inv?.client?.clientName || inv?.clientName || "Unknown Client",
    clientEmail: inv?.client?.primaryEmail || inv?.clientEmail || "",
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

const readText = (value: unknown) => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
};

const mapInvoiceToPrintableDocument = (invoice: any) => {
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
  const amountDue = Number(invoice?.amountDue ?? total - amountPaid) || 0;

  return {
    invoiceNumber: readText(invoice?.invoiceNumber),
    invoiceDate: readText(invoice?.issueDate || invoice?.invoiceDate || invoice?.createdAt),
    dueDate: readText(invoice?.dueDate),
    currency,
    amountDue,
    amountDueLabel: "Amount Due",
    brandName: readText(invoice?.businessName) || "Your Business",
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
    notes: readText(invoice?.notes),
    terms: readText(invoice?.terms),
  };
};

// ============================================
// STAT CARD COMPONENT
// ============================================

const StatCard = ({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
  trend,
  delay = 0,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  color: "teal" | "gold" | "navy" | "purple" | "green" | "red" | "blue";
  trend?: { value: number; positive: boolean };
  delay?: number;
}) => {
  const colorClasses = {
    teal: { bg: "bg-primary", light: "bg-primary/10", text: "text-primary" },
    gold: { bg: "bg-warning", light: "bg-warning/10", text: "text-warning" },
    navy: { bg: "bg-background", light: "bg-background/10", text: "text-foreground" },
    purple: { bg: "bg-primary", light: "bg-primary/10", text: "text-primary" },
    green: { bg: "bg-success", light: "bg-success/10", text: "text-success" },
    red: { bg: "bg-destructive", light: "bg-destructive/10", text: "text-destructive" },
    blue: { bg: "bg-primary", light: "bg-primary/10", text: "text-info" },
  };

  const colors = colorClasses[color];


  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className="relative bg-card rounded-card p-[18px] border border-border hover:border-primary/30 hover:shadow-lg transition-all overflow-hidden group"
    >
      <div className={cn("absolute -right-4 -top-4 w-20 h-20 rounded-full opacity-10 group-hover:opacity-20 transition-all", colors.bg)} />

      <div className="relative flex items-start justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-1">{title}</p>
          <div className="flex items-baseline gap-2">
            <p className="text-xl sm:text-2xl font-bold text-foreground">{value}</p>
            {trend && (
              <span className={cn(
                "flex items-center text-xs font-semibold",
                trend.positive ? "text-success" : "text-destructive"
              )}>
                {trend.positive ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                {trend.value}%
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
        </div>
        <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", colors.light)}>
          <Icon size={18} className={colors.text} />
        </div>
      </div>
    </motion.div>
  );
};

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
}: {
  invoice: Invoice;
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
  const statusConfig = getStatusConfig(invoice.status);
  const StatusIcon = statusConfig.icon;
  const overdue = isOverdue(invoice.dueDate, invoice.status);
  const daysUntilDue = getDaysUntilDue(invoice.dueDate);
  const amountDue = getInvoiceOutstandingAmount(invoice);

  return (
    <motion.tr
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={cn(
        "group hover:bg-background/80 transition-colors cursor-pointer border-b border-border last:border-0",
        isSelected && "bg-primary/5"
      )}
      onClick={onView}
    >
      {/* Checkbox */}
      <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={isSelected}
          onCheckedChange={onSelect}
          className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      </td>

      {/* Invoice Number */}
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          <div className={cn(
            "w-10 h-10 rounded-md flex items-center justify-center",
            overdue ? "bg-destructive" : "bg-primary/10"
          )}>
            <Receipt size={18} className={overdue ? "text-destructive" : "text-primary"} />
          </div>
          <div>
            <p className="font-semibold text-foreground group-hover:text-primary transition-colors">
              {invoice.invoiceNumber}
            </p>
            <p className="text-xs text-muted-foreground">{formatDate(invoice.invoiceDate)}</p>
          </div>
        </div>
      </td>

      {/* Client */}
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-subtle flex items-center justify-center text-foreground text-xs font-semibold">
            {getInitials(invoice.clientName)}
          </div>
          <div>
            <p className="text-sm font-medium text-border">{invoice.clientName}</p>
            {invoice.clientEmail && (
              <p className="text-xs text-muted-foreground">{invoice.clientEmail}</p>
            )}
          </div>
        </div>
      </td>

      {/* Due Date */}
      <td className="py-4 px-4">
        <div className={cn(
          "flex items-center gap-2",
          overdue ? "text-destructive" : "text-muted-foreground"
        )}>
          <CalendarDays size={14} className={overdue ? "text-destructive" : "text-muted-foreground"} />
          <div>
            <p className="text-sm">{invoice.dueDate ? formatDate(invoice.dueDate) : "-"}</p>
            {daysUntilDue !== null && invoice.status !== "Paid" && (
              <p className={cn(
                "text-xs",
                overdue ? "text-destructive font-semibold" : "text-muted-foreground"
              )}>
                {overdue
                  ? `${Math.abs(daysUntilDue)} days overdue`
                  : daysUntilDue === 0
                    ? "Due today"
                    : `Due in ${daysUntilDue} days`}
              </p>
            )}
          </div>
        </div>
      </td>

      {/* Status */}
      <td className="py-4 px-4">
        <span className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold",
          overdue && invoice.status !== "Paid" ? "bg-destructive text-destructive" : statusConfig.bg,
          overdue && invoice.status !== "Paid" ? "" : statusConfig.text
        )}>
          {overdue && invoice.status !== "Paid" ? (
            <AlertTriangle size={12} />
          ) : (
            <StatusIcon size={12} />
          )}
          {overdue && invoice.status !== "Paid" ? "Overdue" : invoice.status}
        </span>
      </td>

      {/* Amount */}
      <td className="py-4 px-4 text-right">
        <div>
          <p className="font-bold text-foreground">{formatCurrency(invoice.total)}</p>
          {invoice.amountPaid && invoice.amountPaid > 0 && invoice.amountPaid < invoice.total && (
            <p className="text-xs text-warning">
              Due: {formatCurrency(amountDue)}
            </p>
          )}
        </div>
      </td>

      {/* Actions */}
      <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {canSend && invoice.status === "Draft" && (
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={onSend}
              className="p-2 rounded-md hover:bg-primary/10 text-primary transition-colors"
              title="Send Invoice"
            >
              <Send size={16} />
            </motion.button>
          )}
          {canMarkPaid && (invoice.status === "Sent" || invoice.status === "Partial" || invoice.status === "Overdue") && (
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={onRecordPayment}
              className="p-2 rounded-md hover:bg-success text-success transition-colors"
              title="Record Payment"
            >
              <CreditCard size={16} />
            </motion.button>
          )}
          <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={onDownload}
            className="p-2 rounded-md hover:bg-brand-hover text-muted-foreground transition-colors"
            title="Download PDF"
          >
            <FileDown size={16} />
          </motion.button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="p-2 rounded-md hover:bg-brand-hover text-muted-foreground transition-colors">
                <MoreVertical size={16} />
              </button>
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
                <DropdownMenuItem onClick={onDuplicate} className="rounded-md">
                  <Copy size={14} className="mr-2" />
                  Duplicate
                </DropdownMenuItem>
              ) : null}
              {(canUpdate || canCreate) ? <DropdownMenuSeparator /> : null}
              {canSend ? (
                <DropdownMenuItem onClick={onSend} className="rounded-md">
                  <Send size={14} className="mr-2" />
                  Send Invoice
                </DropdownMenuItem>
              ) : null}
              {canMarkPaid ? (
                <DropdownMenuItem onClick={onRecordPayment} className="rounded-md">
                  <CreditCard size={14} className="mr-2" />
                  Record Payment
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={onDownload} className="rounded-md">
                <FileDown size={14} className="mr-2" />
                Download PDF
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onSaveDocument} className="rounded-md">
                <FileText size={14} className="mr-2" />
                Save PDF to Documents
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPrint} className="rounded-md">
                <Printer size={14} className="mr-2" />
                Print
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onHistory} className="rounded-md">
                <History size={14} className="mr-2" />
                View History
              </DropdownMenuItem>
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="rounded-md text-destructive focus:text-destructive focus:bg-destructive"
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
}: {
  invoice: Invoice;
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
  const statusConfig = getStatusConfig(invoice.status);
  const StatusIcon = statusConfig.icon;
  const overdue = isOverdue(invoice.dueDate, invoice.status);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      whileHover={{ y: -4 }}
      className={cn(
        "bg-card rounded-card border border-border overflow-hidden cursor-pointer group",
        "hover:border-primary/30 hover:shadow-lg  transition-all",
        isSelected && "border-primary bg-primary/5",
        overdue && "border-destructive"
      )}
      onClick={onView}
    >
      {/* Status Bar */}
      <div className={cn(
        "h-1",
        overdue ? "bg-destructive" : statusConfig.dot.replace("bg-", "bg-")
      )} />

      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <Checkbox
              checked={isSelected}
              onCheckedChange={onSelect}
              onClick={(e) => e.stopPropagation()}
              className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
            />
            <div className={cn(
              "w-11 h-11 rounded-md flex items-center justify-center",
              overdue ? "bg-destructive" : "bg-subtle"
            )}>
              <Receipt size={20} className={overdue ? "text-destructive" : "text-primary"} />
            </div>
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
              <button className="p-1.5 rounded-md hover:bg-brand-hover text-muted-foreground opacity-0 group-hover:opacity-100 transition-all">
                <MoreHorizontal size={16} />
              </button>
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
              {canSend ? (
                <DropdownMenuItem onClick={onSend} className="rounded-md">
                  <Send size={14} className="mr-2" />
                  Send
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem onClick={onDownload} className="rounded-md">
                <FileDown size={14} className="mr-2" />
                Download
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onPrint} className="rounded-md">
                <Printer size={14} className="mr-2" />
                Print
              </DropdownMenuItem>
              {canDelete ? (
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

        {/* Invoice Info */}
        <div className="mb-3">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="font-bold text-foreground group-hover:text-primary transition-colors">
              {invoice.invoiceNumber}
            </h3>
            <span className={cn(
              "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold",
              overdue && invoice.status !== "Paid" ? "bg-destructive text-destructive" : statusConfig.bg,
              overdue && invoice.status !== "Paid" ? "" : statusConfig.text
            )}>
              {overdue && invoice.status !== "Paid" ? (
                <AlertTriangle size={10} />
              ) : (
                <StatusIcon size={10} />
              )}
              {overdue && invoice.status !== "Paid" ? "Overdue" : invoice.status}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">{formatDate(invoice.invoiceDate)}</p>
        </div>

        {/* Client */}
        <div className="flex items-center gap-2 mb-4">
          <div className="w-7 h-7 rounded-md bg-subtle flex items-center justify-center text-muted-foreground text-xs font-semibold">
            {getInitials(invoice.clientName)}
          </div>
          <span className="text-sm text-muted-foreground">{invoice.clientName}</span>
        </div>

        {/* Amount */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div>
            <p className="text-xs text-muted-foreground">Total Amount</p>
            <p className="text-lg font-bold text-foreground">{formatCurrency(invoice.total)}</p>
          </div>
          {invoice.dueDate && (
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Due Date</p>
              <p className={cn(
                "text-sm font-medium",
                overdue ? "text-destructive" : "text-muted-foreground"
              )}>
                {formatDate(invoice.dueDate)}
              </p>
            </div>
          )}
        </div>

        {/* Quick Actions */}
        <div
          className="flex gap-2 mt-4 pt-4 border-t border-border"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="sm"
            onClick={onSend}
            className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md h-9"
          >
            <Send size={14} className="mr-1.5" />
            Send
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onDownload}
            className="flex-1 rounded-md h-9 border-border"
          >
            <FileDown size={14} className="mr-1.5" />
            PDF
          </Button>
        </div>
      </div>
    </motion.div>
  );
};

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
  const statusConfig = getStatusConfig(overdue && invoice.status !== "Paid" ? "overdue" : invoice.status);
  const StatusIcon = statusConfig.icon;
  const amountDue = getInvoiceOutstandingAmount(invoice);
  const quickActionLabel =
    invoice.status === "Draft" && canSend
      ? "Send"
      : ["Sent", "Partial", "Overdue"].includes(invoice.status) && canMarkPaid
        ? "Record Payment"
        : "View";

  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={onTap}
      className={cn(
        "w-full rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-all",
        isSelected && "border-primary bg-primary/5"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", overdue ? "bg-destructive" : "bg-primary/10")}>
            <Receipt size={18} className={overdue ? "text-destructive" : "text-primary"} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{invoice.invoiceNumber}</p>
            <p className="truncate text-sm text-muted-foreground">{invoice.clientName}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Due {invoice.dueDate ? formatDate(invoice.dueDate) : "-"}
            </p>
          </div>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold",
            statusConfig.bg,
            statusConfig.text
          )}
        >
          <StatusIcon size={11} />
          {overdue && invoice.status !== "Paid" ? "Overdue" : invoice.status}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Amount</p>
          <p className="mt-1 text-base font-semibold text-foreground">{formatCurrency(invoice.total, invoice.currency)}</p>
        </div>
        <div className="rounded-xl bg-background px-3 py-2">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Outstanding</p>
          <p className={cn("mt-1 text-base font-semibold", amountDue > 0 ? "text-foreground" : "text-success")}>
            {formatCurrency(amountDue, invoice.currency)}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">Invoice date</p>
          <p className="truncate text-sm font-medium text-muted-foreground">{formatDate(invoice.invoiceDate)}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={quickActionLabel === "View" ? "outline" : "default"}
          onClick={(event) => {
            event.stopPropagation();
            onQuickAction();
          }}
          className={cn(
            "h-9 shrink-0 rounded-xl px-3",
            quickActionLabel === "View"
              ? "border-border"
              : "bg-primary text-primary-foreground hover:bg-brand-active"
          )}
        >
          {quickActionLabel}
        </Button>
      </div>
    </motion.button>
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
  onSubmit: (invoiceId: string, amount: number, method: string, notes: string) => void;
}) => {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bank_transfer");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");

  const availableInvoices = useMemo(
    () => invoices.filter((entry) => entry.status !== "Paid" && entry.status !== "Cancelled"),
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

  useEffect(() => {
    if (selectedInvoice) {
      setAmount(String(amountDue));
    }
  }, [selectedInvoice, amountDue]);

  const handleSubmit = async () => {
    if (!selectedInvoice) return;
    setIsSubmitting(true);
    await onSubmit(selectedInvoice.id, parseFloat(amount), method, notes);
    setIsSubmitting(false);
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
    { value: "card", label: "Credit/Debit Card", icon: CreditCard },
    { value: "cheque", label: "Cheque", icon: FileText },
  ];

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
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
              <label className="text-sm font-medium text-muted-foreground">
                Select Invoice <span className="text-destructive">*</span>
              </label>
              <Select value={selectedInvoiceId} onValueChange={setSelectedInvoiceId}>
                <SelectTrigger className="h-12 rounded-md border-border">
                  <SelectValue placeholder="Choose an invoice" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {availableInvoices.map((entry) => {
                    const outstanding = Math.max((entry.total || 0) - (entry.amountPaid || 0), 0);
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
              <span className="text-sm font-medium text-border">Amount Due</span>
              <span className="font-bold text-primary">
                {formatCurrency(amountDue, selectedInvoice?.currency)}
              </span>
            </div>
          </div>

          {/* Amount */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-muted-foreground">
              Payment Amount <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <IndianRupee size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 text-lg font-semibold"
              />
            </div>
            <button
              onClick={() => setAmount(String(amountDue))}
              className="text-xs text-primary hover:underline"
            >
              Pay full amount ({formatCurrency(amountDue, selectedInvoice?.currency)})
            </button>
          </div>

          {/* Payment Method */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-muted-foreground">Payment Method</label>
            <div className="grid grid-cols-2 gap-2">
              {paymentMethods.map((pm) => (
                <motion.button
                  key={pm.value}
                  type="button"
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setMethod(pm.value)}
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
            <label className="text-sm font-medium text-muted-foreground">Notes (optional)</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Transaction ID, reference number, etc."
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3">
          <Button variant="outline" onClick={onClose} className="rounded-md">
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting || !selectedInvoice || !amount || parseFloat(amount) <= 0}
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
  onSend: (invoiceId: string, email: string, message: string) => void;
}) => {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    if (invoice?.clientEmail) {
      setEmail(invoice.clientEmail);
    }
  }, [invoice]);

  const handleSend = async () => {
    if (!invoice) return;
    setIsSending(true);
    await onSend(invoice.id, email, message);
    setIsSending(false);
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
            <p className="text-lg font-bold text-primary">{formatCurrency(invoice?.total)}</p>
          </div>

          {/* Email */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-muted-foreground">
              Recipient Email <span className="text-destructive">*</span>
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
                className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Custom Message */}
          <div className="space-y-2">
            <label className="text-sm font-medium text-muted-foreground">Personal Message (optional)</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Add a personal note to include in the email..."
              rows={3}
              className="w-full px-3 py-2 rounded-md border border-border focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none text-sm"
            />
          </div>

          {/* Info */}
          <div className="flex items-start gap-3 p-3 bg-info rounded-md">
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
            disabled={isSending || !email}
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

const EmptyState = ({ onAdd, canCreate }: { onAdd: () => void; canCreate: boolean }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    className="flex flex-col items-center justify-center py-16 px-4"
  >
    <div className="w-20 h-20 rounded-md bg-subtle flex items-center justify-center mb-6">
      <Receipt size={40} className="text-primary" />
    </div>
    <h3 className="text-xl font-semibold text-foreground mb-2">No invoices found</h3>
    <p className="text-muted-foreground text-center max-w-sm mb-6">
      Create your first invoice to start tracking payments and revenue.
    </p>
    {canCreate ? (
      <Button
        onClick={onAdd}
        className="bg-subtle/90 hover:from-primary/90 hover:to-primary text-foreground rounded-md "
      >
        <Plus size={18} className="mr-2" />
        Create Your First Invoice
      </Button>
    ) : null}
  </motion.div>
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
    try {
      const summaries: string[] = [];
      if (csvFile) {
        const result: any = await importInvoicesCsv(csvFile);
        summaries.push(`${result.importedCount || 0} invoices created`);
        if (result.aiImportedCount) summaries.push(`${result.aiImportedCount} created with AI mapping`);
        if (result.skippedCount) summaries.push(`${result.skippedCount} CSV rows skipped`);
        setImportIssues(Array.isArray(result.skipped) ? result.skipped : []);
      }
      if (pdfFiles.length) {
        const result: any = await importInvoicePdfs(pdfFiles);
        summaries.push(`${result.convertedCount || result.importedCount || 0} PDFs converted with AI/CRM extraction`);
        if (result.reviewNeededCount) summaries.push(`${result.reviewNeededCount} drafts need review`);
        if (result.skippedCount) summaries.push(`${result.skippedCount} PDFs skipped`);
      }
      toast({
        title: "Import complete",
        description: summaries.join(" · "),
      });
      setCsvFile(null);
      setPdfFiles([]);
      if (!summaries.some((summary) => summary.includes("CSV rows skipped"))) {
        onOpenChange(false);
      }
      onImported();
    } catch (error: any) {
      toast({
        title: "Import failed",
        description: error?.response?.data?.message || "Could not import invoice files.",
        variant: "destructive",
      });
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
              type="file"
              accept=".csv,text/csv"
              className="mt-3"
              onChange={(event) => setCsvFile(event.target.files?.[0] || null)}
            />
          </div>

          <div className="rounded-card border border-border bg-card p-4">
            <label className="text-sm font-semibold text-foreground">Invoice PDFs</label>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload up to 10 PDFs. We extract details from text and page images where possible, create or match invoice drafts, save the original PDF, and generate a clean CRM-format invoice PDF.
            </p>
            <Input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="mt-3"
              onChange={(event) => setPdfFiles(Array.from(event.target.files || []))}
            />
          </div>

          {importIssues.length ? (
            <div className="max-h-44 overflow-auto rounded-xl border border-warning bg-warning p-4 text-xs text-warning">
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
  const canUpdateInvoices = useCanPerformAction("invoices", "update");
  const canDeleteInvoices = useCanPerformAction("invoices", "delete");
  const canSendInvoices = useHasPermission("invoices.send");
  const canMarkInvoicesPaid = useHasPermission("invoices.mark-paid");

  const showPermissionDenied = useCallback((description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  }, [toast]);

  // State
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const [selectedInvoices, setSelectedInvoices] = useState<string[]>([]);
  const [revenueMonth, setRevenueMonth] = useState<number>(new Date().getMonth());
  const [revenueYear, setRevenueYear] = useState<number>(new Date().getFullYear());
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterDate, setFilterDate] = useState("all");
  const [sortBy, setSortBy] = useState<InvoiceSort>("date-desc");
  const [mobileStatusTab, setMobileStatusTab] = useState<(typeof mobileStatusTabs)[number]["value"]>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [user, setUser] = useState<AppUser | null>(null);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );

  // Dialog State
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [invoiceForPayment, setInvoiceForPayment] = useState<Invoice | null>(null);
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [invoiceToSend, setInvoiceToSend] = useState<Invoice | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);

  // ============================================
  // EFFECTS
  // ============================================

  useEffect(() => {
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (e) {
        console.error("Failed to parse user data");
      }
    }
  }, []);

  const loadInvoices = useCallback(async () => {
    setIsLoading(true);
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
  }, [filterDate, filterStatus, mobileStatusTab, searchTerm, sortBy]);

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
        description: "Failed to delete invoice",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
      setInvoiceToDelete(null);
    }
  };

  const handleRecordPayment = async (invoiceId: string, amount: number, method: string, notes: string) => {
    if (!canMarkInvoicesPaid) {
      showPermissionDenied("You no longer have permission to record invoice payments.");
      return;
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
        description: `Payment of ${formatCurrency(amount)} has been recorded.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to record payment",
        variant: "destructive",
      });
    }
  };

  const handleSendInvoice = async (invoiceId: string, email: string, message: string) => {
    if (!canSendInvoices) {
      showPermissionDenied("You no longer have permission to send invoices.");
      return;
    }

    try {
      const updated = await sendInvoice(invoiceId, email || undefined, message || undefined);
      const normalized = normalizeInvoice(updated);
      setInvoices((prev) => prev.map((inv) => (inv.id === invoiceId ? normalized : inv)));
      toast({
        title: "Invoice Sent",
        description: `Invoice has been sent to ${email}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to send invoice",
        variant: "destructive",
      });
    }
  };

  const handleDownloadPDF = async (invoice: Invoice) => {
    try {
      await downloadInvoicePdf(invoice.id, `${invoice.invoiceNumber}.pdf`);
      toast({
        title: "Downloaded",
        description: `${invoice.invoiceNumber} PDF downloaded successfully.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to download invoice PDF",
        variant: "destructive",
      });
    }
  };

  const handleSavePdfToDocuments = async (invoice: Invoice) => {
    try {
      await saveInvoicePdfToDocuments(invoice.id);
      toast({
        title: "Saved to Documents",
        description: `${invoice.invoiceNumber} PDF is linked to this invoice.`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to save invoice PDF to Documents",
        variant: "destructive",
      });
    }
  };

  const handlePrintInvoice = async (invoice: Invoice) => {
    try {
      const detailedInvoice = await getInvoiceById(invoice.id);
      await printInvoiceDocument(mapInvoiceToPrintableDocument(detailedInvoice));
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to open invoice for printing",
        variant: "destructive",
      });
    }
  };

  const handleDuplicate = async (invoice: Invoice) => {
    if (!canCreateInvoices) {
      showPermissionDenied("You no longer have permission to create invoices.");
      return;
    }

    try {
      if (!invoice.clientId) {
        toast({
          title: "Client required",
          description: "This invoice cannot be duplicated because its client record is missing.",
          variant: "destructive",
        });
        return;
      }

      const duplicateData = {
        clientId: invoice.clientId,
        invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
        invoiceDate: new Date().toISOString(),
        dueDate: invoice.dueDate || new Date(Date.now() + 30 * 86400000).toISOString(),
        currency: invoice.currency || "CAD",
        discountAmount: invoice.discount || 0,
        notes: invoice.notes,
        items: invoice.items?.map((item, index) => ({
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.rate,
          amount: item.amount,
          sortOrder: index,
        })) || [],
      };
      const result = await createInvoice(duplicateData as any);
      const newInvoice = normalizeInvoice(result);
      setInvoices((prev) => [newInvoice, ...prev]);
      toast({
        title: "Duplicated",
        description: `Invoice duplicated as ${newInvoice.invoiceNumber}`,
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to duplicate invoice",
        variant: "destructive",
      });
    }
  };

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
  const paginatedInvoices = filteredInvoices.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  // Stats
  const stats = useMemo(() => {
    const activeInvoices = filteredInvoices.filter((invoice) => invoice.status !== "Cancelled");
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

    return { total, paid, pending, overdue, overdueCount, count: activeInvoices.length };
  }, [filteredInvoices]);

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
      return { label: day.toLocaleDateString("en-CA", { weekday: "narrow" }), total: 0 };
    });

    const taxTotals = { GST: 0, PST: 0, QST: 0, HST: 0, Other: 0 };
    const paymentTotals: Record<string, number> = {};
    let currentMonthCollected = 0;
    let previousMonthCollected = 0;

    invoices.forEach((invoice) => {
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
  }, [invoices, revenueMonth, revenueYear]);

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

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedInvoices(paginatedInvoices.map((inv) => inv.id));
    } else {
      setSelectedInvoices([]);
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
    try {
      await Promise.all(selectedInvoices.map((id) => deleteInvoice(id)));
      setInvoices((prev) => prev.filter((inv) => !selectedInvoices.includes(inv.id)));
      toast({
        title: "Deleted",
        description: `${selectedInvoices.length} invoices have been deleted.`,
      });
      setSelectedInvoices([]);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete invoices",
        variant: "destructive",
      });
    }
  };

  const handleBulkSend = async () => {
    if (!canSendInvoices) {
      showPermissionDenied("You no longer have permission to send invoices.");
      return;
    }

    if (selectedInvoices.length === 0) return;
    try {
      await Promise.allSettled(
        selectedInvoices.map((id) => {
          const invoice = invoices.find((entry) => entry.id === id);
          return sendInvoice(id, invoice?.clientEmail || undefined);
        }),
      );
      await loadInvoices();
      toast({
        title: "Invoices Sent",
        description: `${selectedInvoices.length} invoices have been updated.`,
      });
      setSelectedInvoices([]);
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to send selected invoices",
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
        description: "Could not export invoices.",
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
    if (invoice.status === "Draft" && canSendInvoices) {
      openSendDialog(invoice);
      return;
    }
    if (["Sent", "Partial", "Overdue"].includes(invoice.status) && canMarkInvoicesPaid) {
      openPaymentDialog(invoice);
      return;
    }
    navigate(`/invoice/${invoice.id}`);
  };

  // ============================================
  // RENDER
  // ============================================

  return (
    <div className="min-h-full">
      <main
        className={cn(
          "flex-1 transition-all duration-300"
        )}
        onTouchStart={isMobile ? handlers.onTouchStart : undefined}
        onTouchMove={isMobile ? handlers.onTouchMove : undefined}
        onTouchEnd={isMobile ? handlers.onTouchEnd : undefined}
      >
        {/* ============================================ */}
        {/* HEADER */}
        {/* ============================================ */}
        <header className="crm-module-header sticky top-0 z-30 backdrop-blur-xl bg-card border-b border-border/50">
          <div className="crm-toolbar-row px-6">
            <div className="crm-toolbar-breadcrumb">
              <span className="text-muted-foreground">Dashboard</span>
              <ChevronRight size={16} className="text-muted-foreground" />
              <span className="crm-toolbar-breadcrumb-current">Invoices</span>
            </div>

            <div className="crm-toolbar-actions">
              <NotificationBell
                buttonClassName="border-0 bg-transparent p-2 text-muted-foreground hover:bg-brand-hover"
                iconClassName="text-muted-foreground"
                iconSize={20}
              />

              <div className="flex items-center gap-3 pl-3 border-l border-border">
                <div className="w-9 h-9 rounded-md bg-subtle flex items-center justify-center text-foreground font-semibold text-sm">
                  {user ? getInitials(`${user.firstName} ${user.lastName}`) : "?"}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ============================================ */}
        {/* CONTENT */}
        {/* ============================================ */}
        <div className="page-shell">
          <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

          {isOffline && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-3 rounded-2xl border border-warning bg-warning px-4 py-3 text-sm text-warning"
            >
              <AlertTriangle size={16} className="shrink-0" />
              You&apos;re offline. Showing the latest loaded invoice data until the connection comes back.
            </motion.div>
          )}
          {/* Page Title */}
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className={cn("flex items-center justify-between", isMobile && "items-start gap-3")}
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-md bg-subtle flex items-center justify-center ">
                <Receipt size={24} className="text-foreground" />
              </div>
              <div>
                <h1 className="crm-toolbar-title">Invoices</h1>
                <p className="text-muted-foreground">Manage billing and payments</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={loadInvoices}
                className="p-2.5 rounded-md border border-border hover:bg-background text-muted-foreground transition-colors"
              >
                <RefreshCw size={18} />
              </motion.button>

              {isMobile ? (
                <motion.button
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setIsFilterDrawerOpen(true)}
                  className="p-2.5 rounded-md border border-border hover:bg-background text-muted-foreground transition-colors"
                >
                  <Filter size={18} />
                </motion.button>
              ) : (
                <>
                  {canCreateInvoices ? (
                    <motion.button
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setImportDialogOpen(true)}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-border hover:bg-background text-muted-foreground transition-colors"
                    >
                      <Upload size={18} />
                      <span className="font-medium">Import</span>
                    </motion.button>
                  ) : null}

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={handleExport}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-md border border-border hover:bg-background text-muted-foreground transition-colors"
                  >
                    <Download size={18} />
                    <span className="font-medium">Export</span>
                  </motion.button>

                  {canCreateInvoices ? (
                    <Button
                      onClick={() => navigate("/invoice/create")}
                      className="bg-subtle/90 hover:from-primary/90 hover:to-primary text-foreground rounded-md px-5"
                    >
                      <Plus size={18} className="mr-2" />
                      New Invoice
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          </motion.div>

          {/* Stats Cards */}
          <div
            className={cn(
              isMobile
                ? "flex gap-3 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                : "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 sm:gap-4"
            )}
          >
            <div className={cn(isMobile && "min-w-[220px]")}>
            <StatCard
              title="Total Invoiced"
              value={formatCurrency(stats.total)}
              subtitle={`${stats.count} invoices`}
              icon={Receipt}
              color="teal"
              delay={0}
            />
            </div>
            <div className={cn(isMobile && "min-w-[220px]")}>
            <StatCard
              title="Paid"
              value={formatCurrency(stats.paid)}
              subtitle="Received payments"
              icon={CheckCircle2}
              color="green"
              trend={invoiceAnalytics.monthTrend !== 0 ? { value: Math.round(Math.abs(invoiceAnalytics.monthTrend)), positive: invoiceAnalytics.monthTrend >= 0 } : undefined}
              delay={0.1}
            />
            </div>
            <div className={cn(isMobile && "min-w-[220px]")}>
            <StatCard
              title="Pending"
              value={formatCurrency(stats.pending)}
              subtitle="Awaiting payment"
              icon={Clock3}
              color="gold"
              delay={0.2}
            />
            </div>
            <div className={cn(isMobile && "min-w-[220px]")}>
            <StatCard
              title="Overdue"
              value={formatCurrency(stats.overdue)}
              subtitle={`${stats.overdueCount} invoices overdue`}
              icon={AlertTriangle}
              color="red"
              delay={0.3}
            />
            </div>
            <div className={cn(isMobile && "min-w-[220px]")}>
            <StatCard
              title="Collection Rate"
              value={`${stats.total > 0 ? Math.round((stats.paid / stats.total) * 100) : 0}%`}
              subtitle="Payment success rate"
              icon={TrendingUp}
              color="purple"
              delay={0.4}
            />
            </div>
          </div>

          {isMobile ? (
            <div className="space-y-4 pb-24">
              <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="relative">
                  <Search
                    size={18}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search invoices..."
                    className="h-11 rounded-xl border-border pl-10"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <Tabs value={mobileStatusTab} onValueChange={(value) => setMobileStatusTab(value as (typeof mobileStatusTabs)[number]["value"])}>
                      <TabsList className="inline-flex w-max rounded-2xl bg-background p-1">
                        {mobileStatusTabs.map((tab) => (
                          <TabsTrigger key={tab.value} value={tab.value} className="rounded-xl px-4 text-xs">
                            {tab.label}
                          </TabsTrigger>
                        ))}
                      </TabsList>
                    </Tabs>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsFilterDrawerOpen(true)}
                    className="h-10 rounded-xl border-border px-3"
                  >
                    <Filter size={16} className="mr-2" />
                    Filter
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground">
                  Swipe right to view, swipe left to delete, and long press any invoice to start multi-select.
                </p>
              </div>

              {selectedInvoices.length > 0 && (
                <div className="sticky top-[88px] z-20 rounded-2xl border border-border bg-card p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-foreground">
                      {selectedInvoices.length} selected
                    </span>
                    <div className="flex items-center gap-2">
                      {canSendInvoices ? (
                        <Button size="sm" onClick={handleBulkSend} className="h-9 rounded-xl bg-primary text-primary-foreground hover:bg-brand-active">
                          <Send size={14} className="mr-1.5" />
                          Send
                        </Button>
                      ) : null}
                      {canDeleteInvoices ? (
                        <Button size="sm" variant="outline" onClick={handleBulkDelete} className="h-9 rounded-xl border-destructive text-destructive hover:bg-destructive">
                          <Trash2 size={14} className="mr-1.5" />
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}

              {isLoading ? (
                <ListCardSkeleton rows={4} />
              ) : filteredInvoices.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card">
                  <EmptyState onAdd={() => navigate("/invoice/create")} canCreate={canCreateInvoices} />
                </div>
              ) : (
                <div className="space-y-3">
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

                    return canDeleteInvoices ? (
                      <SwipeActionCard
                        key={invoice.id}
                        onView={() => navigate(`/invoice/${invoice.id}`)}
                        onDelete={() => openDeleteDialog(invoice)}
                        onLongPress={() => handleSelectInvoice(invoice.id, !isSelected)}
                        primaryLabel="View"
                        secondaryLabel="Delete"
                      >
                        {card}
                      </SwipeActionCard>
                    ) : (
                      <div key={invoice.id}>{card}</div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between rounded-2xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground shadow-sm">
                <span>
                  Showing {filteredInvoices.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}-
                  {Math.min(currentPage * pageSize, filteredInvoices.length)} of {filteredInvoices.length}
                </span>
                {totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                      disabled={currentPage === 1}
                      className="h-9 rounded-xl border-border px-3"
                    >
                      <ChevronLeft size={16} />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                      disabled={currentPage === totalPages}
                      className="h-9 rounded-xl border-border px-3"
                    >
                      <ChevronRight size={16} />
                    </Button>
                  </div>
                )}
              </div>

              {canCreateInvoices ? (
                <Button
                  type="button"
                  onClick={() => navigate("/invoice/create")}
                  className="mobile-create-fab fixed bottom-5 right-5 z-40 h-14 w-14 rounded-full bg-primary p-0 text-primary-foreground shadow-lg hover:bg-brand-active"
                >
                  <Plus size={22} />
                </Button>
              ) : null}
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-6">
            {/* Main Content - 3 columns */}
            <div className="col-span-full lg:col-span-3 space-y-4">
              {/* Filters & Actions Bar */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="bg-card rounded-card border border-border p-4"
              >
                <div className="flex items-center justify-between gap-4">
                  {/* Left Side - Search & Filters */}
                  <div className="flex items-center gap-3 flex-1">
                    {/* Search */}
                    <div className="relative max-w-sm flex-1">
                      <Search
                        size={18}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search invoices..."
                        className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                      />
                      {searchTerm && (
                        <button
                          onClick={() => setSearchTerm("")}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-muted-foreground"
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>

                    {/* Status Filter */}
                    <Select value={filterStatus} onValueChange={setFilterStatus}>
                      <SelectTrigger className="h-11 w-[150px] rounded-md border-border">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {statusOptions.map((opt) => (
                          <SelectItem
                            key={opt.value}
                            value={opt.value}
                            className="rounded-md"
                          >
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Date Filter */}
                    <Select value={filterDate} onValueChange={setFilterDate}>
                      <SelectTrigger className="h-11 w-[140px] rounded-md border-border">
                        <SelectValue placeholder="Period" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {dateFilterOptions.map((opt) => (
                          <SelectItem
                            key={opt.value}
                            value={opt.value}
                            className="rounded-md"
                          >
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

                    {/* Sort */}
                    <Select value={sortBy} onValueChange={(value) => setSortBy(value as InvoiceSort)}>
                      <SelectTrigger className="h-11 w-[190px] rounded-md border-border">
                        <ArrowUpDown size={15} className="mr-2 text-muted-foreground" />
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

                    {/* Clear Filters */}
                    {(filterStatus !== "all" || filterDate !== "all" || sortBy !== "date-desc" || searchTerm) && (
                      <motion.button
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        onClick={() => {
                          setSearchTerm("");
                          setFilterStatus("all");
                          setFilterDate("all");
                          setSortBy("date-desc");
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-primary hover:bg-primary/5 transition-colors"
                      >
                        <X size={14} />
                        Clear
                      </motion.button>
                    )}
                  </div>

                  {/* Right Side - View & Bulk Actions */}
                  <div className="flex items-center gap-2">
                    {/* Bulk Actions */}
                    <AnimatePresence>
                      {selectedInvoices.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, x: 20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 20 }}
                          className="flex items-center gap-2 pr-3 mr-3 border-r border-border"
                        >
                          <span className="text-sm text-muted-foreground">
                            {selectedInvoices.length} selected
                          </span>
                          {canSendInvoices ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 rounded-md border-border"
                              onClick={handleBulkSend}
                            >
                              <Send size={14} className="mr-1" />
                              Send
                            </Button>
                          ) : null}
                          {canDeleteInvoices ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleBulkDelete}
                              className="h-9 rounded-md border-destructive text-destructive hover:bg-destructive"
                            >
                              <Trash2 size={14} className="mr-1" />
                              Delete
                            </Button>
                          ) : null}
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* View Toggle */}
                    <div className="flex items-center p-1 bg-subtle rounded-md">
                      <button
                        onClick={() => setViewMode("table")}
                        className={cn(
                          "p-2 rounded-md transition-all",
                          viewMode === "table"
                            ? "bg-card text-primary shadow-sm"
                            : "text-muted-foreground hover:text-border"
                        )}
                      >
                        <List size={18} />
                      </button>
                      <button
                        onClick={() => setViewMode("grid")}
                        className={cn(
                          "p-2 rounded-md transition-all",
                          viewMode === "grid"
                            ? "bg-card text-primary shadow-sm"
                            : "text-muted-foreground hover:text-border"
                        )}
                      >
                        <LayoutGrid size={18} />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* Invoices Content */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="bg-card rounded-card border border-border overflow-hidden"
              >
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center py-20">
                    <Loader2 size={40} className="animate-spin text-primary mb-4" />
                    <p className="text-muted-foreground">Loading invoices...</p>
                  </div>
                ) : filteredInvoices.length === 0 ? (
                  <EmptyState onAdd={() => navigate("/invoice/create")} canCreate={canCreateInvoices} />
                ) : viewMode === "table" ? (
                  <>
                    {/* Table View */}
                    <div className="responsive-table">
                      <table className="w-full">
                        <thead>
                          <tr className="border-b border-border bg-background/50">
                            <th className="py-4 px-4 text-left">
                              <Checkbox
                                checked={
                                  selectedInvoices.length === paginatedInvoices.length &&
                                  paginatedInvoices.length > 0
                                }
                                onCheckedChange={handleSelectAll}
                                className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                              />
                            </th>
                            <th className="py-4 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Invoice
                            </th>
                            <th className="py-4 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Client
                            </th>
                            <th className="py-4 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Due Date
                            </th>
                            <th className="py-4 px-4 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Status
                            </th>
                            <th className="py-4 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Amount
                            </th>
                            <th className="py-4 px-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                              Actions
                            </th>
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
                                onHistory={() => navigate(`/invoice/${invoice.id}`)}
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

                    {/* Pagination */}
                    <div className="flex items-center justify-between px-6 py-4 border-t border-border">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span>
                          Showing {((currentPage - 1) * pageSize) + 1} to{" "}
                          {Math.min(currentPage * pageSize, filteredInvoices.length)} of{" "}
                          {filteredInvoices.length}
                        </span>
                        <Select
                          value={String(pageSize)}
                          onValueChange={(v) => {
                            setPageSize(Number(v));
                            setCurrentPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 w-[70px] rounded-md text-xs">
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
                        <span>per page</span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage(1)}
                          disabled={currentPage === 1}
                          className="h-9 w-9 p-0 rounded-md"
                        >
                          <ChevronsLeft size={16} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="h-9 w-9 p-0 rounded-md"
                        >
                          <ChevronLeft size={16} />
                        </Button>

                        {/* Page Numbers */}
                        <div className="flex items-center gap-1 mx-2">
                          {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                            let pageNum;
                            if (totalPages <= 5) {
                              pageNum = i + 1;
                            } else if (currentPage <= 3) {
                              pageNum = i + 1;
                            } else if (currentPage >= totalPages - 2) {
                              pageNum = totalPages - 4 + i;
                            } else {
                              pageNum = currentPage - 2 + i;
                            }
                            return (
                              <button
                                key={pageNum}
                                onClick={() => setCurrentPage(pageNum)}
                                className={cn(
                                  "h-9 w-9 rounded-md text-sm font-medium transition-all",
                                  currentPage === pageNum
                                    ? "bg-primary text-primary-foreground "
                                    : "text-muted-foreground hover:bg-brand-hover"
                                )}
                              >
                                {pageNum}
                              </button>
                            );
                          })}
                        </div>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="h-9 w-9 p-0 rounded-md"
                        >
                          <ChevronRight size={16} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage(totalPages)}
                          disabled={currentPage === totalPages}
                          className="h-9 w-9 p-0 rounded-md"
                        >
                          <ChevronsRight size={16} />
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  /* Grid View */
                  <div className="p-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <AnimatePresence>
                        {paginatedInvoices.map((invoice, index) => (
                          <motion.div
                            key={invoice.id}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.05 }}
                          >
                            <InvoiceCard
                              invoice={invoice}
                              isSelected={selectedInvoices.includes(invoice.id)}
                              onSelect={(checked) => handleSelectInvoice(invoice.id, checked)}
                              onView={() => navigate(`/invoice/${invoice.id}`)}
                              onEdit={() => navigate(`/invoice/${invoice.id}/edit`)}
                              onDelete={() => openDeleteDialog(invoice)}
                              onSend={() => openSendDialog(invoice)}
                              onDownload={() => handleDownloadPDF(invoice)}
                              onPrint={() => handlePrintInvoice(invoice)}
                              canUpdate={canUpdateInvoices}
                              canDelete={canDeleteInvoices}
                              canSend={canSendInvoices}
                            />
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </div>

                    {/* Grid Pagination */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-2 mt-8">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="rounded-md"
                        >
                          <ChevronLeft size={16} className="mr-1" />
                          Previous
                        </Button>

                        <div className="flex items-center gap-1 mx-4">
                          {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                            let pageNum;
                            if (totalPages <= 5) {
                              pageNum = i + 1;
                            } else if (currentPage <= 3) {
                              pageNum = i + 1;
                            } else if (currentPage >= totalPages - 2) {
                              pageNum = totalPages - 4 + i;
                            } else {
                              pageNum = currentPage - 2 + i;
                            }
                            return (
                              <button
                                key={pageNum}
                                onClick={() => setCurrentPage(pageNum)}
                                className={cn(
                                  "h-9 w-9 rounded-md text-sm font-medium transition-all",
                                  currentPage === pageNum
                                    ? "bg-primary text-primary-foreground "
                                    : "text-muted-foreground hover:bg-brand-hover"
                                )}
                              >
                                {pageNum}
                              </button>
                            );
                          })}
                        </div>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="rounded-md"
                        >
                          Next
                          <ChevronRight size={16} className="ml-1" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            </div>

            {/* Right Sidebar - 1 column */}
            <div className="space-y-4">
              {/* Revenue Chart Mini */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
                className="bg-card rounded-card border border-border p-5"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-foreground">Revenue</h3>
                  <div className="flex items-center gap-1">
                    <Select value={String(revenueMonth)} onValueChange={(v) => setRevenueMonth(Number(v))}>
                      <SelectTrigger className="h-7 text-xs border border-border hover:bg-subtle focus:ring-0 shadow-none px-2 w-[70px] rounded-md">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {monthOptions.map(m => (
                          <SelectItem key={m.value} value={String(m.value)} className="text-xs rounded-md">{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={String(revenueYear)} onValueChange={(v) => setRevenueYear(Number(v))}>
                      <SelectTrigger className="h-7 text-xs border border-border hover:bg-subtle focus:ring-0 shadow-none px-2 w-[70px] rounded-md">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {yearFilterOptions.map(y => (
                          <SelectItem key={y.value} value={y.value.replace("year:", "")} className="text-xs rounded-md">{y.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="text-center py-4">
                  <p className="text-3xl font-bold text-foreground">{formatCurrency(invoiceAnalytics.currentMonthCollected)}</p>
                  <p className="text-sm text-muted-foreground mt-1">Collected</p>
                  <div className="flex items-center justify-center gap-1 mt-2">
                    {invoiceAnalytics.monthTrend >= 0 ? (
                      <TrendingUp size={14} className="text-success" />
                    ) : (
                      <TrendingDown size={14} className="text-destructive" />
                    )}
                    <span className={cn("text-xs font-semibold", invoiceAnalytics.monthTrend >= 0 ? "text-success" : "text-destructive")}>
                      {invoiceAnalytics.previousMonthCollected > 0
                        ? `${invoiceAnalytics.monthTrend >= 0 ? "+" : "-"}${Math.abs(invoiceAnalytics.monthTrend).toFixed(0)}% from last month`
                        : invoiceAnalytics.currentMonthCollected > 0
                          ? "New collections this month"
                          : "No collections this month"}
                    </span>
                  </div>
                </div>

                {/* Mini Bar Chart */}
                <div className="flex items-end justify-between h-20 mt-4 gap-1">
                  {invoiceAnalytics.weeklyCollected.map((entry, index) => (
                    <motion.div
                      key={index}
                      initial={{ height: 0 }}
                      animate={{ height: `${entry.height}%` }}
                      transition={{ delay: 0.5 + index * 0.1 }}
                      className={cn(
                        "flex-1 rounded-t-lg",
                        index === 6 ? "bg-primary" : "bg-primary/20"
                      )}
                    />
                  ))}
                </div>
                <div className="flex justify-between mt-2">
                  {invoiceAnalytics.weeklyCollected.map((entry, index) => (
                    <span key={index} className="text-[10px] text-muted-foreground flex-1 text-center">
                      {entry.label}
                    </span>
                  ))}
                </div>
              </motion.div>

              {/* Canadian Tax Summary */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45 }}
                className="bg-card rounded-card border border-border p-5"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-foreground">Taxes</h3>
                  <span className="text-xs text-muted-foreground">From invoices</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: "GST", amount: invoiceAnalytics.taxTotals.GST, color: "text-primary" },
                    { label: "PST", amount: invoiceAnalytics.taxTotals.PST, color: "text-warning" },
                    { label: "HST", amount: invoiceAnalytics.taxTotals.HST, color: "text-primary" },
                    { label: "QST / Other", amount: invoiceAnalytics.taxTotals.QST + invoiceAnalytics.taxTotals.Other, color: "text-muted-foreground" },
                  ].map((taxItem) => (
                    <div key={taxItem.label} className="rounded-md border border-border bg-background p-3">
                      <p className="text-xs text-muted-foreground">{taxItem.label}</p>
                      <p className={cn("mt-1 text-base font-bold", taxItem.color)}>{formatCurrency(taxItem.amount)}</p>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Overdue Invoices Alert */}
              {stats.overdueCount > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5 }}
                  className="bg-destructive rounded-md border border-destructive p-5"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-md bg-destructive flex items-center justify-center">
                      <AlertTriangle size={20} className="text-destructive" />
                    </div>
                    <div className="flex-1">
                      <h3 className="font-semibold text-destructive">Overdue Invoices</h3>
                      <p className="text-sm text-destructive mt-1">
                        {stats.overdueCount} invoice{stats.overdueCount > 1 ? "s" : ""} overdue totaling{" "}
                        <span className="font-bold">{formatCurrency(stats.overdue)}</span>
                      </p>
                      <Button
                        size="sm"
                        onClick={() => setFilterStatus("overdue")}
                        className="mt-3 bg-destructive hover:bg-destructive text-foreground rounded-md h-8"
                      >
                        View Overdue
                      </Button>
                    </div>
                  </div>
                </motion.div>
              )}

              {/* Quick Actions */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
                className="bg-card rounded-card border border-border p-5"
              >
                <h3 className="font-semibold text-foreground mb-4">Quick Actions</h3>

                <div className="space-y-2">
                  {[
                    canCreateInvoices ? { icon: FilePlus, label: "Create Invoice", color: "teal", action: () => navigate("/invoice/create") } : null,
                    { icon: Receipt, label: "Create Proposal", color: "gold", action: () => navigate("/proposals?action=create") },
                    canMarkInvoicesPaid
                      ? {
                          icon: CreditCard,
                          label: "Record Payment",
                          color: "green",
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
                    { icon: FileSpreadsheet, label: "Generate Report", color: "purple", action: () => navigate("/reports/revenue") },
                    { icon: Settings, label: "Invoice Settings", color: "slate", action: () => navigate("/settings/billing") },
                  ].filter(Boolean).map((action, index) => {
                    const colorClasses: Record<string, string> = {
                      teal: "bg-primary/10 text-primary",
                      gold: "bg-warning/10 text-warning",
                      green: "bg-success/10 text-success",
                      purple: "bg-primary/10 text-primary",
                      slate: "bg-subtle text-muted-foreground",
                    };

                    return (
                      <motion.button
                        key={index}
                        whileHover={{ x: 4 }}
                        onClick={action.action}
                        className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-background transition-colors text-left group"
                      >
                        <div className={cn("w-9 h-9 rounded-md flex items-center justify-center", colorClasses[action.color])}>
                          <action.icon size={18} />
                        </div>
                        <span className="font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                          {action.label}
                        </span>
                        <ChevronRight size={16} className="ml-auto text-muted-foreground group-hover:text-muted-foreground transition-colors" />
                      </motion.button>
                    );
                  })}
                </div>
              </motion.div>

              {/* Recent Activity */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.7 }}
                className="bg-card rounded-card border border-border p-5"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-semibold text-foreground">Recent Activity</h3>
                  <button onClick={() => navigate("/notifications")} className="text-xs text-primary hover:underline">View All</button>
                </div>

                <div className="space-y-4">
                  {recentInvoiceActivities.map((activity, index) => {
                    const typeIcons: Record<string, { icon: LucideIcon; color: string }> = {
                      payment: { icon: CheckCircle2, color: "text-success bg-success" },
                      sent: { icon: Send, color: "text-info bg-info" },
                      created: { icon: FilePlus, color: "text-primary bg-primary/10" },
                    };
                    const { icon: Icon, color } = typeIcons[activity.type];

                    return (
                      <motion.div
                        key={activity.id}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.8 + index * 0.1 }}
                        className="flex items-start gap-3"
                      >
                        <div className={cn("w-8 h-8 rounded-md flex items-center justify-center", color.split(" ")[1])}>
                          <Icon size={14} className={color.split(" ")[0]} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-border">{activity.action}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-xs font-medium text-primary">{activity.invoice}</span>
                            <span className="text-xs text-muted-foreground">•</span>
                            <span className="text-xs text-muted-foreground">{formatCurrency(activity.amount)}</span>
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">{getRelativeTime(activity.timestamp)}</span>
                      </motion.div>
                    );
                  })}
                  {recentInvoiceActivities.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                      No invoice activity yet.
                    </div>
                  ) : null}
                </div>
              </motion.div>

              {/* Payment Methods Summary */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.8 }}
                className="bg-card rounded-card border border-border p-5"
              >
                <h3 className="font-semibold text-foreground mb-4">Payment Methods</h3>

                <div className="space-y-3">
                  {(invoiceAnalytics.paymentMethods.length > 0 ? invoiceAnalytics.paymentMethods : [
                    { method: "No payments recorded", percentage: 0, amount: 0, color: "bg-border" },
                  ]).map((item, index) => (
                    <div key={index}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm text-muted-foreground">{item.method}</span>
                        <span className="text-sm font-semibold text-foreground">
                          {item.percentage}% · {formatCurrency(item.amount)}
                        </span>
                      </div>
                      <div className="h-2 bg-subtle rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${item.percentage}%` }}
                          transition={{ duration: 0.5, delay: 0.9 + index * 0.1 }}
                          className={cn("h-full rounded-full", item.color)}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Pro Tip */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.9 }}
                className="p-4 bg-subtle rounded-md border border-primary/20"
              >
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Sparkles size={16} className="text-primary" />
                  </div>
                  <div>
                    <p className="font-medium text-foreground text-sm mb-1">Pro Tip</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Set up automatic payment reminders to reduce overdue invoices by up to 30%.
                    </p>
                    <button onClick={() => navigate("/settings/notifications")} className="mt-2 text-xs font-medium text-primary hover:underline">
                      Configure Reminders →
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
          )}
        </div>

        <Drawer open={isMobile && isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
          <DrawerContent className="max-h-[85dvh] rounded-t-[24px] border-none bg-card px-0">
            <DrawerHeader className="px-5 pb-2 text-left">
              <DrawerTitle className="text-foreground">Filter Invoices</DrawerTitle>
              <DrawerDescription>
                Refine the invoice list by time period and switch the mobile card style.
              </DrawerDescription>
            </DrawerHeader>
            <div className="space-y-5 px-5 pb-6 pt-2">
              <div className="space-y-2">
                <label className="text-sm font-medium text-muted-foreground">Date range</label>
                <Select value={filterDate} onValueChange={setFilterDate}>
                  <SelectTrigger className="h-11 rounded-xl border-border">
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
                <label className="text-sm font-medium text-muted-foreground">Sort invoices</label>
                <Select value={sortBy} onValueChange={(value) => setSortBy(value as InvoiceSort)}>
                  <SelectTrigger className="h-11 rounded-xl border-border">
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

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent className="rounded-md">
            <AlertDialogHeader>
              <div className="w-12 h-12 rounded-full bg-destructive flex items-center justify-center mx-auto mb-4">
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
              <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteInvoice}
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
      </main>
    </div>
  );
};

export default InvoicePage;
