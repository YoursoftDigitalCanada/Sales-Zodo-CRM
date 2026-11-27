// src/pages/Leads/Pipeline.tsx

import React, { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { getLeads, getLeadById, createLead, updateLead, assignLead, deleteLead, updateLeadStatus, convertLead } from "@/features/leads";
import type { LeadStatus } from "@/types/lead-contracts";
import { createCalendarEvent } from "@/features/calendar";
import { autocompleteAddress } from "@/services/address/address-service";
import { saveLeadDetailNavigationState } from "@/features/leads/lead-detail-navigation";
import { formatLeadScore, getLeadScorePercent, getStoredLeadScore } from "@/features/leads/lead-presentation";
import { LeadFormDialog } from "@/pages/Leads/AllLeads";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { canAccessFeature, canPerformAction } from "@/lib/access-control";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import api from "@/lib/axios";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { ListCardSkeleton, MobileCreateFab, SwipeActionCard } from "@/features/clients/components/responsive-helpers";
import {
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
} from "@contracts/contact";
import {
  Search,
  Plus,
  Filter,
  MoreVertical,
  Eye,
  Pencil,
  Trash2,
  Mail,
  Phone,
  MapPin,
  DollarSign,
  Calendar,
  ChevronRight,
  Users,
  Target,
  Flame,
  ThermometerSun,
  Snowflake,
  ArrowRight,
  TrendingUp,
  CheckCircle2,
  XCircle,
  Clock,
  Trophy,
  Sparkles,
  Loader2,
  ArrowRightLeft,
  X,
  Building2,
  Briefcase,
  Globe,
  User,
  Video,
  CalendarDays,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";

// ============================================
// TYPES
// ============================================

interface Lead {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  jobTitle: string;
  location: string;
  source: string;
  status: string;
  score: number | null;
  scoreScale: number | null;
  scorePercent: number | null;
  temperature: "hot" | "warm" | "cold";
  value: number;
  currency: string;
  assignedTo: string;
  avatar?: string;
  createdAt: string;
  daysInStage: number;
}

interface PipelineStage {
  id: string;
  name: string;
  color: string;
  bgColor: string;
  icon: LucideIcon;
  leads: Lead[];
}

type LeadFormLead = React.ComponentProps<typeof LeadFormDialog>["lead"];

// ============================================
// PIPELINE STAGE DEFINITIONS
// ============================================

const pipelineStageConfig: Omit<PipelineStage, "leads">[] = [
  { id: "new", name: "New Leads", color: "hsl(var(--info))", bgColor: "hsl(var(--info) / 0.1)", icon: Sparkles },
  { id: "contacted", name: "Contacted", color: "hsl(var(--primary))", bgColor: "hsl(var(--primary) / 0.1)", icon: Mail },
  { id: "qualified", name: "Qualified", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: Target },
  { id: "proposal", name: "Proposal Sent", color: "hsl(var(--primary))", bgColor: "#F0EEFF", icon: Clock },
  { id: "negotiation", name: "Negotiation", color: "#EC4899", bgColor: "hsl(var(--primary) / 0.1)", icon: TrendingUp },
  { id: "won", name: "Won", color: "hsl(var(--success))", bgColor: "hsl(var(--success) / 0.1)", icon: CheckCircle2 },
  { id: "lost", name: "Lost", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", icon: XCircle },
];

const statusToStageId: Record<string, string> = {
  NEW: "new", CONTACTED: "contacted", QUALIFIED: "qualified",
  PROPOSAL: "proposal", NEGOTIATION: "negotiation", WON: "won", LOST: "lost",
};

const stageIdToStatus: Record<string, LeadStatus> = {
  new: "NEW", contacted: "CONTACTED", qualified: "QUALIFIED",
  proposal: "PROPOSAL", negotiation: "NEGOTIATION", won: "WON", lost: "LOST",
};

/** Map API lead to pipeline Lead */
function mapApiLeadToPipeline(apiLead: any): Lead {
  const assignee = apiLead.assignedTo?.user;
  const assignedToName = assignee
    ? `${assignee.firstName || ""} ${assignee.lastName || ""} `.trim()
    : "Unassigned";
  const createdDate = new Date(apiLead.createdAt);
  const daysInStage = Math.max(0, Math.floor((Date.now() - createdDate.getTime()) / 86400000));

  return {
    id: apiLead.id,
    firstName: apiLead.firstName || "",
    lastName: apiLead.lastName || "",
    email: apiLead.email || "",
    phone: apiLead.phone || "",
    company: apiLead.companyName || "",
    jobTitle: apiLead.jobTitle || "",
    location: "",
    source: apiLead.leadSource?.name || "",
    status: (apiLead.status || "NEW").toLowerCase(),
    score: getStoredLeadScore(apiLead.leadScore),
    scoreScale: apiLead.leadScoreScale ?? null,
    scorePercent: getLeadScorePercent(apiLead.leadScore, apiLead.leadScoreScale),
    temperature: (apiLead.temperature || "warm").toLowerCase() as "hot" | "warm" | "cold",
    value: apiLead.potentialValue || 0,
    currency: "CAD",
    assignedTo: assignedToName,
    createdAt: apiLead.createdAt,
    daysInStage,
  };
}

function buildEmptyPipeline(): PipelineStage[] {
  return pipelineStageConfig.map((cfg) => ({ ...cfg, leads: [] }));
}

function mapApiLeadToDialogLead(apiLead: any): NonNullable<LeadFormLead> {
  return {
    id: apiLead.id,
    firstName: apiLead.firstName || "",
    lastName: apiLead.lastName || "",
    email: apiLead.email || "",
    phone: apiLead.phone || "",
    companyName: (() => {
      const companyName = apiLead.companyName || "";
      if (companyName && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyName)) {
        return "";
      }
      return companyName;
    })(),
    jobTitle: apiLead.jobTitle || "",
    website: apiLead.website || "",
    location: apiLead.location || apiLead.propertyAddress || "",
    leadSourceName: (apiLead.leadSource?.name || "other").toLowerCase().replace(/\s+/g, "_"),
    status: apiLead.status || "NEW",
    displayScore: getLeadScorePercent(apiLead.leadScore, apiLead.leadScoreScale),
    temperature: apiLead.temperature || "WARM",
    potentialValue: apiLead.potentialValue || 0,
    currency: "CAD",
    assignedTo: apiLead.assignedTo
      ? `${apiLead.assignedTo.user?.firstName || ""} ${apiLead.assignedTo.user?.lastName || ""}`.trim()
      : "",
    assignedToName: apiLead.assignedTo
      ? `${apiLead.assignedTo.user?.firstName || ""} ${apiLead.assignedTo.user?.lastName || ""}`.trim()
      : "",
    assignedToId: apiLead.assignedToId || apiLead.assignedTo?.id || "",
    leadSourceId: apiLead.leadSourceId || "",
    tags: apiLead.tags?.map((tag: any) => tag.name) || [],
    notes: apiLead.notes || "",
    lastContact: apiLead.lastContact || "",
    nextFollowUp: apiLead.nextFollowUp || "",
    createdAt: apiLead.createdAt,
    updatedAt: apiLead.updatedAt || "",
    avatar: apiLead.avatar || "",
    propertyAddress: "",
    city: apiLead.city || "",
    state: apiLead.state || "",
    zipCode: apiLead.zipCode || "",
    propertyType: "",
    serviceType: "",
    isInsuranceClaim: "",
    urgencyLevel: apiLead.urgencyLevel || "",
    preferredContactMethod: apiLead.preferredContactMethod || "",
    bestTimeToContact: apiLead.bestTimeToContact || "",
    issueDescription: apiLead.issueDescription || "",
    confirmedName: apiLead.confirmedName || false,
    confirmedPhone: apiLead.confirmedPhone || false,
    confirmedEmail: apiLead.confirmedEmail || false,
    confirmedAddress: apiLead.confirmedAddress || false,
    secondaryPhone: apiLead.secondaryPhone || "",
    spouseCoOwnerName: apiLead.spouseCoOwnerName || "",
    isHomeowner: apiLead.isHomeowner || "",
    isDecisionMaker: apiLead.isDecisionMaker || "",
    ownershipType: apiLead.ownershipType || "",
    roofAge: "",
    currentRoofMaterial: "",
    numberOfStories: "",
    knownDamageType: [],
    damageOccurrenceDate: "",
    previousRoofWork: "",
    previousRoofWorkDetails: "",
    insuranceCompanyName: "",
    hasClaimBeenFiled: "",
    claimNumber: "",
    adjusterAssigned: "",
    adjusterName: "",
    adjusterPhone: "",
    adjusterEmail: "",
    adjusterMeetingDate: "",
    budgetRange: apiLead.budgetRange || "",
    workTimeline: apiLead.workTimeline || "",
    financingNeeded: apiLead.financingNeeded || "",
    gettingOtherQuotes: apiLead.gettingOtherQuotes || "",
    numberOfOtherQuotes: apiLead.numberOfOtherQuotes || undefined,
    topPriority: apiLead.topPriority || "",
    isHOA: apiLead.isHOA || "",
    hoaRestrictions: apiLead.hoaRestrictions || "",
    leadScore: getStoredLeadScore(apiLead.leadScore),
    leadScoreScale: apiLead.leadScoreScale ?? null,
    disqualifiedReason: apiLead.disqualifiedReason || "",
    nextStep: apiLead.nextStep || "",
    followUpDateTime: apiLead.followUpDateTime || "",
    inspectionAppointmentDate: "",
    qualificationCallNotes: apiLead.qualificationCallNotes || "",
    closureReason: apiLead.closureReason || "",
    duplicateOfLeadId: apiLead.duplicateOfLeadId || "",
    closedAt: apiLead.closedAt || "",
    reactivateAt: apiLead.reactivateAt || "",
  };
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount: number, currency: string = "CAD"): string =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount);

/**
 * Build a translucent variant of a token colour.
 * Supports `hsl(var(--token))` values used by stage configs as well as hex.
 */
const withAlpha = (color: string, alpha: number): string => {
  const clamp = Math.max(0, Math.min(1, alpha));
  if (color.startsWith("hsl(") && color.endsWith(")")) {
    return `hsl(${color.slice(4, -1)} / ${clamp})`;
  }
  if (color.startsWith("#")) {
    const hex = color.slice(1);
    const expanded = hex.length === 3 ? hex.split("").map((char) => char + char).join("") : hex;
    const value = Number.parseInt(expanded, 16);
    if (!Number.isNaN(value)) {
      const r = (value >> 16) & 255;
      const g = (value >> 8) & 255;
      const b = value & 255;
      return `rgba(${r}, ${g}, ${b}, ${clamp})`;
    }
  }
  return color;
};

const getTemperatureInfo = (temp: string) => {
  switch (temp) {
    case "hot": return { icon: Flame, color: "hsl(var(--destructive))", bg: "hsl(var(--destructive) / 0.1)", label: "Hot" };
    case "warm": return { icon: ThermometerSun, color: "hsl(var(--warning))", bg: "hsl(var(--warning) / 0.1)", label: "Warm" };
    case "cold": return { icon: Snowflake, color: "hsl(var(--info))", bg: "hsl(var(--info) / 0.1)", label: "Cold" };
    default: return { icon: Target, color: "hsl(var(--muted-foreground))", bg: "hsl(var(--sunken))", label: "Unknown" };
  }
};

const getInitials = (firstName: string, lastName: string): string =>
  `${(firstName || "?")[0]}${(lastName || "?")[0]} `.toUpperCase();

const getScoreColor = (score: number | null): string => {
  if (score == null) return "hsl(var(--muted-foreground))";
  if (score >= 80) return "hsl(var(--success))";
  if (score >= 60) return "hsl(var(--warning))";
  if (score >= 40) return "hsl(var(--warning))";
  return "hsl(var(--destructive))";
};

const formatDate = (dateStr: string) => {
  try {
    return new Date(dateStr).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
  } catch { return dateStr; }
};

const normalizeLookupKey = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, " ");

