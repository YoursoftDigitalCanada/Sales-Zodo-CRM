import { useEffect, useMemo, useRef, useState } from "react";
import { BrainCircuit, Check, CreditCard, Download, FileSpreadsheet, FileText, Landmark, Loader2, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import {
  BookkeepingRecord,
  createImportSession,
  downloadStatementExport,
  finalizeImportSession,
  getImportSession,
  getImportSessions,
  getRawImportTransactions,
  processImportSession,
  updateRawImportTransaction,
  uploadStatementCsv,
} from "@/features/bookkeeping";
import { getWorkspaceCurrency } from "@/lib/workspace-currency";

type StatementMode = "BANK" | "CREDIT_CARD";

/** Formats money, falling back to the workspace currency when a statement row carries a blank or non-ISO currency such as "$". */
export const money = (value: unknown, currency?: unknown) => {
  const code = typeof currency === "string" && /^[A-Za-z]{3}$/.test(currency.trim()) ? currency.trim().toUpperCase() : getWorkspaceCurrency();
  try {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency: code }).format(Number(value || 0));
  } catch {
    return new Intl.NumberFormat("en-CA", { style: "currency", currency: getWorkspaceCurrency() }).format(Number(value || 0));
  }
};

/** Bodies are sent as JSON text and the API caps requests at 10 MB, so keep the CSV well under that. */
export const MAX_STATEMENT_CSV_BYTES = 5 * 1024 * 1024;

export function statementCsvError(file: File) {
  const name = file.name.toLowerCase();
  const csvType = ["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain", ""].includes(file.type);
  if (!name.endsWith(".csv") || !csvType) return "Choose a .csv statement file.";
  if (file.size === 0) return "This CSV file is empty.";
  if (file.size > MAX_STATEMENT_CSV_BYTES) return "Statement CSV files must be 5 MB or smaller. Split larger statements by month.";
  return null;
}

/** Money-out rows get a "-" in red: expenses, and transfers that leave the account (debits). */
export function isStatementMoneyOut(transactionType: string, normalizedType: unknown) {
  if (transactionType === "EXPENSE") return true;
  if (transactionType === "TRANSFER") return String(normalizedType || "").toUpperCase() !== "CREDIT";
  return false;
}

const dateLabel = (value: unknown) => {
  const text = String(value || "");
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return text || "-";
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("en-CA");
};

const errorMessage = (error: any, fallback: string) => {
  const details = error?.response?.data?.details?.errors;
  const first = details && Object.values(details).flat().find((item) => typeof item === "string");
  return String(first || error?.response?.data?.message || error?.message || fallback);
};

const transactionTypeOf = (row: BookkeepingRecord) => {
  const normalized = row.normalizedData || {};
  const overrides = row.manualOverrides || {};
  return String(row.status === "FINALIZED" && row.postedType
    ? row.postedType
    : overrides.transactionType || row.aiTransactionType || (normalized.type === "CREDIT" ? "INCOME" : "EXPENSE")).toUpperCase();
};

const statusTone: Record<string, string> = {
  FINALIZED: "bg-success/10 text-success",
  CATEGORIZED: "bg-info/10 text-info",
  NEEDS_REVIEW: "bg-warning/10 text-warning",
  SKIPPED: "bg-sunken text-body-text",
  PENDING: "bg-sunken text-body-text",
};

const months = [
  ["01", "January"],
  ["02", "February"],
  ["03", "March"],
  ["04", "April"],
  ["05", "May"],
  ["06", "June"],
  ["07", "July"],
  ["08", "August"],
  ["09", "September"],
  ["10", "October"],
  ["11", "November"],
  ["12", "December"],
] as const;

