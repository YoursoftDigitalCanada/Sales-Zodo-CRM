// src/pages/RoofEstimator.tsx — Estimates Landing Page (Client List style)

import { Card, Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplKpis, TplPage } from "@/pages/field/TplPage";
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
  ClipboardList,
  DollarSign,
  Download,
  Eye,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  TrendingUp,
  Triangle,
  Wallet,
} from "lucide-react";
import {
  getEstimates,
  getEstimateStatistics,
  deleteEstimate,
  type RoofEstimate,
  type EstimateStatistics,
} from "@/features/roof-estimator/services/roof-estimator-service";
import {
  getWallet,
  addFunds as addWalletFunds,
  getTransactions,
  type WalletInfo,
  type WalletTransaction,
} from "@/features/wallet/services/wallet-service";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import useIsMobile from "@/hooks/useIsMobile";
import {
  ListCardSkeleton,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

/* ─── Helpers ──────────────────────────────────────────────── */

const fmt = (n: number | null | undefined) =>
  n != null ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—";
const fmtArea = (n: number | null | undefined) =>
  n != null ? `${n.toLocaleString("en-US", { maximumFractionDigits: 0 })} sq ft` : "—";
const fmtPct = (n: number | null | undefined) =>
  n != null ? `${n.toFixed(1)}%` : "—";
const short = (id: string) => id.slice(0, 8).toUpperCase();
const fmtDate = (d: string) =>
  new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} took too long to load.`)), ms);

    promise
      .then(resolve)
      .catch(reject)
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  });
};

const getEstimatePartyName = (estimate: RoofEstimate) => {
  const leadName = `${estimate.lead?.firstName || ""} ${estimate.lead?.lastName || ""}`.trim();
  return estimate.client?.clientName || leadName || estimate.lead?.companyName || "—";
};
/* ─── Status Badge ─────────────────────────────────────────── */

function StatusBadge({ status }: { status: string }) {
  const classes =
    status === "completed"
      ? "bg-success/10 text-success"
      : status === "sent"
      ? "bg-primary/10 text-primary"
      : "bg-warning/10 text-warning";
  const dotClasses =
    status === "completed"
      ? "bg-success"
      : status === "sent"
      ? "bg-primary"
      : "bg-warning";

  return (
    <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold capitalize", classes)}>
      <span className={cn("w-1.5 h-1.5 rounded-full", dotClasses)} />
      {status}
    </span>
  );
}

/* ─── Estimate Row (Table View) ──────────────────────────── */

function EstimateRow({
  est,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  canUpdate,
  canDelete,
}: {
  est: RoofEstimate;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
}) {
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
      <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={isSelected}
          onCheckedChange={onSelect}
          className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      </td>
      <td className="py-4 px-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center text-primary">
            <FileText size={16} />
          </div>
          <div>
            <div className="font-semibold text-foreground group-hover:text-primary transition-colors font-mono text-sm">
              {short(est.id)}
            </div>
            <div className="text-xs text-muted-foreground">{fmtDate(est.createdAt)}</div>
          </div>
        </div>
      </td>
      <td className="py-4 px-4">
        <span className="text-sm font-medium text-foreground">{getEstimatePartyName(est)}</span>
      </td>
      <td className="py-4 px-4">
        <span className="text-sm text-muted-foreground truncate max-w-[200px] block">{est.address}</span>
      </td>
      <td className="py-4 px-4">
        <span className="text-sm text-muted-foreground">{fmtArea(est.roofAreaSqft)}</span>
      </td>
      <td className="py-4 px-4">
        <span className="text-sm font-semibold text-foreground">
          {fmt(est.finalEstimatePrice ?? est.totalEstimate)}
        </span>
      </td>
      <td className="py-4 px-4">
        <StatusBadge status={est.status || "draft"} />
      </td>
      <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {est.pdfUrl && (
            <motion.a
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              href={est.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="p-2 rounded-md hover:bg-success/10 text-success transition-colors"
              title="View Report"
            >
              <Eye size={16} />
            </motion.a>
          )}
          {canUpdate ? (
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={onEdit}
              className="p-2 rounded-md hover:bg-warning/10 text-warning transition-colors"
              title="Edit"
            >
              <Pencil size={16} />
            </motion.button>
          ) : null}
          {canDelete ? (
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={onDelete}
              className="p-2 rounded-md hover:bg-destructive/10 text-destructive transition-colors"
              title="Delete"
            >
              <Trash2 size={16} />
            </motion.button>
          ) : null}
        </div>
      </td>
    </motion.tr>
  );
}

/* ─── Estimate Card (Grid View) ──────────────────────────── */

function EstimateCard({
  est,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  canUpdate,
  canDelete,
}: {
  est: RoofEstimate;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      whileHover={{ y: -4 }}
      className={cn(
        "bg-card rounded-card border border-border p-5 cursor-pointer group",
        "hover:border-primary hover:shadow-lg transition-all",
        isSelected && "border-primary bg-primary/5"
      )}
      onClick={onView}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            onClick={(e) => e.stopPropagation()}
            className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
          />
          <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center text-primary">
            <FileText size={16} />
          </div>
        </div>
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {est.pdfUrl && (
            <a
              href={est.pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-md hover:bg-success/10 text-success transition-colors"
              title="View Report"
            >
              <Eye size={14} />
            </a>
          )}
          {canUpdate ? (
            <button onClick={onEdit} className="p-1.5 rounded-md hover:bg-warning/10 text-warning transition-colors" title="Edit">
              <Pencil size={14} />
            </button>
          ) : null}
          {canDelete ? (
            <button onClick={onDelete} className="p-1.5 rounded-md hover:bg-destructive/10 text-destructive transition-colors" title="Delete">
              <Trash2 size={14} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="mb-3">
        <p className="font-mono text-xs text-muted-foreground">{short(est.id)}</p>
        <h3 className="font-semibold text-foreground group-hover:text-primary transition-colors mt-1 truncate">
          {getEstimatePartyName(est)}
        </h3>
        <p className="text-xs text-muted-foreground truncate mt-0.5">{est.address}</p>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <StatusBadge status={est.status || "draft"} />
      </div>

      <div className="pt-3 border-t border-border">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs text-muted-foreground">Roof Area</p>
            <p className="text-sm font-semibold text-foreground">{fmtArea(est.roofAreaSqft)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Price</p>
            <p className="text-sm font-semibold text-foreground">{fmt(est.finalEstimatePrice ?? est.totalEstimate)}</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground mt-2">{fmtDate(est.createdAt)}</p>
      </div>
    </motion.div>
  );
}

function MobileEstimateCard({
  est,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  canUpdate,
  canDelete,
}: {
  est: RoofEstimate;
  isSelected: boolean;
  onSelect: (checked: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const content = (
      <div
        className={cn(
          "rounded-card border border-border bg-card p-4 shadow-sm transition-colors",
          isSelected && "border-primary bg-primary/5"
        )}
        onClick={onView}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Checkbox
              checked={isSelected}
              onCheckedChange={onSelect}
              onClick={(e) => e.stopPropagation()}
              className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
            />
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <FileText size={16} />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[11px] text-muted-foreground">{short(est.id)}</div>
              <h3 className="truncate text-sm font-semibold text-foreground">{getEstimatePartyName(est)}</h3>
              <p className="truncate text-xs text-muted-foreground">{est.address}</p>
            </div>
          </div>
          <StatusBadge status={est.status || "draft"} />
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
          <div>
            <p className="text-[11px] text-muted-foreground">Roof Area</p>
            <p className="text-sm font-semibold text-foreground">{fmtArea(est.roofAreaSqft)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground">Estimate</p>
            <p className="text-sm font-semibold text-foreground">{fmt(est.finalEstimatePrice ?? est.totalEstimate)}</p>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[11px] text-muted-foreground">{fmtDate(est.createdAt)}</p>
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {est.pdfUrl && (
              <a
                href={est.pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-md p-2 text-success transition-colors hover:bg-success/10"
                title="View Report"
              >
                <Eye size={15} />
              </a>
            )}
            {canUpdate ? (
              <button
                onClick={onEdit}
                className="rounded-md p-2 text-warning transition-colors hover:bg-warning/10"
                title="Edit"
              >
                <Pencil size={15} />
              </button>
            ) : null}
            {canDelete ? (
              <button
                onClick={onDelete}
                className="rounded-md p-2 text-destructive transition-colors hover:bg-destructive/10"
                title="Delete"
              >
                <Trash2 size={15} />
              </button>
            ) : null}
          </div>
        </div>
      </div>
  );

  return canDelete ? (
    <SwipeActionCard onView={onView} onDelete={onDelete} className="rounded-md">
      {content}
    </SwipeActionCard>
  ) : (
    content
  );
}

/* ─── Main Component ──────────────────────────────────────── */

type ViewMode = "grid" | "table";

export default function RoofEstimator() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isMobile, isTablet } = useIsMobile();
  const canCreateEstimates = useCanPerformAction("roof-estimator", "create");
  const canUpdateEstimates = useCanPerformAction("roof-estimator", "update");
  const canDeleteEstimates = useCanPerformAction("roof-estimator", "delete");

  const [estimates, setEstimates] = useState<RoofEstimate[]>([]);
  const [stats, setStats] = useState<EstimateStatistics | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [selectedEstimates, setSelectedEstimates] = useState<Set<string>>(new Set());

  // Delete dialog
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Wallet state
  const [wallet, setWallet] = useState<WalletInfo | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [showAddFunds, setShowAddFunds] = useState(false);
  const [fundAmount, setFundAmount] = useState("");
  const [addingFunds, setAddingFunds] = useState(false);

  const showPermissionDenied = (description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  };

  const loadEstimatorData = useMemo(() => async () => {
    setLoading(true);
    try {
      const estimateList = await withTimeout(getEstimates(), 45000, "Estimator list");
      setEstimates(estimateList);
    } catch (error: any) {
      setEstimates([]);
      toast({
        title: "Estimator unavailable",
        description: error?.message || "Failed to load estimator records.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }

    const secondaryResults = await Promise.allSettled([
      withTimeout(getEstimateStatistics(), 15000, "Estimator statistics"),
      withTimeout(getWallet().catch(() => null), 8000, "Wallet"),
      withTimeout(
        getTransactions(1, 10).catch(() => ({ data: [], total: 0, page: 1, limit: 10 })),
        8000,
        "Wallet transactions",
      ),
    ]);

    const [statsResult, walletResult, transactionsResult] = secondaryResults;

    setStats(statsResult.status === "fulfilled" ? statsResult.value : null);
    setWallet(walletResult.status === "fulfilled" && walletResult.value ? walletResult.value : null);
    setTransactions(transactionsResult.status === "fulfilled" ? transactionsResult.value.data || [] : []);
  }, [toast]);

  // Load data
  useEffect(() => {
    let isMounted = true;

    (async () => {
      await loadEstimatorData();
      if (!isMounted) return;
    })();

    return () => {
      isMounted = false;
    };
  }, [loadEstimatorData]);

  // Filtered list
  const filtered = useMemo(() => {
    let list = estimates;
    if (filterStatus !== "all") list = list.filter((e) => e.status === filterStatus);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (e) =>
          e.address.toLowerCase().includes(q) ||
          getEstimatePartyName(e).toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q)
      );
    }
    return list;
  }, [estimates, filterStatus, search]);

  // Delete handler
  const handleDelete = async () => {
    if (!canDeleteEstimates) {
      showPermissionDenied("You no longer have permission to delete roof estimates.");
      return;
    }

    if (!deleteId) return;
    setDeleting(true);
    try {
      await deleteEstimate(deleteId);
      setEstimates((prev) => prev.filter((e) => e.id !== deleteId));
      toast({ title: "Deleted", description: "Estimate removed successfully" });
    } catch {
      toast({ title: "Error", description: "Failed to delete estimate", variant: "destructive" });
    } finally {
      setDeleting(false);
      setDeleteId(null);
    }
  };

  // Add funds handler
  const handleAddFunds = async () => {
    const amt = parseFloat(fundAmount);
    if (isNaN(amt) || amt <= 0) {
      toast({ title: "Error", description: "Enter a valid amount", variant: "destructive" });
      return;
    }
    setAddingFunds(true);
    try {
      const result = await addWalletFunds(amt);
      setWallet((prev) => prev ? { ...prev, balance: result.balance } : prev);
      setTransactions((prev) => [result.transaction, ...prev].slice(0, 10));
      setFundAmount("");
      setShowAddFunds(false);
      toast({ title: "Funds Added", description: `$${amt.toFixed(2)} added to your wallet` });
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Failed to add funds", variant: "destructive" });
    } finally {
      setAddingFunds(false);
    }
  };

  /* counts */
  const draftCount = estimates.filter((e) => e.status === "draft").length;
  const completedCount = estimates.filter((e) => e.status === "completed").length;
  const sentCount = estimates.filter((e) => e.status === "sent").length;

  const toggleSelect = (id: string) => {
    setSelectedEstimates((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedEstimates(new Set(filtered.map((e) => e.id)));
    } else {
      setSelectedEstimates(new Set());
    }
  };

  const openEstimateEditor = (estimateId: string) => {
    if (!canUpdateEstimates) {
      showPermissionDenied("You do not have permission to edit roof estimates.");
      return;
    }

    navigate(`/roof-estimator/${estimateId}/edit`);
  };

  const allSelected = filtered.length > 0 && selectedEstimates.size === filtered.length;
  const effectiveViewMode: ViewMode = isMobile ? "grid" : viewMode;
  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: loadEstimatorData,
  });

  return (
    <div {...(isMobile ? handlers : {})}>
      <TplPage
        page="/roof-estimator"
        eyebrow="Estimating"
        title="EagleView Roof Estimator"
        sub={`${estimates.length} estimates • Manage EagleView sandbox measurements and pricing`}
        actions={<>
          <span className="chip accent"><span className="chip-dot" />EagleView Sandbox</span>
          {!isMobile && canCreateEstimates && (
            <button type="button" className="btn accent" onClick={() => navigate("/roof-estimator/new")}>
              <Icon name="plus" size={17} />
              Create Estimate
            </button>
          )}
        </>}
      >
        {isMobile && <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />}

        <TplKpis cols={5} tiles={[
          { id: "total", label: "Total Estimates", value: stats ? String(stats.totalEstimates) : "—", icon: "note", note: "All estimates" },
          { id: "revenue", label: "Total Revenue", value: stats ? fmt(stats.totalRevenue) : "—", icon: "dollar", tone: "var(--amber)", note: "Booked revenue" },
          { id: "area", label: "Avg Roof Area", value: stats ? fmtArea(stats.avgRoofArea) : "—", icon: "home", tone: "var(--green)", note: "Average per estimate" },
          { id: "confidence", label: "Avg Confidence", value: stats ? fmtPct(stats.avgConfidence) : "—", icon: "shield", tone: "var(--blue)", note: "AI detection accuracy" },
          { id: "wallet", label: "Wallet Balance", value: wallet ? fmt(wallet.balance) : "—", icon: "receipt", tone: "var(--accent)", note: <button type="button" className="btn sm soft" style={{ height: 24, marginTop: 4 }} onClick={(event) => { event.stopPropagation(); setShowAddFunds(true); }}>+ Add Funds</button> },
        ]} />

        <Card className="ct-table-card fw-legacy" d={460}>
          <div className="toolbar">
            <label className="search-input">
              <Icon name="search" size={17} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by address, client, or ID..." aria-label="Search estimates" />
            </label>
            <Segmented
              size="sm"
              items={[
                { value: "all", label: "All", count: estimates.length },
                { value: "draft", label: "Draft", count: draftCount },
                { value: "completed", label: "Completed", count: completedCount },
                { value: "sent", label: "Sent", count: sentCount },
              ]}
              value={filterStatus}
              onChange={setFilterStatus}
              label="Estimate status"
            />
            <span className="grow" />
            {!isMobile && (
              <Segmented
                iconOnly
                size="sm"
                items={[{ value: "grid", label: "Grid view", icon: "grid" }, { value: "table", label: "Table view", icon: "list" }]}
                value={viewMode}
                onChange={(value: string) => setViewMode(value as typeof viewMode)}
                label="Estimate layout"
              />
            )}
          </div>

          {selectedEstimates.size > 0 && (
            <div className="bulkbar">
              <span>{selectedEstimates.size} selected</span>
              <span className="grow" />
              <button type="button" className="btn sm outline" onClick={() => setSelectedEstimates(new Set())}>
                <Icon name="close" size={14} /> Clear Selection
              </button>
            </div>
          )}
        {/* ── Estimates Table / Grid ──────────────────────── */}
        <div className="fw-host">
          {loading ? (
            <div className="p-4 sm:p-6">
              <ListCardSkeleton rows={isMobile ? 4 : 3} />
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-md bg-primary/10 text-primary">
                <ClipboardList size={24} />
              </div>
              <h3 className="mt-5 text-lg font-semibold text-foreground">No estimates found</h3>
              <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
                Create your first EagleView sandbox estimate to get started.
              </p>
              {canCreateEstimates ? (
                <Button onClick={() => navigate("/roof-estimator/new")} className="mt-5 rounded-md bg-primary hover:bg-brand-active">
                  <Plus className="mr-2 h-4 w-4" />
                  Create Estimate
                </Button>
              ) : null}
            </div>
          ) : effectiveViewMode === "table" ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-background/60">
                    <th className="py-3 px-4 text-left">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={toggleSelectAll}
                        className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                    </th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Estimate</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Client</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Address</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Roof Area</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Price</th>
                    <th className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status</th>
                    <th className="py-3 px-4"></th>
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence>
                    {filtered.map((est) => (
                      <EstimateRow
                        key={est.id}
                        est={est}
                        isSelected={selectedEstimates.has(est.id)}
                        onSelect={() => toggleSelect(est.id)}
                        onView={() => openEstimateEditor(est.id)}
                        onEdit={() => openEstimateEditor(est.id)}
                        onDelete={() => setDeleteId(est.id)}
                        canUpdate={canUpdateEstimates}
                        canDelete={canDeleteEstimates}
                      />
                    ))}
                  </AnimatePresence>
                </tbody>
              </table>
            </div>
          ) : (
            <div className={cn(isMobile ? "p-4" : "p-6")}>
              <div className={cn("grid grid-cols-1 gap-4", !isMobile && "md:grid-cols-2 xl:grid-cols-3")}>
                <AnimatePresence>
                  {filtered.map((est) => (
                    isMobile ? (
                      <MobileEstimateCard
                        key={est.id}
                        est={est}
                        isSelected={selectedEstimates.has(est.id)}
                        onSelect={() => toggleSelect(est.id)}
                        onView={() => openEstimateEditor(est.id)}
                        onEdit={() => openEstimateEditor(est.id)}
                        onDelete={() => setDeleteId(est.id)}
                        canUpdate={canUpdateEstimates}
                        canDelete={canDeleteEstimates}
                      />
                    ) : (
                      <EstimateCard
                        key={est.id}
                        est={est}
                        isSelected={selectedEstimates.has(est.id)}
                        onSelect={() => toggleSelect(est.id)}
                        onView={() => openEstimateEditor(est.id)}
                        onEdit={() => openEstimateEditor(est.id)}
                        onDelete={() => setDeleteId(est.id)}
                        canUpdate={canUpdateEstimates}
                        canDelete={canDeleteEstimates}
                      />
                    )
                  ))}
                </AnimatePresence>
              </div>
            </div>
          )}

          {/* Footer  */}
          <div className={cn(
            "border-t border-border bg-background/60 text-sm text-muted-foreground",
            isMobile ? "px-4 py-3" : "flex items-center justify-between px-4 py-3"
          )}>
            <span>Showing {filtered.length} of {estimates.length} estimates</span>
            {!isMobile && <span>{selectedEstimates.size > 0 ? `${selectedEstimates.size} selected` : ""}</span>}
          </div>
        </div>
        </Card>

        {/* ── Transaction History ─────────────────────────── */}
        {transactions.length > 0 && (
          <div className="fw-legacy"><div className="bg-card rounded-card border border-border overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center">
                  <Wallet size={14} className="text-primary" />
                </div>
                <h2 className="text-base font-semibold text-foreground">Wallet Transactions</h2>
              </div>
              <span className="text-xs text-muted-foreground">Last {transactions.length} transactions</span>
            </div>
            {isMobile ? (
              <div className="space-y-3 p-4">
                {transactions.map((tx) => (
                  <div key={tx.id} className="rounded-md border border-border bg-background p-4">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">{fmtDate(tx.createdAt)}</span>
                      <span className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
                        tx.type === "credit" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                      )}>
                        <span className={cn("h-1.5 w-1.5 rounded-full", tx.type === "credit" ? "bg-success" : "bg-destructive")} />
                        {tx.type}
                      </span>
                    </div>
                    <div className="mb-2 text-sm font-semibold text-foreground">{tx.description}</div>
                    <div className="flex items-center justify-between text-sm">
                      <span className={cn("font-semibold", tx.type === "credit" ? "text-success" : "text-destructive")}>
                        {tx.type === "credit" ? "+" : "-"}{fmt(tx.amount)}
                      </span>
                      <span className="text-muted-foreground">Balance: <span className="font-semibold text-foreground">{fmt(tx.balanceAfter)}</span></span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-background/60">
                      {["Date", "Type", "Amount", "Description", "Balance After"].map((h) => (
                        <th key={h} className="py-3 px-4 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((tx) => (
                      <tr key={tx.id} className="border-b border-border last:border-0 hover:bg-background/80 transition-colors">
                        <td className="py-3 px-4 text-sm text-muted-foreground whitespace-nowrap">{fmtDate(tx.createdAt)}</td>
                        <td className="py-3 px-4">
                          <span className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold capitalize",
                            tx.type === "credit" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                          )}>
                            <span className={cn("w-1.5 h-1.5 rounded-full", tx.type === "credit" ? "bg-success" : "bg-destructive")} />
                            {tx.type}
                          </span>
                        </td>
                        <td className={cn("py-3 px-4 text-sm font-semibold", tx.type === "credit" ? "text-success" : "text-destructive")}>
                          {tx.type === "credit" ? "+" : "-"}{fmt(tx.amount)}
                        </td>
                        <td className="py-3 px-4 text-sm text-muted-foreground max-w-[260px] truncate">{tx.description}</td>
                        <td className="py-3 px-4 text-sm font-semibold text-foreground">{fmt(tx.balanceAfter)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div></div>
        )}
      </TplPage>

      {isMobile && canCreateEstimates && (
        <Button
          onClick={() => navigate("/roof-estimator/new")}
          size="icon"
          className="mobile-create-fab fixed bottom-6 right-5 z-40 h-14 w-14 rounded-full bg-primary shadow-[0_16px_36px_hsl(var(--primary) / 0.32)] hover:bg-brand-active"
        >
          <Plus size={22} />
        </Button>
      )}

      {/* ── Delete Dialog ─────────────────────────────────── */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => (!open ? setDeleteId(null) : undefined)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Estimate</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this estimate? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction className="rounded-md bg-destructive hover:bg-destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Add Funds Dialog ─────────────────────────────── */}
      <Dialog open={showAddFunds} onOpenChange={setShowAddFunds}>
        <DialogContent className="rounded-md sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Add Funds to Wallet</DialogTitle>
            <DialogDescription>
              Current balance: <strong className="text-primary">{wallet ? fmt(wallet.balance) : "—"}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Amount (CAD)</Label>
              <Input
                type="number"
                min="1"
                step="0.01"
                placeholder="Enter amount..."
                value={fundAmount}
                onChange={(e) => setFundAmount(e.target.value)}
                className="rounded-md"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {[50, 100, 200, 500].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setFundAmount(String(amt))}
                  className={cn(
                    "px-4 py-1.5 rounded-md border text-sm font-semibold transition-all",
                    fundAmount === String(amt)
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground border-border hover:border-primary"
                  )}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-md" onClick={() => setShowAddFunds(false)}>Cancel</Button>
            <Button className="rounded-md bg-primary hover:bg-brand-active" onClick={handleAddFunds} disabled={addingFunds || !fundAmount}>
              {addingFunds ? "Adding..." : "Add Funds"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
