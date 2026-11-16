// src/pages/LeadSources/LeadSourceDetail.tsx
import { useCallback, useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import api from "@/lib/axios";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from "@/components/ui/tabs";
import {
    Phone,
    Mail,
    Chrome,
    UserPlus,
    Share2,
    Presentation,
    MapPin,
    Globe,
    ArrowLeft,
    Copy,
    RefreshCw,
    Loader2,
    TestTube,
    Pause,
    Play,
    Trash2,
    Save,
    CheckCircle2,
    WifiOff,
    XCircle,
    AlertTriangle,
    Wifi,
    Clock,
    Activity,
    TrendingUp,
    DollarSign,
    Users,
    Settings,
    FileText,
    Zap,
    ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useHasPermission } from "@/hooks/usePermissionAccess";

// ── ICON & COLOR MAPS ──────────────────────────────────────────
const iconMap: Record<string, React.ElementType> = { Phone, Mail, Chrome, UserPlus, Share2, Presentation, MapPin, Globe };
const sourceTypeIcons: Record<string, React.ElementType> = {
    COLD_CALL: Phone, EMAIL_CAMPAIGN: Mail, GOOGLE_ADS: Chrome, REFERRAL: UserPlus,
    SOCIAL_MEDIA: Share2, TRADE_SHOW: Presentation, WALK_IN: MapPin, WEBSITE: Globe,
};
const sourceTypeColors: Record<string, string> = {
    COLD_CALL: "hsl(var(--primary))", EMAIL_CAMPAIGN: "#EC4899", GOOGLE_ADS: "#4285F4", REFERRAL: "hsl(var(--success))",
    SOCIAL_MEDIA: "hsl(var(--info))", TRADE_SHOW: "hsl(var(--warning))", WALK_IN: "hsl(var(--primary))", WEBSITE: "hsl(var(--primary))",
};
const sourceTypeLabels: Record<string, string> = {
    COLD_CALL: "Cold Call", EMAIL_CAMPAIGN: "Email Campaign", GOOGLE_ADS: "Google Ads",
    REFERRAL: "Referral", SOCIAL_MEDIA: "Social Media", TRADE_SHOW: "Trade Show",
    WALK_IN: "Walk-In", WEBSITE: "Website",
};

const connectionConfig: Record<string, { color: string; bg: string; icon: React.ElementType; label: string }> = {
    CONNECTED: { color: "hsl(var(--success))", bg: "hsl(var(--success) / 0.1)", icon: CheckCircle2, label: "Connected" },
    DISCONNECTED: { color: "hsl(var(--muted-foreground))", bg: "hsl(var(--sunken))", icon: WifiOff, label: "Disconnected" },
    CONNECTING: { color: "hsl(var(--info))", bg: "hsl(var(--info) / 0.1)", icon: Wifi, label: "Connecting..." },
    ERROR: { color: "hsl(var(--destructive))", bg: "hsl(var(--destructive) / 0.1)", icon: XCircle, label: "Error" },
    EXPIRED: { color: "hsl(var(--warning))", bg: "hsl(var(--warning) / 0.1)", icon: AlertTriangle, label: "Expired" },
};

// ── TYPES ──────────────────────────────────────────────────────
interface SourceDetail {
    id: string;
    name: string;
    slug?: string;
    description?: string;
    sourceType: string;
    category: string;
    icon?: string;
    color?: string;
    integrationStatus: string;
    integrationConfig?: any;
    webhookUrl?: string;
    apiEndpoint?: string;
    status: string;
    totalLeads: number;
    convertedLeads: number;
    totalRevenue?: number;
    costPerLead?: number;
    monthlyBudget?: number;
    autoAssign: boolean;
    assignmentMethod: string;
    assignedUserId?: string;
    sendWelcomeEmail: boolean;
    sendWelcomeSms: boolean;
    createFollowupTask: boolean;
    followupDelayMinutes: number;
    notifyAssignee: boolean;
    notificationChannels: string[];
    fieldMapping?: any;
    lastLeadAt?: string;
    lastSyncAt?: string;
    lastError?: string;
    lastErrorAt?: string;
    errorCount: number;
    createdAt: string;
    updatedAt: string;
}

interface LogEntry {
    id: string;
    eventType: string;
    status: string;
    direction: string;
    errorMessage?: string;
    processingTimeMs?: number;
    leadId?: string;
    createdAt: string;
}

// ── MAIN COMPONENT ──────────────────────────────────────────────
const LeadSourceDetail = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { toast } = useToast();
    const canViewSource = useHasPermission("lead-sources.view");
    const canUpdateSource = useHasPermission("lead-sources.update");

    const [source, setSource] = useState<SourceDetail | null>(null);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState("overview");
    const [webhookSecret, setWebhookSecret] = useState("");
    const [regeneratingSecret, setRegeneratingSecret] = useState(false);

    // Editable fields
    const [editName, setEditName] = useState("");
    const [editDescription, setEditDescription] = useState("");
    const [editCostPerLead, setEditCostPerLead] = useState("");
    const [editMonthlyBudget, setEditMonthlyBudget] = useState("");
    const [editAutoAssign, setEditAutoAssign] = useState(false);
    const [editAssignmentMethod, setEditAssignmentMethod] = useState("MANUAL_ASSIGN");
    const [editSendWelcomeEmail, setEditSendWelcomeEmail] = useState(false);
    const [editCreateFollowupTask, setEditCreateFollowupTask] = useState(true);
    const [editNotifyAssignee, setEditNotifyAssignee] = useState(true);

    const fetchSource = useCallback(async () => {
        if (!id || !canViewSource) {
            setLoading(false);
            return;
        }
        try {
            setLoading(true);
            const [sourceRes, logsRes] = await Promise.all([
                api.get(`/lead-sources/${id}`),
                api.get(`/lead-sources/${id}/logs`, { params: { limit: 20 } }),
            ]);
            const data = sourceRes.data?.data;
            if (data) {
                setSource(data);
                setEditName(data.name);
                setEditDescription(data.description || "");
                setEditCostPerLead(data.costPerLead?.toString() || "");
                setEditMonthlyBudget(data.monthlyBudget?.toString() || "");
                setEditAutoAssign(data.autoAssign);
                setEditAssignmentMethod(data.assignmentMethod);
                setEditSendWelcomeEmail(data.sendWelcomeEmail);
                setEditCreateFollowupTask(data.createFollowupTask);
                setEditNotifyAssignee(data.notifyAssignee);
            }
            setLogs(logsRes.data?.data || []);
        } catch {
            toast({ title: "Error", description: "Failed to load source details", variant: "destructive" });
        } finally {
            setLoading(false);
        }
    }, [canViewSource, id, toast]);

    useEffect(() => { void fetchSource(); }, [fetchSource]);

    const handleSave = async () => {
        if (!canUpdateSource || !id) return;
        setSaving(true);
        try {
            await api.put(`/lead-sources/${id}`, {
                name: editName,
                description: editDescription || null,
                costPerLead: editCostPerLead ? parseFloat(editCostPerLead) : null,
                monthlyBudget: editMonthlyBudget ? parseFloat(editMonthlyBudget) : null,
                autoAssign: editAutoAssign,
                assignmentMethod: editAssignmentMethod,
                sendWelcomeEmail: editSendWelcomeEmail,
                createFollowupTask: editCreateFollowupTask,
                notifyAssignee: editNotifyAssignee,
            });
            toast({ title: "Saved", description: "Settings updated successfully" });
            fetchSource();
        } catch (error: any) {
            toast({
                title: "Error",
                description: error?.response?.data?.message || "Failed to save",
                variant: "destructive",
            });
        } finally {
            setSaving(false);
        }
    };

    const handleAction = async (action: "pause" | "resume" | "test") => {
        if (!canUpdateSource || !id) return;
        try {
            if (action === "pause") await api.post(`/lead-sources/${id}/pause`);
            if (action === "resume") await api.post(`/lead-sources/${id}/resume`);
            if (action === "test") {
                const res = await api.post(`/lead-sources/${id}/test`);
                toast({ title: res.data?.data?.success ? "OK" : "Issue", description: res.data?.data?.message });
                fetchSource();
                return;
            }
            toast({ title: "Success", description: `Source ${action}d` });
            fetchSource();
        } catch {
            toast({ title: "Error", description: `Failed to ${action}`, variant: "destructive" });
        }
    };

    const copyToClipboard = (text: string, key: string) => {
        navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 2000);
    };

    const regenerateWebhookSecret = async () => {
        if (!canUpdateSource || !id) return;
        try {
            setRegeneratingSecret(true);
            const response = await api.post(`/lead-sources/${id}/webhook/regenerate`);
            const secret = response.data?.data?.webhookSecret || "";
            const nextWebhookUrl = response.data?.data?.webhookUrl || source?.webhookUrl || "";
            setWebhookSecret(secret);
            if (source) {
                setSource({
                    ...source,
                    webhookUrl: nextWebhookUrl,
                });
            }
            toast({
                title: "Webhook secret regenerated",
                description: "Copy the new secret now and update your Google Ads or social integration bridge.",
            });
        } catch (error: any) {
            toast({
                title: "Error",
                description: error?.response?.data?.message || "Failed to regenerate webhook secret",
                variant: "destructive",
            });
        } finally {
            setRegeneratingSecret(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <Loader2 size={32} className="animate-spin text-primary" />
            </div>
        );
    }

    if (!source) {
        return (
            <div className="flex flex-col items-center justify-center min-h-screen">
                <p className="text-muted-foreground mb-4">Source not found</p>
                <Button onClick={() => navigate("/leads/sources")} className="rounded-xl">Go Back</Button>
            </div>
        );
    }

    const Icon = sourceTypeIcons[source.sourceType] || Globe;
    const color = source.color || sourceTypeColors[source.sourceType] || "hsl(var(--primary))";
    const conn = connectionConfig[source.integrationStatus] || connectionConfig.DISCONNECTED;
    const ConnIcon = conn.icon;
    const conversionRate = source.totalLeads > 0 ? Math.round((source.convertedLeads / source.totalLeads) * 100) : 0;

    return (
        <div className="min-h-full">
            {/* Breadcrumb Header */}
            <header className="crm-module-header sticky top-0 z-30 bg-card backdrop-blur-xl border-b border-border">
                <div className="flex h-16 items-center justify-between px-6">
                    <div className="flex items-center gap-2 text-sm">
                        <button onClick={() => navigate("/leads/sources")} className="text-muted-foreground hover:text-primary transition-colors flex items-center gap-1">
                            <ArrowLeft size={14} />
                            Lead Sources
                        </button>
                        <ChevronRight size={14} className="text-muted-foreground" />
                        <span className="font-semibold text-primary truncate max-w-[200px]">{source.name}</span>
                    </div>
                    {canUpdateSource && (
                        <div className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => handleAction("test")} className="rounded-xl text-xs">
                                <TestTube size={14} className="mr-1.5" /> Test
                            </Button>
                            {source.status === "ACTIVE" ? (
                                <Button variant="outline" size="sm" onClick={() => handleAction("pause")} className="rounded-xl text-xs">
                                    <Pause size={14} className="mr-1.5" /> Pause
                                </Button>
                            ) : (
                                <Button variant="outline" size="sm" onClick={() => handleAction("resume")} className="rounded-xl text-xs">
                                    <Play size={14} className="mr-1.5" /> Resume
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </header>

            <div className="page-shell">
                {/* Hero Card */}
                <motion.div
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-card rounded-2xl border border-border p-6"
                >
                    <div className="flex items-start gap-4">
                        <div
                            className="w-14 h-14 rounded-2xl flex items-center justify-center"
                            style={{ backgroundColor: `${color}15` }}
                        >
                            <Icon size={28} style={{ color }} />
                        </div>
                        <div className="flex-1">
                            <div className="flex items-center gap-3 mb-1">
                                <h1 className="crm-toolbar-title">{source.name}</h1>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium" style={{ backgroundColor: conn.bg, color: conn.color }}>
                                    <ConnIcon size={12} />
                                    {conn.label}
                                </span>
                                {source.status !== "ACTIVE" && (
                                    <Badge variant="outline" className="text-xs rounded-full border-0 bg-warning text-warning">
                                        {source.status}
                                    </Badge>
                                )}
                            </div>
                            <p className="text-sm text-muted-foreground">
                                {sourceTypeLabels[source.sourceType]} • {source.category === "DIGITAL" ? "Digital" : "Manual"}
                                {source.description && ` — ${source.description}`}
                            </p>
                        </div>
                    </div>

                    {/* Stats Row */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6 pt-4 border-t border-border">
                        <div className="flex items-center gap-3">
                            <Users size={18} className="text-primary" />
                            <div>
                                <p className="text-lg font-bold text-foreground">{source.totalLeads}</p>
                                <p className="text-xs text-muted-foreground">Total Leads</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <TrendingUp size={18} className="text-success" />
                            <div>
                                <p className="text-lg font-bold text-foreground">{conversionRate}%</p>
                                <p className="text-xs text-muted-foreground">Conversion Rate</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <DollarSign size={18} className="text-warning" />
                            <div>
                                <p className="text-lg font-bold text-foreground">
                                    ${source.totalRevenue ? Math.round(Number(source.totalRevenue)).toLocaleString() : "0"}
                                </p>
                                <p className="text-xs text-muted-foreground">Revenue</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3">
                            <Clock size={18} className="text-primary" />
                            <div>
                                <p className="text-sm font-bold text-foreground">
                                    {source.lastLeadAt ? new Date(source.lastLeadAt).toLocaleDateString() : "—"}
                                </p>
                                <p className="text-xs text-muted-foreground">Last Lead</p>
                            </div>
                        </div>
                    </div>
                </motion.div>

                {/* Tabs */}
                <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                    <TabsList className="bg-card rounded-card border border-border p-1 h-auto">
                        <TabsTrigger value="overview" className="rounded-lg px-4 py-2 text-sm data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                            <Settings size={14} className="mr-1.5" /> Settings
                        </TabsTrigger>
                        <TabsTrigger value="connection" className="rounded-lg px-4 py-2 text-sm data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                            <Zap size={14} className="mr-1.5" /> Connection
                        </TabsTrigger>
                        <TabsTrigger value="logs" className="rounded-lg px-4 py-2 text-sm data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                            <FileText size={14} className="mr-1.5" /> Logs ({logs.length})
                        </TabsTrigger>
                    </TabsList>

                    {/* ── SETTINGS TAB ─────────────────────────── */}
                    <TabsContent value="overview" className="space-y-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="bg-card rounded-2xl border border-border p-6 space-y-5"
                        >
                            <h3 className="font-semibold text-foreground">General Settings</h3>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">Source Name</Label>
                                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} disabled={!canUpdateSource} className="h-10 rounded-xl" />
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">Description</Label>
                                    <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} disabled={!canUpdateSource} className="h-10 rounded-xl" placeholder="Optional" />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">Cost Per Lead ($)</Label>
                                    <Input type="number" value={editCostPerLead} onChange={(e) => setEditCostPerLead(e.target.value)} disabled={!canUpdateSource} className="h-10 rounded-xl" />
                                </div>
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">Monthly Budget ($)</Label>
                                    <Input type="number" value={editMonthlyBudget} onChange={(e) => setEditMonthlyBudget(e.target.value)} disabled={!canUpdateSource} className="h-10 rounded-xl" />
                                </div>
                            </div>

                            <div className="pt-4 border-t border-border space-y-3">
                                <h4 className="font-medium text-sm text-foreground">Assignment</h4>
                                <div className="flex items-center justify-between p-3 bg-background rounded-xl">
                                    <span className="text-sm text-muted-foreground">Auto-Assign Leads</span>
                                    <Checkbox checked={editAutoAssign} onCheckedChange={(c) => setEditAutoAssign(c as boolean)} disabled={!canUpdateSource} className="border-border data-[state=checked]:bg-primary" />
                                </div>
                            </div>

                            <div className="pt-4 border-t border-border space-y-3">
                                <h4 className="font-medium text-sm text-foreground">Automation</h4>
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between p-3 bg-background rounded-xl">
                                        <span className="text-sm text-muted-foreground">Send Welcome Email</span>
                                        <Checkbox checked={editSendWelcomeEmail} onCheckedChange={(c) => setEditSendWelcomeEmail(c as boolean)} disabled={!canUpdateSource} className="border-border data-[state=checked]:bg-primary" />
                                    </div>
                                    <div className="flex items-center justify-between p-3 bg-background rounded-xl">
                                        <span className="text-sm text-muted-foreground">Create Follow-Up Task</span>
                                        <Checkbox checked={editCreateFollowupTask} onCheckedChange={(c) => setEditCreateFollowupTask(c as boolean)} disabled={!canUpdateSource} className="border-border data-[state=checked]:bg-primary" />
                                    </div>
                                    <div className="flex items-center justify-between p-3 bg-background rounded-xl">
                                        <span className="text-sm text-muted-foreground">Notify Assigned Rep</span>
                                        <Checkbox checked={editNotifyAssignee} onCheckedChange={(c) => setEditNotifyAssignee(c as boolean)} disabled={!canUpdateSource} className="border-border data-[state=checked]:bg-primary" />
                                    </div>
                                </div>
                            </div>

                            {canUpdateSource && (
                                <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-xl">
                                    {saving ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Save size={14} className="mr-2" />}
                                    Save Changes
                                </Button>
                            )}
                        </motion.div>
                    </TabsContent>

                    {/* ── CONNECTION TAB ─────────────────────────── */}
                    <TabsContent value="connection" className="space-y-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="bg-card rounded-2xl border border-border p-6 space-y-5"
                        >
                            <h3 className="font-semibold text-foreground">Connection Details</h3>

                            <div className="flex items-center gap-3 p-4 rounded-xl" style={{ backgroundColor: conn.bg }}>
                                <ConnIcon size={20} style={{ color: conn.color }} />
                                <div>
                                    <p className="font-medium text-sm" style={{ color: conn.color }}>{conn.label}</p>
                                    {source.lastError && (
                                        <p className="text-xs text-destructive mt-0.5">Last error: {source.lastError}</p>
                                    )}
                                </div>
                            </div>

                            {/* Webhook URL */}
                            {source.webhookUrl && (
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">Webhook URL</Label>
                                    <div className="flex items-center gap-2">
                                        <Input value={source.webhookUrl} readOnly className="h-10 rounded-xl bg-background font-mono text-xs" />
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => copyToClipboard(source.webhookUrl || "", "webhook-url")}
                                            className="rounded-xl"
                                        >
                                            {copiedKey === "webhook-url" ? <CheckCircle2 size={14} className="text-success" /> : <Copy size={14} />}
                                        </Button>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Send a POST request with lead data to this URL to create leads automatically.
                                    </p>
                                </div>
                            )}

                            {source.webhookUrl && (
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <Label className="text-sm text-muted-foreground">Webhook Secret</Label>
                                        {canUpdateSource && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={regenerateWebhookSecret}
                                                disabled={regeneratingSecret}
                                                className="rounded-xl text-xs"
                                            >
                                                {regeneratingSecret ? (
                                                    <Loader2 size={12} className="mr-1.5 animate-spin" />
                                                ) : (
                                                    <RefreshCw size={12} className="mr-1.5" />
                                                )}
                                                Regenerate
                                            </Button>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Input
                                            value={webhookSecret || "Click Regenerate to reveal a fresh webhook secret"}
                                            readOnly
                                            className="h-10 rounded-xl bg-background font-mono text-xs"
                                        />
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => copyToClipboard(webhookSecret, "webhook-secret")}
                                            disabled={!webhookSecret}
                                            className="rounded-xl"
                                        >
                                            {copiedKey === "webhook-secret" ? <CheckCircle2 size={14} className="text-success" /> : <Copy size={14} />}
                                        </Button>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Include this in the <code className="font-mono">X-Webhook-Secret</code> header when posting Google Ads, Meta, or website leads.
                                    </p>
                                </div>
                            )}

                            {source.apiEndpoint && (
                                <div className="space-y-2">
                                    <Label className="text-sm text-muted-foreground">API Endpoint</Label>
                                    <Input value={source.apiEndpoint} readOnly className="h-10 rounded-xl bg-background font-mono text-xs" />
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-4 text-sm">
                                <div>
                                    <p className="text-muted-foreground text-xs">Source Type</p>
                                    <p className="text-foreground font-medium">{sourceTypeLabels[source.sourceType]}</p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">Category</p>
                                    <p className="text-foreground font-medium">{source.category}</p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">Connection Mode</p>
                                    <p className="text-foreground font-medium capitalize">
                                        {source.integrationConfig?.connection_method || (source.apiEndpoint ? "api" : source.webhookUrl ? "webhook" : "manual")}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">Created</p>
                                    <p className="text-foreground font-medium">{new Date(source.createdAt).toLocaleDateString()}</p>
                                </div>
                                <div>
                                    <p className="text-muted-foreground text-xs">Error Count</p>
                                    <p className="text-foreground font-medium">{source.errorCount}</p>
                                </div>
                            </div>
                        </motion.div>
                    </TabsContent>

                    {/* ── LOGS TAB ─────────────────────────────────── */}
                    <TabsContent value="logs" className="space-y-4">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="bg-card rounded-2xl border border-border p-6"
                        >
                            <h3 className="font-semibold text-foreground mb-4">Webhook & Event Logs</h3>

                            {logs.length === 0 ? (
                                <div className="text-center py-8">
                                    <FileText size={32} className="mx-auto text-muted-foreground mb-3" />
                                    <p className="text-muted-foreground">No logs yet</p>
                                    <p className="text-xs text-muted-foreground">Events will appear here when webhooks are received or actions are taken.</p>
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {logs.map((log) => (
                                        <div
                                            key={log.id}
                                            className="flex items-center gap-3 p-3 rounded-xl hover:bg-background transition-colors"
                                        >
                                            <div className={cn(
                                                "w-2 h-2 rounded-full flex-shrink-0",
                                                log.status === "success" ? "bg-success" :
                                                    log.status === "failed" ? "bg-destructive" :
                                                        "bg-warning"
                                            )} />
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-medium text-foreground capitalize">
                                                        {log.eventType.replace(/_/g, " ")}
                                                    </span>
                                                    <Badge variant="outline" className={cn(
                                                        "text-[10px] rounded-full border-0",
                                                        log.status === "success" ? "bg-success text-success" :
                                                            log.status === "failed" ? "bg-destructive text-destructive" :
                                                                "bg-warning text-warning"
                                                    )}>
                                                        {log.status}
                                                    </Badge>
                                                </div>
                                                {log.errorMessage && (
                                                    <p className="text-xs text-destructive mt-0.5 truncate">{log.errorMessage}</p>
                                                )}
                                            </div>
                                            <div className="text-right flex-shrink-0">
                                                <p className="text-[11px] text-muted-foreground">
                                                    {new Date(log.createdAt).toLocaleString()}
                                                </p>
                                                {log.processingTimeMs != null && (
                                                    <p className="text-[10px] text-muted-foreground">{log.processingTimeMs}ms</p>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </motion.div>
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    );
};

export default LeadSourceDetail;
