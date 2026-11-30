import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import {
    Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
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
        disqualifiedReason: stringOrNull(entity.disqualifiedReason),
        nextStep: stringOrNull(entity.nextStep),
        followUpDateTime: stringOrNull(entity.followUpDateTime),
        qualificationCallNotes: stringOrNull(entity.qualificationCallNotes),
    };
}

const STRUCTURED_NOTE_REGEX = /^\[(.+?) \| (.+?)\]\n([\s\S]+)$/;

// ── Helpers ─────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
    NEW: { label: "New", color: "text-info", bg: "bg-info border-info" },
    CONTACTED: { label: "Contacted", color: "text-info", bg: "bg-info border-info" },
    QUALIFIED: { label: "Qualified", color: "text-primary", bg: "bg-primary border-primary" },
    PROPOSAL: { label: "Proposal", color: "text-warning", bg: "bg-warning border-warning" },
    NEGOTIATION: { label: "Negotiation", color: "text-warning", bg: "bg-warning border-warning" },
    WON: { label: "Won", color: "text-success", bg: "bg-success border-success" },
    LOST: { label: "Lost", color: "text-destructive", bg: "bg-destructive border-destructive" },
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
                        <div className="p-3 rounded-lg bg-destructive border border-destructive text-sm text-destructive">{error}</div>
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
    const canConvertLeads = useCanPerformAction("leads", "convert");
    const canViewDeals = useCanPerformAction("projects", "view") && canAccessFeature("projects");
    const canViewClients = useCanPerformAction("clients", "view") && canAccessFeature("clients");
    const canViewMeetings = useCanPerformAction("meetings", "view") && canAccessFeature("calendar");
    const canViewTasks = useCanPerformAction("tasks", "view") && canAccessFeature("tasks");
    const canViewSalesAssistant = useCanPerformAction("sales_assistant", "view") && canAccessFeature("aiAssistant");
    const canViewLeadScoring = useCanPerformAction("lead_scoring", "view") && canAccessFeature("aiAssistant");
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
        } catch {
            console.error("Failed to fetch lead documents");
        } finally {
            setLoadingDocs(false);
        }
    }, [id, lead?.id]);

    useEffect(() => { fetchDocuments(); }, [fetchDocuments]);

    const fetchProjects = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingProjects(true);
            const data = await getProjects({ leadId: id, limit: 100 });
            setRelatedProjects(sortByNewest(Array.isArray(data) ? data : [], "updatedAt", "createdAt"));
        } catch {
            console.error("Failed to fetch lead projects");
        } finally {
            setLoadingProjects(false);
        }
    }, [id, lead?.id]);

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
        } catch {
            console.error("Failed to fetch lead tasks");
        } finally {
            setLoadingTasks(false);
        }
    }, [relatedProjects]);

    useEffect(() => { fetchTasks(); }, [fetchTasks]);

    const fetchQuotes = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingQuotes(true);
            const data = await getQuotes({ leadId: id, limit: 100 });
            setQuotes(sortByNewest(Array.isArray(data?.data) ? data.data : [], "updatedAt", "createdAt"));
        } catch {
            console.error("Failed to fetch lead quotes");
        } finally {
            setLoadingQuotes(false);
        }
    }, [id, lead?.id]);

    useEffect(() => { fetchQuotes(); }, [fetchQuotes]);

    const fetchEmails = useCallback(async () => {
        if (!id || lead?.id !== id) return;
        try {
            setLoadingEmails(true);
            const data = await getEmails({ leadId: id, limit: 50 });
            setEmails(sortByNewest(Array.isArray(data) ? data : [], "sentAt", "receivedAt", "createdAt"));
        } catch {
            console.error("Failed to fetch lead emails");
        } finally {
            setLoadingEmails(false);
        }
    }, [id, lead?.id]);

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
        if (!id || !lead || !canPerformAction("leads", "update")) return;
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
            <div className="min-h-full flex items-center justify-center">
                <Loader2 className="animate-spin text-primary" size={40} />
            </div>
        );
    }

    if (loadError || !lead) {
        return (
            <div className="page-shell sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl">
                    <Button variant="ghost" className="mb-6 gap-2" onClick={handleBackNavigation}>
                        <ArrowLeft size={16} /> Back to {backLabel}
                    </Button>
                    <div className="rounded-card border border-border bg-card px-6 py-12 text-center shadow-sm">
                        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                            <AlertTriangle size={24} aria-hidden="true" />
                        </div>
                        <h1 className="crm-toolbar-title">Lead unavailable</h1>
                        <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
                            {loadError || "This lead could not be found."}
                        </p>
                        <Button className="mt-6" onClick={() => navigate("/leads")}>
                            View leads
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    const fullName = `${lead.firstName} ${lead.lastName}`;
    const statusCfg = STATUS_CONFIG[lead.status] || STATUS_CONFIG.NEW;
    const tempCfg = TEMP_CONFIG[lead.temperature] || TEMP_CONFIG.WARM;
    const TempIcon = tempCfg.icon;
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
    const leadAge = Math.floor((Date.now() - new Date(lead.createdAt).getTime()) / 86400000);
    const companyAddress = [lead.location, lead.city, lead.state, lead.zipCode].filter(Boolean).join(", ");
    const openRelatedTasks = relatedTasks.filter((task) => !["DONE", "COMPLETED"].includes(String(task.status || "").toUpperCase())).length;

    // ── Render ────────────────────────────────────────────────────────────

    return (
        <div className="min-h-full pb-24 md:pb-0">
            <style>{`
                @keyframes fadeSlideUp { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
            `}</style>

            {/* ═══════════ STICKY HEADER ═══════════ */}
            <header className="crm-module-header sticky top-0 z-30 bg-card border-b border-border shadow-sm">
                <div className="px-6 pt-3 pb-1">
                    <Breadcrumb><BreadcrumbList>
                        <BreadcrumbItem><BreadcrumbLink href="/dashboard" className="text-xs">Dashboard</BreadcrumbLink></BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink
                                href={sourcePath || "/leads"}
                                className="text-xs"
                                onClick={(event) => {
                                    event.preventDefault();
                                    handleBackNavigation();
                                }}
                            >
                                {backLabel}
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem><BreadcrumbPage className="text-xs font-semibold text-primary">{fullName}</BreadcrumbPage></BreadcrumbItem>
                    </BreadcrumbList></Breadcrumb>
                </div>
                <div className="px-4 pb-3 flex flex-col gap-3 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                        <button onClick={handleBackNavigation} className="p-1.5 rounded-lg hover:bg-background text-muted-foreground transition-colors flex-shrink-0"><ArrowLeft size={18} /></button>
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-primary flex items-center justify-center text-primary-foreground font-bold text-sm flex-shrink-0 shadow-sm">
                            {getInitials(lead.firstName, lead.lastName)}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-lg font-bold text-foreground truncate">{fullName}</h1>
                                <Badge variant="outline" className={`${statusCfg.bg} ${statusCfg.color} font-medium text-[10px]`}>{statusCfg.label}</Badge>
                                <Badge variant="outline" className={`${tempCfg.bg} ${tempCfg.color} font-medium text-[10px] gap-0.5`}><TempIcon className="h-3 w-3" />{tempCfg.label}</Badge>
                                {isConverted && <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-success/10 text-success">✓ Converted</span>}
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                                {lead.companyName && <><Building2 className="inline h-3 w-3 mr-0.5" />{lead.companyName} · </>}
                                {ownerName !== "Unassigned" && <>Assigned to <span className="font-medium text-muted-foreground">{ownerName}</span> · </>}
                                Created by <span className="font-medium text-muted-foreground">{creatorName}</span> · {formatDate(lead.createdAt)}
                            </p>
                        </div>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <div className="w-full min-w-[150px] sm:w-auto">
                            <Select value={lead.status} onValueChange={handleManualStageChange} disabled={!canUpdateLeads || isUpdatingStage}>
                                <SelectTrigger className="h-9 rounded-lg border-border bg-card text-xs font-medium">
                                    <SelectValue placeholder="Change stage" />
                                </SelectTrigger>
                                <SelectContent align="end">
                                    {MANUAL_STAGE_OPTIONS.map((stage) => (
                                        <SelectItem key={stage.value} value={stage.value}>
                                            {stage.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        {canViewSalesAssistant && <Button variant="outline" size="sm" onClick={() => navigate(`/ai/sales-assistant?leadId=${lead.id}`)} className="hidden lg:inline-flex gap-1.5 text-xs"><Sparkles size={14} />Ask AI</Button>}
                        {canViewLeadScoring && <Button variant="outline" size="sm" onClick={() => navigate(`/ai/lead-scoring?leadId=${lead.id}`)} className="hidden lg:inline-flex gap-1.5 text-xs"><Target size={14} />Score Lead</Button>}
                        {canUpdateLeads && lead.status !== "QUALIFIED" && lead.status !== "WON" && lead.status !== "LOST" && <Button size="sm" onClick={handleQualifyLead} className="inline-flex bg-primary text-primary-foreground hover:bg-brand-active gap-1.5 text-xs"><TrendingUp size={14} />Qualify Lead</Button>}
                        {canViewTasks && <Button variant="outline" size="sm" onClick={() => navigate("/tasks")} className="hidden lg:inline-flex gap-1.5 text-xs"><CheckSquare size={14} />Tasks</Button>}
                        {canViewMeetings && <Button variant="outline" size="sm" onClick={() => navigate("/meetings")} className="hidden lg:inline-flex gap-1.5 text-xs"><Calendar size={14} />Meetings</Button>}
                        {lead.phone && <a href={`tel:${lead.phone}`} className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-background transition-all"><Phone size={14} className="text-primary" />Call</a>}
                        {lead.email && <button type="button" onClick={() => setShowComposeEmail(true)} className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-background transition-all"><Mail size={14} className="text-primary" />Email</button>}
                        <WhatsAppActionButton
                            contactName={fullName}
                            phoneNumber={lead.phone}
                            className="hidden sm:inline-flex h-auto px-3 py-2"
                        />
                        {hasDeal && canViewDeals && lead.convertedToDealId && <Link to={`/deals?dealId=${lead.convertedToDealId}`}><Button variant="outline" size="sm" className="gap-1.5 text-success border-success hover:bg-success text-xs"><ExternalLink size={14} />View Deal</Button></Link>}
                        {canConvert && <Button size="sm" onClick={() => setShowConvertDialog(true)} className="bg-success hover:bg-success text-success-foreground gap-1.5 text-xs shadow-sm"><ArrowRightLeft size={14} />{hasDeal ? "Complete Conversion" : "Convert"}</Button>}
                    </div>
                </div>
                {/* Pipeline Progress Bar */}
                {!isConverted && lead.status !== "LOST" && (
                    <div className="px-6 pb-3"><PipelineProgress currentStatus={lead.status} /></div>
                )}
            </header>

            {/* ═══════════ MAIN CONTENT ═══════════ */}
            <div className="page-shell max-w-[1400px]">

                {/* Convert/Converted Banner */}
                {canConvert && (
                    <div className="flex flex-col gap-3 rounded-xl border border-success bg-success p-4 sm:flex-row sm:items-center sm:justify-between" style={{ animation: 'fadeSlideUp 0.35s ease both' }}>
                        <div><h3 className="font-semibold text-success text-sm">Ready to convert?</h3><p className="text-xs text-success mt-0.5">{hasDeal ? "Complete the lead conversion using its linked account, contact, and deal." : "Turn this lead into an account, contact, and sales deal."}</p></div>
                        <Button size="sm" onClick={() => setShowConvertDialog(true)} className="bg-success hover:bg-success text-success-foreground gap-1.5 text-xs"><ArrowRightLeft size={14} />{hasDeal ? "Complete Conversion" : "Convert to Deal"}</Button>
                    </div>
                )}
                {isConverted && (
                    <div className="flex flex-col gap-3 rounded-xl border border-success bg-success p-4 sm:flex-row sm:items-center sm:justify-between" style={{ animation: 'fadeSlideUp 0.35s ease both' }}>
                        <div className="flex items-center gap-2"><CheckCircle2 className="h-5 w-5 text-success" /><div><h3 className="font-semibold text-success text-sm">Lead Converted</h3><p className="text-xs text-success">Account, contact, and deal linked on {formatDate(lead.convertedAt)}</p></div></div>
                        <div className="flex flex-wrap items-center gap-2">
                            {canViewClients && lead.convertedToClientId && <Link to={`/client-list/${lead.convertedToClientId}`}><Button variant="outline" size="sm" className="gap-1.5 border-success text-success hover:bg-success text-xs"><ExternalLink size={14} />Account</Button></Link>}
                            {canViewDeals && lead.convertedToDealId && <Link to={`/deals?dealId=${lead.convertedToDealId}`}><Button variant="outline" size="sm" className="gap-1.5 border-success text-success hover:bg-success text-xs"><ExternalLink size={14} />Deal</Button></Link>}
                        </div>
                    </div>
                )}
                {needsReview && (
                    <div className="rounded-xl border border-warning bg-warning p-4 text-sm text-warning">
                        This lead was marked converted, but its deal link is missing. Review the conversion before continuing.
                    </div>
                )}

                <div className="rounded-xl border border-success/10 bg-card p-4 shadow-card" style={{ animation: 'fadeSlideUp 0.35s ease both' }}>
                    <div className="mb-3 flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-semibold text-foreground">Automation Links</h3>
                            <p className="text-xs text-muted-foreground">New leads prepare the account, lead contact, and first follow-up. A deal is created only after qualification.</p>
                        </div>
                        <span className="rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-semibold uppercase text-brand-active">Sales flow</span>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                        <div className="rounded-lg border border-border bg-background p-3">
                            <p className="text-[11px] font-semibold uppercase text-muted-foreground">Organization</p>
                            <p className="mt-1 truncate text-sm font-semibold text-foreground">{lead.convertedToClient?.clientName || lead.companyName || "Preparing account"}</p>
                            {lead.convertedToClientId && canViewClients ? <Link to={`/client-list/${lead.convertedToClientId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary"><ExternalLink size={12} />Open account</Link> : null}
                        </div>
                        <div className="rounded-lg border border-border bg-background p-3">
                            <p className="text-[11px] font-semibold uppercase text-muted-foreground">Lead Contact</p>
                            <p className="mt-1 truncate text-sm font-semibold text-foreground">{lead.convertedToContact?.contactName || fullName || "Preparing contact"}</p>
                            <p className="mt-2 text-xs text-muted-foreground">{lead.convertedToContact?.email || lead.email || "Linked to the organization"}</p>
                        </div>
                        <div className="rounded-lg border border-border bg-background p-3">
                            <p className="text-[11px] font-semibold uppercase text-muted-foreground">Deal</p>
                            <p className="mt-1 truncate text-sm font-semibold text-foreground">{lead.convertedToDeal?.name || (lead.status === "QUALIFIED" ? "Qualification deal ready" : "Not created yet")}</p>
                            {lead.convertedToDealId && canViewDeals ? <Link to={`/deals?dealId=${lead.convertedToDealId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary"><ExternalLink size={12} />Open deal</Link> : !lead.convertedToDealId ? <p className="mt-2 text-xs text-muted-foreground">Created when qualified or converted.</p> : null}
                        </div>
                    </div>
                </div>

                {/* ═══════════ KPI STATS ROW ═══════════ */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4" style={{ animation: 'fadeSlideUp 0.35s ease both' }}>
                    {[
                        { icon: <DollarSign size={18} />, bg: "bg-success/10", color: "text-primary", label: "Deal Value", value: formatCurrency(lead.potentialValue) },
                        { icon: <TempIcon size={18} />, bg: tempCfg.bg, color: tempCfg.color, label: "Temperature", value: tempCfg.label },
                        { icon: <TrendingUp size={18} />, bg: "bg-primary/10", color: "text-primary", label: "Lead Source", value: lead.leadSource?.name || "Direct" },
                        { icon: <Clock size={18} />, bg: "bg-info/10", color: "text-info", label: "Lead Age", value: `${leadAge} day${leadAge !== 1 ? 's' : ''}` },
                    ].map((s, i) => (
                        <div key={i} className="bg-card rounded-card border border-border p-4 shadow-card transition-all duration-200 hover:shadow-panel hover:-translate-y-0.5" style={{ animation: `fadeSlideUp 0.4s ease ${100 + i * 80}ms both` }}>
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-lg ${s.bg} flex items-center justify-center ${s.color}`}>{s.icon}</div>
                                <div><div className="text-xl font-bold text-foreground">{s.value}</div><div className="text-[11px] text-muted-foreground font-medium">{s.label}</div></div>
                            </div>
                        </div>
                    ))}
                </div>

                {isMobile && (
                    <div className="sticky top-[78px] z-20 -mx-1 overflow-x-auto rounded-2xl bg-card px-1 py-2 shadow-sm backdrop-blur">
                        <div className="flex gap-2 px-1">
                            {[
                                { id: "overview", label: "Info" },
                                { id: "notes", label: "Notes" },
                                { id: "activity", label: "Activity" },
                            ].map((tab) => (
                                <Button
                                    key={tab.id}
                                    type="button"
                                    variant={activeTab === tab.id ? "default" : "outline"}
                                    size="sm"
                                    className={activeTab === tab.id ? "bg-primary hover:bg-primary" : ""}
                                    onClick={() => scrollToSection(tab.id as "overview" | "notes" | "activity")}
                                >
                                    {tab.label}
                                </Button>
                            ))}
                        </div>
                    </div>
                )}

                {/* ═══════════ CARD GRID ═══════════ */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

                    {/* CARD 1: Contact & Lead Info */}
                    <div ref={infoSectionRef} className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 200ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-success/10 flex items-center justify-center"><User size={14} className="text-primary" /></div><h3 className="text-sm font-semibold text-foreground">Contact Information</h3></div>
                        </div>
                        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                            {[
                                { l: "Full Name", v: fullName }, { l: "Email", v: lead.email, href: lead.email ? `mailto:${lead.email}` : undefined },
                                { l: "Phone", v: lead.phone, href: lead.phone ? `tel:${lead.phone}` : undefined }, { l: "Secondary Phone", v: lead.secondaryPhone },
                                { l: "Company", v: lead.companyName }, { l: "Job Title", v: lead.jobTitle },
                                { l: "Location", v: lead.location }, { l: "Website", v: lead.website, href: lead.website || undefined },
                                { l: "Preferred Contact", v: lead.preferredContactMethod }, { l: "Best Time", v: lead.bestTimeToContact },
                                { l: "Champion / Influencer", v: lead.spouseCoOwnerName }, { l: "Assigned To", v: ownerName },
                                { l: "Lead Owner", v: sourcingOwnerName }, { l: "Created By", v: creatorName },
                            ].filter(r => r.v).map((r, i) => (
                                <div key={i} className="py-1"><p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{r.l}</p>
                                    {r.href ? <a href={r.href} className="text-primary hover:underline font-medium text-sm" target={r.href.startsWith('http') ? '_blank' : undefined} rel={r.href.startsWith('http') ? 'noreferrer' : undefined}>{r.v}</a> : <p className="font-medium text-foreground">{r.v}</p>}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* CARD 2: Company & Sales Need */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 280ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-warning/15 flex items-center justify-center"><Building2 size={14} className="text-warning" /></div><h3 className="text-sm font-semibold text-foreground">Company & Sales Need</h3></div>
                        </div>
                        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                            {[
                                { l: "Company Address", v: companyAddress }, { l: "Industry", v: lead.industry },
                                { l: "Company Size", v: lead.companySize }, { l: "Sales Need", v: lead.productInterest },
                                { l: "Buying Urgency", v: lead.urgencyLevel }, { l: "Current Solution", v: lead.currentSolution },
                                { l: "Users / Seats", v: lead.numberOfUsers != null ? String(lead.numberOfUsers) : undefined },
                                { l: "Preferred Contact", v: lead.preferredContactMethod },
                            ].filter(r => r.v).map((r, i) => (
                                <div key={i} className="py-1"><p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">{r.l}</p><p className="font-medium text-foreground">{r.v}</p></div>
                            ))}
                        </div>
                        {lead.useCase && <div className="mt-3 pt-3 border-t border-border"><p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-1">Use Case</p><p className="text-sm text-foreground bg-background p-3 rounded-lg">{lead.useCase}</p></div>}
                        {lead.issueDescription && <div className="mt-3 pt-3 border-t border-border"><p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-1">Pain Points</p><p className="text-sm text-foreground bg-background p-3 rounded-lg">{lead.issueDescription}</p></div>}
                    </div>

                    {/* CARD 3: Qualification & Budget */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 360ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-info/15 flex items-center justify-center"><ClipboardList size={14} className="text-info" /></div><h3 className="text-sm font-semibold text-foreground">Qualification & Budget</h3></div>
                        </div>
                        {/* Verification badges */}
                        <div className="flex flex-wrap gap-2 mb-3">
                            {[{ k: lead.confirmedName, l: "Name" }, { k: lead.confirmedPhone, l: "Phone" }, { k: lead.confirmedEmail, l: "Email" }, { k: lead.confirmedAddress, l: "Address" }].map(item => (
                                <span key={item.l} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${item.k ? "bg-success/10 text-success" : "bg-subtle text-muted-foreground"}`}>
                                    {item.k ? <CheckCircle2 size={10} /> : <X size={10} />}{item.l}
                                </span>
                            ))}
                        </div>
                        <div className="space-y-0">
                            {[
                                { l: "Budget Range", v: lead.budgetRange }, { l: "Timeline", v: lead.workTimeline },
                                { l: "Decision Maker?", v: lead.isDecisionMaker }, { l: "Subscription Approved?", v: lead.financingNeeded },
                                { l: "Evaluating Vendors?", v: lead.gettingOtherQuotes }, { l: "# Vendors", v: lead.numberOfOtherQuotes != null ? String(lead.numberOfOtherQuotes) : undefined },
                                { l: "Top Priority", v: lead.topPriority }, { l: "Procurement Review?", v: lead.isHOA },
                                { l: "Procurement Notes", v: lead.hoaRestrictions },
                            ].filter(r => r.v).map((r, i, arr) => (
                                <div key={i} className={`flex items-center justify-between py-2.5 ${i < arr.length - 1 ? 'border-b border-dashed border-border' : ''}`}>
                                    <span className="text-xs text-muted-foreground">{r.l}</span><span className="text-sm font-medium text-foreground">{r.v}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* CARD 4: Sales Assessment */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 440ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center"><Shield size={14} className="text-[#DB2777]" /></div><h3 className="text-sm font-semibold text-foreground">Sales Assessment</h3></div>
                        </div>
                        <div className="space-y-0">
                            {[
                                { l: "Lead Score", v: formatLeadScore(lead.leadScore, lead.leadScoreScale) },
                                { l: "Next Step", v: lead.nextStep }, { l: "Follow-Up", v: lead.followUpDateTime ? formatDate(lead.followUpDateTime) : undefined },
                            ].filter(r => r.v).map((r, i, arr) => (
                                <div key={i} className={`flex items-center justify-between py-2.5 ${i < arr.length - 1 ? 'border-b border-dashed border-border' : ''}`}>
                                    <span className="text-xs text-muted-foreground">{r.l}</span><span className="text-sm font-medium text-foreground">{r.v}</span>
                                </div>
                            ))}
                        </div>
                        {lead.disqualifiedReason && <div className="mt-3 p-2 rounded-lg bg-destructive/15 text-xs text-destructive font-medium">⚠️ Disqualified: {lead.disqualifiedReason}</div>}
                        {lead.qualificationCallNotes && <div className="mt-3 pt-3 border-t border-border"><p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium mb-1">Qualification Notes</p><p className="text-sm text-foreground bg-background p-3 rounded-lg whitespace-pre-wrap">{lead.qualificationCallNotes}</p></div>}
                    </div>

                    {/* CARD 5: Related Deals */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 520ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-success/10 flex items-center justify-center"><DollarSign size={14} className="text-primary" /></div><h3 className="text-sm font-semibold text-foreground">Related Deals</h3><span className="text-xs bg-subtle text-muted-foreground px-2 py-0.5 rounded-full font-medium">{relatedProjects.length}</span></div>
                            <button onClick={() => navigate('/deals')} className="text-xs font-medium text-primary hover:text-primary">View All →</button>
                        </div>
                        {loadingProjects ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div> :
                            relatedProjects.length === 0 ? <div className="text-center py-8"><DollarSign size={24} className="text-border mx-auto mb-2" /><p className="text-xs text-muted-foreground">No deals linked to this lead yet</p></div> :
                                <div className="space-y-2">{relatedProjects.slice(0, 4).map((project: any) => {
                                    const status = String(project.status || 'PENDING').toUpperCase();
                                    const statusColor = status === 'COMPLETED' ? 'bg-success/10 text-success' : status === 'ON_HOLD' ? 'bg-warning/15 text-warning' : status === 'CANCELLED' ? 'bg-destructive/15 text-destructive' : 'bg-info/15 text-info';
                                    const value = Number(project.contractValue || project.budget || 0);
                                    return (
                                        <div key={project.id} className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-background transition-colors cursor-pointer" onClick={() => navigate(`/deals?dealId=${project.id}`)}>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm font-medium text-foreground truncate">{project.name}</p>
                                                <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                                    {project.projectNumber && <span>{project.projectNumber}</span>}
                                                    {value > 0 && <span>{formatCurrency(value)}</span>}
                                                    {project._count?.projectTasks ? <span>{project._count.projectTasks} tasks</span> : null}
                                                </div>
                                            </div>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusColor}`}>{status.replace(/_/g, ' ')}</span>
                                        </div>
                                    );
                                })}</div>}
                    </div>

                    {/* CARD 6: Related Tasks */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 600ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-accent/5 flex items-center justify-center"><CheckSquare size={14} className="text-warning" /></div><h3 className="text-sm font-semibold text-foreground">Deal Tasks</h3><span className="text-xs bg-subtle text-muted-foreground px-2 py-0.5 rounded-full font-medium">{relatedTasks.length}</span></div>
                            <button onClick={() => navigate('/tasks')} className="text-xs font-medium text-primary hover:text-primary">{openRelatedTasks} open</button>
                        </div>
                        {loadingTasks ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div> :
                            relatedTasks.length === 0 ? <div className="text-center py-8"><CheckSquare size={24} className="text-border mx-auto mb-2" /><p className="text-xs text-muted-foreground">No deal tasks linked to this lead yet</p></div> :
                                <div className="space-y-2">{relatedTasks.slice(0, 4).map((task: any) => (
                                    <div key={task.id} className="py-2 px-2 rounded-lg hover:bg-background transition-colors">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-sm font-medium text-foreground truncate">{task.title}</p>
                                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${String(task.status || '').toUpperCase() === 'DONE' ? 'bg-success/10 text-success' : 'bg-info/15 text-info'}`}>{String(task.status || 'TODO').replace(/_/g, ' ')}</span>
                                        </div>
                                        <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                            {task.project?.name && <span>{task.project.name}</span>}
                                            {task.dueDate && <span>Due {formatDate(task.dueDate)}</span>}
                                        </div>
                                    </div>
                                ))}</div>}
                    </div>

                    {/* CARD 7: Quotes */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 680ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-warning/10 flex items-center justify-center"><FileText size={14} className="text-warning" /></div><h3 className="text-sm font-semibold text-foreground">Quotes</h3><span className="text-xs bg-subtle text-muted-foreground px-2 py-0.5 rounded-full font-medium">{quotes.length}</span></div>
                            <button onClick={() => navigate('/quotes')} className="text-xs font-medium text-primary hover:text-primary">View All →</button>
                        </div>
                        {loadingQuotes ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div> :
                            quotes.length === 0 ? <div className="text-center py-8"><FileText size={24} className="text-border mx-auto mb-2" /><p className="text-xs text-muted-foreground">No quotes linked to this lead yet</p></div> :
                                <div className="space-y-2">{quotes.slice(0, 4).map((quote: any) => (
                                    <div key={quote.id} className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-background transition-colors cursor-pointer" onClick={() => navigate('/quotes')}>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium text-foreground truncate">{quote.quoteNumber}</p>
                                            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                                <span>{formatCurrency(quote.total)}</span>
                                                {quote.validUntil && <span>Valid until {formatDate(quote.validUntil)}</span>}
                                            </div>
                                        </div>
                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">{String(quote.status || 'DRAFT').replace(/_/g, ' ')}</span>
                                    </div>
                                ))}</div>}
                    </div>

                    {/* CARD 8: Emails */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 760ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-info/10 flex items-center justify-center"><Mail size={14} className="text-info" /></div><h3 className="text-sm font-semibold text-foreground">Emails</h3><span className="text-xs bg-subtle text-muted-foreground px-2 py-0.5 rounded-full font-medium">{emails.length}</span></div>
                            <button onClick={() => navigate('/letterbox')} className="text-xs font-medium text-primary hover:text-primary">Open Zodo Mail →</button>
                        </div>
                        {loadingEmails ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div> :
                            emails.length === 0 ? <div className="text-center py-8"><Mail size={24} className="text-border mx-auto mb-2" /><p className="text-xs text-muted-foreground">No mailbox emails linked to this lead yet</p></div> :
                                <div className="space-y-2">{emails.slice(0, 4).map((email: any) => (
                                    <div key={email.id} className="py-2 px-2 rounded-lg hover:bg-background transition-colors">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-sm font-medium text-foreground truncate">{email.subject || "(No subject)"}</p>
                                            {!email.isRead && <span className="w-2 h-2 rounded-full bg-primary flex-shrink-0" />}
                                        </div>
                                        <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                                            <span className="truncate">{email.fromAddress || email.fromName || "Unknown sender"}</span>
                                            <span>{timeAgo(email.sentAt || email.receivedAt || email.createdAt)}</span>
                                        </div>
                                    </div>
                                ))}</div>}
                    </div>

                    {/* CARD 11: Documents */}
                    <div className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 1000ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center"><FolderOpen size={14} className="text-primary" /></div><h3 className="text-sm font-semibold text-foreground">Documents</h3><span className="text-xs bg-subtle text-muted-foreground px-2 py-0.5 rounded-full font-medium">{documents.length}</span></div>
                        </div>
                        {loadingDocs ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-primary" size={20} /></div> :
                            documents.length === 0 ? <div className="text-center py-8"><FolderOpen size={24} className="text-border mx-auto mb-2" /><p className="text-xs text-muted-foreground">No documents linked to this lead yet</p></div> :
                                <div className="space-y-2">{documents.slice(0, 4).map((doc: any) => {
                                    const ext = doc.extension || doc.name?.split('.').pop() || '';
                                    const sizeKb = doc.size ? (Number(doc.size) / 1024).toFixed(1) : '—';
                                    return (
                                        <div key={doc.id} className="flex items-center gap-3 py-2 px-2 rounded-lg hover:bg-background transition-colors">
                                            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                                                <FileText size={14} className="text-primary" />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="text-sm font-medium text-foreground truncate">{doc.originalName || doc.name}</p>
                                                <p className="text-[10px] text-muted-foreground">{sizeKb} KB · {String(ext).toUpperCase()} · {doc.createdAt ? new Date(doc.createdAt).toLocaleDateString() : ''}</p>
                                            </div>
                                            <a href={getDownloadUrl(doc.id)} target="_blank" rel="noreferrer" className="text-primary hover:text-primary p-1"><Download size={14} /></a>
                                        </div>
                                    );
                                })}</div>}
                    </div>

                    {/* CARD 12: Notes */}
                    <div ref={notesSectionRef} className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 1080ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-warning/10 flex items-center justify-center"><FileText size={14} className="text-warning" /></div><h3 className="text-sm font-semibold text-foreground">Notes</h3></div>
                        </div>
                        <div className="bg-background p-3 rounded-lg mb-3 border border-border">
                            <Textarea placeholder="Type your note here..." className="resize-none min-h-[60px] bg-card text-sm" value={newNote} onChange={(e) => setNewNote(e.target.value)} disabled={!canUpdateLeads} />
                            <div className="flex justify-end mt-2"><Button size="sm" className="bg-primary text-primary-foreground hover:bg-primary text-xs" onClick={handleAddNote} disabled={!canUpdateLeads || !newNote.trim() || isSavingNote}>{isSavingNote && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Save Note</Button></div>
                        </div>
                        {notes.length === 0 ? <p className="text-center text-xs text-muted-foreground py-4">No notes yet</p> :
                            <div className="space-y-2 max-h-[200px] overflow-y-auto">{notes.map(note => (
                                <div key={note.id} className="bg-warning/10 p-3 rounded-lg border border-warning/50"><p className="text-sm text-foreground whitespace-pre-wrap">{getVisibleLeadNotes(note.content)}</p><p className="text-[10px] text-muted-foreground mt-1">{note.author} · {note.date}</p></div>
                            ))}</div>}
                    </div>

                    {/* CARD 13: Activity Timeline */}
                    <div ref={activitySectionRef} className="bg-card rounded-card border border-border p-5 shadow-card hover:shadow-panel hover:-translate-y-0.5 transition-all" style={{ animation: 'fadeSlideUp 0.4s ease 1160ms both' }}>
                        <div className="flex items-center justify-between mb-3 pb-3 border-b border-border">
                            <div className="flex items-center gap-2"><div className="w-7 h-7 rounded-lg bg-info/10 flex items-center justify-center"><Clock size={14} className="text-info" /></div><h3 className="text-sm font-semibold text-foreground">Recent Activity</h3></div>
                        </div>
                        <div className="max-h-[280px] overflow-y-auto -mx-1 px-1"><ActivityTimeline entityType="Lead" entityId={id!} /></div>
                    </div>

                    {/* Tags card (full width) */}
                    {lead.tags && lead.tags.length > 0 && (
                        <div className="bg-card rounded-card border border-border p-5 shadow-card lg:col-span-2" style={{ animation: 'fadeSlideUp 0.4s ease 840ms both' }}>
                            <div className="flex items-center gap-2 mb-3"><div className="w-7 h-7 rounded-lg bg-success/10 flex items-center justify-center"><Tag size={14} className="text-primary" /></div><h3 className="text-sm font-semibold text-foreground">Tags</h3></div>
                            <div className="flex flex-wrap gap-2">{lead.tags.map((tag) => <span key={tag.id} className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary"><Tag size={10} className="mr-1" />{tag.name}</span>)}</div>
                        </div>
                    )}
                </div>
            </div>

            {isMobile && (
                <div className="fixed inset-x-4 bottom-4 z-40 grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-2 shadow-panel backdrop-blur">
                    <Button
                        type="button"
                        variant="outline"
                        className="rounded-xl"
                        disabled={!lead.phone}
                        onClick={() => lead.phone && (window.location.href = `tel:${lead.phone}`)}
                    >
                        <Phone size={15} className="mr-1.5" />
                        Call
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="rounded-xl"
                        disabled={!lead.email}
                        onClick={() => setShowComposeEmail(true)}
                    >
                        <Mail size={15} className="mr-1.5" />
                        Email
                    </Button>
                    {canUpdateLeads && <Button
                        type="button"
                        className="rounded-xl bg-primary hover:bg-primary"
                        onClick={() => navigate("/leads", { state: { editLeadId: lead.id } })}
                    >
                        <Pencil size={15} className="mr-1.5" />
                        Edit
                    </Button>}
                </div>
            )}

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
        </div>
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
