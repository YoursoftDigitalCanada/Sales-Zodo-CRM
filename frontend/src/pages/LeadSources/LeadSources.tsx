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
import TplIcon from "@/components/planora/tpl/Icon";
import { Card, CardHead, Chip, CountUp, Empty, Menu, PageHead, Progress as TProgress, SearchInput, Select as TSelect } from "@/components/planora/tpl/ui";
import { Donut } from "@/components/planora/tpl/Charts";
import { KpiRow, TplLoading, TplNotice, TplPage } from "../Leads/tpl-kit";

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

// ── TEMPLATE HELPERS (Planora Contacts.jsx company card / table) ───
const sourceTypeTplIcons: Record<string, string> = {
    COLD_CALL: "phone",
    EMAIL_CAMPAIGN: "mail",
    GOOGLE_ADS: "target",
    REFERRAL: "userPlus",
    SOCIAL_MEDIA: "share",
    TRADE_SHOW: "monitor",
    WALK_IN: "pin",
    WEBSITE: "globe",
};

const sourceColorOf = (source: { color?: string; sourceType: string }) =>
    source.color || sourceTypeColors[source.sourceType] || "var(--accent)";

const compactMoney = (value: number) =>
    new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD", notation: "compact", maximumFractionDigits: 1 }).format(value);

