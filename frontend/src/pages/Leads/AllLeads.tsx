import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import "./all-leads-reference.css";
import { CoachMark } from "@/features/guidance/CoachMark";
import { getLeads, createLead, updateLead, assignLead, deleteLead, updateLeadStatus, checkDuplicates, mergeLeads } from "@/features/leads";
import { getLeadPage, getLeadStatistics, type LeadStatistics } from "@/features/leads/services/leads-service";
import { formatLeadScore, getLeadScorePercent, getStoredLeadScore, getVisibleLeadNotes } from "@/features/leads/lead-presentation";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { LeadStatus, LeadTemperature } from "@/types/lead-contracts";
import { createCalendarEvent } from "@/features/calendar";
import { autocompleteAddress } from "@/services/address/address-service";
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
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { saveLeadDetailNavigationState } from "@/features/leads/lead-detail-navigation";
import AddressAutocompleteInput from "@/components/address/AddressAutocompleteInput";
import FieldErrorMessage from "@/components/forms/FieldErrorMessage";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import {
  getCanadianPhoneError,
  getCanadianPostalCodeError,
  getEmailAddressError,
  getPersonNameError,
  normalizeCanadianPostalCode,
  normalizeEmailAddress,
  normalizeWhitespace,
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

const pickTagColor = (tagName: string): string => {
  const palette = ["hsl(var(--primary))", "hsl(var(--primary))", "hsl(var(--warning))", "hsl(var(--destructive))", "hsl(var(--info))", "hsl(var(--primary))"];
  const hash = [...tagName].reduce((total, char) => total + char.charCodeAt(0), 0);
  return palette[hash % palette.length];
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
// STAT CARD COMPONENT
// ============================================

const StatCard = ({
  title,
  value,
  change,
  changeLabel,
  icon: Icon,
  color,
  prefix = "",
  suffix = "",
  delay = 0,
  sparklineData,
}: {
  title: string;
  value: string | number;
  change?: number;
  changeLabel?: string;
  icon: LucideIcon;
  color: string;
  prefix?: string;
  suffix?: string;
  delay?: number;
  sparklineData?: number[];
}) => {
  // Generate sparkline path from data
  const sparklinePath = useMemo(() => {
    const data = sparklineData || [];
    if (data.length < 2) return "";
    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1;
    const width = 120;
    const height = 30;
    const step = width / (data.length - 1);
    return data
      .map((v, i) => {
        const x = i * step;
        const y = height - ((v - min) / range) * (height - 4) - 2;
        return `${i === 0 ? "M" : "L"} ${x} ${y}`;
      })
      .join(" ");
  }, [sparklineData]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className="al-kpi-card group"
    >
      <div className="al-kpi-top">
        <div
          className="kpi-icon-container"
          style={{ backgroundColor: `${color}15`, color }}
        >
          <Icon size={18} />
        </div>
        <div className="al-kpi-text">
          <p className="kpi-title">{title}</p>
          <p className="kpi-value">
            {prefix}
            {typeof value === "number" ? value.toLocaleString() : value}
            {suffix}
          </p>
          {change !== undefined ? (
            <div className="kpi-trend up">
              {change >= 0 ? (
                <ArrowUpRight size={12} />
              ) : (
                <ArrowDownRight size={12} />
              )}
              <span>{Math.abs(change)}%</span>
              {changeLabel && <span className="kpi-trend-label">{changeLabel}</span>}
            </div>
          ) : changeLabel ? <div className="kpi-trend-label al-kpi-caption">{changeLabel}</div> : null}
        </div>
      </div>

      {/* Sparkline Chart */}
      {sparklinePath && (
        <div className="al-kpi-sparkline">
          <svg width="160" height="36" viewBox="0 0 120 30" preserveAspectRatio="none">
            <defs>
              <linearGradient id={`sparkGrad-${title.replace(/\s+/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.15" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d={sparklinePath + ` L 120 30 L 0 30 Z`}
              fill={`url(#sparkGrad-${title.replace(/\s+/g, "")})`}
            />
            <path
              d={sparklinePath}
              fill="none"
              stroke={color}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      )}
    </motion.div>
  );
};

// ============================================
// LEAD CARD COMPONENT (GRID VIEW)
// ============================================

const LeadCard = ({
  lead,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onEmail,
  onCall,
  onStatusChange,
  canCreate,
  canUpdate,
  canDelete,
  delay = 0,
}: {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEmail: () => void;
  onCall: () => void;
  onStatusChange: (status: Lead["status"]) => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  delay?: number;
}) => {
  const statusInfo = getStatusInfo(lead.status);
  const sourceInfo = getSourceInfo(lead.leadSourceName);
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;
  const SourceIcon = sourceInfo.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className={cn(
        "relative bg-card rounded-md border overflow-hidden transition-all group cursor-pointer",
        isSelected
          ? "border-primary ring-2 ring-primary/20"
          : "border-border hover:border-primary/30 hover:shadow-lg "
      )}
      onClick={onView}
    >
      {/* Selection & Actions */}
      <div className="absolute top-4 left-4 z-10 opacity-0 group-hover:opacity-100 transition-opacity">
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => {
            onSelect();
          }}
          onClick={(e) => e.stopPropagation()}
          className="data-[state=checked]:bg-primary data-[state=checked]:border-primary bg-card"
        />
      </div>

      <div
        className="absolute top-4 right-4 z-10 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md bg-card backdrop-blur-sm hover:bg-card"
            >
              <MoreHorizontal size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-md">
            <DropdownMenuItem onClick={onView} className="rounded-md">
              <Eye size={14} className="mr-2" /> View Details
            </DropdownMenuItem>
            {canUpdate ? (
              <DropdownMenuItem onClick={onEdit} className="rounded-md">
                <Pencil size={14} className="mr-2" /> Edit Lead
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={onEmail} className="rounded-md">
              <Mail size={14} className="mr-2" /> Send Email
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onCall} className="rounded-md">
              <Phone size={14} className="mr-2" /> Call
            </DropdownMenuItem>
            {canDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onDelete} className="rounded-md text-destructive focus:text-destructive">
                  <Trash2 size={14} className="mr-2" /> Delete
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Temperature Badge */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10">
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
          style={{ backgroundColor: tempInfo.bg, color: tempInfo.color }}
        >
          <TempIcon size={12} />
          {tempInfo.label}
        </span>
      </div>

      {/* Card Content */}
      <div className="p-5 pt-12">
        {/* Avatar & Basic Info */}
        <div className="text-center mb-4">
          <div className="relative inline-block mb-3">
            <Avatar className="h-16 w-16 border-2 border-card shadow-card">
              <AvatarImage src={lead.avatar} />
              <AvatarFallback className="bg-subtle/70 text-foreground font-bold">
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
          <h3 className="font-semibold text-foreground group-hover:text-primary transition-colors">
            {lead.firstName} {lead.lastName}
          </h3>
          <p className="text-sm text-muted-foreground">{lead.jobTitle}</p>
          <p className="text-xs text-muted-foreground">{lead.companyName}</p>
        </div>

        {/* Score */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-muted-foreground">Lead Score</span>
            <span className="text-sm font-bold" style={{ color: getScoreColor(lead.displayScore) }}>
              {formatLeadScore(lead.leadScore, lead.leadScoreScale)}
            </span>
          </div>
          {lead.displayScore !== null && <div className="w-full h-2 bg-subtle rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${lead.displayScore}%` }}
              transition={{ duration: 1, ease: "easeOut" }}
              className="h-full rounded-full"
              style={{ backgroundColor: getScoreColor(lead.displayScore) }}
            />
          </div>}
        </div>

        {/* Value */}
        <div className="text-center mb-4">
          <span className="text-xl sm:text-2xl font-bold text-foreground">
            {formatCurrency(lead.potentialValue, lead.currency)}
          </span>
          <p className="text-xs text-muted-foreground">Potential Value</p>
        </div>

        {/* Status */}
        <div className="flex items-center justify-center mb-4">
          <span
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium"
            style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: statusInfo.color }}
            />
            {statusInfo.name}
          </span>
        </div>

        {/* Contact Info */}
        <div className="space-y-2 mb-4">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Mail size={14} className="text-muted-foreground" />
            <span className="truncate">{lead.email}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <MapPin size={14} className="text-muted-foreground" />
            <span className="truncate">{lead.location}</span>
          </div>
        </div>

        {/* Tags */}
        {lead.tags && lead.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-4">
            {lead.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 bg-subtle text-muted-foreground rounded-md text-xs"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* AI Insight Badges */}
        {(() => {
          const insights = getLeadInsights(lead);
          return insights.length > 0 ? (
            <div className="flex flex-wrap gap-1 mb-4 justify-center">
              {insights.map((type) => (
                <AiInsightBadge key={type} type={type} />
              ))}
            </div>
          ) : null;
        })()}

        {/* Footer */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div className="flex items-center gap-2">
            {lead.assignedTo ? (
              <>
                <Avatar className="h-6 w-6">
                  <AvatarFallback className="text-xs bg-subtle">{lead.assignedTo.split(" ").map((n: string) => n[0]).join("")}</AvatarFallback>
                </Avatar>
                <span className="text-xs text-muted-foreground">{lead.assignedTo}</span>
              </>
            ) : (
              <span className="text-xs text-muted-foreground italic">Unassigned</span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">{getRelativeTime(lead.createdAt)}</span>
        </div>
      </div>
    </motion.div>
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
// LEAD ROW COMPONENT (TABLE VIEW)
// ============================================

const LeadRow = ({
  lead,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onEmail,
  onCall,
  onDuplicate,
  onScheduleFollowUp,
  onStatusChange,
  canCreate,
  canUpdate,
  canDelete,
}: {
  lead: Lead;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onEmail: () => void;
  onCall: () => void;
  onDuplicate: () => void;
  onScheduleFollowUp: () => void;
  onStatusChange: (status: Lead["status"]) => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}) => {
  const statusInfo = getStatusInfo(lead.status);
  const sourceInfo = getSourceInfo(lead.leadSourceName);
  const tempInfo = getTemperatureInfo(lead.temperature);
  const TempIcon = tempInfo.icon;
  const SourceIcon = sourceInfo.icon;

  return (
    <TableRow className="group hover:bg-brand-surface transition-colors cursor-pointer border-l-2 border-l-transparent hover:border-l-primary">
      <TableCell>
        <Checkbox
          checked={isSelected}
          onCheckedChange={onSelect}
          className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-3 cursor-pointer" onClick={onView}>
          <div className="relative">
            <Avatar className="h-10 w-10">
              <AvatarImage src={lead.avatar} />
              <AvatarFallback className="bg-subtle/70 text-foreground font-medium text-sm">
                {getInitials(lead.firstName, lead.lastName)}
              </AvatarFallback>
            </Avatar>
            <div
              className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center border border-card"
              style={{ backgroundColor: sourceInfo.color }}
            >
              <SourceIcon size={10} className="text-foreground" />
            </div>
          </div>
          <div>
            <p className="font-medium text-foreground group-hover:text-primary transition-colors">
              {lead.firstName} {lead.lastName}
            </p>
            <p className="text-sm text-muted-foreground">{lead.email}</p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <div>
          <p className="font-medium text-foreground">{lead.companyName || <span className="text-muted-foreground">—</span>}</p>
          <p className="text-sm text-muted-foreground">{lead.jobTitle}</p>
        </div>
      </TableCell>
      <TableCell>
        {lead.phone ? (
          <a href={`tel:${lead.phone}`} className="text-sm text-muted-foreground hover:text-primary transition-colors">
            {lead.phone}
          </a>
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell>
        <div onClick={(event) => event.stopPropagation()} className="min-w-[142px]">
          <Select
            value={lead.status}
            onValueChange={(value) => onStatusChange(value as Lead["status"])}
            disabled={!canUpdate}
          >
            <SelectTrigger
              className="h-8 w-[142px] rounded-md border-transparent px-2 text-xs font-medium"
              style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
            >
              <SelectValue placeholder="Stage" />
            </SelectTrigger>
            <SelectContent align="start" className="rounded-md">
              {manualLeadStageOptions.map((status) => (
                <SelectItem key={status.id} value={status.id} className="rounded-md">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: status.color }} />
                    {status.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <div className="flex-1 max-w-[80px]">
            <div className="flex items-center justify-between mb-1">
              <span className="text-sm font-medium" style={{ color: getScoreColor(lead.displayScore) }}>
                {formatLeadScore(lead.leadScore, lead.leadScoreScale)}
              </span>
            </div>
            {lead.displayScore !== null && <div className="w-full h-1.5 bg-subtle rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${lead.displayScore}%`,
                  backgroundColor: getScoreColor(lead.displayScore),
                }}
              />
            </div>}
          </div>
          <span
            className="p-1 rounded-md"
            style={{ backgroundColor: tempInfo.bg }}
          >
            <TempIcon size={14} style={{ color: tempInfo.color }} />
          </span>
        </div>
      </TableCell>
      <TableCell>
        <span className="font-semibold text-foreground">
          {formatCurrency(lead.potentialValue, lead.currency)}
        </span>
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">{lead.leadOwnerName || "Unclassified"}</span>
      </TableCell>
      <TableCell>
        {lead.assignedTo ? (
          <div className="flex items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarFallback className="text-xs bg-subtle">{lead.assignedTo.split(" ").map((n: string) => n[0]).join("")}</AvatarFallback>
            </Avatar>
            <span className="text-sm text-muted-foreground">{lead.assignedTo}</span>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground italic">Unassigned</span>
        )}
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">{getRelativeTime(lead.createdAt)}</span>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onView}>
                  <Eye size={16} className="text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>View Details</TooltipContent>
            </Tooltip>
            {canUpdate ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onEdit}>
                    <Pencil size={16} className="text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit</TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onEmail}>
                  <Mail size={16} className="text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Send Email</TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md">
                <MoreVertical size={16} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onView} className="rounded-md">
                <Eye size={14} className="mr-2" /> View Details
              </DropdownMenuItem>
              {canUpdate ? (
                <DropdownMenuItem onClick={onEdit} className="rounded-md">
                  <Pencil size={14} className="mr-2" /> Edit
                </DropdownMenuItem>
              ) : null}
              {canCreate ? (
                <DropdownMenuItem onClick={onDuplicate} className="rounded-md">
                  <Copy size={14} className="mr-2" /> Duplicate
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onEmail} className="rounded-md">
                <Mail size={14} className="mr-2" /> Send Email
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onCall} className="rounded-md">
                <Phone size={14} className="mr-2" /> Call
              </DropdownMenuItem>
              {canUpdate ? (
                <DropdownMenuItem onClick={onScheduleFollowUp} className="rounded-md">
                  <CalendarDays size={14} className="mr-2" /> Schedule Follow-up
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-destructive focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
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
  const [leadScoreEdited, setLeadScoreEdited] = useState(false);
  const [activeTab, setActiveTab] = useState("basic");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([]);
  const [leadSourceOptions, setLeadSourceOptions] = useState<{ id: string; name: string }[]>([]);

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
        return trimmed ? getCanadianPhoneError(trimmed, "Phone number") : null;
      case "secondaryPhone":
        return trimmed ? getCanadianPhoneError(trimmed, "Secondary phone") : null;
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

        const phoneError = formData.phone.trim()
          ? getCanadianPhoneError(formData.phone, "Phone number")
          : "Phone number is required.";
        if (phoneError) {
          nextErrors.phone = phoneError;
        }
        if (!formData.companyName.trim()) {
          nextErrors.companyName = "Company is required.";
        }

        const emailError = formData.email.trim()
          ? getEmailAddressError(formData.email, "Email")
          : "Email is required.";
        if (emailError) {
          nextErrors.email = emailError;
        }

        const secondaryPhoneError = getCanadianPhoneError(formData.secondaryPhone, "Secondary phone");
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
  }, [formData]);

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
    setLeadScoreEdited(false);
    if (lead) {
      setFormData({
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
      });
    } else {
      setFormData({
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
      });
    }
    setActiveTab("basic");
    setErrors({});
  }, [lead, isOpen]);

  const submitLeadForm = useCallback(async () => {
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
      setSaving(false);
    }
  }, [canAssignLeads, formData, lead, leadScoreEdited, onClose, onSubmit, tabOrder, validateTab]);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isLastTab) {
      return;
    }

    await submitLeadForm();
  }, [isLastTab, submitLeadForm]);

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
    <Dialog open={isOpen} onOpenChange={onClose}>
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
              {lead ? "Update sales lead information" : "Capture a new software sales opportunity"}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6">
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
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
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

              <div className="grid grid-cols-2 gap-4">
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

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-muted-foreground">Mobile No.</Label>
                  <div className="relative">
                    <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={formData.mobileNo}
                      onChange={(e) => {
                        setFieldValue("mobileNo", e.target.value);
                        if (!formData.phone) setFieldValue("phone", e.target.value);
                      }}
                      placeholder="+1 (416) 555-0123"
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
                    placeholder="Office phone"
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

              <div className="grid grid-cols-3 gap-4">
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
                <div className="relative">
                  <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    placeholder="Toronto, ON"
                    className="h-11 pl-10 rounded-md"
                  />
                </div>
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

              <div className="grid grid-cols-2 gap-4">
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
                <div className="grid grid-cols-2 gap-4">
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
                <div className="grid grid-cols-2 gap-4">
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

                <div className="grid grid-cols-3 gap-4 mt-4">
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
              <div className="grid grid-cols-2 gap-4">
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
              <div className="grid grid-cols-2 gap-4">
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
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            {activeTabIndex > 0 && (
              <Button type="button" variant="outline" onClick={handlePrevious} className="rounded-md">
                Previous
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => void submitLeadForm()} disabled={saving} className="rounded-md">
              Save Draft
            </Button>
            <Button
              type="button"
              onClick={isLastTab ? () => void submitLeadForm() : handleNext}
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
                  Save & Continue
                  <ArrowRight size={16} className="ml-2" />
                </>
              ) : (
                <>
                  {lead ? <Check size={16} className="mr-2" /> : <Plus size={16} className="mr-2" />}
                  {lead ? "Submit Lead" : "Submit Lead"}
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
          <div className="grid grid-cols-2 gap-4">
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
                <div className="w-10 h-10 rounded-md bg-info flex items-center justify-center">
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
                <div className="w-10 h-10 rounded-md bg-success flex items-center justify-center">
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
          <div className="grid grid-cols-2 gap-4">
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
            <div className="grid grid-cols-2 gap-4">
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
                  <div className="w-8 h-8 rounded-md bg-info/10 flex items-center justify-center flex-shrink-0">
                    <MessageSquare size={14} className="text-info" />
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
          <Button variant="outline" className="rounded-md gap-2">
            <Mail size={16} />
            Send Email
          </Button>
          <Button variant="outline" className="rounded-md gap-2">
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
  const [locSuggestions, setLocSuggestions] = useState<Array<{ description: string; placeId: string }>>([]);
  const [showLocSuggestions, setShowLocSuggestions] = useState(false);
  const locAutocompleteRef = useRef<HTMLDivElement>(null);
  const locDebounceTimer = useRef<NodeJS.Timeout | null>(null);
  const isFollowUpMode = mode === "followUp";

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

  // Reset form when dialog opens
  useEffect(() => {
    if (isOpen && lead) {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      // Skip weekends
      while (tomorrow.getDay() === 0 || tomorrow.getDay() === 6) {
        tomorrow.setDate(tomorrow.getDate() + 1);
      }
      setMeetingDate(tomorrow.toISOString().split("T")[0]);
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
        meetingLink: meetingType === "online" ? (meetingLink || "https://meet.google.com/new") : undefined,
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
      <DialogContent className="sm:max-w-[520px] rounded-xl p-0 overflow-hidden">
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
                <div className={`w-12 h-12 rounded-md flex items-center justify-center ${meetingType === "online" ? "bg-primary/10" : "bg-sunken"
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
                <div className={`w-12 h-12 rounded-md flex items-center justify-center ${meetingType === "offline" ? "bg-warning/10" : "bg-sunken"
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
          <div className="grid grid-cols-3 gap-3">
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
                  placeholder="https://meet.google.com/... (auto-generated if empty)"
                  className="pl-9 rounded-lg"
                />
              </div>
            </div>
          ) : (
            <div>
              <Label htmlFor="meetingLocation" className="text-sm font-medium text-muted-foreground">Location</Label>
              <div className="relative mt-1.5" ref={locAutocompleteRef}>
                <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-warning z-10" />
                <Input
                  id="meetingLocation"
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
  leadSourceId: apiLead.leadSourceId || "",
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

function LeadsHeroArt() {
  return (
    <svg viewBox="0 0 240 120" fill="none" aria-hidden="true" className="h-24 w-auto">
      <defs>
        <linearGradient id="leadsRadar" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.85" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <circle cx="120" cy="60" r="52" fill="url(#leadsRadar)" opacity="0.12" />
      <circle cx="120" cy="60" r="52" stroke="hsl(var(--primary))" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="5 5" />
      <circle cx="120" cy="60" r="34" stroke="hsl(var(--primary))" strokeOpacity="0.45" strokeWidth="1.5" />
      <circle cx="120" cy="60" r="16" stroke="hsl(var(--primary))" strokeOpacity="0.6" strokeWidth="1.5" />
      <circle cx="120" cy="60" r="5" fill="hsl(var(--primary))" />
      <path d="M76 34 L120 60 M168 42 L120 60 M150 94 L120 60" stroke="hsl(var(--primary))" strokeOpacity="0.3" strokeWidth="1.5" />
      <circle cx="76" cy="34" r="5" fill="hsl(var(--warning))" />
      <circle cx="168" cy="42" r="5" fill="hsl(var(--success))" />
      <circle cx="150" cy="94" r="5" fill="hsl(var(--info))" />
      <circle cx="60" cy="82" r="5" fill="hsl(var(--destructive))" />
      <path d="M204 16 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 z" fill="hsl(var(--primary))" opacity="0.7" />
      <path d="M28 52 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill="hsl(var(--success))" opacity="0.7" />
    </svg>
  );
}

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
  const [bulkActionLoading, setBulkActionLoading] = useState<null | "assign" | "tags" | "status" | "temperature" | "export" | "delete" | "import" | "duplicate">(null);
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

  const loadLeads = useCallback(async () => {
    try {
      setLoading(true);
      const [ownerType, ownerEmployeeId] = selectedLeadOwner.startsWith("employee:")
        ? ["EMPLOYEE", selectedLeadOwner.slice("employee:".length)]
        : selectedLeadOwner === "all" ? [undefined, undefined] : [selectedLeadOwner, undefined];
      const response = await getLeadPage({
        page, limit: 50,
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
      });
      setLeads(response.data.map(mapApiLead));
      setPageMeta({ total: response.meta.total, totalPages: response.meta.totalPages });
      void getLeadStatistics().then(setStatistics).catch(() => setStatistics(null));
      setLoadError(null);
    } catch (error) {
      console.error("Failed to fetch leads:", error);
      setLoadError("Failed to load leads.");
      toast({ title: "Error", description: "Failed to load leads.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [activeTab, page, searchQuery, selectedAssignee, selectedCreator, selectedLeadOwner,
    selectedSource, selectedStatus, selectedTemperature, sortBy, sortOrder, toast]);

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
    const editLeadId = (location.state as { editLeadId?: string } | null)?.editLeadId;
    if (!editLeadId || leads.length === 0) {
      return;
    }

    const leadToEdit = leads.find((lead) => lead.id === editLeadId);
    if (leadToEdit) {
      setCurrentLead(leadToEdit);
      setIsFormOpen(true);
      window.history.replaceState({}, document.title);
    }
  }, [leads, location.state]);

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

  // Top header "Add Lead" dispatches this event; the in-page toolbar button
  // stays as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:leads-create", () => {
    if (canCreateLeads) {
      setCurrentLead(null);
      setIsFormOpen(true);
    }
  });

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
      email: data.email ? normalizeEmailAddress(data.email) : undefined,
      phone: data.phone?.trim() || undefined,
      companyName: data.companyName?.trim() || "",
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

    if (!window.confirm(`Delete ${leadIds.length} selected lead(s)? This cannot be undone.`)) {
      return;
    }

    try {
      setBulkActionLoading("delete");
      const results = await Promise.allSettled(leadIds.map((leadId) => deleteLead(leadId)));
      const successfulLeadIds = leadIds.filter((_, index) => results[index]?.status === "fulfilled");

      if (successfulLeadIds.length > 0) {
        setLeads((prev) => prev.filter((lead) => !successfulLeadIds.includes(lead.id)));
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
  }, [canDeleteLeads, selectedLeads, showPermissionDenied, toast]);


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

  return (
    <div
      className="all-leads-reference min-h-full bg-[#F7F7FB]"
      data-testid="all-leads-page"
      {...(isMobile ? handlers : {})}
    >
      <PullToRefreshIndicator pullDistance={pullDistance} isRefreshing={isRefreshing} />

      <main className="flex-1 pb-24 md:pb-0">

        {/* Header */}
        <header className="all-leads-page-header crm-module-header bg-transparent">
          <div className="px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
            <div className="crm-toolbar-row">
              <div className="crm-toolbar-meta">
                <div className="crm-toolbar-breadcrumb hidden sm:flex mb-1">
                  <Link to="/dashboard" className="hover:text-[#6637F4]">
                    Dashboard
                  </Link>
                  <ChevronRight size={14} />
                  <span className="crm-toolbar-breadcrumb-current">Leads</span>
                </div>
                <h1 className="crm-toolbar-title text-lg sm:text-[clamp(1.35rem,1.12rem+0.48vw,1.75rem)]">All <span className="al-title-accent">Leads</span></h1>
                <p className="all-leads-page-subtitle">Manage your leads and grow your business</p>
              </div>

              <div className="crm-toolbar-actions gap-2 sm:gap-3">
                <CoachMark label="About capturing leads">Save contact details and the request before assigning follow-up work. Converting a qualified lead is a separate confirmed action.</CoachMark>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      {canImportLeads ? (
                        <Button
                          variant="outline"
                          size="icon"
                          className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button hidden sm:inline-flex"
                          onClick={() => setIsImportOpen(true)}
                          disabled={bulkActionLoading === "import"}
                        >
                          <Upload size={18} />
                        </Button>
                      ) : (
                        <span />
                      )}
                    </TooltipTrigger>
                    <TooltipContent>Import Leads</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button hidden sm:inline-flex"
                        onClick={() => exportLeadRecords(filteredLeads, "leads")}
                        disabled={bulkActionLoading === "export"}
                      >
                        <Download size={18} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Export Leads</TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                {canCreateLeads ? (
                  <Button
                    data-testid="demo-create-lead-toolbar"
                    onClick={() => {
                      setCurrentLead(null);
                      setIsFormOpen(true);
                    }}
                    className="crm-toolbar-button crm-toolbar-button-primary gap-2 md:hidden"
                    size="sm"
                  >
                    <UserPlus size={16} />
                    <span className="hidden sm:inline">Add Lead</span>
                    <span className="sm:hidden">Add</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </header>

        <div className="all-leads-content p-4 sm:p-6 lg:p-8">
          {/* Leads hero illustration band */}
          <section className="mb-4 flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-primary/10 via-card to-card px-5 py-4 shadow-soft">
            <div className="flex items-center gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Target size={20} /></div>
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-surface px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-active"><Sparkles size={11} /> Leads Command Center</span>
                <p className="mt-1 text-base font-bold text-foreground">Turn every lead into pipeline momentum</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{totalLeadsCount} leads tracked · <span className="font-semibold text-destructive">{hotCount} hot</span> · {openCount} open · {wonRate}% won</p>
              </div>
            </div>
            <div className="ml-auto hidden md:block" aria-hidden="true"><LeadsHeroArt /></div>
          </section>

          {isOffline && (
            <div className="mb-4 rounded-2xl border border-warning bg-warning px-4 py-3 text-sm text-warning">
              You’re offline. Showing the latest cached leads until the connection comes back.
            </div>
          )}

          {/* Stats Cards */}
          <div
            className={cn(
              "all-leads-stats mb-4 lg:mb-8",
              isMobile
                ? "flex gap-3 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none]"
                : "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4 lg:gap-6"
            )}
          >
            {[
              {
                title: "Total Leads",
                value: statistics?.total ?? pageMeta.total,
                changeLabel: "Created by month",
                sparklineData: monthlySeries(() => true),
                icon: Target,
                color: "#6637F4",
              },
              {
                title: "Hot Leads",
                value: hotCount,
                changeLabel: "Created by month",
                sparklineData: monthlySeries((lead) => lead.temperature === "HOT"),
                icon: Flame,
                color: "#EF4444",
                delay: 0.1,
              },
              {
                title: "Qualified",
                value: qualifiedCount,
                changeLabel: "Created by month",
                sparklineData: monthlySeries((lead) => lead.status === "QUALIFIED"),
                icon: UserCheck,
                color: "#F59E0B",
                delay: 0.2,
              },
              {
                title: "Won Deals",
                value: wonCount,
                changeLabel: "Created by month",
                sparklineData: monthlySeries((lead) => lead.status === "WON"),
                icon: CheckCircle2,
                color: "#10B981",
                delay: 0.3,
              },
              {
                title: "Total Value",
                value: formatCurrency(totalValue),
                changeLabel: "Created by month",
                sparklineData: monthlySeries(() => true, true),
                icon: DollarSign,
                color: "#FBBF24",
                delay: 0.4,
              },
            ].map((card) => (
              <div key={card.title} className={cn(isMobile && "min-w-[220px] flex-shrink-0")}>
                <StatCard {...card} />
              </div>
            ))}
          </div>

          <div className="all-leads-workspace-grid">
            <aside className="all-leads-filter-rail" aria-label="Lead filters and source summary">
              <section className="all-leads-rail-card">
                <h2><Filter size={15} /> Quick Filters</h2>
                {[
                  ["all", "All Leads", statistics?.total ?? pageMeta.total, Target],
                  ["new", "New", newCount, CircleDot],
                  ["qualified", "Qualified", qualifiedCount, Star],
                  ["hot", "Hot", hotCount, Flame],
                  ["won", "Won", wonCount, CheckCircle2],
                  ["lost", "Lost", lostCount, X],
                ].map(([id, label, count, Icon]) => (
                  <button
                    key={String(id)}
                    type="button"
                    className={cn("all-leads-quick-filter", activeTab === id && "is-active")}
                    onClick={() => setActiveTab(String(id))}
                  >
                    {React.createElement(Icon as LucideIcon, { size: 14 })}
                    <span>{String(label)}</span>
                    <strong>{String(count)}</strong>
                  </button>
                ))}
              </section>

              <section className="all-leads-rail-card all-leads-source-card">
                <div className="all-leads-source-heading">
                  <h2><PieChart size={15} /> Leads by Source</h2>
                </div>
                <div className="all-leads-source-donut-row">
                  <div className="al-live-donut" role="img" aria-label={`Leads by source: ${sourceChart.map(({ label, count }) => `${label} ${count}`).join(", ") || "No leads"}`} style={{ background: sourceGradient ? `conic-gradient(${sourceGradient})` : "#e8e8f2" }}>
                    <div className="al-live-donut-center"><strong>{leads.length}</strong><span>Total</span></div>
                  </div>
                </div>
                {leadSourceSummary.length > 0 ? leadSourceSummary.map(([source, count]) => {
                  const sourceInfo = getSourceInfo(source);
                  const SourceIcon = sourceInfo.icon;
                  const percentage = leads.length ? Math.round((count / leads.length) * 100) : 0;
                  return (
                    <button
                      type="button"
                      key={source}
                      className="all-leads-source-row"
                      onClick={() => setSelectedSource(source)}
                    >
                      <span className="all-leads-source-icon" style={{ color: sourceInfo.color }}><SourceIcon size={14} /></span>
                      <span>{sourceInfo.name}</span>
                      <strong>{count} ({percentage}%)</strong>
                    </button>
                  );
                }) : <p className="all-leads-source-empty">Sources appear as leads are added.</p>}
              </section>
            </aside>

          {/* Main Content */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="all-leads-main-card bg-white rounded-md border border-[rgba(15,23,42,0.06)] overflow-hidden"
          >
            {/* Tabs & Filters */}
            <div className="p-3 sm:p-4 border-b border-border">
              <Tabs value={activeTab} onValueChange={(value) => {
                setActiveTab(value);
                setSelectedStatus("all");
                setSelectedTemperature("all");
              }}>
                <div className="flex items-center justify-between mb-3 sm:mb-4 gap-2">
                  <div className="overflow-x-auto -mx-1 px-1 flex-1 min-w-0">
                    <TabsList className="bg-subtle rounded-md p-1 inline-flex w-max">
                      <TabsTrigger value="all" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        All ({statistics?.total ?? pageMeta.total})
                      </TabsTrigger>
                      <TabsTrigger value="new" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        New ({newCount})
                      </TabsTrigger>
                      <TabsTrigger value="qualified" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        <span className="hidden sm:inline">Qualified</span><span className="sm:hidden">Qual</span> ({qualifiedCount})
                      </TabsTrigger>
                      <TabsTrigger value="hot" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        <Flame size={14} className="mr-1 text-destructive" />
                        Hot ({hotCount})
                      </TabsTrigger>
                      <TabsTrigger value="won" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Won ({wonCount})
                      </TabsTrigger>
                      <TabsTrigger value="lost" className="rounded-md data-[state=active]:bg-card text-xs sm:text-sm px-2 sm:px-3">
                        Lost ({lostCount})
                      </TabsTrigger>
                    </TabsList>
                  </div>

                  <div className={cn("flex items-center gap-1 sm:gap-2 flex-shrink-0", isMobile && "hidden")}>
                    <Button
                      variant={viewMode === "list" ? "secondary" : "ghost"}
                      size="icon"
                      className="rounded-md h-8 w-8 sm:h-9 sm:w-9"
                      onClick={() => setViewMode("list")}
                    >
                      <List size={16} />
                    </Button>
                    <Button
                      variant={viewMode === "grid" ? "secondary" : "ghost"}
                      size="icon"
                      className="rounded-md h-8 w-8 sm:h-9 sm:w-9"
                      onClick={() => setViewMode("grid")}
                    >
                      <LayoutGrid size={16} />
                    </Button>
                  </div>
                </div>

                {/* Search & Filters */}
                {isMobile ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search leads..."
                          className="h-10 rounded-md border-border pl-9"
                        />
                      </div>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-10 w-10 rounded-md border-border"
                        onClick={() => setIsFilterDrawerOpen(true)}
                      >
                        <Filter size={16} />
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Swipe right to qualify, swipe left to archive, long press to multi-select.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                    <div className="relative flex-1 sm:max-w-md">
                      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search leads..."
                        className="pl-9 h-10 rounded-md border-border w-full"
                      />
                    </div>

                    <div className="flex items-center gap-2 overflow-x-auto">
                      <Select value={selectedSource} onValueChange={setSelectedSource}>
                        <SelectTrigger className="w-[120px] sm:w-[150px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                          <SelectValue placeholder="Source" />
                        </SelectTrigger>
                        <SelectContent className="rounded-md">
                          <SelectItem value="all" className="rounded-md">All Sources</SelectItem>
                          {leadSources.map((source) => <SelectItem key={source.id} value={source.id}>{source.name}</SelectItem>)}
                        </SelectContent>
                      </Select>

                      <Select value={selectedLeadOwner} onValueChange={setSelectedLeadOwner}>
                        <SelectTrigger className="w-[150px] h-10 rounded-md text-sm flex-shrink-0"><SelectValue placeholder="Lead Owner" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Owners</SelectItem>
                          <SelectItem value="COMPANY">Company</SelectItem>
                          <SelectItem value="EMPLOYEE">Employee-sourced</SelectItem>
                          <SelectItem value="UNCLASSIFIED">Unclassified</SelectItem>
                          {canAssignLeads && employees.map((employee) =>
                            <SelectItem key={employee.id} value={`employee:${employee.id}`}>{employee.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      {canAssignLeads && <Select value={selectedAssignee} onValueChange={setSelectedAssignee}>
                        <SelectTrigger className="w-[150px] h-10 rounded-md text-sm flex-shrink-0"><SelectValue placeholder="Assigned Rep" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Reps</SelectItem>
                          <SelectItem value="unassigned">Unassigned</SelectItem>
                          {employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}
                        </SelectContent>
                      </Select>}
                      {canAssignLeads && <Select value={selectedCreator} onValueChange={setSelectedCreator}>
                        <SelectTrigger className="w-[150px] h-10 rounded-md text-sm flex-shrink-0"><SelectValue placeholder="Created By" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Creators</SelectItem>
                          <SelectItem value="system">System / Integration</SelectItem>
                          {employees.map((employee) => <SelectItem key={employee.id} value={employee.id}>{employee.name}</SelectItem>)}
                        </SelectContent>
                      </Select>}

                      <Select value={selectedStatus} onValueChange={(value) => { setSelectedStatus(value); setActiveTab("all"); }}>
                        <SelectTrigger className="w-[110px] sm:w-[140px] h-9 sm:h-10 rounded-md border-border text-xs sm:text-sm flex-shrink-0">
                          <SelectValue placeholder="Status" />
                        </SelectTrigger>
                        <SelectContent className="rounded-md">
                          <SelectItem value="all" className="rounded-md">All Statuses</SelectItem>
                          {leadStatuses.map((status) => (
                            <SelectItem key={status.id} value={status.id} className="rounded-md">
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: status.color }} />
                                {status.name}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <Select value={selectedTemperature} onValueChange={setSelectedTemperature}>
                        <SelectTrigger className="hidden sm:flex w-[130px] h-10 rounded-md border-border">
                          <SelectValue placeholder="Temperature" />
                        </SelectTrigger>
                        <SelectContent className="rounded-md">
                          <SelectItem value="all" className="rounded-md">All</SelectItem>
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

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" className="rounded-md gap-1 sm:gap-2 h-9 sm:h-10 text-xs sm:text-sm flex-shrink-0">
                            <Filter size={14} />
                            <span className="hidden sm:inline">Sort</span>
                            {sortOrder === "asc" ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-md">
                          <DropdownMenuItem
                            onClick={() => {
                              setSortBy("date");
                              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                            }}
                            className="rounded-md"
                          >
                            <Calendar size={14} className="mr-2" />
                            Date Added
                            {sortBy === "date" && <Check size={14} className="ml-auto text-primary" />}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSortBy("score");
                              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                            }}
                            className="rounded-md"
                          >
                            <Target size={14} className="mr-2" />
                            Lead Score
                            {sortBy === "score" && <Check size={14} className="ml-auto text-primary" />}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSortBy("value");
                              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                            }}
                            className="rounded-md"
                          >
                            <DollarSign size={14} className="mr-2" />
                            Value
                            {sortBy === "value" && <Check size={14} className="ml-auto text-primary" />}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => {
                              setSortBy("name");
                              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                            }}
                            className="rounded-md"
                          >
                            <User size={14} className="mr-2" />
                            Name
                            {sortBy === "name" && <Check size={14} className="ml-auto text-primary" />}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                )}

                {/* Active Filter Chips */}
                {hasActiveFilters && (
                  <div className="flex items-center gap-2 mt-3 flex-wrap">
                    <span className="text-xs text-muted-foreground font-medium">Active filters:</span>
                    {searchQuery && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        <Search size={10} />
                        "{searchQuery}"
                        <button onClick={() => setSearchQuery("")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {selectedSource !== "all" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Source: {leadSources.find((source) => source.id === selectedSource)?.name || "Source"}
                        <button onClick={() => setSelectedSource("all")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {selectedStatus !== "all" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Status: {leadStatuses.find(s => s.id === selectedStatus)?.name}
                        <button onClick={() => setSelectedStatus("all")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {selectedTemperature !== "all" && (
                      <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                        Temp: {selectedTemperature.charAt(0).toUpperCase() + selectedTemperature.slice(1)}
                        <button onClick={() => setSelectedTemperature("all")} className="ml-0.5 hover:text-destructive transition-colors"><X size={12} /></button>
                      </span>
                    )}
                    {selectedLeadOwner !== "all" && <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                      Owner: {selectedLeadOwner.startsWith("employee:")
                        ? employees.find((employee) => employee.id === selectedLeadOwner.slice(9))?.name || "Employee"
                        : selectedLeadOwner}
                      <button onClick={() => setSelectedLeadOwner("all")} aria-label="Clear lead owner filter"><X size={12} /></button>
                    </span>}
                    {selectedAssignee !== "all" && <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                      Assigned: {selectedAssignee === "unassigned" ? "Unassigned" : employees.find((employee) => employee.id === selectedAssignee)?.name}
                      <button onClick={() => setSelectedAssignee("all")} aria-label="Clear assigned rep filter"><X size={12} /></button>
                    </span>}
                    {selectedCreator !== "all" && <span className="inline-flex items-center gap-1 px-2 py-1 bg-subtle text-muted-foreground rounded-md text-xs">
                      Created: {employees.find((employee) => employee.id === selectedCreator)?.name}
                      <button onClick={() => setSelectedCreator("all")} aria-label="Clear creator filter"><X size={12} /></button>
                    </span>}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-muted-foreground hover:text-destructive h-7 px-2"
                      onClick={() => {
                        setSearchQuery("");
                        setSelectedSource("all");
                        setSelectedStatus("all");
                        setSelectedTemperature("all");
                        setSelectedLeadOwner("all");
                        setSelectedAssignee("all");
                        setSelectedCreator("all");
                      }}
                    >
                      <X size={12} className="mr-1" />
                      Clear all
                    </Button>
                  </div>
                )}

                {/* Bulk Actions */}
                {selectedLeads.size > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-wrap items-center gap-2 sm:gap-3 mt-3 sm:mt-4 p-2 sm:p-3 bg-primary/10 rounded-md"
                  >
                    <span className="text-sm font-medium text-foreground">
                      {selectedLeads.size} selected
                    </span>
                    <div className="flex-1" />
                    <Button size="sm" variant="outline" className="rounded-md" onClick={handleBulkEmail}>
                      <Mail size={14} className="mr-1" />
                      Email
                    </Button>
                    {canUpdateLeads ? (
                      <Button size="sm" variant="outline" className="rounded-md" onClick={() => setIsBulkTagsOpen(true)}>
                        <Tag size={14} className="mr-1" />
                        Add Tags
                      </Button>
                    ) : null}
                    {canAssignLeads ? (
                      <Button size="sm" variant="outline" className="rounded-md" onClick={() => setIsBulkAssignOpen(true)}>
                        <UserCheck size={14} className="mr-1" />
                        Assign
                      </Button>
                    ) : null}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" className="rounded-md" disabled={bulkActionLoading === "status" || !canUpdateLeads}>
                          <RefreshCw size={14} className="mr-1" />
                          Status
                          <ChevronDown size={12} className="ml-1" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="rounded-md">
                        {leadStatuses.map((status) => (
                          <DropdownMenuItem
                            key={status.id}
                            className="rounded-md"
                            onClick={() => void handleBulkStatusUpdate(status.id as Lead["status"])}
                          >
                            <span className="w-2 h-2 rounded-full mr-2" style={{ backgroundColor: status.color }} />
                            {status.name}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="outline" className="rounded-md" disabled={bulkActionLoading === "temperature" || !canUpdateLeads}>
                          <Thermometer size={14} className="mr-1" />
                          Temp
                          <ChevronDown size={12} className="ml-1" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent className="rounded-md">
                        <DropdownMenuItem className="rounded-md" onClick={() => void handleBulkTemperatureUpdate(LeadTemperature.HOT)}>
                          <Flame size={14} className="mr-2 text-destructive" /> Hot
                        </DropdownMenuItem>
                        <DropdownMenuItem className="rounded-md" onClick={() => void handleBulkTemperatureUpdate(LeadTemperature.WARM)}>
                          <ThermometerSun size={14} className="mr-2 text-warning" /> Warm
                        </DropdownMenuItem>
                        <DropdownMenuItem className="rounded-md" onClick={() => void handleBulkTemperatureUpdate(LeadTemperature.COLD)}>
                          <Snowflake size={14} className="mr-2 text-info" /> Cold
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button size="sm" variant="outline" className="rounded-md" onClick={handleBulkExport}>
                      <Download size={14} className="mr-1" />
                      Export
                    </Button>
                    {canDeleteLeads ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-md text-destructive border-destructive hover:bg-destructive"
                        onClick={() => void handleBulkDelete()}
                      >
                        <Trash2 size={14} className="mr-1" />
                        Delete
                      </Button>
                    ) : null}
                  </motion.div>
                )}
              </Tabs>
            </div>

            {/* Content */}
            {loading ? (
              <div className="p-3 sm:p-6">
                <ListCardSkeleton rows={isMobile ? 4 : 3} />
              </div>
            ) : loadError ? (
              <div className="p-6">
                <div className="rounded-2xl border border-destructive bg-destructive p-5 text-center">
                  <AlertCircle size={28} className="mx-auto mb-3 text-destructive" />
                  <p className="font-semibold text-destructive">Couldn’t load leads</p>
                  <p className="mt-1 text-sm text-destructive">{loadError}</p>
                  <Button className="mt-4 rounded-md" onClick={() => void loadLeads()}>
                    Try Again
                  </Button>
                </div>
              </div>
            ) : isMobile ? (
              <div className="p-3 space-y-3">
                {filteredLeads.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-background px-4 py-12 text-center">
                    <Target size={40} className="mx-auto mb-3 text-muted-foreground" />
                    <p className="font-semibold text-foreground">
                      {hasActiveFilters ? "No matching leads" : "No leads yet"}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {hasActiveFilters
                        ? "Try clearing a filter or changing your search."
                        : "Add your first lead to start building the pipeline."}
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                      {hasActiveFilters && (
                        <Button
                          variant="outline"
                          className="rounded-md"
                          onClick={() => {
                            setSearchQuery("");
                            setSelectedSource("all");
                            setSelectedStatus("all");
                            setSelectedTemperature("all");
                            setSelectedLeadOwner("all");
                            setSelectedAssignee("all");
                            setSelectedCreator("all");
                          }}
                        >
                          Clear Filters
                        </Button>
                      )}
                      {!hasActiveFilters && canCreateLeads && (
                        <Button
                          className="rounded-md bg-primary hover:bg-brand-active"
                          onClick={() => {
                            setCurrentLead(null);
                            setIsFormOpen(true);
                          }}
                        >
                          <Plus size={16} className="mr-2" />
                          Add Lead
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  filteredLeads.map((lead) => (
                    <MobileLeadCard
                      key={lead.id}
                      lead={lead}
                      isSelected={selectedLeads.has(lead.id)}
                      onSelect={() => toggleSelectLead(lead.id)}
                      onOpen={() => {
                        setSidePanelLead(lead);
                        setIsSidePanelOpen(true);
                      }}
                      onQualify={() => handleStatusChange(lead, LeadStatus.QUALIFIED)}
                      onArchive={() => handleArchiveLead(lead)}
                      canUpdate={canUpdateLeads}
                    />
                  ))
                )}
              </div>
            ) : (
              <AnimatePresence mode="wait">
                {viewMode === "list" ? (
                <div className="responsive-table">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="w-12">
                          <Checkbox
                            checked={
                              selectedLeads.size === filteredLeads.length && filteredLeads.length > 0
                            }
                            onCheckedChange={toggleSelectAll}
                            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                          />
                        </TableHead>
                        <TableHead>Lead</TableHead>
                        <TableHead>Company</TableHead>
                        <TableHead>Phone</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Score</TableHead>
                        <TableHead>Value</TableHead>
                        <TableHead>Lead Owner</TableHead>
                        <TableHead>Assigned To</TableHead>
                        <TableHead>Created</TableHead>
                        <TableHead className="w-32">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLeads.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={11} className="text-center py-12">
                            <div className="flex flex-col items-center">
                              <Target size={48} className="text-muted-foreground mb-3" />
                              <p className="text-muted-foreground font-medium">No leads found</p>
                              <p className="text-muted-foreground text-sm">Try adjusting your filters</p>
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredLeads.map((lead) => (
                          <LeadRow
                            key={lead.id}
                            lead={lead}
                            isSelected={selectedLeads.has(lead.id)}
                            onSelect={() => toggleSelectLead(lead.id)}
                            onView={() => {
                              setSidePanelLead(lead);
                              setIsSidePanelOpen(true);
                            }}
                            onEdit={() => {
                              setCurrentLead(lead);
                              setIsFormOpen(true);
                            }}
                            onDelete={() => {
                              setLeadToDelete(lead);
                              setIsDeleteAlertOpen(true);
                            }}
                            onEmail={() => openLeadEmailComposer(lead)}
                            onCall={() => handleCallLead(lead)}
                            onDuplicate={() => void handleDuplicateLead(lead)}
                            onScheduleFollowUp={() => handleScheduleFollowUp(lead)}
                            onStatusChange={(status) => handleStatusChange(lead, status)}
                            canCreate={canCreateLeads}
                            canUpdate={canUpdateLeads}
                            canDelete={canDeleteLeads}
                          />
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
                ) : (
                  <div className="p-3 sm:p-6 grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 lg:gap-6">
                    {filteredLeads.length === 0 ? (
                      <div className="col-span-full text-center py-12">
                        <Target size={48} className="text-muted-foreground mx-auto mb-3" />
                        <p className="text-muted-foreground font-medium">No leads found</p>
                        <p className="text-muted-foreground text-sm">Try adjusting your filters</p>
                      </div>
                    ) : (
                      filteredLeads.map((lead, index) => (
                        <LeadCard
                          key={lead.id}
                          lead={lead}
                          isSelected={selectedLeads.has(lead.id)}
                          onSelect={() => toggleSelectLead(lead.id)}
                          onView={() => {
                            setSidePanelLead(lead);
                            setIsSidePanelOpen(true);
                          }}
                          onEdit={() => {
                            setCurrentLead(lead);
                            setIsFormOpen(true);
                          }}
                          onDelete={() => {
                            setLeadToDelete(lead);
                            setIsDeleteAlertOpen(true);
                          }}
                          onEmail={() => openLeadEmailComposer(lead)}
                          onCall={() => handleCallLead(lead)}
                          onStatusChange={(status) => handleStatusChange(lead, status)}
                          canCreate={canCreateLeads}
                          canUpdate={canUpdateLeads}
                          canDelete={canDeleteLeads}
                          delay={index * 0.05}
                        />
                      ))
                    )}
                  </div>
                )}
              </AnimatePresence>
            )}
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
              <span>{pageMeta.total} leads</span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</Button>
                <span>Page {page} of {pageMeta.totalPages}</span>
                <Button type="button" variant="outline" size="sm" disabled={page >= pageMeta.totalPages || loading} onClick={() => setPage((current) => current + 1)}>Next</Button>
              </div>
            </div>
          </motion.div>
          </div>

          <section className="all-leads-analytics-grid" aria-label="Lead analytics">
            <article className="all-leads-analytics-card">
              <div className="all-leads-analytics-head"><h2>Lead Activity</h2><span>Last 7 days</span></div>
              <svg className="all-leads-activity-chart" viewBox="0 0 260 96" preserveAspectRatio="none" role="img" aria-label={`Leads created in the last seven days: ${activityDays.map((day) => `${day.label} ${day.count}`).join(", ")}`}>
                <defs><linearGradient id="al-live-activity-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6c5ce7" stopOpacity="0.16"/><stop offset="100%" stopColor="#6c5ce7" stopOpacity="0"/></linearGradient></defs>
                <polygon points={`8,96 ${activityPoints} 252,96`} fill="url(#al-live-activity-fill)"/>
                <polyline points={activityPoints} fill="none" stroke="#6c5ce7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                {activityDays.map((day, index) => <circle key={index} cx={8 + index * 40.7} cy={82 - (day.count / activityMax) * 66} r="3" fill="white" stroke="#6c5ce7" strokeWidth="2"/>)}
              </svg>
              <div className="all-leads-activity-labels">{activityDays.map((day, index) => <span key={index}>{day.label}</span>)}</div>
            </article>

            <article className="all-leads-analytics-card">
              <div className="all-leads-analytics-head"><h2>Conversion Rate</h2></div>
              <div className="all-leads-conversion-body">
                <div className="al-live-donut" role="img" aria-label={`${wonRate}% won, ${wonCount} won, ${openCount} open, ${lostCount} lost`} style={{ background: `conic-gradient(${conversionGradient})` }}><div className="al-live-donut-center"><strong>{wonRate}%</strong><span>Won</span></div></div>
                <ul className="all-leads-conversion-list">
                  <li><i style={{ background: "#28c76f" }}/><strong>{wonCount}</strong> Won</li>
                  <li><i style={{ background: "#5b8def" }}/><strong>{openCount}</strong> Open</li>
                  <li><i style={{ background: "#ea5455" }}/><strong>{lostCount}</strong> Lost</li>
                </ul>
              </div>
            </article>

            <article className="all-leads-analytics-card">
              <div className="all-leads-analytics-head"><h2>Top Sources</h2></div>
              <div className="all-leads-top-sources">{leadSourceSummary.length ? leadSourceSummary.slice(0, 3).map(([source, count]) => {
                const sourceInfo = getSourceInfo(source);
                const SourceIcon = sourceInfo.icon;
                const percentage = leads.length ? Math.round(count / leads.length * 100) : 0;
                return <button type="button" key={source} className="all-leads-top-source" onClick={() => setSelectedSource(source)}><span className="all-leads-top-source-icon" style={{ background: sourceInfo.color }}><SourceIcon size={16}/></span><span className="all-leads-top-source-detail"><span><b>{sourceInfo.name}</b><small>{count} ({percentage}%)</small></span><i><em style={{ width: `${percentage}%`, background: sourceInfo.color }}/></i></span></button>;
              }) : <p className="all-leads-source-empty">Sources appear as leads are added.</p>}</div>
            </article>

            <article className="all-leads-analytics-card">
              <div className="all-leads-analytics-head"><h2>Recent Leads</h2><button type="button" onClick={() => { setActiveTab("all"); setSearchQuery(""); }}>View All</button></div>
              <div className="all-leads-recent-list">{recentLeads.length ? recentLeads.map((lead) => <button type="button" key={lead.id} className="all-leads-recent-row" onClick={() => { setSidePanelLead(lead); setIsSidePanelOpen(true); }}><span className="all-leads-recent-avatar">{(lead.firstName?.[0] || "").toUpperCase()}{(lead.lastName?.[0] || "").toUpperCase()}</span><strong>{lead.firstName} {lead.lastName}</strong><span className="all-leads-recent-status">{lead.status.replace(/_/g, " ")}</span><time>{new Date(lead.createdAt).toLocaleDateString()}</time></button>) : <p className="all-leads-source-empty">Recent leads appear here.</p>}</div>
            </article>

            {canCreateLeads && <article className="all-leads-grow-card"><h2>Grow your business</h2><p>Capture more leads and close more deals with ZODO CRM.</p><button type="button" onClick={() => { setCurrentLead(null); setIsFormOpen(true); }}>Add New Lead <ArrowRight size={15}/></button><Target className="all-leads-grow-mark" size={92} strokeWidth={1.25}/></article>}
          </section>
        </div>
      </main>

      {isMobile && (
        <>
          {selectedLeads.size > 0 && (
            <div className="fixed inset-x-4 bottom-4 z-40 rounded-2xl border border-border bg-card p-3 shadow-panel backdrop-blur">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground">
                  {selectedLeads.size} selected
                </span>
                <button
                  onClick={() => setSelectedLeads(new Set())}
                  className="text-xs font-medium text-muted-foreground"
                >
                  Clear
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Button size="sm" variant="outline" className="rounded-xl" onClick={handleBulkEmail}>
                  <Mail size={14} className="mr-1" />
                  Email
                </Button>
                {canUpdateLeads ? (
                  <Button size="sm" variant="outline" className="rounded-xl" onClick={() => setIsBulkAssignOpen(true)}>
                    <UserCheck size={14} className="mr-1" />
                    Assign
                  </Button>
                ) : null}
                {canDeleteLeads ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-destructive border-destructive"
                    onClick={() => void handleBulkDelete()}
                  >
                    <Trash2 size={14} className="mr-1" />
                    Delete
                  </Button>
                ) : null}
              </div>
            </div>
          )}

          {selectedLeads.size === 0 && canCreateLeads && (
            <MobileCreateFab
              onClick={() => {
                setCurrentLead(null);
                setIsFormOpen(true);
              }}
              ariaLabel="Add Lead"
              className="bg-primary shadow-pop hover:bg-brand-active"
            >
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
                            <span key={f} className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-warning text-warning">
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
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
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
    </div>
  );
};

export default AllLeads;
