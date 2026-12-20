import React, { useEffect, useState, useCallback, useRef } from "react";
import TplIcon from "@/components/planora/tpl/Icon";
import { Card, CardHead, Chip, Empty, Menu, PageHead, Segmented, Select as TSelect } from "@/components/planora/tpl/ui";
import { cx as cn } from "@/components/planora/tpl/format";
import { KpiRow, TplError, TplLoading, TplNotice, TplPage, toneOfStatus } from "./tpl-kit";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import {
    Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { getLeadById, updateLead, updateLeadStatus, convertLead } from "@/features/leads";
import type { LeadEntity } from "@/features/leads/services/leads-service";
import { leadConversionState } from "@/features/leads/utils/conversion-state";
import { formatLeadScore, getVisibleLeadNotes } from "@/features/leads/lead-presentation";
import { getFiles, getDownloadUrl } from "@/features/files/services/files-service";
import { getProjects } from "@/features/projects/services/projects-service";
import { getTasks } from "@/features/tasks/services/tasks-service";
import { getQuotes } from "@/features/quotes/services/quotes-service";
import { getEmails } from "@/features/emails/services/emails-service";
import { LeadAiCard, LeadMeetingsCard, LeadMessagesCard } from "@/features/ai-rep/components";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
import { leadMessagingNumber } from "@/features/whatsapp/whatsapp-store";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { canAccessFeature, canPerformAction } from "@/lib/access-control";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
    readLeadDetailNavigationState,
    saveLeadDetailNavigationState,
    type LeadDetailNavigationState,
} from "@/features/leads/lead-detail-navigation";
import {
    ArrowLeft, Loader2, Mail, Phone, MapPin, Building2, Globe, Briefcase, Target,
    Tag, Calendar, Clock, DollarSign, TrendingUp, Thermometer, User, Users,
    FileText, MessageSquare, CheckSquare, Activity, MoreHorizontal,
    UserPlus, ArrowRightLeft, Star, Pencil, Send, ExternalLink, Flame, Search, Plus, Trash2, Eye,
    Snowflake, Zap, X, CheckCircle2, Shield,
    ClipboardList, Banknote, AlertTriangle, FolderOpen, Download, Sparkles
} from "lucide-react";

// ── Interfaces ──────────────────────────────────────────────────────────

interface LeadData {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    mobileNo: string | null;
    location: string | null;
    companyName: string | null;
    jobTitle: string | null;
    website: string | null;
    industry?: string | null;
    companySize?: string | null;
    useCase?: string | null;
    productInterest?: string | null;
    currentSolution?: string | null;
    numberOfUsers?: number | null;
    status: string;
    temperature: string;
    potentialValue: number | string | null;
    notes: string | null;
    converted: boolean;
    convertedAt: string | null;
    convertedToClientId: string | null;
    convertedToContactId?: string | null;
    convertedToDealId?: string | null;
    convertedToClient?: { id: string; clientName: string; primaryEmail?: string | null } | null;
    convertedToContact?: { id: string; contactName: string; email?: string | null } | null;
    convertedToDeal?: { id: string; name: string; dealStatus?: string | null; dealValue?: number | string | null } | null;
    createdAt: string;
    updatedAt: string;
    leadSource: { id: string; name: string } | null;
    leadOwnerType: "COMPANY" | "EMPLOYEE" | "UNCLASSIFIED";
    leadOwnerEmployee: { id: string; user: { firstName: string; lastName: string } } | null;
    assignedTo: {
        id: string;
        user: { firstName: string; lastName: string; email: string; avatar?: string | null };
    } | null;
    createdBy: {
        id: string;
        user: { firstName: string; lastName: string };
    } | null;
    tags: Array<{ id: string; name: string; color?: string }>;
    activities?: Array<{
        id: string;
        type: string;
        description: string;
        createdAt: string;
        createdBy?: { user: { firstName: string; lastName: string } };
    }>;
    city?: string | null;
    state?: string | null;
    zipCode?: string | null;
    urgencyLevel?: string | null;
    preferredContactMethod?: string | null;
    bestTimeToContact?: string | null;
    issueDescription?: string | null;
    // Stage 2: Verification
    confirmedName?: boolean | null;
    confirmedPhone?: boolean | null;
    confirmedEmail?: boolean | null;
    confirmedAddress?: boolean | null;
    secondaryPhone?: string | null;
    spouseCoOwnerName?: string | null;
    isDecisionMaker?: string | null;
    // Stage 2: Budget
    budgetRange?: string | null;
    workTimeline?: string | null;
    financingNeeded?: string | null;
    gettingOtherQuotes?: string | null;
    numberOfOtherQuotes?: number | null;
    topPriority?: string | null;
    // Stage 2: HOA
    isHOA?: string | null;
    hoaRestrictions?: string | null;
    // Stage 2: Assessment
    leadScore?: number | null;
    leadScoreScale?: number | null;
    timezone?: string | null;
    doNotContact?: boolean;
    disqualifiedReason?: string | null;
    nextStep?: string | null;
    followUpDateTime?: string | null;
    qualificationCallNotes?: string | null;
}

interface NoteEntry {
    id: number;
    content: string;
    date: string;
    author: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
    return typeof value === "string" ? value : null;
}

