import React, { useState, useEffect, useMemo, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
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
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/use-toast";
import { Avatar as TplAvatar, Card, Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplEmpty, TplKpis, TplLoading, TplPage } from "@/pages/field/TplPage";
import { downloadFile } from "@/features/files/services/files-service";
import {
    Eye,
    Pencil,
    Trash2,
    MoreHorizontal,
    Calendar,
    CalendarDays,
    Clock,
    CheckCircle2,
    AlertCircle,
    ClipboardList,
    FileText,
    UserCheck,
    MapPin,
    Mail,
    type LucideIcon,
    Flame,
    X,
    Loader2,
} from "lucide-react";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { getAllInspections, type InspectionEntity } from "@/features/leads/services/inspections-service";
import type { CompanyProfile } from "@/features/settings/services/settings-service";
import { getCompanyProfile } from "@/features/settings/services/settings-service";
import InspectionReportPreviewDialog from "@/components/inspections/InspectionReportPreviewDialog";
import { ensureInspectionReportFile } from "@/features/leads/utils/ensure-inspection-report-file";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useInspectionCreateAction } from "./useInspectionCreateAction";
import { cn } from "@/lib/utils";

// ============================================
// TYPES
// ============================================

type InspectionStatus = "scheduled" | "in_progress" | "pending_report" | "completed" | "follow_up" | "cancelled";

interface Inspection {
    id: string;
    leadId: string | null;
    clientId: string | null;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    address: string;
    inspectorName: string;
    date: string;
    time: string;
    status: InspectionStatus;
    damageRating: string | null;
    estimateStatus: string | null;
    totalEstimate: number | null;
    insuranceCompany: string | null;
    claimNumber: string | null;
    stormDamage: boolean;
    inspectionType: string;
}

interface EmailComposerState {
    recipientEmail: string;
    recipientName: string;
    subject: string;
    clientId?: string;
    leadId?: string;
    attachments: File[];
}

// ============================================
// HELPERS
// ============================================

