import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { pickTagColor } from "./tag-color";
import TplIcon from "@/components/planora/tpl/Icon";
import {
  Avatar as TAvatar,
  Card,
  CardHead,
  Checkbox as TCheckbox,
  Chip,
  CountUp,
  Empty,
  Menu,
  PageHead,
  Progress as TProgress,
  SearchInput,
  Segmented,
  Select as TSelect,
} from "@/components/planora/tpl/ui";
import { AreaChart, Donut } from "@/components/planora/tpl/Charts";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, SRC_COLORS, TONE_COLOR, TplError, TplLoading, TplNotice, TplPage, TplPager, toneOfStatus } from "./tpl-kit";
import { CoachMark } from "@/features/guidance/CoachMark";
import { getLeads, createLead, updateLead, assignLead, deleteLead, updateLeadStatus, checkDuplicates, mergeLeads } from "@/features/leads";
import { getLeadById, getLeadPage, getLeadStatistics, type LeadStatistics } from "@/features/leads/services/leads-service";
import { formatLeadScore, getLeadScorePercent, getStoredLeadScore, getVisibleLeadNotes } from "@/features/leads/lead-presentation";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { LeadStatus, LeadTemperature } from "@/types/lead-contracts";
import { createCalendarEvent } from "@/features/calendar";
import { getEmployees } from "@/features/users";
import api from "@/lib/axios";
import { LeadImportDialog } from "./LeadImportDialog";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { AiInsightBadge, getLeadInsights } from "@/components/ai/AiInsightBadge";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { saveLeadDetailNavigationState } from "@/features/leads/lead-detail-navigation";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import FieldErrorMessage from "@/components/forms/FieldErrorMessage";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { leadPhonePayload } from "@/features/leads/lead-phone-payload";
import {
  getCanadianPostalCodeError,
  getEmailAddressError,
  getPersonNameError,
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
  getPhoneError,
  PHONE_PLACEHOLDER,
} from "@contracts/contact";
import {
  ListCardSkeleton,
  MobileCreateFab,
  PullToRefreshIndicator,
  SwipeActionCard,
  usePullToRefresh,
} from "@/features/clients/components/responsive-helpers";
import {
  Search,
  Plus,
  Filter,
  Download,
  Upload,
  MoreVertical,
  MoreHorizontal,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronUp,
  Eye,
  Pencil,
  Trash2,
  Copy,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Clock,
  Calendar,
  CalendarDays,
  DollarSign,
  Mail,
  Phone,
  MapPin,
  Globe,
  Building2,
  Briefcase,
  User,
  Users,
  UserPlus,
  UserCheck,
  Star,
  StarOff,
  Heart,
  Target,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Settings,
  PieChart,
  BarChart3,
  Activity,
  Sparkles,
  Tag,
  MessageSquare,
  Send,
  ExternalLink,
  Linkedin,
  Twitter,
  Facebook,
  Instagram,
  ArrowRight,
  Flame,
  Thermometer,
  ThermometerSun,
  Snowflake,
  Video,
  Ban,
  PhoneOff,
  MapPinOff,
  CalendarClock,
  FileX2,
  ChevronRight,
  CircleDot,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { AiRepLeadChip, useAiRepEnabled, useAiRepStatuses } from "@/features/ai-rep/components";
import { aiRepApi } from "@/features/ai-rep/services/ai-rep-service";
import { enrollSummary, errorText as aiRepErrorText } from "@/features/ai-rep/ai-rep-format";

// ============================================
// TYPES
// ============================================

interface Lead {
  id: string;
  salutation?: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  gender?: string;
  email: string;
  phone: string;
  mobileNo?: string;
  organization?: string;
  companyName: string;
  jobTitle: string;
  website?: string;
  territory?: string;
  industry?: string;
  companySize?: string;
  annualRevenue?: number;
  useCase?: string;
  leadType?: string;
  buyingIntent?: string;
  purchaseTimeline?: string;
  productInterest?: string;
  numberOfUsers?: number;
  currentSolution?: string;
  teamRegion?: string;
  country?: string;
  location: string;
  leadSourceName: string;
  status: LeadStatus;
  displayScore: number | null;
  temperature: LeadTemperature;
  potentialValue: number;
  currency: string;
  assignedTo?: string;
  assignedToName: string;
  assignedToId?: string;
  leadOwnerType?: "COMPANY" | "EMPLOYEE" | "UNCLASSIFIED";
  leadOwnerEmployeeId?: string;
  leadOwnerName?: string;
  leadSourceId?: string;
  tags?: string[];
  notes?: string;
  converted?: boolean;
  facebookLeadId?: string;
  facebookFormId?: string;
  lostReason?: string;
  lostNotes?: string;
  lastContact?: string;
  nextFollowUp?: string;
  createdAt: string;
  updatedAt?: string;
  avatar?: string;
  socialLinks?: {
    linkedin?: string;
    twitter?: string;
    facebook?: string;
  };

  // ── Stage 1: Property Info ───────────────────────────────────────────
  propertyAddress?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  propertyType?: string;

  // ── Stage 1: Service Request ─────────────────────────────────────────
  serviceType?: string;
  isInsuranceClaim?: string;
  urgencyLevel?: string;
  preferredContactMethod?: string;
  bestTimeToContact?: string;
  issueDescription?: string;

  // ── Stage 2: Verification ────────────────────────────────────────────
  confirmedName?: boolean;
  confirmedPhone?: boolean;
  confirmedEmail?: boolean;
  confirmedAddress?: boolean;
  secondaryPhone?: string;
  spouseCoOwnerName?: string;

  // ── Stage 2: Ownership ───────────────────────────────────────────────
  isHomeowner?: string;
  isDecisionMaker?: string;
  ownershipType?: string;

  // ── Stage 2: Roof Details ────────────────────────────────────────────
  roofAge?: string;
  currentRoofMaterial?: string;
  numberOfStories?: string;
  knownDamageType?: string[];
  damageOccurrenceDate?: string;
  previousRoofWork?: string;
  previousRoofWorkDetails?: string;

  // ── Stage 2: Insurance ───────────────────────────────────────────────
  insuranceCompanyName?: string;
  hasClaimBeenFiled?: string;
  claimNumber?: string;
  adjusterAssigned?: string;
  adjusterName?: string;
  adjusterPhone?: string;
  adjusterEmail?: string;
  adjusterMeetingDate?: string;

  // ── Stage 2: Budget & Timeline ───────────────────────────────────────
  budgetRange?: string;
  workTimeline?: string;
  financingNeeded?: string;
  gettingOtherQuotes?: string;
  numberOfOtherQuotes?: number;
  topPriority?: string;

  // ── Stage 2: HOA ─────────────────────────────────────────────────────
  isHOA?: string;
  hoaRestrictions?: string;

  // ── Stage 2: Sales Assessment ────────────────────────────────────────
  leadScore?: number | null;
  leadScoreScale?: number | null;
  disqualifiedReason?: string;
  nextStep?: string;
  followUpDateTime?: string;
  inspectionAppointmentDate?: string;
  qualificationCallNotes?: string;

  // ── Closure / Inactive State Fields ───────────────────────────────────
  closureReason?: string;
  duplicateOfLeadId?: string;
  closedAt?: string;
  reactivateAt?: string;
}

interface LeadStats {
  totalLeads: number;
  newLeads: number;
  qualifiedLeads: number;
  conversionRate: number;
  totalValue: number;
  avgDealSize: number;
  hotLeads: number;
  coldLeads: number;
}

interface TagOption {
  id: string;
  name: string;
  color?: string | null;
}

type DateTimeFieldParts = {
  date: string;
  hour: string;
  minute: string;
  period: "AM" | "PM";
};

// ============================================
// CONSTANTS & DATA
// ============================================

// Lead sources: fallback icons/colors for dynamic sources loaded from API
const sourceIconMap: Record<string, { icon: any; color: string }> = {
  website: { icon: Globe, color: "hsl(var(--info))" },
  referral: { icon: Users, color: "hsl(var(--success))" },
  linkedin: { icon: Linkedin, color: "#0A66C2" },
  cold_call: { icon: Phone, color: "hsl(var(--warning))" },
  email_campaign: { icon: Mail, color: "hsl(var(--primary))" },
  trade_show: { icon: Building2, color: "#EC4899" },
  social_media: { icon: Twitter, color: "hsl(var(--info))" },
  other: { icon: Target, color: "hsl(var(--muted-foreground))" },
};

const leadStatuses = [
  { id: LeadStatus.NEW, name: "New", color: "hsl(var(--info))", bgColor: "hsl(var(--info) / 0.1)", icon: Sparkles },
  { id: LeadStatus.CONTACTED, name: "Contacted", color: "hsl(var(--primary))", bgColor: "hsl(var(--primary) / 0.1)", icon: Phone },
  { id: LeadStatus.QUALIFIED, name: "Qualified", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: UserCheck },
  { id: LeadStatus.PROPOSAL, name: "Proposal", color: "hsl(var(--primary))", bgColor: "#F0EEFF", icon: Send },
  { id: LeadStatus.NEGOTIATION, name: "Negotiation", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: Clock },
  { id: LeadStatus.WON, name: "Won", color: "hsl(var(--success))", bgColor: "hsl(var(--success) / 0.1)", icon: CheckCircle2 },
  { id: LeadStatus.LOST, name: "Lost", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", icon: AlertCircle },
  // ── Inactive / Closure statuses ──
  { id: LeadStatus.DUPLICATE, name: "Duplicate", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", icon: Copy },
  { id: LeadStatus.UNQUALIFIED, name: "Unqualified", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", icon: Ban },
  { id: LeadStatus.NO_RESPONSE, name: "No Response", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: PhoneOff },
  { id: LeadStatus.OUT_OF_SERVICE_AREA, name: "Out of Area", color: "hsl(var(--accent))", bgColor: "hsl(var(--warning) / 0.1)", icon: MapPinOff },
  { id: LeadStatus.FUTURE_FOLLOW_UP, name: "Future Follow-Up", color: "hsl(var(--primary))", bgColor: "#ECFEFF", icon: CalendarClock },
  { id: LeadStatus.DORMANT_PROPOSAL, name: "Dormant Proposal", color: "hsl(var(--primary))", bgColor: "hsl(var(--primary) / 0.1)", icon: FileX2 },
];

const manualLeadStageOptions = leadStatuses.filter((status) =>
  [
    LeadStatus.NEW,
    LeadStatus.CONTACTED,
    LeadStatus.QUALIFIED,
    LeadStatus.PROPOSAL,
    LeadStatus.NEGOTIATION,
    LeadStatus.WON,
    LeadStatus.LOST,
  ].includes(status.id as LeadStatus)
);

// ============================================
// UTILITY FUNCTIONS
// ============================================

const formatCurrency = (amount: number, currency: string = "CAD"): string => {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
};

const csvEscape = (value: unknown): string => {
  const stringValue = String(value ?? "");
  if (!/[",\n]/.test(stringValue)) {
    return stringValue;
  }

  return `"${stringValue.replace(/"/g, '""')}"`;
};

const downloadCsv = (rows: Array<Array<unknown>>, fileName: string) => {
  const csvContent = rows.map((row) => row.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.URL.revokeObjectURL(url);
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

const normalizeLeadStatusValue = (value?: string | null): LeadStatus => {
  if (!value) return LeadStatus.NEW;

  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const match = leadStatuses.find(
    (status) => status.id === normalized || status.name.toUpperCase().replace(/[\s-]+/g, "_") === normalized
  );

  return (match?.id || LeadStatus.NEW) as LeadStatus;
};

const normalizeLeadTemperatureValue = (value?: string | null): LeadTemperature => {
  if (!value) return LeadTemperature.WARM;

  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (normalized === LeadTemperature.HOT) return LeadTemperature.HOT;
  if (normalized === LeadTemperature.COLD) return LeadTemperature.COLD;
  return LeadTemperature.WARM;
};

const padTwoDigits = (value: number): string => String(value).padStart(2, "0");

const getDateTimeFieldParts = (value?: string | null): DateTimeFieldParts => {
  if (!value) {
    return { date: "", hour: "09", minute: "00", period: "AM" };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { date: "", hour: "09", minute: "00", period: "AM" };
  }

  const hours = parsed.getHours();
  const normalizedHour = hours % 12 || 12;

  return {
    date: `${parsed.getFullYear()}-${padTwoDigits(parsed.getMonth() + 1)}-${padTwoDigits(parsed.getDate())}`,
    hour: padTwoDigits(normalizedHour),
    minute: padTwoDigits(parsed.getMinutes()),
    period: hours >= 12 ? "PM" : "AM",
  };
};

const buildDateTimeIsoValue = (parts: DateTimeFieldParts): string => {
  if (!parts.date) {
    return "";
  }

  const hourNumber = Number(parts.hour);
  const minuteNumber = Number(parts.minute);
  const normalizedHour = Number.isNaN(hourNumber) ? 9 : hourNumber;
  const normalizedMinute = Number.isNaN(minuteNumber) ? 0 : minuteNumber;

  let hour24 = normalizedHour % 12;
  if (parts.period === "PM") {
    hour24 += 12;
  }

  const next = new Date(`${parts.date}T00:00:00`);
  next.setHours(hour24, normalizedMinute, 0, 0);
  return next.toISOString();
};

const formatDate = (dateString: string): string => {
  return new Date(dateString).toLocaleDateString("en-CA", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const getRelativeTime = (dateString: string): string => {
  const date = new Date(dateString);
  const now = new Date();
  const diffInDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

  if (diffInDays === 0) return "Today";
  if (diffInDays === 1) return "Yesterday";
  if (diffInDays < 7) return `${diffInDays} days ago`;
  if (diffInDays < 30) return `${Math.floor(diffInDays / 7)} weeks ago`;
  return formatDate(dateString);
};

const getStatusInfo = (statusId: string) => {
  return leadStatuses.find((s) => s.id === statusId) || leadStatuses[0];
};

/** yyyy-mm-dd in the user's local time zone (toISOString() is UTC and can be a day off). */
const toLocalDateInputValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** Most leads the header "Export CSV" downloads in one file. */
const EXPORT_LEAD_CAP = 5000;

const getSourceInfo = (sourceSlug: string) => {
  const mapping = sourceIconMap[sourceSlug] || sourceIconMap["other"];
  return { id: sourceSlug, name: sourceSlug.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()), icon: mapping.icon, color: mapping.color };
};

const getTemperatureInfo = (temp: string) => {
  switch (temp) {
    case "HOT":
      return { icon: Flame, color: "hsl(var(--destructive))", bg: "hsl(var(--destructive) / 0.1)", label: "Hot" };
    case "WARM":
      return { icon: ThermometerSun, color: "hsl(var(--warning))", bg: "hsl(var(--warning) / 0.1)", label: "Warm" };
    case "COLD":
      return { icon: Snowflake, color: "hsl(var(--info))", bg: "hsl(var(--info) / 0.1)", label: "Cold" };
    default:
      return { icon: Thermometer, color: "hsl(var(--muted-foreground))", bg: "hsl(var(--sunken))", label: "Unknown" };
  }
};

const getInitials = (firstName: string, lastName: string): string => {
  return `${firstName[0]}${lastName[0]}`.toUpperCase();
};

const getScoreColor = (score: number | null | undefined): string => {
  if (score == null) return "hsl(var(--muted-foreground))";
  if (score >= 80) return "hsl(var(--success))";
  if (score >= 60) return "hsl(var(--warning))";
  if (score >= 40) return "hsl(var(--warning))";
  return "hsl(var(--destructive))";
};

// ============================================
// LEAD ROW / CARD (Planora template: Contacts.jsx table row, company card)
// ============================================

const TEMP_TONE: Record<string, string> = { HOT: "red", WARM: "amber", COLD: "blue" };
const TEMP_LABEL: Record<string, string> = { HOT: "Hot", WARM: "Warm", COLD: "Cold" };
const scoreTone = (score: number | null | undefined) =>
  score == null ? "var(--faint)" : score >= 80 ? "var(--green)" : score >= 40 ? "var(--amber)" : "var(--red)";
const leadName = (lead: Lead) => `${lead.firstName || ""} ${lead.lastName || ""}`.trim() || lead.email || "Lead";

type LeadActionProps = {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEmail: () => void;
  onCall: () => void;
  onDuplicate?: () => void;
  onScheduleFollowUp?: () => void;
  onStatusChange: (status: Lead["status"]) => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  aiStatus?: string;
};

const leadMenuItems = (p: LeadActionProps) =>
  [
    { label: "View details", icon: "eye", run: p.onView },
    p.canUpdate ? { label: "Edit", icon: "edit", run: p.onEdit } : null,
    p.canCreate && p.onDuplicate ? { label: "Duplicate", icon: "copy", run: p.onDuplicate } : null,
    "divider",
    { label: "Send email", icon: "mail", run: p.onEmail },
    { label: "Call", icon: "phone", run: p.onCall },
    p.canUpdate && p.onScheduleFollowUp ? { label: "Schedule follow-up", icon: "calendar", run: p.onScheduleFollowUp } : null,
    ...(p.canUpdate
      ? [
          "divider",
          ...manualLeadStageOptions
            .filter((s) => s.id !== p.lead.status)
            .map((s) => ({ label: `Move to ${s.name}`, icon: s.id === "WON" ? "trophy" : s.id === "LOST" ? "close" : "arrowRight", run: () => p.onStatusChange(s.id as Lead["status"]) })),
        ]
      : []),
    ...(p.canDelete ? ["divider", { label: "Delete", icon: "trash", tone: "danger", run: p.onDelete }] : []),
  ].filter(Boolean);

const LeadRow = (p: LeadActionProps & { index: number }) => {
  const { lead } = p;
  const statusInfo = getStatusInfo(lead.status);
  const sourceInfo = getSourceInfo(lead.leadSourceName);
  const name = leadName(lead);
  return (
    <tr
      className={cn("click", p.isSelected && "sel")}
      style={{ "--i": p.index } as React.CSSProperties}
      onClick={p.onView}
      tabIndex={0}
      data-lead-opener={lead.id}
      onKeyDown={(event) => {
        // Only when the row itself has focus, so Enter/Space inside its controls keep working.
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          p.onView();
        }
      }}
    >
      <td className="th-check" onClick={(event) => event.stopPropagation()}>
        <TCheckbox checked={p.isSelected} onChange={p.onSelect} label={`Select ${name}`} />
      </td>
      <td className="td-person">
        <div className="person">
          <TAvatar name={name} hue={hueOf(name)} size={38} />
          <div>
            <strong>{name}</strong>
            <small>{lead.email || "—"}</small>
            {p.aiStatus ? <AiRepLeadChip status={p.aiStatus} /> : null}
          </div>
        </div>
      </td>
      <td className="hide-sm">
        <span className="ct-co">
          <span>
            <strong>{lead.companyName || "—"}</strong>
            <small>{lead.jobTitle || sourceInfo.name}</small>
          </span>
        </span>
      </td>
      <td className="hide-md nowrap">
        {lead.phone ? (
          <a href={`tel:${lead.phone}`} className="muted" onClick={(event) => event.stopPropagation()}>
            {lead.phone}
          </a>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td onClick={(event) => event.stopPropagation()}>
        {p.canUpdate ? (
          <span className="lp-cell-select">
            <TSelect
              value={lead.status}
              label={`Stage for ${name}`}
              onChange={(value: string) => value !== lead.status && p.onStatusChange(value as Lead["status"])}
              options={(manualLeadStageOptions.some((s) => s.id === lead.status) ? manualLeadStageOptions : [statusInfo, ...manualLeadStageOptions]).map((s) => ({ value: s.id, label: s.name }))}
            />
          </span>
        ) : (
          <Chip tone={toneOfStatus(lead.status)} dot>
            {statusInfo.name}
          </Chip>
        )}
      </td>
      <td className="hide-sm">
        <span className="lp-score">
          {lead.displayScore !== null ? <TProgress value={lead.displayScore} color={scoreTone(lead.displayScore)} thin /> : null}
          <b style={{ color: scoreTone(lead.displayScore) }}>{formatLeadScore(lead.leadScore, lead.leadScoreScale)}</b>
          {TEMP_TONE[lead.temperature] ? (
            <Chip tone={TEMP_TONE[lead.temperature]} className="sm">
              {TEMP_LABEL[lead.temperature]}
            </Chip>
          ) : null}
        </span>
      </td>
      <td className="num">{formatCurrency(lead.potentialValue, lead.currency)}</td>
      <td className="hide-md muted nowrap">{lead.leadOwnerName || "Unclassified"}</td>
      <td className="hide-md">
        {lead.assignedTo ? (
          <span className="ct-owner" data-tip={lead.assignedTo}>
            <TAvatar name={lead.assignedTo} hue={hueOf(lead.assignedTo)} size={28} />
          </span>
        ) : (
          <span className="muted">Unassigned</span>
        )}
      </td>
      <td className="muted hide-md nowrap">{getRelativeTime(lead.createdAt)}</td>
      <td className="td-menu" onClick={(event) => event.stopPropagation()}>
        <span className="lp-acts">
          {p.canUpdate ? (
            <button type="button" className="icon-btn sm" onClick={p.onEdit} aria-label={`Edit ${name}`} data-tip="Edit">
              <TplIcon name="edit" size={16} />
            </button>
          ) : null}
          <button type="button" className="icon-btn sm" onClick={p.onEmail} aria-label={`Email ${name}`} data-tip="Send email">
            <TplIcon name="mail" size={16} />
          </button>
          <Menu label={`Actions for ${name}`} items={leadMenuItems(p)} />
        </span>
      </td>
    </tr>
  );
};

const LeadCard = (p: LeadActionProps & { index: number }) => {
  const { lead } = p;
  const statusInfo = getStatusInfo(lead.status);
  const name = leadName(lead);
  const insights = getLeadInsights(lead);
  return (
    <Card
      as="article"
      className={cn("co-card", p.isSelected && "hl")}
      style={{ "--i": p.index, "--lc": TONE_COLOR[toneOfStatus(lead.status)] } as React.CSSProperties}
      role="button"
      tabIndex={0}
      data-lead-opener={lead.id}
      onClick={p.onView}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        p.onView();
      }}
    >
      <span className="co-band" />
      <div className="co-top">
        <TAvatar name={name} hue={hueOf(name)} size={46} />
        <div className="co-name">
          <h4>{name}</h4>
          <small>{[lead.jobTitle, lead.companyName].filter(Boolean).join(" · ") || lead.email || "—"}</small>
        </div>
        <span onClick={(event) => event.stopPropagation()}>
          <TCheckbox checked={p.isSelected} onChange={p.onSelect} label={`Select ${name}`} />
        </span>
        <span onClick={(event) => event.stopPropagation()}>
          <Menu icon="dotsV" size={18} label={`Actions for ${name}`} items={leadMenuItems(p)} />
        </span>
      </div>
      <div className="lp-chips" style={{ margin: "14px 0 0" }}>
        <Chip tone={toneOfStatus(lead.status)} dot>
          {statusInfo.name}
        </Chip>
        {TEMP_TONE[lead.temperature] ? <Chip tone={TEMP_TONE[lead.temperature]}>{TEMP_LABEL[lead.temperature]}</Chip> : null}
        {p.aiStatus ? <AiRepLeadChip status={p.aiStatus} /> : null}
        {(lead.tags || []).slice(0, 3).map((tag) => (
          <Chip key={tag} tone="muted">
            {tag}
          </Chip>
        ))}
        {insights.map((type) => (
          <AiInsightBadge key={type} type={type} />
        ))}
      </div>
      <dl className="co-stats">
        <div>
          <dt>Value</dt>
          <dd>{formatCurrency(lead.potentialValue, lead.currency)}</dd>
        </div>
        <div>
          <dt>Score</dt>
          <dd style={{ color: scoreTone(lead.displayScore) }}>{formatLeadScore(lead.leadScore, lead.leadScoreScale)}</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{getSourceInfo(lead.leadSourceName).name}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>{lead.location || "—"}</dd>
        </div>
      </dl>
      <div className="co-foot">
        <span className="co-owner">
          {lead.assignedTo ? <TAvatar name={lead.assignedTo} hue={hueOf(lead.assignedTo)} size={26} /> : null}
          {lead.assignedTo || "Unassigned"}
        </span>
        <span className="muted">{getRelativeTime(lead.createdAt)}</span>
      </div>
    </Card>
  );
};
const MobileLeadCard = ({
  lead,
  isSelected,
  onSelect,
  onOpen,
  onQualify,
  onArchive,
  canUpdate,
}: {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onQualify: () => void;
  onArchive: () => void;
  canUpdate: boolean;
}) => {
  const statusInfo = getStatusInfo(lead.status);
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;

  const content = (
      <div
        className={cn(
          "rounded-2xl border bg-card p-4 shadow-sm transition-all",
          isSelected
            ? "border-primary ring-2 ring-primary/15"
            : "border-border"
        )}
        onClick={onOpen}
      >
        <div className="flex items-start gap-3">
          <Avatar className="h-12 w-12 border border-card shadow-sm">
            <AvatarImage src={lead.avatar} />
            <AvatarFallback className="bg-subtle text-foreground font-semibold">
              {getInitials(lead.firstName, lead.lastName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-foreground">
                  {lead.firstName} {lead.lastName}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {lead.companyName || "No company"}
                </p>
              </div>
              <Checkbox
                checked={isSelected}
                onCheckedChange={onSelect}
                onClick={(event) => event.stopPropagation()}
                className="mt-0.5 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: statusInfo.color }} />
                {statusInfo.name}
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: tempInfo.bg, color: tempInfo.color }}
              >
                <TempIcon size={12} />
                {tempInfo.label}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-background px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Value</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {formatCurrency(lead.potentialValue, lead.currency)}
                </p>
              </div>
              <div className="rounded-xl bg-background px-3 py-2">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Stage</p>
                <p className="mt-1 text-sm font-semibold text-foreground">{statusInfo.name}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
  );

  return canUpdate ? (
    <SwipeActionCard
      onView={onQualify}
      onDelete={onArchive}
      onLongPress={onSelect}
      primaryLabel="Qualify"
      secondaryLabel="Archive"
      primaryIcon={CheckCircle2}
      secondaryIcon={FileX2}
    >
      {content}
    </SwipeActionCard>
  ) : (
    content
  );
};

// ============================================
// ADD/EDIT LEAD DIALOG
// ============================================

export const LeadFormDialog = ({
  isOpen,
  onClose,
  lead,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  onSubmit: (data: Partial<Lead>) => Promise<boolean>;
}) => {
  const { isMobile } = useIsMobile();
  const canAssignLeads = useCanPerformAction("leads", "assign");
  type LeadFormTab = "basic" | "property" | "service" | "qualification" | "assessment" | "details";

  const [formData, setFormData] = useState({
    salutation: "",
    firstName: "",
    middleName: "",
    lastName: "",
    gender: "",
    email: "",
    phone: "",
    mobileNo: "",
    organization: "",
    companyName: "",
    jobTitle: "",
    website: "",
    territory: "",
    industry: "",
    companySize: "",
    annualRevenue: "",
    useCase: "",
    leadType: "",
    buyingIntent: "",
    purchaseTimeline: "",
    productInterest: "",
    numberOfUsers: "",
    currentSolution: "",
    teamRegion: "",
    country: "",
    location: "",
    source: "website",
    leadSourceId: "",
    leadOwnerType: "COMPANY" as "COMPANY" | "EMPLOYEE" | "UNCLASSIFIED",
    leadOwnerEmployeeId: "self",
    status: LeadStatus.NEW as Lead["status"],
    temperature: LeadTemperature.WARM as Lead["temperature"],
    potentialValue: "",
    assignedToId: "",
    tags: "",
    notes: "",
    converted: false,
    facebookLeadId: "",
    facebookFormId: "",
    lostReason: "",
    lostNotes: "",
    // Stage 1: Property Info
    propertyAddress: "",
    city: "",
    state: "",
    zipCode: "",
    propertyType: "",
    // Stage 1: Service Request
    serviceType: "",
    isInsuranceClaim: "",
    urgencyLevel: "",
    preferredContactMethod: "",
    bestTimeToContact: "",
    issueDescription: "",
    // Stage 2: Verification
    confirmedName: false,
    confirmedPhone: false,
    confirmedEmail: false,
    confirmedAddress: false,
    secondaryPhone: "",
    spouseCoOwnerName: "",
    // Stage 2: Ownership
    isHomeowner: "",
    isDecisionMaker: "",
    ownershipType: "",
    // Stage 2: Roof Details
    roofAge: "",
    currentRoofMaterial: "",
    numberOfStories: "",
    knownDamageType: [] as string[],
    damageOccurrenceDate: "",
    previousRoofWork: "",
    previousRoofWorkDetails: "",
    // Stage 2: Insurance
    insuranceCompanyName: "",
    hasClaimBeenFiled: "",
    claimNumber: "",
    adjusterAssigned: "",
    adjusterName: "",
    adjusterPhone: "",
    adjusterEmail: "",
    adjusterMeetingDate: "",
    // Stage 2: Budget & Timeline
    budgetRange: "",
    workTimeline: "",
    financingNeeded: "",
    gettingOtherQuotes: "",
    numberOfOtherQuotes: "",
    topPriority: "",
    // Stage 2: HOA
    isHOA: "",
    hoaRestrictions: "",
    // Stage 2: Sales Assessment
    leadScore: "",
    disqualifiedReason: "",
    nextStep: "",
    followUpDateTime: "",
    inspectionAppointmentDate: "",
    qualificationCallNotes: "",
  });
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [leadScoreEdited, setLeadScoreEdited] = useState(false);
  const [activeTab, setActiveTab] = useState("basic");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [leadSourceOptions, setLeadSourceOptions] = useState<{ id: string; name: string }[]>([]);
  // What the form held right after opening; closing with different values asks first.
  const initialFormSnapshotRef = useRef<string | null>(null);

  const tabOrder = useMemo<LeadFormTab[]>(
    () => ["basic", "property", "service", "qualification", "assessment", "details"],
    []
  );
  const activeTabIndex = tabOrder.indexOf(activeTab as LeadFormTab);
  const isLastTab = activeTabIndex === tabOrder.length - 1;

  const getTabErrorFields = useCallback((tab: LeadFormTab) => {
    switch (tab) {
      case "basic":
        return ["firstName", "lastName", "phone", "email", "companyName"];
      case "property":
        return ["location", "zipCode", "website"];
      case "service":
        return ["productInterest", "useCase", "numberOfUsers", "currentSolution"];
      case "qualification":
        return ["status", "leadSourceId", "leadType", "buyingIntent", "budgetRange", "purchaseTimeline"];
      case "assessment":
        return ["leadScore", "qualificationCallNotes"];
      case "details":
        return canAssignLeads
          ? ["assignedToId", "potentialValue", "website"]
          : ["potentialValue", "website"];
      default:
        return [];
    }
  }, [canAssignLeads]);

  const getLiveFieldError = useCallback((field: string, value: any, nextFormData: typeof formData): string | null => {
    const stringValue = typeof value === "string" ? value : "";
    const trimmed = stringValue.trim();
    const numberValue = Number(trimmed);

    switch (field) {
      case "firstName":
        return trimmed ? getPersonNameError(trimmed, "First name") : null;
      case "lastName":
        return trimmed ? getPersonNameError(trimmed, "Last name") : null;
      case "spouseCoOwnerName":
        return trimmed ? getPersonNameError(trimmed, "Champion / influencer") : null;
      case "email":
        return trimmed ? getEmailAddressError(trimmed, "Email") : null;
      case "phone":
        return trimmed ? getPhoneError(trimmed, "Phone number") : null;
      case "secondaryPhone":
        return trimmed ? getPhoneError(trimmed, "Secondary phone") : null;
      case "zipCode":
        return trimmed ? getCanadianPostalCodeError(trimmed, "Postal code") : null;
      case "website": {
        if (!trimmed) return null;
        const normalizedWebsite = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
        try {
          new URL(normalizedWebsite);
          return null;
        } catch {
          return "Enter a valid website, for example zodo.ca or https://zodo.ca.";
        }
      }
      case "annualRevenue":
        return trimmed && (Number.isNaN(numberValue) || numberValue < 0)
          ? "Annual revenue must be a number greater than or equal to zero."
          : null;
      case "numberOfUsers":
        return trimmed && (!Number.isInteger(numberValue) || numberValue < 0)
          ? "Number of users must be a whole number."
          : null;
      case "numberOfOtherQuotes":
        if (nextFormData.gettingOtherQuotes !== "Yes" || !trimmed) return null;
        return !Number.isInteger(numberValue) || numberValue < 0 || numberValue > 10
          ? "Number of other vendors must be a whole number between 0 and 10."
          : null;
      case "leadScore":
        return trimmed && (!Number.isInteger(numberValue) || numberValue < 0 || numberValue > 100)
          ? "Lead score must be a whole number between 0 and 100."
          : null;
      case "potentialValue":
        return trimmed && (Number.isNaN(numberValue) || numberValue < 0)
          ? "Potential value must be zero or greater."
          : null;
      case "useCase":
        return trimmed.length > 1000 ? "Use case must be 1000 characters or less." : null;
      case "issueDescription":
        return trimmed.length > 500 ? "Pain point notes must be 500 characters or less." : null;
      default:
        return null;
    }
  }, []);

  const setFieldValue = useCallback((field: string, value: any) => {
    let nextFormDataSnapshot: typeof formData | null = null;

    setFormData((prev) => {
      nextFormDataSnapshot = { ...prev, [field]: value };
      return nextFormDataSnapshot;
    });

    setErrors((prev) => {
      const fieldsToClear = [field];

      if (field === "gettingOtherQuotes" && value !== "Yes") {
        fieldsToClear.push("numberOfOtherQuotes");
      }

      const next = { ...prev };
      fieldsToClear.forEach((item) => {
        delete next[item];
      });

      const fieldError = getLiveFieldError(field, value, nextFormDataSnapshot || formData);
      if (fieldError) {
        next[field] = fieldError;
      }

      return next;
    });
  }, [formData, getLiveFieldError]);

  const updateDateTimeField = useCallback(
    (field: "followUpDateTime", patch: Partial<DateTimeFieldParts>) => {
      setFormData((prev) => {
        const currentParts = getDateTimeFieldParts(prev[field]);
        const nextParts = { ...currentParts, ...patch };

        return {
          ...prev,
          [field]: nextParts.date ? buildDateTimeIsoValue(nextParts) : "",
        };
      });
    },
    []
  );

  const followUpDateTimeParts = useMemo(
    () => getDateTimeFieldParts(formData.followUpDateTime),
    [formData.followUpDateTime]
  );
  const getFieldErrorClass = useCallback(
    (field: string) => (errors[field] ? "border-destructive focus-visible:ring-destructive focus:ring-destructive" : ""),
    [errors]
  );

  const clearFieldError = useCallback((field: string) => {
    setErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }

      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const renderFieldError = (field: string) =>
    errors[field] ? (
      <FieldErrorMessage message={errors[field]} onDismiss={() => clearFieldError(field)} />
    ) : null;

  const validateTab = useCallback((tab: LeadFormTab) => {
    const nextErrors: Record<string, string> = {};

    switch (tab) {
      case "basic": {
        const firstNameError = getPersonNameError(formData.firstName, "First name", { required: true });
        if (firstNameError) {
          nextErrors.firstName = firstNameError;
        }

        const lastNameError = getPersonNameError(formData.lastName, "Last name", { required: true });
        if (lastNameError) {
          nextErrors.lastName = lastNameError;
        }

        // Leads that came in without phone/email/company (import, public forms) can still be
        // edited and saved; the fields stay required for new leads. Mobile counts as the phone.
        const phoneValue = formData.phone.trim() || formData.mobileNo.trim();
        const phoneOptional = Boolean(lead) && !lead?.phone?.trim() && !lead?.mobileNo?.trim();
        const phoneError = phoneValue
          ? getPhoneError(phoneValue, "Phone number")
          : phoneOptional ? null : "Phone number is required.";
        if (phoneError) {
          nextErrors.phone = phoneError;
        }
        const companyOptional = Boolean(lead) && !lead?.companyName?.trim() && !lead?.organization?.trim();
        if (!formData.companyName.trim() && !formData.organization.trim() && !companyOptional) {
          nextErrors.companyName = "Company is required.";
        }

        const emailOptional = Boolean(lead) && !lead?.email?.trim();
        const emailError = formData.email.trim()
          ? getEmailAddressError(formData.email, "Email")
          : emailOptional ? null : "Email is required.";
        if (emailError) {
          nextErrors.email = emailError;
        }

        const secondaryPhoneError = getPhoneError(formData.secondaryPhone, "Secondary phone");
        if (secondaryPhoneError) {
          nextErrors.secondaryPhone = secondaryPhoneError;
        }

        const spouseNameError = getPersonNameError(formData.spouseCoOwnerName, "Champion / influencer");
        if (spouseNameError) {
          nextErrors.spouseCoOwnerName = spouseNameError;
        }
        break;
      }
      case "property":
        if (formData.zipCode.trim()) {
          const postalCodeError = getCanadianPostalCodeError(formData.zipCode, "Postal code");
          if (postalCodeError) {
            nextErrors.zipCode = postalCodeError;
          }
        }
        break;
      case "service":
        if (formData.numberOfUsers.trim()) {
          const seats = Number(formData.numberOfUsers);
          if (!Number.isInteger(seats) || seats < 0) {
            nextErrors.numberOfUsers = "Number of users must be a whole number.";
          }
        }
        if (formData.useCase.trim().length > 1000) {
          nextErrors.useCase = "Use case must be 1000 characters or less.";
        }
        if (formData.issueDescription.trim().length > 500) {
          nextErrors.issueDescription = "Pain point notes must be 500 characters or less.";
        }
        break;
      case "qualification":
        break;
      case "assessment":
        if (formData.leadScore.trim()) {
          const leadScore = Number(formData.leadScore);
          if (!Number.isInteger(leadScore) || leadScore < 0 || leadScore > 100) {
            nextErrors.leadScore = "Lead score must be a whole number between 0 and 100.";
          }
        }
        break;
      case "details":
        if (formData.potentialValue.trim()) {
          const potentialValue = Number(formData.potentialValue);
          if (Number.isNaN(potentialValue) || potentialValue < 0) {
            nextErrors.potentialValue = "Potential value must be zero or greater.";
          }
        }
        if (formData.website.trim()) {
          const normalizedWebsite = /^https?:\/\//i.test(formData.website.trim())
            ? formData.website.trim()
            : `https://${formData.website.trim()}`;
          try {
            new URL(normalizedWebsite);
          } catch {
            nextErrors.website = "Enter a valid website, for example zodo.ca or https://zodo.ca.";
          }
        }
        break;
    }

    return nextErrors;
  }, [formData, lead]);

  const validateAndSetTabErrors = useCallback((tab: LeadFormTab) => {
    const tabErrors = validateTab(tab);

    setErrors((prev) => {
      const next = { ...prev };
      getTabErrorFields(tab).forEach((field) => {
        delete next[field];
      });
      return { ...next, ...tabErrors };
    });

    return Object.keys(tabErrors).length === 0;
  }, [getTabErrorFields, validateTab]);

  const handleNext = useCallback(() => {
    const currentTab = tabOrder[activeTabIndex];
    const nextTab = tabOrder[activeTabIndex + 1];

    if (!currentTab || !nextTab) {
      return;
    }

    if (validateAndSetTabErrors(currentTab)) {
      setActiveTab(nextTab);
    }
  }, [activeTabIndex, tabOrder, validateAndSetTabErrors]);

  const handlePrevious = useCallback(() => {
    const previousTab = tabOrder[activeTabIndex - 1];
    if (previousTab) {
      setActiveTab(previousTab);
    }
  }, [activeTabIndex, tabOrder]);

  const handleTabChange = useCallback((nextValue: string) => {
    const nextTab = nextValue as LeadFormTab;
    const nextTabIndex = tabOrder.indexOf(nextTab);

    if (nextTabIndex === -1 || nextTab === activeTab) {
      return;
    }

    if (nextTabIndex < activeTabIndex) {
      setActiveTab(nextTab);
      return;
    }

    const currentTab = tabOrder[activeTabIndex];
    const immediateNextTab = tabOrder[activeTabIndex + 1];

    if (currentTab && immediateNextTab && validateAndSetTabErrors(currentTab)) {
      setActiveTab(immediateNextTab);
    }
  }, [activeTab, activeTabIndex, tabOrder, validateAndSetTabErrors]);

  // Fetch employees only when the current user can change lead ownership.
  useEffect(() => {
    if (isOpen) {
      if (canAssignLeads) {
        getEmployees()
          .then((emps) => {
            setEmployees(
              emps.map((emp: any) => ({
                id: emp.id,
                name: `${emp.user?.firstName || ""} ${emp.user?.lastName || ""}`.trim() || "Employee",
              }))
            );
          })
          .catch(() => setEmployees([]));
      } else {
        setEmployees([]);
      }

      // Fetch lead sources
      api.get("/lead-sources/active")
        .then((res) => {
          const sources = res.data?.data || [];
          setLeadSourceOptions(sources.map((s: any) => ({ id: s.id, name: s.name })));
        })
        .catch(() => setLeadSourceOptions([]));
    }
  }, [canAssignLeads, isOpen]);

  useEffect(() => {
    // Only (re)fill the form when it opens: resetting on close made the fields visibly
    // clear (and flash errors) during the closing animation.
    if (!isOpen) return;
    setLeadScoreEdited(false);
    let next: typeof formData;
    if (lead) {
      next = {
        salutation: lead.salutation || "",
        firstName: lead.firstName,
        middleName: lead.middleName || "",
        lastName: lead.lastName,
        gender: lead.gender || "",
        email: lead.email,
        phone: lead.phone,
        mobileNo: lead.mobileNo || lead.phone || "",
        organization: lead.organization || lead.companyName || "",
        companyName: lead.companyName || lead.organization || "",
        jobTitle: lead.jobTitle,
        website: lead.website || "",
        territory: lead.territory || "",
        industry: lead.industry || "",
        companySize: lead.companySize || "",
        annualRevenue: lead.annualRevenue?.toString() || "",
        useCase: lead.useCase || "",
        leadType: lead.leadType || "",
        buyingIntent: lead.buyingIntent || "",
        purchaseTimeline: lead.purchaseTimeline || lead.workTimeline || "",
        productInterest: lead.productInterest || "",
        numberOfUsers: lead.numberOfUsers?.toString() || "",
        currentSolution: lead.currentSolution || "",
        teamRegion: lead.teamRegion || lead.territory || "",
        country: lead.country || "",
        location: lead.location || lead.propertyAddress || "",
        source: lead.leadSourceName,
        leadSourceId: lead.leadSourceId || "",
        leadOwnerType: lead.leadOwnerType || "UNCLASSIFIED",
        leadOwnerEmployeeId: lead.leadOwnerEmployeeId || "self",
        status: lead.status,
        temperature: lead.temperature,
        potentialValue: lead.potentialValue.toString(),
        assignedToId: lead.assignedToId || "",
        tags: lead.tags?.join(", ") || "",
        notes: lead.notes || "",
        converted: lead.converted || false,
        facebookLeadId: lead.facebookLeadId || "",
        facebookFormId: lead.facebookFormId || "",
        lostReason: lead.lostReason || "",
        lostNotes: lead.lostNotes || "",
        // Stage 1
        propertyAddress: "",
        city: lead.city || "",
        state: lead.state || "",
        zipCode: lead.zipCode || "",
        propertyType: "",
        serviceType: "",
        isInsuranceClaim: "",
        urgencyLevel: lead.urgencyLevel || "",
        preferredContactMethod: lead.preferredContactMethod || "",
        bestTimeToContact: lead.bestTimeToContact || "",
        issueDescription: lead.issueDescription || "",
        // Stage 2
        confirmedName: lead.confirmedName || false,
        confirmedPhone: lead.confirmedPhone || false,
        confirmedEmail: lead.confirmedEmail || false,
        confirmedAddress: lead.confirmedAddress || false,
        secondaryPhone: lead.secondaryPhone || "",
        spouseCoOwnerName: lead.spouseCoOwnerName || "",
        isHomeowner: lead.isHomeowner || "",
        isDecisionMaker: lead.isDecisionMaker || "",
        ownershipType: lead.ownershipType || "",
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
        budgetRange: lead.budgetRange || "",
        workTimeline: lead.workTimeline || "",
        financingNeeded: lead.financingNeeded || "",
        gettingOtherQuotes: lead.gettingOtherQuotes || "",
        numberOfOtherQuotes: lead.numberOfOtherQuotes?.toString() || "",
        topPriority: lead.topPriority || "",
        isHOA: lead.isHOA || "",
        hoaRestrictions: lead.hoaRestrictions || "",
        leadScore: lead.leadScore?.toString() || "",
        disqualifiedReason: lead.disqualifiedReason || "",
        nextStep: lead.nextStep || "",
        followUpDateTime: lead.followUpDateTime || "",
        inspectionAppointmentDate: "",
        qualificationCallNotes: lead.qualificationCallNotes || "",
      };
    } else {
      next = {
        salutation: "", firstName: "", middleName: "", lastName: "", gender: "", email: "", phone: "", mobileNo: "",
        organization: "", companyName: "", jobTitle: "", website: "", territory: "", industry: "", companySize: "", annualRevenue: "", useCase: "", leadType: "", buyingIntent: "", purchaseTimeline: "", productInterest: "", numberOfUsers: "", currentSolution: "", teamRegion: "", country: "", location: "",
        source: "website", leadSourceId: "", status: LeadStatus.NEW, temperature: LeadTemperature.WARM,
        leadOwnerType: "COMPANY", leadOwnerEmployeeId: "self",
        potentialValue: "", assignedToId: "", tags: "", notes: "",
        converted: false, facebookLeadId: "", facebookFormId: "", lostReason: "", lostNotes: "",
        propertyAddress: "", city: "", state: "", zipCode: "", propertyType: "",
        serviceType: "", isInsuranceClaim: "No", urgencyLevel: "",
        preferredContactMethod: "", bestTimeToContact: "", issueDescription: "",
        confirmedName: false, confirmedPhone: false, confirmedEmail: false, confirmedAddress: false,
        secondaryPhone: "", spouseCoOwnerName: "",
        isHomeowner: "", isDecisionMaker: "", ownershipType: "",
        roofAge: "", currentRoofMaterial: "", numberOfStories: "",
        knownDamageType: [], damageOccurrenceDate: "", previousRoofWork: "", previousRoofWorkDetails: "",
        insuranceCompanyName: "", hasClaimBeenFiled: "", claimNumber: "",
        adjusterAssigned: "", adjusterName: "", adjusterPhone: "", adjusterEmail: "", adjusterMeetingDate: "",
        budgetRange: "", workTimeline: "", financingNeeded: "",
        gettingOtherQuotes: "", numberOfOtherQuotes: "", topPriority: "",
        isHOA: "", hoaRestrictions: "",
        leadScore: "", disqualifiedReason: "", nextStep: "",
        followUpDateTime: "", inspectionAppointmentDate: "", qualificationCallNotes: "",
      };
    }
    setFormData(next);
    // Baseline is the filled-in form, so closing an untouched dialog needs no prompt (UX-037).
    initialFormSnapshotRef.current = JSON.stringify(next);
    setActiveTab("basic");
    setErrors({});
  }, [lead, isOpen]);

  const requestClose = useCallback(async () => {
    if (saving) return;
    const dirty = initialFormSnapshotRef.current !== null && initialFormSnapshotRef.current !== JSON.stringify(formData);
    if (dirty) {
      const discard = await confirmDialog(
        lead ? "Close without saving? Your changes to this lead will be lost." : "Close without saving? The details you entered for this lead will be lost.",
        { title: "Discard unsaved changes?", confirmLabel: "Discard changes", cancelLabel: "Keep editing" },
      );
      if (!discard) return;
    }
    onClose();
  }, [formData, lead, onClose, saving]);

  const submitLeadForm = useCallback(async () => {
    // Guard against a double submit (Enter pressed twice, or Enter plus a click).
    if (savingRef.current) return;
    const combinedErrors: Record<string, string> = {};
    let firstInvalidTab: LeadFormTab | null = null;

    tabOrder.forEach((tab) => {
      const tabErrors = validateTab(tab);
      if (!firstInvalidTab && Object.keys(tabErrors).length > 0) {
        firstInvalidTab = tab;
      }
      Object.assign(combinedErrors, tabErrors);
    });

    setErrors(combinedErrors);

    if (firstInvalidTab) {
      setActiveTab(firstInvalidTab);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const submissionData: Partial<Lead> = {
        ...formData,
        mobileNo: formData.mobileNo || formData.phone,
        phone: formData.phone || formData.mobileNo,
        organization: formData.organization || formData.companyName,
        companyName: formData.companyName || formData.organization,
        potentialValue: parseFloat(formData.potentialValue) || 0,
        annualRevenue: parseFloat(formData.annualRevenue) || undefined,
        numberOfUsers: formData.numberOfUsers ? Number(formData.numberOfUsers) : undefined,
        tags: formData.tags
          .split(",")
          .map((t) => t.trim())
          .filter((t) => t.length > 0),
        numberOfOtherQuotes: formData.numberOfOtherQuotes ? parseInt(formData.numberOfOtherQuotes) : undefined,
        leadScore: formData.leadScore ? parseInt(formData.leadScore) : undefined,
      };

      if (!canAssignLeads) {
        delete submissionData.assignedToId;
        if (lead) {
          delete submissionData.leadOwnerType;
          delete submissionData.leadOwnerEmployeeId;
        }
      }

      // Do not silently label an untouched legacy score as a new 0-100 score.
      if (lead && !leadScoreEdited) delete submissionData.leadScore;
      const didSave = await onSubmit(submissionData);

      if (didSave) {
        onClose();
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [canAssignLeads, formData, lead, leadScoreEdited, onClose, onSubmit, tabOrder, validateTab]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;

    // Enter on an earlier tab moves to the next tab (after validating it), like "Continue".
    if (!isLastTab) {
      handleNext();
      return;
    }

    await submitLeadForm();
  }, [handleNext, isLastTab, submitLeadForm]);

  // Helper for toggling multi-select values (knownDamageType)
  const toggleDamageType = (val: string) => {
    setFormData((prev) => ({
      ...prev,
      knownDamageType: prev.knownDamageType.includes(val)
        ? prev.knownDamageType.filter((v) => v !== val)
        : [...prev.knownDamageType, val],
    }));
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) void requestClose(); }}>
      <DialogContent
        className={cn(
          "overflow-hidden p-0",
          isMobile
            ? "max-h-[92dvh] w-[calc(100vw-16px)] max-w-none rounded-t-[24px] rounded-b-none border-none p-0 sm:max-w-none"
            : "sm:max-w-[780px] rounded-md max-h-[90vh] overflow-y-auto"
        )}
      >
        <div className="p-6 border-b border-border bg-brand-surface sticky top-0 bg-card z-10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {lead ? "Edit Lead" : "Add New Lead"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {lead ? "Update this lead's details" : "Add a new lead and how to reach them"}
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* On mobile the dialog is overflow-hidden, so the form itself must scroll
            (shell.css lets `overflow-y-auto` children of .pl-dialog.p-0 shrink);
            the header stays pinned above and the sticky footer pins to its bottom. */}
        <form
          onSubmit={handleSubmit}
          className={cn("p-6", isMobile && "min-h-0 flex-1 overflow-y-auto overscroll-contain pb-0")}
        >
          <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
            <TabsList className="mb-6 flex w-full flex-wrap gap-1 overflow-x-auto bg-subtle p-1 rounded-md">
              <TabsTrigger value="basic" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Basic Info
              </TabsTrigger>
              <TabsTrigger value="property" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Company
              </TabsTrigger>
              <TabsTrigger value="service" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Requirement
              </TabsTrigger>
              <TabsTrigger value="qualification" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Qualification
              </TabsTrigger>
              <TabsTrigger value="assessment" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Sales Actions
              </TabsTrigger>
              <TabsTrigger value="details" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm">
                Additional Details
              </TabsTrigger>
            </TabsList>

            {/* ── TAB: Basic Info (existing) ─────────────────────────────── */}
            <TabsContent value="basic" className="space-y-4 mt-0">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Salutation</Label>
                  <Input
                    value={formData.salutation}
                    onChange={(e) => setFieldValue("salutation", e.target.value)}
                    placeholder="Mr., Ms., Dr."
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Middle Name</Label>
                  <Input
                    value={formData.middleName}
                    onChange={(e) => setFieldValue("middleName", e.target.value)}
                    placeholder="Middle name"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Gender</Label>
                  <Select value={formData.gender} onValueChange={(val) => setFieldValue("gender", val)}>
                    <SelectTrigger className="h-11 rounded-md">
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="Male" className="rounded-md">Male</SelectItem>
                      <SelectItem value="Female" className="rounded-md">Female</SelectItem>
                      <SelectItem value="Non-binary" className="rounded-md">Non-binary</SelectItem>
                      <SelectItem value="Prefer not to say" className="rounded-md">Prefer not to say</SelectItem>
                      <SelectItem value="Other" className="rounded-md">Other</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">
                    First Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={formData.firstName}
                    onChange={(e) => setFieldValue("firstName", e.target.value)}
                    placeholder="John"
                    required
                    className={cn("h-11 rounded-md", getFieldErrorClass("firstName"))}
                  />
                  {renderFieldError("firstName")}
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">
                    Last Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={formData.lastName}
                    onChange={(e) => setFieldValue("lastName", e.target.value)}
                    placeholder="Doe"
                    required
                    className={cn("h-11 rounded-md", getFieldErrorClass("lastName"))}
                  />
                  {renderFieldError("lastName")}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">
                  Email <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFieldValue("email", e.target.value)}
                    placeholder="john@company.com"
                    required
                    className={cn("h-11 pl-10 rounded-md", getFieldErrorClass("email"))}
                  />
                </div>
                {renderFieldError("email")}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Mobile No.</Label>
                  <div className="relative">
                    <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={formData.mobileNo}
                      onChange={(e) => {
                        setFieldValue("mobileNo", e.target.value);
                        // Mirror into Phone while Phone is empty or still a copy of Mobile; stop once
                        // Phone has been typed by hand (it used to stop after the first key, leaving "(").
                        if (!formData.phone || formData.phone === formData.mobileNo) setFieldValue("phone", e.target.value);
                      }}
                      placeholder={PHONE_PLACEHOLDER}
                      className="h-11 pl-10 rounded-md"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">
                    Phone <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    value={formData.phone}
                    onChange={(e) => setFieldValue("phone", e.target.value)}
                    placeholder={PHONE_PLACEHOLDER}
                    required
                    className={cn("h-11 rounded-md", getFieldErrorClass("phone"))}
                  />
                  {renderFieldError("phone")}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Champion / Influencer</Label>
                <Input
                  value={formData.spouseCoOwnerName}
                  onChange={(e) => setFieldValue("spouseCoOwnerName", e.target.value)}
                  placeholder="Internal champion or buying influencer"
                  className={cn("h-11 rounded-md", getFieldErrorClass("spouseCoOwnerName"))}
                />
                {renderFieldError("spouseCoOwnerName")}
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">
                  Company <span className="text-destructive">*</span>
                </Label>
                <div className="relative">
                  <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={formData.companyName}
                    onChange={(e) => setFieldValue("companyName", e.target.value)}
                    placeholder="Acme Inc."
                    required
                    className={cn("h-11 pl-10 rounded-md", getFieldErrorClass("companyName"))}
                  />
                </div>
                {renderFieldError("companyName")}
              </div>
            </TabsContent>

            {/* ── TAB: Company Info ───────────────────────────────────────── */}
            <TabsContent value="property" className="space-y-4 mt-0">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">
                    Company Name <span className="text-destructive">*</span>
                  </Label>
                  <div className="relative">
                    <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={formData.companyName}
                      onChange={(e) => setFieldValue("companyName", e.target.value)}
                      placeholder="Acme Inc."
                      required
                      className={cn("h-11 pl-10 rounded-md", getFieldErrorClass("companyName"))}
                    />
                  </div>
                  {renderFieldError("companyName")}
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Job Title</Label>
                  <div className="relative">
                    <Briefcase size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={formData.jobTitle}
                      onChange={(e) => setFormData({ ...formData, jobTitle: e.target.value })}
                      placeholder="VP of Sales"
                      className="h-11 pl-10 rounded-md"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">
                  Company Address
                </Label>
                <AddressAutocompleteInput
                  value={formData.location}
                  onValueChange={(value) => setFieldValue("location", value)}
                  onSelectAddress={(details) => {
                    setFormData((current) => ({
                      ...current,
                      location: details.addressLine1 || details.formattedAddress || current.location,
                      city: details.city || current.city,
                      state: details.state || current.state,
                      zipCode: details.postalCode || current.zipCode,
                    }));
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.location;
                      delete next.zipCode;
                      return next;
                    });
                  }}
                  placeholder="123 Business Avenue"
                  className={cn("h-11 rounded-md", getFieldErrorClass("location"))}
                />
                {renderFieldError("location")}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">City</Label>
                  <Input
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    placeholder="Toronto"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">State / Province</Label>
                  <Input
                    value={formData.state}
                    onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                    placeholder="ON"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Postal Code</Label>
                  <Input
                    value={formData.zipCode}
                    onChange={(e) => setFieldValue("zipCode", e.target.value)}
                    placeholder="M5V 2H1"
                    className={cn("h-11 rounded-md", getFieldErrorClass("zipCode"))}
                  />
                  {renderFieldError("zipCode")}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Organization</Label>
                  <Input
                    value={formData.organization}
                    onChange={(e) => {
                      setFieldValue("organization", e.target.value);
                      if (!formData.companyName) setFieldValue("companyName", e.target.value);
                    }}
                    placeholder="Organization name"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Territory</Label>
                  <Input
                    value={formData.territory}
                    onChange={(e) => setFieldValue("territory", e.target.value)}
                    placeholder="Canada, Ontario, GTA..."
                    className="h-11 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Country</Label>
                  <Input
                    value={formData.country}
                    onChange={(e) => setFieldValue("country", e.target.value)}
                    placeholder="Canada"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Team / Region</Label>
                  <Input
                    value={formData.teamRegion}
                    onChange={(e) => {
                      setFieldValue("teamRegion", e.target.value);
                      if (!formData.territory) setFieldValue("territory", e.target.value);
                    }}
                    placeholder="GTA, Ontario, West Coast..."
                    className={cn("h-11 rounded-md", getFieldErrorClass("teamRegion"))}
                  />
                  {renderFieldError("teamRegion")}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Company Size</Label>
                <Select
                  value={formData.companySize}
                  onValueChange={(val) => setFormData({ ...formData, companySize: val })}
                >
                  <SelectTrigger className="h-11 rounded-md">
                    <SelectValue placeholder="Select company size" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {["1-10 employees", "11-50 employees", "51-200 employees", "201-500 employees", "501-1000 employees", "1000+ employees"].map((size) => (
                      <SelectItem key={size} value={size} className="rounded-md">{size}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Industry</Label>
                  <Input
                    value={formData.industry}
                    onChange={(e) => setFieldValue("industry", e.target.value)}
                    placeholder="SaaS, construction, healthcare..."
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Website</Label>
                  <Input
                    value={formData.website}
                    onChange={(e) => setFieldValue("website", e.target.value)}
                    placeholder="https://company.com"
                    className={cn("h-11 rounded-md", getFieldErrorClass("website"))}
                  />
                  {renderFieldError("website")}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Annual Revenue</Label>
                <Input
                  type="number"
                  min="0"
                  value={formData.annualRevenue}
                  onChange={(e) => setFieldValue("annualRevenue", e.target.value)}
                  placeholder="0.00"
                  className="h-11 rounded-md"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Location (General)</Label>
                <AddressAutocompleteInput
                  value={formData.location}
                  onValueChange={(location) => setFormData((current) => ({ ...current, location }))}
                  placeholder="Toronto, ON"
                  className="h-11 rounded-md"
                />
              </div>
            </TabsContent>

            {/* ── TAB: Requirement ─────────────────────────────────────────── */}
            <TabsContent value="service" className="space-y-4 mt-0">
              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Product Interest</Label>
                <Select
                  value={formData.productInterest}
                  onValueChange={(val) => {
                    setFieldValue("productInterest", val);
                  }}
                >
                  <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("productInterest"))}>
                    <SelectValue placeholder="Select product/module" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {["Sales CRM", "Lead Management", "Deals Pipeline", "Sales Inbox", "Sequences", "Reporting & Forecasting", "Customer Success", "Billing & Subscriptions", "Full Suite", "Other"].map((s) => (
                        <SelectItem key={s} value={s} className="rounded-md">{s}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {renderFieldError("productInterest")}
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Use Case / Requirement</Label>
                <Textarea
                  value={formData.useCase}
                  onChange={(e) => setFieldValue("useCase", e.target.value)}
                  placeholder="What sales problem are they trying to solve?"
                  rows={3}
                  className={cn("rounded-md resize-none", getFieldErrorClass("useCase"))}
                />
                {renderFieldError("useCase")}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Number of Users / Seats</Label>
                  <Input
                    type="number"
                    min="0"
                    value={formData.numberOfUsers}
                    onChange={(e) => setFieldValue("numberOfUsers", e.target.value)}
                    placeholder="10"
                    className={cn("h-11 rounded-md", getFieldErrorClass("numberOfUsers"))}
                  />
                  {renderFieldError("numberOfUsers")}
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Current Solution</Label>
                  <Input
                    value={formData.currentSolution}
                    onChange={(e) => {
                      setFieldValue("currentSolution", e.target.value);
                    }}
                    placeholder="HubSpot, Salesforce, spreadsheet..."
                    className="h-11 rounded-md"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Buying Urgency</Label>
                <Select
                  value={formData.urgencyLevel}
                  onValueChange={(val) => setFormData({ ...formData, urgencyLevel: val })}
                >
                  <SelectTrigger className="h-11 rounded-md">
                    <SelectValue placeholder="Select buying urgency" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {["Urgent - this month", "This quarter", "Next quarter", "Just researching"].map((u) => (
                        <SelectItem key={u} value={u} className="rounded-md">{u}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Preferred Contact Method</Label>
                  <Select
                    value={formData.preferredContactMethod}
                    onValueChange={(val) => setFormData({ ...formData, preferredContactMethod: val })}
                  >
                    <SelectTrigger className="h-11 rounded-md">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="Phone Call" className="rounded-md">Phone Call</SelectItem>
                      <SelectItem value="Text" className="rounded-md">Text</SelectItem>
                      <SelectItem value="Email" className="rounded-md">Email</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Best Time to Reach</Label>
                  <Select
                    value={formData.bestTimeToContact}
                    onValueChange={(val) => setFormData({ ...formData, bestTimeToContact: val })}
                  >
                    <SelectTrigger className="h-11 rounded-md">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      {["Morning (8am-12pm)", "Afternoon (12pm-5pm)", "Evening (5pm-8pm)", "Anytime"].map((t) => (
                        <SelectItem key={t} value={t} className="rounded-md">{t}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Pain Points / Current Process</Label>
                <Textarea
                  value={formData.issueDescription}
                  onChange={(e) => setFieldValue("issueDescription", e.target.value)}
                  placeholder="Current tools, manual process, reporting gaps, follow-up problems..."
                  rows={3}
                  className={cn("rounded-md resize-none", getFieldErrorClass("issueDescription"))}
                />
                {renderFieldError("issueDescription")}
                <p className="text-xs text-muted-foreground">Max 500 characters</p>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">How Did You Hear About Us?</Label>
                <Select
                  value={formData.source}
                  onValueChange={(val) => setFormData({ ...formData, source: val })}
                >
                  <SelectTrigger className="h-11 rounded-md">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    {Object.entries(sourceIconMap).map(([key, { icon: Icon, color }]) => (
                      <SelectItem key={key} value={key} className="rounded-md">
                        <div className="flex items-center gap-2">
                          <Icon size={14} style={{ color }} />
                          {key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </TabsContent>

            {/* ── TAB: Qualification ──────────────────────────────────────── */}
            <TabsContent value="qualification" className="space-y-6 mt-0">
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-3">Lead Qualification</h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Lead Status</Label>
                    <Select value={formData.status} onValueChange={(val) => setFormData({ ...formData, status: val as Lead["status"] })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select status" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {leadStatuses.map((status) => (
                          <SelectItem key={status.id} value={status.id} className="rounded-md">{status.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Lead Source</Label>
                    <Select value={formData.leadSourceId} onValueChange={(val) => setFormData({ ...formData, leadSourceId: val })}>
                      <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("leadSourceId"))}><SelectValue placeholder="Select source" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {leadSourceOptions.map((src) => (
                          <SelectItem key={src.id} value={src.id} className="rounded-md">{src.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {renderFieldError("leadSourceId")}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Lead Type</Label>
                    <Select value={formData.leadType} onValueChange={(val) => setFormData({ ...formData, leadType: val })}>
                      <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("leadType"))}><SelectValue placeholder="Inbound or outbound" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Inbound" className="rounded-md">Inbound</SelectItem>
                        <SelectItem value="Outbound" className="rounded-md">Outbound</SelectItem>
                      </SelectContent>
                    </Select>
                    {renderFieldError("leadType")}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Buying Intent</Label>
                    <Select
                      value={formData.buyingIntent}
                      onValueChange={(val) => {
                        setFieldValue("buyingIntent", val);
                        setFieldValue("temperature", val === "High" ? LeadTemperature.HOT : val === "Low" ? LeadTemperature.COLD : LeadTemperature.WARM);
                      }}
                    >
                      <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("buyingIntent"))}><SelectValue placeholder="Select intent" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Low" className="rounded-md">Low</SelectItem>
                        <SelectItem value="Medium" className="rounded-md">Medium</SelectItem>
                        <SelectItem value="High" className="rounded-md">High</SelectItem>
                      </SelectContent>
                    </Select>
                    {renderFieldError("buyingIntent")}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Budget Range</Label>
                    <Select value={formData.budgetRange} onValueChange={(val) => setFormData({ ...formData, budgetRange: val })}>
                      <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("budgetRange"))}><SelectValue placeholder="Select budget" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["Under $500/mo", "$500 - $1,500/mo", "$1,500 - $5,000/mo", "$5,000+/mo", "Annual budget approved", "Not Sure"].map((b) => (
                          <SelectItem key={b} value={b} className="rounded-md">{b}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {renderFieldError("budgetRange")}
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Purchase Timeline</Label>
                    <Select
                      value={formData.purchaseTimeline}
                      onValueChange={(val) => {
                        setFieldValue("purchaseTimeline", val);
                        setFieldValue("workTimeline", val);
                      }}
                    >
                      <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("purchaseTimeline"))}><SelectValue placeholder="Select timeline" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["Immediate", "1-3 months", "3-6 months", "6+ months", "Just researching"].map((t) => (
                          <SelectItem key={t} value={t} className="rounded-md">{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {renderFieldError("purchaseTimeline")}
                  </div>
                </div>
              </div>

              {/* Verification Checkboxes */}
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-3">Verify Contact Information</h4>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { key: "confirmedName" as const, label: "Name Confirmed" },
                    { key: "confirmedPhone" as const, label: "Phone Confirmed" },
                    { key: "confirmedEmail" as const, label: "Email Confirmed" },
                    { key: "confirmedAddress" as const, label: "Address Confirmed" },
                  ].map((item) => (
                    <label key={item.key} className="flex items-center gap-2 p-2 rounded-md hover:bg-background cursor-pointer">
                      <Checkbox
                        checked={formData[item.key]}
                        onCheckedChange={(checked) => setFormData({ ...formData, [item.key]: !!checked })}
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                      <span className="text-sm text-muted-foreground">{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Buying Authority */}
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-3">Buying Authority</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Contact Role</Label>
                    <Select value={formData.isHomeowner} onValueChange={(val) => setFormData({ ...formData, isHomeowner: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Yes" className="rounded-md">Primary Buyer</SelectItem>
                        <SelectItem value="No" className="rounded-md">Influencer</SelectItem>
                        <SelectItem value="Tenant" className="rounded-md">Evaluator</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Are You the Decision Maker?</Label>
                    <Select value={formData.isDecisionMaker} onValueChange={(val) => setFormData({ ...formData, isDecisionMaker: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Yes" className="rounded-md">Yes</SelectItem>
                        <SelectItem value="No" className="rounded-md">No</SelectItem>
                        <SelectItem value="Need Spouse Approval" className="rounded-md">Needs Team Approval</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Budget & Timeline */}
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-3">Budget & Timeline</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Budget Range</Label>
                    <Select value={formData.budgetRange} onValueChange={(val) => setFormData({ ...formData, budgetRange: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["Under $500/mo", "$500 - $1,500/mo", "$1,500 - $5,000/mo", "$5,000+/mo", "Annual budget approved", "Not Sure"].map((b) => (
                          <SelectItem key={b} value={b} className="rounded-md">{b}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Buying Timeline</Label>
                    <Select value={formData.workTimeline} onValueChange={(val) => setFormData({ ...formData, workTimeline: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["This week", "This month", "This quarter", "Next quarter", "Flexible / Just Exploring"].map((t) => (
                          <SelectItem key={t} value={t} className="rounded-md">{t}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Subscription Approved?</Label>
                    <Select value={formData.financingNeeded} onValueChange={(val) => setFormData({ ...formData, financingNeeded: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Yes" className="rounded-md">Yes</SelectItem>
                        <SelectItem value="No" className="rounded-md">No</SelectItem>
                        <SelectItem value="Maybe" className="rounded-md">Maybe</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Evaluating Other Vendors?</Label>
                    <Select value={formData.gettingOtherQuotes} onValueChange={(val) => setFieldValue("gettingOtherQuotes", val)}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="Yes" className="rounded-md">Yes</SelectItem>
                        <SelectItem value="No" className="rounded-md">No</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-sm font-medium text-muted-foreground">Top Priority</Label>
                    <Select value={formData.topPriority} onValueChange={(val) => setFormData({ ...formData, topPriority: val })}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["Price", "Ease of Use", "Integrations", "Automation", "Reporting", "Support", "Implementation Speed"].map((p) => (
                          <SelectItem key={p} value={p} className="rounded-md">{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {formData.gettingOtherQuotes === "Yes" && (
                  <div className="space-y-2 mt-4">
                    <Label className="text-sm font-medium text-muted-foreground">How Many Vendors?</Label>
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={formData.numberOfOtherQuotes}
                      onChange={(e) => setFieldValue("numberOfOtherQuotes", e.target.value)}
                      placeholder="1-10"
                      className={cn("h-11 rounded-md w-32", getFieldErrorClass("numberOfOtherQuotes"))}
                    />
                    {renderFieldError("numberOfOtherQuotes")}
                  </div>
                )}
              </div>

              {/* Procurement */}
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-3">Procurement</h4>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Procurement Review?</Label>
                  <Select value={formData.isHOA} onValueChange={(val) => setFormData({ ...formData, isHOA: val })}>
                    <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="Yes" className="rounded-md">Yes</SelectItem>
                      <SelectItem value="No" className="rounded-md">No</SelectItem>
                      <SelectItem value="Not Sure" className="rounded-md">Not Sure</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {formData.isHOA === "Yes" && (
                  <div className="space-y-2 mt-4">
                    <Label className="text-sm font-medium text-muted-foreground">Procurement Notes</Label>
                    <Textarea
                      value={formData.hoaRestrictions}
                      onChange={(e) => setFormData({ ...formData, hoaRestrictions: e.target.value })}
                      placeholder="Security review, legal approval, procurement process..."
                      rows={2}
                      className="rounded-md resize-none"
                    />
                  </div>
                )}
              </div>
            </TabsContent>

            {/* ── TAB: Sales Assessment ───────────────────────────────────── */}
            <TabsContent value="assessment" className="space-y-4 mt-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Lead Score (0-100)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={formData.leadScore}
                    onChange={(e) => { setLeadScoreEdited(true); setFieldValue("leadScore", e.target.value); }}
                    placeholder="Not scored"
                    className={cn("h-11 rounded-md", getFieldErrorClass("leadScore"))}
                  />
                  {renderFieldError("leadScore")}
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Next Step</Label>
                  <Select value={formData.nextStep} onValueChange={(val) => setFormData({ ...formData, nextStep: val })}>
                    <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select next step" /></SelectTrigger>
                    <SelectContent className="rounded-md">
                      {["Schedule Discovery Call", "Book Demo", "Send Proposal", "Start Trial", "Follow Up Later", "Nurture", "Disqualify"].map((s) => (
                        <SelectItem key={s} value={s} className="rounded-md">{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <Label className="text-sm font-medium text-muted-foreground">Follow-Up Date</Label>
                  <div className="grid grid-cols-[minmax(132px,1fr)_64px_64px_74px] gap-2">
                    <Input
                      type="date"
                      value={followUpDateTimeParts.date}
                      onChange={(e) => updateDateTimeField("followUpDateTime", { date: e.target.value })}
                      className="h-11 min-w-0 rounded-md"
                    />
                    <Select
                      value={followUpDateTimeParts.hour}
                      onValueChange={(value) => updateDateTimeField("followUpDateTime", { hour: value })}
                      disabled={!followUpDateTimeParts.date}
                    >
                      <SelectTrigger className="h-11 w-full rounded-md px-2">
                        <SelectValue placeholder="Hour" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {Array.from({ length: 12 }, (_, index) => padTwoDigits(index + 1)).map((hour) => (
                          <SelectItem key={hour} value={hour} className="rounded-md">
                            {hour}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={followUpDateTimeParts.minute}
                      onValueChange={(value) => updateDateTimeField("followUpDateTime", { minute: value })}
                      disabled={!followUpDateTimeParts.date}
                    >
                      <SelectTrigger className="h-11 w-full rounded-md px-2">
                        <SelectValue placeholder="Min" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        {["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"].map((minute) => (
                          <SelectItem key={minute} value={minute} className="rounded-md">
                            {minute}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={followUpDateTimeParts.period}
                      onValueChange={(value) => updateDateTimeField("followUpDateTime", { period: value as "AM" | "PM" })}
                      disabled={!followUpDateTimeParts.date}
                    >
                      <SelectTrigger className="h-11 w-full rounded-md px-2">
                        <SelectValue placeholder="AM/PM" />
                      </SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="AM" className="rounded-md">AM</SelectItem>
                        <SelectItem value="PM" className="rounded-md">PM</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Disqualified Reason</Label>
                <Select value={formData.disqualifiedReason} onValueChange={(val) => setFormData({ ...formData, disqualifiedReason: val })}>
                  <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Only if disqualified" /></SelectTrigger>
                  <SelectContent className="rounded-md">
                    {["No Budget", "No Authority", "No Need", "Bad Fit", "Unresponsive", "Chose Competitor", "Other"].map((r) => (
                      <SelectItem key={r} value={r} className="rounded-md">{r}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">
                  Qualification Notes
                </Label>
                <Textarea
                  value={formData.qualificationCallNotes}
                  onChange={(e) => setFieldValue("qualificationCallNotes", e.target.value)}
                  placeholder="Discovery notes, buying committee, objections, next action..."
                  rows={4}
                  className={cn("rounded-md resize-none", getFieldErrorClass("qualificationCallNotes"))}
                />
                {renderFieldError("qualificationCallNotes")}
              </div>
            </TabsContent>

            {/* ── TAB: Additional Details (existing — status/temp/value/assignee) ── */}
            <TabsContent value="details" className="space-y-4 mt-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(val) => setFormData({ ...formData, status: val as Lead["status"] })}
                  >
                    <SelectTrigger className="h-11 rounded-md">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      {leadStatuses.map((status) => (
                        <SelectItem key={status.id} value={status.id} className="rounded-md">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: status.color }}
                            />
                            {status.name}
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Temperature</Label>
                  <Select
                    value={formData.temperature}
                    onValueChange={(val) => setFormData({ ...formData, temperature: val as Lead["temperature"] })}
                  >
                    <SelectTrigger className="h-11 rounded-md">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="hot" className="rounded-md">
                        <div className="flex items-center gap-2">
                          <Flame size={14} className="text-destructive" /> Hot
                        </div>
                      </SelectItem>
                      <SelectItem value="warm" className="rounded-md">
                        <div className="flex items-center gap-2">
                          <ThermometerSun size={14} className="text-warning" /> Warm
                        </div>
                      </SelectItem>
                      <SelectItem value="cold" className="rounded-md">
                        <div className="flex items-center gap-2">
                          <Snowflake size={14} className="text-info" /> Cold
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Potential Value</Label>
                <div className="relative">
                  <DollarSign size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="number"
                    value={formData.potentialValue}
                    onChange={(e) => setFieldValue("potentialValue", e.target.value)}
                    placeholder="50000"
                    className={cn("h-11 pl-10 rounded-md", getFieldErrorClass("potentialValue"))}
                  />
                </div>
                {renderFieldError("potentialValue")}
              </div>

              {(!lead || canAssignLeads) && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Lead Owner</Label>
                  <Select value={formData.leadOwnerType} onValueChange={(value) => setFormData((current) => ({
                    ...current, leadOwnerType: value as typeof current.leadOwnerType,
                    leadOwnerEmployeeId: value === "EMPLOYEE" ? current.leadOwnerEmployeeId : "self",
                  }))}>
                    <SelectTrigger className="h-11 rounded-md"><SelectValue /></SelectTrigger>
                    <SelectContent className="rounded-md">
                      {lead && formData.leadOwnerType === "UNCLASSIFIED" && <SelectItem value="UNCLASSIFIED">Unclassified</SelectItem>}
                      <SelectItem value="COMPANY">Company</SelectItem>
                      <SelectItem value="EMPLOYEE">Employee-sourced</SelectItem>
                    </SelectContent>
                  </Select>
                  {formData.leadOwnerType === "EMPLOYEE" && canAssignLeads && (
                    <Select value={formData.leadOwnerEmployeeId} onValueChange={(value) => setFormData((current) => ({ ...current, leadOwnerEmployeeId: value }))}>
                      <SelectTrigger className="h-11 rounded-md"><SelectValue placeholder="Select sourcing employee" /></SelectTrigger>
                      <SelectContent className="rounded-md">
                        <SelectItem value="self">Myself</SelectItem>
                        {employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}

              {canAssignLeads ? (
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Assigned To</Label>
                  <Select
                    value={formData.assignedToId}
                    onValueChange={(val) => setFormData({ ...formData, assignedToId: val })}
                  >
                    <SelectTrigger className={cn("h-11 rounded-md", getFieldErrorClass("assignedToId"))}>
                      <div className="flex items-center gap-2">
                        <Users size={16} className="text-muted-foreground" />
                        <SelectValue placeholder="Select employee" />
                      </div>
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="unassigned" className="rounded-md">
                        <span className="text-muted-foreground">Unassigned</span>
                      </SelectItem>
                      {employees.map((emp) => (
                        <SelectItem key={emp.id} value={emp.id} className="rounded-md">
                          {emp.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {renderFieldError("assignedToId")}
                </div>
              ) : (
                <div className="space-y-2" role="note" aria-label="Lead assignment permission required">
                  <Label className="text-sm font-medium text-muted-foreground">Assigned To</Label>
                  <div className="flex min-h-11 items-center gap-3 rounded-md border border-border bg-background px-3 py-2">
                    <Users size={16} className="shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="truncate text-sm text-muted-foreground">
                        {lead?.assignedToName || lead?.assignedTo || "Automatic assignment"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Lead assignment permission is required to change ownership.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Marketing Lead Source</Label>
                <Select
                  value={formData.leadSourceId}
                  onValueChange={(val) => setFormData({ ...formData, leadSourceId: val })}
                >
                  <SelectTrigger className="h-11 rounded-md">
                    <div className="flex items-center gap-2">
                      <Target size={16} className="text-muted-foreground" />
                      <SelectValue placeholder="Select source" />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    <SelectItem value="none" className="rounded-md">
                      <span className="text-muted-foreground">No Source</span>
                    </SelectItem>
                    {leadSourceOptions.map((src) => (
                      <SelectItem key={src.id} value={src.id} className="rounded-md">
                        {src.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="flex items-center gap-2 rounded-md border border-border p-3 text-sm text-muted-foreground">
                  <Checkbox
                    checked={formData.converted}
                    onCheckedChange={(checked) => setFieldValue("converted", !!checked)}
                  />
                  Converted
                </label>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Lost Reason</Label>
                  <Input
                    value={formData.lostReason}
                    onChange={(e) => setFieldValue("lostReason", e.target.value)}
                    placeholder="Budget, timing, no fit..."
                    className="h-11 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Facebook Lead ID</Label>
                  <Input
                    value={formData.facebookLeadId}
                    onChange={(e) => setFieldValue("facebookLeadId", e.target.value)}
                    placeholder="Facebook lead identifier"
                    className="h-11 rounded-md"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Facebook Form ID</Label>
                  <Input
                    value={formData.facebookFormId}
                    onChange={(e) => setFieldValue("facebookFormId", e.target.value)}
                    placeholder="Facebook form identifier"
                    className="h-11 rounded-md"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Lost Notes</Label>
                <Textarea
                  value={formData.lostNotes}
                  onChange={(e) => setFieldValue("lostNotes", e.target.value)}
                  placeholder="Why this lead was lost or paused"
                  rows={3}
                  className="rounded-md resize-none"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Tags</Label>
                <div className="relative">
                  <Tag size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={formData.tags}
                    onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                    placeholder="enterprise, priority, tech"
                    className="h-11 pl-10 rounded-md"
                  />
                </div>
                <p className="text-xs text-muted-foreground">Separate tags with commas</p>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Notes</Label>
                <Textarea
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Add any relevant notes about this lead..."
                  rows={3}
                  className="rounded-md resize-none"
                />
              </div>
            </TabsContent>
          </Tabs>

          <DialogFooter className={cn("gap-3 pt-6 sm:justify-between", isMobile && "sticky bottom-0 -mx-6 -mb-6 border-t bg-card px-6 py-4")}>
            <Button type="button" variant="outline" onClick={() => void requestClose()} className="rounded-md">
              Cancel
            </Button>
            {activeTabIndex > 0 && (
              <Button type="button" variant="outline" onClick={handlePrevious} className="rounded-md">
                Previous
              </Button>
            )}
            {!isLastTab && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void submitLeadForm()}
                disabled={saving}
                className="rounded-md"
                title="Save the lead now and skip the remaining tabs (they are optional)"
              >
                {lead ? "Save now" : "Save lead now"}
              </Button>
            )}
            {/* The only submit button: Enter in a field submits the form (UX-150), which
                continues to the next tab or saves on the last one via handleSubmit. */}
            <Button
              type="submit"
              disabled={saving}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              {saving ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" />
                  Saving...
                </>
              ) : !isLastTab ? (
                <>
                  Continue
                  <ArrowRight size={16} className="ml-2" />
                </>
              ) : (
                <>
                  {lead ? <Check size={16} className="mr-2" /> : <Plus size={16} className="mr-2" />}
                  {lead ? "Save Changes" : "Create Lead"}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// LEAD DETAILS DIALOG
// ============================================

const LeadDetailsDialog = ({
  isOpen,
  onClose,
  lead,
  onEdit,
  onStatusChange,
  canEdit,
}: {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  onEdit: () => void;
  onStatusChange: (status: Lead["status"]) => void;
  canEdit: boolean;
}) => {
  if (!lead) return null;

  const statusInfo = getStatusInfo(lead.status);
  const sourceInfo = getSourceInfo(lead.leadSourceName);
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;
  const SourceIcon = sourceInfo.icon;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="relative p-6 border-b border-border /10 via-transparent/10">
          <div className="flex items-start gap-4">
            <div className="relative">
              <Avatar className="h-16 w-16 border-2 border-card shadow-card">
                <AvatarImage src={lead.avatar} />
                <AvatarFallback className="bg-subtle/70 text-foreground font-bold text-lg">
                  {getInitials(lead.firstName, lead.lastName)}
                </AvatarFallback>
              </Avatar>
              <div
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center border-2 border-card"
                style={{ backgroundColor: sourceInfo.color }}
              >
                <SourceIcon size={12} className="text-foreground" />
              </div>
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <h2 className="text-xl font-bold text-foreground">
                  {lead.firstName} {lead.lastName}
                </h2>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
                  style={{ backgroundColor: tempInfo.bg, color: tempInfo.color }}
                >
                  <TempIcon size={12} />
                  {tempInfo.label}
                </span>
              </div>
              <p className="text-muted-foreground">{lead.jobTitle}</p>
              <p className="text-sm text-muted-foreground">{lead.companyName}</p>
            </div>
            <span
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium"
              style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: statusInfo.color }} />
              {statusInfo.name}
            </span>
          </div>
        </div>

        <div className="page-shell">
          {/* Score & Value */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-2">Lead Score</p>
              <div className="flex items-center gap-3">
                <span
                  className="text-lg font-bold break-words"
                  style={{ color: getScoreColor(lead.displayScore) }}
                >
                  {formatLeadScore(lead.leadScore, lead.leadScoreScale)}
                </span>
                <div className="flex-1">
                  {lead.displayScore !== null && <div className="w-full h-2 bg-border rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${lead.displayScore}%`,
                        backgroundColor: getScoreColor(lead.displayScore),
                      }}
                    />
                  </div>}
                </div>
              </div>
            </div>
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-2">Potential Value</p>
              <span className="text-3xl font-bold text-foreground">
                {formatCurrency(lead.potentialValue, lead.currency)}
              </span>
            </div>
          </div>

          {/* Contact Info */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Contact Information</h3>
            <div className="grid grid-cols-2 gap-3">
              <a
                href={`mailto:${lead.email}`}
                className="flex items-center gap-3 p-3 bg-background rounded-md hover:bg-brand-hover transition-colors"
              >
                <div className="w-10 h-10 rounded-md bg-info/10 flex items-center justify-center">
                  <Mail size={18} className="text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground">Email</p>
                  <p className="text-sm font-medium text-foreground truncate">{lead.email}</p>
                </div>
              </a>
              <a
                href={`tel:${lead.phone}`}
                className="flex items-center gap-3 p-3 bg-background rounded-md hover:bg-brand-hover transition-colors"
              >
                <div className="w-10 h-10 rounded-md bg-success/10 flex items-center justify-center">
                  <Phone size={18} className="text-success" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground">Phone</p>
                  <p className="text-sm font-medium text-foreground truncate">{lead.phone}</p>
                </div>
              </a>
              <div className="flex items-center gap-3 p-3 bg-background rounded-md">
                <div className="w-10 h-10 rounded-md bg-primary flex items-center justify-center">
                  <MapPin size={18} className="text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground">Location</p>
                  <p className="text-sm font-medium text-foreground truncate">{lead.location}</p>
                </div>
              </div>
              {lead.website && (
                <a
                  href={lead.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 p-3 bg-background rounded-md hover:bg-brand-hover transition-colors"
                >
                  <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
                    <Globe size={18} className="text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-muted-foreground">Website</p>
                    <p className="text-sm font-medium text-foreground truncate">{lead.website}</p>
                  </div>
                  <ExternalLink size={14} className="text-muted-foreground" />
                </a>
              )}
            </div>
          </div>

          {/* Social Links */}
          {lead.socialLinks && Object.keys(lead.socialLinks).length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Social Profiles</h3>
              <div className="flex items-center gap-2">
                {lead.socialLinks.linkedin && (
                  <a
                    href={lead.socialLinks.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 bg-[#0A66C2]/10 rounded-md hover:bg-[#0A66C2]/20 transition-colors"
                  >
                    <Linkedin size={20} className="text-[#0A66C2]" />
                  </a>
                )}
                {lead.socialLinks.twitter && (
                  <a
                    href={lead.socialLinks.twitter}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 bg-[#1DA1F2]/10 rounded-md hover:bg-[#1DA1F2]/20 transition-colors"
                  >
                    <Twitter size={20} className="text-[#1DA1F2]" />
                  </a>
                )}
                {lead.socialLinks.facebook && (
                  <a
                    href={lead.socialLinks.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 bg-[#1877F2]/10 rounded-md hover:bg-[#1877F2]/20 transition-colors"
                  >
                    <Facebook size={20} className="text-[#1877F2]" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Lead Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-1">Lead Source</p>
              <div className="flex items-center gap-2">
                <SourceIcon size={16} style={{ color: sourceInfo.color }} />
                <span className="font-medium text-foreground">{sourceInfo.name}</span>
              </div>
            </div>
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-1">Assigned To</p>
              <div className="flex items-center gap-2">
                {lead.assignedTo ? (
                  <>
                    <Avatar className="h-5 w-5">
                      <AvatarFallback className="text-xs bg-border">{lead.assignedTo.split(" ").map((n: string) => n[0]).join("")}</AvatarFallback>
                    </Avatar>
                    <span className="font-medium text-foreground">{lead.assignedTo}</span>
                  </>
                ) : (
                  <span className="font-medium text-muted-foreground italic">Unassigned</span>
                )}
              </div>
            </div>
          </div>

          {/* Follow-up Dates */}
          {(lead.lastContact || lead.nextFollowUp) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {lead.lastContact && (
                <div className="p-4 bg-background rounded-md">
                  <p className="text-xs text-muted-foreground mb-1">Last Contact</p>
                  <div className="flex items-center gap-2">
                    <Calendar size={16} className="text-muted-foreground" />
                    <span className="font-medium text-foreground">{formatDate(lead.lastContact)}</span>
                  </div>
                </div>
              )}
              {lead.nextFollowUp && (
                <div className="p-4 bg-primary/10 rounded-md border border-primary/20">
                  <p className="text-xs text-primary mb-1">Next Follow-up</p>
                  <div className="flex items-center gap-2">
                    <CalendarDays size={16} className="text-primary" />
                    <span className="font-medium text-foreground">{formatDate(lead.nextFollowUp)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tags */}
          {lead.tags && lead.tags.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Tags</h3>
              <div className="flex flex-wrap gap-2">
                {lead.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 bg-primary/10 text-primary rounded-md text-sm font-medium"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Notes */}
          {lead.notes && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Notes</h3>
              <div className="p-4 bg-background rounded-md">
                <p className="text-sm text-muted-foreground">{getVisibleLeadNotes(lead.notes)}</p>
              </div>
            </div>
          )}

          {/* AI Insights Section */}
          {(() => {
            const insights = getLeadInsights(lead);
            return insights.length > 0 ? (
              <div className="ai-insight-enter">
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles size={14} className="text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">AI Insights</h3>
                  <span className="ai-tag">AI</span>
                </div>
                <div className="p-4 bg-brand-surface rounded-md border border-primary/15 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {insights.map((type) => (
                      <AiInsightBadge key={type} type={type} size="md" />
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {lead.leadScore == null ? "This lead has not been scored."
                      : lead.displayScore === null ? "Score scale unknown."
                      : lead.leadScore >= 80
                      ? `High-value lead with ${formatLeadScore(lead.leadScore, lead.leadScoreScale)} score. Recommend prioritizing engagement.`
                      : lead.leadScore >= 50
                        ? `Moderate lead score (${formatLeadScore(lead.leadScore, lead.leadScoreScale)}). Consider nurturing through targeted outreach.`
                        : `Lead needs attention — score at ${formatLeadScore(lead.leadScore, lead.leadScoreScale)}. Review qualification criteria.`}
                  </p>
                </div>
              </div>
            ) : null;
          })()}

          {/* Activity Timeline */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Activity</h3>
            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Plus size={14} className="text-primary" />
                </div>
                <div>
                  <p className="text-sm text-foreground">Lead created</p>
                  <p className="text-xs text-muted-foreground">{getRelativeTime(lead.createdAt)}</p>
                </div>
              </div>
              {lead.lastContact && (
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-info/10 flex items-center justify-center flex-shrink-0">
                    <MessageSquare size={14} className="text-primary" />
                  </div>
                  <div>
                    <p className="text-sm text-foreground">Last contacted</p>
                    <p className="text-xs text-muted-foreground">{formatDate(lead.lastContact)}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3 border-t border-border">
          <Button
            variant="outline"
            className="rounded-md gap-2"
            disabled={!lead.email}
            onClick={() => {
              if (lead.email) window.location.href = `mailto:${lead.email}`;
            }}
          >
            <Mail size={16} />
            Send Email
          </Button>
          <Button
            variant="outline"
            className="rounded-md gap-2"
            disabled={!lead.phone}
            onClick={() => {
              if (lead.phone) window.location.href = `tel:${lead.phone}`;
            }}
          >
            <Phone size={16} />
            Call
          </Button>
          {canEdit ? (
            <Button onClick={onEdit} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md gap-2">
              <Pencil size={16} />
              Edit Lead
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// SCHEDULE MEETING DIALOG (Qualified Prompt)
// ============================================

const ScheduleMeetingDialog = ({
  isOpen,
  onClose,
  lead,
  onSchedule,
  onSkip,
  mode = "qualification",
}: {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  onSchedule: (meetingData: Record<string, unknown>) => Promise<void>;
  onSkip: () => void;
  mode?: "qualification" | "followUp";
}) => {
  const [meetingType, setMeetingType] = useState<"online" | "offline">("online");
  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [meetingTime, setMeetingTime] = useState("10:00");
  const [meetingDuration, setMeetingDuration] = useState("30");
  const [meetingLocation, setMeetingLocation] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [meetingNotes, setMeetingNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isFollowUpMode = mode === "followUp";




  // Reset form when dialog opens
  useEffect(() => {
    if (isOpen && lead) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      // Skip weekends
      while (tomorrow.getDay() === 0 || tomorrow.getDay() === 6) {
        tomorrow.setDate(tomorrow.getDate() + 1);
      }
      setMeetingDate(toLocalDateInputValue(tomorrow));
      setMeetingTitle(`${isFollowUpMode ? "Follow-up" : "Meeting"} with ${lead.firstName} ${lead.lastName}`);
      setMeetingType("online");
      setMeetingTime("10:00");
      setMeetingDuration("30");
      setMeetingLocation("");
      setMeetingLink("");
      setMeetingNotes("");
    }
  }, [isFollowUpMode, isOpen, lead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingDate || !meetingTime || !lead) return;
    setIsSubmitting(true);
    try {
      const startTime = new Date(`${meetingDate}T${meetingTime}:00`);
      const endTime = new Date(startTime.getTime() + parseInt(meetingDuration) * 60000);

      await onSchedule({
        title: meetingTitle || `${isFollowUpMode ? "Follow-up" : "Meeting"} with ${lead.firstName} ${lead.lastName}`,
        description: `${isFollowUpMode ? "Follow-up" : "Qualification meeting"} with lead ${lead.firstName} ${lead.lastName}${lead.companyName ? ` from ${lead.companyName}` : ""}. ${meetingNotes ? `\n\nNotes: ${meetingNotes}` : ""}`,
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        eventType: "MEETING",
        category: "client",
        location: meetingType === "offline" ? meetingLocation : undefined,
        meetingLink: meetingType === "online" ? (meetingLink.trim() || undefined) : undefined,
        leadId: lead.id,
        priority: "HIGH",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!lead) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[520px] rounded-xl p-0 max-h-[92dvh] overflow-y-auto">
        <div className="bg-gradient-to-r from-primary to-info p-6 text-primary-foreground">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-primary-foreground flex items-center gap-2">
              <CalendarDays size={22} />
              {isFollowUpMode ? "Schedule Follow-up" : "Schedule Meeting"}
            </DialogTitle>
            <DialogDescription className="text-white/80 mt-1">
              {isFollowUpMode ? (
                <>
                  Schedule the next touchpoint for{" "}
                  <span className="font-semibold text-primary-foreground">{lead.firstName} {lead.lastName}</span>.
                </>
              ) : (
                <>
                  <span className="font-semibold text-primary-foreground">{lead.firstName} {lead.lastName}</span> has been qualified!
                  Schedule a meeting to move forward.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Meeting Type Selection */}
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
                <div className={`w-12 h-12 rounded-full flex items-center justify-center ${meetingType === "online" ? "bg-primary/10" : "bg-sunken"
                  }`}>
                  <Video size={24} className={meetingType === "online" ? "text-primary" : "text-muted-foreground"} />
                </div>
                <span className={`font-semibold text-sm ${meetingType === "online" ? "text-primary" : "text-body-text"
                  }`}>Online Meeting</span>
                <span className="text-xs text-muted-foreground">Video call / Google Meet</span>
                {meetingType === "online" && (
                  <div className="absolute top-2 right-2">
                    <Check size={16} className="text-primary" />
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
                <div className={`w-12 h-12 rounded-full flex items-center justify-center ${meetingType === "offline" ? "bg-warning/10" : "bg-sunken"
                  }`}>
                  <MapPin size={24} className={meetingType === "offline" ? "text-warning" : "text-muted-foreground"} />
                </div>
                <span className={`font-semibold text-sm ${meetingType === "offline" ? "text-warning" : "text-body-text"
                  }`}>Offline Meeting</span>
                <span className="text-xs text-muted-foreground">In-person / On-site</span>
                {meetingType === "offline" && (
                  <div className="absolute top-2 right-2">
                    <Check size={16} className="text-warning" />
                  </div>
                )}
              </button>
            </div>
          </div>

          {/* Meeting Title */}
          <div>
            <Label htmlFor="meetingTitle" className="text-sm font-medium text-muted-foreground">Meeting Title</Label>
            <Input
              id="meetingTitle"
              value={meetingTitle}
              onChange={(e) => setMeetingTitle(e.target.value)}
              placeholder="e.g. Discovery Call"
              className="mt-1.5 rounded-lg"
            />
          </div>

          {/* Date & Time Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label htmlFor="meetingDate" className="text-sm font-medium text-muted-foreground">Date</Label>
              <Input
                id="meetingDate"
                type="date"
                value={meetingDate}
                onChange={(e) => setMeetingDate(e.target.value)}
                className="mt-1.5 rounded-lg"
                required
              />
            </div>
            <div>
              <Label htmlFor="meetingTime" className="text-sm font-medium text-muted-foreground">Time</Label>
              <Input
                id="meetingTime"
                type="time"
                value={meetingTime}
                onChange={(e) => setMeetingTime(e.target.value)}
                className="mt-1.5 rounded-lg"
                required
              />
            </div>
            <div>
              <Label htmlFor="meetingDuration" className="text-sm font-medium text-muted-foreground">Duration</Label>
              <Select value={meetingDuration} onValueChange={setMeetingDuration}>
                <SelectTrigger className="mt-1.5 rounded-lg">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-lg">
                  <SelectItem value="15">15 min</SelectItem>
                  <SelectItem value="30">30 min</SelectItem>
                  <SelectItem value="45">45 min</SelectItem>
                  <SelectItem value="60">1 hour</SelectItem>
                  <SelectItem value="90">1.5 hours</SelectItem>
                  <SelectItem value="120">2 hours</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Conditional: Online → Meeting Link, Offline → Location */}
          {meetingType === "online" ? (
            <div>
              <Label htmlFor="meetingLink" className="text-sm font-medium text-muted-foreground">Meeting Link</Label>
              <div className="relative mt-1.5">
                <Video size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary" />
                <Input
                  id="meetingLink"
                  value={meetingLink}
                  onChange={(e) => setMeetingLink(e.target.value)}
                  placeholder="Paste your meeting link (optional)"
                  className="pl-9 rounded-lg"
                />
              </div>
            </div>
          ) : (
            <div>
              <Label htmlFor="meetingLocation" className="text-sm font-medium text-muted-foreground">Location</Label>
              <AddressAutocompleteInput
                id="meetingLocation"
                value={meetingLocation}
                onValueChange={setMeetingLocation}
                placeholder="Start typing an address..."
                containerClassName="mt-1.5"
                className="rounded-lg"
                required
              />
            </div>
          )}

          {/* Notes */}
          <div>
            <Label htmlFor="meetingNotes" className="text-sm font-medium text-muted-foreground">Notes (optional)</Label>
            <Textarea
              id="meetingNotes"
              value={meetingNotes}
              onChange={(e) => setMeetingNotes(e.target.value)}
              placeholder="Agenda, topics to discuss..."
              rows={2}
              className="mt-1.5 rounded-lg resize-none"
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onSkip}
              className="text-muted-foreground hover:text-body-text"
            >
              {isFollowUpMode ? "Cancel" : "Skip for now"}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className={`rounded-lg gap-2 ${meetingType === "online"
                ? "bg-primary text-primary-foreground hover:bg-brand-active"
                : "bg-warning text-warning-foreground hover:bg-warning/90"
                }`}
            >
              {isSubmitting ? (
                <RefreshCw size={16} className="animate-spin" />
              ) : meetingType === "online" ? (
                <Video size={16} />
              ) : (
                <MapPin size={16} />
              )}
              {isSubmitting ? "Scheduling..." : isFollowUpMode ? "Schedule Follow-up" : "Schedule Meeting"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN ALL LEADS PAGE COMPONENT
// ============================================

// Helper: map API lead response to frontend Lead type
const mapApiLead = (apiLead: any): Lead => ({
  id: apiLead.id,
  salutation: apiLead.salutation || "",
  firstName: apiLead.firstName || "",
  middleName: apiLead.middleName || "",
  lastName: apiLead.lastName || "",
  gender: apiLead.gender || "",
  email: apiLead.email || "",
  phone: apiLead.phone || "",
  mobileNo: apiLead.mobileNo || apiLead.phone || "",
  organization: apiLead.organization || apiLead.companyName || "",
  companyName: (() => {
    const cn = apiLead.companyName || apiLead.organization || "";
    if (cn && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cn)) return "";
    return cn;
  })(),
  jobTitle: apiLead.jobTitle || "",
  website: apiLead.website,
  territory: apiLead.territory || "",
  industry: apiLead.industry || "",
  companySize: apiLead.companySize || "",
  annualRevenue: apiLead.annualRevenue || 0,
  useCase: apiLead.useCase || "",
  leadType: apiLead.leadType || "",
  buyingIntent: apiLead.buyingIntent || "",
  purchaseTimeline: apiLead.purchaseTimeline || apiLead.workTimeline || "",
  productInterest: apiLead.productInterest || "",
  numberOfUsers: apiLead.numberOfUsers || 0,
  currentSolution: apiLead.currentSolution || "",
  teamRegion: apiLead.teamRegion || apiLead.territory || "",
  country: apiLead.country || "",
  location: apiLead.location || "",
  leadSourceName: (apiLead.leadSource?.name || "other").toLowerCase().replace(/\s+/g, "_"),
  status: (apiLead.status || "NEW") as LeadStatus,
  displayScore: getLeadScorePercent(apiLead.leadScore, apiLead.leadScoreScale),
  temperature: (apiLead.temperature || "WARM") as LeadTemperature,
  potentialValue: apiLead.potentialValue || 0,
  currency: "CAD",
  assignedTo: apiLead.assignedTo
    ? `${apiLead.assignedTo.user?.firstName || ""} ${apiLead.assignedTo.user?.lastName || ""}`.trim()
    : "",
  assignedToName: apiLead.assignedTo
    ? `${apiLead.assignedTo.user?.firstName || ""} ${apiLead.assignedTo.user?.lastName || ""}`.trim()
    : "",
  assignedToId: apiLead.assignedToId || apiLead.assignedTo?.id || "",
  leadOwnerType: apiLead.leadOwnerType || "UNCLASSIFIED",
  leadOwnerEmployeeId: apiLead.leadOwnerEmployeeId || "",
  leadOwnerName: apiLead.leadOwnerType === "COMPANY" ? "Company"
    : apiLead.leadOwnerEmployee?.user
      ? `${apiLead.leadOwnerEmployee.user.firstName || ""} ${apiLead.leadOwnerEmployee.user.lastName || ""}`.trim()
      : "Unclassified",
  leadSourceId: apiLead.leadSourceId || apiLead.leadSource?.id || "",
  tags: apiLead.tags?.map((t: any) => t.name) || [],
  notes: apiLead.notes,
  converted: apiLead.converted || false,
  facebookLeadId: apiLead.facebookLeadId || "",
  facebookFormId: apiLead.facebookFormId || "",
  lostReason: apiLead.lostReason || "",
  lostNotes: apiLead.lostNotes || "",
  lastContact: apiLead.lastContact,
  nextFollowUp: apiLead.nextFollowUp,
  createdAt: apiLead.createdAt,
  updatedAt: apiLead.updatedAt,

  // ── Stage 1: Property Info ─────────────────────────────────────────
  propertyAddress: "",
  city: apiLead.city || "",
  state: apiLead.state || "",
  zipCode: apiLead.zipCode || "",
  propertyType: apiLead.propertyType || "",

  // ── Stage 1: Service Request ───────────────────────────────────────
  serviceType: "",
  isInsuranceClaim: "",
  urgencyLevel: apiLead.urgencyLevel || "",
  preferredContactMethod: apiLead.preferredContactMethod || "",
  bestTimeToContact: apiLead.bestTimeToContact || "",
  issueDescription: apiLead.issueDescription || "",

  // ── Stage 2: Verification ─────────────────────────────────────────
  confirmedName: apiLead.confirmedName || false,
  confirmedPhone: apiLead.confirmedPhone || false,
  confirmedEmail: apiLead.confirmedEmail || false,
  confirmedAddress: apiLead.confirmedAddress || false,
  secondaryPhone: apiLead.secondaryPhone || "",
  spouseCoOwnerName: apiLead.spouseCoOwnerName || "",

  // ── Stage 2: Ownership ────────────────────────────────────────────
  isHomeowner: apiLead.isHomeowner || "",
  isDecisionMaker: apiLead.isDecisionMaker || "",
  ownershipType: apiLead.ownershipType || "",

  // ── Stage 2: Roof Details ─────────────────────────────────────────
  roofAge: "",
  currentRoofMaterial: "",
  numberOfStories: "",
  knownDamageType: [],
  damageOccurrenceDate: "",
  previousRoofWork: "",
  previousRoofWorkDetails: "",

  // ── Stage 2: Insurance ────────────────────────────────────────────
  insuranceCompanyName: "",
  hasClaimBeenFiled: "",
  claimNumber: "",
  adjusterAssigned: "",
  adjusterName: "",
  adjusterPhone: "",
  adjusterEmail: "",
  adjusterMeetingDate: "",

  // ── Stage 2: Budget & Timeline ────────────────────────────────────
  budgetRange: apiLead.budgetRange || "",
  workTimeline: apiLead.workTimeline || "",
  financingNeeded: apiLead.financingNeeded || "",
  gettingOtherQuotes: apiLead.gettingOtherQuotes || "",
  numberOfOtherQuotes: apiLead.numberOfOtherQuotes || undefined,
  topPriority: apiLead.topPriority || "",

  // ── Stage 2: HOA ──────────────────────────────────────────────────
  isHOA: apiLead.isHOA || "",
  hoaRestrictions: apiLead.hoaRestrictions || "",

  // ── Stage 2: Sales Assessment ─────────────────────────────────────
  leadScore: getStoredLeadScore(apiLead.leadScore),
  leadScoreScale: apiLead.leadScoreScale ?? null,
  disqualifiedReason: apiLead.disqualifiedReason || "",
  nextStep: apiLead.nextStep || "",
  followUpDateTime: apiLead.followUpDateTime || "",
  inspectionAppointmentDate: "",
  qualificationCallNotes: apiLead.qualificationCallNotes || "",
});

const AllLeads = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { isMobile, isTablet } = useIsMobile();
  const canCreateLeads = useCanPerformAction("leads", "create");
  const canImportLeads = useCanPerformAction("leads", "import");
  const canUpdateLeads = useCanPerformAction("leads", "update");
  const canDeleteLeads = useCanPerformAction("leads", "delete");
  const canAssignLeads = useCanPerformAction("leads", "assign");

  const showPermissionDenied = useCallback((description: string) => {
    toast({
      title: "Permission denied",
      description,
      variant: "destructive",
    });
  }, [toast]);

  // State
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSource, setSelectedSource] = useState<string>("all");
  const [selectedLeadOwner, setSelectedLeadOwner] = useState<string>("all");
  const [selectedAssignee, setSelectedAssignee] = useState<string>("all");
  const [selectedCreator, setSelectedCreator] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [pageMeta, setPageMeta] = useState({ total: 0, totalPages: 1 });
  const [statistics, setStatistics] = useState<LeadStatistics | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedTemperature, setSelectedTemperature] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"date" | "score" | "value" | "name">("date");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [selectedLeads, setSelectedLeads] = useState<Set<string>>(new Set());
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [leadSources, setLeadSources] = useState<{ id: string; name: string }[]>([]);
  const [availableTags, setAvailableTags] = useState<TagOption[]>([]);
  const [emailComposerTarget, setEmailComposerTarget] = useState<{ to: string; name: string; leadId?: string } | null>(null);
  const [bulkActionLoading, setBulkActionLoading] = useState<null | "assign" | "tags" | "status" | "temperature" | "export" | "delete" | "import" | "duplicate" | "airep">(null);
  const [isBulkAssignOpen, setIsBulkAssignOpen] = useState(false);
  const [bulkAssignedToId, setBulkAssignedToId] = useState("");
  const [isBulkTagsOpen, setIsBulkTagsOpen] = useState(false);
  const [bulkTagsInput, setBulkTagsInput] = useState("");

  // Dialog states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  useEffect(() => {
    if (canImportLeads && new URLSearchParams(location.search).get("import") === "1") setIsImportOpen(true);
  }, [canImportLeads, location.search]);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const [isMeetingDialogOpen, setIsMeetingDialogOpen] = useState(false);
  const [meetingDialogMode, setMeetingDialogMode] = useState<"qualification" | "followUp">("qualification");
  const [currentLead, setCurrentLead] = useState<Lead | null>(null);
  const [leadToDelete, setLeadToDelete] = useState<Lead | null>(null);
  const [pendingQualifiedLead, setPendingQualifiedLead] = useState<Lead | null>(null);

  // Duplicate detection states
  const [isDuplicateWarningOpen, setIsDuplicateWarningOpen] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<any[]>([]);
  const [pendingLeadData, setPendingLeadData] = useState<Record<string, any> | null>(null);
  const [pendingLeadAssignmentId, setPendingLeadAssignmentId] = useState<string | null | undefined>(undefined);

  // Side panel state
  const [isSidePanelOpen, setIsSidePanelOpen] = useState(false);
  const [sidePanelLead, setSidePanelLead] = useState<Lead | null>(null);
  const sidePanelOpenerRef = useRef<HTMLElement | null>(null);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof window !== "undefined" ? !window.navigator.onLine : false
  );

  useEffect(() => {
    if (!canAssignLeads) {
      setIsBulkAssignOpen(false);
      setBulkAssignedToId("");
    }
  }, [canAssignLeads]);

  /* After a local add/delete, keep the KPI tiles and the total in step without a full reload. */
  const refreshLeadTotals = useCallback((delta: number) => {
    if (delta) setPageMeta((current) => ({ ...current, total: Math.max(0, current.total + delta) }));
    void getLeadStatistics().then(setStatistics).catch(() => undefined);
  }, []);

  // Where to go after the edit form closes when it was opened from a lead's detail page.
  const editReturnToRef = useRef<string | null>(null);
  // Each list request gets an id; a slower, older response must not overwrite a newer one.
  const leadsRequestIdRef = useRef(0);
  /* Server query for the current tab, filters, search and sort (without page/limit). */
  const buildLeadQuery = useCallback(() => {
    const [ownerType, ownerEmployeeId] = selectedLeadOwner.startsWith("employee:")
      ? ["EMPLOYEE", selectedLeadOwner.slice("employee:".length)]
      : selectedLeadOwner === "all" ? [undefined, undefined] : [selectedLeadOwner, undefined];
    return {
        ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
        ...(selectedSource !== "all" ? { leadSourceId: selectedSource } : {}),
        ...(ownerType ? { leadOwnerType: ownerType } : {}),
        ...(ownerEmployeeId ? { leadOwnerEmployeeId: ownerEmployeeId } : {}),
        ...(selectedAssignee !== "all" ? { assignedToId: selectedAssignee } : {}),
        ...(selectedCreator !== "all" ? { createdById: selectedCreator } : {}),
        ...(selectedStatus !== "all" ? { status: selectedStatus } :
          ["new", "qualified", "won", "lost"].includes(activeTab) ? { status: activeTab.toUpperCase() } : {}),
        ...(selectedTemperature !== "all" ? { temperature: normalizeLeadTemperatureValue(selectedTemperature) } :
          activeTab === "hot" ? { temperature: "HOT" } : {}),
        sortBy: sortBy === "date" ? "createdAt" : sortBy === "score" ? "leadScore" :
          sortBy === "value" ? "potentialValue" : "firstName",
        sortOrder,
    };
  }, [activeTab, searchQuery, selectedAssignee, selectedCreator, selectedLeadOwner,
    selectedSource, selectedStatus, selectedTemperature, sortBy, sortOrder]);

  const loadLeads = useCallback(async () => {
    const requestId = ++leadsRequestIdRef.current;
    try {
      setLoading(true);
      const response = await getLeadPage({ page, limit: 50, ...buildLeadQuery() });
      if (requestId !== leadsRequestIdRef.current) return;
      setLeads(response.data.map(mapApiLead));
      setPageMeta({ total: response.meta.total, totalPages: response.meta.totalPages });
      void getLeadStatistics().then(setStatistics).catch(() => setStatistics(null));
      setLoadError(null);
    } catch (error) {
      if (requestId !== leadsRequestIdRef.current) return;
      console.error("Failed to fetch leads:", error);
      setLoadError("Failed to load leads.");
      toast({ title: "Error", description: "Failed to load leads.", variant: "destructive" });
    } finally {
      if (requestId === leadsRequestIdRef.current) setLoading(false);
    }
  }, [buildLeadQuery, page, toast]);

  const loadLookupData = useCallback(async () => {
    try {
      const [employeeData, leadSourceData, tagsResponse] = await Promise.all([
        canAssignLeads ? getEmployees().catch(() => []) : Promise.resolve([]),
        getLeadSources({ limit: 100 }).catch(() => []),
        api.get("/tags/all").catch(() => ({ data: { data: [] } })),
      ]);

      setEmployees(
        (Array.isArray(employeeData) ? employeeData : []).map((employee: any) => ({
          id: employee.id,
          name: `${employee.user?.firstName || ""} ${employee.user?.lastName || ""}`.trim() || employee.email || "Employee",
        }))
      );
      setLeadSources(
        (Array.isArray(leadSourceData) ? leadSourceData : []).map((source: any) => ({
          id: String(source.id),
          name: String(source.name || ""),
        }))
      );

      const tagData = tagsResponse?.data?.data || tagsResponse?.data || [];
      setAvailableTags(
        (Array.isArray(tagData) ? tagData : []).map((tag: any) => ({
          id: String(tag.id),
          name: String(tag.name || ""),
          color: typeof tag.color === "string" ? tag.color : null,
        }))
      );
    } catch (error) {
      console.error("Failed to load lead lookup data:", error);
    }
  }, [canAssignLeads]);

  useEffect(() => { void loadLookupData(); }, [loadLookupData]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void loadLeads(); }, searchQuery ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [loadLeads, searchQuery]);

  useEffect(() => {
    const editState = location.state as { editLeadId?: string; returnTo?: string } | null;
    const editLeadId = editState?.editLeadId;
    if (!editLeadId || loading) {
      return;
    }
    editReturnToRef.current = editState?.returnTo?.startsWith("/leads/") ? editState.returnTo : null;

    // Clear the router state so the form does not reopen every time the lead list refreshes.
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });

    const leadToEdit = leads.find((lead) => lead.id === editLeadId);
    if (leadToEdit) {
      setCurrentLead(leadToEdit);
      setIsFormOpen(true);
      return;
    }

    // The lead is not on the loaded page (filters/pagination): fetch it so "Edit" still opens the form.
    getLeadById(editLeadId)
      .then((record) => {
        setCurrentLead(mapApiLead(record));
        setIsFormOpen(true);
      })
      .catch((error: any) => {
        editReturnToRef.current = null;
        toast({
          title: "Lead not found",
          description: error?.response?.data?.message || "The lead is unavailable or you do not have access.",
          variant: "destructive",
        });
      });
  }, [leads, loading, location.pathname, location.search, location.state, navigate, toast]);

  /* Shell top bar: "Add Lead" and the priority (temperature) filter */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateLeads) {
        toast({ title: "Access denied", description: "You do not have permission to create leads.", variant: "destructive" });
        return;
      }
      setCurrentLead(null);
      setIsFormOpen(true);
    };
    const onPriority = (event: Event) => {
      const value = String((event as CustomEvent<string>).detail || "all").toLowerCase();
      setSelectedTemperature(value === "hot" || value === "warm" || value === "cold" ? value : "all");
      setPage(1);
    };
    window.addEventListener("zodo:leads-create", onCreate);
    window.addEventListener("zodo:leads-priority", onPriority);
    return () => {
      window.removeEventListener("zodo:leads-create", onCreate);
      window.removeEventListener("zodo:leads-priority", onPriority);
    };
  }, [canCreateLeads, toast]);

  /* ?create=1 (e.g. "New lead" on the dashboard) opens the create form once */
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("create") !== "1") return;
    if (canCreateLeads) {
      setCurrentLead(null);
      setIsFormOpen(true);
    }
    params.delete("create");
    const rest = params.toString();
    navigate({ pathname: location.pathname, search: rest ? `?${rest}` : "" }, { replace: true, state: location.state });
  }, [canCreateLeads, location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const { handlers, pullDistance, isRefreshing } = usePullToRefresh({
    enabled: isMobile,
    onRefresh: loadLeads,
  });

  const leadDetailNavigationState = useMemo(
    () => ({
      from: `${location.pathname}${location.search}${location.hash}`,
      fromLabel: "Leads",
    }),
    [location.hash, location.pathname, location.search],
  );

  const filteredLeads = leads;
  const queryClient = useQueryClient();
  const aiRepEnabled = useAiRepEnabled();
  const aiRepStatuses = useAiRepStatuses(leads.map((lead) => lead.id));

  useEffect(() => { setPage(1); }, [activeTab, searchQuery, selectedSource, selectedStatus,
    selectedTemperature, selectedLeadOwner, selectedAssignee, selectedCreator, sortBy, sortOrder]);

  const closeMeetingDialog = useCallback(() => {
    setIsMeetingDialogOpen(false);
    setPendingQualifiedLead(null);
    setMeetingDialogMode("qualification");
  }, []);

  const ensureTagOptionsLoaded = useCallback(async () => {
    if (availableTags.length > 0) {
      return availableTags;
    }

    const response = await api.get("/tags/all");
    const tagData = response.data?.data || response.data || [];
    const mappedTags = (Array.isArray(tagData) ? tagData : []).map((tag: any) => ({
      id: String(tag.id),
      name: String(tag.name || ""),
      color: typeof tag.color === "string" ? tag.color : null,
    }));
    setAvailableTags(mappedTags);
    return mappedTags;
  }, [availableTags]);

  const parseTagNames = useCallback((input: string[] | string | undefined): string[] => {
    if (Array.isArray(input)) {
      return [...new Set(input.map((tag) => tag.trim()).filter(Boolean))];
    }

    if (typeof input !== "string") {
      return [];
    }

    return [...new Set(input.split(",").map((tag) => tag.trim()).filter(Boolean))];
  }, []);

  const resolveTagIdsByNames = useCallback(async (tagNames: string[]) => {
    const uniqueTagNames = [...new Set(tagNames.map((name) => name.trim()).filter(Boolean))];
    if (uniqueTagNames.length === 0) {
      return [];
    }

    let tagOptions = await ensureTagOptionsLoaded();
    const tagMap = new Map<string, TagOption>(tagOptions.map((tag): [string, TagOption] => [normalizeLookupKey(tag.name), tag]));
    const missingNames = uniqueTagNames.filter((name) => !tagMap.has(normalizeLookupKey(name)));

    if (missingNames.length > 0) {
      const createdTags = await Promise.all(
        missingNames.map(async (name) => {
          const response = await api.post("/tags", { name, color: pickTagColor(name) });
          const created = response.data?.data || response.data;
          return {
            id: String(created.id),
            name: String(created.name || name),
            color: typeof created.color === "string" ? created.color : pickTagColor(name),
          } as TagOption;
        })
      );

      tagOptions = [...tagOptions, ...createdTags];
      setAvailableTags(tagOptions);
      createdTags.forEach((tag) => {
        tagMap.set(normalizeLookupKey(tag.name), tag);
      });
    }

    return uniqueTagNames
      .map((name) => tagMap.get(normalizeLookupKey(name))?.id)
      .filter((id): id is string => Boolean(id));
  }, [ensureTagOptionsLoaded]);

  const buildLeadMutationPayload = useCallback(async (data: Partial<Lead>) => {
    const apiData: Record<string, any> = {
      firstName: normalizeWhitespace(data.firstName),
      lastName: normalizeWhitespace(data.lastName),
      // Sent as null when cleared so editing a lead can remove them; omitted when not in the form data.
      ...("middleName" in data ? { middleName: normalizeWhitespace(data.middleName) || null } : {}),
      ...("salutation" in data ? { salutation: data.salutation?.trim() || null } : {}),
      ...("gender" in data ? { gender: data.gender?.trim() || null } : {}),
      email: data.email ? normalizeEmailAddress(data.email) : undefined,
      ...leadPhonePayload(data),
      // Omitted (not "") when blank, so editing a lead that never had a company still saves.
      companyName: data.companyName?.trim() || undefined,
      jobTitle: data.jobTitle?.trim() || undefined,
      website: data.website && data.website.trim() ? data.website.trim() : undefined,
      industry: data.industry?.trim() || undefined,
      companySize: data.companySize?.trim() || undefined,
      useCase: data.useCase?.trim() || undefined,
      leadType: data.leadType?.trim() || undefined,
      buyingIntent: data.buyingIntent?.trim() || undefined,
      purchaseTimeline: data.purchaseTimeline?.trim() || data.workTimeline?.trim() || undefined,
      productInterest: data.productInterest?.trim() || undefined,
      numberOfUsers: data.numberOfUsers ? Number(data.numberOfUsers) : undefined,
      currentSolution: data.currentSolution?.trim() || undefined,
      teamRegion: data.teamRegion?.trim() || data.territory?.trim() || undefined,
      country: data.country?.trim() || undefined,
      location: data.location?.trim() || undefined,
      status: normalizeLeadStatusValue(String(data.status || LeadStatus.NEW)),
      temperature: normalizeLeadTemperatureValue(String(data.temperature || LeadTemperature.WARM)),
      potentialValue: data.potentialValue || 0,
      notes: data.notes?.trim() || undefined,
      ...(data.leadOwnerType && data.leadOwnerType !== "UNCLASSIFIED"
        ? { leadOwnerType: data.leadOwnerType } : {}),
      ...(data.leadOwnerType === "EMPLOYEE" && data.leadOwnerEmployeeId && data.leadOwnerEmployeeId !== "self"
        ? { leadOwnerEmployeeId: data.leadOwnerEmployeeId } : {}),
      ...buildNewFieldsPayload(data),
    };

    if (data.leadSourceId && data.leadSourceId !== "none" && data.leadSourceId !== "") {
      apiData.leadSourceId = data.leadSourceId;
    } else if ("leadSourceId" in data) {
      apiData.leadSourceId = null;
    }

    const tagIds = await resolveTagIdsByNames(parseTagNames(data.tags));
    if (tagIds.length > 0 || "tags" in data) {
      apiData.tagIds = tagIds;
    }

    return apiData;
  }, [parseTagNames, resolveTagIdsByNames]);

  const syncLeadRecord = useCallback((updatedLead: Lead) => {
    setLeads((prev) => prev.map((lead) => (lead.id === updatedLead.id ? updatedLead : lead)));
    setCurrentLead((prev) => (prev?.id === updatedLead.id ? updatedLead : prev));
    setSidePanelLead((prev) => (prev?.id === updatedLead.id ? updatedLead : prev));
  }, []);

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

  const exportLeadRecords = useCallback((records: Lead[], baseFileName: string) => {
    if (records.length === 0) {
      toast({
        title: "Nothing to Export",
        description: "There are no leads matching your current selection.",
      });
      return;
    }

    const rows: Array<Array<unknown>> = [
      [
        "First Name",
        "Last Name",
        "Email",
        "Phone",
        "Company Name",
        "Job Title",
        "Industry",
        "Company Size",
        "Use Case",
        "Location",
        "Status",
        "Temperature",
        "Potential Value",
        "Assigned To",
        "Lead Source",
        "Company Address",
        "City",
        "State",
        "Postal Code",
        "Sales Need",
        "Buying Urgency",
        "Notes",
        "Tags",
      ],
      ...records.map((lead) => [
        lead.firstName,
        lead.lastName,
        lead.email,
        lead.phone,
        lead.companyName,
        lead.jobTitle,
        lead.industry,
        lead.companySize,
        lead.useCase,
        lead.location,
        lead.status,
        lead.temperature,
        lead.potentialValue,
        lead.assignedToName,
        getSourceInfo(lead.leadSourceName).name,
        lead.location,
        lead.city,
        lead.state,
        lead.zipCode,
        lead.productInterest,
        lead.urgencyLevel,
        lead.notes,
        (lead.tags || []).join(", "),
      ]),
    ];

    downloadCsv(rows, `${baseFileName}-${new Date().toISOString().slice(0, 10)}.csv`);
  }, [toast]);

  // Handlers
  // Helper to build the new-fields portion of the API payload
  const buildNewFieldsPayload = (data: Partial<Lead>) => {
    const opt = (v: any) => {
      if (typeof v === "string") {
        const trimmed = v.trim();
        return trimmed ? trimmed : undefined;
      }

      return v && v !== "" ? v : undefined;
    };
    return {
      industry: opt(data.industry),
      companySize: opt(data.companySize),
      useCase: opt(data.useCase),
      leadType: opt(data.leadType),
      buyingIntent: opt(data.buyingIntent),
      purchaseTimeline: opt(data.purchaseTimeline) || opt(data.workTimeline),
      productInterest: opt(data.productInterest),
      annualRevenue: data.annualRevenue != null ? data.annualRevenue : undefined,
      numberOfUsers: data.numberOfUsers != null ? data.numberOfUsers : undefined,
      currentSolution: opt(data.currentSolution),
      teamRegion: opt(data.teamRegion) || opt(data.territory),
      country: opt(data.country),
      city: opt(data.city),
      state: opt(data.state),
      zipCode: data.zipCode ? normalizeCanadianPostalCode(data.zipCode) : undefined,
      urgencyLevel: opt(data.urgencyLevel),
      preferredContactMethod: opt(data.preferredContactMethod),
      bestTimeToContact: opt(data.bestTimeToContact),
      issueDescription: opt(data.issueDescription),
      // Stage 2: Verification
      confirmedName: data.confirmedName || false,
      confirmedPhone: data.confirmedPhone || false,
      confirmedEmail: data.confirmedEmail || false,
      confirmedAddress: data.confirmedAddress || false,
      secondaryPhone: opt(data.secondaryPhone),
      spouseCoOwnerName: data.spouseCoOwnerName ? normalizeWhitespace(data.spouseCoOwnerName) : undefined,
      isHomeowner: opt(data.isHomeowner),
      isDecisionMaker: opt(data.isDecisionMaker),
      // Stage 2: Budget
      budgetRange: opt(data.budgetRange),
      workTimeline: opt(data.workTimeline),
      financingNeeded: opt(data.financingNeeded),
      gettingOtherQuotes: opt(data.gettingOtherQuotes),
      numberOfOtherQuotes: data.numberOfOtherQuotes != null ? data.numberOfOtherQuotes : undefined,
      topPriority: opt(data.topPriority),
      // Stage 2: Procurement
      isHOA: opt(data.isHOA),
      hoaRestrictions: opt(data.hoaRestrictions),
      // Stage 2: Assessment
      leadScore: data.leadScore != null ? data.leadScore : undefined,
      disqualifiedReason: opt(data.disqualifiedReason),
      nextStep: opt(data.nextStep),
      followUpDateTime: opt(data.followUpDateTime),
      qualificationCallNotes: opt(data.qualificationCallNotes),
    };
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

  const handleAddLead = async (data: Partial<Lead>) => {
    if (!canCreateLeads) {
      showPermissionDenied("You no longer have permission to create leads.");
      return false;
    }

    let apiData: Awaited<ReturnType<typeof buildLeadMutationPayload>> | null = null;
    const requestedAssigneeId = getRequestedAssigneeId(data.assignedToId, canAssignLeads);

    try {
      apiData = await buildLeadMutationPayload(data);
      let responseData = await createLead(apiData);
      let assignmentFailed = false;

      if (requestedAssigneeId !== undefined) {
        try {
          responseData = await assignLead(responseData.id, requestedAssigneeId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Lead created but assignment failed:", assignmentError);
        }
      }

      const newLead = mapApiLead(responseData);
      setLeads((prev) => [newLead, ...prev]);
      refreshLeadTotals(1);
      toast({
        title: assignmentFailed ? "Lead Added, Assignment Failed" : "Lead Added",
        description: assignmentFailed
          ? `${newLead.firstName} ${newLead.lastName} was created, but ownership was not changed.`
          : `${newLead.firstName} ${newLead.lastName} has been added to your leads.`,
        variant: assignmentFailed ? "destructive" : undefined,
      });
      return true;
    } catch (error: any) {
      if (error.response?.status === 409 && error.response?.data?.error === 'DUPLICATE_LEAD_DETECTED') {
        setDuplicateMatches(error.response.data.duplicates || []);
        setPendingLeadData(apiData);
        setPendingLeadAssignmentId(requestedAssigneeId);
        setIsDuplicateWarningOpen(true);
        return false;
      }
      console.error("Failed to add lead:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to add lead."),
        variant: "destructive",
      });
      return false;
    }
  };

  // Create lead anyway (skip duplicate check)
  const handleCreateAnyway = async () => {
    if (!canCreateLeads) {
      showPermissionDenied("You no longer have permission to create leads.");
      return;
    }

    if (!pendingLeadData) return;
    try {
      let responseData = await createLead({ ...pendingLeadData, skipDuplicateCheck: true });
      let assignmentFailed = false;

      if (canAssignLeads && pendingLeadAssignmentId !== undefined) {
        try {
          responseData = await assignLead(responseData.id, pendingLeadAssignmentId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Lead created but assignment failed:", assignmentError);
        }
      }

      const newLead = mapApiLead(responseData);
      setLeads((prev) => [newLead, ...prev]);
      refreshLeadTotals(1);
      setIsDuplicateWarningOpen(false);
      setIsFormOpen(false);
      setCurrentLead(null);
      setPendingLeadData(null);
      setPendingLeadAssignmentId(undefined);
      setDuplicateMatches([]);
      toast({
        title: assignmentFailed ? "Lead Added, Assignment Failed" : "Lead Added",
        description: assignmentFailed
          ? `${newLead.firstName} ${newLead.lastName} was created, but ownership was not changed.`
          : `${newLead.firstName} ${newLead.lastName} has been added (duplicate check skipped).`,
        variant: assignmentFailed ? "destructive" : undefined,
      });
    } catch (error: any) {
      console.error("Failed to create lead:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to add lead."),
        variant: "destructive",
      });
    }
  };

  // Merge with an existing duplicate lead
  const handleMergeWithDuplicate = async (targetLeadId: string) => {
    if (!canCreateLeads) {
      showPermissionDenied("You no longer have permission to create leads.");
      return;
    }

    if (!pendingLeadData) return;
    try {
      // First create the lead (skip check), then merge it into the target
      const responseData = await createLead({ ...pendingLeadData, skipDuplicateCheck: true });
      const newLeadId = (responseData as any).id;
      const mergeResult = await mergeLeads(targetLeadId, newLeadId);
      let assignmentFailed = false;

      if (canAssignLeads && pendingLeadAssignmentId !== undefined) {
        try {
          await assignLead(targetLeadId, pendingLeadAssignmentId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Leads merged but assignment failed:", assignmentError);
        }
      }

      // Refresh leads list
      const response = await getLeads();
      const apiLeads = Array.isArray(response) ? response : [];
      setLeads(apiLeads.map(mapApiLead));

      setIsDuplicateWarningOpen(false);
      setIsFormOpen(false);
      setCurrentLead(null);
      setPendingLeadData(null);
      setPendingLeadAssignmentId(undefined);
      setDuplicateMatches([]);
      toast({
        title: assignmentFailed ? "Leads Merged, Assignment Failed" : "Leads Merged",
        description: assignmentFailed
          ? `Lead data was merged, but ownership was not changed. ${mergeResult.fieldsMerged?.length || 0} fields updated.`
          : `Lead data merged into existing record. ${mergeResult.fieldsMerged?.length || 0} fields updated.`,
        variant: assignmentFailed ? "destructive" : undefined,
      });
    } catch (error: any) {
      console.error("Failed to merge leads:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to merge leads."),
        variant: "destructive",
      });
    }
  };

  const handleEditLead = async (data: Partial<Lead>) => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to edit leads.");
      return false;
    }

    if (!currentLead) return false;
    try {
      const apiData = await buildLeadMutationPayload(data);
      let responseData = await updateLead(currentLead.id, apiData);
      const requestedAssigneeId = getRequestedAssigneeId(data.assignedToId, canAssignLeads);
      const currentAssigneeId = currentLead.assignedToId || null;
      let assignmentFailed = false;

      if (requestedAssigneeId !== undefined && requestedAssigneeId !== currentAssigneeId) {
        try {
          responseData = await assignLead(currentLead.id, requestedAssigneeId);
        } catch (assignmentError) {
          assignmentFailed = true;
          console.error("Lead updated but assignment failed:", assignmentError);
        }
      }

      const updatedLead = mapApiLead(responseData);
      syncLeadRecord(updatedLead);
      toast({
        title: assignmentFailed ? "Lead Updated, Assignment Failed" : "Lead Updated",
        description: assignmentFailed
          ? "The lead details were saved, but ownership was not changed."
          : "The lead has been updated successfully.",
        variant: assignmentFailed ? "destructive" : undefined,
      });
      return true;
    } catch (error: any) {
      console.error("Failed to update lead:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to update lead."),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleDeleteLead = async () => {
    if (!canDeleteLeads) {
      showPermissionDenied("You no longer have permission to delete leads.");
      return;
    }

    if (!leadToDelete) return;
    try {
      await deleteLead(leadToDelete.id);
      setLeads((prev) => prev.filter((l) => l.id !== leadToDelete.id));
      refreshLeadTotals(-1);
      setSelectedLeads((prev) => {
        const newSet = new Set(prev);
        newSet.delete(leadToDelete.id);
        return newSet;
      });
      setIsDeleteAlertOpen(false);
      setLeadToDelete(null);
      toast({
        title: "Lead Deleted",
        description: "The lead has been removed.",
        variant: "destructive",
      });
    } catch (error: any) {
      console.error("Failed to delete lead:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to delete lead.",
        variant: "destructive",
      });
    }
  };

  const handleDuplicateLead = async (lead: Lead) => {
    if (!canCreateLeads) {
      showPermissionDenied("You no longer have permission to duplicate leads.");
      return;
    }

    try {
      setBulkActionLoading("duplicate");
      const apiData = await buildLeadMutationPayload({
        ...lead,
        firstName: lead.firstName,
        lastName: lead.lastName,
        email: lead.email,
        phone: lead.phone,
      });
      const responseData = await createLead({ ...apiData, skipDuplicateCheck: true });
      const duplicatedLead = mapApiLead(responseData);
      setLeads((prev) => [duplicatedLead, ...prev]);
      refreshLeadTotals(1);
      toast({
        title: "Lead Duplicated",
        description: `${lead.firstName} ${lead.lastName} was duplicated successfully.`,
      });
    } catch (error: any) {
      console.error("Failed to duplicate lead:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to duplicate lead."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const handleStatusChange = async (lead: Lead, status: Lead["status"]) => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    try {
      const responseData = await updateLeadStatus(lead.id, status);
      const updatedLead = mapApiLead(responseData);
      syncLeadRecord(updatedLead);

      if (status === LeadStatus.QUALIFIED) {
        setPendingQualifiedLead(updatedLead);
        setMeetingDialogMode("followUp");
        setIsMeetingDialogOpen(true);
        toast({
          title: "Lead Qualified",
          description: (responseData as any)?.convertedToDealId
            ? "A deal was created automatically. You can schedule the next follow-up now."
            : "Lead qualified. If a deal already existed, it was linked automatically.",
        });
        return;
      }

      toast({
        title: "Status Updated",
        description: `Lead status changed to ${status}.`,
      });
    } catch (error: any) {
      console.error("Failed to update status:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to update status.",
        variant: "destructive",
      });
    }
  };

  const handleArchiveLead = useCallback((lead: Lead) => {
    void handleStatusChange(lead, LeadStatus.LOST);
  }, [handleStatusChange]);

  // Handle meeting scheduled after QUALIFIED prompt
  const handleMeetingSchedule = async (meetingData: Record<string, unknown>) => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    if (!pendingQualifiedLead) return;
    try {
      if (meetingDialogMode === "followUp") {
        await createCalendarEvent(meetingData);
        const responseData = await updateLead(pendingQualifiedLead.id, {
          followUpDateTime: String(meetingData.startTime || ""),
          nextStep: pendingQualifiedLead.nextStep || "Follow-up scheduled",
        } as any);
        const updatedLead = mapApiLead(responseData);
        syncLeadRecord(updatedLead);
        toast({
          title: "Follow-up Scheduled",
          description: `Follow-up scheduled for ${pendingQualifiedLead.firstName} ${pendingQualifiedLead.lastName}.`,
        });
        closeMeetingDialog();
        return;
      }

      const responseData = await updateLeadStatus(pendingQualifiedLead.id, "QUALIFIED");
      syncLeadRecord(mapApiLead(responseData));

      await createCalendarEvent(meetingData);

      toast({
        title: "🎉 Lead Qualified & Meeting Scheduled!",
        description: `Meeting scheduled with ${pendingQualifiedLead.firstName} ${pendingQualifiedLead.lastName}.`,
      });
      closeMeetingDialog();
    } catch (error: any) {
      console.error("Failed to schedule meeting:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to schedule meeting.",
        variant: "destructive",
      });
    }
  };

  // Handle skip meeting (still qualify the lead)
  const handleSkipMeeting = async () => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    if (!pendingQualifiedLead) return;
    if (meetingDialogMode === "followUp") {
      closeMeetingDialog();
      return;
    }

    try {
      const responseData = await updateLeadStatus(pendingQualifiedLead.id, "QUALIFIED");
      syncLeadRecord(mapApiLead(responseData));
      toast({
        title: "Status Updated",
        description: `Lead marked as qualified (no meeting scheduled).`,
      });
    } catch (error: any) {
      console.error("Failed to update status:", error);
      toast({
        title: "Error",
        description: error.response?.data?.message || "Failed to update status.",
        variant: "destructive",
      });
    }
    closeMeetingDialog();
  };

  const toggleSelectAll = () => {
    if (selectedLeads.size === filteredLeads.length) {
      setSelectedLeads(new Set());
    } else {
      setSelectedLeads(new Set(filteredLeads.map((l) => l.id)));
    }
  };

  const toggleSelectLead = (id: string) => {
    setSelectedLeads((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  };

  const handleScheduleFollowUp = useCallback((lead: Lead) => {
    setPendingQualifiedLead(lead);
    setMeetingDialogMode("followUp");
    setIsMeetingDialogOpen(true);
  }, []);

  const handleBulkEmail = useCallback(() => {
    const recipients = leads.filter((lead) => selectedLeads.has(lead.id) && lead.email);
    if (recipients.length === 0) {
      toast({
        title: "No Recipients",
        description: "Select at least one lead with an email address.",
        variant: "destructive",
      });
      return;
    }

    setEmailComposerTarget({
      to: recipients.map((lead) => lead.email).join(", "),
      name: recipients.length === 1
        ? `${recipients[0].firstName} ${recipients[0].lastName}`.trim() || recipients[0].email
        : `${recipients.length} leads`,
    });
  }, [leads, selectedLeads, toast]);

  const handleBulkAssign = useCallback(async () => {
    if (!canAssignLeads) {
      showPermissionDenied("Lead assignment permission is required to change ownership.");
      return;
    }

    if (!bulkAssignedToId) {
      toast({
        title: "Assignee Required",
        description: "Choose who these leads should be assigned to.",
        variant: "destructive",
      });
      return;
    }

    const leadIds = Array.from(selectedLeads);
    if (leadIds.length === 0) {
      return;
    }

    try {
      setBulkActionLoading("assign");
      await api.post("/leads/bulk/assign", { leadIds, assignedToId: bulkAssignedToId });
      const assigneeName = employees.find((employee) => employee.id === bulkAssignedToId)?.name || "Assigned";
      setLeads((prev) =>
        prev.map((lead) =>
          selectedLeads.has(lead.id)
            ? { ...lead, assignedToId: bulkAssignedToId, assignedTo: assigneeName, assignedToName: assigneeName }
            : lead
        )
      );
      setSelectedLeads(new Set());
      setBulkAssignedToId("");
      setIsBulkAssignOpen(false);
      toast({
        title: "Leads Assigned",
        description: `${leadIds.length} lead(s) assigned to ${assigneeName}.`,
      });
    } catch (error: any) {
      console.error("Failed to bulk assign leads:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to assign selected leads."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  }, [bulkAssignedToId, canAssignLeads, employees, selectedLeads, showPermissionDenied, toast]);

  const handleBulkAiRep = useCallback(async () => {
    if (!canUpdateLeads) {
      showPermissionDenied("assign leads to the AI Sales Rep");
      return;
    }
    const leadIds = Array.from(selectedLeads);
    if (leadIds.length === 0) return;
    try {
      setBulkActionLoading("airep");
      const { results } = await aiRepApi.enroll(leadIds);
      const summary = enrollSummary(results);
      toast({ title: summary.title, description: summary.description, variant: results.some((r) => r.enrolled) ? "default" : "destructive" });
      void queryClient.invalidateQueries({ queryKey: ["ai-rep"] });
      if (results.some((r) => r.enrolled)) setSelectedLeads(new Set());
    } catch (error) {
      toast({ title: "Could not assign to the AI Sales Rep", description: aiRepErrorText(error), variant: "destructive" });
    } finally {
      setBulkActionLoading(null);
    }
  }, [canUpdateLeads, queryClient, selectedLeads, showPermissionDenied, toast]);

  const handleBulkStatusUpdate = useCallback(async (status: Lead["status"]) => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    const leadIds = Array.from(selectedLeads);
    if (leadIds.length === 0) {
      return;
    }

    try {
      setBulkActionLoading("status");
      await api.post("/leads/bulk/status", { leadIds, status });
      setLeads((prev) =>
        prev.map((lead) =>
          selectedLeads.has(lead.id)
            ? { ...lead, status, updatedAt: new Date().toISOString() }
            : lead
        )
      );
      setSelectedLeads(new Set());
      toast({
        title: "Status Updated",
        description: `${leadIds.length} lead(s) updated successfully.`,
      });
    } catch (error: any) {
      console.error("Failed to bulk update lead status:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to update selected lead statuses."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  }, [canUpdateLeads, selectedLeads, showPermissionDenied, toast]);

  const handleBulkTemperatureUpdate = useCallback(async (temperature: Lead["temperature"]) => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    const leadIds = Array.from(selectedLeads);
    if (leadIds.length === 0) {
      return;
    }

    try {
      setBulkActionLoading("temperature");
      const results = await Promise.allSettled(
        leadIds.map((leadId) => updateLead(leadId, { temperature } as any))
      );
      const successfulLeadIds = leadIds.filter((_, index) => results[index]?.status === "fulfilled");

      if (successfulLeadIds.length > 0) {
        setLeads((prev) =>
          prev.map((lead) =>
            successfulLeadIds.includes(lead.id)
              ? { ...lead, temperature, updatedAt: new Date().toISOString() }
              : lead
          )
        );
        setSelectedLeads(new Set());
      }

      toast({
        title: successfulLeadIds.length === leadIds.length ? "Temperature Updated" : "Temperature Partially Updated",
        description:
          successfulLeadIds.length === leadIds.length
            ? `${successfulLeadIds.length} lead(s) updated successfully.`
            : `${successfulLeadIds.length} of ${leadIds.length} lead(s) were updated.`,
        variant: successfulLeadIds.length === leadIds.length ? "default" : "destructive",
      });
    } catch (error: any) {
      console.error("Failed to bulk update lead temperature:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to update selected lead temperatures."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  }, [canUpdateLeads, selectedLeads, showPermissionDenied, toast]);

  const handleBulkAddTags = useCallback(async () => {
    if (!canUpdateLeads) {
      showPermissionDenied("You no longer have permission to update leads.");
      return;
    }

    const leadIds = Array.from(selectedLeads);
    const inputTagNames = parseTagNames(bulkTagsInput);

    if (leadIds.length === 0) {
      return;
    }

    if (inputTagNames.length === 0) {
      toast({
        title: "Tags Required",
        description: "Enter at least one tag to add to the selected leads.",
        variant: "destructive",
      });
      return;
    }

    try {
      setBulkActionLoading("tags");
      await resolveTagIdsByNames(inputTagNames);
      const tagResponse = await api.get("/tags/all");
      const tagOptions = (tagResponse.data?.data || tagResponse.data || []).map((tag: any) => ({
        id: String(tag.id),
        name: String(tag.name || ""),
      }));
      const tagMap = new Map(tagOptions.map((tag) => [normalizeLookupKey(tag.name), tag.id]));
      const selectedLeadRecords = leads.filter((lead) => selectedLeads.has(lead.id));

      const results = await Promise.allSettled(
        selectedLeadRecords.map(async (lead) => {
          const mergedTagNames = [...new Set([...(lead.tags || []), ...inputTagNames])];
          const tagIds = mergedTagNames
            .map((name) => tagMap.get(normalizeLookupKey(name)))
            .filter((id): id is string => Boolean(id));
          await updateLead(lead.id, { tagIds } as any);
          return { leadId: lead.id, tags: mergedTagNames };
        })
      );

      const successfulUpdates = results
        .filter((result): result is PromiseFulfilledResult<{ leadId: string; tags: string[] }> => result.status === "fulfilled")
        .map((result) => result.value);

      if (successfulUpdates.length > 0) {
        const updateMap = new Map(successfulUpdates.map((result) => [result.leadId, result.tags]));
        setLeads((prev) =>
          prev.map((lead) =>
            updateMap.has(lead.id)
              ? { ...lead, tags: updateMap.get(lead.id) }
              : lead
          )
        );
      }

      setSelectedLeads(new Set());
      setBulkTagsInput("");
      setIsBulkTagsOpen(false);
      toast({
        title: successfulUpdates.length === selectedLeadRecords.length ? "Tags Added" : "Tags Partially Added",
        description:
          successfulUpdates.length === selectedLeadRecords.length
            ? `${successfulUpdates.length} lead(s) updated with the new tags.`
            : `${successfulUpdates.length} of ${selectedLeadRecords.length} lead(s) were updated.`,
        variant: successfulUpdates.length === selectedLeadRecords.length ? "default" : "destructive",
      });
    } catch (error: any) {
      console.error("Failed to bulk add tags:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to add tags to selected leads."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  }, [bulkTagsInput, canUpdateLeads, ensureTagOptionsLoaded, leads, parseTagNames, resolveTagIdsByNames, selectedLeads, showPermissionDenied, toast]);

  /* Header "Export CSV": every lead matching the current filters, not just the visible page. */
  const handleExportAll = useCallback(async () => {
    setBulkActionLoading("export");
    try {
      const query = buildLeadQuery();
      const records: Lead[] = [];
      let total = 0;
      for (let exportPage = 1; ; exportPage += 1) {
        const response = await getLeadPage({ page: exportPage, limit: 200, ...query });
        total = response.meta.total;
        records.push(...response.data.map(mapApiLead));
        if (response.data.length === 0 || exportPage >= response.meta.totalPages || records.length >= EXPORT_LEAD_CAP) break;
      }
      const exported = records.slice(0, EXPORT_LEAD_CAP);
      exportLeadRecords(exported, "leads");
      if (total > exported.length) {
        toast({
          title: "Export capped",
          description: `Exported the first ${exported.length.toLocaleString()} of ${total.toLocaleString()} matching leads. Narrow the filters to export the rest.`,
        });
      }
    } catch (error: any) {
      toast({ title: "Export failed", description: getLeadErrorMessage(error, "Could not load the leads to export."), variant: "destructive" });
    } finally {
      setBulkActionLoading(null);
    }
  }, [buildLeadQuery, exportLeadRecords, toast]);

  const handleBulkExport = useCallback(() => {
    const selectedLeadRecords = leads.filter((lead) => selectedLeads.has(lead.id));
    exportLeadRecords(selectedLeadRecords, "selected-leads");
  }, [exportLeadRecords, leads, selectedLeads]);

  const handleBulkDelete = useCallback(async () => {
    if (!canDeleteLeads) {
      showPermissionDenied("You no longer have permission to delete leads.");
      return;
    }

    const leadIds = Array.from(selectedLeads);
    if (leadIds.length === 0) {
      return;
    }

    if (!await confirmDialog(`Delete ${leadIds.length} selected lead(s)? This cannot be undone.`)) {
      return;
    }

    try {
      setBulkActionLoading("delete");
      const results = await Promise.allSettled(leadIds.map((leadId) => deleteLead(leadId)));
      const successfulLeadIds = leadIds.filter((_, index) => results[index]?.status === "fulfilled");

      if (successfulLeadIds.length > 0) {
        setLeads((prev) => prev.filter((lead) => !successfulLeadIds.includes(lead.id)));
        refreshLeadTotals(-successfulLeadIds.length);
        setSelectedLeads(new Set());
      }

      toast({
        title: successfulLeadIds.length === leadIds.length ? "Leads Deleted" : "Leads Partially Deleted",
        description:
          successfulLeadIds.length === leadIds.length
            ? `${successfulLeadIds.length} lead(s) removed.`
            : `${successfulLeadIds.length} of ${leadIds.length} lead(s) were removed.`,
        variant: successfulLeadIds.length === leadIds.length ? "destructive" : "destructive",
      });
    } catch (error: any) {
      console.error("Failed to bulk delete leads:", error);
      toast({
        title: "Error",
        description: getLeadErrorMessage(error, "Failed to delete selected leads."),
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(null);
    }
  }, [canDeleteLeads, refreshLeadTotals, selectedLeads, showPermissionDenied, toast]);


  // Stats calculations
  const newCount = statistics?.byStatus?.NEW ?? 0;
  const qualifiedCount = statistics?.byStatus?.QUALIFIED ?? 0;
  const hotCount = statistics?.byTemperature?.HOT ?? 0;
  const wonCount = statistics?.byStatus?.WON ?? 0;
  const lostCount = statistics?.byStatus?.LOST ?? 0;
  const totalValue = statistics?.totalValue ?? 0;
  const leadSourceCounts = Object.entries(
    leads.reduce<Record<string, number>>((summary, lead) => {
      const source = lead.leadSourceName || "other";
      summary[source] = (summary[source] || 0) + 1;
      return summary;
    }, {})
  ).sort(([, left], [, right]) => right - left);
  const leadSourceSummary = leadSourceCounts.slice(0, 4);
  // The summary is grouped by source name, but the list filter takes a lead source id.
  const sourceIdByName = new Map<string, string>();
  leads.forEach((lead) => {
    if (lead.leadSourceName && lead.leadSourceId && !sourceIdByName.has(lead.leadSourceName)) sourceIdByName.set(lead.leadSourceName, lead.leadSourceId);
  });
  // leadSourceName is a slug ("website"), while lead sources keep their display name ("Website").
  const toSourceSlug = (value: string) => value.toLowerCase().replace(/\s+/g, "_");
  const sourceIdForName = (name: string) =>
    sourceIdByName.get(name) || leadSources.find((source) => source.name === name || toSourceSlug(source.name) === name)?.id;
  const filterBySourceName = (name: string) => {
    const sourceId = sourceIdForName(name);
    if (sourceId) setSelectedSource(sourceId);
  };
  const sourceChart = leadSourceSummary.map(([source, count]) => ({
    label: getSourceInfo(source).name,
    count,
    color: getSourceInfo(source).color,
  }));
  const otherSourceCount = leadSourceCounts.slice(4).reduce((sum, [, count]) => sum + count, 0);
  if (otherSourceCount) sourceChart.push({ label: "Other", count: otherSourceCount, color: "#a4a6bb" });
  let sourceOffset = 0;
  const sourceGradient = sourceChart
    .map(({ count, color }) => {
      const start = sourceOffset;
      sourceOffset += leads.length ? (count / leads.length) * 100 : 0;
      return `${color} ${start}% ${sourceOffset}%`;
    })
    .join(", ");
  const totalLeadsCount = statistics?.total ?? pageMeta.total ?? leads.length;
  const wonRate = totalLeadsCount ? Math.round((wonCount / totalLeadsCount) * 100) : 0;
  const openCount = Math.max(0, totalLeadsCount - wonCount - lostCount);
  const conversionGradient = totalLeadsCount
    ? `#28c76f 0% ${(wonCount / totalLeadsCount) * 100}%, #5b8def ${((wonCount) / totalLeadsCount) * 100}% ${((wonCount + openCount) / totalLeadsCount) * 100}%, #ea5455 ${((wonCount + openCount) / totalLeadsCount) * 100}% 100%`
    : "#e8e8f2 0% 100%";
  const activityDays = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - 6 + index);
    const nextDay = new Date(day);
    nextDay.setDate(day.getDate() + 1);
    return {
      label: day.toLocaleDateString(undefined, { weekday: "short" }),
      count: leads.filter((lead) => {
        const created = new Date(lead.createdAt);
        return created >= day && created < nextDay;
      }).length,
    };
  });
  const activityMax = Math.max(1, ...activityDays.map((day) => day.count));
  const activityPoints = activityDays.map((day, index) => `${8 + index * 40.7},${82 - (day.count / activityMax) * 66}`).join(" ");
  const recentLeads = [...leads].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 3);
  const hasActiveFilters =
    Boolean(searchQuery) ||
    selectedSource !== "all" ||
    selectedStatus !== "all" ||
    selectedTemperature !== "all" || selectedLeadOwner !== "all" ||
    selectedAssignee !== "all" || selectedCreator !== "all";

  const monthlyBuckets = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 6 + index);
    return { year: date.getFullYear(), month: date.getMonth() };
  });
  const monthlySeries = (matches: (lead: Lead) => boolean, amount = false) =>
    monthlyBuckets.map(({ year, month }) =>
      leads
        .filter((lead) => {
          const created = new Date(lead.createdAt);
          return created.getFullYear() === year && created.getMonth() === month && matches(lead);
        })
        .reduce((sum, lead) => sum + (amount ? lead.potentialValue : 1), 0)
    );

  const clearLeadFilters = () => {
    setSearchQuery("");
    setSelectedSource("all");
    setSelectedStatus("all");
    setSelectedTemperature("all");
    setSelectedLeadOwner("all");
    setSelectedAssignee("all");
    setSelectedCreator("all");
  };
  const openNewLead = () => {
    setCurrentLead(null);
    setIsFormOpen(true);
  };
  const openLeadPanel = (lead: Lead) => {
    // Remember the row or card that opened the panel so closing it (Escape, X) returns focus there (NEW-044).
    const active = document.activeElement;
    sidePanelOpenerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setSidePanelLead(lead);
    setIsSidePanelOpen(true);
  };
  const restoreSidePanelFocus = (event: Event) => {
    event.preventDefault();
    const active = document.activeElement;
    // Something else (e.g. the edit dialog opened from the panel) already has focus: leave it.
    if (active && active !== document.body && !(active as HTMLElement).closest?.(".pl-sheet")) return;
    const leadId = sidePanelLead?.id;
    const opener = sidePanelOpenerRef.current?.isConnected
      ? sidePanelOpenerRef.current
      : leadId ? document.querySelector<HTMLElement>(`[data-lead-opener="${CSS.escape(leadId)}"]`) : null;
    opener?.focus({ preventScroll: true });
  };
  const leadActionProps = (lead: Lead) => ({
    lead,
    isSelected: selectedLeads.has(lead.id),
    onSelect: () => toggleSelectLead(lead.id),
    onView: () => openLeadPanel(lead),
    onEdit: () => {
      setCurrentLead(lead);
      setIsFormOpen(true);
    },
    onDelete: () => {
      setLeadToDelete(lead);
      setIsDeleteAlertOpen(true);
    },
    onEmail: () => openLeadEmailComposer(lead),
    onCall: () => handleCallLead(lead),
    onDuplicate: () => void handleDuplicateLead(lead),
    onScheduleFollowUp: () => handleScheduleFollowUp(lead),
    onStatusChange: (status: Lead["status"]) => handleStatusChange(lead, status),
    canCreate: canCreateLeads,
    canUpdate: canUpdateLeads,
    aiStatus: aiRepStatuses.get(lead.id),
    canDelete: canDeleteLeads,
  });
  const quickTabs = [
    { value: "all", label: "All", count: statistics?.total ?? pageMeta.total, icon: "target" },
    { value: "new", label: "New", count: newCount, icon: "sparkle" },
    { value: "qualified", label: "Qualified", count: qualifiedCount, icon: "star" },
    { value: "hot", label: "Hot", count: hotCount, icon: "bolt" },
    { value: "won", label: "Won", count: wonCount, icon: "trophy" },
    { value: "lost", label: "Lost", count: lostCount, icon: "close" },
  ];
  const pickQuickTab = (value: string) => {
    setActiveTab(value);
    setSelectedStatus("all");
    setSelectedTemperature("all");
  };
  const allSelected = selectedLeads.size === filteredLeads.length && filteredLeads.length > 0;
  const someSelected = selectedLeads.size > 0 && !allSelected;
  const sourceDonut = sourceChart.map(({ label, count }) => ({ name: label, v: count }));
  const conversionDonut = [
    { name: "Won", v: wonCount },
    { name: "Open", v: openCount },
    { name: "Lost", v: lostCount },
  ];
  const employeeName = (id: string) => employees.find((employee) => employee.id === id)?.name || "Employee";
  const sortOptions = [
    { value: "date", label: "Date added", icon: "calendar" },
    { value: "score", label: "Lead score", icon: "target" },
    { value: "value", label: "Value", icon: "dollar" },
    { value: "name", label: "Name", icon: "user" },
  ];
  const activeChips: Array<{ key: string; label: string; clear: () => void }> = [
    searchQuery ? { key: "q", label: `“${searchQuery}”`, clear: () => setSearchQuery("") } : null,
    selectedSource !== "all"
      ? { key: "source", label: `Source: ${leadSources.find((source) => source.id === selectedSource)?.name || getSourceInfo(selectedSource).name}`, clear: () => setSelectedSource("all") }
      : null,
    selectedStatus !== "all" ? { key: "status", label: `Status: ${leadStatuses.find((s) => s.id === selectedStatus)?.name}`, clear: () => setSelectedStatus("all") } : null,
    selectedTemperature !== "all"
      ? { key: "temp", label: `Temp: ${selectedTemperature.charAt(0).toUpperCase() + selectedTemperature.slice(1)}`, clear: () => setSelectedTemperature("all") }
      : null,
    selectedLeadOwner !== "all"
      ? { key: "owner", label: `Owner: ${selectedLeadOwner.startsWith("employee:") ? employeeName(selectedLeadOwner.slice(9)) : selectedLeadOwner}`, clear: () => setSelectedLeadOwner("all") }
      : null,
    selectedAssignee !== "all"
      ? { key: "assignee", label: `Assigned: ${selectedAssignee === "unassigned" ? "Unassigned" : employeeName(selectedAssignee)}`, clear: () => setSelectedAssignee("all") }
      : null,
    selectedCreator !== "all"
      ? { key: "creator", label: `Created: ${selectedCreator === "system" ? "System / Integration" : employeeName(selectedCreator)}`, clear: () => setSelectedCreator("all") }
      : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;

  let leadBody: React.ReactNode;
  if (loading) {
    leadBody = <TplLoading rows={isMobile ? 4 : 5} />;
  } else if (loadError) {
    leadBody = <TplError title="Couldn’t load leads" body={loadError} onRetry={() => void loadLeads()} />;
  } else if (!filteredLeads.length) {
    leadBody = (
      <Empty
        icon="target"
        title={hasActiveFilters ? "No matching leads" : "No leads yet"}
        body={hasActiveFilters ? "Try clearing a filter or changing your search." : "Add your first lead to start building the pipeline."}
        action={
          hasActiveFilters ? (
            <button type="button" className="btn sm soft" onClick={clearLeadFilters}>
              Clear filters
            </button>
          ) : canCreateLeads ? (
            <button type="button" className="btn sm accent" onClick={openNewLead}>
              <TplIcon name="plus" size={15} /> Add lead
            </button>
          ) : null
        }
      />
    );
  } else if (isMobile) {
    leadBody = (
      <div className="lp-stack" style={{ gap: 12 }}>
        <p className="lp-muted" style={{ marginTop: 0 }}>
          Swipe right to qualify, swipe left to archive, long press to multi-select.
        </p>
        {filteredLeads.map((lead) => (
          <MobileLeadCard
            key={lead.id}
            lead={lead}
            isSelected={selectedLeads.has(lead.id)}
            onSelect={() => toggleSelectLead(lead.id)}
            onOpen={() => openLeadPanel(lead)}
            onQualify={() => handleStatusChange(lead, LeadStatus.QUALIFIED)}
            onArchive={() => handleArchiveLead(lead)}
            canUpdate={canUpdateLeads}
          />
        ))}
      </div>
    );
  } else if (viewMode === "list") {
    leadBody = (
      <div className="table-wrap rv" style={{ "--i": 2 } as React.CSSProperties}>
        <table className="table ct-table">
          <thead>
            <tr>
              <th className="th-check">
                <TCheckbox checked={allSelected} mixed={someSelected} onChange={toggleSelectAll} label="Select all leads on this page" />
              </th>
              <th>Lead</th>
              <th className="hide-sm">Company</th>
              <th className="hide-md">Phone</th>
              <th>Status</th>
              <th className="hide-sm">Score</th>
              <th className="num">Value</th>
              <th className="hide-md">Lead owner</th>
              <th className="hide-md">Assigned to</th>
              <th className="hide-md">Created</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody key={`${activeTab}-${page}-${sortBy}-${sortOrder}`}>
            {filteredLeads.map((lead, index) => (
              <LeadRow key={lead.id} index={index} {...leadActionProps(lead)} />
            ))}
          </tbody>
        </table>
      </div>
    );
  } else {
    leadBody = (
      <div className="co-grid">
        {filteredLeads.map((lead, index) => (
          <LeadCard key={lead.id} index={index} {...leadActionProps(lead)} />
        ))}
      </div>
    );
  }

  return (
    <TplPage root="lp-page all-leads-page" testId="all-leads-page" {...(isMobile ? handlers : {})}>
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      <PageHead title="All leads" eyebrow="Leads" sub="Capture, qualify and follow up every enquiry — then turn the warm ones into deals.">
        <CoachMark label="About capturing leads">Save contact details and the request before assigning follow-up work. Converting a qualified lead is a separate confirmed action.</CoachMark>
        {canImportLeads ? (
          <button type="button" className="btn outline" onClick={() => setIsImportOpen(true)} disabled={bulkActionLoading === "import"}>
            <TplIcon name="upload" size={17} /> Import
          </button>
        ) : null}
        <button type="button" className="btn outline" onClick={() => void handleExportAll()} disabled={bulkActionLoading === "export"} title="Export every lead that matches the current filters">
          <TplIcon name="download" size={17} /> Export CSV
        </button>
        {canCreateLeads ? (
          <button type="button" className="btn accent" data-testid="demo-create-lead-toolbar" onClick={openNewLead}>
            <TplIcon name="userPlus" size={17} /> Add lead
          </button>
        ) : null}
      </PageHead>

      {isOffline ? <TplNotice>You’re offline. Showing the latest cached leads until the connection comes back.</TplNotice> : null}

      <KpiRow
        cards={[
          { id: "total", label: "Total leads", icon: "target", value: Number(statistics?.total ?? pageMeta.total) || 0, note: "created by month", color: "var(--accent)", spark: monthlySeries(() => true), onClick: () => pickQuickTab("all") },
          { id: "hot", label: "Hot leads", icon: "bolt", value: hotCount, note: "created by month", color: "var(--red)", bars: monthlySeries((lead) => lead.temperature === "HOT"), onClick: () => pickQuickTab("hot") },
          { id: "qualified", label: "Qualified", icon: "star", value: qualifiedCount, note: "created by month", color: "var(--amber)", spark: monthlySeries((lead) => lead.status === "QUALIFIED"), onClick: () => pickQuickTab("qualified") },
          { id: "won", label: "Won deals", icon: "trophy", value: wonCount, note: "created by month", color: "var(--green)", bars: monthlySeries((lead) => lead.status === "WON"), ring: totalLeadsCount ? wonCount / totalLeadsCount : 0, onClick: () => pickQuickTab("won") },
          { id: "value", label: "Total value", icon: "dollar", value: totalValue, fmt: (n) => formatCurrency(n), note: "potential value by month", color: "var(--teal)", spark: monthlySeries(() => true, true) },
        ]}
      />

      <div className="lp-split">
        <aside className="lp-rail" aria-label="Lead filters and source summary">
          <Card d={180}>
            <CardHead title="Quick filters" sub="Jump to a slice of your leads" />
            <div className="lp-quick">
              {quickTabs.map((tab) => (
                <button key={tab.value} type="button" className={cn(activeTab === tab.value && "on")} onClick={() => pickQuickTab(tab.value)}>
                  <TplIcon name={tab.icon} size={16} />
                  <span>{tab.label}</span>
                  <b>{tab.count}</b>
                </button>
              ))}
            </div>
          </Card>

          <Card className="src-card" d={240}>
            <CardHead title="Leads by source" sub="Share of the leads on this page" />
            {sourceDonut.length ? (
              <>
                <div style={{ display: "grid", placeItems: "center", margin: "6px 0 14px" }}>
                  <Donut data={sourceDonut} colors={SRC_COLORS} size={168} stroke={22}>
                    <span className="donut-txt">
                      <small>Total</small>
                      <strong>
                        <CountUp value={leads.length} delay={300} />
                      </strong>
                      <em>leads</em>
                    </span>
                  </Donut>
                </div>
                <ul className="lp-rows">
                  {leadSourceSummary.map(([source, count], index) => {
                    const percentage = leads.length ? Math.round((count / leads.length) * 100) : 0;
                    return (
                      <li key={source}>
                        <button type="button" className="lp-row" onClick={() => filterBySourceName(source)} disabled={!sourceIdForName(source)} title={sourceIdForName(source) ? `Show only ${getSourceInfo(source).name} leads` : "These leads have no lead source to filter by"}>
                          <i className="lp-dot" style={{ background: SRC_COLORS[index % SRC_COLORS.length] }} />
                          <span>{getSourceInfo(source).name}</span>
                          <b>{count}</b>
                          <em>{percentage}%</em>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="lp-muted">Sources appear as leads are added.</p>
            )}
          </Card>
        </aside>

        <Card className="ct-table-card all-leads-main-card" d={300}>
          <div className="toolbar rv" style={{ "--i": 0 } as React.CSSProperties}>
            <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search leads…" />
            <span className="grow" />
            {isMobile ? (
              <button type="button" className="icon-btn" onClick={() => setIsFilterDrawerOpen(true)} aria-label="Filters" data-tip="Filters">
                <TplIcon name="filter" size={17} />
              </button>
            ) : (
              <>
                <TSelect
                  value={selectedSource}
                  onChange={setSelectedSource}
                  label="Source"
                  options={[{ value: "all", label: "All sources", icon: "globe" }, ...leadSources.map((source) => ({ value: source.id, label: source.name }))]}
                />
                <TSelect
                  value={selectedLeadOwner}
                  onChange={setSelectedLeadOwner}
                  label="Lead owner"
                  options={[
                    { value: "all", label: "All owners", icon: "users" },
                    { value: "COMPANY", label: "Company" },
                    { value: "EMPLOYEE", label: "Employee-sourced" },
                    { value: "UNCLASSIFIED", label: "Unclassified" },
                    ...(canAssignLeads ? employees.map((employee) => ({ value: `employee:${employee.id}`, label: employee.name })) : []),
                  ]}
                />
                {canAssignLeads ? (
                  <TSelect
                    value={selectedAssignee}
                    onChange={setSelectedAssignee}
                    label="Assigned rep"
                    options={[{ value: "all", label: "All reps", icon: "user" }, { value: "unassigned", label: "Unassigned" }, ...employees.map((employee) => ({ value: employee.id, label: employee.name }))]}
                  />
                ) : null}
                {canAssignLeads ? (
                  <TSelect
                    value={selectedCreator}
                    onChange={setSelectedCreator}
                    label="Created by"
                    options={[{ value: "all", label: "All creators", icon: "edit" }, { value: "system", label: "System / Integration" }, ...employees.map((employee) => ({ value: employee.id, label: employee.name }))]}
                  />
                ) : null}
                <TSelect
                  value={selectedStatus}
                  onChange={(value: string) => {
                    setSelectedStatus(value);
                    setActiveTab("all");
                  }}
                  label="Status"
                  options={[{ value: "all", label: "All statuses", icon: "tag" }, ...leadStatuses.map((status) => ({ value: status.id, label: status.name }))]}
                />
                <TSelect
                  value={selectedTemperature}
                  onChange={setSelectedTemperature}
                  label="Temperature"
                  options={[
                    { value: "all", label: "Any temperature", icon: "bolt" },
                    { value: "hot", label: "Hot" },
                    { value: "warm", label: "Warm" },
                    { value: "cold", label: "Cold" },
                  ]}
                />
                <TSelect value={sortBy} onChange={setSortBy} icon="sort" label="Sort by" align="end" options={sortOptions} />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"))}
                  aria-label={sortOrder === "asc" ? "Sort descending" : "Sort ascending"}
                  data-tip={sortOrder === "asc" ? "Ascending" : "Descending"}
                >
                  <TplIcon name={sortOrder === "asc" ? "arrowUp" : "arrowDown"} size={17} />
                </button>
                <Segmented
                  size="sm"
                  iconOnly
                  label="Lead view"
                  value={viewMode}
                  onChange={setViewMode}
                  items={[
                    { value: "list", label: "List", icon: "list" },
                    { value: "grid", label: "Cards", icon: "grid" },
                  ]}
                />
              </>
            )}
          </div>

          <div className="ct-status rv" style={{ "--i": 1 } as React.CSSProperties}>
            <Segmented size="sm" label="Lead status" value={activeTab} onChange={pickQuickTab} items={quickTabs.map(({ value, label, count }) => ({ value, label, count }))} />
          </div>

          {activeChips.length ? (
            <div className="lp-chips">
              {activeChips.map((chip) => (
                <button key={chip.key} type="button" className="filter-chip" onClick={chip.clear}>
                  {chip.label}
                  <TplIcon name="close" size={13} stroke={2.4} />
                </button>
              ))}
              <button type="button" className="btn sm ghost" onClick={clearLeadFilters}>
                Clear all
              </button>
            </div>
          ) : null}

          {selectedLeads.size > 0 && !isMobile ? (
            <div className="bulkbar">
              <TCheckbox checked mixed={!allSelected} onChange={() => setSelectedLeads(new Set())} label="Clear selection" />
              <span className="grow">{selectedLeads.size} selected</span>
              <button type="button" className="btn sm outline" onClick={handleBulkEmail}>
                <TplIcon name="mail" size={15} /> Email
              </button>
              {canUpdateLeads ? (
                <button type="button" className="btn sm outline" onClick={() => setIsBulkTagsOpen(true)}>
                  <TplIcon name="tag" size={15} /> Add tags
                </button>
              ) : null}
              {canAssignLeads ? (
                <button type="button" className="btn sm outline" onClick={() => setIsBulkAssignOpen(true)}>
                  <TplIcon name="userPlus" size={15} /> Assign
                </button>
              ) : null}
              {aiRepEnabled && canUpdateLeads ? (
                <button type="button" className="btn sm outline" disabled={bulkActionLoading === "airep"} onClick={() => void handleBulkAiRep()}>
                  <TplIcon name="sparkle" size={15} /> Assign to AI Sales Rep
                </button>
              ) : null}
              {canUpdateLeads ? (
                <TSelect
                  value=""
                  align="end"
                  label="Change status"
                  onChange={(value: string) => value && void handleBulkStatusUpdate(value as Lead["status"])}
                  options={[{ value: "", label: "Status", icon: "refresh" }, ...leadStatuses.map((status) => ({ value: status.id, label: status.name }))]}
                />
              ) : null}
              {canUpdateLeads ? (
                <TSelect
                  value=""
                  align="end"
                  label="Change temperature"
                  onChange={(value: string) => value && void handleBulkTemperatureUpdate(value as LeadTemperature)}
                  options={[
                    { value: "", label: "Temp", icon: "bolt" },
                    { value: LeadTemperature.HOT, label: "Hot" },
                    { value: LeadTemperature.WARM, label: "Warm" },
                    { value: LeadTemperature.COLD, label: "Cold" },
                  ]}
                />
              ) : null}
              <button type="button" className="btn sm outline" onClick={handleBulkExport}>
                <TplIcon name="download" size={15} /> Export
              </button>
              {canDeleteLeads ? (
                <button type="button" className="btn sm danger" onClick={() => void handleBulkDelete()}>
                  <TplIcon name="trash" size={15} /> Delete
                </button>
              ) : null}
            </div>
          ) : null}

          {leadBody}

          <TplPager
            page={page}
            pages={pageMeta.totalPages}
            onPage={setPage}
            disabled={loading}
            summary={
              <>
                <b>{pageMeta.total}</b> lead{pageMeta.total === 1 ? "" : "s"} · page <b>{page}</b> of <b>{pageMeta.totalPages}</b>
              </>
            }
          />
        </Card>
      </div>

      <section className="lp-insights" aria-label="Lead analytics">
        <Card d={420}>
          <CardHead title="Lead activity" sub="Leads created in the last 7 days" />
          {activityDays.some((day) => day.count > 0) ? (
            <AreaChart labels={activityDays.map((day) => day.label)} series={[{ name: "Leads", values: activityDays.map((day) => day.count), color: "var(--accent)", fill: true }]} height={150} zero />
          ) : (
            <Empty icon="chart" title="No new leads this week" body="New leads appear here day by day." />
          )}
        </Card>

        <Card className="src-card" d={480}>
          <CardHead title="Conversion rate" sub="Won, open and lost leads" />
          <div className="src-body">
            <Donut data={conversionDonut} colors={["var(--green)", "var(--blue)", "var(--red)"]} size={132} stroke={18}>
              <span className="donut-txt">
                <small>Won</small>
                <strong>{wonRate}%</strong>
              </span>
            </Donut>
            <ul className="src-legend">
              {conversionDonut.map((item, index) => (
                <li key={item.name} style={{ "--i": index } as React.CSSProperties}>
                  <i className="sw" style={{ background: ["var(--green)", "var(--blue)", "var(--red)"][index] }} />
                  <span>{item.name}</span>
                  <b>{item.v}</b>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card d={540}>
          <CardHead title="Top sources" sub="Where most leads come from" />
          {leadSourceSummary.length ? (
            <ul className="lp-rows">
              {leadSourceSummary.slice(0, 3).map(([source, count], index) => {
                const percentage = leads.length ? Math.round((count / leads.length) * 100) : 0;
                return (
                  <li key={source}>
                    <button type="button" className="lp-row" onClick={() => filterBySourceName(source)} disabled={!sourceIdForName(source)} title={sourceIdForName(source) ? `Show only ${getSourceInfo(source).name} leads` : "These leads have no lead source to filter by"} style={{ "--kc": SRC_COLORS[index % SRC_COLORS.length] } as React.CSSProperties}>
                      <span className="lp-ic">
                        <TplIcon name="globe" size={16} />
                      </span>
                      <span>
                        <strong>{getSourceInfo(source).name}</strong>
                        <TProgress value={percentage} color={SRC_COLORS[index % SRC_COLORS.length]} thin />
                      </span>
                      <b>{count}</b>
                      <em>{percentage}%</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="lp-muted">Sources appear as leads are added.</p>
          )}
        </Card>

        <Card d={600}>
          <CardHead title="Recent leads" sub="The newest enquiries">
            <button type="button" className="btn sm ghost" onClick={() => { setActiveTab("all"); setSearchQuery(""); }}>
              View all
            </button>
            {canCreateLeads ? (
              <button type="button" className="icon-btn sm" onClick={openNewLead} aria-label="Add new lead" data-tip="Add new lead">
                <TplIcon name="plus" size={16} />
              </button>
            ) : null}
          </CardHead>
          {recentLeads.length ? (
            <ul className="lp-rows">
              {recentLeads.map((lead) => {
                const name = leadName(lead);
                return (
                  <li key={lead.id}>
                    <button type="button" className="lp-row" onClick={() => openLeadPanel(lead)}>
                      <TAvatar name={name} hue={hueOf(name)} size={32} />
                      <span>
                        <strong>{name}</strong>
                        <small>{getStatusInfo(lead.status).name}</small>
                      </span>
                      <em>{new Date(lead.createdAt).toLocaleDateString()}</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="lp-muted">Recent leads appear here.</p>
          )}
        </Card>
      </section>

      {isMobile && (
        <>
          {selectedLeads.size > 0 && (
            <div className="bulkbar lp-mobile-bulk">
              <span className="grow">{selectedLeads.size} selected</span>
              <button type="button" className="btn sm outline" onClick={handleBulkEmail}>
                <TplIcon name="mail" size={15} /> Email
              </button>
              {canAssignLeads ? (
                <button type="button" className="btn sm outline" onClick={() => setIsBulkAssignOpen(true)}>
                  <TplIcon name="userPlus" size={15} /> Assign
                </button>
              ) : null}
              {aiRepEnabled && canUpdateLeads ? (
                <button type="button" className="btn sm outline" disabled={bulkActionLoading === "airep"} onClick={() => void handleBulkAiRep()}>
                  <TplIcon name="sparkle" size={15} /> AI Rep
                </button>
              ) : null}
              {canDeleteLeads ? (
                <button type="button" className="btn sm danger" onClick={() => void handleBulkDelete()}>
                  <TplIcon name="trash" size={15} /> Delete
                </button>
              ) : null}
              <button type="button" className="icon-btn sm" onClick={() => setSelectedLeads(new Set())} aria-label="Clear selection">
                <TplIcon name="close" size={15} />
              </button>
            </div>
          )}

          {selectedLeads.size === 0 && canCreateLeads && (
            <MobileCreateFab onClick={openNewLead} ariaLabel="Add Lead" className="bg-primary shadow-pop hover:bg-brand-active">
              <Plus size={22} />
            </MobileCreateFab>
          )}
        </>
      )}
      {/* Dialogs */}
      <LeadImportDialog
        open={isImportOpen}
        onOpenChange={setIsImportOpen}
        employees={employees}
        leadSources={leadSources}
        canAssignLeads={canAssignLeads}
        onImported={loadLeads}
        resolveTagIdsByNames={resolveTagIdsByNames}
      />

      <LeadFormDialog
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setCurrentLead(null);
          // Opened from a lead's detail page ("Edit lead"): go back there after save or cancel.
          const returnTo = editReturnToRef.current;
          editReturnToRef.current = null;
          if (returnTo) navigate(returnTo);
        }}
        lead={currentLead}
        onSubmit={currentLead ? handleEditLead : handleAddLead}
      />

      <LeadDetailsDialog
        isOpen={isDetailsOpen}
        onClose={() => {
          setIsDetailsOpen(false);
          setCurrentLead(null);
        }}
        lead={currentLead}
        onEdit={() => {
          setIsDetailsOpen(false);
          setIsFormOpen(true);
        }}
        onStatusChange={(status) => {
          if (currentLead) {
            handleStatusChange(currentLead, status);
          }
        }}
        canEdit={canUpdateLeads}
      />

      <AlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Lead</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this lead? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteLead}
              className="bg-destructive hover:bg-destructive rounded-md"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Duplicate Warning Dialog ── */}
      <AlertDialog open={isDuplicateWarningOpen} onOpenChange={setIsDuplicateWarningOpen}>
        <AlertDialogContent className="rounded-md max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-warning">
              <AlertCircle size={20} />
              Potential Duplicate Detected
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  We found {duplicateMatches.length} existing lead{duplicateMatches.length > 1 ? 's' : ''} that may be a duplicate. Review before creating.
                </p>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {duplicateMatches.map((match: any) => (
                    <div key={match.leadId} className="flex items-center justify-between p-3 bg-warning/10 border border-warning rounded-md">
                      <div className="flex-1">
                        <p className="font-medium text-foreground text-sm">{match.leadName}</p>
                        {match.leadNumber && <p className="text-xs text-muted-foreground">{match.leadNumber}</p>}
                        <div className="flex flex-wrap gap-1 mt-1">
                          {match.matchedFields?.map((f: string) => (
                            <span key={f} className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-warning/10 text-warning">
                              {f}
                            </span>
                          ))}
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">Confidence: {match.confidenceScore}%</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="ml-2 rounded-md text-xs"
                        onClick={() => handleMergeWithDuplicate(match.leadId)}
                      >
                        Merge
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md" onClick={() => {
              setIsDuplicateWarningOpen(false);
              setPendingLeadData(null);
              setPendingLeadAssignmentId(undefined);
              setDuplicateMatches([]);
            }}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleCreateAnyway}
              className="bg-warning hover:bg-warning rounded-md"
            >
              Create Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ScheduleMeetingDialog
        isOpen={isMeetingDialogOpen}
        onClose={closeMeetingDialog}
        lead={pendingQualifiedLead}
        onSchedule={handleMeetingSchedule}
        onSkip={handleSkipMeeting}
        mode={meetingDialogMode}
      />

      {canAssignLeads ? (
        <Dialog open={isBulkAssignOpen} onOpenChange={setIsBulkAssignOpen}>
          <DialogContent className="rounded-md sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Assign Selected Leads</DialogTitle>
              <DialogDescription>
                Choose the team member who should own these {selectedLeads.size} lead(s).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Label htmlFor="bulkAssignedToId">Assign to</Label>
              <Select value={bulkAssignedToId} onValueChange={setBulkAssignedToId}>
                <SelectTrigger id="bulkAssignedToId" className="rounded-md">
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {employees.map((employee) => (
                    <SelectItem key={employee.id} value={employee.id} className="rounded-md">
                      {employee.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" className="rounded-md" onClick={() => setIsBulkAssignOpen(false)}>
                Cancel
              </Button>
              <Button type="button" className="rounded-md" onClick={() => void handleBulkAssign()} disabled={bulkActionLoading === "assign"}>
                {bulkActionLoading === "assign" ? "Assigning..." : "Assign Leads"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      <Dialog open={isBulkTagsOpen} onOpenChange={setIsBulkTagsOpen}>
        <DialogContent className="rounded-md sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Tags</DialogTitle>
            <DialogDescription>
              Add one or more comma-separated tags to the {selectedLeads.size} selected lead(s).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="bulkTagsInput">Tags</Label>
            <Input
              id="bulkTagsInput"
              value={bulkTagsInput}
              onChange={(event) => setBulkTagsInput(event.target.value)}
              placeholder="Hot Lead, Enterprise, Demo Booked"
              className="rounded-md"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="rounded-md" onClick={() => setIsBulkTagsOpen(false)}>
              Cancel
            </Button>
            <Button type="button" className="rounded-md" onClick={() => void handleBulkAddTags()} disabled={bulkActionLoading === "tags"}>
              {bulkActionLoading === "tags" ? "Saving..." : "Add Tags"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Drawer open={isMobile && isFilterDrawerOpen} onOpenChange={setIsFilterDrawerOpen}>
        <DrawerContent className="max-h-[90dvh]">
          <DrawerHeader>
            <DrawerTitle>Filter Leads</DrawerTitle>
            <DrawerDescription>Refine the mobile lead list and sort order.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 px-4 pb-4">
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Lead Source</Label>
              <Select value={selectedSource} onValueChange={setSelectedSource}>
                <SelectTrigger className="rounded-md">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All Sources</SelectItem>
                  {leadSources.map((source) => <SelectItem key={source.id} value={source.id}>{source.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Lead Owner</Label>
              <Select value={selectedLeadOwner} onValueChange={setSelectedLeadOwner}>
                <SelectTrigger className="rounded-md"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Owners</SelectItem>
                  <SelectItem value="COMPANY">Company</SelectItem>
                  <SelectItem value="EMPLOYEE">Employee-sourced</SelectItem>
                  <SelectItem value="UNCLASSIFIED">Unclassified</SelectItem>
                  {canAssignLeads && employees.map((employee) =>
                    <SelectItem key={employee.id} value={`employee:${employee.id}`}>{employee.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {canAssignLeads && <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Assigned Rep</Label>
              <Select value={selectedAssignee} onValueChange={setSelectedAssignee}>
                <SelectTrigger className="rounded-md"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Reps</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                  {employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
            {canAssignLeads && <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Created By</Label>
              <Select value={selectedCreator} onValueChange={setSelectedCreator}>
                <SelectTrigger className="rounded-md"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Creators</SelectItem>
                  <SelectItem value="system">System / Integration</SelectItem>
                  {employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Status</Label>
              <Select value={selectedStatus} onValueChange={(value) => { setSelectedStatus(value); setActiveTab("all"); }}>
                <SelectTrigger className="rounded-md">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All Statuses</SelectItem>
                  {leadStatuses.map((status) => (
                    <SelectItem key={status.id} value={status.id} className="rounded-md">
                      {status.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Temperature</Label>
              <Select value={selectedTemperature} onValueChange={setSelectedTemperature}>
                <SelectTrigger className="rounded-md">
                  <SelectValue placeholder="All Temperatures" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="all" className="rounded-md">All</SelectItem>
                  <SelectItem value="hot" className="rounded-md">Hot</SelectItem>
                  <SelectItem value="warm" className="rounded-md">Warm</SelectItem>
                  <SelectItem value="cold" className="rounded-md">Cold</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Sort By</Label>
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as typeof sortBy)}>
                <SelectTrigger className="rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="date" className="rounded-md">Date Added</SelectItem>
                  <SelectItem value="score" className="rounded-md">Lead Score</SelectItem>
                  <SelectItem value="value" className="rounded-md">Value</SelectItem>
                  <SelectItem value="name" className="rounded-md">Name</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Sort Order</Label>
              <Select value={sortOrder} onValueChange={(value) => setSortOrder(value as typeof sortOrder)}>
                <SelectTrigger className="rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="desc" className="rounded-md">Descending</SelectItem>
                  <SelectItem value="asc" className="rounded-md">Ascending</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DrawerFooter className="border-t bg-card">
            <Button
              variant="outline"
              className="rounded-md"
              onClick={() => {
                setSearchQuery("");
                setSelectedSource("all");
                setSelectedStatus("all");
                setSelectedTemperature("all");
                setSortBy("date");
                setSortOrder("desc");
              }}
            >
              Clear Filters
            </Button>
            <Button className="rounded-md bg-primary hover:bg-brand-active" onClick={() => setIsFilterDrawerOpen(false)}>
              Apply Filters
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Lead Side Panel */}
      <Sheet open={isSidePanelOpen} onOpenChange={setIsSidePanelOpen}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto" onCloseAutoFocus={restoreSidePanelFocus}>
          {sidePanelLead && (() => {
            const lead = sidePanelLead;
            const statusInfo = getStatusInfo(lead.status);
            const tempInfo = getTemperatureInfo(lead.temperature);
            const TempIcon = tempInfo.icon;
            return (
              <>
                <SheetHeader className="pb-4 border-b border-border">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-12 w-12">
                      <AvatarFallback className="bg-subtle text-foreground font-medium">
                        {getInitials(lead.firstName, lead.lastName)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <SheetTitle className="text-lg">{lead.firstName} {lead.lastName}</SheetTitle>
                      <p className="text-sm text-muted-foreground">{lead.companyName || lead.email}</p>
                    </div>
                  </div>
                </SheetHeader>

                <div className="space-y-5 pt-5">
                  {/* Status & Temperature */}
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium"
                      style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
                    >
                      {statusInfo.icon && <statusInfo.icon size={12} />}
                      {statusInfo.name}
                    </span>
                    <span className={cn(
                      "inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium",
                    )} style={{ color: tempInfo.color, backgroundColor: tempInfo.bg }}>
                      <TempIcon size={12} />
                      {tempInfo.label}
                    </span>
                    <span className="ml-auto text-sm font-semibold" style={{ color: getScoreColor(lead.displayScore) }}>
                      Score: {formatLeadScore(lead.leadScore, lead.leadScoreScale)}
                    </span>
                  </div>

                  {/* Contact Info */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Contact</h4>
                    <div className="space-y-2">
                      {lead.email && (
                        <div className="flex items-center gap-2 text-sm">
                          <Mail size={14} className="text-muted-foreground" />
                          <a href={`mailto:${lead.email}`} className="text-muted-foreground hover:text-primary">{lead.email}</a>
                        </div>
                      )}
                      {lead.phone && (
                        <div className="flex items-center gap-2 text-sm">
                          <Phone size={14} className="text-muted-foreground" />
                          <a href={`tel:${lead.phone}`} className="text-muted-foreground hover:text-primary">{lead.phone}</a>
                        </div>
                      )}
                      {lead.location && (
                        <div className="flex items-center gap-2 text-sm">
                          <MapPin size={14} className="text-muted-foreground" />
                          <span className="text-muted-foreground">{lead.location}</span>
                        </div>
                      )}
                      {lead.companyName && (
                        <div className="flex items-center gap-2 text-sm">
                          <Building2 size={14} className="text-muted-foreground" />
                          <span className="text-muted-foreground">{lead.companyName}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Value */}
                  {lead.potentialValue > 0 && (
                    <div className="p-3 bg-background rounded-md">
                      <p className="text-xs text-muted-foreground mb-1">Potential Value</p>
                      <p className="text-lg font-bold text-foreground">{formatCurrency(lead.potentialValue)}</p>
                    </div>
                  )}

                  {/* Assigned To */}
                  <div className="p-3 bg-background rounded-md">
                    <p className="text-xs text-muted-foreground mb-1">Assigned To</p>
                    {lead.assignedTo ? (
                      <div className="flex items-center gap-2">
                        <Avatar className="h-6 w-6">
                          <AvatarFallback className="text-xs bg-subtle">
                            {lead.assignedTo.split(" ").map((n: string) => n[0]).join("")}
                          </AvatarFallback>
                        </Avatar>
                        <span className="font-medium text-foreground">{lead.assignedTo}</span>
                      </div>
                    ) : (
                      <span className="font-medium text-muted-foreground italic">Unassigned</span>
                    )}
                  </div>

                  {/* Company & Sales Need */}
                  {(lead.location || lead.productInterest || lead.industry || lead.companySize) && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Company & Sales Need</h4>
                      {lead.location && (
                        <p className="text-sm text-muted-foreground">
                          <MapPin size={14} className="inline mr-1 text-muted-foreground" />
                          {lead.location}{lead.city ? `, ${lead.city}` : ""}{lead.state ? ` ${lead.state}` : ""} {lead.zipCode || ""}
                        </p>
                      )}
                      {lead.productInterest && (
                        <p className="text-sm text-muted-foreground">
                          <Briefcase size={14} className="inline mr-1 text-muted-foreground" />
                          {lead.productInterest}
                        </p>
                      )}
                      {lead.industry && (
                        <p className="text-sm text-muted-foreground">
                          Industry: <span className="font-medium">{lead.industry}</span>
                        </p>
                      )}
                      {lead.companySize && (
                        <p className="text-sm text-muted-foreground">
                          Company Size: <span className="font-medium">{lead.companySize}</span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Notes */}
                  {lead.notes && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Notes</h4>
                      <p className="text-sm text-muted-foreground whitespace-pre-line">{getVisibleLeadNotes(lead.notes)}</p>
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="flex gap-2 pt-3 border-t border-border">
                    <Button
                      className="flex-1 rounded-md"
                      variant="outline"
                      onClick={() => {
                        setIsSidePanelOpen(false);
                        saveLeadDetailNavigationState(lead.id, leadDetailNavigationState);
                        navigate(`/leads/${lead.id}`, { state: leadDetailNavigationState });
                      }}
                    >
                      <ExternalLink size={14} className="mr-1" />
                      Full Details
                    </Button>
                    <Button
                      className="flex-1 rounded-md bg-primary hover:bg-brand-active text-primary-foreground"
                      onClick={() => {
                        setIsSidePanelOpen(false);
                        setCurrentLead(lead);
                        setIsFormOpen(true);
                      }}
                    >
                      <Pencil size={14} className="mr-1" />
                      Edit
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>

      <ComposeEmailSheet
        isOpen={Boolean(emailComposerTarget)}
        onClose={() => setEmailComposerTarget(null)}
        defaultRecipientEmail={emailComposerTarget?.to || null}
        defaultRecipientName={emailComposerTarget?.name || null}
        leadId={emailComposerTarget?.leadId}
      />
    </TplPage>
  );
};

export default AllLeads;