function numberOrNull(value: unknown): number | null {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function leadResponseToData(entity: LeadEntity): LeadData {
    const id = typeof entity.id === "string" || typeof entity.id === "number" ? String(entity.id) : "";
    const firstName = stringOrNull(entity.firstName);
    const lastName = stringOrNull(entity.lastName);
    const status = stringOrNull(entity.status);
    const createdAt = stringOrNull(entity.createdAt);
    // Imported leads can have an empty first or last name. Keep the record accessible
    // so its company, contact details, notes, and activities can still be reviewed.
    if (!id || !status || !createdAt || Number.isNaN(Date.parse(createdAt))) {
        throw new Error("Lead response is missing required fields");
    }

    const source = isRecord(entity.leadSource) ? entity.leadSource : null;
    const sourcingEmployee = isRecord(entity.leadOwnerEmployee) ? entity.leadOwnerEmployee : null;
    const sourcingUser = sourcingEmployee && isRecord(sourcingEmployee.user) ? sourcingEmployee.user : null;
    const assignee = isRecord(entity.assignedTo) ? entity.assignedTo : null;
    const assigneeUser = assignee && isRecord(assignee.user) ? assignee.user : null;
    const creator = isRecord(entity.createdBy) ? entity.createdBy : null;
    const creatorUser = creator && isRecord(creator.user) ? creator.user : null;
    const client = isRecord(entity.convertedToClient) ? entity.convertedToClient : null;
    const contact = isRecord(entity.convertedToContact) ? entity.convertedToContact : null;
    const deal = isRecord(entity.convertedToDeal) ? entity.convertedToDeal : null;

    return {
        id,
        firstName: firstName?.trim() || (lastName?.trim() ? "" : "Unnamed lead"),
        lastName: lastName?.trim() || "",
        email: stringOrNull(entity.email),
        phone: stringOrNull(entity.phone),
        mobileNo: stringOrNull(entity.mobileNo),
        location: stringOrNull(entity.location),
        companyName: stringOrNull(entity.companyName),
        jobTitle: stringOrNull(entity.jobTitle),
        website: stringOrNull(entity.website),
        industry: stringOrNull(entity.industry),
        companySize: stringOrNull(entity.companySize),
        useCase: stringOrNull(entity.useCase),
        productInterest: stringOrNull(entity.productInterest),
        currentSolution: stringOrNull(entity.currentSolution),
        numberOfUsers: numberOrNull(entity.numberOfUsers),
        status,
        temperature: stringOrNull(entity.temperature) || "WARM",
        potentialValue: typeof entity.potentialValue === "number" || typeof entity.potentialValue === "string" ? entity.potentialValue : null,
        notes: stringOrNull(entity.notes),
        converted: entity.converted === true,
        convertedAt: stringOrNull(entity.convertedAt),
        convertedToClientId: stringOrNull(entity.convertedToClientId),
        convertedToContactId: stringOrNull(entity.convertedToContactId),
        convertedToDealId: stringOrNull(entity.convertedToDealId),
        convertedToClient: client && typeof client.id === "string" && typeof client.clientName === "string"
            ? { id: client.id, clientName: client.clientName, primaryEmail: stringOrNull(client.primaryEmail) }
            : null,
        convertedToContact: contact && typeof contact.id === "string" && typeof contact.contactName === "string"
            ? { id: contact.id, contactName: contact.contactName, email: stringOrNull(contact.email) }
            : null,
        convertedToDeal: deal && typeof deal.id === "string" && typeof deal.name === "string"
            ? { id: deal.id, name: deal.name, dealStatus: stringOrNull(deal.dealStatus), dealValue: numberOrNull(deal.dealValue) }
            : null,
        createdAt,
        updatedAt: stringOrNull(entity.updatedAt) || createdAt,
        leadSource: source && typeof source.id === "string" && typeof source.name === "string"
            ? { id: source.id, name: source.name }
            : null,
        leadOwnerType: entity.leadOwnerType === "COMPANY" || entity.leadOwnerType === "EMPLOYEE"
            ? entity.leadOwnerType : "UNCLASSIFIED",
        leadOwnerEmployee: sourcingEmployee && sourcingUser && typeof sourcingEmployee.id === "string"
            ? { id: sourcingEmployee.id, user: {
                firstName: stringOrNull(sourcingUser.firstName) || "",
                lastName: stringOrNull(sourcingUser.lastName) || "",
            } } : null,
        assignedTo: assignee && assigneeUser && typeof assignee.id === "string"
            ? {
                id: assignee.id,
                user: {
                    firstName: stringOrNull(assigneeUser.firstName) || "",
                    lastName: stringOrNull(assigneeUser.lastName) || "",
                    email: stringOrNull(assigneeUser.email) || "",
                    avatar: stringOrNull(assigneeUser.avatar),
                },
            }
            : null,
        createdBy: creator && creatorUser && typeof creator.id === "string"
            ? {
                id: creator.id,
                user: { firstName: stringOrNull(creatorUser.firstName) || "", lastName: stringOrNull(creatorUser.lastName) || "" },
            }
            : null,
        tags: Array.isArray(entity.tags)
            ? entity.tags.flatMap((item) => {
                if (!isRecord(item) || typeof item.id !== "string" || typeof item.name !== "string") return [];
                return [{ id: item.id, name: item.name, color: stringOrNull(item.color) || undefined }];
            })
            : [],
        city: stringOrNull(entity.city),
        state: stringOrNull(entity.state),
        zipCode: stringOrNull(entity.zipCode),
        urgencyLevel: stringOrNull(entity.urgencyLevel),
        preferredContactMethod: stringOrNull(entity.preferredContactMethod),
        bestTimeToContact: stringOrNull(entity.bestTimeToContact),
        issueDescription: stringOrNull(entity.issueDescription),
        confirmedName: typeof entity.confirmedName === "boolean" ? entity.confirmedName : null,
        confirmedPhone: typeof entity.confirmedPhone === "boolean" ? entity.confirmedPhone : null,
        confirmedEmail: typeof entity.confirmedEmail === "boolean" ? entity.confirmedEmail : null,
        confirmedAddress: typeof entity.confirmedAddress === "boolean" ? entity.confirmedAddress : null,
        secondaryPhone: stringOrNull(entity.secondaryPhone),
        spouseCoOwnerName: stringOrNull(entity.spouseCoOwnerName),
        isDecisionMaker: stringOrNull(entity.isDecisionMaker),
        budgetRange: stringOrNull(entity.budgetRange),
        workTimeline: stringOrNull(entity.workTimeline),
        financingNeeded: stringOrNull(entity.financingNeeded),
        gettingOtherQuotes: stringOrNull(entity.gettingOtherQuotes),
        numberOfOtherQuotes: numberOrNull(entity.numberOfOtherQuotes),
        topPriority: stringOrNull(entity.topPriority),
        isHOA: stringOrNull(entity.isHOA),
        hoaRestrictions: stringOrNull(entity.hoaRestrictions),
        leadScore: numberOrNull(entity.leadScore),
        leadScoreScale: numberOrNull(entity.leadScoreScale),
        timezone: stringOrNull(entity.timezone),
        doNotContact: entity.doNotContact === true,
        disqualifiedReason: stringOrNull(entity.disqualifiedReason),
        nextStep: stringOrNull(entity.nextStep),
        followUpDateTime: stringOrNull(entity.followUpDateTime),
        qualificationCallNotes: stringOrNull(entity.qualificationCallNotes),
    };
}

const STRUCTURED_NOTE_REGEX = /^\[(.+?) \| (.+?)\]\n([\s\S]+)$/;

// ── Helpers ─────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
    NEW: { label: "New", color: "text-info", bg: "bg-info/10 border-info" },
    CONTACTED: { label: "Contacted", color: "text-info", bg: "bg-info/10 border-info" },
    QUALIFIED: { label: "Qualified", color: "text-primary", bg: "bg-primary border-primary" },
    PROPOSAL: { label: "Proposal", color: "text-warning", bg: "bg-warning/10 border-warning" },
    NEGOTIATION: { label: "Negotiation", color: "text-warning", bg: "bg-warning/10 border-warning" },
    WON: { label: "Won", color: "text-success", bg: "bg-success/10 border-success" },
    LOST: { label: "Lost", color: "text-destructive", bg: "bg-destructive/10 border-destructive" },
};

const MANUAL_STAGE_OPTIONS = [
    { value: "NEW", label: "New" },
    { value: "CONTACTED", label: "Contacted" },
    { value: "QUALIFIED", label: "Qualified" },
    { value: "PROPOSAL", label: "Proposal" },
    { value: "NEGOTIATION", label: "Negotiation" },
    { value: "WON", label: "Won" },
    { value: "LOST", label: "Lost" },
] as const;

const TEMP_CONFIG: Record<string, { label: string; icon: React.ElementType; color: string; bg: string }> = {
    COLD: { label: "Cold", icon: Snowflake, color: "text-info", bg: "bg-info" },
    WARM: { label: "Warm", icon: Flame, color: "text-warning", bg: "bg-warning" },
    HOT: { label: "Hot", icon: Zap, color: "text-destructive", bg: "bg-destructive" },
};

const formatCurrency = (val: number | string | null | undefined) => {
    if (!val) return "$0";
    const n = typeof val === "string" ? parseFloat(val) : val;
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n);
};

const formatDate = (d: string | null | undefined) => {
    if (!d) return "—";
    try { return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }); }
    catch { return "—"; }
};

const formatDateTime = (d: string | Date | null | undefined) => {
    if (!d) return "—";
    try {
        return new Date(d).toLocaleString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
        });
    } catch {
        return "—";
    }
};

