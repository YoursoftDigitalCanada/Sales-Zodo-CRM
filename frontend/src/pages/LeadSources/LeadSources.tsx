// src/pages/LeadSources/LeadSources.tsx
import { useCallback, useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import api from "@/lib/axios";
import { useToast } from "@/components/ui/use-toast";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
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
    Drawer,
    DrawerContent,
    DrawerDescription,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle,
} from "@/components/ui/drawer";
import {
    Phone,
    Mail,
    Chrome,
    UserPlus,
    Share2,
    Presentation,
    MapPin,
    Globe,
    Search,
    Plus,
    TrendingUp,
    Users,
    Target,
    DollarSign,
    MoreVertical,
    Pencil,
    Trash2,
    Pause,
    Play,
    TestTube,
    Eye,
    Loader2,
    Wifi,
    WifiOff,
    AlertTriangle,
    CheckCircle2,
    XCircle,
    Sparkles,
    BarChart3,
    ArrowUpRight,
    ChevronRight,
    Bell,
    Zap,
    Activity,
    Filter,
    Download,
    Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import { ListCardSkeleton, MobileCreateFab, SwipeActionCard } from "@/features/clients/components/responsive-helpers";
import AddSourceDialog from "./AddSourceDialog";
import "./lead-sources-reference.css";

// ── TYPES ──────────────────────────────────────────────────────────
interface LeadSourceItem {
    id: string;
    name: string;
    slug?: string;
    description?: string;
    sourceType: string;
    category: string;
    icon?: string;
    color?: string;
    integrationStatus: string;
    status: string;
    totalLeads: number;
    convertedLeads: number;
    totalRevenue?: number;
    costPerLead?: number;
    lastLeadAt?: string;
    webhookUrl?: string;
    autoAssign: boolean;
    sendWelcomeEmail: boolean;
    createFollowupTask: boolean;
    leadCount?: number;
    createdAt: string;
}

interface StatsSummary {
    totalSources: number;
    activeSources: number;
    totalLeads: number;
    totalConverted: number;
    totalRevenue: number;
    avgConversionRate: number;
}

// ── ICON MAP ──────────────────────────────────────────────────────
const iconMap: Record<string, React.ElementType> = {
    Phone, Mail, Chrome, UserPlus, Share2, Presentation, MapPin, Globe,
};

const sourceTypeIcons: Record<string, React.ElementType> = {
    COLD_CALL: Phone,
    EMAIL_CAMPAIGN: Mail,
    GOOGLE_ADS: Chrome,
    REFERRAL: UserPlus,
    SOCIAL_MEDIA: Share2,
    TRADE_SHOW: Presentation,
    WALK_IN: MapPin,
    WEBSITE: Globe,
};

const sourceTypeColors: Record<string, string> = {
    COLD_CALL: "#6366F1",
    EMAIL_CAMPAIGN: "#EC4899",
    GOOGLE_ADS: "#4285F4",
    REFERRAL: "#10B981",
    SOCIAL_MEDIA: "#3B82F6",
    TRADE_SHOW: "#F59E0B",
    WALK_IN: "#8B5CF6",
    WEBSITE: "#6637F4",
};

const sourceTypeLabels: Record<string, string> = {
    COLD_CALL: "Cold Call",
    EMAIL_CAMPAIGN: "Email Campaign",
    GOOGLE_ADS: "Google Ads",
    REFERRAL: "Referral",
    SOCIAL_MEDIA: "Social Media",
    TRADE_SHOW: "Trade Show",
    WALK_IN: "Walk-In",
    WEBSITE: "Website",
};

// ── STAT CARD ──────────────────────────────────────────────────────
const StatCard = ({
    title,
    value,
    subtitle,
    artwork,
    color,
    delay = 0,
}: {
    title: string;
    value: string | number;
    subtitle: string;
    artwork: string;
    color: string;
    delay?: number;
}) => (
    <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay }}
        className="lead-sources-stat-card zodo-reference-kpi flex flex-col justify-between bg-white"
    >
        <div className="lead-sources-stat-top flex items-start gap-3">
            <span className="lead-sources-stat-icon"><img src={artwork} alt="" /></span>
            <div className="min-w-0">
                <p className="lead-sources-stat-label">{title}</p>
                <p className="lead-sources-stat-value">{value}</p>
                <p className="lead-sources-stat-desc">{subtitle}</p>
            </div>
        </div>
        <svg className="lead-sources-stat-sparkline" viewBox="0 0 160 36" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 28 Q20 20 40 24 T80 16 T120 18 T160 8" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </svg>
    </motion.div>
);

