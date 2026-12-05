import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowDownUp, ChevronLeft, ChevronRight, Download, ExternalLink, Eye, FilterX, MoreHorizontal, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Card } from "@/components/planora/tpl/ui";
import { Button, FinCard, FinEmpty, FinHead, FinKpis, FinPage, FinSearch, FinToolbar, Icon } from "./finance-tpl/kit";
import { AiAccountantChat } from "@/components/bookkeeping/AiAccountantChat";
import { DecisionTimelineDialog } from "@/components/bookkeeping/DecisionTimelineDialog";
import { StatementImportPanel } from "@/components/bookkeeping/StatementImportPanel";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import {
  BookkeepingRecord,
  attachReceipt,
  completeReconciliation,
  createAccount,
  createCategory,
  createReconciliation,
  createRecurringRule,
  createTransaction,
  createVendor,
  deleteReconciliation,
  deleteRecurringRule,
  bulkDeleteTransactions,
  deleteTransaction,
  deleteVendor,
  downloadBookkeepingCsv,
  getAccounts,
  getBalanceSheet,
  getBookkeepingDashboard,
  getCashFlow,
  getCategories,
  getJournalEntries,
  getProfitLoss,
  getReconciliations,
  getRecurringRules,
  getTaxSummary,
  getTransactions,
  getTransfers,
  getVendors,
  runDueRecurringRules,
  setupBookkeeping,
  syncBookkeeping,
  reconcileTransaction,
  unreconcileTransaction,
  updateTransaction,
  voidTransaction,
} from "@/features/bookkeeping";
import {
  createDocumentCategory,
  fetchDocumentPreviewBlob,
  getDocumentCategories,
  linkDocument,
  uploadDocument,
} from "@/features/documents/services/documents-service";
import { recurringAssetAccounts, recurringCategories, recurringPostingCurrency } from "./bookkeeping-recurring";

const money = (value: unknown, currency = "CAD") =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency }).format(Number(value || 0));

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
const BOOKKEEPING_TABS = ["overview", "transactions", "bank", "credit-cards", "accounts", "categories", "vendors", "reconciliation", "recurring", "reports", "ai-assistant"] as const;

function syncStatusBadge(tx: BookkeepingRecord) {
  const syncStatus = String(tx.metadata?.syncStatus || tx.syncStatus || "").toLowerCase();
  if (syncStatus === "synced") return <Badge className="bg-success">Synced</Badge>;
  if (syncStatus === "failed") return <Badge variant="destructive">Failed</Badge>;
  if (syncStatus === "needs_review") return <Badge className="bg-warning">Needs review</Badge>;
  if (syncStatus === "voided" || syncStatus === "reversed") return <Badge variant="secondary">{syncStatus === "voided" ? "Voided" : "Reversed"}</Badge>;
  if (tx.sourceType && tx.sourceType !== "MANUAL") return <Badge variant="outline">Automated</Badge>;
  return <Badge variant="outline">Manual</Badge>;
}

function sourcePath(tx: BookkeepingRecord) {
  if (tx.invoiceId) return `/invoice/${tx.invoiceId}`;
  if (tx.expenseId) return `/bookkeeping?tab=transactions&expenseId=${encodeURIComponent(tx.expenseId)}`;
  return null;
}

function isIncomeReversal(tx: BookkeepingRecord) {
  if (tx.type !== "REFUND") return false;
  const sourceType = String(tx.sourceType || "");
  const originalSourceType = String(tx.metadata?.originalSourceType || "");
  return originalSourceType === "INVOICE_PAYMENT"
    || sourceType === "INVOICE_PAYMENT_REVERSAL"
    || sourceType.startsWith("INVOICE_PAYMENT_");
}

function transactionAmountTone(tx: BookkeepingRecord) {
  const moneyOut = tx.type === "EXPENSE" || isIncomeReversal(tx);
  return {
    className: moneyOut ? "text-destructive" : "text-success",
    prefix: moneyOut ? "-" : "+",
  };
}

function isCreditCardAccount(account: BookkeepingRecord) {
  const subtype = String(account.subtype || "").toUpperCase().replace(/[\s-]+/g, "_");
  const searchableName = `${account.name || ""} ${account.institutionName || ""}`.toLowerCase();
  return account.type === "LIABILITY" && !account.isSystem && (
    subtype === "CREDIT_CARD"
    || searchableName.includes("credit card")
    || searchableName.includes("visa")
    || searchableName.includes("mastercard")
    || searchableName.includes("amex")
  );
}

function isCreditCardTransaction(tx: BookkeepingRecord, creditCardAccountIds: Set<string>) {
  const provider = String(tx.metadata?.provider || "").toUpperCase();
  return provider === "CREDIT_CARD" || Boolean(tx.accountId && creditCardAccountIds.has(tx.accountId));
}

async function ensureReceiptsCategoryId() {
  const categories = await getDocumentCategories();
  const existing = categories.find((category) => category.name.toLowerCase() === "receipts");
  if (existing) return existing.id;
  const created = await createDocumentCategory({ name: "Receipts", color: "hsl(var(--success))" });
  return created.id;
}

async function openReceiptPreview(fileId: string) {
  try {
    const url = await fetchDocumentPreviewBlob(fileId);
    const previewWindow = window.open(url, "_blank", "noopener,noreferrer");
    if (!previewWindow) {
      window.URL.revokeObjectURL(url);
      toast.error("Your browser blocked the receipt preview window.");
      return;
    }
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
  } catch {
    toast.error("Could not open this receipt preview.");
  }
}

/** Template `.card` (Planora Dashboard 26). */
function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <Card className={`fin-card fin-panel ${className}`} d={300}>{children}</Card>;
}

/** Template `.empty` state. */
function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return <FinEmpty icon="file" title={title} action={action} />;
}

const KPI_TONE: Record<string, { tone: string; icon: string }> = {
  "text-brand-active": { tone: "var(--green)", icon: "arrowDownRight" },
  "text-destructive": { tone: "var(--red)", icon: "arrowUpRight" },
  "text-warning": { tone: "var(--amber)", icon: "clock" },
  "text-primary": { tone: "var(--accent)", icon: "chart" },
  "text-foreground": { tone: "var(--blue)", icon: "trend" },
  "text-body-text": { tone: "var(--blue)", icon: "receipt" },
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs text-body-text">{label}</Label>{children}</div>;
}

function apiErrorMessage(error: any, fallback: string) {
  const details = error?.response?.data?.details?.errors || error?.response?.data?.errors;
  if (details && typeof details === "object") {
    const first = Object.entries(details)[0];
    if (first) {
      const [field, messages] = first;
      const message = Array.isArray(messages) ? messages[0] : String(messages);
      return `${field.replace(/^body\./, "")}: ${message}`;
    }
  }
  return error?.response?.data?.message || error?.message || fallback;
}