const timeAgo = (d: string | null | undefined) => {
    if (!d) return "—";
    try {
        const diff = Date.now() - new Date(d).getTime();
        const mins = Math.floor(diff / 60000);
        if (mins < 60) return `${mins}m ago`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs}h ago`;
        const days = Math.floor(hrs / 24);
        if (days < 30) return `${days}d ago`;
        return formatDate(d);
    } catch { return "—"; }
};

const getInitials = (first: string, last: string) =>
    `${(first || "")[0] || ""}${(last || "")[0] || ""}`.toUpperCase() || "LD";

const dedupeById = <T extends { id: string }>(items: T[]) => {
    const seen = new Map<string, T>();
    for (const item of items) {
        seen.set(item.id, item);
    }
    return Array.from(seen.values());
};

const sortByNewest = <T extends Record<string, any>>(items: T[], ...fields: string[]) =>
    [...items].sort((a, b) => {
        const aTime = fields.map((field) => a?.[field]).find(Boolean);
        const bTime = fields.map((field) => b?.[field]).find(Boolean);
        return new Date(bTime || 0).getTime() - new Date(aTime || 0).getTime();
    });

const getStoredUserName = () => {
    if (typeof window === "undefined") return "ZODO Team";
    try {
        const storedUser = JSON.parse(window.localStorage.getItem("user") || "{}");
        const firstName = String(storedUser?.firstName || storedUser?.user?.firstName || "").trim();
        const lastName = String(storedUser?.lastName || storedUser?.user?.lastName || "").trim();
        const fullName = `${firstName} ${lastName}`.trim();
        return fullName || "ZODO Team";
    } catch {
        return "ZODO Team";
    }
};

const parseLeadNotes = (
    rawNotes: string | null | undefined,
    fallbackAuthor: string,
    fallbackDate: string,
): NoteEntry[] => {
    const normalizedNotes = String(rawNotes || "").trim();
    if (!normalizedNotes) return [];

    const blocks = normalizedNotes.split(/\n{2,}(?=\[[^\n]+\s\|\s[^\n]+\]\n)/);

    return blocks
        .map((block, index) => {
            const trimmedBlock = block.trim();
            const match = trimmedBlock.match(STRUCTURED_NOTE_REGEX);

            if (match) {
                return {
                    id: index + 1,
                    date: match[1].trim(),
                    author: match[2].trim(),
                    content: match[3].trim(),
                };
            }

            return {
                id: index + 1,
                date: fallbackDate,
                author: fallbackAuthor,
                content: trimmedBlock,
            };
        })
        .filter((entry) => entry.content);
};

const serializeLeadNotes = (entries: NoteEntry[]) =>
    entries
        .map((entry) => `[${entry.date} | ${entry.author}]\n${entry.content.trim()}`)
        .join("\n\n");

// ── Pipeline Progress ───────────────────────────────────────────────────

const PIPELINE_STAGES = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "NEGOTIATION"];

const PipelineProgress = ({ currentStatus }: { currentStatus: string }) => {
    const idx = PIPELINE_STAGES.indexOf(currentStatus);
    const isTerminal = currentStatus === "WON" || currentStatus === "LOST";

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                {PIPELINE_STAGES.map((stage, i) => {
                    const active = !isTerminal && i <= idx;
                    const cfg = STATUS_CONFIG[stage];
                    return (
                        <div key={stage} className="flex items-center flex-1">
                            <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold transition-all ${active ? "bg-primary text-primary-foreground shadow-sm" : "bg-sunken text-muted-foreground"
                                }`}>
                                {i + 1}
                            </div>
                            {i < PIPELINE_STAGES.length - 1 && (
                                <div className={`flex-1 h-0.5 mx-1 ${active && i < idx ? "bg-primary" : "bg-border"}`} />
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="flex justify-between px-0.5">
                {PIPELINE_STAGES.map(s => (
                    <span key={s} className="text-[9px] text-muted-foreground text-center" style={{ width: "20%" }}>
                        {STATUS_CONFIG[s]?.label}
                    </span>
                ))}
            </div>
        </div>
    );
};

// ── Convert Dialog ──────────────────────────────────────────────────────

interface ConvertDialogProps {
    open: boolean;
    onClose: () => void;
    lead: LeadData;
    onSuccess: (result: { clientId: string; dealId?: string }) => void;
}

