import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Eye,
  Filter,
  MoreHorizontal,
  Pencil,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";

import {
  getBillingInvoices,
  getPayment,
  getPayments,
  recordPayment,
  updatePayment,
  voidPayment,
  type BillingRecord,
} from "@/features/billing/services/billing-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { Button, FinCard, FinChip, FinEmpty, FinHead, FinKpis, FinLoading, FinPage, FinSearch, Icon, statusTone } from "./finance-tpl/kit";
import { buildMonthlyTrend, maxPaymentAmount, totalsByCurrency } from "./payments-data";

// ============================================
// CONSTANTS & HELPERS
// ============================================

const PAYMENT_METHODS = ["BANK_TRANSFER", "E_TRANSFER", "CREDIT_CARD", "DEBIT_CARD", "CHECK", "CASH", "STRIPE", "PAYPAL", "OTHER"] as const;
const PAYMENT_METHOD_ALIASES: Record<string, typeof PAYMENT_METHODS[number]> = {
  CARD: "CREDIT_CARD",
  CREDITCARD: "CREDIT_CARD",
  CREDIT_CARD: "CREDIT_CARD",
  DEBITCARD: "DEBIT_CARD",
  DEBIT_CARD: "DEBIT_CARD",
  BANK: "BANK_TRANSFER",
  TRANSFER: "BANK_TRANSFER",
  WIRE: "BANK_TRANSFER",
  WIRE_TRANSFER: "BANK_TRANSFER",
  BANK_TRANSFER: "BANK_TRANSFER",
  ETRANSFER: "E_TRANSFER",
  E_TRANSFER: "E_TRANSFER",
  INTERAC: "E_TRANSFER",
  CHEQUE: "CHECK",
  CHECK: "CHECK",
  CASH: "CASH",
  PAYPAL: "PAYPAL",
  STRIPE: "STRIPE",
  OTHER: "OTHER",
};

const normalizePaymentMethod = (value: unknown): typeof PAYMENT_METHODS[number] => {
  const normalized = String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  return PAYMENT_METHOD_ALIASES[normalized]
    || PAYMENT_METHOD_ALIASES[normalized.replaceAll("_", "")]
    || "OTHER";
};

/** yyyy-mm-dd for the user's local day (toISOString() gives the UTC day, which is tomorrow on North American evenings). */
const localDateInput = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const toDateInputValue = (value: unknown) => {
  const text = String(value || "").trim();
  const calendarDate = text.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  if (calendarDate) return calendarDate;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? localDateInput() : localDateInput(parsed);
};

const apiErrorMessage = (error: any, fallback: string) => {
  const errors = error?.response?.data?.details?.errors;
  const firstError = errors && Object.values(errors).flat().find((value) => typeof value === "string");
  return String(firstError || error?.response?.data?.message || error?.message || fallback);
};

// Built on demand so the default date is today's local date, even if the tab stayed open past midnight.
const makeEmptyForm = () => ({
  invoiceId: "",
  amount: "",
  paymentMethod: "BANK_TRANSFER",
  paymentDate: localDateInput(),
  reference: "",
  notes: "",
});
const PAYMENTS_PAGE_SIZE = 25;

const money = (value: unknown, currency = "CAD") => new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency,
  maximumFractionDigits: 2,
}).format(Number(value || 0));

const dateLabel = (value?: string) => {
  if (!value) return "-";
  const calendarDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const date = calendarDate
    ? new Date(Number(calendarDate[1]), Number(calendarDate[2]) - 1, Number(calendarDate[3]))
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? "-"
    : date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
};

const getPaymentYear = (value?: string): number | null => {
  if (!value) return null;
  const calendarDate = value.match(/^(\d{4})/);
  if (calendarDate) return Number(calendarDate[1]);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getFullYear();
};

const methodLabel = (value?: string) => String(value || "OTHER").replaceAll("_", " ");

const effectiveAmount = (payment: BillingRecord) => {
  const status = String(payment.status || "SUCCESSFUL").toUpperCase();
  if (status === "SUCCESSFUL") return Number(payment.amount || 0);
  if (status === "PARTIALLY_REFUNDED") {
    return Math.max(Number(payment.amount || 0) - Number(payment.refundAmount || 0), 0);
  }
  return 0;
};

const getClientName = (payment: BillingRecord) =>
  payment.client?.clientName || payment.client?.name || "Account";

// ============================================
// MAIN PAGE COMPONENT
// ============================================