function cleanOptionalText(value: unknown) {
  if (typeof value !== "string") return value ?? null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeWebsite(value: unknown) {
  const cleaned = cleanOptionalText(value);
  if (typeof cleaned !== "string") return cleaned;
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://${cleaned}`;
}

function normalizeVendorPayload(data: BookkeepingRecord) {
  return {
    name: String(data.name || "").trim(),
    email: cleanOptionalText(data.email),
    phone: cleanOptionalText(data.phone),
    website: normalizeWebsite(data.website),
    taxId: cleanOptionalText(data.taxId),
    address: cleanOptionalText(data.address),
    notes: cleanOptionalText(data.notes),
  };
}

const defaultTransactionForm = (): BookkeepingRecord => ({ type: "EXPENSE", description: "", amount: "", currency: "CAD", transactionDate: today(), status: "POSTED" });

function TransactionDialog({ accounts, categories, vendors, onSaved, tx, open: controlledOpen, onOpenChange, allowReceiptUpload = false }: { accounts: BookkeepingRecord[]; categories: BookkeepingRecord[]; vendors: BookkeepingRecord[]; onSaved: () => void; tx?: BookkeepingRecord; open?: boolean; onOpenChange?: (open: boolean) => void; allowReceiptUpload?: boolean; }) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const setOpen = onOpenChange || setUncontrolledOpen;

  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  
  const [form, setForm] = useState<BookkeepingRecord>(defaultTransactionForm);

  useEffect(() => {
    if (open) {
      if (tx) {
        setForm({
          ...tx,
          amount: tx.amount || "",
          transactionDate: tx.transactionDate ? new Date(tx.transactionDate).toISOString().slice(0, 10) : today()
        });
      } else {
        setForm(defaultTransactionForm());
      }
    }
  }, [open, tx]);

  const availableAccounts = accounts.filter((account) => account.isActive && (
    account.type === "ASSET"
    || (form.type === "EXPENSE" && account.type === "LIABILITY" && !account.isSystem
      && (String(account.subtype || "").toUpperCase().replace(/[\s-]+/g, "_") === "CREDIT_CARD"
        || /credit card|mastercard|visa|amex/i.test(`${account.name || ""} ${account.institutionName || ""}`)))
  ));

  const save = async () => {
    const amount = Number(form.amount);
    if (!form.description?.trim()) {
      toast.error("Description is required");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter an amount greater than 0");
      return;
    }
    if (!form.accountId) {
      toast.error("Select an account for this transaction");
      return;
    }

    try {
      setSaving(true);
      let fileId: string | undefined;
      if (receipt && allowReceiptUpload) {
        const categoryId = await ensureReceiptsCategoryId();
        const uploaded = await uploadDocument(receipt, { documentType: "receipt", categoryId });
        fileId = uploaded.fileId;
      }
      const payload = {
        ...form,
        amount,
        accountId: form.accountId || null,
        categoryId: form.categoryId || null,
        vendorId: form.vendorId || null,
        currency: form.currency || "CAD",
        transactionDate: form.transactionDate || today(),
        // The backend only accepts PENDING/POSTED on create/update; omit any other ledger status.
        status: ["PENDING", "POSTED"].includes(String(form.status || "POSTED").toUpperCase()) ? String(form.status || "POSTED").toUpperCase() : undefined,
        description: form.description.trim(),
        paymentMethod: cleanOptionalText(form.paymentMethod),
        reference: cleanOptionalText(form.reference),
        fileId,
      };

      if (tx) {
        await updateTransaction(tx.id, payload);
        toast.success("Transaction updated");
      } else {
        const transaction = await createTransaction(payload);
        if (fileId && transaction?.id) {
          await linkDocument(fileId, "BookkeepingTransaction", transaction.id);
        }
        toast.success("Transaction saved");
      }
      
      setForm(defaultTransactionForm());
      setReceipt(null);
      setOpen(false);
      onSaved();
    } catch (error: any) {
      toast.error(apiErrorMessage(error, "Failed to save transaction"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!tx && <DialogTrigger asChild><Button><Icon name="plus" size={17} />Add Transaction</Button></DialogTrigger>}
      <DialogContent className="max-w-2xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">{tx ? "Edit Transaction" : "Manual Transaction"}</DialogTitle>
          <DialogDescription className="text-muted-foreground">{tx ? "Update this ledger entry and its account balance." : "Create income, expense, or expense-refund records. Receipts are stored in Documents."}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Type"><Select value={form.type} onValueChange={(type) => setForm({ ...form, type, categoryId: null, accountId: type === "INCOME" || type === "REFUND" ? (accounts.some((account) => account.id === form.accountId && account.isActive && account.type === "ASSET") ? form.accountId : null) : form.accountId })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue /></SelectTrigger><SelectContent className="rounded-xl">{["INCOME", "EXPENSE", "REFUND", ...(tx?.type === "ADJUSTMENT" ? ["ADJUSTMENT"] : [])].map((v) => <SelectItem key={v} value={v} className="rounded-xl">{v}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Account"><Select value={form.accountId || ""} onValueChange={(accountId) => setForm({ ...form, accountId })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder="Select account" /></SelectTrigger><SelectContent className="rounded-xl">{availableAccounts.map((a) => <SelectItem key={a.id} value={a.id} className="rounded-xl">{a.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Category"><Select value={form.categoryId || ""} onValueChange={(categoryId) => setForm({ ...form, categoryId })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder="Select category" /></SelectTrigger><SelectContent className="rounded-xl">{categories.filter((c) => c.type === (form.type === "INCOME" ? "INCOME" : "EXPENSE")).map((c) => <SelectItem key={c.id} value={c.id} className="rounded-xl">{c.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Vendor"><Select value={form.vendorId || ""} onValueChange={(vendorId) => setForm({ ...form, vendorId })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder="Optional vendor" /></SelectTrigger><SelectContent className="rounded-xl">{vendors.map((v) => <SelectItem key={v.id} value={v.id} className="rounded-xl">{v.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Amount"><Input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <Field label="Date"><Input type="date" value={form.transactionDate} onChange={(e) => setForm({ ...form, transactionDate: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <Field label="Payment Method"><Select value={form.paymentMethod || ""} onValueChange={(paymentMethod) => setForm({ ...form, paymentMethod })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder="Select method" /></SelectTrigger><SelectContent className="rounded-xl">{["Credit Card", "Debit Card", "Interac e-Transfer", "EFT (Electronic Funds Transfer)", "Cheque", "Cash", "Bank Draft", "Wire Transfer", "PAD (Pre-authorized Debit)", "Other"].map((v) => <SelectItem key={v} value={v} className="rounded-xl">{v}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Reference"><Input value={form.reference || ""} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Receipt, cheque, transaction id" className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <div className="md:col-span-2"><Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happened?" className="rounded-xl border-border focus-visible:ring-primary/20 min-h-[100px]" /></Field></div>
          {allowReceiptUpload && <div className="md:col-span-2"><Field label="Receipt"><Input type="file" onChange={(e) => setReceipt(e.target.files?.[0] || null)} className="rounded-xl h-10 border-border focus-visible:ring-primary/20 file:bg-primary/10 file:text-primary file:border-0 file:mr-4 file:px-4 file:py-1 file:rounded-xl cursor-pointer" /></Field></div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)} className="rounded-xl">Cancel</Button><Button onClick={save} disabled={saving} className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground">{saving ? "Saving..." : "Save Transaction"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type CreateDialogOption = string | { value: string; label: string };
type CreateDialogField = {
  key: string;
  label: string;
  type?: string;
  options?: CreateDialogOption[] | ((form: BookkeepingRecord) => CreateDialogOption[]);
  onChange?: (form: BookkeepingRecord, value: string) => BookkeepingRecord;
};

function SimpleCreateDialog({ title, fields, onSubmit, trigger }: { title: string; fields: CreateDialogField[]; onSubmit: (data: BookkeepingRecord) => Promise<void>; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<BookkeepingRecord>({});
  const save = async () => {
    try {
      setSaving(true);
      const cleaned = Object.fromEntries(Object.entries(form).filter(([, value]) => !(typeof value === "string" && value.trim() === "")));
      await onSubmit(cleaned);
      setOpen(false);
      setForm({});
      toast.success(`${title} saved`);
    } catch (error: any) {
      toast.error(apiErrorMessage(error, `Failed to save ${title.toLowerCase()}`));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="rounded-2xl">
        <DialogHeader><DialogTitle className="text-foreground">{title}</DialogTitle><DialogDescription className="text-muted-foreground">Fill the required details and save.</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          {fields.map((field) => {
            const options = typeof field.options === "function" ? field.options(form) : field.options;
            return (
              <Field key={field.key} label={field.label}>
                {options ? (
                  <Select value={form[field.key] || ""} onValueChange={(value) => setForm(field.onChange ? field.onChange(form, value) : { ...form, [field.key]: value })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder={field.label} /></SelectTrigger><SelectContent className="rounded-xl">{options.map((option) => {
                    const value = typeof option === "string" ? option : option.value;
                    const label = typeof option === "string" ? option : option.label;
                    return <SelectItem key={value} value={value} className="rounded-xl">{label}</SelectItem>;
                  })}</SelectContent></Select>
                ) : (
                  <Input type={field.type || "text"} value={form[field.key] || ""} onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" />
                )}
              </Field>
            );
          })}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)} className="rounded-xl">Cancel</Button><Button onClick={save} disabled={saving} className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground">{saving ? "Saving..." : "Save"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function BookkeepingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = useCanPerformAction("bookkeeping", "create");
  const canUpdate = useCanPerformAction("bookkeeping", "update");
  const canDelete = useCanPerformAction("bookkeeping", "delete");
  const canReconcile = useHasPermission("bookkeeping.reconcile");
  const [headerTransactionOpen, setHeaderTransactionOpen] = useState(false);

  /* Shell top bar "Add Transaction" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreate) {
        toast.error("Access denied", { description: "You do not have permission to add transactions." });
        return;
      }
      setHeaderTransactionOpen(true);
    };
    window.addEventListener("zodo:bookkeeping-create", onCreate);
    return () => window.removeEventListener("zodo:bookkeeping-create", onCreate);
  }, [canCreate]);
  const canViewReports = useHasPermission("bookkeeping.reports");
  const canExport = useHasPermission("bookkeeping.export");
  const canViewFiles = useHasPermission("files.view");
  const canCreateFiles = useHasPermission("files.create");
  const canUpdateFiles = useHasPermission("files.update");
  const canUseReceiptFiles = canViewFiles && canCreateFiles && canUpdateFiles;
  const canAttachReceipt = canUpdate && canUseReceiptFiles;
  const canManageStatementImports = canCreate && canUpdate && canExport;
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const requestedTabValue = searchParams.get("tab");
  const requestedTab = BOOKKEEPING_TABS.includes(requestedTabValue as (typeof BOOKKEEPING_TABS)[number])
    && (requestedTabValue !== "reports" || canViewReports)
    ? requestedTabValue!
    : "overview";
  const [activeTab, setActiveTab] = useState(requestedTab);
  const handledDeepLink = useRef<string | null>(null);
  useEffect(() => {
    // Keep the active tab in sync with ?tab= (redirects from /expenses and /reports/expenses,
    // in-app links while the page is mounted, and report permissions resolving after first render).
    if (requestedTabValue && requestedTab === requestedTabValue) setActiveTab(requestedTab);
  }, [requestedTab, requestedTabValue]);
  const changeTab = (tab: string) => {
    setActiveTab(tab);
    setSearchParams((current) => { const next = new URLSearchParams(current); next.set("tab", tab); return next; }, { replace: true });
  };
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [type, setType] = useState<string>("");
  const [dashboard, setDashboard] = useState<BookkeepingRecord>({});
  const [accounts, setAccounts] = useState<BookkeepingRecord[]>([]);
  const [categories, setCategories] = useState<BookkeepingRecord[]>([]);
  const [vendors, setVendors] = useState<BookkeepingRecord[]>([]);
  const [transactions, setTransactions] = useState<BookkeepingRecord[]>([]);
  const [transfers, setTransfers] = useState<BookkeepingRecord[]>([]);
  const [journalEntries, setJournalEntries] = useState<BookkeepingRecord[]>([]);
  const [reconciliations, setReconciliations] = useState<BookkeepingRecord[]>([]);
  const [recurringRules, setRecurringRules] = useState<BookkeepingRecord[]>([]);
  const [reports, setReports] = useState<BookkeepingRecord>({});
  const [availableYears, setAvailableYears] = useState<number[]>([new Date().getFullYear()]);
  const [editingTx, setEditingTx] = useState<BookkeepingRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BookkeepingRecord | null>(null);
  const [timelineTarget, setTimelineTarget] = useState<string | null>(null);
  const [bankStatementSummary, setBankStatementSummary] = useState<{
    charges: number;
    credits: number;
    net: number;
    largestCharge: number;
    rows: number;
  } | null>(null);
  const [creditCardStatementSummary, setCreditCardStatementSummary] = useState<{
    charges: number;
    credits: number;
    net: number;
    largestCharge: number;
    rows: number;
  } | null>(null);
  const [ledgerStatus, setLedgerStatus] = useState("ALL");
  const [ledgerAccountId, setLedgerAccountId] = useState("ALL");
  const [ledgerCategoryId, setLedgerCategoryId] = useState("ALL");
  const [ledgerVendorId, setLedgerVendorId] = useState("ALL");
  const [ledgerSource, setLedgerSource] = useState("ALL");
  const [ledgerSort, setLedgerSort] = useState("DATE_DESC");
  const [ledgerPage, setLedgerPage] = useState(1);
  const ledgerPageSize = 50;

  const reload = () => setRefreshKey((key) => key + 1);
  const filters = useMemo(() => ({ search, dateFrom, dateTo, ...(type && type !== "ALL" ? { type } : {}) }), [search, dateFrom, dateTo, type]);

  useEffect(() => {
    let mounted = true;
    const failures: string[] = [];
    const emptyList = { data: [] as BookkeepingRecord[] };
    const safe = async <T,>(promise: Promise<T>, fallback: T, label: string): Promise<T> => {
      try {
        return await promise;
      } catch (error: any) {
        console.warn(`Bookkeeping ${label} failed`, error?.response?.data || error);
        failures.push(label);
        return fallback;
      }
    };

    async function load() {
      setLoading(true);
      setLoadErrors([]);
      const [dash, accountRes, categoryRes, vendorRes, transactionRes, transferRes, journalRes, recRes, recurringRes, pl, cash, tax, balance] = await Promise.all([
        safe(getBookkeepingDashboard(filters), {}, "dashboard"),
        safe(getAccounts({ limit: 200 }), emptyList, "accounts"),
        safe(getCategories({ limit: 200 }), emptyList, "categories"),
        safe(getVendors({ limit: 200 }), emptyList, "vendors"),
        safe(getTransactions({ ...filters, limit: 5000 }), emptyList, "transactions"),
        safe(getTransfers({ limit: 100 }), emptyList, "transfers"),
        safe(getJournalEntries({ limit: 100 }), emptyList, "journal entries"),
        safe(getReconciliations({ limit: 100 }), emptyList, "reconciliations"),
        safe(getRecurringRules({ limit: 100 }), emptyList, "recurring rules"),
        canViewReports ? safe(getProfitLoss({ dateFrom, dateTo }), {}, "profit and loss report") : Promise.resolve({}),
        canViewReports ? safe(getCashFlow({ dateFrom, dateTo }), {}, "cash flow report") : Promise.resolve({}),
        canViewReports ? safe(getTaxSummary({ dateFrom, dateTo }), {}, "tax summary report") : Promise.resolve({}),
        canViewReports ? safe(getBalanceSheet({ dateFrom, dateTo }), {}, "balance sheet report") : Promise.resolve({}),
      ]);
      if (!mounted) return;
      setDashboard(dash);
      setAccounts(accountRes.data);
      setCategories(categoryRes.data);
      setVendors(vendorRes.data);
      setTransactions(transactionRes.data);
      setAvailableYears((current) => {
        const years = new Set(current);
        transactionRes.data.forEach((tx) => {
          const year = new Date(tx.transactionDate).getUTCFullYear();
          if (Number.isFinite(year)) years.add(year);
        });
        return Array.from(years).sort((a, b) => b - a);
      });
      setTransfers(transferRes.data);
      setJournalEntries(journalRes.data);
      setReconciliations(recRes.data);
      setRecurringRules(recurringRes.data);
      setReports({ profitLoss: pl, cashFlow: cash, taxSummary: tax, balanceSheet: balance });
      setLoadErrors(failures);
      setLoading(false);
    }
    load().catch((error: any) => {
      console.error("Bookkeeping load failed", error);
      if (mounted) {
        toast.error(error?.response?.data?.message || "Failed to load bookkeeping");
        setLoadErrors(["bookkeeping"]);
        setLoading(false);
      }
    });
    return () => { mounted = false; };
  }, [refreshKey, filters, dateFrom, dateTo, canViewReports]);

  const accountName = (id?: string) => accounts.find((a) => a.id === id)?.name || "-";
  const categoryName = (id?: string) => categories.find((c) => c.id === id)?.name || "-";
  const vendorName = (id?: string) => vendors.find((v) => v.id === id)?.name || "-";
  const selectedYear = useMemo(() => {
    const fromMatch = dateFrom.match(/^(\d{4})-01-01$/);
    const toMatch = dateTo.match(/^(\d{4})-12-31$/);
    return fromMatch && toMatch && fromMatch[1] === toMatch[1] ? fromMatch[1] : dateFrom || dateTo ? "CUSTOM" : "ALL";
  }, [dateFrom, dateTo]);

  const ledgerSourceOptions = useMemo(() => Array.from(new Set(transactions
    .map((tx) => String(tx.sourceType || "MANUAL"))
    .filter(Boolean)))
    .sort((a, b) => a.localeCompare(b)), [transactions]);

  const ledgerRows = useMemo(() => {
    const filtered = transactions.filter((tx) => {
      const status = tx.isReconciled ? "RECONCILED" : String(tx.status || "POSTED");
      if (ledgerStatus !== "ALL" && status !== ledgerStatus) return false;
      if (ledgerAccountId !== "ALL" && tx.accountId !== ledgerAccountId) return false;
      if (ledgerCategoryId !== "ALL" && tx.categoryId !== ledgerCategoryId) return false;
      if (ledgerVendorId !== "ALL" && tx.vendorId !== ledgerVendorId) return false;
      if (ledgerSource !== "ALL" && String(tx.sourceType || "MANUAL") !== ledgerSource) return false;
      return true;
    });
    return filtered.sort((a, b) => {
      if (ledgerSort === "AMOUNT_DESC") return Number(b.amount || 0) - Number(a.amount || 0);
      if (ledgerSort === "AMOUNT_ASC") return Number(a.amount || 0) - Number(b.amount || 0);
      const aDate = new Date(a.transactionDate || 0).getTime();
      const bDate = new Date(b.transactionDate || 0).getTime();
      return ledgerSort === "DATE_ASC" ? aDate - bDate : bDate - aDate;
    });
  }, [ledgerAccountId, ledgerCategoryId, ledgerSort, ledgerSource, ledgerStatus, ledgerVendorId, transactions]);

  const ledgerPageCount = Math.max(1, Math.ceil(ledgerRows.length / ledgerPageSize));
  const visibleLedgerRows = useMemo(
    () => ledgerRows.slice((ledgerPage - 1) * ledgerPageSize, ledgerPage * ledgerPageSize),
    [ledgerPage, ledgerRows],
  );
  const ledgerTotals = useMemo(() => {
    const active = ledgerRows.filter((tx) => String(tx.status || "").toUpperCase() !== "VOID");
    return {
      income: active.reduce((sum, tx) => sum + (tx.type === "INCOME" ? Number(tx.amount || 0) : isIncomeReversal(tx) ? -Number(tx.amount || 0) : 0), 0),
      expenses: active.reduce((sum, tx) => sum + (tx.type === "EXPENSE" ? Number(tx.amount || 0) : tx.type === "REFUND" && !isIncomeReversal(tx) ? -Number(tx.amount || 0) : 0), 0),
      unreconciled: active.filter((tx) => !tx.isReconciled && tx.status !== "RECONCILED").length,
    };
  }, [ledgerRows]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerAccountId, ledgerCategoryId, ledgerSource, ledgerSort, ledgerStatus, ledgerVendorId, search, dateFrom, dateTo, type]);

  useEffect(() => {
    if (ledgerPage > ledgerPageCount) setLedgerPage(ledgerPageCount);
  }, [ledgerPage, ledgerPageCount]);

  useEffect(() => {
    const expenseId = searchParams.get("expenseId");
    const transactionId = searchParams.get("transactionId");
    const paymentId = searchParams.get("paymentId");
    const invoiceId = searchParams.get("invoiceId");
    const deepLinkKey = transactionId
      ? `transaction:${transactionId}`
      : expenseId
        ? `expense:${expenseId}`
        : paymentId
          ? `payment:${paymentId}`
          : invoiceId
            ? `invoice:${invoiceId}`
            : null;
    if (!deepLinkKey || handledDeepLink.current === deepLinkKey || transactions.length === 0) return;

    const transaction = transactions.find((item) => {
      if (transactionId) return item.id === transactionId;
      if (expenseId) return item.expenseId === expenseId;
      if (paymentId) return item.paymentId === paymentId || item.metadata?.paymentId === paymentId;
      return item.invoiceId === invoiceId;
    });
    handledDeepLink.current = deepLinkKey;
    setActiveTab("transactions");
    if (searchParams.get("tab") !== "transactions") {
      const next = new URLSearchParams(searchParams);
      next.set("tab", "transactions");
      setSearchParams(next, { replace: true });
    }
    if (transaction) {
      setTimelineTarget(transaction.id);
    } else {
      toast.info("The linked finance record is not present in the current bookkeeping ledger.");
    }
  }, [searchParams, setSearchParams, transactions]);

  const kpiCards = useMemo(() => {
    const activeTransactions = transactions.filter((tx) => String(tx.status || "").toUpperCase() !== "VOID");
    const bankAccountIds = new Set(accounts
      .filter((account) => account.type === "ASSET" && (account.isBankAccount || ["CHECKING", "SAVINGS", "CASH"].includes(String(account.subtype || "").toUpperCase())))
      .map((account) => account.id));
    const creditCardAccountIds = new Set(accounts
      .filter(isCreditCardAccount)
      .map((account) => account.id));
    const amount = (tx: BookkeepingRecord) => Number(tx.amount || 0);
    const isMoneyIn = (tx: BookkeepingRecord) => ["INCOME", "CASHBACK", "OWNER_CONTRIBUTION", "LOAN_PRINCIPAL"].includes(String(tx.type || "").toUpperCase()) || (tx.type === "REFUND" && !isIncomeReversal(tx));
    const isMoneyOut = (tx: BookkeepingRecord) => ["EXPENSE", "PAYROLL", "TAX_PAYMENT", "OWNER_DRAW", "LOAN_PAYMENT", "CREDIT_CARD_PAYMENT"].includes(String(tx.type || "").toUpperCase()) || isIncomeReversal(tx);

    if (activeTab === "bank") {
      if (bankStatementSummary) {
        return [
          ["Statement Money In", bankStatementSummary.credits, "text-brand-active"],
          ["Statement Money Out", bankStatementSummary.charges, "text-destructive"],
          ["Net Statement Movement", bankStatementSummary.credits - bankStatementSummary.charges, "text-foreground"],
          ["Total Statement Activity", bankStatementSummary.credits + bankStatementSummary.charges, "text-primary"],
        ];
      }
      const rows = activeTransactions.filter((tx) => bankAccountIds.has(tx.accountId));
      const moneyIn = rows.filter(isMoneyIn).reduce((sum, tx) => sum + amount(tx), 0);
      const moneyOut = rows.filter(isMoneyOut).reduce((sum, tx) => sum + amount(tx), 0);
      return [
        ["Money In", moneyIn, "text-brand-active"],
        ["Money Out", moneyOut, "text-destructive"],
        ["Net Bank Movement", moneyIn - moneyOut, "text-foreground"],
        ["Total Bank Activity", moneyIn + moneyOut, "text-primary"],
      ];
    }

    if (activeTab === "credit-cards") {
      if (creditCardStatementSummary) {
        return [
          ["Statement Charges", creditCardStatementSummary.charges, "text-destructive"],
          ["Statement Credits", creditCardStatementSummary.credits, "text-brand-active"],
          ["Net Statement Activity", creditCardStatementSummary.net, "text-foreground"],
          ["Largest Statement Charge", creditCardStatementSummary.largestCharge, "text-primary"],
        ];
      }
      const rows = activeTransactions.filter((tx) => isCreditCardTransaction(tx, creditCardAccountIds));
      const charges = rows.filter(isMoneyOut).reduce((sum, tx) => sum + amount(tx), 0);
      const credits = rows.filter((tx) => isMoneyIn(tx) || ["TRANSFER", "CREDIT_CARD_PAYMENT"].includes(String(tx.type || "").toUpperCase())).reduce((sum, tx) => sum + amount(tx), 0);
      const largestCharge = rows.filter(isMoneyOut).reduce((largest, tx) => Math.max(largest, amount(tx)), 0);
      return [
        ["Card Charges", charges, "text-destructive"],
        ["Payments & Credits", credits, "text-brand-active"],
        ["Net Card Activity", charges - credits, "text-foreground"],
        ["Largest Charge", largestCharge, "text-primary"],
      ];
    }

    return [
      ["Income", dashboard.totals?.totalIncome, "text-brand-active"],
      ["Expenses", dashboard.totals?.totalExpenses, "text-destructive"],
      ["Net Profit", dashboard.totals?.netProfit, "text-foreground"],
      ["Cash / Bank Movement", dashboard.totals?.cashBankBalance, "text-primary"],
    ];
  }, [accounts, activeTab, bankStatementSummary, creditCardStatementSummary, dashboard.totals, transactions]);

  const sync = async () => {
    try {
      await syncBookkeeping();
      toast.success("Invoices, payments, and spending records synced");
      reload();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Sync failed");
    }
  };

  const setup = async () => {
    try {
      await setupBookkeeping();
      toast.success("Bookkeeping defaults are ready");
      reload();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Setup failed");
    }
  };

  const attachReceiptToTransaction = async (tx: BookkeepingRecord, receipt: File) => {
    try {
      const categoryId = await ensureReceiptsCategoryId();
      const uploaded = await uploadDocument(receipt, { documentType: "expense_receipt", categoryId });
      await attachReceipt(tx.id, uploaded.fileId);
      await linkDocument(uploaded.fileId, "BookkeepingTransaction", tx.id);
      toast.success("Receipt attached");
      reload();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to attach receipt");
    }
  };

  const toggleReconciled = async (tx: BookkeepingRecord) => {
    try {
      if (tx.isReconciled || tx.status === "RECONCILED") await unreconcileTransaction(tx.id);
      else await reconcileTransaction(tx.id);
      toast.success(tx.isReconciled || tx.status === "RECONCILED" ? "Transaction unreconciled" : "Transaction reconciled");
      reload();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to update reconciliation");
    }
  };

  const voidLedgerTransaction = async (id: string) => {
    try {
      await voidTransaction(id);
      toast.success("Transaction voided");
      reload();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to void transaction");
    }
  };

  const clearLedgerFilters = () => {
    setLedgerStatus("ALL");
    setLedgerAccountId("ALL");
    setLedgerCategoryId("ALL");
    setLedgerVendorId("ALL");
    setLedgerSource("ALL");
    setLedgerSort("DATE_DESC");
  };

  const updateCreditCardStatementSummary = useCallback((summary: {
    charges: number;
    credits: number;
    net: number;
    largestCharge: number;
    rows: number;
  } | null) => {
    setCreditCardStatementSummary(summary);
  }, []);

  const updateBankStatementSummary = useCallback((summary: {
    charges: number;
    credits: number;
    net: number;
    largestCharge: number;
    rows: number;
  } | null) => {
    setBankStatementSummary(summary);
  }, []);

  return (
    <>
    <FinPage>
        <FinHead page="/bookkeeping">
            {canCreate && <Button variant="outline" onClick={setup}><Icon name="briefcase" size={17} />Setup</Button>}
            {canCreate && <Button variant="outline" onClick={sync}><Icon name="refresh" size={17} />Sync Finance</Button>}
            {canCreate && <TransactionDialog accounts={accounts} categories={categories} vendors={vendors} onSaved={reload} allowReceiptUpload={canUseReceiptFiles} open={headerTransactionOpen} onOpenChange={setHeaderTransactionOpen} />}
        </FinHead>

        {loadErrors.length > 0 && (
          <div role="alert" className="fin-alert warn">
            <Icon name="info" size={18} />
            <span>Financial data is incomplete. Could not load: {loadErrors.join(", ")}. Refresh before relying on these figures.</span>
          </div>
        )}

        {Number(dashboard.accountingReview?.unlinkedPostedTransactions || 0) > 0 && (
          <div role="alert" className="fin-alert warn">
            <Icon name="info" size={18} />
            <span>Bookkeeping needs review: {dashboard.accountingReview.unlinkedPostedTransactions} posted non-transfer transactions have no linked balanced journal. Ask your accountant to review them before relying on balance-sheet totals.</span>
          </div>
        )}

        <FinKpis
          tiles={kpiCards.map(([label, value, tone]) => ({
            id: String(label),
            label: String(label),
            value: money(value),
            tone: KPI_TONE[String(tone)]?.tone,
            icon: KPI_TONE[String(tone)]?.icon,
          }))}
        />

        <FinCard className="fin-toolbar-card">
          <FinToolbar>
            <FinSearch value={search} onChange={setSearch} placeholder="Search transactions, vendors, accounts" />
            <span className="grow" />
          <Select value={type} onValueChange={setType}><SelectTrigger className="w-[140px] h-10 rounded-xl border-border"><SelectValue placeholder="All Types" /></SelectTrigger><SelectContent className="rounded-xl"><SelectItem value="ALL">All Types</SelectItem><SelectItem value="INCOME">Income</SelectItem><SelectItem value="EXPENSE">Expense</SelectItem></SelectContent></Select>
          <Select value={selectedYear} onValueChange={(value) => {
            if (value === "ALL") {
              setDateFrom("");
              setDateTo("");
              return;
            }
            if (value !== "CUSTOM") {
              setDateFrom(`${value}-01-01`);
              setDateTo(`${value}-12-31`);
            }
          }}>
            <SelectTrigger className="w-[130px] h-10 rounded-xl border-border"><SelectValue placeholder="All Years" /></SelectTrigger>
            <SelectContent className="rounded-xl">
              <SelectItem value="ALL">All Years</SelectItem>
              {selectedYear === "CUSTOM" ? <SelectItem value="CUSTOM">Custom Range</SelectItem> : null}
              {availableYears.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}
            </SelectContent>
          </Select>
            <div className="fin-dates">
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="md:w-40 h-10 rounded-xl border-border focus-visible:ring-primary/20" />
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="md:w-40 h-10 rounded-xl border-border focus-visible:ring-primary/20" />
            </div>
          <Button variant="outline" onClick={reload} disabled={loading} className="rounded-xl h-10"><Icon name="refresh" size={17} />Refresh</Button>
          </FinToolbar>
        </FinCard>

        <Tabs value={activeTab} onValueChange={changeTab} className="space-y-6">
          <TabsList className="fin-tabs">
            {BOOKKEEPING_TABS.filter((tab) => tab !== "reports" || canViewReports).map((tab) => (
              <TabsTrigger key={tab} value={tab} className="capitalize rounded-lg px-4 py-2 text-sm font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm transition-all">{tab.replace("-", " ")}</TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="overview" className="space-y-6">
            <FinKpis
              tiles={[
                ["Unpaid invoices", dashboard.totals?.unpaidInvoices || 0, "text-warning"],
                ["Overdue invoices", dashboard.totals?.overdueInvoices || 0, "text-destructive"],
                ["Pending expenses", dashboard.totals?.pendingExpenses || 0, "text-body-text"],
                ["Bookkeeping accounts", accounts.length, "text-primary"],
              ].map(([label, value, tone]) => ({
                id: String(label),
                label: String(label),
                value: value as number,
                tone: KPI_TONE[String(tone)]?.tone,
                icon: KPI_TONE[String(tone)]?.icon,
              }))}
            />

            <Panel>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Recent Transactions</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Latest posted activity from finance records, imports, and manual entries.</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => changeTab("transactions")}>View ledger</Button>
              </div>
              {transactions.length ? (
                <TransactionTable rows={transactions.slice(0, 8)} accountName={accountName} categoryName={categoryName} vendorName={vendorName} onVoid={voidLedgerTransaction} onReceipt={attachReceiptToTransaction} onToggleReconcile={toggleReconciled} onEdit={setEditingTx} onDelete={setDeleteTarget} onBulkDelete={async (ids) => { const result = await bulkDeleteTransactions(ids); reload(); return result; }} onTimeline={setTimelineTarget} canUpdate={canUpdate} canDelete={canDelete} canReconcile={canReconcile} canAttachReceipt={canAttachReceipt} canPreviewReceipt={canViewFiles} />
              ) : (
                <EmptyState title="No bookkeeping transactions yet. Sync finance records or add a transaction to begin." />
              )}
            </Panel>
          </TabsContent>

          <TabsContent value="transactions" className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="border-b-2 border-primary bg-card px-4 py-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Matching entries</p>
                <p className="mt-1 text-2xl font-bold text-foreground">{ledgerRows.length}</p>
              </div>
              <div className="border-b-2 border-success bg-card px-4 py-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Income</p>
                <p className="mt-1 text-2xl font-bold text-success">{money(ledgerTotals.income)}</p>
              </div>
              <div className="border-b-2 border-destructive bg-card px-4 py-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Expenses</p>
                <p className="mt-1 text-2xl font-bold text-destructive">{money(ledgerTotals.expenses)}</p>
              </div>
              <div className="border-b-2 border-warning bg-card px-4 py-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Unreconciled</p>
                <p className="mt-1 text-2xl font-bold text-foreground">{ledgerTotals.unreconciled}</p>
              </div>
            </div>

            <Panel>
              <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Transactions Ledger</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Review manual and automated entries, receipts, source records, and reconciliation status.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canExport && <Button variant="outline" onClick={() => downloadBookkeepingCsv("transactions-export", filters).then((blob) => {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "bookkeeping-transactions.csv";
                    link.click();
                    URL.revokeObjectURL(url);
                  }).catch((error) => toast.error(apiErrorMessage(error, "Export failed")))} className="rounded-xl">
                    <Download className="mr-2 h-4 w-4" />Export CSV
                  </Button>}
                  {canCreate && <TransactionDialog accounts={accounts} categories={categories} vendors={vendors} onSaved={reload} allowReceiptUpload={canUseReceiptFiles} />}
                </div>
              </div>

              <div className="mb-5 grid grid-cols-2 gap-3 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <Select value={ledgerStatus} onValueChange={setLedgerStatus}><SelectTrigger><SelectValue placeholder="All statuses" /></SelectTrigger><SelectContent><SelectItem value="ALL">All statuses</SelectItem>{["POSTED", "PENDING", "RECONCILED", "VOID", "NEEDS_REVIEW"].map((value) => <SelectItem key={value} value={value}>{value.replace("_", " ")}</SelectItem>)}</SelectContent></Select>
                <Select value={ledgerAccountId} onValueChange={setLedgerAccountId}><SelectTrigger><SelectValue placeholder="All accounts" /></SelectTrigger><SelectContent><SelectItem value="ALL">All accounts</SelectItem>{accounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent></Select>
                <Select value={ledgerCategoryId} onValueChange={setLedgerCategoryId}><SelectTrigger><SelectValue placeholder="All categories" /></SelectTrigger><SelectContent><SelectItem value="ALL">All categories</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select>
                <Select value={ledgerVendorId} onValueChange={setLedgerVendorId}><SelectTrigger><SelectValue placeholder="All vendors" /></SelectTrigger><SelectContent><SelectItem value="ALL">All vendors</SelectItem>{vendors.map((vendor) => <SelectItem key={vendor.id} value={vendor.id}>{vendor.name}</SelectItem>)}</SelectContent></Select>
                <Select value={ledgerSource} onValueChange={setLedgerSource}><SelectTrigger><SelectValue placeholder="All sources" /></SelectTrigger><SelectContent><SelectItem value="ALL">All sources</SelectItem>{ledgerSourceOptions.map((source) => <SelectItem key={source} value={source}>{source.replaceAll("_", " ")}</SelectItem>)}</SelectContent></Select>
                <div className="flex gap-2">
                  <Select value={ledgerSort} onValueChange={setLedgerSort}><SelectTrigger className="flex-1"><ArrowDownUp className="mr-2 h-4 w-4" /><SelectValue /></SelectTrigger><SelectContent><SelectItem value="DATE_DESC">Newest first</SelectItem><SelectItem value="DATE_ASC">Oldest first</SelectItem><SelectItem value="AMOUNT_DESC">Amount high-low</SelectItem><SelectItem value="AMOUNT_ASC">Amount low-high</SelectItem></SelectContent></Select>
                  <Button variant="outline" size="icon" title="Clear ledger filters" onClick={clearLedgerFilters}><FilterX className="h-4 w-4" /></Button>
                </div>
              </div>

              <TransactionTable rows={visibleLedgerRows} accountName={accountName} categoryName={categoryName} vendorName={vendorName} onVoid={voidLedgerTransaction} onReceipt={attachReceiptToTransaction} onToggleReconcile={toggleReconciled} onEdit={setEditingTx} onDelete={setDeleteTarget} onBulkDelete={async (ids) => { const result = await bulkDeleteTransactions(ids); reload(); return result; }} onTimeline={setTimelineTarget} canUpdate={canUpdate} canDelete={canDelete} canReconcile={canReconcile} canAttachReceipt={canAttachReceipt} canPreviewReceipt={canViewFiles} />

              {ledgerRows.length ? (
                <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    Showing {(ledgerPage - 1) * ledgerPageSize + 1}-{Math.min(ledgerPage * ledgerPageSize, ledgerRows.length)} of {ledgerRows.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={ledgerPage <= 1} onClick={() => setLedgerPage((page) => Math.max(1, page - 1))}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>
                    <span className="min-w-24 text-center text-sm font-medium text-foreground">Page {ledgerPage} of {ledgerPageCount}</span>
                    <Button variant="outline" size="sm" disabled={ledgerPage >= ledgerPageCount} onClick={() => setLedgerPage((page) => Math.min(ledgerPageCount, page + 1))}>Next<ChevronRight className="ml-1 h-4 w-4" /></Button>
                  </div>
                </div>
              ) : null}
            </Panel>
          </TabsContent>

          <TabsContent value="bank">
            {canManageStatementImports ? <StatementImportPanel
              mode="BANK"
              accounts={accounts}
              categories={categories}
              vendors={vendors}
              onPosted={reload}
              onSummaryChange={updateBankStatementSummary}
              globalSearch={search}
              globalType={type}
              globalDateFrom={dateFrom}
              globalDateTo={dateTo}
            /> : <ReadOnlyStatementPanel title="Bank activity" rows={transactions.filter((tx) => accounts.some((account) => account.id === tx.accountId && account.type === "ASSET" && (account.isBankAccount || ["CHECKING", "SAVINGS", "CASH"].includes(String(account.subtype || "").toUpperCase()))))} />}
          </TabsContent>

          <TabsContent value="credit-cards">
            {canManageStatementImports ? <StatementImportPanel
              mode="CREDIT_CARD"
              accounts={accounts}
              categories={categories}
              vendors={vendors}
              onPosted={reload}
              onSummaryChange={updateCreditCardStatementSummary}
              globalSearch={search}
              globalType={type}
              globalDateFrom={dateFrom}
              globalDateTo={dateTo}
            /> : <ReadOnlyStatementPanel title="Credit card activity" rows={transactions.filter((tx) => accounts.some((account) => account.id === tx.accountId && isCreditCardAccount(account)))} />}
          </TabsContent>

          <TabsContent value="accounts">
            <Panel>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-foreground">Chart of Accounts</h2>
                {canCreate && <SimpleCreateDialog title="Account" trigger={<Button className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground"><Plus className="mr-2 h-4 w-4" />Account</Button>} fields={[
                  { key: "name", label: "Name" }, { key: "code", label: "Code" }, { key: "type", label: "Type", options: ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] }, { key: "subtype", label: "Subtype" }, { key: "openingBalance", label: "Opening Balance", type: "number" },
                ]} onSubmit={async (data) => { await createAccount({ ...data, currency: "CAD" }); reload(); }} />}
              </div>
              <DataTable columns={["Name", "Code", "Type", "Balance", "Bank", "Status"]} rows={accounts.map((a) => ({ Name: a.name, Code: a.code || "-", Type: a.type, Balance: money(a.currentBalance), Bank: a.isBankAccount ? "Yes" : "No", Status: a.isActive ? "Active" : "Inactive" }))} />
            </Panel>
          </TabsContent>

          <TabsContent value="categories">
            <Panel>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-foreground">Income & Expense Categories</h2>
                {canCreate && <SimpleCreateDialog title="Category" trigger={<Button className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground"><Plus className="mr-2 h-4 w-4" />Category</Button>} fields={[{ key: "name", label: "Name" }, { key: "type", label: "Type", options: ["INCOME", "EXPENSE"] }, { key: "color", label: "Color" }]} onSubmit={async (data) => { await createCategory(data); reload(); }} />}
              </div>
              <DataTable columns={["Name", "Type", "Color", "Status"]} rows={categories.map((c) => ({ Name: c.name, Type: c.type, Color: c.color || "-", Status: c.isActive ? "Active" : "Inactive" }))} />
            </Panel>
          </TabsContent>

          <TabsContent value="vendors">
            <Panel>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-foreground">Vendors</h2>
                {canCreate && <SimpleCreateDialog title="Vendor" trigger={<Button className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground"><Plus className="mr-2 h-4 w-4" />Vendor</Button>} fields={[{ key: "name", label: "Name" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone", type: "tel" }, { key: "website", label: "Website", type: "url" }, { key: "taxId", label: "Tax ID" }]} onSubmit={async (data) => { await createVendor(normalizeVendorPayload(data)); reload(); }} />}
              </div>
              <DataTable columns={["Name", "Email", "Phone", "Tax ID", "Status", "Actions"]} rows={vendors.map((v) => ({ Name: v.name, Email: v.email || "-", Phone: v.phone || "-", "Tax ID": v.taxId || "-", Status: v.isActive ? "Active" : "Inactive", Actions: canDelete && v.isActive ? <Button variant="ghost" size="sm" onClick={async () => { try { await deleteVendor(v.id); toast.success("Vendor deactivated"); reload(); } catch (error: any) { toast.error(apiErrorMessage(error, "Failed to deactivate vendor")); } }}>Deactivate</Button> : "-" }))} />
            </Panel>
          </TabsContent>

          <TabsContent value="reconciliation">
            <ReconciliationPanel accounts={accounts} transactions={transactions} reconciliations={reconciliations} onSaved={reload} canReconcile={canReconcile} />
          </TabsContent>

          <TabsContent value="recurring">
            <RecurringPanel accounts={accounts} categories={categories} vendors={vendors} rules={recurringRules} onSaved={reload} canCreate={canCreate} canDelete={canDelete} />
          </TabsContent>

          <TabsContent value="reports">
            {canViewReports && <ReportsPanel reports={reports} dateFrom={dateFrom} dateTo={dateTo} canExport={canExport} />}
          </TabsContent>

          <TabsContent value="ai-assistant">
            <AiAccountantChat />
          </TabsContent>
        </Tabs>
    </FinPage>

      {canDelete && <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete Transaction?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to delete this <strong className="text-foreground">{deleteTarget ? money(deleteTarget.amount, deleteTarget.currency || "CAD") : ""}</strong> transaction?
              It will be permanently removed and balances will be updated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={async () => {
              if (deleteTarget) {
                try {
                  await deleteTransaction(deleteTarget.id);
                  toast.success("Transaction deleted");
                  reload();
                } catch (e: any) {
                  toast.error(e?.response?.data?.message || "Failed to delete transaction");
                }
                setDeleteTarget(null);
              }
            }} className="rounded-xl bg-destructive hover:bg-destructive text-destructive-foreground">
              Delete Transaction
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}

      {canUpdate && editingTx && <TransactionDialog accounts={accounts} categories={categories} vendors={vendors} onSaved={reload} tx={editingTx} open={true} onOpenChange={(o) => { if (!o) setEditingTx(null); }} allowReceiptUpload={canUseReceiptFiles} />}
      <DecisionTimelineDialog transactionId={timelineTarget} open={!!timelineTarget} onOpenChange={(open) => { if (!open) setTimelineTarget(null); }} />
    </>
  );
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return <div className="flex items-center justify-between border-b border-border pb-3 pt-1"><span className="text-muted-foreground font-medium">{label}</span><span className="font-semibold text-foreground">{value}</span></div>;
}

function ReadOnlyStatementPanel({ title, rows }: { title: string; rows: BookkeepingRecord[] }) {
  return (
    <Panel>
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Posted ledger activity is available in read-only mode.</p>
      </div>
      <DataTable
        columns={["Date", "Description", "Type", "Amount", "Status"]}
        rows={rows.map((row) => ({
          Date: row.transactionDate ? new Date(row.transactionDate).toLocaleDateString() : "-",
          Description: row.description || "-",
          Type: row.type || "-",
          Amount: money(row.amount, row.currency || "CAD"),
          Status: row.status || "-",
        }))}
      />
    </Panel>
  );
}

function TransactionTable({
  rows,
  accountName,
  categoryName,
  vendorName,
  onVoid,
  onReceipt,
  onToggleReconcile,
  onEdit,
  onDelete,
  onBulkDelete,
  onTimeline,
  canUpdate,
  canDelete,
  canReconcile,
  canAttachReceipt,
  canPreviewReceipt,
}: {
  rows: BookkeepingRecord[];
  accountName: (id?: string) => string;
  categoryName: (id?: string) => string;
  vendorName: (id?: string) => string;
  onVoid: (id: string) => Promise<void>;
  onReceipt: (tx: BookkeepingRecord, file: File) => Promise<void>;
  onToggleReconcile: (tx: BookkeepingRecord) => Promise<void>;
  onEdit?: (tx: BookkeepingRecord) => void;
  onDelete?: (tx: BookkeepingRecord) => void;
  onBulkDelete?: (ids: string[]) => Promise<BookkeepingRecord>;
  onTimeline?: (id: string) => void;
  canUpdate: boolean;
  canDelete: boolean;
  canReconcile: boolean;
  canAttachReceipt: boolean;
  canPreviewReceipt: boolean;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [tableWidth, setTableWidth] = useState(1200);
  const navigate = useNavigate();
  const selectableRows = canDelete ? rows.filter((tx) =>
    (tx.sourceType || "MANUAL") === "MANUAL"
    && !tx.isReconciled
    && tx.status !== "RECONCILED",
  ) : [];

  useEffect(() => {
    if (tableScrollRef.current) {
      setTableWidth(tableScrollRef.current.scrollWidth);
    }
    setSelectedIds((current) => new Set(Array.from(current).filter((id) => rows.some((row) => row.id === id))));
  }, [rows]);

  const handleTopScroll = (e: any) => {
    if (tableScrollRef.current && e.currentTarget) {
      tableScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  const handleTableScroll = (e: any) => {
    if (topScrollRef.current && e.currentTarget) {
      topScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  if (!rows.length) return <EmptyState title="No transactions found." />;

  const toggleAll = () => {
    if (selectedIds.size === selectableRows.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(selectableRows.map((row) => row.id)));
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  return (
    <div className="space-y-4">
      {canDelete && selectedIds.size > 0 && onBulkDelete && (
        <div className="bulkbar">
          <span className="grow">{selectedIds.size} transaction{selectedIds.size > 1 ? "s" : ""} selected</span>
          <Button variant="destructive" size="sm" onClick={() => setShowBulkConfirm(true)} disabled={isDeleting}>
            <Icon name="trash" size={15} />
            Delete Selected
          </Button>
        </div>
      )}

      <AlertDialog open={showBulkConfirm} onOpenChange={setShowBulkConfirm}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete {selectedIds.size} Transactions?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Are you sure you want to permanently delete {selectedIds.size} selected transaction{selectedIds.size > 1 ? "s" : ""}? All associated account balances will be reversed and updated. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-destructive hover:bg-destructive text-destructive-foreground"
              onClick={async () => {
                if (!onBulkDelete) return;
                try {
                  setIsDeleting(true);
                  const result = await onBulkDelete(Array.from(selectedIds));
                  const deletedCount = Number(result?.deletedCount || 0);
                  const skippedCount = Number(result?.skippedCount || 0);
                  if (deletedCount) toast.success(`${deletedCount} transaction${deletedCount > 1 ? "s" : ""} deleted`);
                  if (skippedCount) toast.warning(`${skippedCount} transaction${skippedCount > 1 ? "s were" : " was"} not deleted`);
                  setSelectedIds(new Set());
                } catch (e: any) {
                  toast.error(e?.response?.data?.message || "Failed to delete transactions");
                } finally {
                  setIsDeleting(false);
                  setShowBulkConfirm(false);
                }
              }}
            >
              {isDeleting ? "Deleting..." : "Delete All"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="rounded-card border border-border bg-card shadow-sm overflow-hidden">
        {/* Top Synchronized Scrollbar */}
        <div 
          ref={topScrollRef} 
          onScroll={handleTopScroll} 
          className="always-visible-scrollbar overflow-x-scroll w-full sticky top-0 z-20 bg-subtle border-b border-sunken hidden md:block"
        >
          <div style={{ width: tableWidth, height: '1px' }}></div>
        </div>

        {/* Main Table Container */}
        <div 
          ref={tableScrollRef}
          onScroll={handleTableScroll}
          className="always-visible-scrollbar overflow-scroll max-h-[500px] relative"
        >
          <Table className="min-w-[1500px]">
            <TableHeader className="sticky top-0 z-10 bg-background shadow-card"><TableRow className="bg-background hover:bg-background">
            {canDelete && <TableHead className="w-12 bg-background"><Checkbox className="rounded shadow-none border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" disabled={!selectableRows.length} checked={selectedIds.size > 0 && selectedIds.size === selectableRows.length} onCheckedChange={toggleAll} /></TableHead>}
            {["Date", "Number", "Type", "Description", "Account", "Category", "Vendor", "Source", "Sync", "Receipt", "Amount", "Status", "Actions"].map((h) => <TableHead key={h} className="text-muted-foreground uppercase text-xs tracking-wide bg-background">{h}</TableHead>)}
          </TableRow></TableHeader>
          <TableBody>{rows.map((tx) => (
            <TableRow key={tx.id} className={selectedIds.has(tx.id) ? "bg-success/10" : ""}>
              {canDelete && <TableCell><Checkbox className="rounded shadow-none border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" disabled={!selectableRows.some((row) => row.id === tx.id)} checked={selectedIds.has(tx.id)} onCheckedChange={() => toggleOne(tx.id)} /></TableCell>}
              <TableCell>{tx.transactionDate ? new Date(tx.transactionDate).toLocaleDateString() : "-"}</TableCell>
              <TableCell className="font-mono text-xs">{tx.transactionNumber || "-"}</TableCell>
              <TableCell><Badge variant={tx.type === "INCOME" ? "default" : "secondary"}>{tx.type}</Badge></TableCell>
              <TableCell className="min-w-56">{tx.description}</TableCell>
            <TableCell>{accountName(tx.accountId)}</TableCell>
            <TableCell>{categoryName(tx.categoryId)}</TableCell>
            <TableCell>{vendorName(tx.vendorId)}</TableCell>
            <TableCell>
              <div className="flex items-center gap-1">
                <Badge variant="outline">{tx.sourceType || "MANUAL"}</Badge>
                {sourcePath(tx) ? (
                  <Button variant="ghost" size="icon" className="h-7 w-7" title="Open source record" aria-label="Open source record" onClick={() => navigate(sourcePath(tx) || "/bookkeeping")}>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </div>
            </TableCell>
            <TableCell>{syncStatusBadge(tx)}</TableCell>
            <TableCell>
              <div className="flex items-center gap-1">
                {canPreviewReceipt && tx.fileId ? (
                  <Button variant="ghost" size="sm" onClick={() => void openReceiptPreview(tx.fileId!)}>
                    <Eye className="mr-1 h-3.5 w-3.5" />Open
                  </Button>
                ) : null}
                {canAttachReceipt && <label className="inline-flex cursor-pointer items-center rounded-xl px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-subtle transition-colors">
                  <Upload className="mr-1 h-3.5 w-3.5" />{tx.fileId ? "Replace" : "Upload"}
                  <input type="file" className="hidden" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void onReceipt(tx, file);
                    event.currentTarget.value = "";
                  }} />
                </label>}
              </div>
            </TableCell>
            <TableCell className={transactionAmountTone(tx).className}>{transactionAmountTone(tx).prefix}{money(tx.amount, tx.currency || "CAD")}</TableCell>
            <TableCell>{tx.isReconciled ? <Badge>Reconciled</Badge> : <Badge variant="outline">{tx.status}</Badge>}</TableCell>
            <TableCell>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="h-8 w-8 p-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-subtle">
                    <span className="sr-only">Open menu</span>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="rounded-xl">
                  {canReconcile && <DropdownMenuItem onClick={() => onToggleReconcile(tx)} className="cursor-pointer rounded-lg font-medium">
                    {tx.isReconciled || tx.status === "RECONCILED" ? "Unreconcile" : "Reconcile"}
                  </DropdownMenuItem>}
                  {canDelete && tx.status !== "VOID" && !(tx.isReconciled || tx.status === "RECONCILED") && (
                    <DropdownMenuItem onClick={() => onVoid(tx.id)} className="cursor-pointer rounded-lg text-destructive focus:text-destructive font-medium">
                      Void
                    </DropdownMenuItem>
                  )}
                  {canUpdate && tx.status !== "VOID" && !(tx.isReconciled || tx.status === "RECONCILED") ? (
                    <DropdownMenuItem onClick={() => onEdit?.(tx)} className="cursor-pointer rounded-lg font-medium">
                      Edit
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onClick={() => onTimeline?.(tx.id)} className="cursor-pointer rounded-lg font-medium text-primary focus:text-brand-active">
                    AI Timeline
                  </DropdownMenuItem>
                  {canDelete && <DropdownMenuSeparator />}
                  {canDelete && (tx.sourceType || "MANUAL") === "MANUAL" && !(tx.isReconciled || tx.status === "RECONCILED") ? (
                    <DropdownMenuItem onClick={() => {
                      onDelete?.(tx);
                    }} className="cursor-pointer rounded-lg text-destructive focus:text-destructive font-medium">
                      Delete
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}</TableBody>
      </Table>
        </div>
      </div>
    </div>
  );
}

function DataTable({ columns, rows }: { columns: string[]; rows: BookkeepingRecord[] }) {
  if (!rows.length) return <EmptyState title="No records yet." />;
  return (
    <div className="table-wrap">
      <Table><TableHeader><TableRow className="bg-background">{columns.map((col) => <TableHead key={col} className="text-muted-foreground uppercase text-xs tracking-wide">{col}</TableHead>)}</TableRow></TableHeader><TableBody>{rows.map((row, index) => <TableRow key={index}>{columns.map((col) => <TableCell key={col}>{row[col]}</TableCell>)}</TableRow>)}</TableBody></Table>
    </div>
  );
}

function ReconciliationPanel({ accounts, transactions, reconciliations, onSaved, canReconcile }: { accounts: BookkeepingRecord[]; transactions: BookkeepingRecord[]; reconciliations: BookkeepingRecord[]; onSaved: () => void; canReconcile: boolean }) {
  const [form, setForm] = useState<BookkeepingRecord>({ statementDate: today(), statementStartingBalance: "0", statementEndingBalance: "", transactionIds: [] });
  const selectedIds = Array.isArray(form.transactionIds) ? form.transactionIds : [];
  const accountTransactions = transactions.filter((tx) => tx.accountId === form.accountId && tx.status !== "VOID" && !tx.isReconciled);
  const selectedTotal = accountTransactions
    .filter((tx) => selectedIds.includes(tx.id))
    .reduce((sum, tx) => sum + (tx.type === "EXPENSE" || tx.type === "REFUND" ? -Number(tx.amount || 0) : Number(tx.amount || 0)), 0);
  const calculatedDifference = Number(form.statementEndingBalance || 0) - Number(form.statementStartingBalance || 0) - selectedTotal;
  const toggleTransaction = (id: string) => {
    setForm({
      ...form,
      transactionIds: selectedIds.includes(id) ? selectedIds.filter((value) => value !== id) : [...selectedIds, id],
    });
  };
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!form.accountId) {
      toast.error("Select the account to reconcile");
      return;
    }
    if (String(form.statementEndingBalance ?? "").trim() === "") {
      toast.error("Enter the statement ending balance");
      return;
    }
    try {
      setSaving(true);
      await createReconciliation({
        ...form,
        statementStartingBalance: String(form.statementStartingBalance ?? "").trim() || "0",
      });
      toast.success("Reconciliation draft created");
      setForm({ statementDate: today(), statementStartingBalance: "0", statementEndingBalance: "", transactionIds: [] });
      onSaved();
    } catch (error: any) {
      toast.error(apiErrorMessage(error, "Failed to create reconciliation"));
    } finally {
      setSaving(false);
    }
  };
  const runReconciliationAction = async (action: () => Promise<unknown>, success: string, failure: string) => {
    try {
      await action();
      toast.success(success);
      onSaved();
    } catch (error: any) {
      toast.error(apiErrorMessage(error, failure));
    }
  };
  return (
    <div className="grid grid-cols-2 gap-6 lg:grid-cols-3">
      {canReconcile && <Panel>
        <h2 className="mb-4 text-lg font-semibold text-foreground">New Reconciliation</h2>
        <div className="space-y-4">
          <Field label="Account"><Select value={form.accountId || ""} onValueChange={(accountId) => setForm({ ...form, accountId })}><SelectTrigger className="rounded-xl h-10 border-border"><SelectValue placeholder="Select account" /></SelectTrigger><SelectContent className="rounded-xl">{accounts.map((a) => <SelectItem key={a.id} value={a.id} className="rounded-xl">{a.name}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="Statement Date"><Input type="date" value={form.statementDate} onChange={(e) => setForm({ ...form, statementDate: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <Field label="Starting Balance"><Input type="number" value={form.statementStartingBalance} onChange={(e) => setForm({ ...form, statementStartingBalance: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <Field label="Ending Balance"><Input type="number" value={form.statementEndingBalance} onChange={(e) => setForm({ ...form, statementEndingBalance: e.target.value })} className="rounded-xl h-10 border-border focus-visible:ring-primary/20" /></Field>
          <Metric label="Selected movement" value={money(selectedTotal)} />
          <Metric label="Calculated difference" value={money(calculatedDifference)} />
          <div className="max-h-56 space-y-2 overflow-auto rounded-xl border border-border bg-background p-3 shadow-inner">
            {accountTransactions.length ? accountTransactions.map((tx) => (
              <label key={tx.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm bg-card border border-border shadow-sm hover:border-primary/30 transition-all">
                <Checkbox checked={selectedIds.includes(tx.id)} onCheckedChange={() => toggleTransaction(tx.id)} className="data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{tx.description}</span>
                <span className={`font-semibold ${tx.type === "EXPENSE" ? "text-destructive" : "text-brand-active"}`}>{money(tx.amount, tx.currency || "CAD")}</span>
              </label>
            )) : <p className="py-4 text-center text-sm font-medium text-muted-foreground">Select an account to choose unreconciled transactions.</p>}
          </div>
          <Button onClick={save} disabled={saving} className="w-full rounded-xl bg-primary hover:bg-brand-active text-primary-foreground">{saving ? "Saving..." : "Create Draft"}</Button>
        </div>
      </Panel>}
      <Panel className={canReconcile ? "lg:col-span-2" : "lg:col-span-3"}>
        <h2 className="mb-4 text-lg font-semibold text-foreground">Reconciliations</h2>
        <DataTable columns={["Date", "Account", "Ending", "Difference", "Status", "Action"]} rows={reconciliations.map((r) => ({ Date: r.statementDate ? new Date(r.statementDate).toLocaleDateString() : "-", Account: accounts.find((a) => a.id === r.accountId)?.name || "-", Ending: money(r.statementEndingBalance), Difference: money(r.difference), Status: r.status, Action: canReconcile && r.status === "DRAFT" ? <div className="flex gap-1"><Button variant="ghost" size="sm" onClick={() => runReconciliationAction(() => completeReconciliation(r.id), "Reconciliation completed", "Failed to complete reconciliation")}>Complete</Button><Button variant="ghost" size="sm" onClick={() => runReconciliationAction(() => deleteReconciliation(r.id), "Reconciliation voided", "Failed to void reconciliation")}>Void</Button></div> : "-" }))} />
      </Panel>
    </div>
  );
}

function RecurringPanel({ accounts, categories, vendors, rules, onSaved, canCreate, canDelete }: { accounts: BookkeepingRecord[]; categories: BookkeepingRecord[]; vendors: BookkeepingRecord[]; rules: BookkeepingRecord[]; onSaved: () => void; canCreate: boolean; canDelete: boolean }) {
  const create = async (data: BookkeepingRecord) => {
    const currency = recurringPostingCurrency(data, accounts, categories);
    await createRecurringRule({ ...data, currency, nextRunAt: data.nextRunAt || today() });
    onSaved();
  };
  return (
    <Panel>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Recurring Income & Expenses</h2>
        {canCreate && <div className="flex gap-3">
          <Button variant="outline" onClick={async () => {
            try {
              const result = await runDueRecurringRules();
              const created = Number(result?.created || 0);
              toast.success(created ? `Due rules processed: ${created} transaction${created === 1 ? "" : "s"} posted` : "No recurring rules were due");
              onSaved();
            } catch (error: any) {
              toast.error(apiErrorMessage(error, "Failed to run due recurring rules"));
            }
          }} className="rounded-xl h-10">Run Due</Button>
          <SimpleCreateDialog title="Recurring Rule" trigger={<Button className="rounded-xl bg-primary hover:bg-brand-active text-primary-foreground"><Plus className="mr-2 h-4 w-4" />Rule</Button>} fields={[
            { key: "name", label: "Name" },
            { key: "type", label: "Type", options: ["INCOME", "EXPENSE"], onChange: (form, value) => ({ ...form, type: value, categoryId: "" }) },
            { key: "amount", label: "Amount", type: "number" },
            { key: "accountId", label: "Account", options: recurringAssetAccounts(accounts).map((account) => ({ value: account.id, label: account.name })), onChange: (form, value) => ({ ...form, accountId: value, categoryId: "" }) },
            { key: "categoryId", label: "Category", options: (form) => recurringCategories(categories, accounts, form.type, form.accountId).map((category) => ({ value: category.id, label: category.name })) },
            { key: "vendorId", label: "Vendor", options: vendors.filter((vendor) => vendor.isActive !== false).map((vendor) => ({ value: vendor.id, label: vendor.name })) },
            { key: "frequency", label: "Frequency", options: ["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"] },
            { key: "nextRunAt", label: "Next Run", type: "date" },
          ]} onSubmit={create} />
        </div>}
      </div>
      <DataTable columns={["Name", "Type", "Amount", "Frequency", "Next Run", "Status", "Actions"]} rows={rules.map((r) => ({ Name: r.name, Type: r.type, Amount: money(r.amount, r.currency || "CAD"), Frequency: r.frequency, "Next Run": r.nextRunAt ? new Date(r.nextRunAt).toLocaleDateString() : "-", Status: r.isActive ? "Active" : "Inactive", Actions: canDelete && r.isActive ? <Button variant="ghost" size="sm" onClick={async () => { try { await deleteRecurringRule(r.id); toast.success("Recurring rule deactivated"); onSaved(); } catch (error: any) { toast.error(apiErrorMessage(error, "Failed to deactivate recurring rule")); } }}>Deactivate</Button> : "-" }))} />
    </Panel>
  );
}

function ReportsPanel({ reports, dateFrom, dateTo, canExport }: { reports: BookkeepingRecord; dateFrom: string; dateTo: string; canExport: boolean }) {
  const download = async (path: "transactions-export" | "profit-loss-export") => {
    try {
      const blob = await downloadBookkeepingCsv(path, { dateFrom, dateTo });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${path}${dateFrom || dateTo ? `-${dateFrom || "start"}-${dateTo || "today"}` : ""}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast.error(apiErrorMessage(error, "Export failed"));
    }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold text-foreground">Profit & Loss</h2>{canExport && <Button variant="outline" size="sm" onClick={() => download("profit-loss-export")} className="rounded-lg h-9"><Download className="mr-2 h-4 w-4" />CSV</Button>}</div>
        <Metric label="Income" value={money(reports.profitLoss?.totals?.income)} />
        <Metric label="Expenses" value={money(reports.profitLoss?.totals?.expenses)} />
        <Metric label="Net Profit" value={money(reports.profitLoss?.netProfit)} />
      </Panel>
      <Panel>
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold text-foreground">Cash Flow</h2>{canExport && <Button variant="outline" size="sm" onClick={() => download("transactions-export")} className="rounded-lg h-9"><Download className="mr-2 h-4 w-4" />Transactions</Button>}</div>
        <Metric label="Money In" value={money(reports.cashFlow?.moneyIn)} />
        <Metric label="Money Out" value={money(reports.cashFlow?.moneyOut)} />
        <Metric label="Net Movement" value={money(reports.cashFlow?.netCashMovement)} />
      </Panel>
      <Panel>
        <h2 className="mb-4 text-lg font-semibold text-foreground">Tax Summary</h2>
        <Metric label="Tax Collected" value={money(reports.taxSummary?.taxCollected)} />
        <Metric label="Tax Paid" value={money(reports.taxSummary?.taxPaid)} />
        <Metric label="Net Tax Estimate" value={money(reports.taxSummary?.netTaxEstimate)} />
      </Panel>
      <Panel>
        <h2 className="mb-4 text-lg font-semibold text-foreground">Balance Sheet</h2>
        <Metric label="Assets" value={money(reports.balanceSheet?.asset?.total)} />
        <Metric label="Liabilities" value={money(reports.balanceSheet?.liability?.total)} />
        <Metric label="Equity" value={money(reports.balanceSheet?.equity?.total)} />
        {reports.balanceSheet?.isBalanced === false && (
          <p role="alert" className="mt-3 text-sm text-warning">
            Accounts do not balance. Difference: {money(reports.balanceSheet.difference)}. Review journal and account postings before using this report.
          </p>
        )}
      </Panel>
    </div>
  );
}