const statusConfig: Record<InspectionStatus, { label: string; color: string; bgColor: string; icon: LucideIcon }> = {
    scheduled: { label: "Scheduled", color: "hsl(var(--info))", bgColor: "hsl(var(--info) / 0.1)", icon: CalendarDays },
    in_progress: { label: "In Progress", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: Clock },
    pending_report: { label: "Pending Report", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: FileText },
    completed: { label: "Completed", color: "hsl(var(--success))", bgColor: "hsl(var(--success) / 0.1)", icon: CheckCircle2 },
    follow_up: { label: "Follow Up", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", icon: AlertCircle },
    cancelled: { label: "Cancelled", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", icon: X },
};

const statusTone: Record<InspectionStatus, string> = {
    scheduled: "accent",
    in_progress: "amber",
    pending_report: "amber",
    completed: "green",
    follow_up: "red",
    cancelled: "",
};

function getInitials(name: string): string {
    return name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
}

function formatDate(dateStr: string): string {
    try {
        const d = new Date(dateStr);
        return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    } catch {
        return dateStr;
    }
}

function formatTime(dateStr: string): string {
    try {
        const d = new Date(dateStr);
        return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
    } catch {
        return "";
    }
}

function isSameLocalDay(dateStr: string, compareDate: Date): boolean {
    const date = new Date(dateStr);
    return (
        date.getFullYear() === compareDate.getFullYear() &&
        date.getMonth() === compareDate.getMonth() &&
        date.getDate() === compareDate.getDate()
    );
}

function isWithinCurrentWeek(dateStr: string, now: Date): boolean {
    const date = new Date(dateStr);
    const weekStart = new Date(now);
    weekStart.setHours(0, 0, 0, 0);
    weekStart.setDate(now.getDate() - now.getDay());

    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    return date >= weekStart && date < weekEnd;
}

function mapInspectionStatus(raw: InspectionEntity): InspectionStatus {
    const est = (raw.estimateStatus || "").toLowerCase();
    if (est === "completed" || est === "done") return "completed";
    if (est === "pending" || est === "pending_report") return "pending_report";
    if (est === "in_progress") return "in_progress";
    if (est === "follow_up") return "follow_up";
    if (est === "cancelled") return "cancelled";
    // If has inspection date in the future → scheduled
    if (raw.inspectionDate) {
        const d = new Date(raw.inspectionDate);
        if (d > new Date()) return "scheduled";
    }
    return "scheduled";
}

function mapApiInspection(raw: InspectionEntity): Inspection {
    const lead = raw.lead;
    const client = raw.client;
    const customerName = lead
        ? `${lead.firstName || ""} ${lead.lastName || ""}`.trim() || lead.companyName || "Unknown"
        : client?.clientName || client?.companyName || "Unknown";
    const address = lead
        ? [lead.propertyAddress, lead.city, lead.state, lead.zipCode].filter(Boolean).join(", ")
        : [client?.streetAddress, client?.city, client?.province, client?.postalCode].filter(Boolean).join(", ");

    return {
        id: raw.id,
        leadId: raw.leadId,
        clientId: raw.clientId,
        customerName,
        customerEmail: lead?.email || client?.primaryEmail || "",
        customerPhone: lead?.phone || client?.primaryPhone || "",
        address,
        inspectorName: raw.inspectorName || "Unassigned",
        date: raw.inspectionDate || raw.createdAt,
        time: raw.inspectionDate || raw.createdAt,
        status: mapInspectionStatus(raw),
        damageRating: raw.overallDamageRating,
        estimateStatus: raw.estimateStatus,
        totalEstimate: raw.totalEstimate,
        insuranceCompany: lead?.insuranceCompanyName || client?.insuranceCompanyName || null,
        claimNumber: lead?.claimNumber || null,
        stormDamage: raw.stormDamageFound || false,
        inspectionType: raw.inspectionType || "Initial",
    };
}



// ============================================
// STAT CARD
// ============================================

// ============================================
// MAIN COMPONENT
// ============================================

const InspectionList = () => {
    const navigate = useNavigate();
    const { toast } = useToast();
    const { isMobile, isTablet } = useIsMobile();
    useInspectionCreateAction();

    // State
    const [inspectionRecords, setInspectionRecords] = useState<InspectionEntity[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [filterInspector, setFilterInspector] = useState("all");
    const [filterStatus, setFilterStatus] = useState("all");
    const [filterDamageType, setFilterDamageType] = useState("all");
    const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
    const [reportGeneratingId, setReportGeneratingId] = useState<string | null>(null);
    const [reportPreviewOpen, setReportPreviewOpen] = useState(false);
    const [reportPreviewUrl, setReportPreviewUrl] = useState<string | null>(null);
    const [reportFileId, setReportFileId] = useState<string | null>(null);
    const [reportFileName, setReportFileName] = useState("inspection-report.pdf");
    const [reportSubtitle, setReportSubtitle] = useState("Inspection report");
    const [emailSheetOpen, setEmailSheetOpen] = useState(false);
    const [emailPrefillInProgress, setEmailPrefillInProgress] = useState(false);
    const [emailPreparingId, setEmailPreparingId] = useState<string | null>(null);
    const [emailComposerState, setEmailComposerState] = useState<EmailComposerState>({
        recipientEmail: "",
        recipientName: "",
        subject: "",
        attachments: [],
    });
    const companyProfileRef = React.useRef<CompanyProfile | null>(null);
    const reportPreviewUrlRef = React.useRef<string | null>(null);

    // Fetch data
    useEffect(() => {
        const fetchData = async () => {
            try {
                setLoading(true);
                const data = await getAllInspections();
                setInspectionRecords(data);
            } catch {
                setInspectionRecords([]);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, []);

    useEffect(() => {
        return () => {
            if (reportPreviewUrlRef.current) {
                URL.revokeObjectURL(reportPreviewUrlRef.current);
                reportPreviewUrlRef.current = null;
            }
        };
    }, []);

    const inspections = useMemo(() => inspectionRecords.map(mapApiInspection), [inspectionRecords]);

    const ensureCompanyProfile = async () => {
        if (companyProfileRef.current) return companyProfileRef.current;
        const profile = await getCompanyProfile();
        companyProfileRef.current = profile;
        return profile;
    };

    const updateReportPreview = (previewUrl: string, fileId: string, fileName: string, subtitle: string) => {
        if (reportPreviewUrlRef.current) {
            URL.revokeObjectURL(reportPreviewUrlRef.current);
        }
        reportPreviewUrlRef.current = previewUrl;
        setReportFileId(fileId);
        setReportFileName(fileName);
        setReportSubtitle(subtitle);
        setReportPreviewUrl(previewUrl);
    };

    const handleDownloadReport = async () => {
        if (!reportFileId) return;

        try {
            await downloadFile(reportFileId, reportFileName);
        } catch {
            toast({
                title: "Download failed",
                description: "We couldn't download the inspection PDF right now.",
                variant: "destructive",
            });
        }
    };

    const handlePreviewReport = async (inspection: Inspection) => {
        const rawInspection = inspectionRecords.find((record) => record.id === inspection.id);
        if (!rawInspection) {
            toast({
                title: "Inspection not found",
                description: "We couldn't find the inspection details needed to build the PDF.",
                variant: "destructive",
            });
            return;
        }

        setReportGeneratingId(inspection.id);
        setReportPreviewOpen(true);
        if (reportPreviewUrlRef.current) {
            URL.revokeObjectURL(reportPreviewUrlRef.current);
            reportPreviewUrlRef.current = null;
        }
        setReportPreviewUrl(null);
        setReportFileId(null);

        try {
            const companyProfile = await ensureCompanyProfile();
            const result = await ensureInspectionReportFile({
                inspection: rawInspection,
                companyProfile,
                reuseExisting: true,
                snapshotOverrides: {
                    customerName: inspection.customerName,
                    customerEmail: inspection.customerEmail,
                    customerPhone: inspection.customerPhone,
                    propertyAddress: inspection.address,
                    insuranceCompany: inspection.insuranceCompany,
                    claimNumber: inspection.claimNumber,
                },
            });
            updateReportPreview(
                result.previewUrl,
                result.fileId,
                result.fileName,
                inspection.customerName || "Inspection report",
            );
            toast({
                title: result.created ? "Inspection PDF ready" : "Inspection PDF opened",
                description: result.created
                    ? "The report was generated, saved to CRM files, and opened here for review."
                    : "The saved inspection PDF is open here for review.",
            });
        } catch {
            setReportPreviewOpen(false);
            toast({
                title: "PDF generation failed",
                description: "We couldn't open the inspection PDF right now.",
                variant: "destructive",
            });
        } finally {
            setReportGeneratingId(null);
        }
    };

    const handleEmailReport = async (inspection: Inspection) => {
        const rawInspection = inspectionRecords.find((record) => record.id === inspection.id);
        if (!rawInspection) {
            toast({
                title: "Inspection not found",
                description: "We couldn't find the inspection details needed to prepare the email.",
                variant: "destructive",
            });
            return;
        }

        if (!inspection.customerEmail.trim()) {
            toast({
                title: "Customer email missing",
                description: "Add a customer email address before sending the inspection report.",
                variant: "destructive",
            });
            return;
        }

        setEmailComposerState({
            recipientEmail: inspection.customerEmail,
            recipientName: inspection.customerName,
            subject: `Inspection Report - ${inspection.customerName || "Customer"}`,
            clientId: rawInspection.clientId || undefined,
            leadId: rawInspection.leadId || undefined,
            attachments: [],
        });
        setEmailSheetOpen(true);
        setEmailPrefillInProgress(true);
        setEmailPreparingId(inspection.id);

        let previewUrlToCleanup: string | null = null;

        try {
            const companyProfile = await ensureCompanyProfile();
            const result = await ensureInspectionReportFile({
                inspection: rawInspection,
                companyProfile,
                reuseExisting: true,
                snapshotOverrides: {
                    customerName: inspection.customerName,
                    customerEmail: inspection.customerEmail,
                    customerPhone: inspection.customerPhone,
                    propertyAddress: inspection.address,
                    insuranceCompany: inspection.insuranceCompany,
                    claimNumber: inspection.claimNumber,
                },
            });

            previewUrlToCleanup = result.previewUrl;
            const response = await fetch(result.previewUrl);
            const reportBlob = await response.blob();
            const reportAttachment = new File([reportBlob], result.fileName, {
                type: "application/pdf",
            });

            setEmailComposerState({
                recipientEmail: inspection.customerEmail,
                recipientName: inspection.customerName,
                subject: `Inspection Report - ${inspection.customerName || "Customer"}`,
                clientId: rawInspection.clientId || undefined,
                leadId: rawInspection.leadId || undefined,
                attachments: [reportAttachment],
            });

            toast({
                title: result.created ? "Inspection PDF attached" : "Inspection report attached",
                description: result.created
                    ? "The report was generated and attached to the email draft."
                    : "The latest saved inspection report is attached to the email draft.",
            });
        } catch {
            toast({
                title: "Email draft incomplete",
                description: "We opened the email panel, but couldn't attach the inspection PDF right now.",
                variant: "destructive",
            });
        } finally {
            if (previewUrlToCleanup) {
                URL.revokeObjectURL(previewUrlToCleanup);
            }
            setEmailPrefillInProgress(false);
            setEmailPreparingId(null);
        }
    };

    // Computed values
    const inspectors = useMemo(() => {
        const names = new Set(inspections.map((i) => i.inspectorName));
        return Array.from(names).filter(Boolean);
    }, [inspections]);

    const stats = useMemo(() => {
        const now = new Date();
        return {
            total: inspections.length,
            todayScheduled: inspections.filter((i) => isSameLocalDay(i.date, now)).length,
            thisWeek: inspections.filter((i) => isWithinCurrentWeek(i.date, now)).length,
            pendingReport: inspections.filter((i) => i.status === "pending_report").length,
            completed: inspections.filter((i) => i.status === "completed").length,
            followUp: inspections.filter((i) => i.status === "follow_up").length,
        };
    }, [inspections]);

    const filteredInspections = useMemo(() => {
        let list = [...inspections];

        // Tab filter
        if (activeTab === "today") {
            const now = new Date();
            list = list.filter((i) => isSameLocalDay(i.date, now));
        } else if (activeTab === "this_week") {
            const now = new Date();
            list = list.filter((i) => isWithinCurrentWeek(i.date, now));
        } else if (activeTab === "pending_report") {
            list = list.filter((i) => i.status === "pending_report");
        } else if (activeTab === "completed") {
            list = list.filter((i) => i.status === "completed");
        }

        // Search
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            list = list.filter(
                (i) =>
                    i.customerName.toLowerCase().includes(q) ||
                    i.address.toLowerCase().includes(q) ||
                    i.inspectorName.toLowerCase().includes(q) ||
                    i.customerEmail.toLowerCase().includes(q)
            );
        }

        // Filters
        if (filterInspector !== "all") list = list.filter((i) => i.inspectorName === filterInspector);
        if (filterStatus !== "all") list = list.filter((i) => i.status === filterStatus);
        if (filterDamageType !== "all") {
            if (filterDamageType === "storm") list = list.filter((i) => i.stormDamage);
            else if (filterDamageType === "hail") list = list.filter((i) => i.damageRating === "HIGH");
            else if (filterDamageType === "insurance") list = list.filter((i) => i.insuranceCompany);
        }

        return list;
    }, [inspections, activeTab, searchQuery, filterInspector, filterStatus, filterDamageType]);

    const toggleSelectAll = () => {
        if (selectedRows.size === filteredInspections.length) {
            setSelectedRows(new Set());
        } else {
            setSelectedRows(new Set(filteredInspections.map((i) => i.id)));
        }
    };

    const toggleSelectRow = (id: string) => {
        setSelectedRows((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const tabs = [
        { id: "all", label: "All", count: stats.total },
        { id: "today", label: "Today", count: stats.todayScheduled },
        { id: "this_week", label: "This Week", count: stats.thisWeek },
        { id: "pending_report", label: "Pending Report", count: stats.pendingReport },
        { id: "completed", label: "Completed", count: stats.completed },
    ];

    const renderInspectionActions = (inspection: Inspection, compact = false) => (
        <div className={cn("flex items-center", compact ? "gap-1.5" : "gap-1")}>
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className={cn(
                                "rounded-lg hover:bg-info/15 hover:text-info",
                                compact ? "h-8 w-8" : "h-7 w-7"
                            )}
                            onClick={() => void handlePreviewReport(inspection)}
                            disabled={reportGeneratingId === inspection.id}
                        >
                            {reportGeneratingId === inspection.id ? (
                                <Loader2 size={14} className="animate-spin" />
                            ) : (
                                <Eye size={14} />
                            )}
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>View PDF</TooltipContent>
                </Tooltip>
            </TooltipProvider>
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className={cn(
                                "rounded-lg hover:bg-info/15 hover:text-info",
                                compact ? "h-8 w-8" : "h-7 w-7"
                            )}
                            onClick={() => navigate(`/inspections/${inspection.id}`)}
                        >
                            <Pencil size={14} />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Edit</TooltipContent>
                </Tooltip>
            </TooltipProvider>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        className={cn("rounded-lg", compact ? "h-8 w-8" : "h-7 w-7")}
                    >
                        <MoreHorizontal size={14} />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="rounded-lg w-44">
                    <DropdownMenuItem className="rounded-lg" onClick={() => void handlePreviewReport(inspection)}>
                        <Eye size={14} className="mr-2" /> View Report
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        className="rounded-lg"
                        onClick={() => void handleEmailReport(inspection)}
                        disabled={emailPreparingId === inspection.id}
                    >
                        {emailPreparingId === inspection.id ? (
                            <Loader2 size={14} className="mr-2 animate-spin" />
                        ) : (
                            <Mail size={14} className="mr-2" />
                        )}
                        Email Report
                    </DropdownMenuItem>
                    <DropdownMenuItem className="rounded-lg text-destructive">
                        <Trash2 size={14} className="mr-2" /> Delete
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );

    return (
        <>
        <TplPage
            page="/inspections"
            actions={<>
                <button type="button" className="btn outline" data-tip="Import" aria-label="Import"><Icon name="upload" size={17} /></button>
                <button type="button" className="btn outline" data-tip="Export" aria-label="Export"><Icon name="download" size={17} /></button>
                <button type="button" className="btn accent" onClick={() => navigate("/inspections/new")}>
                    <Icon name="plus" size={17} />
                    <span className="hidden sm:inline">Schedule Inspection</span>
                    <span className="sm:hidden">Schedule</span>
                </button>
            </>}
        >
            <TplKpis cols={5} tiles={[
                { id: "total", label: "Total Inspections", value: stats.total, icon: "note", tone: "var(--blue)", note: "on record" },
                { id: "today", label: "Today", value: stats.todayScheduled, icon: "calendar", tone: "var(--amber)", note: "scheduled for today" },
                { id: "pending", label: "Pending Report", value: stats.pendingReport, icon: "file", tone: "var(--amber)", note: "waiting for a report" },
                { id: "done", label: "Completed", value: stats.completed, icon: "checkCircle", tone: "var(--green)", note: "inspections finished" },
                { id: "follow", label: "Follow Up", value: stats.followUp, icon: "flag", tone: "var(--red)", note: "need another visit" },
            ]} />

            <Card className="ct-table-card fw-legacy" d={460}>
                <div className="ct-status">
                    <Segmented
                        items={tabs.map((tab) => ({ value: tab.id, label: tab.label, count: tab.count }))}
                        value={activeTab}
                        onChange={setActiveTab}
                        label="Inspection views"
                    />
                </div>

                <div className="toolbar">
                    <label className="search-input">
                        <Icon name="search" size={17} />
                        <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search inspections..." aria-label="Search inspections" />
                    </label>
                    <span className="grow" />
                    <div className={cn("gap-2", isMobile ? "grid w-full grid-cols-1" : "flex flex-wrap items-center")}>
                        <Select value={filterInspector} onValueChange={setFilterInspector}>
                            <SelectTrigger className={cn("h-10 text-sm", isMobile ? "w-full" : "w-[160px]")}>
                                <SelectValue placeholder="Inspector" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Inspectors</SelectItem>
                                {inspectors.map((name) => (
                                    <SelectItem key={name} value={name}>{name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Select value={filterStatus} onValueChange={setFilterStatus}>
                            <SelectTrigger className={cn("h-10 text-sm", isMobile ? "w-full" : "w-[150px]")}>
                                <SelectValue placeholder="Status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Statuses</SelectItem>
                                {Object.entries(statusConfig).map(([key, val]) => (
                                    <SelectItem key={key} value={key}>
                                        <div className="flex items-center gap-2">
                                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: val.color }} />
                                            {val.label}
                                        </div>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Select value={filterDamageType} onValueChange={setFilterDamageType}>
                            <SelectTrigger className={cn("h-10 text-sm", isMobile ? "w-full" : "w-[170px]")}>
                                <SelectValue placeholder="Damage Type" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Types</SelectItem>
                                <SelectItem value="storm">
                                    <div className="flex items-center gap-2"><Flame size={14} className="text-destructive" /> Storm Damage</div>
                                </SelectItem>
                                <SelectItem value="hail">High Damage</SelectItem>
                                <SelectItem value="insurance">Insurance Claims</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                {selectedRows.size > 0 && (
                    <div className="bulkbar">
                        <span>{selectedRows.size} selected</span>
                        <span className="grow" />
                        <button type="button" className="btn sm outline" onClick={() => setSelectedRows(new Set())}>Clear</button>
                        <button type="button" className="btn sm outline">
                            <Icon name="trash" size={14} />
                            Delete
                        </button>
                    </div>
                )}

                    {/* Mobile / Tablet Cards */}
                    {(isMobile || isTablet) && (
                        <div className="p-4 space-y-3 lg:hidden">
                            <div className="flex items-center justify-between gap-3 rounded-lg border border-sunken bg-subtle/70 px-3 py-2">
                                <div className="text-sm font-medium text-body-text">
                                    {filteredInspections.length} inspection{filteredInspections.length === 1 ? "" : "s"}
                                </div>
                                <div className="flex items-center gap-2">
                                    <Checkbox
                                        checked={selectedRows.size === filteredInspections.length && filteredInspections.length > 0}
                                        onCheckedChange={toggleSelectAll}
                                        className="data-[state=checked]:bg-info data-[state=checked]:border-info"
                                    />
                                    <span className="text-xs text-muted-foreground">Select all</span>
                                </div>
                            </div>

                            {loading ? (
                                <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-16 text-center">
                                    <div className="mb-3 h-8 w-8 animate-spin rounded-full border-2 border-info border-t-transparent" />
                                    <p className="text-muted-foreground">Loading inspections...</p>
                                </div>
                            ) : filteredInspections.length === 0 ? (
                                <div className="flex flex-col items-center rounded-xl border border-dashed border-border px-4 py-16 text-center">
                                    <ClipboardList size={48} className="mb-3 text-border" />
                                    <p className="font-medium text-muted-foreground">No inspections found</p>
                                    <p className="text-sm text-muted-foreground">Try adjusting your filters</p>
                                </div>
                            ) : (
                                filteredInspections.map((inspection) => {
                                    const status = statusConfig[inspection.status];
                                    const StatusIcon = status.icon;

                                    return (
                                        <motion.div
                                            key={inspection.id}
                                            whileHover={isMobile ? undefined : { y: -2 }}
                                            className="rounded-xl border border-sunken bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
                                        >
                                            <div className="flex items-start gap-3">
                                                <div onClick={(e) => e.stopPropagation()} className="pt-1">
                                                    <Checkbox
                                                        checked={selectedRows.has(inspection.id)}
                                                        onCheckedChange={() => toggleSelectRow(inspection.id)}
                                                        className="data-[state=checked]:bg-info data-[state=checked]:border-info"
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    className="flex-1 text-left"
                                                    onClick={() => navigate(`/inspections/${inspection.id}`)}
                                                >
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-3">
                                                                <Avatar className="h-10 w-10">
                                                                    <AvatarFallback className="bg-info/10 text-info font-medium text-xs">
                                                                        {getInitials(inspection.customerName)}
                                                                    </AvatarFallback>
                                                                </Avatar>
                                                                <div className="min-w-0">
                                                                    <p className="truncate font-medium text-foreground">
                                                                        {inspection.customerName}
                                                                    </p>
                                                                    <p className="truncate text-xs text-muted-foreground">
                                                                        {inspection.customerPhone || inspection.customerEmail || "No contact info"}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <span
                                                            className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium"
                                                            style={{ backgroundColor: status.bgColor, color: status.color }}
                                                        >
                                                            <StatusIcon size={12} />
                                                            {status.label}
                                                        </span>
                                                    </div>

                                                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                                                        <div className="flex items-start gap-2">
                                                            <MapPin size={14} className="mt-0.5 flex-shrink-0 text-muted-foreground" />
                                                            <span className="text-sm text-body-text">{inspection.address || "No address added"}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <UserCheck size={14} className="flex-shrink-0 text-muted-foreground" />
                                                            <span className="text-sm text-body-text">{inspection.inspectorName}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <Calendar size={14} className="flex-shrink-0 text-muted-foreground" />
                                                            <span className="text-sm text-body-text">{formatDate(inspection.date)}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2">
                                                            <Clock size={14} className="flex-shrink-0 text-muted-foreground" />
                                                            <span className="text-sm text-body-text">{formatTime(inspection.time) || "Time pending"}</span>
                                                        </div>
                                                    </div>

                                                    <div className="mt-4 flex flex-wrap items-center gap-2">
                                                        <Badge variant="secondary" className="rounded-lg bg-sunken text-body-text hover:bg-sunken">
                                                            {inspection.inspectionType}
                                                        </Badge>
                                                        {inspection.stormDamage && (
                                                            <Badge variant="secondary" className="rounded-lg bg-destructive/10 text-destructive hover:bg-destructive/15">
                                                                Storm Damage
                                                            </Badge>
                                                        )}
                                                        {inspection.insuranceCompany && (
                                                            <Badge variant="secondary" className="rounded-lg bg-warning/10 text-warning hover:bg-warning/15">
                                                                Insurance
                                                            </Badge>
                                                        )}
                                                    </div>
                                                </button>
                                            </div>

                                            <div className="mt-4 flex items-center justify-end border-t border-sunken pt-3">
                                                <div onClick={(e) => e.stopPropagation()}>
                                                    {renderInspectionActions(inspection, true)}
                                                </div>
                                            </div>
                                        </motion.div>
                                    );
                                })
                            )}
                        </div>
                    )}

                    {/* Desktop Table */}
                    <div className={cn("table-wrap", (isMobile || isTablet) && "hidden lg:block")}>
                        {loading ? (
                            <TplLoading label="Loading inspections..." />
                        ) : filteredInspections.length === 0 ? (
                            <TplEmpty icon="note" title="No inspections found" body="Try adjusting your filters" />
                        ) : (
                        <table className="table ct-table">
                            <thead>
                                <tr>
                                    <th style={{ width: 44 }}>
                                        <Checkbox
                                            checked={selectedRows.size === filteredInspections.length && filteredInspections.length > 0}
                                            onCheckedChange={toggleSelectAll}
                                            aria-label="Select all inspections"
                                        />
                                    </th>
                                    <th>Customer</th>
                                    <th>Address</th>
                                    <th>Inspector</th>
                                    <th>Date / Time</th>
                                    <th>Status</th>
                                    <th style={{ width: 112 }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredInspections.map((inspection, i) => {
                                    const status = statusConfig[inspection.status];
                                    return (
                                        <tr
                                            key={inspection.id}
                                            className={cn("click", selectedRows.has(inspection.id) && "sel")}
                                            style={{ "--i": i } as CSSProperties}
                                            onClick={() => navigate(`/inspections/${inspection.id}`)}
                                        >
                                            <td onClick={(e) => e.stopPropagation()}>
                                                <Checkbox
                                                    checked={selectedRows.has(inspection.id)}
                                                    onCheckedChange={() => toggleSelectRow(inspection.id)}
                                                    aria-label={`Select ${inspection.customerName}`}
                                                />
                                            </td>
                                            <td>
                                                <div className="person">
                                                    <TplAvatar name={inspection.customerName} size={36} />
                                                    <div>
                                                        <strong>{inspection.customerName}</strong>
                                                        <small>{inspection.customerPhone}</small>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: 240 }}>
                                                    <Icon name="pin" size={14} />
                                                    <span className="truncate">{inspection.address}</span>
                                                </span>
                                            </td>
                                            <td>
                                                <div className="person">
                                                    <TplAvatar name={inspection.inspectorName} size={26} />
                                                    <span>{inspection.inspectorName}</span>
                                                </div>
                                            </td>
                                            <td>
                                                <div className="person"><div><strong>{formatDate(inspection.date)}</strong><small>{formatTime(inspection.time)}</small></div></div>
                                            </td>
                                            <td>
                                                <span className={cn("chip sm", statusTone[inspection.status])}>
                                                    <span className="chip-dot" />
                                                    {status.label}
                                                </span>
                                            </td>
                                            <td onClick={(e) => e.stopPropagation()}>
                                                {renderInspectionActions(inspection)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        )}
                    </div>
            </Card>
        </TplPage>

            <InspectionReportPreviewDialog
                open={reportPreviewOpen}
                onOpenChange={setReportPreviewOpen}
                pdfUrl={reportPreviewUrl}
                fileName={reportFileName}
                title="Inspection Report Preview"
                subtitle={reportSubtitle}
                loading={reportGeneratingId !== null}
                onDownload={() => void handleDownloadReport()}
            />

            <ComposeEmailSheet
                isOpen={emailSheetOpen}
                onClose={() => {
                    setEmailSheetOpen(false);
                    setEmailPrefillInProgress(false);
                }}
                defaultRecipientEmail={emailComposerState.recipientEmail}
                defaultRecipientName={emailComposerState.recipientName}
                defaultSubject={emailComposerState.subject}
                initialAttachments={emailComposerState.attachments}
                prefillInProgress={emailPrefillInProgress}
                prefillStatusText="Generating the latest inspection PDF and attaching it to this email."
                clientId={emailComposerState.clientId}
                leadId={emailComposerState.leadId}
            />
        </>
    );
};

export default InspectionList;