export default function PaymentsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canCreate = useCanPerformAction("payments", "create");
  const canUpdate = useCanPerformAction("payments", "update");
  const canDelete = useCanPerformAction("payments", "delete");

  // Editor states
  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const [editingPayment, setEditingPayment] = useState<BillingRecord | null>(null);
  const [viewPaymentId, setViewPaymentId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<BillingRecord | null>(null);
  const [form, setForm] = useState(makeEmptyForm);

  // Filter & sort states
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [nameFilter, setNameFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [activeTab, setActiveTab] = useState("all");
  const [sortBy, setSortBy] = useState<"date" | "amount" | "name">("date");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  // Picking a new field starts from its natural order; picking the current field again flips it.
  const changeSort = (field: "date" | "amount" | "name") => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortOrder(field === "name" ? "asc" : "desc");
    }
  };

  // Data queries
  const paymentsQuery = useQuery({ queryKey: ["payments"], queryFn: () => getPayments() });
  const invoicesQuery = useQuery({ queryKey: ["billing-invoices"], queryFn: () => getBillingInvoices({ status: "all" }) });
  const paymentDetailQuery = useQuery({
    queryKey: ["payment", viewPaymentId],
    queryFn: () => getPayment(viewPaymentId!),
    enabled: Boolean(viewPaymentId),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["payments"] });
    queryClient.invalidateQueries({ queryKey: ["billing-invoices"] });
    queryClient.invalidateQueries({ queryKey: ["invoices"] });
    queryClient.invalidateQueries({ queryKey: ["bookkeeping"] });
  };

  const closeEditor = () => {
    setEditorMode(null);
    setEditingPayment(null);
    setForm(makeEmptyForm());
  };

  // Mutations
  const createMutation = useMutation({
    mutationFn: () => recordPayment({ ...form, amount: Number(form.amount) }),
    onSuccess: () => {
      refresh();
      closeEditor();
      toast({ title: "Payment recorded" });
    },
    onError: (error: any) => toast({
      title: "Payment failed",
      description: apiErrorMessage(error, "The payment could not be recorded."),
      variant: "destructive",
    }),
  });

  const updateMutation = useMutation({
    mutationFn: () => updatePayment(editingPayment!.id, {
      amount: Number(form.amount),
      paymentMethod: normalizePaymentMethod(form.paymentMethod),
      paymentDate: form.paymentDate,
      reference: form.reference,
      notes: form.notes,
    }),
    onSuccess: () => {
      refresh();
      closeEditor();
      toast({ title: "Payment updated" });
    },
    onError: (error: any) => toast({
      title: "Payment update failed",
      description: apiErrorMessage(error, "The payment could not be updated."),
      variant: "destructive",
    }),
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) => voidPayment(id),
    onSuccess: () => {
      refresh();
      setVoidTarget(null);
      toast({ title: "Payment voided", description: "Invoice and bookkeeping balances were recalculated." });
    },
    onError: (error: any) => toast({
      title: "Payment could not be voided",
      description: apiErrorMessage(error, "The payment could not be voided."),
      variant: "destructive",
    }),
  });

  // Data
  const payments = useMemo(() => paymentsQuery.data || [], [paymentsQuery.data]);
  const invoices = useMemo(
    () => (invoicesQuery.data || []).filter((invoice) =>
      Number(invoice.amountDue || 0) > 0
      && !["CANCELLED", "REFUNDED"].includes(String(invoice.status || "").toUpperCase())),
    [invoicesQuery.data],
  );
  // When editing, the payment's invoice may already be fully paid; keep it as an option so the field isn't blank.
  const invoiceOptions = useMemo(() => {
    if (editorMode !== "edit" || !form.invoiceId || invoices.some((invoice) => invoice.id === form.invoiceId)) return invoices;
    const linked = (invoicesQuery.data || []).find((invoice) => invoice.id === form.invoiceId)
      || (editingPayment?.invoice ? { ...editingPayment.invoice, id: form.invoiceId } : { id: form.invoiceId, invoiceNumber: "Linked invoice", amountDue: 0 });
    return [linked, ...invoices];
  }, [editingPayment, editorMode, form.invoiceId, invoices, invoicesQuery.data]);
  // The payments list endpoint does not select invoice currency; resolve it from the invoices query.
  const invoiceCurrency = useMemo(() => {
    const map = new Map<string, string>();
    (invoicesQuery.data || []).forEach((invoice) => {
      if (invoice.id && invoice.currency) map.set(invoice.id, String(invoice.currency));
    });
    return map;
  }, [invoicesQuery.data]);
  const paymentCurrency = (payment: BillingRecord) =>
    payment.invoice?.currency || invoiceCurrency.get(payment.invoiceId || payment.invoice?.id || "") || "CAD";

  // Derived data for filters
  const uniqueClientNames = useMemo(() => {
    const names = new Set<string>();
    payments.forEach((p) => {
      const name = getClientName(p);
      if (name && name !== "Account") names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [payments]);

  const uniqueYears = useMemo(() => {
    const years = new Set<number>();
    payments.forEach((p) => {
      const year = getPaymentYear(p.paymentDate);
      if (year) years.add(year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [payments]);

  // 1. Base Filtered Payments (Search, Status Dropdown, Name, Year)
  const baseFilteredPayments = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return payments.filter((payment) => {
      const status = String(payment.status || "SUCCESSFUL").toUpperCase();

      // Status dropdown filter
      if (statusFilter !== "ALL" && status !== statusFilter) return false;

      // Name filter
      if (nameFilter !== "ALL") {
        const clientName = getClientName(payment);
        if (clientName !== nameFilter) return false;
      }

      // Year filter
      if (yearFilter !== "ALL") {
        const year = getPaymentYear(payment.paymentDate);
        if (!year || String(year) !== yearFilter) return false;
      }

      // Search
      if (needle) {
        return [
          payment.paymentNumber,
          payment.reference,
          payment.client?.clientName,
          payment.client?.name,
          payment.invoice?.invoiceNumber,
          payment.paymentMethod,
        ].some((value) => String(value || "").toLowerCase().includes(needle));
      }

      return true;
    });
  }, [payments, search, statusFilter, nameFilter, yearFilter]);

  // Stats (Calculated from baseFilteredPayments to respect dropdown filters)
  // Net collected is summed per currency; amounts in different currencies are never added together.
  const netByCurrency = totalsByCurrency(baseFilteredPayments, (payment) => paymentCurrency(payment), effectiveAmount);
  const netCurrencies = [...netByCurrency.keys()];
  const mixedCurrencies = netCurrencies.length > 1;
  const netCollectedLabel = netCurrencies.length === 0
    ? money(0)
    : [...netByCurrency.entries()].map(([currency, amount]) => money(amount, currency)).join(" + ");
  const successfulCount = baseFilteredPayments.filter((p) => String(p.status || "SUCCESSFUL").toUpperCase() === "SUCCESSFUL").length;
  const refundedCount = baseFilteredPayments.filter((p) => {
    const s = String(p.status || "").toUpperCase();
    return s === "REFUNDED" || s === "PARTIALLY_REFUNDED";
  }).length;
  const voidedCount = baseFilteredPayments.filter((p) => String(p.status || "").toUpperCase() === "VOIDED").length;
  const failedCount = baseFilteredPayments.filter((p) => String(p.status || "").toUpperCase() === "FAILED").length;

  // Filtered Invoices (for Open Invoices stat)
  const filteredInvoices = useMemo(() => {
    return invoices.filter(invoice => {
      if (nameFilter !== "ALL") {
        const clientName = invoice.client?.clientName || invoice.client?.name || "Account";
        if (clientName !== nameFilter) return false;
      }
      if (yearFilter !== "ALL") {
        const year = getPaymentYear(invoice.issueDate || invoice.createdAt || invoice.date);
        if (!year || String(year) !== yearFilter) return false;
      }
      return true;
    });
  }, [invoices, nameFilter, yearFilter]);

  const paymentCountTrend = useMemo(
    () => buildMonthlyTrend(baseFilteredPayments, (payment) => payment.paymentDate, () => 1),
    [baseFilteredPayments],
  );
  const netCollectedTrend = useMemo(
    () => buildMonthlyTrend(baseFilteredPayments, (payment) => payment.paymentDate, effectiveAmount),
    [baseFilteredPayments],
  );
  const successfulTrend = useMemo(
    () => buildMonthlyTrend(
      baseFilteredPayments.filter((payment) => String(payment.status || "SUCCESSFUL").toUpperCase() === "SUCCESSFUL"),
      (payment) => payment.paymentDate,
      () => 1,
    ),
    [baseFilteredPayments],
  );
  const openInvoiceTrend = useMemo(
    () => buildMonthlyTrend(
      filteredInvoices,
      (invoice) => invoice.issueDate || invoice.createdAt || invoice.date,
      () => 1,
    ),
    [filteredInvoices],
  );

  // 2. Filtered & Sorted Payments (for the table, adds Tab filter and sorting)
  const filteredPayments = useMemo(() => {
    const result = baseFilteredPayments.filter((payment) => {
      const status = String(payment.status || "SUCCESSFUL").toUpperCase();

      // Tab filter
      if (activeTab === "successful" && status !== "SUCCESSFUL") return false;
      if (activeTab === "refunded" && status !== "REFUNDED" && status !== "PARTIALLY_REFUNDED") return false;
      if (activeTab === "voided" && status !== "VOIDED") return false;
      if (activeTab === "failed" && status !== "FAILED") return false;

      return true;
    });

    // Sort
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case "date":
          comparison = new Date(a.paymentDate || 0).getTime() - new Date(b.paymentDate || 0).getTime();
          break;
        case "amount":
          comparison = Number(a.amount || 0) - Number(b.amount || 0);
          break;
        case "name":
          comparison = getClientName(a).localeCompare(getClientName(b));
          break;
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [baseFilteredPayments, activeTab, sortBy, sortOrder]);

  const pageCount = Math.max(1, Math.ceil(filteredPayments.length / PAYMENTS_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagedPayments = filteredPayments.slice((currentPage - 1) * PAYMENTS_PAGE_SIZE, currentPage * PAYMENTS_PAGE_SIZE);
  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, nameFilter, yearFilter, activeTab, sortBy, sortOrder]);

  const hasActiveFilters =
    Boolean(search) ||
    statusFilter !== "ALL" ||
    nameFilter !== "ALL" ||
    yearFilter !== "ALL";

  const clearAllFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setNameFilter("ALL");
    setYearFilter("ALL");
  };

  // Handlers
  const openCreate = () => {
    setEditingPayment(null);
    setForm(makeEmptyForm());
    setEditorMode("create");
  };

  /* Shell top bar "Record Payment" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to record payments.", variant: "destructive" });
        return;
      }
      setEditingPayment(null);
      setForm(makeEmptyForm());
      setEditorMode("create");
    };
    window.addEventListener("zodo:payments-create", onCreate);
    return () => window.removeEventListener("zodo:payments-create", onCreate);
  }, [canCreate, toast]);

  const openEdit = (payment: BillingRecord) => {
    setEditingPayment(payment);
    setForm({
      invoiceId: payment.invoiceId || payment.invoice?.id || "",
      amount: String(payment.amount || ""),
      paymentMethod: normalizePaymentMethod(payment.paymentMethod),
      paymentDate: toDateInputValue(payment.paymentDate),
      reference: payment.reference || "",
      notes: payment.notes || "",
    });
    setEditorMode("edit");
  };

  const selectedInvoice = (invoicesQuery.data || []).find((invoice) => invoice.id === form.invoiceId);
  const amountLimit = selectedInvoice
    ? maxPaymentAmount(selectedInvoice.amountDue, editorMode === "edit" ? editingPayment?.amount : 0)
    : null;
  const amountTooHigh = amountLimit !== null && Number(form.amount) > amountLimit + 0.004;

  const submitPayment = () => {
    if (!form.amount || Number(form.amount) <= 0 || (editorMode === "create" && !form.invoiceId)) {
      toast({ title: "Complete the required payment fields", variant: "destructive" });
      return;
    }
    if (amountTooHigh && amountLimit !== null) {
      toast({
        title: "Amount is more than the invoice balance",
        description: `The most this payment can be is ${money(amountLimit, selectedInvoice?.currency || "CAD")}.`,
        variant: "destructive",
      });
      return;
    }
    if (editorMode === "edit") updateMutation.mutate();
    else createMutation.mutate();
  };

  const selectedPayment = paymentDetailQuery.data;
  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <>
    <FinPage>
        <FinHead page="/payments">
          {canCreate ? (
            <Button onClick={openCreate}>
              <Icon name="plus" size={17} />
              <span className="hidden sm:inline">Record Payment</span>
              <span className="sm:hidden">Record</span>
            </Button>
          ) : null}
        </FinHead>

          {!paymentsQuery.isError && (
            <FinKpis
              tiles={[
                { id: "count", label: "Total Payments", value: baseFilteredPayments.length, icon: "receipt", note: "on the current filters", spark: paymentCountTrend },
                { id: "net", label: "Net Collected", value: netCollectedLabel, icon: "dollar", tone: "var(--amber)", note: mixedCurrencies ? "per currency, after refunds and voids" : "after refunds and voids", spark: mixedCurrencies ? undefined : netCollectedTrend },
                { id: "open", label: "Open Invoices", value: filteredInvoices.length, icon: "file", tone: "var(--blue)", note: "with a balance due", spark: openInvoiceTrend },
                { id: "ok", label: "Successful", value: successfulCount, icon: "checkCircle", tone: "var(--green)", note: "settled payments", spark: successfulTrend },
              ]}
            />
          )}

          {/* ── Main Content Card ── */}
          <FinCard className="ct-table-card">
            {/* Tabs & Filters */}
            <div className="fin-filters">
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <div className="flex items-center justify-between mb-3 sm:mb-4 gap-2">
                  <div className="overflow-x-auto -mx-1 px-1 flex-1 min-w-0">
                    <TabsList className="bg-subtle rounded-md p-1 inline-flex w-max">
                      <TabsTrigger value="all" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        All ({baseFilteredPayments.length})
                      </TabsTrigger>
                      <TabsTrigger value="successful" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Successful ({successfulCount})
                      </TabsTrigger>
                      <TabsTrigger value="refunded" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Refunded ({refundedCount})
                      </TabsTrigger>
                      <TabsTrigger value="voided" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Voided ({voidedCount})
                      </TabsTrigger>
                      {failedCount > 0 && (
                        <TabsTrigger value="failed" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                          Failed ({failedCount})
                        </TabsTrigger>
                      )}
                    </TabsList>
                  </div>
                </div>

                {/* Search & Filter Dropdowns */}
                <div className="toolbar">
                  <FinSearch value={search} onChange={setSearch} placeholder="Search payments, clients, invoices..." />
                  <span className="grow" />

                  <div className="fin-filter-row">
                    {/* Status Filter */}
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="w-[120px] sm:w-[150px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="ALL" className="rounded-md">All Statuses</SelectItem>
                        {["SUCCESSFUL", "PARTIALLY_REFUNDED", "REFUNDED", "FAILED", "VOIDED"].map((status) => (
                          <SelectItem key={status} value={status} className="rounded-md">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    status === "SUCCESSFUL" ? "hsl(var(--success))" :
                                    status === "PARTIALLY_REFUNDED" ? "hsl(var(--warning))" :
                                    status === "REFUNDED" ? "hsl(var(--info))" :
                                    status === "FAILED" ? "hsl(var(--destructive))" :
                                    "hsl(var(--muted-foreground))",
                                }}
                              />
                              {methodLabel(status)}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Client Name Filter */}
                    <Select value={nameFilter} onValueChange={setNameFilter}>
                      <SelectTrigger className="w-[120px] sm:w-[160px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Client" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md max-h-64">
                        <SelectItem value="ALL" className="rounded-md">All Clients</SelectItem>
                        {uniqueClientNames.map((name) => (
                          <SelectItem key={name} value={name} className="rounded-md">
                            <div className="flex items-center gap-2">
                              <User size={14} className="text-muted-foreground" />
                              {name}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Year Filter */}
                    <Select value={yearFilter} onValueChange={setYearFilter}>
                      <SelectTrigger className="w-[100px] sm:w-[120px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="ALL" className="rounded-md">All Years</SelectItem>
                        {uniqueYears.map((year) => (
                          <SelectItem key={year} value={String(year)} className="rounded-md">
                            <div className="flex items-center gap-2">
                              <Calendar size={14} className="text-muted-foreground" />
                              {year}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {/* Sort Dropdown */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" aria-label={`Sort by ${sortBy === "name" ? "client name" : sortBy}, ${sortOrder === "asc" ? "ascending" : "descending"}`} className="rounded-md gap-1 sm:gap-2 h-9 sm:h-10 text-xs sm:text-sm flex-shrink-0">
                          <Filter size={14} />
                          <span className="hidden sm:inline">Sort</span>
                          {sortOrder === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48 rounded-md">
                        <DropdownMenuItem
                          onClick={() => changeSort("date")}
                          className="rounded-md"
                        >
                          <Calendar size={14} className="mr-2" />
                          Date
                          {sortBy === "date" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => changeSort("amount")}
                          className="rounded-md"
                        >
                          <DollarSign size={14} className="mr-2" />
                          Amount
                          {sortBy === "amount" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => changeSort("name")}
                          className="rounded-md"
                        >
                          <User size={14} className="mr-2" />
                          Client Name
                          {sortBy === "name" && <Check size={14} className="ml-auto text-brand-active" />}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Active Filter Chips */}
                {hasActiveFilters && (
                  <div className="fin-status">
                    <span className="muted">Active filters:</span>
                    {search && (
                      <span className="filter-chip fin-chip-filter">
                        <Search size={10} />
                        "{search}"
                        <button onClick={() => setSearch("")} aria-label="Remove filter"><Icon name="close" size={13} stroke={2.4} /></button>
                      </span>
                    )}
                    {statusFilter !== "ALL" && (
                      <span className="filter-chip fin-chip-filter">
                        Status: {methodLabel(statusFilter)}
                        <button onClick={() => setStatusFilter("ALL")} aria-label="Remove filter"><Icon name="close" size={13} stroke={2.4} /></button>
                      </span>
                    )}
                    {nameFilter !== "ALL" && (
                      <span className="filter-chip fin-chip-filter">
                        Client: {nameFilter}
                        <button onClick={() => setNameFilter("ALL")} aria-label="Remove filter"><Icon name="close" size={13} stroke={2.4} /></button>
                      </span>
                    )}
                    {yearFilter !== "ALL" && (
                      <span className="filter-chip fin-chip-filter">
                        Year: {yearFilter}
                        <button onClick={() => setYearFilter("ALL")} aria-label="Remove filter"><Icon name="close" size={13} stroke={2.4} /></button>
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-muted-foreground hover:text-destructive h-7 px-2"
                      onClick={clearAllFilters}
                    >
                      <X size={12} className="mr-1" />
                      Clear all
                    </Button>
                  </div>
                )}
              </Tabs>
            </div>

            {/* ── Table Content ── */}
            {paymentsQuery.isLoading ? (
              <FinLoading label="Loading payments..." />
            ) : paymentsQuery.isError ? (
              <FinEmpty
                icon="receipt"
                title="Couldn't load payments"
                body="Please try refreshing the page."
                action={<Button variant="outline" size="sm" onClick={() => void paymentsQuery.refetch()}>Retry payments</Button>}
              />
            ) : (
              <div className="table-wrap">
                <Table className="table">
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Payment</TableHead>
                      <TableHead>Client / Invoice</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="w-28">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredPayments.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="fin-empty-cell">
                          <FinEmpty
                            icon="receipt"
                            title={hasActiveFilters ? "No matching payments" : "No payments yet"}
                            body={hasActiveFilters ? "Try clearing a filter or changing your search." : "Record your first payment to get started."}
                            action={hasActiveFilters
                              ? <Button variant="outline" size="sm" onClick={clearAllFilters}>Clear Filters</Button>
                              : canCreate ? <Button size="sm" onClick={openCreate}><Icon name="plus" size={15} />Record Payment</Button> : null}
                          />
                        </TableCell>
                      </TableRow>
                    ) : (
                      pagedPayments.map((payment) => {
                        const status = String(payment.status || "SUCCESSFUL").toUpperCase();
                        const editable = ["SUCCESSFUL", "PARTIALLY_REFUNDED"].includes(status);
                        return (
                          <TableRow
                            key={payment.id}
                            className="group cursor-pointer transition-colors"
                            onClick={() => setViewPaymentId(payment.id)}
                            tabIndex={0}
                            aria-label={`View payment ${payment.paymentNumber || payment.reference || ""} from ${getClientName(payment)}`}
                            onKeyDown={(event) => {
                              if (event.target !== event.currentTarget) return;
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setViewPaymentId(payment.id);
                              }
                            }}
                          >
                            <TableCell>
                              <span className="font-medium text-foreground">
                                {payment.paymentNumber || payment.reference || payment.id?.slice(0, 8)}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div>
                                <p className="text-sm font-medium text-foreground">{getClientName(payment)}</p>
                                <p className="text-xs text-muted-foreground">Invoice {payment.invoice?.invoiceNumber || "-"}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <span className="font-semibold text-brand-active">
                                {money(payment.amount, paymentCurrency(payment))}
                              </span>
                            </TableCell>
                            <TableCell>
                              <span className="text-sm text-muted-foreground">{methodLabel(payment.paymentMethod)}</span>
                            </TableCell>
                            <TableCell>
                              <FinChip tone={statusTone(status)}>{methodLabel(status)}</FinChip>
                            </TableCell>
                            <TableCell>
                              <span className="text-sm text-muted-foreground">{dateLabel(payment.paymentDate)}</span>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 rounded-md"
                                        aria-label="View payment details"
                                        onClick={() => setViewPaymentId(payment.id)}
                                      >
                                        <Eye size={16} className="text-muted-foreground" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>View Details</TooltipContent>
                                  </Tooltip>
                                  {canUpdate && editable ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-8 w-8 rounded-md"
                                          aria-label="Edit payment"
                                          onClick={() => openEdit(payment)}
                                        >
                                          <Pencil size={16} className="text-muted-foreground" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent>Edit</TooltipContent>
                                    </Tooltip>
                                  ) : null}
                                </TooltipProvider>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label="More payment actions">
                                      <MoreHorizontal size={16} className="text-muted-foreground" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-48 rounded-md">
                                    <DropdownMenuItem onClick={() => setViewPaymentId(payment.id)} className="rounded-md">
                                      <Eye size={14} className="mr-2" />View Details
                                    </DropdownMenuItem>
                                    {canUpdate && editable ? (
                                      <DropdownMenuItem onClick={() => openEdit(payment)} className="rounded-md">
                                        <Pencil size={14} className="mr-2" />Edit
                                      </DropdownMenuItem>
                                    ) : null}
                                    {canDelete && editable ? (
                                      <DropdownMenuItem
                                        onClick={() => setVoidTarget(payment)}
                                        className="rounded-md text-destructive focus:text-destructive focus:bg-destructive/10"
                                      >
                                        <Trash2 size={14} className="mr-2" />Void Payment
                                      </DropdownMenuItem>
                                    ) : null}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Results Count Footer */}
            {!paymentsQuery.isLoading && !paymentsQuery.isError && filteredPayments.length > 0 && (
              <div className="pager">
                <span>
                  Showing {(currentPage - 1) * PAYMENTS_PAGE_SIZE + 1}-{Math.min(currentPage * PAYMENTS_PAGE_SIZE, filteredPayments.length)} of {filteredPayments.length} payment{filteredPayments.length !== 1 ? "s" : ""}
                  {filteredPayments.length !== baseFilteredPayments.length ? ` (${baseFilteredPayments.length} before the tab filter)` : ""}
                </span>
                {pageCount > 1 ? (
                  <span className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                    <span aria-live="polite">Page {currentPage} of {pageCount}</span>
                    <Button variant="outline" size="sm" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
                  </span>
                ) : null}
              </div>
            )}
          </FinCard>
    </FinPage>

      {/* ── Record / Edit Payment Dialog ── */}
      <Dialog open={Boolean(editorMode)} onOpenChange={(open) => { if (!open) closeEditor(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editorMode === "edit" ? "Edit Payment" : "Record Payment"}</DialogTitle>
            <DialogDescription>{editorMode === "edit" ? "Update payment details and recalculate the linked invoice." : "Record a payment against an open customer invoice."}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label id="payment-invoice-label">Invoice *</Label>
              <Select value={form.invoiceId} disabled={editorMode === "edit" || invoicesQuery.isLoading || invoicesQuery.isError} onValueChange={(value) => {
                const invoice = invoices.find((item) => item.id === value);
                setForm((current) => ({ ...current, invoiceId: value, amount: String(invoice?.amountDue || "") }));
              }}>
                <SelectTrigger aria-labelledby="payment-invoice-label"><SelectValue placeholder="Select invoice" /></SelectTrigger>
                <SelectContent>{invoiceOptions.map((invoice) => <SelectItem key={invoice.id} value={invoice.id}>{invoice.invoiceNumber} · {money(invoice.amountDue, invoice.currency)}</SelectItem>)}</SelectContent>
              </Select>
              {editorMode === "create" && invoicesQuery.isLoading ? <p className="text-sm text-muted-foreground">Loading open invoices...</p> : null}
              {editorMode === "create" && invoicesQuery.isError ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  <span>Could not load open invoices.</span>
                  <Button variant="outline" size="sm" onClick={() => void invoicesQuery.refetch()}>Retry invoices</Button>
                </div>
              ) : null}
              {editorMode === "create" && invoicesQuery.isSuccess && invoices.length === 0 ? <p className="text-sm text-muted-foreground">No open invoices are available.</p> : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="payment-amount">Amount *</Label>
                <Input id="payment-amount" type="number" min="0.01" step="0.01" max={amountLimit ?? undefined} aria-invalid={amountTooHigh || undefined} aria-describedby={amountLimit !== null ? "payment-amount-hint" : undefined} value={form.amount} onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))} />
                {amountLimit !== null ? (
                  <p id="payment-amount-hint" className={`text-xs ${amountTooHigh ? "text-destructive" : "text-muted-foreground"}`}>
                    {amountTooHigh ? "More than the invoice balance. " : ""}Up to {money(amountLimit, selectedInvoice?.currency || "CAD")}
                  </p>
                ) : null}
              </div>
              <div className="space-y-2"><Label htmlFor="payment-date">Payment Date *</Label><Input id="payment-date" type="date" value={form.paymentDate} onChange={(event) => setForm((current) => ({ ...current, paymentDate: event.target.value }))} /></div>
            </div>
            <div className="space-y-2">
              <Label id="payment-method-label">Payment Method *</Label>
              <Select value={form.paymentMethod} onValueChange={(value) => setForm((current) => ({ ...current, paymentMethod: value }))}>
                <SelectTrigger aria-labelledby="payment-method-label"><SelectValue /></SelectTrigger>
                <SelectContent>{PAYMENT_METHODS.map((method) => <SelectItem key={method} value={method}>{methodLabel(method)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label htmlFor="payment-reference">Reference / Transaction Number</Label><Input id="payment-reference" value={form.reference} onChange={(event) => setForm((current) => ({ ...current, reference: event.target.value }))} /></div>
            <div className="space-y-2"><Label htmlFor="payment-notes">Notes</Label><Textarea id="payment-notes" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeEditor}>Cancel</Button>
            <Button onClick={submitPayment} disabled={saving || (editorMode === "create" && (invoicesQuery.isLoading || invoicesQuery.isError || invoices.length === 0))} style={{ background: "hsl(var(--brand-active))", color: "hsl(var(--primary-foreground))" }} className="hover:opacity-90">{saving ? "Saving..." : editorMode === "edit" ? "Save Changes" : "Record Payment"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── View Payment Detail Dialog ── */}
      <Dialog open={Boolean(viewPaymentId)} onOpenChange={(open) => { if (!open) setViewPaymentId(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Payment Details</DialogTitle>
            <DialogDescription>Customer payment, invoice, and transaction information.</DialogDescription>
          </DialogHeader>
          {paymentDetailQuery.isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading payment...</p> : null}
          {paymentDetailQuery.isError ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span>Could not load payment details.</span>
              <Button variant="outline" size="sm" onClick={() => void paymentDetailQuery.refetch()}>Retry payment details</Button>
            </div>
          ) : null}
          {selectedPayment ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                ["Payment", selectedPayment.paymentNumber || selectedPayment.id],
                ["Status", methodLabel(selectedPayment.status)],
                ["Amount", money(selectedPayment.amount, paymentCurrency(selectedPayment))],
                ["Method", methodLabel(selectedPayment.paymentMethod)],
                ["Date", dateLabel(selectedPayment.paymentDate)],
                ["Invoice", selectedPayment.invoice?.invoiceNumber || "-"],
                ["Customer", selectedPayment.client?.clientName || selectedPayment.client?.name || "-"],
                ["Reference", selectedPayment.reference || "-"],
              ].map(([label, value]) => <div key={label} className="rounded-md bg-background p-3"><p className="text-xs font-medium uppercase text-muted-foreground">{label}</p><p className="mt-1 break-words text-sm font-medium text-foreground">{value}</p></div>)}
              {selectedPayment.notes ? <div className="sm:col-span-2"><Label>Notes</Label><p className="mt-2 whitespace-pre-wrap rounded-md bg-background p-3 text-sm text-muted-foreground">{selectedPayment.notes}</p></div> : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* ── Void Confirmation Dialog ── */}
      <AlertDialog open={Boolean(voidTarget)} onOpenChange={(open) => { if (!open) setVoidTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Void Payment?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to void this {voidTarget ? money(voidTarget.amount, paymentCurrency(voidTarget)) : ""} payment?
              It will be marked as voided, removed from the invoice balance, and bookkeeping will be updated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={voidMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={voidMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (voidTarget) voidMutation.mutate(voidTarget.id);
              }}
              className="bg-destructive hover:bg-destructive text-destructive-foreground"
            >
              {voidMutation.isPending ? "Voiding..." : "Void Payment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