const getRequestedAssigneeId = (
  value: unknown,
  canAssignLeads: boolean,
): string | null | undefined => {
  if (!canAssignLeads || typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim();
  if (!normalized) {
    return undefined;
  }

  return normalized === "unassigned" ? null : normalized;
};

const pickTagColor = (tagName: string): string => {
  const palette = ["hsl(var(--primary))", "hsl(var(--primary))", "hsl(var(--warning))", "hsl(var(--destructive))", "hsl(var(--info))", "hsl(var(--primary))"];
  const hash = [...tagName].reduce((total, char) => total + char.charCodeAt(0), 0);
  return palette[hash % palette.length];
};

const parseTagNames = (input: string[] | string | undefined): string[] => {
  if (Array.isArray(input)) {
    return [...new Set(input.map((tag) => tag.trim()).filter(Boolean))];
  }

  if (typeof input !== "string") {
    return [];
  }

  return [...new Set(input.split(",").map((tag) => tag.trim()).filter(Boolean))];
};

// ============================================
// LEAD CARD COMPONENT (Draggable)
// ============================================

const PipelineLeadCard = ({
  lead, stageColor, onOpenRecord, onPreview, onEdit, onDelete, canEdit = true, canDelete = true, isMobile = false, enableNativeDrag = true,
}: {
  lead: Lead; stageColor: string;
  onOpenRecord: () => void;
  onPreview: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canEdit?: boolean;
  canDelete?: boolean;
  isMobile?: boolean;
  enableNativeDrag?: boolean;
}) => {
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;
  const scoreLabel =
    lead.scorePercent !== null ? `${Math.round(lead.scorePercent)}%` : formatLeadScore(lead.score, lead.scoreScale);

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData("application/lead-id", lead.id);
    e.dataTransfer.effectAllowed = "move";
    // Add a slight delay to allow the drag image to form
    (e.target as HTMLElement).style.opacity = "0.5";
  };

  const handleDragEnd = (e: React.DragEvent) => {
    (e.target as HTMLElement).style.opacity = "1";
  };

  const content = (
    <div
      draggable={enableNativeDrag}
      onDragStart={enableNativeDrag ? handleDragStart : undefined}
      onDragEnd={enableNativeDrag ? handleDragEnd : undefined}
      className={cn(
        "group rounded-xl border border-border bg-card p-3.5 shadow-sm transition-all hover:border-primary/30 hover:shadow-md",
        enableNativeDrag ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      )}
      onClick={onOpenRecord}
    >
      {/* Header */}
      <div className="flex items-start gap-2.5">
        <Avatar className="h-9 w-9 shrink-0 border border-border">
          <AvatarImage src={lead.avatar} />
          <AvatarFallback className="bg-subtle text-[11px] font-semibold text-foreground">
            {getInitials(lead.firstName, lead.lastName)}
          </AvatarFallback>
        </Avatar>

        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1.5">
            <h4 className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-5 text-foreground transition-colors group-hover:text-primary">
              {lead.firstName} {lead.lastName}
            </h4>
            <span
              className="inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-1.5 text-[10px] font-semibold"
              style={{ backgroundColor: tempInfo.bg, color: tempInfo.color }}
              title={tempInfo.label}
            >
              <TempIcon size={10} />
            </span>
            {!isMobile && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-5 w-5 rounded-md text-muted-foreground opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <MoreVertical size={13} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40 rounded-md">
                  <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onPreview(); }} className="rounded-md text-sm">
                    <Eye size={14} className="mr-2" /> View
                  </DropdownMenuItem>
                  {canEdit ? <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEdit(); }} className="rounded-md text-sm">
                    <Pencil size={14} className="mr-2" /> Edit
                  </DropdownMenuItem> : null}
                  {canDelete ? <><DropdownMenuSeparator /><DropdownMenuItem onClick={(e) => { e.stopPropagation(); onDelete(); }} className="rounded-md text-sm text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem></> : null}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          {lead.company ? (
            <p className="truncate text-[11px] leading-4 text-muted-foreground">{lead.company}</p>
          ) : null}
          <div className="mt-1 space-y-0.5">
            {lead.email ? (
              <p className="flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                <Mail size={11} className="shrink-0" />
                <span className="truncate">{lead.email}</span>
              </p>
            ) : null}
            {lead.phone ? (
              <p className="flex items-center gap-1.5 text-[11px] leading-4 text-muted-foreground">
                <Phone size={11} className="shrink-0" />
                <span className="truncate">{lead.phone}</span>
              </p>
            ) : null}
          </div>
        </div>
      </div>

      {/* Value */}
      <p className="mt-2.5 text-[15px] font-bold leading-5 text-foreground">
        {formatCurrency(lead.value, lead.currency)}
      </p>

      {/* Score Bar */}
      <div className="mt-2 flex items-center gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">Score</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${lead.scorePercent ?? 0}%`,
              backgroundColor: getScoreColor(lead.scorePercent),
            }}
          />
        </div>
        <span className="text-[11px] font-semibold" style={{ color: getScoreColor(lead.scorePercent) }}>
          {scoreLabel}
        </span>
      </div>

      {/* Meta */}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1">
          <User size={11} className="shrink-0" />
          <span className="truncate">{lead.assignedTo || "Unassigned"}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Clock size={11} />
          {lead.daysInStage}d
        </span>
      </div>
    </div>
  );

  if (isMobile && !enableNativeDrag && canDelete) {
    return <SwipeActionCard onView={onPreview} onDelete={onDelete}>{content}</SwipeActionCard>;
  }

  return content;
};

// ============================================
// PIPELINE COLUMN COMPONENT (Drop Target)
// ============================================

const PipelineColumn = ({
  stage, onLeadOpenRecord, onLeadPreview, onLeadEdit, onLeadDelete, onAddLead, onDropLead, canCreate = true, canEdit = true, canDelete = true, isMobile = false, enableNativeDrag = true,
}: {
  stage: PipelineStage;
  onLeadOpenRecord: (lead: Lead) => void;
  onLeadPreview: (lead: Lead) => void;
  onLeadEdit: (lead: Lead) => void;
  onLeadDelete: (lead: Lead) => void;
  onAddLead: (stageId: string) => void;
  onDropLead: (leadId: string, targetStageId: string) => void;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  isMobile?: boolean;
  enableNativeDrag?: boolean;
}) => {
  const StageIcon = stage.icon;
  const totalValue = stage.leads.reduce((acc, lead) => acc + lead.value, 0);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only set false if we're leaving the column entirely, not entering a child
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const leadId = e.dataTransfer.getData("application/lead-id");
    if (leadId) {
      onDropLead(leadId, stage.id);
    }
  };

  return (
    <div className={cn("flex-shrink-0", isMobile ? "w-full" : "w-[264px]")}>
      <div
        className="flex flex-col overflow-hidden rounded-xl border border-border bg-subtle"
        style={{ borderTopWidth: 3, borderTopColor: stage.color }}
      >
        {/* Column Header */}
        <div className="px-3.5 pb-2.5 pt-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} />
            <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{stage.name}</h3>
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-border bg-card px-1.5 text-[11px] font-semibold text-muted-foreground">
              {stage.leads.length}
            </span>
          </div>
          <p className="mt-1 pl-4 text-[12px] font-medium text-foreground/75">{formatCurrency(totalValue)}</p>
        </div>

        {/* Column Body (Drop Zone) */}
        <div
          className={cn(
            "min-h-[420px] space-y-2.5 overflow-y-auto p-2.5 transition-all duration-200",
            isMobile ? "max-h-none" : "max-h-[calc(100vh-350px)]",
            isDragOver ? "bg-info/10 ring-2 ring-inset ring-info" : "bg-subtle"
          )}
          onDragOver={enableNativeDrag ? handleDragOver : undefined}
          onDragLeave={enableNativeDrag ? handleDragLeave : undefined}
          onDrop={enableNativeDrag ? handleDrop : undefined}
        >
          {isDragOver && (
            <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-info bg-info/10 px-3 py-3 text-xs font-medium text-info">
              Drop here to move to {stage.name}
            </div>
          )}

          <AnimatePresence>
            {stage.leads.map((lead) => (
              <PipelineLeadCard
                key={lead.id}
                lead={lead}
                stageColor={stage.color}
                onOpenRecord={() => onLeadOpenRecord(lead)}
                onPreview={() => onLeadPreview(lead)}
                onEdit={() => onLeadEdit(lead)}
                onDelete={() => onLeadDelete(lead)}
                canEdit={canEdit}
                canDelete={canDelete}
                isMobile={isMobile}
                enableNativeDrag={enableNativeDrag}
              />
            ))}
          </AnimatePresence>

          {stage.leads.length === 0 && !isDragOver && (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div
                className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-md"
                style={{ backgroundColor: withAlpha(stage.color, 0.12), color: stage.color }}
              >
                <StageIcon size={18} />
              </div>
              <p className="text-xs text-muted-foreground">No leads in this stage</p>
            </div>
          )}
        </div>

        {canCreate ? (
          <div className="px-2.5 pb-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => onAddLead(stage.id)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-card px-2 py-2 text-[12px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
            >
              <Plus size={13} />
              Add Lead
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
};

// ============================================
// LEAD DETAIL PANEL
// ============================================

const LeadDetailPanel = ({
  lead,
  onClose,
  onEmail,
  onCall,
  stageColor,
}: {
  lead: Lead;
  onClose: () => void;
  onEmail: () => void;
  onCall: () => void;
  stageColor: string;
}) => {
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;

  return (
    <motion.div
      initial={{ x: "100%" }}
      animate={{ x: 0 }}
      exit={{ x: "100%" }}
      transition={{ type: "spring", damping: 25, stiffness: 300 }}
      className="fixed top-0 right-0 h-full w-full sm:w-[420px] glass-2xl border-l border-border z-50 flex flex-col"
    >
      {/* Header */}
      <div className="p-6 border-b border-border" style={{ background: `linear - gradient(135deg, ${stageColor}10, transparent)` }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-foreground">Lead Details</h2>
          <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onClose}>
            <X size={18} />
          </Button>
        </div>

        <div className="flex items-center gap-4">
          <Avatar className="h-16 w-16 border-2 shadow-md" style={{ borderColor: stageColor }}>
            <AvatarImage src={lead.avatar} />
            <AvatarFallback className="bg-subtle/70 text-foreground font-bold text-xl">
              {getInitials(lead.firstName, lead.lastName)}
            </AvatarFallback>
          </Avatar>
          <div>
            <h3 className="text-xl font-bold text-foreground">{lead.firstName} {lead.lastName}</h3>
            <p className="text-sm text-muted-foreground">{lead.jobTitle}</p>
            <div className="flex items-center gap-2 mt-1">
              <Badge variant="outline" className="text-xs capitalize px-2 py-0.5 rounded-full" style={{ borderColor: stageColor, color: stageColor }}>
                {lead.status}
              </Badge>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium" style={{ backgroundColor: tempInfo.bg, color: tempInfo.color }}>
                <TempIcon size={10} /> {tempInfo.label}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* Value & Score */}
        <div className="grid grid-cols-2 gap-4">
          <div className="r from-success to-success rounded-md p-4 border border-success">
            <div className="flex items-center gap-2 mb-1">
              <DollarSign size={14} className="text-success" />
              <span className="text-xs text-success font-medium">Deal Value</span>
            </div>
            <p className="text-xl font-bold text-success">{formatCurrency(lead.value, lead.currency)}</p>
          </div>
          <div className="r from-info to-primary rounded-md p-4 border border-info">
            <div className="flex items-center gap-2 mb-1">
              <Target size={14} className="text-primary" />
              <span className="text-xs text-primary font-medium">Lead Score</span>
            </div>
            <p className="text-xl font-bold" style={{ color: getScoreColor(lead.scorePercent) }}>{formatLeadScore(lead.score, lead.scoreScale)}</p>
          </div>
        </div>

        {/* Contact Info */}
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-foreground mb-3">Contact Information</h4>
          <div className="space-y-3">
            {lead.email && (
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <Mail size={16} className="text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Email</p>
                  <a href={`mailto:${lead.email} `} className="text-sm text-primary hover:underline">{lead.email}</a>
                </div>
              </div>
            )}
            {lead.phone && (
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <Phone size={16} className="text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Phone</p>
                  <a href={`tel:${lead.phone} `} className="text-sm text-foreground">{lead.phone}</a>
                </div>
              </div>
            )}
            {lead.company && (
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <Building2 size={16} className="text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Company</p>
                  <p className="text-sm text-foreground">{lead.company}</p>
                </div>
              </div>
            )}
            {lead.jobTitle && (
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <Briefcase size={16} className="text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Job Title</p>
                  <p className="text-sm text-foreground">{lead.jobTitle}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Additional Details */}
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-foreground mb-3">Details</h4>
          <div className="space-y-3">
            {lead.source && (
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <Globe size={16} className="text-muted-foreground flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">Lead Source</p>
                  <p className="text-sm text-foreground capitalize">{lead.source}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3 p-3 bg-background rounded-md">
              <User size={16} className="text-muted-foreground flex-shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Assigned To</p>
                <p className="text-sm text-foreground">{lead.assignedTo}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-background rounded-md">
              <Calendar size={16} className="text-muted-foreground flex-shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Created</p>
                <p className="text-sm text-foreground">{formatDate(lead.createdAt)}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 p-3 bg-background rounded-md">
              <Clock size={16} className="text-muted-foreground flex-shrink-0" />
              <div>
                <p className="text-xs text-muted-foreground">Days in Stage</p>
                <p className="text-sm text-foreground">{lead.daysInStage} days</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-4 border-t border-border flex gap-3">
        <Button className="flex-1 bg-primary hover:bg-brand-active text-primary-foreground rounded-md gap-2" onClick={onEmail}>
          <Mail size={16} /> Send Email
        </Button>
        <Button variant="outline" className="flex-1 rounded-md gap-2" onClick={onCall}>
          <Phone size={16} /> Call
        </Button>
      </div>
    </motion.div>
  );
};

// ============================================
// MAIN PIPELINE PAGE COMPONENT
// ============================================

const Pipeline = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile } = useIsMobile();
  const canCreateLeads = useCanPerformAction("leads", "create");
  const canUpdateLeads = useCanPerformAction("leads", "update");
  const canDeleteLeads = useCanPerformAction("leads", "delete");
  const canConvertLeads = useCanPerformAction("leads", "convert");
  const canAssignLeads = useCanPerformAction("leads", "assign");
  const canCreateMeetings = useCanPerformAction("calendar", "create");
  const [pipeline, setPipeline] = useState<PipelineStage[]>(buildEmptyPipeline());
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTemperature, setFilterTemperature] = useState("all");
  const [filterSource, setFilterSource] = useState("all");
  const [activeStageFilter, setActiveStageFilter] = useState("all");
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [isAddLeadDialogOpen, setIsAddLeadDialogOpen] = useState(false);
  const [pendingAddStageId, setPendingAddStageId] = useState<string | null>(null);
  const [leadDialogMode, setLeadDialogMode] = useState<"create" | "edit">("create");
  const [editingLead, setEditingLead] = useState<LeadFormLead>(null);
  const [emailComposerTarget, setEmailComposerTarget] = useState<{ to: string; name: string; leadId?: string } | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // ── Conversion dialog state ──
  const [convertingLead, setConvertingLead] = useState<{ lead: Lead; sourceStageId: string } | null>(null);
  const [convertClientType, setConvertClientType] = useState<"INDIVIDUAL" | "COMPANY">("INDIVIDUAL");
  const [convertLoading, setConvertLoading] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  // ── Meeting dialog state (Qualified prompt) ──
  const [meetingDialogOpen, setMeetingDialogOpen] = useState(false);
  const [qualifyingLead, setQualifyingLead] = useState<{ lead: Lead; sourceStageId: string } | null>(null);
  const [meetingType, setMeetingType] = useState<"online" | "offline">("online");
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [meetingTime, setMeetingTime] = useState("10:00");
  const [meetingDuration, setMeetingDuration] = useState("30");
  const [meetingLocation, setMeetingLocation] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [meetingNotes, setMeetingNotes] = useState("");
  const [meetingSubmitting, setMeetingSubmitting] = useState(false);
  const [locSuggestions, setLocSuggestions] = useState<Array<{ description: string; placeId: string }>>([]);
  const [showLocSuggestions, setShowLocSuggestions] = useState(false);
  const locAutocompleteRef = useRef<HTMLDivElement>(null);
  const locDebounceTimer = useRef<NodeJS.Timeout | null>(null);

  // Close location autocomplete on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (locAutocompleteRef.current && !locAutocompleteRef.current.contains(e.target as Node)) {
        setShowLocSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Debounced location autocomplete handler
  const handleLocationChange = useCallback((value: string) => {
    setMeetingLocation(value);
    if (locDebounceTimer.current) clearTimeout(locDebounceTimer.current);
    if (value.length < 3) {
      setLocSuggestions([]);
      setShowLocSuggestions(false);
      return;
    }
    locDebounceTimer.current = setTimeout(async () => {
      try {
        const results = await autocompleteAddress(value);
        setLocSuggestions(results);
        setShowLocSuggestions(results.length > 0);
      } catch {
        setLocSuggestions([]);
        setShowLocSuggestions(false);
      }
    }, 300);
  }, []);

  const selectLocSuggestion = (description: string) => {
    setMeetingLocation(description);
    setLocSuggestions([]);
    setShowLocSuggestions(false);
  };

  const loadPipeline = useCallback(async (options?: { showSpinner?: boolean }) => {
    const showSpinner = options?.showSpinner ?? true;

    try {
      if (showSpinner) {
        setLoading(true);
      }

      const apiLeads = await getLeads();
      const stages = buildEmptyPipeline();
      const leads: Lead[] = Array.isArray(apiLeads) ? apiLeads.map(mapApiLeadToPipeline) : [];

      leads.forEach((lead) => {
        const stageId = statusToStageId[(lead.status || "new").toUpperCase()] || "new";
        const stage = stages.find((item) => item.id === stageId);
        if (stage) {
          stage.leads.push(lead);
        }
      });

      setPipeline(stages);
      setLoadError(false);
      setSelectedLead((prev) => {
        if (!prev) {
          return prev;
        }

        const refreshedLead = stages.flatMap((stage) => stage.leads).find((lead) => lead.id === prev.id);
        return refreshedLead || null;
      });
    } catch (error) {
      setLoadError(true);
      console.error("Failed to fetch pipeline leads:", error);
      toast({ title: "Error", description: "Failed to load pipeline data.", variant: "destructive" });
    } finally {
      if (showSpinner) {
        setLoading(false);
      }
    }
  }, [toast]);

  useEffect(() => {
    void loadPipeline();
  }, [loadPipeline]);

  const displayedPipeline = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return pipeline.map((stage) => ({
      ...stage,
      leads: stage.leads.filter((lead) => {
        const matchesSearch = !normalizedQuery || [
          lead.firstName,
          lead.lastName,
          lead.email,
          lead.phone,
          lead.company,
          lead.jobTitle,
          lead.assignedTo,
          lead.source,
        ].some((value) => value.toLowerCase().includes(normalizedQuery));

        const matchesTemperature = filterTemperature === "all" || lead.temperature === filterTemperature;
        const matchesSource = filterSource === "all" || lead.source === filterSource;

        return matchesSearch && matchesTemperature && matchesSource;
      }),
    }));
  }, [filterSource, filterTemperature, pipeline, searchQuery]);

  const totalLeads = displayedPipeline.reduce((acc, stage) => acc + stage.leads.length, 0);
  const totalValue = displayedPipeline.reduce((acc, stage) => acc + stage.leads.reduce((sum, lead) => sum + lead.value, 0), 0);
  const wonStage = displayedPipeline.find((stage) => stage.id === "won");
  const wonValue = wonStage?.leads.reduce((acc, lead) => acc + lead.value, 0) || 0;
  const wonCount = wonStage?.leads.length || 0;
  const visiblePipeline = useMemo(
    () => (!isMobile || activeStageFilter === "all" ? displayedPipeline : displayedPipeline.filter((stage) => stage.id === activeStageFilter)),
    [activeStageFilter, displayedPipeline, isMobile]
  );
  const sourceOptions = useMemo(
    () => [...new Set(pipeline.flatMap((stage) => stage.leads.map((lead) => lead.source).filter(Boolean)))].sort((a, b) => a.localeCompare(b)),
    [pipeline]
  );
  const activeFilterCount = Number(filterTemperature !== "all") + Number(filterSource !== "all");
  const hasDisplayedLeads = displayedPipeline.some((stage) => stage.leads.length > 0);
  const enableNativePipelineDrag = !isMobile && (canUpdateLeads || canConvertLeads);

  // Find the stage color for the selected lead
  const selectedLeadStageColor = selectedLead
    ? pipeline.find((s) => s.leads.some((l) => l.id === selectedLead.id))?.color || "hsl(var(--primary))"
    : "hsl(var(--primary))";

  const leadDetailNavigationState = useMemo(
    () => ({
      from: `${location.pathname}${location.search}${location.hash}`,
      fromLabel: "Pipeline",
    }),
    [location.hash, location.pathname, location.search],
  );

  const handleLeadOpenRecord = (lead: Lead) => {
    saveLeadDetailNavigationState(lead.id, leadDetailNavigationState);
    navigate(`/leads/${lead.id}`, { state: leadDetailNavigationState });
  };

  const handleLeadPreview = (lead: Lead) => {
    setSelectedLead(lead);
  };

  const resolveTagIdsByNames = useCallback(async (tagInput: string[] | string | undefined) => {
    const tagNames = parseTagNames(tagInput);
    if (tagNames.length === 0) {
      return [];
    }

    const tagResponse = await api.get("/tags/all");
    const tagData = tagResponse.data?.data || tagResponse.data || [];
    const tagMap = new Map(
      (Array.isArray(tagData) ? tagData : []).map((tag: any) => [normalizeLookupKey(String(tag.name || "")), tag])
    );

    const missingNames = tagNames.filter((name) => !tagMap.has(normalizeLookupKey(name)));
    if (missingNames.length > 0) {
      const createdTags = await Promise.all(
        missingNames.map(async (name) => {
          const response = await api.post("/tags", { name, color: pickTagColor(name) });
          return response.data?.data || response.data;
        })
      );

      createdTags.forEach((tag: any) => {
        tagMap.set(normalizeLookupKey(String(tag.name || "")), tag);
      });
    }

    return tagNames
      .map((name) => tagMap.get(normalizeLookupKey(name))?.id)
      .filter((id): id is string => Boolean(id));
  }, []);

  const buildLeadMutationPayload = useCallback(async (data: Record<string, any>, options?: { requestedStageId?: string | null }) => {
    const requestedStatus = options?.requestedStageId ? stageIdToStatus[options.requestedStageId] : undefined;
    const selectedStatus = data.status ? String(data.status).toUpperCase() : undefined;
    const resolvedStatus = requestedStatus && (!selectedStatus || selectedStatus === "NEW")
      ? requestedStatus
      : (selectedStatus || "NEW");

    const apiData: Record<string, any> = {
      firstName: normalizeWhitespace(data.firstName),
      lastName: normalizeWhitespace(data.lastName),
      email: data.email ? normalizeEmailAddress(data.email) : undefined,
      phone: data.phone?.trim() || undefined,
      companyName: data.companyName?.trim() || "",
      jobTitle: data.jobTitle?.trim() || undefined,
      website: data.website && data.website.trim() ? data.website.trim() : undefined,
      location: data.location?.trim() || undefined,
      status: resolvedStatus,
      temperature: String(data.temperature || "WARM").toUpperCase(),
      potentialValue: data.potentialValue || 0,
      notes: data.notes?.trim() || undefined,
      ...buildNewFieldsPayload(data),
    };

    if (data.leadSourceId && data.leadSourceId !== "none" && data.leadSourceId !== "") {
      apiData.leadSourceId = data.leadSourceId;
    } else if ("leadSourceId" in data) {
      apiData.leadSourceId = null;
    }

    const tagIds = await resolveTagIdsByNames(data.tags);
    if (tagIds.length > 0 || "tags" in data) {
      apiData.tagIds = tagIds;
    }

    return apiData;
  }, [resolveTagIdsByNames]);

  const handleLeadEdit = async (lead: Lead) => {
    if (!canPerformAction("leads", "update")) return;
    try {
      const apiLead = await getLeadById(lead.id);
      setLeadDialogMode("edit");
      setEditingLead(mapApiLeadToDialogLead(apiLead));
      setPendingAddStageId(null);
      setIsAddLeadDialogOpen(true);
    } catch (error) {
      console.error("Failed to load lead for editing:", error);
      toast({
        title: "Error",
        description: "Failed to load that lead for editing.",
        variant: "destructive",
      });
    }
  };

  const handleLeadDelete = async (lead: Lead) => {
    if (!canPerformAction("leads", "delete")) return;
    try {
      await deleteLead(lead.id);
      setPipeline((prev) => prev.map((stage) => ({ ...stage, leads: stage.leads.filter((l) => l.id !== lead.id) })));
      if (selectedLead?.id === lead.id) setSelectedLead(null);
      toast({ title: "Lead Deleted", description: `${lead.firstName} ${lead.lastName} has been removed.`, variant: "destructive" });
    } catch (error) {
      console.error("Failed to delete lead:", error);
      toast({ title: "Error", description: "Failed to delete lead.", variant: "destructive" });
    }
  };

  const buildNewFieldsPayload = (data: Record<string, any>) => {
    const opt = (value: any) => {
      if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed ? trimmed : undefined;
      }

      return value && value !== "" ? value : undefined;
    };

    return {
      annualRevenue: data.annualRevenue != null && data.annualRevenue !== "" ? Number(data.annualRevenue) : undefined,
      numberOfUsers: data.numberOfUsers != null && data.numberOfUsers !== "" ? Number(data.numberOfUsers) : undefined,
      city: opt(data.city),
      state: opt(data.state),
      zipCode: data.zipCode ? normalizeCanadianPostalCode(data.zipCode) : undefined,
      urgencyLevel: opt(data.urgencyLevel),
      preferredContactMethod: opt(data.preferredContactMethod),
      bestTimeToContact: opt(data.bestTimeToContact),
      issueDescription: opt(data.issueDescription),
      confirmedName: data.confirmedName || false,
      confirmedPhone: data.confirmedPhone || false,
      confirmedEmail: data.confirmedEmail || false,
      confirmedAddress: data.confirmedAddress || false,
      secondaryPhone: opt(data.secondaryPhone),
      spouseCoOwnerName: data.spouseCoOwnerName ? normalizeWhitespace(data.spouseCoOwnerName) : undefined,
      isDecisionMaker: opt(data.isDecisionMaker),
      budgetRange: opt(data.budgetRange),
      workTimeline: opt(data.workTimeline),
      financingNeeded: opt(data.financingNeeded),
      gettingOtherQuotes: opt(data.gettingOtherQuotes),
      numberOfOtherQuotes: data.numberOfOtherQuotes != null && data.numberOfOtherQuotes !== "" ? Number(data.numberOfOtherQuotes) : undefined,
      topPriority: opt(data.topPriority),
      isHOA: opt(data.isHOA),
      hoaRestrictions: opt(data.hoaRestrictions),
      leadScore: data.leadScore != null && data.leadScore !== "" ? Number(data.leadScore) : undefined,
      disqualifiedReason: opt(data.disqualifiedReason),
      nextStep: opt(data.nextStep),
      followUpDateTime: opt(data.followUpDateTime),
      qualificationCallNotes: opt(data.qualificationCallNotes),
    };
  };

  const openAddLeadDialog = (stageId?: string | null) => {
    if (!canCreateLeads) {
      toast({
        title: "Access denied",
        description: "You no longer have permission to create leads.",
        variant: "destructive",
      });
      return;
    }

    setLeadDialogMode("create");
    setEditingLead(null);
    setPendingAddStageId(stageId ?? null);
    setIsAddLeadDialogOpen(true);
  };

  const closeAddLeadDialog = () => {
    setIsAddLeadDialogOpen(false);
    setPendingAddStageId(null);
    setEditingLead(null);
  };

  const getLeadErrorMessage = (error: any, fallback: string) => {
    const responseData = error?.response?.data;

    if (
      typeof responseData?.message === "string" &&
      responseData.message.trim() &&
      responseData.message !== "Validation failed"
    ) {
      return responseData.message;
    }

    const validationErrors = responseData?.details?.errors;
    if (validationErrors && typeof validationErrors === "object") {
      for (const value of Object.values(validationErrors)) {
        if (Array.isArray(value) && value.length > 0 && typeof value[0] === "string") {
          return value[0];
        }
      }
    }

    return responseData?.message || error?.message || fallback;
  };

  const handleCreateLeadFromDialog = async (data: any) => {
    if (!canCreateLeads) {
      toast({
        title: "Access denied",
        description: "You no longer have permission to create leads.",
        variant: "destructive",
      });
      return false;
    }

    try {
      const apiData = await buildLeadMutationPayload(data, { requestedStageId: pendingAddStageId });
      let responseData = await createLead(apiData);
      const requestedAssigneeId = getRequestedAssigneeId(data.assignedToId, canAssignLeads);
      let assignmentFailed = false;

      if (requestedAssigneeId !== undefined) {
        try {
          responseData = await assignLead(responseData.id, requestedAssigneeId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Lead created but assignment failed:", assignmentError);
        }
      }

      const newLead = mapApiLeadToPipeline(responseData);
      await loadPipeline({ showSpinner: false });
      const targetStageId = statusToStageId[(newLead.status || "new").toUpperCase()] || "new";
      const stageName = pipelineStageConfig.find((stage) => stage.id === targetStageId)?.name || "the pipeline";
      toast({
        title: assignmentFailed ? "Lead Added, Assignment Failed" : "Lead Added",
        description: assignmentFailed
          ? `${newLead.firstName} ${newLead.lastName} was created, but ownership was not changed.`
          : `${newLead.firstName} ${newLead.lastName} was added to ${stageName}.`,
        variant: assignmentFailed ? "destructive" : undefined,
      });
      return true;
    } catch (error: any) {
      console.error("Failed to add lead from pipeline:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to add lead."),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleUpdateLeadFromDialog = async (data: any) => {
    if (!editingLead?.id || !canPerformAction("leads", "update")) {
      return false;
    }

    try {
      const apiData = await buildLeadMutationPayload(data);
      let responseData = await updateLead(editingLead.id, apiData as any);
      const requestedAssigneeId = getRequestedAssigneeId(data.assignedToId, canAssignLeads);
      const currentAssigneeId = editingLead.assignedToId || null;
      let assignmentFailed = false;

      if (requestedAssigneeId !== undefined && requestedAssigneeId !== currentAssigneeId) {
        try {
          responseData = await assignLead(editingLead.id, requestedAssigneeId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Lead updated but assignment failed:", assignmentError);
        }
      }

      const updatedLead = mapApiLeadToPipeline(responseData);
      await loadPipeline({ showSpinner: false });
      toast({
        title: assignmentFailed ? "Lead Updated, Assignment Failed" : "Lead Updated",
        description: assignmentFailed
          ? `${updatedLead.firstName} ${updatedLead.lastName} was updated, but ownership was not changed.`
          : `${updatedLead.firstName} ${updatedLead.lastName} was updated successfully.`,
        variant: assignmentFailed ? "destructive" : undefined,
      });
      return true;
    } catch (error: any) {
      console.error("Failed to update lead from pipeline:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to update lead."),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleLeadDialogSubmit = async (data: any) =>
    leadDialogMode === "edit" ? handleUpdateLeadFromDialog(data) : handleCreateLeadFromDialog(data);

  const openLeadEmailComposer = useCallback((lead: Lead) => {
    if (!lead.email) {
      toast({
        title: "Email Missing",
        description: "This lead does not have an email address yet.",
        variant: "destructive",
      });
      return;
    }

    setEmailComposerTarget({
      to: lead.email,
      name: `${lead.firstName} ${lead.lastName}`.trim() || lead.email,
      leadId: lead.id,
    });
  }, [toast]);

  const handleCallLead = useCallback((lead: Lead) => {
    if (!lead.phone) {
      toast({
        title: "Phone Missing",
        description: "This lead does not have a phone number yet.",
        variant: "destructive",
      });
      return;
    }

    window.location.href = `tel:${lead.phone}`;
  }, [toast]);

  const handleAddLead = (stageId: string) => {
    openAddLeadDialog(stageId);
  };

  // Drag & Drop: move lead to a new stage and update backend status
  const handleDropLead = async (leadId: string, targetStageId: string) => {
    // Find the lead and its current stage
    let movedLead: Lead | null = null;
    let sourceStageId: string | null = null;

    for (const stage of pipeline) {
      const found = stage.leads.find((l) => l.id === leadId);
      if (found) {
        movedLead = found;
        sourceStageId = stage.id;
        break;
      }
    }

    if (!movedLead || sourceStageId === targetStageId) return;

    const newStatus = stageIdToStatus[targetStageId];
    if (!newStatus) return;

    if (!canPerformAction("leads", targetStageId === "won" ? "convert" : "update")) {
      toast({ title: "Access denied", description: "You no longer have permission to move this lead.", variant: "destructive" });
      return;
    }

    // ── Special handling: dropping into "Won" triggers conversion dialog ──
    if (targetStageId === "won") {
      setConvertClientType(movedLead.company ? "COMPANY" : "INDIVIDUAL");
      setConvertError(null);
      setConvertingLead({ lead: movedLead, sourceStageId: sourceStageId! });
      return;
    }

    // ── Special handling: dropping into "Qualified" triggers meeting dialog ──
    if (targetStageId === "qualified" && sourceStageId !== "qualified" && canCreateMeetings && canAccessFeature("calendar")) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      while (tomorrow.getDay() === 0 || tomorrow.getDay() === 6) {
        tomorrow.setDate(tomorrow.getDate() + 1);
      }
      setMeetingType("online");
      setMeetingTitle(`Meeting with ${movedLead.firstName} ${movedLead.lastName}`);
      setMeetingDate(tomorrow.toISOString().split("T")[0]);
      setMeetingTime("10:00");
      setMeetingDuration("30");
      setMeetingLocation("");
      setMeetingLink("");
      setMeetingNotes("");
      setQualifyingLead({ lead: movedLead, sourceStageId: sourceStageId! });
      setMeetingDialogOpen(true);
      return;
    }

    // Optimistically update the UI
    setPipeline((prev) =>
      prev.map((stage) => {
        if (stage.id === sourceStageId) {
          return { ...stage, leads: stage.leads.filter((l) => l.id !== leadId) };
        }
        if (stage.id === targetStageId) {
          return { ...stage, leads: [...stage.leads, { ...movedLead!, status: targetStageId, daysInStage: 0 }] };
        }
        return stage;
      })
    );

    // Call backend to update status
    try {
      await updateLeadStatus(leadId, newStatus);
      const targetStageName = pipelineStageConfig.find((s) => s.id === targetStageId)?.name || targetStageId;
      toast({
        title: "Lead Moved",
        description: `${movedLead.firstName} ${movedLead.lastName} moved to ${targetStageName}`,
      });
    } catch (error) {
      console.error("Failed to update lead status:", error);
      // Revert on failure
      setPipeline((prev) =>
        prev.map((stage) => {
          if (stage.id === targetStageId) {
            return { ...stage, leads: stage.leads.filter((l) => l.id !== leadId) };
          }
          if (stage.id === sourceStageId) {
            return { ...stage, leads: [...stage.leads, movedLead!] };
          }
          return stage;
        })
      );
      toast({ title: "Error", description: "Failed to update lead status. Change has been reverted.", variant: "destructive" });
    }
  };

  // ── Conversion handlers ──
  const handleConvertConfirm = async () => {
    if (!convertingLead) return;
    if (!canPerformAction("leads", "convert")) {
      setConvertError("You no longer have permission to convert leads.");
      return;
    }
    const { lead, sourceStageId } = convertingLead;

    setConvertLoading(true);
    setConvertError(null);
    try {
      await convertLead(lead.id, { clientType: convertClientType });

      // Move lead to Won in UI
      setPipeline((prev) =>
        prev.map((stage) => {
          if (stage.id === sourceStageId) {
            return { ...stage, leads: stage.leads.filter((l) => l.id !== lead.id) };
          }
          if (stage.id === "won") {
            return { ...stage, leads: [...stage.leads, { ...lead, status: "won", daysInStage: 0 }] };
          }
          return stage;
        })
      );

      toast({
        title: "🎉 Lead Converted!",
        description: `${lead.firstName} ${lead.lastName} is now a client.`,
      });
      setConvertingLead(null);
    } catch (err: any) {
      const msg = err?.response?.data?.message || "Conversion failed. Please try again.";
      setConvertError(msg);
      toast({ title: "Conversion Failed", description: msg, variant: "destructive" });
    } finally {
      setConvertLoading(false);
    }
  };

  const handleConvertCancel = () => {
    setConvertingLead(null);
    setConvertError(null);
  };

  // ── Meeting (Qualified) handlers ──
  const handleMeetingSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qualifyingLead || !meetingDate || !meetingTime) return;
    if (!canPerformAction("leads", "update") || !canPerformAction("calendar", "create")) {
      toast({ title: "Access denied", description: "Lead update and calendar creation permissions are required.", variant: "destructive" });
      return;
    }
    const { lead, sourceStageId } = qualifyingLead;

    setMeetingSubmitting(true);
    let qualified = false;
    try {
      // 1) Update lead status to QUALIFIED
      await updateLeadStatus(lead.id, "QUALIFIED");
      qualified = true;

      // 2) Move lead in pipeline UI
      setPipeline((prev) =>
        prev.map((stage) => {
          if (stage.id === sourceStageId) {
            return { ...stage, leads: stage.leads.filter((l) => l.id !== lead.id) };
          }
          if (stage.id === "qualified") {
            return { ...stage, leads: [...stage.leads, { ...lead, status: "qualified", daysInStage: 0 }] };
          }
          return stage;
        })
      );

      // 3) Create calendar event
      const startTime = new Date(`${meetingDate}T${meetingTime}:00`);
      const endTime = new Date(startTime.getTime() + parseInt(meetingDuration) * 60000);
      await createCalendarEvent({
        title: meetingTitle || `Meeting with ${lead.firstName} ${lead.lastName}`,
        description: `Qualification meeting with ${lead.firstName} ${lead.lastName}${lead.company ? ` from ${lead.company}` : ""}. ${meetingNotes ? `\n\nNotes: ${meetingNotes}` : ""}`,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        eventType: "MEETING",
        category: "client",
        location: meetingType === "offline" ? meetingLocation : undefined,
        meetingLink: meetingType === "online" ? (meetingLink.trim() || undefined) : undefined,
        leadId: lead.id,
        priority: "HIGH",
      });

      toast({
        title: "\ud83c\udf89 Lead Qualified & Meeting Scheduled!",
        description: `${lead.firstName} ${lead.lastName} moved to Qualified with meeting.`,
      });
      setMeetingDialogOpen(false);
      setQualifyingLead(null);
    } catch (error: any) {
      console.error("Failed to qualify lead with meeting:", error);
      toast({
        title: qualified ? "Lead qualified, meeting not scheduled" : "Could not qualify lead",
        description: error?.response?.data?.message || (qualified ? "Create the meeting from Calendar." : "Please try again."),
        variant: "destructive",
      });
      if (qualified) {
        setMeetingDialogOpen(false);
        setQualifyingLead(null);
      }
    } finally {
      setMeetingSubmitting(false);
    }
  };

  const handleMeetingSkip = async () => {
    if (!qualifyingLead) return;
    if (!canPerformAction("leads", "update")) {
      toast({ title: "Access denied", description: "You no longer have permission to update leads.", variant: "destructive" });
      return;
    }
    const { lead, sourceStageId } = qualifyingLead;

    try {
      await updateLeadStatus(lead.id, "QUALIFIED");
      setPipeline((prev) =>
        prev.map((stage) => {
          if (stage.id === sourceStageId) {
            return { ...stage, leads: stage.leads.filter((l) => l.id !== lead.id) };
          }
          if (stage.id === "qualified") {
            return { ...stage, leads: [...stage.leads, { ...lead, status: "qualified", daysInStage: 0 }] };
          }
          return stage;
        })
      );
      toast({
        title: "Lead Qualified",
        description: `${lead.firstName} ${lead.lastName} moved to Qualified (no meeting scheduled).`,
      });
    } catch (error: any) {
      console.error("Failed to update status:", error);
      toast({ title: "Error", description: error?.response?.data?.message || "Failed to update status.", variant: "destructive" });
    }
    setMeetingDialogOpen(false);
    setQualifyingLead(null);
  };

  const handleMeetingCancel = () => {
    setMeetingDialogOpen(false);
    setQualifyingLead(null);
  };

  return (
    <div className="min-h-full overflow-x-hidden">

      <main className="flex-1">
        {/* Header */}
        <header className="crm-module-header sticky top-0 z-30 bg-card backdrop-blur-xl border-b border-border">
          <div className="px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
            <div className="crm-toolbar-row">
              <div className="crm-toolbar-meta">
                <div className="crm-toolbar-breadcrumb hidden sm:flex mb-1">
                  <Link to="/dashboard" className="hover:text-primary">Dashboard</Link>
                  <ChevronRight size={14} />
                  <Link to="/leads" className="hover:text-primary">Leads</Link>
                  <ChevronRight size={14} />
                  <span className="crm-toolbar-breadcrumb-current">Pipeline</span>
                </div>
                <div className="flex items-center gap-3">
                  <h1 className="crm-toolbar-title">Sales Pipeline</h1>
                  <span className="crm-toolbar-status-chip">LIVE</span>
                </div>
              </div>

              <div className="crm-toolbar-actions">
                <div className={cn("hidden md:flex items-center gap-4 mr-4", isMobile && "hidden")}>
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground">Total Leads</p>
                    <p className="text-lg font-bold text-foreground">{totalLeads}</p>
                  </div>
                  <div className="w-px h-8 bg-border" />
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground">Pipeline Value</p>
                    <p className="text-lg font-bold text-primary">{formatCurrency(totalValue)}</p>
                  </div>
                  <div className="w-px h-8 bg-border" />
                  <div className="text-center">
                    <p className="text-xs text-muted-foreground">Won</p>
                    <p className="text-lg font-bold text-success">{formatCurrency(wonValue)}</p>
                  </div>
                </div>

                <div className="crm-toolbar-search">
                  <Search size={16} className="crm-toolbar-search-icon" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search leads..."
                    className="crm-toolbar-search-input w-full sm:w-64"
                  />
                </div>

                {isMobile ? (
                  <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary gap-2" onClick={() => setFiltersOpen(true)}>
                    <Filter size={16} />
                    {activeFilterCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                        {activeFilterCount}
                      </span>
                    )}
                  </Button>
                ) : (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary gap-2">
                        <Filter size={16} />
                        Filter
                        {activeFilterCount > 0 && (
                          <span className="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                            {activeFilterCount}
                          </span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-72 rounded-md p-4 space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-foreground">Filter Pipeline</h3>
                        <p className="text-xs text-muted-foreground">Narrow the board by temperature or source.</p>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-xs font-medium text-muted-foreground">Temperature</Label>
                        <Select value={filterTemperature} onValueChange={setFilterTemperature}>
                          <SelectTrigger className="rounded-md">
                            <SelectValue placeholder="All temperatures" />
                          </SelectTrigger>
                          <SelectContent className="rounded-md">
                            <SelectItem value="all" className="rounded-md">All Temperatures</SelectItem>
                            <SelectItem value="hot" className="rounded-md">Hot</SelectItem>
                            <SelectItem value="warm" className="rounded-md">Warm</SelectItem>
                            <SelectItem value="cold" className="rounded-md">Cold</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-xs font-medium text-muted-foreground">Lead Source</Label>
                        <Select value={filterSource} onValueChange={setFilterSource}>
                          <SelectTrigger className="rounded-md">
                            <SelectValue placeholder="All sources" />
                          </SelectTrigger>
                          <SelectContent className="rounded-md">
                            <SelectItem value="all" className="rounded-md">All Sources</SelectItem>
                            {sourceOptions.map((source) => (
                              <SelectItem key={source} value={source} className="rounded-md">
                                {source}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full justify-center rounded-md"
                        onClick={() => {
                          setFilterTemperature("all");
                          setFilterSource("all");
                        }}
                      >
                        Clear Filters
                      </Button>
                    </PopoverContent>
                  </Popover>
                )}

                <Button
                  className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md gap-2"
                  onClick={() => openAddLeadDialog(null)}
                  size={isMobile ? "icon" : "default"}
                  disabled={!canCreateLeads}
                >
                  <Plus size={18} />
                  {!isMobile && "Add Lead"}
                </Button>
              </div>
            </div>
          </div>
        </header>

        {/* Pipeline Board */}
        <div className="page-shell">
          {/* Pipeline summary (mobile — the shared header hides its stats below md) */}
          <section
            aria-label="Pipeline summary"
            className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border md:hidden"
          >
            {[
              {
                label: "Total Leads",
                value: String(totalLeads),
                hint: `${displayedPipeline.length} stages in view`,
                icon: Users,
                tile: "bg-primary/10 text-primary",
              },
              {
                label: "Pipeline Value",
                value: formatCurrency(totalValue),
                hint: "Across every stage",
                icon: DollarSign,
                tile: "bg-info/10 text-info",
              },
              {
                label: "Won Deals",
                value: String(wonCount),
                hint: `${formatCurrency(wonValue)} closed`,
                icon: Trophy,
                tile: "bg-success/10 text-success",
              },
            ].map((kpi, index) => {
              const KpiIcon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className={cn(
                    "flex items-center gap-3 bg-card px-4 py-3.5",
                    index === 2 && "col-span-2"
                  )}
                >
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-md", kpi.tile)}>
                    <KpiIcon size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{kpi.label}</p>
                    <p className="mt-0.5 truncate text-lg font-bold leading-6 text-foreground">{kpi.value}</p>
                    <p className="truncate text-[11px] leading-4 text-muted-foreground">{kpi.hint}</p>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Pipeline flow (desktop) */}
          <div className="hidden items-center gap-1 overflow-x-auto rounded-card border border-border bg-card px-2.5 py-2.5 md:flex">
            {displayedPipeline.map((stage, index) => {
              const StageIcon = stage.icon;
              return (
                <React.Fragment key={stage.id}>
                  <div className="flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-subtle xl:min-w-0 xl:flex-1">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
                      style={{ backgroundColor: withAlpha(stage.color, 0.12), color: stage.color }}
                    >
                      <StageIcon size={16} />
                    </span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap text-[12.5px] font-semibold leading-4 text-foreground xl:truncate">{stage.name}</span>
                      <span className="block whitespace-nowrap text-[11px] leading-4 text-muted-foreground">
                        {stage.leads.length} {stage.leads.length === 1 ? "lead" : "leads"}
                      </span>
                    </span>
                  </div>
                  {index < displayedPipeline.length - 1 ? <ArrowRight size={14} className="shrink-0 text-border" /> : null}
                </React.Fragment>
              );
            })}
          </div>

          {/* Mobile stage filter */}
          {isMobile ? (
            <div
              role="tablist"
              aria-label="Filter pipeline stages"
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {[
                { id: "all", name: "All Stages", count: totalLeads },
                ...displayedPipeline.map((stage) => ({ id: stage.id, name: stage.name, count: stage.leads.length })),
              ].map((chip) => {
                const active = activeStageFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveStageFilter(chip.id)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground"
                    )}
                  >
                    {chip.name}
                    <span
                      className={cn(
                        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-semibold",
                        active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-subtle text-muted-foreground"
                      )}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {/* Pipeline Columns */}
          {loadError && !loading ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
              <span className="flex-1">Pipeline data could not be loaded.</span>
              <Button size="sm" variant="outline" className="rounded-md" onClick={() => void loadPipeline()}>Retry</Button>
            </div>
          ) : loading ? (
            <div className="space-y-4">
              <ListCardSkeleton rows={3} />
            </div>
          ) : (
            <div className={cn("custom-scrollbar pb-2", isMobile ? "flex flex-col gap-4" : "flex gap-4 overflow-x-auto")}>
              {visiblePipeline.map((stage) => (
                <PipelineColumn
                  key={stage.id}
                  stage={stage}
                  onLeadOpenRecord={handleLeadOpenRecord}
                  onLeadPreview={handleLeadPreview}
                  onLeadEdit={handleLeadEdit}
                  onLeadDelete={handleLeadDelete}
                  onAddLead={handleAddLead}
                  onDropLead={handleDropLead}
                  canCreate={canCreateLeads}
                  canEdit={canUpdateLeads}
                  canDelete={canDeleteLeads}
                  isMobile={isMobile}
                  enableNativeDrag={enableNativePipelineDrag}
                />
              ))}
            </div>
          )}

          {!hasDisplayedLeads && !loading && !loadError && (
            <div className="rounded-xl border border-dashed border-primary/20 bg-card p-6 text-center">
              <p className="text-sm font-medium text-foreground">No leads match your current search or filters.</p>
              <p className="mt-1 text-xs text-muted-foreground">Try clearing the filters or searching with a different name, company, phone, or email.</p>
            </div>
          )}
        </div>
      </main>

      {isMobile && (
        <MobileCreateFab
          onClick={() => openAddLeadDialog(null)}
          ariaLabel="Add Lead"
          className="bg-primary shadow-pop hover:bg-brand-active"
          disabled={!canCreateLeads}
        >
          <Plus size={22} />
        </MobileCreateFab>
      )}

      {/* Lead Detail Slide-over Panel */}
      <AnimatePresence>
        {selectedLead && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-foreground/20 backdrop-blur-sm z-40"
              onClick={() => setSelectedLead(null)}
            />
            <LeadDetailPanel
              lead={selectedLead}
              onClose={() => setSelectedLead(null)}
              onEmail={() => openLeadEmailComposer(selectedLead)}
              onCall={() => handleCallLead(selectedLead)}
              stageColor={selectedLeadStageColor}
            />
          </>
        )}
      </AnimatePresence>

      <LeadFormDialog
        isOpen={isAddLeadDialogOpen}
        onClose={closeAddLeadDialog}
        lead={editingLead}
        onSubmit={handleLeadDialogSubmit}
      />

      <ComposeEmailSheet
        isOpen={Boolean(emailComposerTarget)}
        onClose={() => setEmailComposerTarget(null)}
        defaultRecipientEmail={emailComposerTarget?.to || null}
        defaultRecipientName={emailComposerTarget?.name || null}
        leadId={emailComposerTarget?.leadId}
      />

      <Drawer open={isMobile && filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent className="max-h-[85dvh]">
          <DrawerHeader>
            <DrawerTitle>Filter Pipeline</DrawerTitle>
            <DrawerDescription>Narrow the board by temperature or source.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Temperature</Label>
              <Select value={filterTemperature} onValueChange={setFilterTemperature}>
                <SelectTrigger className="rounded-md">
                  <SelectValue placeholder="All temperatures" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All Temperatures</SelectItem>
                  <SelectItem value="hot" className="rounded-md">Hot</SelectItem>
                  <SelectItem value="warm" className="rounded-md">Warm</SelectItem>
                  <SelectItem value="cold" className="rounded-md">Cold</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Lead Source</Label>
              <Select value={filterSource} onValueChange={setFilterSource}>
                <SelectTrigger className="rounded-md">
                  <SelectValue placeholder="All sources" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All Sources</SelectItem>
                  {sourceOptions.map((source) => (
                    <SelectItem key={source} value={source} className="rounded-md">
                      {source}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter className="border-t bg-card">
            <Button
              variant="outline"
              className="rounded-md"
              onClick={() => {
                setFilterTemperature("all");
                setFilterSource("all");
              }}
            >
              Clear Filters
            </Button>
            <Button className="rounded-md bg-primary hover:bg-brand-active" onClick={() => setFiltersOpen(false)}>
              Apply Filters
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Convert Lead to Deal Dialog */}
      <Dialog open={!!convertingLead} onOpenChange={(open) => { if (!open) handleConvertCancel(); }}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <ArrowRightLeft className="h-5 w-5 text-primary" />
              Convert Lead to Deal
            </DialogTitle>
            <DialogDescription>
              This will create an account, contact, and deal from <strong>{convertingLead?.lead.firstName} {convertingLead?.lead.lastName}</strong>
              {convertingLead?.lead.company && <> at <strong>{convertingLead.lead.company}</strong></>}.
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
                  onClick={() => setConvertClientType("INDIVIDUAL")}
                  className={`p-4 rounded-lg border-2 text-center transition-all ${convertClientType === "INDIVIDUAL"
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border hover:border-border"
                    }`}
                >
                  <User size={24} className={`mx-auto mb-2 ${convertClientType === "INDIVIDUAL" ? "text-primary" : "text-muted-foreground"}`} />
                  <p className={`text-sm font-medium ${convertClientType === "INDIVIDUAL" ? "text-primary" : "text-body-text"}`}>Individual</p>
                  <p className="text-xs text-muted-foreground mt-1">Person / Freelancer</p>
                </button>
                <button
                  type="button"
                  onClick={() => setConvertClientType("COMPANY")}
                  className={`p-4 rounded-lg border-2 text-center transition-all ${convertClientType === "COMPANY"
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border hover:border-border"
                    }`}
                >
                  <Building2 size={24} className={`mx-auto mb-2 ${convertClientType === "COMPANY" ? "text-primary" : "text-muted-foreground"}`} />
                  <p className={`text-sm font-medium ${convertClientType === "COMPANY" ? "text-primary" : "text-body-text"}`}>Company</p>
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
                  <span>Create or link a <strong>{convertClientType === "COMPANY" ? "Company" : "Individual"}</strong> account</span>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  <span>Create or link contact: <strong>{convertingLead?.lead.firstName} {convertingLead?.lead.lastName}</strong></span>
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

            {convertError && (
              <div className="p-3 rounded-lg bg-destructive border border-destructive text-sm text-destructive">{convertError}</div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={handleConvertCancel} disabled={convertLoading}>Cancel</Button>
            <Button
              onClick={handleConvertConfirm}
              disabled={convertLoading}
              className="bg-success hover:bg-success text-success-foreground gap-2"
            >
              {convertLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRightLeft className="h-4 w-4" />}
              {convertLoading ? "Converting..." : "Convert to Deal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Schedule Meeting Dialog (Qualified Prompt) */}
      <Dialog open={meetingDialogOpen} onOpenChange={(open) => { if (!open) handleMeetingCancel(); }}>
        <DialogContent className="sm:max-w-[520px] rounded-xl p-0 overflow-hidden">
          <div className="bg-gradient-to-r from-primary to-info p-6 text-primary-foreground">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold text-primary-foreground flex items-center gap-2">
                <CalendarDays size={22} />
                Schedule Meeting
              </DialogTitle>
              <DialogDescription className="text-white/80 mt-1">
                <span className="font-semibold text-primary-foreground">{qualifyingLead?.lead.firstName} {qualifyingLead?.lead.lastName}</span> has been qualified!
                Schedule a meeting to move forward.
              </DialogDescription>
            </DialogHeader>
          </div>

          <form onSubmit={handleMeetingSchedule} className="p-6 space-y-5">
            {/* Meeting Type */}
            <div>
              <Label className="text-sm font-semibold text-foreground mb-3 block">Meeting Type</Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMeetingType("online")}
                  className={`relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200 ${meetingType === "online"
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border hover:border-border hover:bg-subtle"
                    }`}
                >
                  <div className={`w-12 h-12 rounded-md flex items-center justify-center ${meetingType === "online" ? "bg-primary/10" : "bg-sunken"
                    }`}>
                    <Video size={24} className={meetingType === "online" ? "text-primary" : "text-muted-foreground"} />
                  </div>
                  <span className={`font-semibold text-sm ${meetingType === "online" ? "text-primary" : "text-body-text"
                    }`}>Online Meeting</span>
                  <span className="text-xs text-muted-foreground">Video call / Google Meet</span>
                  {meetingType === "online" && (
                    <div className="absolute top-2 right-2">
                      <CheckCircle2 size={16} className="text-primary" />
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMeetingType("offline")}
                  className={`relative flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200 ${meetingType === "offline"
                    ? "border-warning bg-warning/5 shadow-sm"
                    : "border-border hover:border-border hover:bg-subtle"
                    }`}
                >
                  <div className={`w-12 h-12 rounded-md flex items-center justify-center ${meetingType === "offline" ? "bg-warning/10" : "bg-sunken"
                    }`}>
                    <MapPin size={24} className={meetingType === "offline" ? "text-warning" : "text-muted-foreground"} />
                  </div>
                  <span className={`font-semibold text-sm ${meetingType === "offline" ? "text-warning" : "text-body-text"
                    }`}>Offline Meeting</span>
                  <span className="text-xs text-muted-foreground">In-person / On-site</span>
                  {meetingType === "offline" && (
                    <div className="absolute top-2 right-2">
                      <CheckCircle2 size={16} className="text-warning" />
                    </div>
                  )}
                </button>
              </div>
            </div>

            {/* Meeting Title */}
            <div>
              <Label htmlFor="pipeMeetingTitle" className="text-sm font-medium text-muted-foreground">Meeting Title</Label>
              <Input
                id="pipeMeetingTitle"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                placeholder="e.g. Discovery Call"
                className="mt-1.5 rounded-lg"
              />
            </div>

            {/* Date & Time */}
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label htmlFor="pipeMeetingDate" className="text-sm font-medium text-muted-foreground">Date</Label>
                <Input id="pipeMeetingDate" type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} className="mt-1.5 rounded-lg" required />
              </div>
              <div>
                <Label htmlFor="pipeMeetingTime" className="text-sm font-medium text-muted-foreground">Time</Label>
                <Input id="pipeMeetingTime" type="time" value={meetingTime} onChange={(e) => setMeetingTime(e.target.value)} className="mt-1.5 rounded-lg" required />
              </div>
              <div>
                <Label htmlFor="pipeMeetingDuration" className="text-sm font-medium text-muted-foreground">Duration</Label>
                <select value={meetingDuration} onChange={(e) => setMeetingDuration(e.target.value)} className="mt-1.5 w-full h-10 rounded-lg border border-border px-3 text-sm bg-card">
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="45">45 min</option>
                  <option value="60">1 hour</option>
                  <option value="90">1.5 hours</option>
                  <option value="120">2 hours</option>
                </select>
              </div>
            </div>

            {/* Conditional fields */}
            {meetingType === "online" ? (
              <div>
                <Label htmlFor="pipeMeetingLink" className="text-sm font-medium text-muted-foreground">Meeting Link</Label>
                <div className="relative mt-1.5">
                  <Video size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
                  <Input id="pipeMeetingLink" value={meetingLink} onChange={(e) => setMeetingLink(e.target.value)} placeholder="https://meet.google.com/... (auto if empty)" className="pl-9 rounded-lg" />
                </div>
              </div>
            ) : (
              <div>
                <Label htmlFor="pipeMeetingLoc" className="text-sm font-medium text-muted-foreground">Location</Label>
                <div className="relative mt-1.5" ref={locAutocompleteRef}>
                  <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-warning z-10" />
                  <Input
                    id="pipeMeetingLoc"
                    value={meetingLocation}
                    onChange={(e) => handleLocationChange(e.target.value)}
                    placeholder="Start typing an address..."
                    className="pl-9 rounded-lg"
                    autoComplete="off"
                    required
                  />
                  {showLocSuggestions && locSuggestions.length > 0 && (
                    <div className="absolute z-50 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-48 overflow-y-auto">
                      {locSuggestions.map((s, i) => (
                        <button
                          key={s.placeId || i}
                          type="button"
                          className="w-full text-left px-3 py-2.5 text-sm hover:bg-success/10 transition-colors flex items-center gap-2 border-b last:border-b-0 border-sunken"
                          onClick={() => selectLocSuggestion(s.description)}
                        >
                          <MapPin size={14} className="text-warning flex-shrink-0" />
                          <span className="truncate">{s.description}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <Label htmlFor="pipeMeetingNotes" className="text-sm font-medium text-muted-foreground">Notes (optional)</Label>
              <Textarea id="pipeMeetingNotes" value={meetingNotes} onChange={(e) => setMeetingNotes(e.target.value)} placeholder="Agenda, topics..." rows={2} className="mt-1.5 rounded-lg resize-none" />
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={handleMeetingSkip} className="text-muted-foreground hover:text-body-text">
                Skip for now
              </Button>
              <Button
                type="submit"
                disabled={meetingSubmitting}
                className={`rounded-lg gap-2 text-warning-foreground ${meetingType === "online" ? "bg-primary hover:bg-brand-active" : "bg-warning hover:bg-warning/90"
                  }`}
              >
                {meetingSubmitting ? <RefreshCw size={16} className="animate-spin" /> : meetingType === "online" ? <Video size={16} /> : <MapPin size={16} />}
                {meetingSubmitting ? "Scheduling..." : "Schedule Meeting"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Custom Scrollbar Styles */}
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          height: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: hsl(var(--sunken));
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: hsl(var(--border));
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: hsl(var(--muted-foreground));
        }
      `}</style>
    </div>
  );
};

export default Pipeline;