export function StatementImportPanel({
  mode,
  accounts,
  categories,
  vendors,
  onPosted,
  onSummaryChange,
  globalSearch = "",
  globalType = "",
  globalDateFrom = "",
  globalDateTo = "",
}: {
  mode: StatementMode;
  accounts: BookkeepingRecord[];
  categories: BookkeepingRecord[];
  vendors: BookkeepingRecord[];
  onPosted: () => void;
  onSummaryChange?: (summary: { charges: number; credits: number; net: number; largestCharge: number; rows: number } | null) => void;
  globalSearch?: string;
  globalType?: string;
  globalDateFrom?: string;
  globalDateTo?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const prefix = mode === "BANK" ? "Bank statement" : "Credit card statement";
  const [sessions, setSessions] = useState<BookkeepingRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState("");
  const [session, setSession] = useState<BookkeepingRecord | null>(null);
  const [rows, setRows] = useState<BookkeepingRecord[]>([]);
  const [accountId, setAccountId] = useState("");
  const [directionSide, setDirectionSide] = useState<"DEBIT" | "CREDIT" | "">("");
  const [busy, setBusy] = useState(false);
  const [loadingRows, setLoadingRows] = useState(true);
  const [confirmPostOpen, setConfirmPostOpen] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);
  const [filterDate, setFilterDate] = useState("");
  const [filterMonth, setFilterMonth] = useState("ALL");
  const [filterYear, setFilterYear] = useState("ALL");

  const eligibleAccounts = useMemo(() => accounts.filter((account) => {
    if (!account.isActive) return false;
    if (mode === "CREDIT_CARD") {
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
    return account.type === "ASSET" && (account.isBankAccount || ["CHECKING", "SAVINGS", "CASH"].includes(String(account.subtype || "").toUpperCase()));
  }), [accounts, mode]);

  const loadSession = async (id: string) => {
    if (!id) {
      setSession(null);
      setRows([]);
      return;
    }
    setLoadingRows(true);
    try {
      const [details, raw] = await Promise.all([
        getImportSession(id),
        getRawImportTransactions(id, { limit: 5000 }),
      ]);
      setSession(details);
      setRows(raw.data || []);
    } finally {
      setLoadingRows(false);
    }
  };

  const loadSessions = async (preferredId?: string) => {
    setLoadingRows(true);
    try {
      const result = await getImportSessions({ limit: 100 });
      const matching = (result.data || []).filter((item) => String(item.name || "").startsWith(prefix));
      setSessions(matching);
      const nextId = [preferredId, activeSessionId].find((id) => matching.some((item) => item.id === id)) || matching[0]?.id || "";
      setActiveSessionId(nextId);
      await loadSession(nextId);
    } finally {
      setLoadingRows(false);
    }
  };

  useEffect(() => {
    setAccountId("");
    setDirectionSide("");
    setFilterDate("");
    setFilterMonth("ALL");
    setFilterYear("ALL");
    loadSessions().catch((error) => toast.error(errorMessage(error, `Could not load ${prefix.toLowerCase()} imports.`)));
    // The mode identifies an independent workspace; selection changes are handled explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const availableYears = useMemo(() => Array.from(new Set(rows
    .map((row) => String(row.normalizedData?.date || "").match(/^(\d{4})-\d{2}-\d{2}/)?.[1])
    .filter((year): year is string => Boolean(year))))
    .sort((a, b) => Number(b) - Number(a)), [rows]);

  const filteredRows = useMemo(() => rows.filter((row) => {
    const normalized = row.normalizedData || {};
    const overrides = row.manualOverrides || {};
    const dateMatch = String(normalized.date || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    const transactionDate = dateMatch?.slice(1);
    const isoDate = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : "";
    const transactionType = transactionTypeOf(row);
    const searchTerm = globalSearch.trim().toLowerCase();
    const searchableText = [
      normalized.description,
      normalized.merchant,
      normalized.reference,
      overrides.vendor,
      row.aiVendor,
      overrides.category,
      row.aiCategory,
    ].filter(Boolean).join(" ").toLowerCase();

    if (searchTerm && !searchableText.includes(searchTerm)) return false;
    if (globalType && globalType !== "ALL" && transactionType !== globalType) return false;
    if (globalDateFrom && (!isoDate || isoDate < globalDateFrom)) return false;
    if (globalDateTo && (!isoDate || isoDate > globalDateTo)) return false;
    if (!transactionDate) return !filterDate && filterMonth === "ALL" && filterYear === "ALL";
    const [year, month, day] = transactionDate;
    if (filterDate && `${year}-${month}-${day}` !== filterDate) return false;
    if (filterMonth !== "ALL" && month !== filterMonth) return false;
    if (filterYear !== "ALL" && year !== filterYear) return false;
    return true;
  }), [filterDate, filterMonth, filterYear, globalDateFrom, globalDateTo, globalSearch, globalType, rows]);

  const statementSummary = useMemo(() => {
    const activeRows = filteredRows.filter((row) => row.status !== "SKIPPED" && Number(row.duplicateScore || 0) < 95);
    let charges = 0;
    let credits = 0;
    let largestCharge = 0;
    activeRows.forEach((row) => {
      const normalized = row.normalizedData || {};
      const transactionType = transactionTypeOf(row);
      const amount = Math.abs(Number(normalized.amount || 0));
      const isCredit = ["INCOME", "REFUND", "CASHBACK", "TRANSFER", "CREDIT_CARD_PAYMENT"].includes(transactionType);
      if (isCredit) {
        credits += amount;
      } else {
        charges += amount;
        largestCharge = Math.max(largestCharge, amount);
      }
    });
    return { charges, credits, net: charges - credits, largestCharge, rows: activeRows.length };
  }, [filteredRows]);

  useEffect(() => {
    if (!onSummaryChange) return;
    onSummaryChange(rows.length ? statementSummary : null);
    return () => onSummaryChange(null);
  }, [onSummaryChange, rows.length, statementSummary]);

  const upload = async (file: File) => {
    if (!accountId || !directionSide) {
      toast.error("Choose the statement account and transaction direction before uploading.");
      return;
    }
    // Check the file before an import session is created, so rejected files don't leave empty sessions behind.
    const fileProblem = statementCsvError(file);
    if (fileProblem) {
      toast.error(fileProblem);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    try {
      setBusy(true);
      const created = await createImportSession(`${prefix} - ${file.name}`);
      const uploaded = await uploadStatementCsv(created.id, file, accountId, mode === "BANK"
        ? { statementType: "BANK", bankInflowSide: directionSide }
        : { statementType: "CREDIT_CARD", cardPurchaseSide: directionSide });
      if (uploaded.postingHoldReason) toast.warning(String(uploaded.postingHoldReason));
      const detected = String(uploaded.provider || uploaded.uploadedFile?.provider || "UNKNOWN");
      if (mode === "CREDIT_CARD" && detected !== "CREDIT_CARD") {
        toast.warning("The file did not identify itself as a credit-card statement. Please review the detected account and transaction types.");
      }
      if (mode === "BANK" && detected === "CREDIT_CARD") {
        toast.warning("This looks like a credit-card statement. It is available in this review session, but the Credit Cards tab is the better home for it.");
      }
      await processImportSession(created.id);
      await loadSessions(created.id);
      toast.success(`${uploaded.totalRows || 0} statement rows analyzed`);
    } catch (error: any) {
      toast.error(errorMessage(error, "Statement upload failed."));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const saveReview = async (row: BookkeepingRecord, patch: BookkeepingRecord) => {
    if (!activeSessionId || ["FINALIZED", "CANCELLED"].includes(String(session?.status)) || ["FINALIZED", "SKIPPED"].includes(String(row.status))) return;
    try {
      const updated = await updateRawImportTransaction(activeSessionId, row.id, patch);
      setRows((current) => current.map((item) => item.id === row.id ? updated : item));
      toast.success("Classification updated");
    } catch (error: any) {
      toast.error(errorMessage(error, "Could not update this transaction."));
    }
  };

  const finalize = async () => {
    if (!activeSessionId || busy) return;
    setConfirmPostOpen(false);
    try {
      setBusy(true);
      const result = await finalizeImportSession(activeSessionId);
      await loadSessions(activeSessionId);
      onPosted();
      const skipped = Number(result.totalSkipped || 0);
      toast.success(`${result.totalCreated || 0} transactions posted${skipped ? `, ${skipped} still need review` : ""}`);
    } catch (error: any) {
      toast.error(errorMessage(error, "Could not post statement transactions."));
    } finally {
      setBusy(false);
    }
  };

  const exportStatement = async (format: "csv" | "pdf") => {
    if (!activeSessionId) return;
    try {
      setExporting(format);
      const { blob, fileName } = await downloadStatementExport(activeSessionId, format, {
        mode,
        search: globalSearch || undefined,
        type: globalType && globalType !== "ALL" ? globalType : undefined,
        dateFrom: globalDateFrom || undefined,
        dateTo: globalDateTo || undefined,
        exactDate: filterDate || undefined,
        month: filterMonth !== "ALL" ? filterMonth : undefined,
        year: filterYear !== "ALL" ? filterYear : undefined,
      });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // Revoking right after click() can cancel the download in some browsers (NEW-027, as UX-449).
      window.setTimeout(() => window.URL.revokeObjectURL(url), 30_000);
      toast.success(`${format.toUpperCase()} export downloaded`);
    } catch (error: any) {
      toast.error(errorMessage(error, "Statement export failed."));
    } finally {
      setExporting(null);
    }
  };

  const reviewCount = filteredRows.filter((row) => row.status === "NEEDS_REVIEW").length;
  const duplicateCount = filteredRows.filter((row) => Number(row.duplicateScore || 0) >= 95).length;
  const readyCount = filteredRows.filter((row) => ["CATEGORIZED", "PENDING", "MATCHED"].includes(String(row.status))).length;
  const postableCount = rows.filter((row) => Number(row.duplicateScore || 0) < 95 && ["CATEGORIZED", "PENDING", "MATCHED"].includes(String(row.status))).length;
  const sessionClosed = ["FINALIZED", "CANCELLED"].includes(String(session?.status));
  const hasFilters = Boolean(
    filterDate
    || filterMonth !== "ALL"
    || filterYear !== "ALL"
    || globalSearch.trim()
    || (globalType && globalType !== "ALL")
    || globalDateFrom
    || globalDateTo,
  );
  const Icon = mode === "BANK" ? Landmark : CreditCard;

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info"><Icon className="h-5 w-5" /></div>
          <div>
            <h2 className="text-lg font-semibold text-foreground">{mode === "BANK" ? "Bank Statements" : "Credit Card Statements"}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Upload a CSV, let AI classify income and spending, review the results, then post approved rows to the ledger.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full space-y-1 sm:w-auto sm:min-w-56">
            <Label id={`${mode}-statement-account-label`} className="text-xs text-muted-foreground">Statement account</Label>
            <Select value={accountId} onValueChange={setAccountId}>
              <SelectTrigger aria-labelledby={`${mode}-statement-account-label`} className="h-10 rounded-xl"><SelectValue placeholder="Select account" /></SelectTrigger>
              <SelectContent>
                {eligibleAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {!eligibleAccounts.length && <p className="text-xs text-warning">Create a {mode === "BANK" ? "bank" : "credit-card"} account in Accounts first.</p>}
          </div>
          <div className="w-full space-y-1 sm:w-auto sm:min-w-64">
            <Label id={`${mode}-statement-direction-label`} className="text-xs text-muted-foreground">{mode === "BANK" ? "Deposits appear as" : "Card charges appear as"}</Label>
            <Select value={directionSide} onValueChange={(value) => setDirectionSide(value as "DEBIT" | "CREDIT")}>
              <SelectTrigger aria-labelledby={`${mode}-statement-direction-label`} className="h-10 rounded-xl"><SelectValue placeholder="Select statement direction" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="CREDIT">Credit column or positive amount</SelectItem>
                <SelectItem value="DEBIT">Debit column or negative amount</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={() => inputRef.current?.click()} disabled={busy || !accountId || !directionSide} className="h-10 rounded-xl bg-primary hover:bg-brand-active">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}Upload CSV (max 5 MB)
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={!activeSessionId || rows.length === 0 || Boolean(exporting)} className="h-10 rounded-xl">
                {exporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportStatement("pdf")}><FileText className="mr-2 h-4 w-4" />Export branded PDF</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportStatement("csv")}><FileSpreadsheet className="mr-2 h-4 w-4" />Export CSV</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) upload(file);
          }} />
        </div>
      </div>

      <div className="flex flex-col gap-3 border-y border-border py-4 md:flex-row md:items-end">
        <div className="w-full space-y-1 md:w-auto md:min-w-72">
          <Label id={`${mode}-import-session-label`} className="text-xs text-muted-foreground">Import session</Label>
          <Select value={activeSessionId || "NONE"} onValueChange={(value) => {
            const id = value === "NONE" ? "" : value;
            setActiveSessionId(id);
            loadSession(id).catch((error) => toast.error(errorMessage(error, "Could not load the import session.")));
          }}>
            <SelectTrigger aria-labelledby={`${mode}-import-session-label`} className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE">{sessions.length ? "No session selected" : "No imports yet"}</SelectItem>
              {sessions.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-1 flex-wrap gap-2">
          <Badge variant="outline">{hasFilters ? `${filteredRows.length} of ${rows.length} rows` : `${rows.length} rows`}</Badge>
          <Badge className="bg-info/10 text-info hover:bg-info/15">{readyCount} ready</Badge>
          <Badge className="bg-warning/10 text-warning hover:bg-warning/15">{reviewCount} review</Badge>
          <Badge className="bg-sunken text-body-text hover:bg-sunken">{duplicateCount} duplicates</Badge>
          {session?.status ? <Badge variant="outline">Session: {session.status}</Badge> : null}
        </div>
        <Button variant="outline" size="icon" title="Refresh import" disabled={!activeSessionId || busy} onClick={() => loadSession(activeSessionId).catch((error) => toast.error(errorMessage(error, "Could not refresh the import session.")))}>
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Button onClick={() => setConfirmPostOpen(true)} disabled={!activeSessionId || busy || sessionClosed || postableCount === 0} className="rounded-xl bg-brand-active hover:bg-success">
          <Check className="mr-2 h-4 w-4" />Post ready transactions
        </Button>
      </div>

      <AlertDialog open={confirmPostOpen} onOpenChange={(open) => { if (!busy) setConfirmPostOpen(open); }}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Post {postableCount} transaction{postableCount === 1 ? "" : "s"} to the ledger?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              This posts every ready row in this statement session ({postableCount}), not only the rows shown.
              {hasFilters && postableCount !== readyCount ? ` Your filters currently show ${readyCount} ready row${readyCount === 1 ? "" : "s"}; the rest will be posted too.` : ""}
              {" "}Rows that need review or look like duplicates are skipped. Posted rows update account balances.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl" disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl" disabled={busy} onClick={(event) => { event.preventDefault(); void finalize(); }}>
              Post {postableCount} transaction{postableCount === 1 ? "" : "s"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {rows.length ? (
        <div className="flex flex-col gap-3 rounded-xl bg-background p-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="min-w-44 flex-1 space-y-1">
            <Label className="text-xs text-muted-foreground">Exact date</Label>
            <Input
              type="date"
              value={filterDate}
              onChange={(event) => setFilterDate(event.target.value)}
              className="h-10 bg-card"
            />
          </div>
          <div className="min-w-40 flex-1 space-y-1">
            <Label className="text-xs text-muted-foreground">Month</Label>
            <Select value={filterMonth} onValueChange={setFilterMonth}>
              <SelectTrigger className="h-10 bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All months</SelectItem>
                {months.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-36 flex-1 space-y-1">
            <Label className="text-xs text-muted-foreground">Year</Label>
            <Select value={filterYear} onValueChange={setFilterYear}>
              <SelectTrigger className="h-10 bg-card"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All years</SelectItem>
                {availableYears.map((year) => <SelectItem key={year} value={year}>{year}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!hasFilters}
            onClick={() => {
              setFilterDate("");
              setFilterMonth("ALL");
              setFilterYear("ALL");
            }}
            className="h-10"
          >
            Clear filters
          </Button>
        </div>
      ) : null}

      {!rows.length && loadingRows ? (
        <div role="status" className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background p-8 text-center">
          <Loader2 className="mb-3 h-8 w-8 animate-spin text-primary" />
          <p className="font-medium text-foreground">Loading statement imports...</p>
        </div>
      ) : !rows.length ? (
        <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background p-8 text-center">
          <FileSpreadsheet className="mb-3 h-9 w-9 text-primary" />
          <p className="font-medium text-foreground">{!activeSessionId && sessions.length ? "No import session selected" : "No statement rows yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{!activeSessionId && sessions.length ? "Pick a previous import above, or upload a new CSV." : "Upload a CSV to create an AI-assisted review list."}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="max-h-[560px] overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-background">
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>AI Type</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.map((row) => {
                  const normalized = row.normalizedData || {};
                  const overrides = row.manualOverrides || {};
                  const transactionType = transactionTypeOf(row);
                  const category = overrides.category || row.aiCategory || "Uncategorized";
                  const vendor = overrides.vendor || row.aiVendor || normalized.merchant || "Unknown";
                  const reviewReason = Array.isArray(row.validationStatus)
                    ? row.validationStatus.filter((value: unknown) => typeof value === "string").join("; ")
                    : typeof row.validationStatus === "string" ? row.validationStatus : "";
                  const rowClosed = sessionClosed || ["FINALIZED", "SKIPPED"].includes(String(row.status));
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap">{dateLabel(normalized.date)}</TableCell>
                      <TableCell className="min-w-64">
                        <p className="font-medium text-foreground">{normalized.description}</p>
                        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <BrainCircuit className="h-3 w-3" />{Math.round(Number(row.aiConfidence || 0) * 100)}% confidence
                          {row.aiReason ? ` · ${row.aiReason}` : ""}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Select value={transactionType} disabled={rowClosed} onValueChange={(value) => saveReview(row, { transactionType: value })}>
                          <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                          <SelectContent>{["EXPENSE", "INCOME", "TRANSFER", "REFUND"].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Select value={category} disabled={rowClosed} onValueChange={(value) => saveReview(row, { category: value })}>
                          <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {!categories.some((item) => item.name === category) ? <SelectItem value={category}>{category} (new)</SelectItem> : null}
                            {categories.filter((item) => item.type === (transactionType === "INCOME" || transactionType === "REFUND" ? "INCOME" : "EXPENSE")).map((item) => <SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Select value={vendor} disabled={rowClosed} onValueChange={(value) => saveReview(row, { vendor: value })}>
                          <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {!vendors.some((item) => item.name === vendor) ? <SelectItem value={vendor}>{vendor} (new)</SelectItem> : null}
                            {vendors.map((item) => <SelectItem key={item.id} value={item.name}>{item.name}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className={`text-right font-semibold ${isStatementMoneyOut(transactionType, normalized.type) ? "text-destructive" : "text-success"}`}>
                        {isStatementMoneyOut(transactionType, normalized.type) ? "-" : "+"}{money(Math.abs(Number(normalized.amount || 0)), normalized.currency)}
                      </TableCell>
                      <TableCell>
                        <Badge className={statusTone[row.status] || "bg-sunken text-body-text"}>{row.status}</Badge>
                        {Number(row.duplicateScore || 0) >= 95 ? <p className="mt-1 text-xs text-warning">Duplicate</p> : null}
                        {reviewReason && <p className="mt-1 max-w-64 text-xs text-warning">{reviewReason}</p>}
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!filteredRows.length ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-sm text-muted-foreground">
                      No transactions match the selected date filters.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </section>
  );
}