const relTime = (iso?: string) => {
    if (!iso) return "No leads yet";
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return "No leads yet";
    const days = Math.floor((Date.now() - t) / 86400000);
    if (days <= 0) return "Last lead today";
    if (days === 1) return "Last lead yesterday";
    if (days < 30) return `Last lead ${days}d ago`;
    return `Last lead ${new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
};

// ── CONNECTION STATUS BADGE ────────────────────────────────────────
const CONNECTION_CHIP: Record<string, { tone: string; label: string }> = {
    CONNECTED: { tone: "green", label: "Connected" },
    DISCONNECTED: { tone: "muted", label: "Disconnected" },
    CONNECTING: { tone: "blue", label: "Connecting..." },
    ERROR: { tone: "red", label: "Error" },
    EXPIRED: { tone: "amber", label: "Expired" },
};

const ConnectionBadge = ({ status }: { status: string }) => {
    const c = CONNECTION_CHIP[status] || CONNECTION_CHIP.DISCONNECTED;
    return (
        <Chip tone={c.tone} dot>
            {c.label}
        </Chip>
    );
};

type SourceActions = {
    onEdit: () => void;
    onPause: () => void;
    onResume: () => void;
    onDelete: () => void;
    onTest: () => void;
    onView: () => void;
    canUpdate?: boolean;
    canDelete?: boolean;
};

const sourceMenu = (source: LeadSourceItem, p: SourceActions) => {
    const isActive = source.status === "ACTIVE";
    return [
        { label: "View Details", icon: "eye", run: p.onView },
        p.canUpdate !== false ? { label: "Edit", icon: "edit", run: p.onEdit } : null,
        p.canUpdate !== false ? { label: "Test Connection", icon: "zap", run: p.onTest } : null,
        p.canUpdate !== false ? "divider" : null,
        p.canUpdate !== false ? (isActive ? { label: "Pause", icon: "pause", run: p.onPause } : { label: "Resume", icon: "play", run: p.onResume }) : null,
        p.canDelete !== false ? "divider" : null,
        p.canDelete !== false ? { label: "Delete", icon: "trash", tone: "danger", run: p.onDelete } : null,
    ].filter(Boolean);
};

// ── SOURCE CARD (template `.co-card`) ──────────────────────────────
const SourceCard = ({
    source,
    index = 0,
    ...p
}: SourceActions & { source: LeadSourceItem; index?: number }) => {
    const color = sourceColorOf(source);
    const conversionRate = source.totalLeads > 0
        ? Math.round((source.convertedLeads / source.totalLeads) * 100)
        : 0;
    const isPaused = source.status === "PAUSED";

    return (
        <Card
            as="article"
            className="co-card"
            style={{ "--i": index, "--lc": color, opacity: isPaused ? 0.75 : undefined }}
            role="button"
            tabIndex={0}
            onClick={p.onView}
            onKeyDown={(event: React.KeyboardEvent) => {
                if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                event.preventDefault();
                p.onView();
            }}
        >
            <span className="co-band" />
            <div className="co-top">
                <span className="lp-ic" style={{ "--kc": color, width: 44, height: 44, borderRadius: 14 } as React.CSSProperties}>
                    <TplIcon name={sourceTypeTplIcons[source.sourceType] || "globe"} size={19} />
                </span>
                <div className="co-name">
                    <h4 title={source.name}>{source.name}</h4>
                    <small>{sourceTypeLabels[source.sourceType] || source.sourceType}</small>
                </div>
                <span onClick={(e) => e.stopPropagation()}>
                    <Menu icon="dotsV" size={18} label={`More options for ${source.name}`} items={sourceMenu(source, p)} />
                </span>
            </div>
            <div className="lp-chips" style={{ margin: "14px 0 0" }}>
                <ConnectionBadge status={source.integrationStatus} />
                <Chip tone={source.category === "DIGITAL" ? "blue" : "amber"}>{source.category === "DIGITAL" ? "Digital" : "Manual"}</Chip>
                {isPaused ? <Chip tone="amber">Paused</Chip> : null}
            </div>
            <dl className="co-stats">
                <div>
                    <dt>Leads</dt>
                    <dd>{source.totalLeads.toLocaleString("en-US")}</dd>
                </div>
                <div>
                    <dt>Converted</dt>
                    <dd>{source.convertedLeads.toLocaleString("en-US")}</dd>
                </div>
                <div>
                    <dt>Conv. Rate</dt>
                    <dd>{conversionRate}%</dd>
                </div>
                <div>
                    <dt>Revenue</dt>
                    <dd title={`$${Math.round(Number(source.totalRevenue || 0)).toLocaleString()}`}>{compactMoney(Number(source.totalRevenue || 0))}</dd>
                </div>
            </dl>
            <TProgress value={conversionRate} color={color} thin />
            <div className="co-foot">
                <span className="muted">{relTime(source.lastLeadAt)}</span>
                <span className="muted">{source.autoAssign ? "Auto-assign on" : "Manual assign"}</span>
            </div>
        </Card>
    );
};

const SuggestedSourceCard = ({ sourceType, onAdd, index = 0 }: { sourceType: string; onAdd: () => void; index?: number }) => {
    const color = sourceTypeColors[sourceType] || "var(--accent)";
    const label = sourceTypeLabels[sourceType] || sourceType;
    const manual = ["COLD_CALL", "REFERRAL", "TRADE_SHOW", "WALK_IN"].includes(sourceType);
    return (
        <Card
            as="button"
            type="button"
            className="co-card"
            style={{ "--i": index, "--lc": color, textAlign: "left", width: "100%" }}
            onClick={onAdd}
            aria-label={`Add ${label} source`}
        >
            <span className="co-band" />
            <div className="co-top">
                <span className="lp-ic" style={{ "--kc": color, width: 44, height: 44, borderRadius: 14 } as React.CSSProperties}>
                    <TplIcon name={sourceTypeTplIcons[sourceType] || "globe"} size={19} />
                </span>
                <div className="co-name">
                    <h4>{label}</h4>
                    <small>Suggested channel</small>
                </div>
            </div>
            <div className="lp-chips" style={{ margin: "14px 0 0" }}>
                <Chip tone="muted">Not added</Chip>
                <Chip tone={manual ? "amber" : "blue"}>{manual ? "Manual" : "Digital"}</Chip>
            </div>
            <div className="co-foot">
                <span className="lp-link">
                    <TplIcon name="plus" size={14} /> Add source
                </span>
            </div>
        </Card>
    );
};

const MobileSourceCard = ({
    source,
    ...actions
}: SourceActions & { source: LeadSourceItem }) => (
    <SwipeActionCard
        onView={actions.onView}
        onDelete={actions.onDelete}
        primaryLabel="View"
        secondaryLabel="Delete"
    >
        <SourceCard source={source} {...actions} />
    </SwipeActionCard>
);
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
    const [loadError, setLoadError] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const [filterType, setFilterType] = useState("all");
    const [filterStatus, setFilterStatus] = useState("all");
    const [addDialogOpen, setAddDialogOpen] = useState(false);
    const [suggestedType, setSuggestedType] = useState<string | null>(null);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [sourceToDelete, setSourceToDelete] = useState<LeadSourceItem | null>(null);
    const [filtersOpen, setFiltersOpen] = useState(false);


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
        setLoadError(false);
        try {
            const [sourcesRes, statsRes] = await Promise.all([
                api.get("/lead-sources", { params: { limit: 100 } }),
                api.get("/lead-sources/stats/summary"),
            ]);
            setSources(sourcesRes.data?.data || []);
            setStats(statsRes.data?.data || null);
        } catch (error) {
            setLoadError(true);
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

    const openSource = (source: LeadSourceItem, options?: { edit?: boolean }) => {
        navigate(`/lead-sources/${source.id}`, options?.edit ? { state: { editSettings: true } } : undefined);
    };

    const openCreateDialog = () => {
        if (!canCreateSource) return;
        setSuggestedType(null);
        setAddDialogOpen(true);
    };

    // Shell top bar "Add Lead Source"
    useEffect(() => {
        const onCreate = () => {
            if (!canCreateSource) {
                toast({ title: "Access denied", description: "You do not have permission to create lead sources.", variant: "destructive" });
                return;
            }
            setSuggestedType(null);
            setAddDialogOpen(true);
        };
        window.addEventListener("zodo:lead-sources-create", onCreate);
        return () => window.removeEventListener("zodo:lead-sources-create", onCreate);
    }, [canCreateSource, toast]);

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
    const openDelete = (source: LeadSourceItem) => {
        if (!canDeleteSource) return;
        setSourceToDelete(source);
        setDeleteDialogOpen(true);
    };
    const actionsFor = (source: LeadSourceItem): SourceActions => ({
        onView: () => openSource(source),
        onEdit: () => openSource(source),
        onPause: () => handlePause(source.id),
        onResume: () => handleResume(source.id),
        onTest: () => handleTest(source.id),
        onDelete: () => openDelete(source),
        canUpdate: canUpdateSource,
        canDelete: canDeleteSource,
    });
    const donutData = sourceBreakdown.map((source) => ({ name: source.name, v: source.totalLeads }));
    const donutColors = sourceBreakdown.map((source) => sourceColorOf(source));
    const activeFilters = Number(filterType !== "all") + Number(filterStatus !== "all");

    return (
        <TplPage root="lp-page lead-sources-page" testId="lead-sources-page">
            <PageHead
                eyebrow="Lead source management"
                title="Lead sources"
                sub={`Connect and manage your lead channels. Track performance across ${stats?.totalSources || 0} sources.`}
            >
                <button type="button" className="btn outline" onClick={handleExportSources} aria-label="Export lead sources">
                    <TplIcon name="download" size={16} /> Export
                </button>
                <button type="button" className="icon-btn" onClick={() => navigate("/integrations")} aria-label="Integration settings" data-tip="Integrations">
                    <TplIcon name="gear" size={18} />
                </button>
                {canCreateSource && !isMobile ? (
                    <button type="button" className="btn accent" onClick={openCreateDialog}>
                        <TplIcon name="plus" size={17} stroke={2.4} /> Add source
                    </button>
                ) : null}
            </PageHead>

            {stats ? (
                <KpiRow
                    cards={[
                        {
                            id: "sources",
                            label: "Total Sources",
                            icon: "layers",
                            value: stats.totalSources,
                            note: `${stats.activeSources} active · receiving leads`,
                            color: "var(--accent)",
                            ring: stats.totalSources ? stats.activeSources / stats.totalSources : 0,
                            ringLabel: `${stats.activeSources}`,
                        },
                        {
                            id: "leads",
                            label: "Total Leads",
                            icon: "users",
                            value: stats.totalLeads,
                            note: "All time",
                            color: "var(--blue)",
                            bars: sourceBreakdown.slice(0, 8).map((source) => source.totalLeads),
                        },
                        {
                            id: "converted",
                            label: "Converted",
                            icon: "trophy",
                            value: stats.totalConverted,
                            note: `${stats.avgConversionRate}% avg conversion rate`,
                            color: "var(--green)",
                            ring: Math.max(0, Math.min(1, Number(stats.avgConversionRate || 0) / 100)),
                            ringLabel: `${stats.avgConversionRate}%`,
                        },
                        {
                            id: "revenue",
                            label: "Revenue Generated",
                            icon: "dollar",
                            value: Math.round(stats.totalRevenue),
                            fmt: (n) => `$${Math.round(n).toLocaleString()}`,
                            note: "Total attributed",
                            color: "var(--amber)",
                            bars: sourceBreakdown.slice(0, 8).map((source) => Number(source.totalRevenue || 0)),
                        },
                    ]}
                />
            ) : null}

            <div className="lp-split rev">
                <Card d={200} aria-label="Lead sources overview">
                    <CardHead title="Lead sources overview" sub="Performance by channel" />
                    {isLoading ? (
                        <TplLoading rows={3} />
                    ) : filteredSources.length === 0 ? (
                        <Empty
                            icon="target"
                            title={sources.length === 0 ? "No lead sources yet" : "No matching sources"}
                            body={sources.length === 0
                                ? "Add your first lead source to start tracking where your leads come from."
                                : "Try adjusting your search or filters."}
                            action={sources.length === 0 && canCreateSource ? (
                                <button type="button" className="btn accent sm" onClick={openCreateDialog}>
                                    <TplIcon name="plus" size={15} /> Add Your First Source
                                </button>
                            ) : null}
                        />
                    ) : isMobile ? (
                        <div className="lp-stack" style={{ gap: 12 }}>
                            {filteredSources.map((source) => (
                                <MobileSourceCard key={source.id} source={source} {...actionsFor(source)} />
                            ))}
                        </div>
                    ) : (
                        <div className="co-grid lp-grid">
                            {overviewSources.map((source, index) => (
                                <SourceCard key={source.id} source={source} index={index} {...actionsFor(source)} />
                            ))}
                            {canCreateSource && suggestedOverviewTypes.map((type, index) => (
                                <SuggestedSourceCard
                                    key={type}
                                    sourceType={type}
                                    index={overviewSources.length + index}
                                    onAdd={() => { setSuggestedType(type); setAddDialogOpen(true); }}
                                />
                            ))}
                        </div>
                    )}
                </Card>

                <Card className="src-card" d={260} aria-label="Leads by source">
                    <CardHead title="Leads by source" sub="Share of all attributed leads" />
                    {sourceBreakdown.length ? (
                        <>
                            <div style={{ display: "grid", placeItems: "center", margin: "6px 0 14px" }}>
                                <Donut data={donutData} colors={donutColors} size={168} stroke={22}>
                                    <span className="donut-txt">
                                        <small>Total</small>
                                        <strong>
                                            <CountUp value={sourceCountTotal} delay={300} />
                                        </strong>
                                        <em>leads</em>
                                    </span>
                                </Donut>
                            </div>
                            <ul className="lp-rows">
                                {sourceBreakdown.map((source) => (
                                    <li key={source.id}>
                                        <button type="button" className="lp-row" onClick={() => openSource(source)}>
                                            <i className="lp-dot" style={{ background: sourceColorOf(source) }} />
                                            <span>{source.name}</span>
                                            <b>{source.totalLeads}</b>
                                            <em>{Math.round((source.totalLeads / sourceCountTotal) * 100)}%</em>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : (
                        <p className="lp-muted">No leads attributed yet.</p>
                    )}
                </Card>
            </div>

            <Card className="ct-table-card" d={320} aria-label="All lead sources">
                <CardHead title={`All lead sources · ${filteredSources.length}`} sub="All channels in one place" />
                <div className="toolbar">
                    <SearchInput value={searchTerm} onChange={setSearchTerm} placeholder="Search sources..." />
                    <span className="grow" />
                    {isMobile ? (
                        <button type="button" className="btn outline" onClick={() => setFiltersOpen(true)}>
                            <TplIcon name="filter" size={16} /> Filters
                            {activeFilters ? <Chip tone="accent">{activeFilters}</Chip> : null}
                        </button>
                    ) : (
                        <>
                            <TSelect
                                value={filterType}
                                onChange={setFilterType}
                                icon="filter"
                                label="Type"
                                options={[
                                    { value: "all", label: "All Types" },
                                    { value: "manual", label: "Manual" },
                                    { value: "digital", label: "Digital" },
                                ]}
                            />
                            <TSelect
                                value={filterStatus}
                                onChange={setFilterStatus}
                                label="Status"
                                align="right"
                                options={[
                                    { value: "all", label: "All Status" },
                                    { value: "CONNECTED", label: "Connected" },
                                    { value: "DISCONNECTED", label: "Disconnected" },
                                    { value: "ERROR", label: "Error" },
                                ]}
                            />
                        </>
                    )}
                </div>
                <div className="table-wrap">
                    <table className="table ct-table">
                        <thead>
                            <tr>
                                <th>Source Name</th>
                                <th className="hide-sm">Type</th>
                                <th>Status</th>
                                <th className="num">Leads</th>
                                <th className="num hide-sm">Converted</th>
                                <th className="num hide-md">Revenue</th>
                                <th className="hide-md">Conversion Rate</th>
                                <th className="hide-md">Last lead</th>
                                <th className="td-menu" aria-label="Actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {filteredSources.map((source, index) => {
                                const isConnected = source.integrationStatus === "CONNECTED";
                                const rate = source.totalLeads ? Math.round((source.convertedLeads / source.totalLeads) * 100) : 0;
                                const color = sourceColorOf(source);
                                return (
                                    <tr key={source.id} className="click" style={{ "--i": index } as React.CSSProperties} onClick={() => openSource(source)}>
                                        <td className="td-person">
                                            <div className="person">
                                                <span className="lp-ic" style={{ "--kc": color } as React.CSSProperties}>
                                                    <TplIcon name={sourceTypeTplIcons[source.sourceType] || "globe"} size={16} />
                                                </span>
                                                <div>
                                                    <strong>{source.name}</strong>
                                                    <small>{sourceTypeLabels[source.sourceType] || source.sourceType}</small>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="hide-sm">
                                            <Chip tone={source.category === "DIGITAL" ? "blue" : "amber"}>{source.category === "DIGITAL" ? "Digital" : "Manual"}</Chip>
                                        </td>
                                        <td>
                                            <Chip tone={isConnected ? "green" : "muted"} dot>
                                                {isConnected ? "Connected" : <span style={{ textTransform: "capitalize" }}>{source.integrationStatus.toLowerCase()}</span>}
                                            </Chip>
                                        </td>
                                        <td className="num">{source.totalLeads}</td>
                                        <td className="num hide-sm">{source.convertedLeads}</td>
                                        <td className="num hide-md">${Math.round(source.totalRevenue || 0).toLocaleString()}</td>
                                        <td className="hide-md">
                                            <span className="lp-score">
                                                <TProgress value={rate} color={color} thin />
                                                <b>{rate}%</b>
                                            </span>
                                        </td>
                                        <td className="hide-md muted">{source.lastLeadAt ? new Date(source.lastLeadAt).toLocaleDateString() : "—"}</td>
                                        <td className="td-menu" onClick={(event) => event.stopPropagation()}>
                                            <span className="lp-acts">
                                                <button type="button" className="icon-btn sm" aria-label={`View ${source.name}`} onClick={() => openSource(source)}>
                                                    <TplIcon name="eye" size={16} />
                                                </button>
                                                <button type="button" className="icon-btn sm" aria-label={`Edit ${source.name} settings`} title="Edit settings" onClick={() => openSource(source, { edit: true })}>
                                                    <TplIcon name="edit" size={16} />
                                                </button>
                                                <Menu
                                                    label={`More options for ${source.name}`}
                                                    items={[
                                                        canUpdateSource ? { label: "Test Connection", icon: "zap", run: () => handleTest(source.id) } : null,
                                                        canUpdateSource ? { label: source.status === "ACTIVE" ? "Pause" : "Resume", icon: source.status === "ACTIVE" ? "pause" : "play", run: () => (source.status === "ACTIVE" ? handlePause(source.id) : handleResume(source.id)) } : null,
                                                        canUpdateSource && canDeleteSource ? "divider" : null,
                                                        canDeleteSource ? { label: "Delete", icon: "trash", tone: "danger", run: () => openDelete(source) } : null,
                                                        !canUpdateSource && !canDeleteSource ? { label: "View Details", icon: "eye", run: () => openSource(source) } : null,
                                                    ].filter(Boolean)}
                                                />
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                            {isLoading && filteredSources.length === 0 && (
                                <tr>
                                    <td colSpan={9} className="muted" style={{ textAlign: "center", padding: 24 }}>Loading lead sources…</td>
                                </tr>
                            )}
                            {!isLoading && loadError && filteredSources.length === 0 && (
                                <tr>
                                    <td colSpan={9} style={{ textAlign: "center", padding: 24 }} role="alert">
                                        Lead sources could not be loaded.{" "}
                                        <button type="button" className="link-btn" onClick={() => void fetchData()}>Try again</button>
                                    </td>
                                </tr>
                            )}
                            {!isLoading && !loadError && filteredSources.length === 0 && (
                                <tr>
                                    <td colSpan={9} className="muted" style={{ textAlign: "center", padding: 24 }}>
                                        {sources.length === 0 ? "No lead sources yet." : "No lead sources match the current filters."}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            {!isLoading && topSources.length > 0 && (
                <section className="lp-cards" aria-label="Lead source insights">
                    <Card d={380}>
                        <CardHead title="Top performing sources" sub="Highest conversion rate" />
                        <ul className="lp-rows">
                            {topSources.map((source) => {
                                const rate = Math.round((source.convertedLeads / source.totalLeads) * 100);
                                return (
                                    <li key={source.id}>
                                        <button type="button" className="lp-row" onClick={() => openSource(source)} style={{ "--kc": sourceColorOf(source) } as React.CSSProperties}>
                                            <span className="lp-ic">
                                                <TplIcon name={sourceTypeTplIcons[source.sourceType] || "globe"} size={16} />
                                            </span>
                                            <span>
                                                <strong>{source.name}</strong>
                                                <TProgress value={Math.max(0, Math.min(100, rate))} color={sourceColorOf(source)} thin />
                                            </span>
                                            <em>{rate}% conversion</em>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                    <Card d={440}>
                        <CardHead title="Insights" sub="From your source performance" />
                        <TplNotice tone="accent">
                            Your best performing source is <strong>{topSources[0].name}</strong> with {Math.round((topSources[0].convertedLeads / topSources[0].totalLeads) * 100)}% conversion.
                        </TplNotice>
                    </Card>
                </section>
            )}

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
                    initialType={suggestedType}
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
                    <DrawerFooter className="border-t bg-card">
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
                        <Button className="rounded-xl bg-primary text-primary-foreground hover:bg-brand-active" onClick={() => setFiltersOpen(false)}>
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
        </TplPage>
    );
};

export default LeadSourcesPage;