// ── CONNECTION STATUS BADGE ────────────────────────────────────────
const ConnectionBadge = ({ status }: { status: string }) => {
    const config: Record<string, { color: string; bg: string; icon: React.ElementType; label: string }> = {
        CONNECTED: { color: "#10B981", bg: "#ECFDF5", icon: CheckCircle2, label: "Connected" },
        DISCONNECTED: { color: "#94A3B8", bg: "#F1F5F9", icon: WifiOff, label: "Disconnected" },
        CONNECTING: { color: "#3B82F6", bg: "#EFF6FF", icon: Wifi, label: "Connecting..." },
        ERROR: { color: "#EF4444", bg: "#FEF2F2", icon: XCircle, label: "Error" },
        EXPIRED: { color: "#F59E0B", bg: "#FFFBEB", icon: AlertTriangle, label: "Expired" },
    };
    const c = config[status] || config.DISCONNECTED;
    const StatusIcon = c.icon;

    return (
        <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
            style={{ backgroundColor: c.bg, color: c.color }}
        >
            <StatusIcon size={12} />
            {c.label}
        </span>
    );
};

// ── SOURCE CARD ────────────────────────────────────────────────────
const SourceCard = ({
    source,
    onEdit,
    onPause,
    onResume,
    onDelete,
    onTest,
    onView,
}: {
    source: LeadSourceItem;
    onEdit: () => void;
    onPause: () => void;
    onResume: () => void;
    onDelete: () => void;
    onTest: () => void;
    onView: () => void;
}) => {
    const Icon = sourceTypeIcons[source.sourceType] || Globe;
    const color = source.color || sourceTypeColors[source.sourceType] || "#6637F4";
    const conversionRate = source.totalLeads > 0
        ? Math.round((source.convertedLeads / source.totalLeads) * 100)
        : 0;
    const isPaused = source.status === "PAUSED";
    const isActive = source.status === "ACTIVE";

    return (
        <motion.article
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -2 }}
            className={cn(
                "lead-sources-source-card group cursor-pointer",
                isPaused && "opacity-70"
            )}
            onClick={onView}
        >
            <div className="lead-sources-source-head">
                <div className="lead-sources-source-icon" style={{ backgroundColor: `${color}18`, color }}><Icon size={18} /></div>
                <div className="min-w-0">
                    <h3 className="lead-sources-source-name" title={source.name}>{source.name}</h3>
                    <p className="lead-sources-source-sub">{sourceTypeLabels[source.sourceType] || source.sourceType}</p>
                </div>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <button type="button" aria-label={`More options for ${source.name}`} className="lead-sources-source-menu">
                            <MoreVertical size={15} />
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48 rounded-xl" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={onView} className="rounded-lg">
                            <Eye size={14} className="mr-2" /> View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={onEdit} className="rounded-lg">
                            <Pencil size={14} className="mr-2" /> Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={onTest} className="rounded-lg">
                            <TestTube size={14} className="mr-2" /> Test Connection
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {isActive ? (
                            <DropdownMenuItem onClick={onPause} className="rounded-lg">
                                <Pause size={14} className="mr-2" /> Pause
                            </DropdownMenuItem>
                        ) : (
                            <DropdownMenuItem onClick={onResume} className="rounded-lg">
                                <Play size={14} className="mr-2" /> Resume
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={onDelete} className="rounded-lg text-red-600 focus:text-red-600">
                            <Trash2 size={14} className="mr-2" /> Delete
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            {/* Badges */}
            <div className="lead-sources-source-badges">
                <ConnectionBadge status={source.integrationStatus} />
                <Badge
                    variant="outline"
                    className={cn(
                        "text-xs rounded-full border-0",
                        source.category === "DIGITAL"
                            ? "bg-blue-50 text-blue-600"
                            : "bg-amber-50 text-amber-600"
                    )}
                >
                    {source.category === "DIGITAL" ? "Digital" : "Manual"}
                </Badge>
                {isPaused && (
                    <Badge variant="outline" className="text-xs rounded-full border-0 bg-orange-50 text-orange-600">
                        Paused
                    </Badge>
                )}
            </div>

            {/* Stats grid */}
            <div className="lead-sources-source-metrics">
                <div>
                    <p className="lead-sources-source-metric-value">{source.totalLeads}</p>
                    <p className="lead-sources-source-metric-label">Leads</p>
                </div>
                <div>
                    <p className="lead-sources-source-metric-value">{conversionRate}%</p>
                    <p className="lead-sources-source-metric-label">Conv. Rate</p>
                </div>
                <div>
                    <p className="lead-sources-source-metric-value" title={`$${Math.round(Number(source.totalRevenue || 0)).toLocaleString()}`}>
                        {new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", notation: "compact", maximumFractionDigits: 1 }).format(Number(source.totalRevenue || 0))}
                    </p>
                    <p className="lead-sources-source-metric-label">Revenue</p>
                </div>
            </div>
            <svg className="lead-sources-source-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20 Q15 16,30 18 T60 14 T90 16 T120 10" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" /></svg>
        </motion.article>
    );
};

const SuggestedSourceCard = ({ sourceType, onAdd }: { sourceType: string; onAdd: () => void }) => {
    const Icon = sourceTypeIcons[sourceType] || Globe;
    const color = sourceTypeColors[sourceType] || "#6637F4";
    const label = sourceTypeLabels[sourceType] || sourceType;
    const manual = ["COLD_CALL", "REFERRAL", "TRADE_SHOW", "WALK_IN"].includes(sourceType);
    return <button type="button" className="lead-sources-source-card lead-sources-suggested-source text-left" onClick={onAdd} aria-label={`Add ${label} source`}>
        <span className="lead-sources-source-head"><span className="lead-sources-source-icon" style={{ backgroundColor: `${color}18`, color }}><Icon size={18}/></span><span className="min-w-0"><span className="lead-sources-source-name block">{label}</span><span className="lead-sources-source-sub block">{label}</span></span></span>
        <span className="lead-sources-source-badges"><span className="lead-sources-suggested-badge">Not added</span><span className={cn("lead-sources-type", manual ? "manual" : "digital")}>{manual ? "Manual" : "Digital"}</span></span>
        <span className="lead-sources-source-metrics"><span><span className="lead-sources-source-metric-value block">0</span><span className="lead-sources-source-metric-label block">Leads</span></span><span><span className="lead-sources-source-metric-value block">0%</span><span className="lead-sources-source-metric-label block">Conv. Rate</span></span><span><span className="lead-sources-source-metric-value block">$0</span><span className="lead-sources-source-metric-label block">Revenue</span></span></span>
        <svg className="lead-sources-source-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true"><path d="M0 20 Q15 16,30 18 T60 14 T90 16 T120 10" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" /></svg>
    </button>;
};

const MobileSourceCard = ({
    source,
    onOpen,
    onDelete,
}: {
    source: LeadSourceItem;
    onOpen: () => void;
    onDelete: () => void;
}) => {
    const Icon = sourceTypeIcons[source.sourceType] || Globe;
    const color = source.color || sourceTypeColors[source.sourceType] || "#6637F4";
    const conversionRate = source.totalLeads > 0
        ? Math.round((source.convertedLeads / source.totalLeads) * 100)
        : 0;

    return (
        <SwipeActionCard
            onView={onOpen}
            onDelete={onDelete}
            primaryLabel="View"
            secondaryLabel="Delete"
        >
            <div onClick={onOpen} className="rounded-2xl border border-[rgba(15,23,42,0.06)] bg-white p-4 shadow-sm">
                <div className="flex items-start gap-3">
                    <div
                        className="flex h-12 w-12 items-center justify-center rounded-2xl"
                        style={{ backgroundColor: `${color}15` }}
                    >
                        <Icon size={22} style={{ color }} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate text-base font-semibold text-[#0F172A]">{source.name}</p>
                                <p className="truncate text-sm text-[#475569]">
                                    {sourceTypeLabels[source.sourceType] || source.sourceType}
                                </p>
                            </div>
                            <ConnectionBadge status={source.integrationStatus} />
                        </div>

                        <div className="mt-3 grid grid-cols-3 gap-2">
                            <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                                <p className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Leads</p>
                                <p className="mt-1 text-sm font-semibold text-[#0F172A]">{source.totalLeads}</p>
                            </div>
                            <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                                <p className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Conv.</p>
                                <p className="mt-1 text-sm font-semibold text-[#0F172A]">{conversionRate}%</p>
                            </div>
                            <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                                <p className="text-[10px] uppercase tracking-wider text-[#94A3B8]">Revenue</p>
                                <p className="mt-1 text-sm font-semibold text-[#0F172A]">
                                    ${Math.round(Number(source.totalRevenue || 0)).toLocaleString()}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </SwipeActionCard>
    );
};

// ── MAIN PAGE COMPONENT ────────────────────────────────────────────
const LeadSourcesPage = () => {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { isMobile } = useIsMobile();
    const canViewSources = useHasPermission("lead-sources.view");
    const canCreateSource = useHasPermission("lead-sources.create");
    const canUpdateSource = useHasPermission("lead-sources.update");
    const canDeleteSource = useHasPermission("lead-sources.delete");

    const [sources, setSources] = useState<LeadSourceItem[]>([]);
    const [stats, setStats] = useState<StatsSummary | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterType, setFilterType] = useState("all");
    const [filterStatus, setFilterStatus] = useState("all");
    const [addDialogOpen, setAddDialogOpen] = useState(false);
    const [suggestedType, setSuggestedType] = useState<string | null>(null);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [sourceToDelete, setSourceToDelete] = useState<LeadSourceItem | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);

    useEffect(() => {
        const openSourceForm = () => { if (!canCreateSource) return; setSuggestedType(null); setAddDialogOpen(true); };
        window.addEventListener("zodo:lead-sources-create", openSourceForm);
        return () => window.removeEventListener("zodo:lead-sources-create", openSourceForm);
    }, [canCreateSource]);

    useEffect(() => {
        if (!canCreateSource) setAddDialogOpen(false);
    }, [canCreateSource]);

    useEffect(() => {
        if (!canDeleteSource) { setDeleteDialogOpen(false); setSourceToDelete(null); }
    }, [canDeleteSource]);

    // Fetch sources and stats
    const fetchData = useCallback(async () => {
        if (!canViewSources) { setIsLoading(false); return; }
        setIsLoading(true);
        try {
            const [sourcesRes, statsRes] = await Promise.all([
                api.get("/lead-sources", { params: { limit: 100 } }),
                api.get("/lead-sources/stats/summary"),
            ]);
            setSources(sourcesRes.data?.data || []);
            setStats(statsRes.data?.data || null);
        } catch (error) {
            console.error("Failed to fetch lead sources:", error);
            toast({ title: "Error", description: "Failed to load lead sources", variant: "destructive" });
        } finally {
            setIsLoading(false);
        }
    }, [canViewSources, toast]);

    useEffect(() => { void fetchData(); }, [fetchData]);

    // Filtered sources
    const filteredSources = useMemo(() => {
        let result = [...sources];
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            result = result.filter(
                (s) =>
                    s.name.toLowerCase().includes(term) ||
                    (s.description || "").toLowerCase().includes(term) ||
                    sourceTypeLabels[s.sourceType]?.toLowerCase().includes(term)
            );
        }
        if (filterType !== "all") result = result.filter((s) => s.category.toLowerCase() === filterType);
        if (filterStatus !== "all") result = result.filter((s) => s.integrationStatus === filterStatus);
        return result;
    }, [sources, searchTerm, filterType, filterStatus]);

    const topSources = useMemo(() => [...sources]
        .filter((source) => source.totalLeads > 0)
        .sort((a, b) => (b.convertedLeads / b.totalLeads) - (a.convertedLeads / a.totalLeads))
        .slice(0, 3), [sources]);
    const overviewSources = filteredSources.slice(0, 4);
    const suggestedOverviewTypes = searchTerm || filterType !== "all" || filterStatus !== "all"
        ? []
        : ["COLD_CALL", "EMAIL_CAMPAIGN", "GOOGLE_ADS", "REFERRAL"]
            .filter((type) => !sources.some((source) => source.sourceType === type))
            .slice(0, Math.max(0, 4 - overviewSources.length));
    const sourceBreakdown = [...sources].filter((source) => source.totalLeads > 0).sort((a, b) => b.totalLeads - a.totalLeads);
    const sourceCountTotal = sourceBreakdown.reduce((sum, source) => sum + source.totalLeads, 0);
    let sourceAngle = 0;
    const sourceGradient = sourceBreakdown.map((source) => {
        const start = sourceAngle;
        sourceAngle += sourceCountTotal ? (source.totalLeads / sourceCountTotal) * 100 : 0;
        return `${source.color || sourceTypeColors[source.sourceType] || "#6637F4"} ${start}% ${sourceAngle}%`;
    }).join(", ");

    // Actions
    const handlePause = async (id: string) => {
        if (!canUpdateSource) return;
        try {
            await api.post(`/lead-sources/${id}/pause`);
            toast({ title: "Paused", description: "Lead source paused successfully" });
            fetchData();
        } catch { toast({ title: "Error", description: "Failed to pause", variant: "destructive" }); }
    };

    const handleResume = async (id: string) => {
        if (!canUpdateSource) return;
        try {
            await api.post(`/lead-sources/${id}/resume`);
            toast({ title: "Resumed", description: "Lead source resumed" });
            fetchData();
        } catch { toast({ title: "Error", description: "Failed to resume", variant: "destructive" }); }
    };

    const handleTest = async (id: string) => {
        if (!canUpdateSource) return;
        try {
            const res = await api.post(`/lead-sources/${id}/test`);
            const data = res.data?.data;
            toast({
                title: data?.success ? "Connection OK" : "Connection Issue",
                description: data?.message || "Test completed",
                variant: data?.success ? "default" : "destructive",
            });
        } catch { toast({ title: "Error", description: "Test failed", variant: "destructive" }); }
    };

    const handleDelete = async () => {
        if (!canDeleteSource || !sourceToDelete) return;
        try {
            await api.delete(`/lead-sources/${sourceToDelete.id}`);
            toast({ title: "Deleted", description: `"${sourceToDelete.name}" has been deleted` });
            fetchData();
        } catch (error: any) {
            toast({
                title: "Error",
                description: error?.response?.data?.message || "Failed to delete",
                variant: "destructive",
            });
        } finally {
            setDeleteDialogOpen(false);
            setSourceToDelete(null);
        }
    };

    const handleSourceCreated = () => {
        if (!canCreateSource) return;
        setAddDialogOpen(false);
        fetchData();
    };

    const openSource = (source: LeadSourceItem) => {
        navigate(`/lead-sources/${source.id}`);
    };

    const openCreateDialog = () => {
        if (!canCreateSource) return;
        setSuggestedType(null);
        setAddDialogOpen(true);
    };

    const handleExportSources = () => {
        const csvCell = (value: string | number) => {
            const safe = String(value).replace(/^(\s*)([=+@-])/, "$1'$2");
            return `"${safe.replace(/"/g, '""')}"`;
        };
        const rows = [["Source", "Type", "Status", "Leads", "Converted", "Revenue", "Conversion Rate"], ...filteredSources.map((source) => [source.name, source.category, source.status, source.totalLeads, source.convertedLeads, source.totalRevenue || 0, source.totalLeads ? Math.round(source.convertedLeads / source.totalLeads * 100) : 0])];
        const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "lead-sources.csv";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    // ── RENDER ─────────────────────────────────────────────────────
    return (
        <div className="lead-sources-reference-page min-h-screen bg-[#F7F7FB]">
            <main className="flex-1 transition-all duration-300">
                {/* Header */}
                <header className="crm-module-header sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-[rgba(15,23,42,0.06)]">
                    <div className="crm-toolbar-row px-6">
                        <div className="crm-toolbar-breadcrumb">
                            <button onClick={() => navigate("/dashboard")} className="text-[#475569] hover:text-[#6637F4] transition-colors">
                                Dashboard
                            </button>
                            <ChevronRight size={14} className="text-[#475569]" />
                            <span className="crm-toolbar-breadcrumb-current">Lead Sources</span>
                        </div>
                    </div>
                </header>

                <div className="lead-sources-content p-4 md:p-6 space-y-6">
                    {/* Page Hero */}
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#F0EEFF] to-[#F1F5F9] p-8"
                    >
                        <div className="absolute top-0 right-0 w-64 h-64 bg-[#6637F4]/10 rounded-full blur-3xl" />
                        <div className="absolute bottom-0 left-1/2 w-48 h-48 bg-[#D97706]/10 rounded-full blur-3xl" />

                        <div className="relative flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
                            <div>
                                <motion.div
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: 0.2 }}
                                    className="flex items-center gap-2 mb-3"
                                >
                                    <Sparkles size={20} className="text-[#D97706]" />
                                    <span className="text-[#D97706] text-sm font-medium">Lead Source Management</span>
                                </motion.div>
                                <h1 className="text-3xl lg:text-4xl font-bold text-[#0F172A] mb-2">
                                    Lead <span className="text-[#6637F4]">Sources</span>
                                </h1>
                                <p className="text-[#475569] text-lg max-w-xl">
                                    Connect and manage your lead channels. Track performance across{" "}
                                    <span className="text-[#6637F4] font-semibold">{stats?.totalSources || 0} sources</span>.
                                </p>
                            </div>
                            <div className="lead-sources-page-actions flex items-center gap-2">
                                <Button type="button" variant="outline" onClick={handleExportSources} aria-label="Export lead sources"><Download size={16} />Export</Button>
                                <Button type="button" variant="outline" size="icon" onClick={() => navigate("/integrations")} aria-label="Integration settings"><Settings size={16} /></Button>
                            </div>
                        </div>
                    </motion.div>

                    {/* Stats Cards */}
                    {stats && (
                        <div className={cn(
                            "lead-sources-stats",
                            isMobile
                                ? "flex gap-3 overflow-x-auto pb-2"
                                : "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4"
                        )}>
                            {[
                                { title: "Total Sources", value: stats.totalSources, subtitle: "All channels", artwork: "/assets/zodo-reference/lead-source/total-sources.svg", color: "#6637F4", delay: 0 },
                                { title: "Active Sources", value: stats.activeSources, subtitle: "Receiving leads", artwork: "/assets/zodo-reference/lead-source/active-sources.svg", color: "#10B981", delay: 0.05 },
                                { title: "Total Leads", value: stats.totalLeads, subtitle: "All time", artwork: "/assets/zodo-reference/lead-source/total-leads.svg", color: "#6366F1", delay: 0.1 },
                                { title: "Converted", value: stats.totalConverted, subtitle: "Won leads", artwork: "/assets/zodo-reference/lead-source/converted.svg", color: "#F59E0B", delay: 0.15 },
                                { title: "Revenue Generated", value: `$${Math.round(stats.totalRevenue).toLocaleString()}`, subtitle: "Total attributed", artwork: "/assets/zodo-reference/lead-source/revenue-generated.svg", color: "#10B981", delay: 0.2 },
                                { title: "Conversion Rate", value: `${stats.avgConversionRate}%`, subtitle: "Avg rate", artwork: "/assets/zodo-reference/lead-source/conversion-rate.svg", color: "#EC4899", delay: 0.25 },
                            ].map((card) => (
                                <div key={card.title} className={cn(isMobile && "min-w-[220px] flex-shrink-0")}>
                                    <StatCard {...card} />
                                </div>
                            ))}
                        </div>
                    )}

                    <section className="lead-sources-overview" aria-label="Lead sources overview">
                      <div className="lead-sources-overview-head"><h2>Lead Sources Overview</h2><p>Performance by channel</p></div>
                    {/* Source Cards Grid */}
                    {isLoading ? (
                        <ListCardSkeleton rows={4} />
                    ) : filteredSources.length === 0 ? (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="bg-white rounded-2xl border border-[rgba(15,23,42,0.06)] p-12 text-center"
                        >
                            <Target size={48} className="mx-auto text-[#94A3B8] mb-4" />
                            <h3 className="text-lg font-semibold text-[#0F172A] mb-2">
                                {sources.length === 0 ? "No lead sources yet" : "No matching sources"}
                            </h3>
                            <p className="text-[#475569] mb-6 max-w-md mx-auto">
                                {sources.length === 0
                                    ? "Add your first lead source to start tracking where your leads come from."
                                    : "Try adjusting your search or filters."}
                            </p>
                            {sources.length === 0 && canCreateSource && (
                                <Button
                                    onClick={openCreateDialog}
                                    className="bg-[#6637F4] hover:bg-[#6637F4]/90 text-white rounded-xl"
                                >
                                    <Plus size={16} className="mr-2" />
                                    Add Your First Source
                                </Button>
                            )}
                        </motion.div>
                    ) : (
                        isMobile ? (
                            <div className="space-y-3">
                                {filteredSources.map((source) => (
                                    <MobileSourceCard
                                        key={source.id}
                                        source={source}
                                        onOpen={() => openSource(source)}
                                        onDelete={() => {
                                            setSourceToDelete(source);
                                            setDeleteDialogOpen(true);
                                        }}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="lead-sources-overview-grid grid grid-cols-1 md:grid-cols-2 gap-4">
                                <AnimatePresence>
                                {overviewSources.map((source) => (
                                        <SourceCard
                                            key={source.id}
                                            source={source}
                                            onView={() => openSource(source)}
                                            onEdit={() => openSource(source)}
                                            onPause={() => handlePause(source.id)}
                                            onResume={() => handleResume(source.id)}
                                            onTest={() => handleTest(source.id)}
                                            onDelete={() => {
                                                setSourceToDelete(source);
                                                setDeleteDialogOpen(true);
                                            }}
                                        />
                                    ))}
                                    {canCreateSource && suggestedOverviewTypes.map((type) => <SuggestedSourceCard key={type} sourceType={type} onAdd={() => { setSuggestedType(type); setAddDialogOpen(true); }} />)}
                                </AnimatePresence>
                            </div>
                        )
                    )}
                    </section>
                    <aside className="lead-sources-donut-card" aria-label="Leads by source">
                        <h2>Leads by Source</h2>
                        <div className="lead-sources-donut" role="img" aria-label={sourceBreakdown.length ? sourceBreakdown.map((source) => `${source.name}: ${source.totalLeads}`).join(", ") : "No leads by source"} style={{ background: sourceGradient ? `conic-gradient(${sourceGradient})` : "#e9e9f2" }}>
                            <span><strong>{sourceCountTotal}</strong><small>Total Leads</small></span>
                        </div>
                        <div className="lead-sources-donut-legend">{sourceBreakdown.length ? sourceBreakdown.map((source) => <div key={source.id}><i style={{ background: source.color || sourceTypeColors[source.sourceType] || "#6637F4" }}/><span>{source.name}</span><strong>{source.totalLeads} ({Math.round(source.totalLeads / sourceCountTotal * 100)}%)</strong></div>) : <p>No leads attributed yet.</p>}</div>
                    </aside>
                    <section className="lead-sources-table-card" aria-label="All lead sources">
                        <div className="lead-sources-table-head"><div><h2>All Lead Sources <span className="lead-sources-count">{filteredSources.length}</span></h2><p>All channels in one place</p></div></div>
                    {/* Filter Bar */}
                    <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.3 }}
                        className="lead-sources-filter-bar bg-white rounded-2xl p-4 border border-[rgba(15,23,42,0.06)] flex flex-wrap items-center gap-3"
                    >
                        <div className="relative flex-1 min-w-[200px]">
                            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                            <Input
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search sources..."
                                className="h-10 pl-10 rounded-xl border-[rgba(15,23,42,0.08)] focus:border-[#6637F4] focus:ring-1 focus:ring-[#6637F4]/20 bg-[#F7F7FB]"
                            />
                        </div>

                        {isMobile ? (
                            <Button variant="outline" className="h-10 rounded-xl" onClick={() => setFiltersOpen(true)}>
                                <Filter size={14} className="mr-2" />
                                Filters
                            </Button>
                        ) : (
                            <>
                                <Select value={filterType} onValueChange={setFilterType}>
                                    <SelectTrigger className="h-10 w-[160px] rounded-xl border-[rgba(15,23,42,0.08)] bg-[#F7F7FB]">
                                        <Filter size={14} className="mr-2 text-[#94A3B8]" />
                                        <SelectValue placeholder="Type" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl">
                                        <SelectItem value="all" className="rounded-lg">All Types</SelectItem>
                                        <SelectItem value="manual" className="rounded-lg">Manual</SelectItem>
                                        <SelectItem value="digital" className="rounded-lg">Digital</SelectItem>
                                    </SelectContent>
                                </Select>

                                <Select value={filterStatus} onValueChange={setFilterStatus}>
                                    <SelectTrigger className="h-10 w-[140px] rounded-xl border-[rgba(15,23,42,0.08)] bg-[#F7F7FB]">
                                        <SelectValue placeholder="Status" />
                                    </SelectTrigger>
                                    <SelectContent className="rounded-xl">
                                        <SelectItem value="all" className="rounded-lg">All Status</SelectItem>
                                        <SelectItem value="CONNECTED" className="rounded-lg">Connected</SelectItem>
                                        <SelectItem value="DISCONNECTED" className="rounded-lg">Disconnected</SelectItem>
                                        <SelectItem value="ERROR" className="rounded-lg">Error</SelectItem>
                                    </SelectContent>
                                </Select>
                            </>
                        )}
                    </motion.div>

                        <div className="lead-sources-table-scroll"><table><thead><tr><th>Source Name</th><th>Type</th><th>Status</th><th>Leads</th><th>Converted</th><th>Revenue</th><th>Conversion Rate</th><th>Trend</th><th>Actions</th></tr></thead><tbody>{filteredSources.map((source) => {
                            const SourceIcon = sourceTypeIcons[source.sourceType] || Globe;
                            const isConnected = source.integrationStatus === "CONNECTED";
                            return <tr key={source.id}>
                                <td><span className="lead-sources-row-name"><i style={{ color: source.color || sourceTypeColors[source.sourceType] }}><SourceIcon size={16}/></i>{source.name}</span></td>
                                <td><span className={`lead-sources-type ${source.category.toLowerCase()}`}>{source.category === "DIGITAL" ? "Digital" : "Manual"}</span></td>
                                <td><span className={cn("lead-sources-row-status", isConnected ? "is-connected" : "is-disconnected")}>{isConnected ? "Connected" : source.integrationStatus.toLowerCase()}</span></td>
                                <td>{source.totalLeads}</td><td>{source.convertedLeads}</td><td>${Math.round(source.totalRevenue || 0).toLocaleString()}</td>
                                <td>{source.totalLeads ? Math.round(source.convertedLeads / source.totalLeads * 100) : 0}%</td>
                                <td><span className="lead-sources-trend" aria-label="Trend history unavailable">—</span></td>
                                <td><div className="lead-sources-row-actions">
                                    <button type="button" aria-label={`View ${source.name}`} onClick={() => openSource(source)}><Eye size={15}/></button>
                                    <button type="button" aria-label={`Edit ${source.name}`} onClick={() => openSource(source)}><Pencil size={15}/></button>
                                    <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`More options for ${source.name}`}><MoreVertical size={15}/></button></DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem onClick={() => handleTest(source.id)}><TestTube size={14} className="mr-2"/>Test Connection</DropdownMenuItem>
                                            <DropdownMenuItem onClick={() => source.status === "ACTIVE" ? handlePause(source.id) : handleResume(source.id)}>{source.status === "ACTIVE" ? <Pause size={14} className="mr-2"/> : <Play size={14} className="mr-2"/>}{source.status === "ACTIVE" ? "Pause" : "Resume"}</DropdownMenuItem>
                                            <DropdownMenuSeparator/>
                                            <DropdownMenuItem className="text-red-600" onClick={() => { setSourceToDelete(source); setDeleteDialogOpen(true); }}><Trash2 size={14} className="mr-2"/>Delete</DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div></td>
                            </tr>;
                        })}{filteredSources.length === 0 && <tr><td colSpan={9}>No lead sources match the current filters.</td></tr>}</tbody></table></div>
                    </section>
                    {!isLoading && topSources.length > 0 && (
                        <section className="lead-sources-insights grid gap-4" aria-label="Lead source insights">
                            <div className="rounded-2xl border border-[#ececf4] bg-white p-5">
                                <h2 className="mb-4 text-sm font-bold text-[#1a1a2e]">Top Performing Sources</h2>
                                <div className="space-y-4">
                                    {topSources.map((source) => {
                                        const rate = Math.round((source.convertedLeads / source.totalLeads) * 100);
                                        return <div key={source.id} className="flex items-center gap-3">
                                            <div className="min-w-0 flex-1">
                                                <div className="mb-1.5 flex justify-between gap-3 text-xs"><strong className="truncate text-[#333348]">{source.name}</strong><span className="whitespace-nowrap text-[#77778f]">{rate}% conversion</span></div>
                                                <div className="h-1.5 overflow-hidden rounded-full bg-[#f0edff]"><div className="h-full rounded-full bg-[#6c5ce7]" style={{ width: `${Math.max(0, Math.min(100, rate))}%` }} /></div>
                                            </div>
                                        </div>;
                                    })}
                                </div>
                            </div>
                            <div className="relative flex min-h-36 overflow-hidden rounded-2xl border border-[#e5e0ff] bg-[#f3f0ff] p-5">
                                <div className="relative z-10 max-w-[65%]">
                                    <h2 className="flex items-center gap-2 text-sm font-bold text-[#4939bd]"><img src="/assets/zodo-reference/lead-source/insight.svg" alt="" className="h-5 w-5" />Insights</h2>
                                    <p className="mt-2 text-xs leading-5 text-[#56516e]">Your best performing source is <strong>{topSources[0].name}</strong> with {Math.round((topSources[0].convertedLeads / topSources[0].totalLeads) * 100)}% conversion.</p>
                                </div>
                                <img src="/assets/zodo-reference/lead-source/insight-chart.svg" alt="" className="absolute bottom-0 right-0 max-h-36 w-2/5 object-contain object-bottom" />
                            </div>
                        </section>
                    )}
                </div>
            </main>

            {isMobile && canCreateSource && (
                <MobileCreateFab
                    onClick={openCreateDialog}
                    ariaLabel="Add Lead Source"
                    className="bg-[#6637F4] shadow-[0_16px_36px_rgba(102,55,244,0.35)] hover:bg-[#6637F4]/90"
                >
                    <Plus size={22} />
                </MobileCreateFab>
            )}

            {/* Add Source Dialog */}
            {canCreateSource && (
                <AddSourceDialog
                    isOpen={addDialogOpen}
                    onClose={() => { setAddDialogOpen(false); setSuggestedType(null); }}
                    onCreated={handleSourceCreated}
                />
            )}

            <Drawer open={isMobile && filtersOpen} onOpenChange={setFiltersOpen}>
                <DrawerContent className="max-h-[85dvh]">
                    <DrawerHeader>
                        <DrawerTitle>Filter Sources</DrawerTitle>
                        <DrawerDescription>Refine the mobile lead source list.</DrawerDescription>
                    </DrawerHeader>
                    <div className="space-y-4 px-4 pb-4">
                        <div className="space-y-2">
                            <Label className="text-xs font-medium text-[#475569]">Source Type</Label>
                            <Select value={filterType} onValueChange={setFilterType}>
                                <SelectTrigger className="rounded-xl">
                                    <SelectValue placeholder="All Types" />
                                </SelectTrigger>
                                <SelectContent className="rounded-xl">
                                    <SelectItem value="all" className="rounded-lg">All Types</SelectItem>
                                    <SelectItem value="manual" className="rounded-lg">Manual</SelectItem>
                                    <SelectItem value="digital" className="rounded-lg">Digital</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label className="text-xs font-medium text-[#475569]">Status</Label>
                            <Select value={filterStatus} onValueChange={setFilterStatus}>
                                <SelectTrigger className="rounded-xl">
                                    <SelectValue placeholder="All Status" />
                                </SelectTrigger>
                                <SelectContent className="rounded-xl">
                                    <SelectItem value="all" className="rounded-lg">All Status</SelectItem>
                                    <SelectItem value="CONNECTED" className="rounded-lg">Connected</SelectItem>
                                    <SelectItem value="DISCONNECTED" className="rounded-lg">Disconnected</SelectItem>
                                    <SelectItem value="ERROR" className="rounded-lg">Error</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <DrawerFooter className="border-t bg-white">
                        <Button
                            variant="outline"
                            className="rounded-xl"
                            onClick={() => {
                                setFilterType("all");
                                setFilterStatus("all");
                            }}
                        >
                            Clear Filters
                        </Button>
                        <Button className="rounded-xl bg-[#6637F4] hover:bg-[#6637F4]/90" onClick={() => setFiltersOpen(false)}>
                            Apply Filters
                        </Button>
                    </DrawerFooter>
                </DrawerContent>
            </Drawer>

            {/* Delete Confirmation */}
            <AlertDialog open={canDeleteSource && deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                <AlertDialogContent className="rounded-2xl">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Lead Source</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete "{sourceToDelete?.name}"? This cannot be undone.
                            Sources with existing leads cannot be deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleDelete} disabled={!canDeleteSource} className="bg-red-600 hover:bg-red-700 rounded-xl">
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default LeadSourcesPage;