const ConvertLeadDialog = ({ open, onClose, lead, onSuccess }: ConvertDialogProps) => {
    const [clientType, setClientType] = useState<"INDIVIDUAL" | "COMPANY">(lead.companyName ? "COMPANY" : "INDIVIDUAL");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const { toast } = useToast();

    const handleConvert = async () => {
        if (!canPerformAction("leads", "convert")) {
            setError("You no longer have permission to convert leads.");
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const data = await convertLead(lead.id, { clientType });
            toast({
                title: "🎉 Lead Converted!",
                description: `${lead.firstName} ${lead.lastName} is now linked to an account, contact, and deal.`,
            });
            onSuccess(data);
        } catch (err: any) {
            const msg = err?.response?.data?.message || "Conversion failed. Please try again.";
            setError(msg);
            toast({ title: "Conversion Failed", description: msg, variant: "destructive" });
        } finally {
            setLoading(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className="sm:max-w-[480px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <ArrowRightLeft className="h-5 w-5 text-primary" />
                        {lead.convertedToDealId ? "Complete Lead Conversion" : "Convert Lead to Deal"}
                    </DialogTitle>
                    <DialogDescription>
                        This will create or link an account, contact, and deal for <strong>{lead.firstName} {lead.lastName}</strong>
                        {lead.companyName && <> at <strong>{lead.companyName}</strong></>}.
                        The lead will be marked as <strong>Won</strong>.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-6 py-2">
                    {/* Client Type */}
                    <div className="space-y-3">
                        <Label className="text-sm font-semibold text-foreground">Client Type</Label>
                        <div className="grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => setClientType("INDIVIDUAL")}
                                className={`p-4 rounded-lg border-2 text-center transition-all ${clientType === "INDIVIDUAL"
                                    ? "border-primary bg-primary/5 shadow-sm"
                                    : "border-border hover:border-border"
                                    }`}
                            >
                                <User className={`h-6 w-6 mx-auto mb-2 ${clientType === "INDIVIDUAL" ? "text-primary" : "text-muted-foreground"}`} />
                                <p className={`text-sm font-medium ${clientType === "INDIVIDUAL" ? "text-primary" : "text-body-text"}`}>Individual</p>
                                <p className="text-xs text-muted-foreground mt-1">Person / Freelancer</p>
                            </button>
                            <button
                                type="button"
                                onClick={() => setClientType("COMPANY")}
                                className={`p-4 rounded-lg border-2 text-center transition-all ${clientType === "COMPANY"
                                    ? "border-primary bg-primary/5 shadow-sm"
                                    : "border-border hover:border-border"
                                    }`}
                            >
                                <Building2 className={`h-6 w-6 mx-auto mb-2 ${clientType === "COMPANY" ? "text-primary" : "text-muted-foreground"}`} />
                                <p className={`text-sm font-medium ${clientType === "COMPANY" ? "text-primary" : "text-body-text"}`}>Company</p>
                                <p className="text-xs text-muted-foreground mt-1">Business / Organization</p>
                            </button>
                        </div>
                    </div>

                    {/* Preview */}
                    <div className="p-4 rounded-lg border bg-subtle/50 space-y-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">What will be created</p>
                        <div className="space-y-1.5">
                            <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className="h-4 w-4 text-success" />
                                <span>Create or link a <strong>{clientType === "COMPANY" ? "Company" : "Individual"}</strong> account</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className="h-4 w-4 text-success" />
                                <span>Create or link contact: <strong>{lead.firstName} {lead.lastName}</strong></span>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className="h-4 w-4 text-success" />
                                <span>Sales deal linked to this lead</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className="h-4 w-4 text-success" />
                                <span>Lead marked as <strong>Won</strong></span>
                            </div>
                        </div>
                    </div>

                    {error && (
                        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-sm text-destructive">{error}</div>
                    )}
                </div>

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
                    <Button
                        onClick={handleConvert}
                        disabled={loading}
                        className="bg-success hover:bg-success text-success-foreground gap-2"
                    >
                        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
                        {loading ? "Converting..." : lead.convertedToDealId ? "Complete Conversion" : "Convert to Deal"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

// ── Main Page ───────────────────────────────────────────────────────────

const LeadDetailPage = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();
    const { toast } = useToast();
    const { isMobile } = useIsMobile();
    const canUpdateLeads = useCanPerformAction("leads", "update");
    const canCreateLeads = useCanPerformAction("leads", "create");
    const canConvertLeads = useCanPerformAction("leads", "convert");
    const canViewDeals = useCanPerformAction("projects", "view") && canAccessFeature("projects");
    const canViewClients = useCanPerformAction("clients", "view") && canAccessFeature("clients");
    const canViewMeetings = useCanPerformAction("meetings", "view") && canAccessFeature("calendar");
    const canViewTasks = useCanPerformAction("tasks", "view") && canAccessFeature("tasks");
    const canViewSalesAssistant = useCanPerformAction("sales_assistant", "view") && canAccessFeature("aiAssistant");
    const canViewLeadScoring = useCanPerformAction("lead_scoring", "view") && canAccessFeature("aiAssistant");
    // Shell top bar "Add Lead" on a lead's page opens the create form on the leads list.
    useEffect(() => {
        const onCreate = () => {
            if (!canCreateLeads) {
                toast({ title: "Access denied", description: "You do not have permission to create leads.", variant: "destructive" });
                return;
            }
            navigate("/leads?create=1");
        };
        window.addEventListener("zodo:leads-create", onCreate);
        return () => window.removeEventListener("zodo:leads-create", onCreate);
    }, [canCreateLeads, navigate, toast]);

    const [lead, setLead] = useState<LeadData | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState("overview");
    const [showConvertDialog, setShowConvertDialog] = useState(false);
    const infoSectionRef = useRef<HTMLDivElement | null>(null);
    const notesSectionRef = useRef<HTMLDivElement | null>(null);
    const activitySectionRef = useRef<HTMLDivElement | null>(null);

    // Notes state
    const [notes, setNotes] = useState<NoteEntry[]>([]);
    const [newNote, setNewNote] = useState("");
    const [isSavingNote, setIsSavingNote] = useState(false);

    const [documents, setDocuments] = useState<any[]>([]);
    const [loadingDocs, setLoadingDocs] = useState(false);
    const [relatedProjects, setRelatedProjects] = useState<any[]>([]);
    const [loadingProjects, setLoadingProjects] = useState(false);
    const [relatedTasks, setRelatedTasks] = useState<any[]>([]);
    const [loadingTasks, setLoadingTasks] = useState(false);
    const [quotes, setQuotes] = useState<any[]>([]);
    const [loadingQuotes, setLoadingQuotes] = useState(false);
    const [emails, setEmails] = useState<any[]>([]);
    const [loadingEmails, setLoadingEmails] = useState(false);
    const [showComposeEmail, setShowComposeEmail] = useState(false);
    const [isUpdatingStage, setIsUpdatingStage] = useState(false);
    const [isQualifying, setIsQualifying] = useState(false);
    // Related lists that failed to load (shown as an error with retry, not as "No …").
    const [relatedErrors, setRelatedErrors] = useState<Record<"docs" | "projects" | "tasks" | "quotes" | "emails", boolean>>({ docs: false, projects: false, tasks: false, quotes: false, emails: false });
    const setRelatedError = useCallback((key: "docs" | "projects" | "tasks" | "quotes" | "emails", failed: boolean) => {
        setRelatedErrors((current) => (current[key] === failed ? current : { ...current, [key]: failed }));
    }, []);
    // "View all" expands a related card on this page instead of opening the global list.
    const [expandedLists, setExpandedLists] = useState<Record<string, boolean>>({});
    const toggleExpanded = (key: string) => setExpandedLists((current) => ({ ...current, [key]: !current[key] }));

    const navigationState = (location.state as LeadDetailNavigationState | null) ?? null;
    const persistedNavigationState = id ? readLeadDetailNavigationState(id) : null;
    const effectiveNavigationState = navigationState?.from ? navigationState : persistedNavigationState;
    const sourcePath = typeof effectiveNavigationState?.from === "string" ? effectiveNavigationState.from : "";
    const backLabel = effectiveNavigationState?.fromLabel || (sourcePath.startsWith("/leads/pipeline") ? "Pipeline" : "Leads");

    useEffect(() => {
        if (id && navigationState?.from) {
            saveLeadDetailNavigationState(id, navigationState);
        }
    }, [id, navigationState]);

    const handleBackNavigation = useCallback(() => {
        const currentPath = `${location.pathname}${location.search}${location.hash}`;

        if (sourcePath && sourcePath !== currentPath) {
            navigate(sourcePath);
            return;
        }

        if (typeof window !== "undefined" && window.history.length > 1) {
            navigate(-1);
            return;
        }

        navigate("/leads");
    }, [location.hash, location.pathname, location.search, navigate, sourcePath]);

    const applyLeadState = useCallback((data: LeadData) => {
        setLead(data);

        const fallbackAuthor = data.createdBy
            ? `${data.createdBy.user.firstName} ${data.createdBy.user.lastName}`.trim() || "ZODO Team"
            : "ZODO Team";
        const fallbackDate = formatDateTime(data.updatedAt || data.createdAt);

        setNotes(parseLeadNotes(data.notes, fallbackAuthor, fallbackDate));
    }, []);

    const fetchLead = useCallback(async () => {
        try {
            setIsLoading(true);
            setLoadError(null);
            setLead(null);
            if (!id) {
                setLoadError("This lead is unavailable. Return to Leads and choose another record.");
                return;
            }
            const data = await getLeadById(id);
            applyLeadState(leadResponseToData(data));
        } catch (err: any) {
            const status = Number(err?.response?.status || 0);
            const message = status === 403 || status === 404
                ? "This lead is unavailable. It may have been removed or you may not have access."
                : "Lead details could not be loaded. Please try again.";
            setLoadError(message);
            toast({ title: "Lead unavailable", description: message, variant: "destructive" });
            if (status !== 403 && status !== 404) console.error("Failed to fetch lead:", err);
        } finally {
            setIsLoading(false);
        }
    }, [applyLeadState, id, toast]);

    useEffect(() => { fetchLead(); }, [fetchLead]);

    const fetchDocuments = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingDocs(true);
            const data = await getFiles({ leadId: id, limit: 100 });
            setDocuments(Array.isArray(data) ? data : []);
            setRelatedError("docs", false);
        } catch {
            console.error("Failed to fetch lead documents");
            setRelatedError("docs", true);
        } finally {
            setLoadingDocs(false);
        }
    }, [id, lead?.id, setRelatedError]);

    useEffect(() => { fetchDocuments(); }, [fetchDocuments]);

    const fetchProjects = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingProjects(true);
            const data = await getProjects({ leadId: id, limit: 100 });
            setRelatedProjects(sortByNewest(Array.isArray(data) ? data : [], "updatedAt", "createdAt"));
            setRelatedError("projects", false);
        } catch {
            console.error("Failed to fetch lead projects");
            setRelatedError("projects", true);
        } finally {
            setLoadingProjects(false);
        }
    }, [id, lead?.id, setRelatedError]);

    useEffect(() => { fetchProjects(); }, [fetchProjects]);

    const fetchTasks = useCallback(async () => {
        if (!relatedProjects.length) {
            setRelatedTasks([]);
            setLoadingTasks(false);
            return;
        }

        try {
            setLoadingTasks(true);
            const taskLists = await Promise.all(
                relatedProjects
                    .map((project) => project?.id)
                    .filter(Boolean)
                    .map((projectId) => getTasks({ projectId, limit: 100 }) as Promise<any[]>),
            );
            const merged = dedupeById(taskLists.flat());
            setRelatedTasks(
                [...merged].sort((a, b) => {
                    const aTime = a?.dueDate || a?.updatedAt || a?.createdAt;
                    const bTime = b?.dueDate || b?.updatedAt || b?.createdAt;
                    return new Date(aTime || 0).getTime() - new Date(bTime || 0).getTime();
                }),
            );
            setRelatedError("tasks", false);
        } catch {
            console.error("Failed to fetch lead tasks");
            setRelatedError("tasks", true);
        } finally {
            setLoadingTasks(false);
        }
    }, [relatedProjects, setRelatedError]);

    useEffect(() => { fetchTasks(); }, [fetchTasks]);

    const fetchQuotes = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingQuotes(true);
            const data = await getQuotes({ leadId: id, limit: 100 });
            setQuotes(sortByNewest(Array.isArray(data?.data) ? data.data : [], "updatedAt", "createdAt"));
            setRelatedError("quotes", false);
        } catch {
            console.error("Failed to fetch lead quotes");
            setRelatedError("quotes", true);
        } finally {
            setLoadingQuotes(false);
        }
    }, [id, lead?.id, setRelatedError]);

    useEffect(() => { fetchQuotes(); }, [fetchQuotes]);

    const fetchEmails = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingEmails(true);
            const data = await getEmails({ leadId: id, limit: 50 });
            setEmails(sortByNewest(Array.isArray(data) ? data : [], "sentAt", "receivedAt", "createdAt"));
            setRelatedError("emails", false);
        } catch {
            console.error("Failed to fetch lead emails");
            setRelatedError("emails", true);
        } finally {
            setLoadingEmails(false);
        }
    }, [id, lead?.id, setRelatedError]);

    useEffect(() => { fetchEmails(); }, [fetchEmails]);

    const scrollToSection = useCallback((section: "overview" | "notes" | "activity") => {
        setActiveTab(section);
        const targetMap = {
            overview: infoSectionRef,
            notes: notesSectionRef,
            activity: activitySectionRef,
        } as const;
        targetMap[section].current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, []);

    const handleAddNote = async () => {
        if (!id || !lead || !newNote.trim() || isSavingNote || !canPerformAction("leads", "update")) return;

        const noteEntry: NoteEntry = {
            id: Date.now(),
            content: newNote.trim(),
            date: formatDateTime(new Date()),
            author: getStoredUserName(),
        };
        const nextNotes = [noteEntry, ...notes];

        try {
            setIsSavingNote(true);
            const updatedLead = await updateLead(id, {
                notes: serializeLeadNotes(nextNotes),
            });
            applyLeadState(leadResponseToData(updatedLead));
            setNewNote("");
            toast({ title: "Note saved" });
        } catch (err) {
            toast({
                title: "Error",
                description: "Failed to save note.",
                variant: "destructive",
            });
            console.error("Failed to save lead note:", err);
        } finally {
            setIsSavingNote(false);
        }
    };

    const handleConvertSuccess = (result: { clientId: string; dealId?: string }) => {
        setShowConvertDialog(false);
        if (result.dealId && canViewDeals) {
            navigate(`/deals?dealId=${encodeURIComponent(result.dealId)}`);
        } else if (result.clientId && canViewClients) {
            navigate(`/client-list/${encodeURIComponent(result.clientId)}`);
        } else {
            void fetchLead();
        }
    };

    const handleQualifyLead = async () => {
        if (!id || !lead || isQualifying || !canPerformAction("leads", "update")) return;
        setIsQualifying(true);
        try {
            const updatedLead = await updateLeadStatus(id, "QUALIFIED");
            applyLeadState(leadResponseToData(updatedLead));
            await fetchProjects();
            toast({ title: "Lead qualified", description: "A qualification deal and schedule-demo task will be prepared automatically." });
        } catch (error: any) {
            toast({
                title: "Could not qualify lead",
                description: error?.response?.data?.message || "Please try again.",
                variant: "destructive",
            });
        } finally {
            setIsQualifying(false);
        }
    };

    const handleManualStageChange = async (nextStatus: string) => {
        if (!id || !lead || nextStatus === lead.status || isUpdatingStage || !canPerformAction("leads", "update")) return;
        const selectedStage = MANUAL_STAGE_OPTIONS.find((option) => option.value === nextStatus);
        if (!selectedStage) return;

        try {
            setIsUpdatingStage(true);
            const updatedLead = await updateLeadStatus(id, selectedStage.value);
            applyLeadState(leadResponseToData(updatedLead));
            await fetchProjects();
            const nextLabel = STATUS_CONFIG[nextStatus]?.label || nextStatus;
            toast({
                title: "Lead stage updated",
                description: `${fullName} moved to ${nextLabel}.`,
            });
        } catch (error: any) {
            toast({
                title: "Could not update stage",
                description: error?.response?.data?.message || "Please try again.",
                variant: "destructive",
            });
        } finally {
            setIsUpdatingStage(false);
        }
    };

    // ── Loading / Error ───────────────────────────────────────────────────

    if (isLoading) {
        return (
            <TplPage root="lp-page lead-detail-page">
                <TplLoading rows={6} />
            </TplPage>
        );
    }

    if (loadError || !lead) {
        return (
            <TplPage root="lp-page lead-detail-page">
                <div>
                    <button type="button" className="btn sm ghost" onClick={handleBackNavigation}>
                        <TplIcon name="arrowLeft" size={15} /> Back to {backLabel}
                    </button>
                </div>
                <Card d={80}>
                    <Empty
                        icon="info"
                        title="Lead unavailable"
                        body={loadError || "This lead could not be found."}
                        action={
                            <button type="button" className="btn sm accent" onClick={() => navigate("/leads")}>
                                View leads
                            </button>
                        }
                    />
                </Card>
            </TplPage>
        );
    }

    const fullName = `${lead.firstName} ${lead.lastName}`;
    const statusCfg = STATUS_CONFIG[lead.status] || STATUS_CONFIG.NEW;
    const tempCfg = TEMP_CONFIG[lead.temperature] || TEMP_CONFIG.WARM;
    const { hasDeal, isConverted, needsReview } = leadConversionState(lead);
    const canConvert = canConvertLeads && !lead.converted && lead.status !== "WON" && lead.status !== "LOST";
    const ownerName = lead.assignedTo
        ? `${lead.assignedTo.user.firstName} ${lead.assignedTo.user.lastName}`
        : "Unassigned";
    const creatorName = lead.createdBy
        ? `${lead.createdBy.user.firstName} ${lead.createdBy.user.lastName}`.trim() || "ZODO Team"
        : "ZODO Team";
    const sourcingOwnerName = lead.leadOwnerType === "COMPANY" ? "Company"
        : lead.leadOwnerType === "EMPLOYEE" && lead.leadOwnerEmployee
            ? `${lead.leadOwnerEmployee.user.firstName} ${lead.leadOwnerEmployee.user.lastName}`.trim()
            : "Unclassified";
    const leadOwnerLabel = lead.leadOwnerType === "COMPANY" ? "Company (house lead)" : sourcingOwnerName;
    const leadOwnerNote = lead.leadOwnerType === "COMPANY" ? "company lead"
        : lead.leadOwnerType === "EMPLOYEE" ? `sourced by ${sourcingOwnerName}` : "owner not set";
    const websiteRaw = lead.website?.trim() || "";
    const websiteHref = websiteRaw ? (/^https?:\/\//i.test(websiteRaw) ? websiteRaw : `https://${websiteRaw}`) : undefined;
    const websiteLabel = websiteRaw.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "") || null;
    const leadAge = Math.floor((Date.now() - new Date(lead.createdAt).getTime()) / 86400000);
    const companyAddress = [lead.location, lead.city, lead.state, lead.zipCode].filter(Boolean).join(", ");
    const openRelatedTasks = relatedTasks.filter((task) => !["DONE", "COMPLETED"].includes(String(task.status || "").toUpperCase())).length;
    const stageIndex = PIPELINE_STAGES.indexOf(lead.status);
    const tempTone = lead.temperature === "HOT" ? "red" : lead.temperature === "COLD" ? "blue" : "amber";
    const subLine = [
        lead.companyName,
        ownerName !== "Unassigned" ? `Assigned to ${ownerName}` : null,
        `Created by ${creatorName} · ${formatDate(lead.createdAt)}`,
    ].filter(Boolean).join(" · ");

    const kvItems = (rows: Array<{ l: string; v?: string | null; href?: string; wide?: boolean }>) =>
        rows.filter((r) => r.v).map((r) => (
            <div key={r.l} className={r.wide ? "wide" : undefined}>
                <dt>{r.l}</dt>
                <dd>
                    {r.href ? (
                        <a href={r.href} className="lp-link" target={r.href.startsWith("http") ? "_blank" : undefined} rel={r.href.startsWith("http") ? "noreferrer" : undefined}>
                            {r.v}
                        </a>
                    ) : r.v}
                </dd>
            </div>
        ));
    const listState = (loadingFlag: boolean, count: number, icon: string, emptyText: string, failed = false, retry?: () => void) =>
        loadingFlag ? <TplLoading rows={2} />
            : failed && count === 0 ? <TplError title="Couldn't load this list." body="Check your connection and try again." onRetry={retry} />
            : count === 0 ? <Empty icon={icon} title={emptyText} /> : null;
    const scrollToCard = (cardId: string) => {
        document.getElementById(cardId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const editLeadState = { editLeadId: lead.id, returnTo: `/leads/${lead.id}` };

    // ── Render ────────────────────────────────────────────────────────────

    return (
        <TplPage root="lp-page lead-detail-page">
            <div>
                <button type="button" className="btn sm ghost" onClick={handleBackNavigation}>
                    <TplIcon name="arrowLeft" size={15} /> Back to {backLabel}
                </button>
            </div>

            <PageHead title={fullName} eyebrow={backLabel === "Pipeline" ? "Lead · Pipeline" : "Lead"} sub={subLine}>
                <TSelect
                    value={lead.status}
                    label="Change stage"
                    align="end"
                    onChange={(value: string) => canUpdateLeads && !isUpdatingStage && value !== lead.status && handleManualStageChange(value)}
                    options={(MANUAL_STAGE_OPTIONS.some((s) => s.value === lead.status) ? [...MANUAL_STAGE_OPTIONS] : [{ value: lead.status, label: statusCfg.label }, ...MANUAL_STAGE_OPTIONS]).map((s) => ({ value: s.value, label: s.label, icon: "tag" }))}
                />
                {canViewSalesAssistant ? (
                    <button type="button" className="btn outline" onClick={() => navigate(`/ai/sales-assistant?leadId=${lead.id}`)}>
                        <TplIcon name="sparkle" size={17} /> Ask AI
                    </button>
                ) : null}
                {canViewLeadScoring ? (
                    <button type="button" className="btn outline" onClick={() => navigate(`/ai/lead-scoring?leadId=${lead.id}`)}>
                        <TplIcon name="target" size={17} /> Score lead
                    </button>
                ) : null}
                {lead.phone ? (
                    <a href={`tel:${lead.phone}`} className="btn outline">
                        <TplIcon name="phone" size={17} /> Call
                    </a>
                ) : null}
                {lead.email ? (
                    <button type="button" className="btn outline" onClick={() => setShowComposeEmail(true)}>
                        <TplIcon name="mail" size={17} /> Email
                    </button>
                ) : null}
                <WhatsAppActionButton contactName={fullName} phoneNumber={leadMessagingNumber(lead)} leadId={lead.id} className="h-auto px-3 py-2" />
                <Menu
                    label="More lead actions"
                    items={[
                        canViewTasks ? { label: "Tasks", icon: "checkCircle", run: () => scrollToCard("lead-deal-tasks") } : null,
                        canViewMeetings ? { label: "Meetings", icon: "calendar", run: () => scrollToCard("lead-meetings") } : null,
                        canUpdateLeads ? { label: "Edit lead", icon: "edit", run: () => navigate("/leads", { state: editLeadState }) } : null,
                        hasDeal && canViewDeals && lead.convertedToDealId ? { label: "View deal", icon: "external", run: () => navigate(`/deals?dealId=${lead.convertedToDealId}`) } : null,
                    ].filter(Boolean)}
                />
                {canUpdateLeads && lead.status !== "QUALIFIED" && lead.status !== "WON" && lead.status !== "LOST" ? (
                    <button type="button" className="btn soft" onClick={handleQualifyLead} disabled={isQualifying} aria-busy={isQualifying || undefined}>
                        <TplIcon name={isQualifying ? "refresh" : "trend"} size={17} className={isQualifying ? "spin" : undefined} /> {isQualifying ? "Qualifying…" : "Qualify lead"}
                    </button>
                ) : null}
                {canConvert ? (
                    <button type="button" className="btn accent" onClick={() => setShowConvertDialog(true)}>
                        <TplIcon name="arrowRight" size={17} /> {hasDeal ? "Complete conversion" : "Convert"}
                    </button>
                ) : null}
            </PageHead>

            {canConvert ? (
                <TplNotice
                    tone="accent"
                    action={
                        <button type="button" className="btn sm accent" onClick={() => setShowConvertDialog(true)}>
                            {hasDeal ? "Complete conversion" : "Convert to deal"}
                        </button>
                    }
                >
                    Ready to convert? {hasDeal ? "Complete the lead conversion using its linked account, contact, and deal." : "Turn this lead into an account, contact, and sales deal."}
                </TplNotice>
            ) : null}
            {isConverted ? (
                <TplNotice
                    tone="accent"
                    action={
                        <span className="lp-acts">
                            {canViewClients && lead.convertedToClientId ? (
                                <Link to={`/client-list/${lead.convertedToClientId}`} className="btn sm outline">
                                    <TplIcon name="external" size={14} /> Account
                                </Link>
                            ) : null}
                            {canViewDeals && lead.convertedToDealId ? (
                                <Link to={`/deals?dealId=${lead.convertedToDealId}`} className="btn sm outline">
                                    <TplIcon name="external" size={14} /> Deal
                                </Link>
                            ) : null}
                        </span>
                    }
                >
                    Lead converted — account, contact, and deal linked on {formatDate(lead.convertedAt)}.
                </TplNotice>
            ) : null}
            {needsReview ? <TplNotice>This lead was marked converted, but its deal link is missing. Review the conversion before continuing.</TplNotice> : null}

            <KpiRow
                cards={[
                    { id: "value", label: "Deal value", icon: "dollar", value: Number(lead.potentialValue) || 0, fmt: (n) => formatCurrency(n), note: "potential value", color: "var(--accent)" },
                    { id: "temp", label: "Temperature", icon: "bolt", value: 0, display: tempCfg.label, note: `score ${formatLeadScore(lead.leadScore, lead.leadScoreScale)}`, color: `var(--${tempTone})` },
                    { id: "source", label: "Lead source", icon: "globe", value: 0, display: lead.leadSource?.name || "Direct", note: leadOwnerNote, color: "var(--teal)" },
                    { id: "age", label: "Lead age", icon: "clock", value: leadAge, fmt: (n) => `${n} day${n !== 1 ? "s" : ""}`, note: `since ${formatDate(lead.createdAt)}`, color: "var(--amber)" },
                ]}
            />

            {isMobile ? (
                <Segmented
                    size="sm"
                    label="Lead sections"
                    value={activeTab}
                    onChange={(value: string) => scrollToSection(value as "overview" | "notes" | "activity")}
                    items={[
                        { value: "overview", label: "Info" },
                        { value: "notes", label: "Notes" },
                        { value: "activity", label: "Activity" },
                    ]}
                />
            ) : null}

            <div className="lp-detail">
                <div className="lp-stack">
                    <Card d={160}>
                        <div className="dr-value">
                            <strong>{formatCurrency(lead.potentialValue)}</strong>
                            <span className="lp-chips" style={{ margin: 0 }}>
                                <Chip tone={toneOfStatus(lead.status)} dot>{statusCfg.label}</Chip>
                                <Chip tone={tempTone}>{tempCfg.label}</Chip>
                                {isConverted ? <Chip tone="green">Converted</Chip> : null}
                            </span>
                        </div>
                        {!isConverted && lead.status !== "LOST" ? (
                            <div className="stepper" role="group" aria-label="Move to stage">
                                {PIPELINE_STAGES.map((stage, i) => (
                                    <button
                                        key={stage}
                                        type="button"
                                        className={cn("step", lead.status !== "WON" && stageIndex >= 0 && i <= stageIndex && "done", lead.status === "WON" && "done", stage === lead.status && "cur")}
                                        style={{ "--i": i } as React.CSSProperties}
                                        disabled={!canUpdateLeads || isUpdatingStage}
                                        onClick={() => stage !== lead.status && handleManualStageChange(stage)}
                                    >
                                        <i />
                                        <span>{STATUS_CONFIG[stage]?.label}</span>
                                    </button>
                                ))}
                            </div>
                        ) : null}
                        <dl className="dr-grid" ref={infoSectionRef as unknown as React.RefObject<HTMLDListElement>}>
                            {kvItems([
                                { l: "Email", v: lead.email, href: lead.email ? `mailto:${lead.email}` : undefined, wide: true },
                                { l: "Phone", v: lead.phone, href: lead.phone ? `tel:${lead.phone}` : undefined },
                                { l: "Secondary phone", v: lead.secondaryPhone },
                                { l: "Company", v: lead.companyName },
                                { l: "Job title", v: lead.jobTitle },
                                { l: "Location", v: lead.location },
                                { l: "Website", v: websiteLabel, href: websiteHref, wide: true },
                                { l: "Preferred contact", v: lead.preferredContactMethod },
                                { l: "Best time", v: lead.bestTimeToContact },
                                { l: "Champion / influencer", v: lead.spouseCoOwnerName },
                                { l: "Assigned to", v: ownerName },
                                { l: "Lead owner", v: leadOwnerLabel },
                                { l: "Created by", v: creatorName },
                            ])}
                        </dl>
                        {lead.tags && lead.tags.length > 0 ? (
                            <div className="lp-chips" style={{ margin: 0 }}>
                                {lead.tags.map((tag) => (
                                    <Chip key={tag.id} tone="accent">
                                        <TplIcon name="tag" size={11} /> {tag.name}
                                    </Chip>
                                ))}
                            </div>
                        ) : null}
                    </Card>

                    <Card d={220}>
                        <CardHead title="Automation links" sub="New leads prepare the account, lead contact, and first follow-up. A deal is created only after qualification.">
                            <Chip tone="green">Sales flow</Chip>
                        </CardHead>
                        <ul className="lp-rows">
                            <li>
                                <div className="lp-row" style={{ "--kc": "var(--blue)" } as React.CSSProperties}>
                                    <span className="lp-ic"><TplIcon name="building" size={16} /></span>
                                    <span>
                                        <small>Organization</small>
                                        <strong>{lead.convertedToClient?.clientName || lead.companyName || "Preparing account"}</strong>
                                    </span>
                                    {lead.convertedToClientId && canViewClients ? (
                                        <Link to={`/client-list/${lead.convertedToClientId}`} className="btn sm ghost">Open</Link>
                                    ) : null}
                                </div>
                            </li>
                            <li>
                                <div className="lp-row" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
                                    <span className="lp-ic"><TplIcon name="user" size={16} /></span>
                                    <span>
                                        <small>Lead contact</small>
                                        <strong>{lead.convertedToContact?.contactName || fullName || "Preparing contact"}</strong>
                                        <small>{lead.convertedToContact?.email || lead.email || "Linked to the organization"}</small>
                                    </span>
                                </div>
                            </li>
                            <li>
                                <div className="lp-row" style={{ "--kc": "var(--green)" } as React.CSSProperties}>
                                    <span className="lp-ic"><TplIcon name="board" size={16} /></span>
                                    <span>
                                        <small>Deal</small>
                                        <strong>{lead.convertedToDeal?.name || (lead.status === "QUALIFIED" ? "Qualification deal ready" : "Not created yet")}</strong>
                                        {!lead.convertedToDealId ? <small>Created when qualified or converted.</small> : null}
                                    </span>
                                    {lead.convertedToDealId && canViewDeals ? (
                                        <Link to={`/deals?dealId=${lead.convertedToDealId}`} className="btn sm ghost">Open</Link>
                                    ) : null}
                                </div>
                            </li>
                        </ul>
                    </Card>
                </div>

                <div className="lp-cards">
                    <Card d={240}>
                        <CardHead title="Company & sales need" sub={lead.industry || "What they need and how big they are"} />
                        <dl className="lp-kv">
                            {kvItems([
                                { l: "Company address", v: companyAddress },
                                { l: "Industry", v: lead.industry },
                                { l: "Company size", v: lead.companySize },
                                { l: "Sales need", v: lead.productInterest },
                                { l: "Buying urgency", v: lead.urgencyLevel },
                                { l: "Current solution", v: lead.currentSolution },
                                { l: "Users / seats", v: lead.numberOfUsers != null ? String(lead.numberOfUsers) : undefined },
                                { l: "Preferred contact", v: lead.preferredContactMethod },
                            ])}
                        </dl>
                        {lead.useCase ? <div className="lp-quote"><small>Use case</small><p>{lead.useCase}</p></div> : null}
                        {lead.issueDescription ? <div className="lp-quote"><small>Pain points</small><p>{lead.issueDescription}</p></div> : null}
                    </Card>

                    <Card d={300}>
                        <CardHead title="Qualification & budget" sub="What has been confirmed so far" />
                        <div className="lp-chips">
                            {[{ k: lead.confirmedName, l: "Name" }, { k: lead.confirmedPhone, l: "Phone" }, { k: lead.confirmedEmail, l: "Email" }, { k: lead.confirmedAddress, l: "Address" }].map((item) => (
                                <Chip key={item.l} tone={item.k ? "green" : "muted"}>
                                    <TplIcon name={item.k ? "check" : "close"} size={11} /> {item.l}
                                </Chip>
                            ))}
                        </div>
                        <dl className="lp-kv">
                            {kvItems([
                                { l: "Budget range", v: lead.budgetRange },
                                { l: "Timeline", v: lead.workTimeline },
                                { l: "Decision maker?", v: lead.isDecisionMaker },
                                { l: "Subscription approved?", v: lead.financingNeeded },
                                { l: "Evaluating vendors?", v: lead.gettingOtherQuotes },
                                { l: "# Vendors", v: lead.numberOfOtherQuotes != null ? String(lead.numberOfOtherQuotes) : undefined },
                                { l: "Top priority", v: lead.topPriority },
                                { l: "Procurement review?", v: lead.isHOA },
                                { l: "Procurement notes", v: lead.hoaRestrictions },
                            ])}
                        </dl>
                    </Card>

                    <Card d={360}>
                        <CardHead title="Sales assessment" sub="Score, next step and follow-up" />
                        <dl className="lp-kv">
                            {kvItems([
                                { l: "Lead score", v: formatLeadScore(lead.leadScore, lead.leadScoreScale) },
                                { l: "Next step", v: lead.nextStep },
                                { l: "Follow-up", v: lead.followUpDateTime ? formatDate(lead.followUpDateTime) : undefined },
                            ])}
                        </dl>
                        {lead.disqualifiedReason ? <TplNotice tone="red">Disqualified: {lead.disqualifiedReason}</TplNotice> : null}
                        {lead.qualificationCallNotes ? <div className="lp-quote"><small>Qualification notes</small><p>{lead.qualificationCallNotes}</p></div> : null}
                    </Card>

                    <LeadAiCard
                        leadId={lead.id}
                        leadName={[lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.email || "this lead"}
                        hasEmail={Boolean(lead.email)}
                        timezone={lead.timezone ?? null}
                        doNotContact={lead.doNotContact === true}
                        canEdit={canUpdateLeads}
                        onSaved={(patch) => setLead((current) => (current ? { ...current, ...patch } : current))}
                    />

                    <LeadMessagesCard leadId={lead.id} canEdit={canUpdateLeads} />

                    <div id="lead-meetings" style={{ scrollMarginTop: 80 }}>
                        <LeadMeetingsCard leadId={lead.id} canEdit={canUpdateLeads} />
                    </div>

                    <Card d={420}>
                        <CardHead title="Related deals" sub={`${relatedProjects.length} linked`}>
                            {relatedProjects.length > 4 ? (
                                <button type="button" className="btn sm ghost" aria-expanded={Boolean(expandedLists.projects)} onClick={() => toggleExpanded("projects")}>{expandedLists.projects ? "Show fewer" : `View all ${relatedProjects.length}`}</button>
                            ) : (
                                <button type="button" className="btn sm ghost" onClick={() => navigate("/deals")}>Open Deals</button>
                            )}
                        </CardHead>
                        {listState(loadingProjects, relatedProjects.length, "board", "No deals linked to this lead yet", relatedErrors.projects, () => void fetchProjects()) ?? (
                            <ul className="lp-rows">
                                {(expandedLists.projects ? relatedProjects : relatedProjects.slice(0, 4)).map((project: any) => {
                                    const status = String(project.status || "PENDING").toUpperCase();
                                    const value = Number(project.contractValue || project.budget || 0);
                                    return (
                                        <li key={project.id}>
                                            <button type="button" className="lp-row" onClick={() => navigate(`/deals?dealId=${project.id}`)}>
                                                <span>
                                                    <strong>{project.name}</strong>
                                                    <small>{[project.projectNumber, value > 0 ? formatCurrency(value) : null, project._count?.projectTasks ? `${project._count.projectTasks} tasks` : null].filter(Boolean).join(" · ")}</small>
                                                </span>
                                                <Chip tone={status === "COMPLETED" ? "green" : status === "ON_HOLD" ? "amber" : status === "CANCELLED" ? "red" : "blue"}>{status.replace(/_/g, " ")}</Chip>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </Card>

                    <div id="lead-deal-tasks" style={{ scrollMarginTop: 80 }}>
                    <Card d={480}>
                        <CardHead title="Deal tasks" sub={`${relatedTasks.length} linked · ${openRelatedTasks} open`}>
                            {relatedTasks.length > 4 ? (
                                <button type="button" className="btn sm ghost" aria-expanded={Boolean(expandedLists.tasks)} onClick={() => toggleExpanded("tasks")}>{expandedLists.tasks ? "Show fewer" : `View all ${relatedTasks.length}`}</button>
                            ) : (
                                <button type="button" className="btn sm ghost" onClick={() => navigate("/tasks")}>Open Tasks</button>
                            )}
                        </CardHead>
                        {listState(loadingTasks, relatedTasks.length, "checkCircle", "No deal tasks linked to this lead yet", relatedErrors.tasks, () => void fetchTasks()) ?? (
                            <ul className="lp-rows">
                                {(expandedLists.tasks ? relatedTasks : relatedTasks.slice(0, 4)).map((task: any) => (
                                    <li key={task.id}>
                                        <div className="lp-row">
                                            <span>
                                                <strong>{task.title}</strong>
                                                <small>{[task.project?.name, task.dueDate ? `Due ${formatDate(task.dueDate)}` : null].filter(Boolean).join(" · ")}</small>
                                            </span>
                                            <Chip tone={String(task.status || "").toUpperCase() === "DONE" ? "green" : "blue"}>{String(task.status || "TODO").replace(/_/g, " ")}</Chip>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>

                    </div>

                    <Card d={540}>
                        <CardHead title="Quotes" sub={`${quotes.length} linked`}>
                            {quotes.length > 4 ? (
                                <button type="button" className="btn sm ghost" aria-expanded={Boolean(expandedLists.quotes)} onClick={() => toggleExpanded("quotes")}>{expandedLists.quotes ? "Show fewer" : `View all ${quotes.length}`}</button>
                            ) : (
                                <button type="button" className="btn sm ghost" onClick={() => navigate("/quotes")}>Open Quotes</button>
                            )}
                        </CardHead>
                        {listState(loadingQuotes, quotes.length, "file", "No quotes linked to this lead yet", relatedErrors.quotes, () => void fetchQuotes()) ?? (
                            <ul className="lp-rows">
                                {(expandedLists.quotes ? quotes : quotes.slice(0, 4)).map((quote: any) => (
                                    <li key={quote.id}>
                                        <button type="button" className="lp-row" onClick={() => navigate(`/proposals?quoteId=${encodeURIComponent(String(quote.id))}`)}>
                                            <span>
                                                <strong>{quote.quoteNumber}</strong>
                                                <small>{[formatCurrency(quote.total), quote.validUntil ? `Valid until ${formatDate(quote.validUntil)}` : null].filter(Boolean).join(" · ")}</small>
                                            </span>
                                            <Chip tone="accent">{String(quote.status || "DRAFT").replace(/_/g, " ")}</Chip>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>

                    <Card d={600}>
                        <CardHead title="Emails" sub={`${emails.length} linked`}>
                            <button type="button" className="btn sm ghost" onClick={() => navigate("/mail")}>Open Zodo Mail</button>
                        </CardHead>
                        {listState(loadingEmails, emails.length, "mail", "No mailbox emails linked to this lead yet", relatedErrors.emails, () => void fetchEmails()) ?? (
                            <ul className="lp-rows">
                                {emails.slice(0, 4).map((email: any) => (
                                    <li key={email.id}>
                                        <div className="lp-row">
                                            <span>
                                                <strong>{email.subject || "(No subject)"}</strong>
                                                <small>{email.fromAddress || email.fromName || "Unknown sender"}</small>
                                            </span>
                                            {!email.isRead ? <i className="lp-dot" style={{ background: "var(--accent)", borderRadius: 99 }} /> : null}
                                            <em>{timeAgo(email.sentAt || email.receivedAt || email.createdAt)}</em>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>

                    <Card d={660}>
                        <CardHead title="Documents" sub={`${documents.length} files`} />
                        {listState(loadingDocs, documents.length, "file", "No documents linked to this lead yet", relatedErrors.docs, () => void fetchDocuments()) ?? (
                            <ul className="lp-rows">
                                {documents.slice(0, 4).map((doc: any) => {
                                    const ext = doc.extension || doc.name?.split(".").pop() || "";
                                    const sizeKb = doc.size ? (Number(doc.size) / 1024).toFixed(1) : "—";
                                    return (
                                        <li key={doc.id}>
                                            <div className="lp-row">
                                                <span className="lp-ic"><TplIcon name="file" size={16} /></span>
                                                <span>
                                                    <strong>{doc.originalName || doc.name}</strong>
                                                    <small>{sizeKb} KB · {String(ext).toUpperCase()} · {doc.createdAt ? new Date(doc.createdAt).toLocaleDateString() : ""}</small>
                                                </span>
                                                <a href={getDownloadUrl(doc.id)} target="_blank" rel="noreferrer" className="icon-btn sm" aria-label={`Download ${doc.originalName || doc.name}`}>
                                                    <TplIcon name="download" size={15} />
                                                </a>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </Card>

                    <Card d={720}>
                        <div ref={notesSectionRef}>
                            <CardHead title="Notes" sub={`${notes.length} note${notes.length === 1 ? "" : "s"}`} />
                        </div>
                        <div className="lp-note-box">
                            <textarea className="input" placeholder="Type your note here…" value={newNote} onChange={(e) => setNewNote(e.target.value)} disabled={!canUpdateLeads} rows={3} />
                            <button type="button" className="btn sm accent" onClick={handleAddNote} disabled={!canUpdateLeads || !newNote.trim() || isSavingNote}>
                                {isSavingNote ? "Saving…" : "Save note"}
                            </button>
                        </div>
                        {notes.length === 0 ? (
                            <p className="lp-muted">No notes yet</p>
                        ) : (
                            <ul className="lp-notes">
                                {notes.map((note) => (
                                    <li key={note.id}>
                                        <p>{getVisibleLeadNotes(note.content)}</p>
                                        <small>{note.author} · {note.date}</small>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>

                    <Card d={780}>
                        <div ref={activitySectionRef}>
                            <CardHead title="Recent activity" sub="Everything that happened on this lead" />
                        </div>
                        <div className="lp-scroll">
                            <ActivityTimeline entityType="Lead" entityId={id!} />
                        </div>
                    </Card>
                </div>
            </div>

            {isMobile ? (
                <div className="bulkbar lp-mobile-bulk">
                    <button type="button" className="btn sm outline" disabled={!lead.phone} onClick={() => lead.phone && (window.location.href = `tel:${lead.phone}`)}>
                        <TplIcon name="phone" size={15} /> Call
                    </button>
                    <button type="button" className="btn sm outline" disabled={!lead.email} onClick={() => setShowComposeEmail(true)}>
                        <TplIcon name="mail" size={15} /> Email
                    </button>
                    {canUpdateLeads ? (
                        <button type="button" className="btn sm accent" onClick={() => navigate("/leads", { state: editLeadState })}>
                            <TplIcon name="edit" size={15} /> Edit
                        </button>
                    ) : null}
                </div>
            ) : null}

            {/* Convert Dialog */}
            {showConvertDialog && lead && (
                <ConvertLeadDialog open={showConvertDialog} onClose={() => setShowConvertDialog(false)} lead={lead} onSuccess={handleConvertSuccess} />
            )}

            <ComposeEmailSheet
                isOpen={showComposeEmail}
                onClose={() => setShowComposeEmail(false)}
                defaultRecipientEmail={lead.email}
                defaultRecipientName={fullName}
                leadId={lead.id}
                onSent={fetchEmails}
            />
        </TplPage>
    );
};





// ── Small Components ────────────────────────────────────────────────────

const InfoRow = ({ label, value }: { label: string; value: string }) => (
    <div className="flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-sm font-medium text-foreground">{value}</span>
    </div>
);

export default LeadDetailPage;
