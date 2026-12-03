import { useEffect, useMemo, useRef, useState, type DragEvent, type ElementType } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import { StatCard } from "@/components/dashboard/StatCard";
import {
  fetchDashboardData,
  type DashboardClient,
  type DashboardInspection,
  type DashboardLead,
  type DashboardInvoice,
  type DashboardProject,
  type DashboardQuote,
} from "@/features/dashboard";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getNotifications,
  markAllAsRead as markAllNotificationsRead,
  type NotificationEntity,
} from "@/features/notifications";
import { updateLeadStatus } from "@/features/leads";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Briefcase,
  Calendar,
  ChevronDown,
  Clock,
  Command,
  DollarSign,
  FileText,
  FolderKanban,
  MapPin,
  Moon,
  PhoneCall,
  Receipt,
  Search,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import useIsMobile from "@/hooks/useIsMobile";
import { canAccessFeature, canAccessModule, canPerformAction } from "@/lib/access-control";
import {
  AUTH_ACCESS_UPDATED_EVENT,
  getStoredEmployee,
  getStoredEmployeeRoleName,
} from "@/features/auth/lib/auth-storage";
import { logoutCurrentSession } from "@/features/auth/services/auth-service";
import { isRoofingProductVariant } from "@/lib/public-product-config";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import { syncLegacyThemeStorage } from "@/lib/workspace-theme";
import type { ProjectEntity } from "@/features/projects/services/projects-service";
import { loadAllDeals } from "./deal-list";

type ThemeColor = "teal" | "gold" | "navy" | "green" | "blue" | "purple";
type RevenuePipelineStage = "lead" | "contacted" | "estimate-sent" | "negotiation" | "won" | "lost";
type QuickActionVariant = "default" | "outline";
type LeadStatusValue = Parameters<typeof updateLeadStatus>[1];

interface User {
  firstName: string;
  lastName: string;
  email?: string;
  role?: string;
}

interface BellNotification {
  id: string;
  title: string;
  message: string;
  time: string;
  icon: ElementType;
  color: ThemeColor;
  read: boolean;
}

interface LeadItem {
  id: string;
  name: string;
  company: string;
  value: number;
  temperature: "hot" | "warm" | "cold";
  stage: RevenuePipelineStage;
  daysInStage: number;
  source: string;
  assignee: string;
  address: string;
  jobType: string;
  nextAction: string;
  phone: string;
  email: string;
  createdAt: string;
  updatedAt: string;
  isStalled: boolean;
}

interface InvoiceItem {
  id: string;
  client: string;
  amount: number;
  outstandingAmount: number;
  dueDate: string;
  paidAt?: string | null;
  status: "overdue" | "pending" | "paid" | "draft";
  daysOverdue?: number;
  invoiceNo: string;
}

interface JobItem {
  id: string;
  name: string;
  client: string;
  address: string;
  value: number;
  crew: string;
  deadline: string;
  status: "on-track" | "at-risk" | "delayed" | "completed";
  statusLabel: string;
  type: string;
}

interface DealItem {
  id: string;
  name: string;
  client: string;
  value: number;
  stage: RevenuePipelineStage;
  closedAt?: string | null;
}

interface EstimateItem {
  id: string;
  quoteNumber: string;
  status: string;
  total: number;
  recipientName: string;
  createdAt: string;
  validUntil: string;
  sentAt?: string | null;
}

interface SiteVisitItem {
  id: string;
  leadId: string;
  clientName: string;
  address: string;
  inspectionType: string;
  scheduledAt: Date | null;
  estimateValue: number;
}

interface ClientItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  lastContacted?: string;
}

interface QuickActionItem {
  id: string;
  label: string;
  description: string;
  icon: ElementType;
  path: string;
  variant: QuickActionVariant;
}

interface ActionCenterItem {
  id: string;
  tone: "danger" | "warning" | "success";
  label: string;
  detail: string;
  actionLabel: string;
  path: string;
}

const themeColors: Record<ThemeColor, { bg: string; text: string; light: string }> = {
  teal: { bg: "bg-primary", text: "text-primary", light: "bg-primary/10" },
  gold: { bg: "bg-warning", text: "text-warning", light: "bg-warning/10" },
  navy: { bg: "bg-accent", text: "text-accent", light: "bg-accent/10" },
  green: { bg: "bg-success", text: "text-success", light: "bg-success/10" },
  blue: { bg: "bg-primary", text: "text-primary", light: "bg-primary/10" },
  purple: { bg: "bg-primary", text: "text-primary", light: "bg-primary/10" },
};

const dashboardWidgetConfig = {
  leads: { featureId: "leads" as const, permissionModule: "leads" },
  invoices: { featureId: "finance" as const, permissionModule: "invoices" },
  quotes: { featureId: "finance" as const, permissionModule: "quotes" },
  clients: { featureId: "clients" as const, permissionModule: "clients" },
  projects: { featureId: "projects" as const, permissionModule: "projects" },
  roofEstimator: { featureId: "roofEstimator" as const, permissionModule: "roof-estimator" },
  inspections: { featureId: "leads" as const, permissionModule: "leads" },
  tasks: { featureId: "tasks" as const, permissionModule: "tasks" },
  calendar: { featureId: "calendar" as const, permissionModule: "calendar" },
  aiAssistant: { featureId: "aiAssistant" as const, permissionModule: "sales_assistant" },
} as const;

const bellTypeConfig: Record<string, { icon: ElementType; color: ThemeColor }> = {
  info: { icon: AlertCircle, color: "blue" },
  success: { icon: Target, color: "green" },
  warning: { icon: AlertTriangle, color: "gold" },
  error: { icon: AlertCircle, color: "navy" },
  message: { icon: PhoneCall, color: "teal" },
  task: { icon: Clock, color: "purple" },
  deal: { icon: DollarSign, color: "green" },
  calendar: { icon: Calendar, color: "teal" },
  system: { icon: Sparkles, color: "navy" },
  mention: { icon: Users, color: "teal" },
};

const stageToLeadStatus: Record<RevenuePipelineStage, LeadStatusValue> = {
  lead: "NEW",
  contacted: "CONTACTED",
  "estimate-sent": "PROPOSAL",
  negotiation: "NEGOTIATION",
  won: "WON",
  lost: "LOST",
};

const sectionCardClassName = "bg-card rounded-card border border-border shadow-card overflow-hidden";

function DashboardSectionHeaderSkeleton() {
  return (
    <div className="p-5 border-b border-border">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 rounded-md bg-subtle" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-36 bg-subtle" />
            <Skeleton className="h-3 w-48 bg-subtle" />
          </div>
        </div>
        <Skeleton className="h-4 w-24 bg-subtle" />
      </div>
    </div>
  );
}

function DashboardActionCenterSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="divide-y divide-border">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="flex items-center gap-3 px-5 py-4">
            <Skeleton className="h-8 w-8 rounded-md bg-subtle" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/4 bg-subtle" />
              <Skeleton className="h-3 w-1/2 bg-subtle" />
            </div>
            <Skeleton className="h-3 w-20 bg-subtle" />
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardAlertSkeleton() {
  return (
    <div className="rounded-md border border-destructive/15 bg-destructive/5 px-5 py-4">
      <div className="flex items-start gap-3">
        <Skeleton className="h-9 w-9 rounded-md bg-card" />
        <div className="flex-1 space-y-3">
          <div className="space-y-2">
            <Skeleton className="h-4 w-40 bg-card" />
            <Skeleton className="h-3 w-56 bg-card" />
          </div>
          <Skeleton className="h-7 w-32 bg-card" />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-3 w-24 bg-card" />
              <Skeleton className="h-3 w-16 bg-card" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-3 w-28 bg-card" />
              <Skeleton className="h-3 w-16 bg-card" />
            </div>
          </div>
          <Skeleton className="h-8 w-36 rounded-md bg-card" />
        </div>
      </div>
    </div>
  );
}

function DashboardKanbanSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="overflow-x-auto">
        <div className="grid min-w-[980px] grid-cols-5 gap-4 p-5">
          {Array.from({ length: 5 }).map((_, columnIndex) => (
            <div
              key={columnIndex}
              className="rounded-md border border-border bg-background p-3 min-h-[360px]"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <Skeleton className="h-4 w-20 bg-card" />
                <Skeleton className="h-5 w-8 rounded bg-card" />
              </div>
              <div className="space-y-3">
                {Array.from({ length: 2 }).map((__, cardIndex) => (
                  <div key={cardIndex} className="rounded-card border border-border bg-card p-4">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 space-y-2">
                          <Skeleton className="h-4 w-28 bg-subtle" />
                          <Skeleton className="h-3 w-full bg-subtle" />
                        </div>
                        <Skeleton className="h-3 w-14 bg-subtle" />
                      </div>
                      <div className="flex gap-2">
                        <Skeleton className="h-5 w-12 rounded bg-subtle" />
                        <Skeleton className="h-5 w-20 rounded bg-subtle" />
                      </div>
                      <div className="space-y-2">
                        <Skeleton className="h-3 w-16 bg-subtle" />
                        <Skeleton className="h-3 w-24 bg-subtle" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DashboardJobsSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="grid gap-4 p-5 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="rounded-card border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32 bg-subtle" />
                <Skeleton className="h-3 w-24 bg-subtle" />
              </div>
              <Skeleton className="h-5 w-16 rounded bg-subtle" />
            </div>
            <div className="mt-4 space-y-3">
              <Skeleton className="h-3 w-full bg-subtle" />
              <Skeleton className="h-3 w-full bg-subtle" />
              <Skeleton className="h-3 w-full bg-subtle" />
              <Skeleton className="h-3 w-full bg-subtle" />
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
              <Skeleton className="h-3 w-20 bg-subtle" />
              <Skeleton className="h-8 w-20 rounded-md bg-subtle" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardClientsSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="divide-y divide-border">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-28 bg-subtle" />
                <Skeleton className="h-3 w-32 bg-subtle" />
              </div>
              <Skeleton className="h-8 w-28 rounded-md bg-subtle" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Skeleton className="h-8 w-16 rounded-md bg-subtle" />
              <Skeleton className="h-8 w-28 rounded-md bg-subtle" />
              <Skeleton className="h-8 w-24 rounded-md bg-subtle" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardQueueSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="divide-y divide-border">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="px-5 py-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-32 bg-subtle" />
              <Skeleton className="h-3 w-28 bg-subtle" />
            </div>
            <div className="space-y-2 text-right">
              <Skeleton className="ml-auto h-3 w-16 bg-subtle" />
              <Skeleton className="ml-auto h-3 w-20 bg-subtle" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardMobileQuickActionsSkeleton() {
  return (
    <div className={sectionCardClassName}>
      <div className="p-4 border-b border-border">
        <Skeleton className="h-4 w-28 bg-subtle" />
        <Skeleton className="mt-2 h-3 w-40 bg-subtle" />
      </div>
      <div className="grid grid-cols-2 gap-3 p-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="rounded-card border border-border bg-card p-4">
            <Skeleton className="h-10 w-10 rounded-md bg-subtle" />
            <Skeleton className="mt-4 h-4 w-20 bg-subtle" />
            <Skeleton className="mt-2 h-3 w-full bg-subtle" />
            <Skeleton className="mt-2 h-3 w-4/5 bg-subtle" />
          </div>
        ))}
      </div>
    </div>
  );
}

function DashboardMobileListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className={sectionCardClassName}>
      <DashboardSectionHeaderSkeleton />
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="px-4 py-4">
            <div className="flex items-start gap-3">
              <Skeleton className="h-9 w-9 rounded-md bg-subtle" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3 bg-subtle" />
                <Skeleton className="h-3 w-full bg-subtle" />
                <Skeleton className="h-3 w-3/4 bg-subtle" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function getColorClasses(color: ThemeColor) {
  return themeColors[color] || themeColors.teal;
}

function formatRelativeTime(ts: string): string {
  const now = Date.now();
  const date = new Date(ts).getTime();
  if (Number.isNaN(date)) return "";
  const diff = (now - date) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 172800) return "Yesterday";
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function mapApiNotification(notification: NotificationEntity): BellNotification {
  const config = bellTypeConfig[notification.type] || bellTypeConfig.info;
  return {
    id: notification.id,
    title: notification.title || "Notification",
    message: notification.message || "",
    time: formatRelativeTime(notification.createdAt),
    icon: config.icon,
    color: config.color,
    read: notification.isRead,
  };
}

function readText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
}

function buildAddress(parts: Array<unknown>): string {
  return parts.map(readText).filter(Boolean).join(", ");
}

function formatMoney(amount: number): string {
  return `$${Math.round(amount || 0).toLocaleString()}`;
}

function formatDateLabel(value: string | null | undefined): string {
  if (!value) return "Pending";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Pending";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function isDateInRange(value: string | null | undefined, start: Date, end: Date): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= start.getTime() && time < end.getTime();
}

function formatTrend(current: number, previous: number) {
  if (current === 0 && previous === 0) {
    return { label: "No prior data", tone: "neutral" as const };
  }

  if (previous === 0) {
    return { label: "New activity", tone: "positive" as const };
  }

  const change = ((current - previous) / Math.abs(previous)) * 100;
  const rounded = Math.abs(change) >= 10 ? Math.round(change) : Number(change.toFixed(1));
  const prefix = change > 0 ? "+" : change < 0 ? "-" : "";

  return {
    label: `${prefix}${Math.abs(rounded)}%`,
    tone: change > 0 ? "positive" as const : change < 0 ? "negative" as const : "neutral" as const,
  };
}

function formatDateTimeLabel(date: Date | null): string {
  if (!date) return "Schedule pending";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatTimeLabel(date: Date | null): string {
  if (!date) return "Time pending";
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function toDashboardLeadStage(status: string): RevenuePipelineStage {
  const normalized = readText(status).toUpperCase();
  if (normalized === "WON") return "won";
  if (normalized === "LOST") return "lost";
  if (normalized === "NEGOTIATION") return "negotiation";
  if (normalized === "PROPOSAL") return "estimate-sent";
  if (normalized === "CONTACTED" || normalized === "QUALIFIED") return "contacted";
  return "lead";
}

function toDashboardDealStage(dealStatus: string | null | undefined, projectStatus: string | null | undefined): RevenuePipelineStage {
  const normalized = readText(dealStatus).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (normalized === "won" || normalized === "closed") return "won";
  if (normalized === "lost") return "lost";
  if (normalized === "negotiation") return "negotiation";
  if (normalized === "proposal sent" || normalized === "proposal") return "estimate-sent";
  if (["demo scheduled", "demo booked", "demo completed", "demo done"].includes(normalized)) return "contacted";
  if (normalized === "qualification" || normalized === "qualified") return "lead";

  const status = readText(projectStatus).toUpperCase();
  if (status === "COMPLETED" || status === "WON") return "won";
  if (status === "CANCELLED" || status === "LOST") return "lost";
  return "lead";
}

function getLeadNextAction(stage: RevenuePipelineStage, temperature: LeadItem["temperature"]): string {
  if (stage === "lead") return temperature === "hot" ? "Call prospect" : "Qualify opportunity";
  if (stage === "contacted") return "Schedule demo";
  if (stage === "estimate-sent") return "Follow up on proposal";
  if (stage === "negotiation") return "Resolve objections";
  if (stage === "won") return isRoofingProductVariant ? "Open job file" : "Open deal";
  return "Review lead";
}

function mapJobStatus(rawStatus: string): JobItem["status"] {
  const normalized = readText(rawStatus).toUpperCase();
  if (normalized === "COMPLETED" || normalized === "ARCHIVED") return "completed";
  if (normalized === "ON_HOLD" || normalized === "CANCELLED") return "delayed";
  if (normalized === "PLANNING" || normalized === "PENDING") return "at-risk";
  return "on-track";
}

function formatPhoneHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

function isEstimateSent(quote: EstimateItem): boolean {
  const status = quote.status.toLowerCase();
  if (status.includes("draft") || status.includes("cancel")) {
    return false;
  }

  return Boolean(quote.sentAt) || ["sent", "viewed", "open", "approved", "accepted"].some((token) => status.includes(token));
}

function isEstimateDraft(quote: EstimateItem): boolean {
  const status = quote.status.toLowerCase();
  if (status.includes("cancel")) {
    return false;
  }

  return status.includes("draft") || (!quote.sentAt && !isEstimateSent(quote));
}

function mapLead(lead: DashboardLead): LeadItem {
  const updatedAt = new Date(lead.updatedAt).getTime();
  const daysSinceUpdate = Number.isNaN(updatedAt)
    ? 0
    : Math.max(0, Math.floor((Date.now() - updatedAt) / 86400000));
  const temperature = (lead.temperature || "WARM").toLowerCase() as LeadItem["temperature"];
  const stage = toDashboardLeadStage(lead.status);
  const propertyAddress = buildAddress([
    lead.propertyAddress,
    lead.city,
    lead.state,
    lead.zipCode,
  ]);
  const assignee = (lead.assignedTo && "user" in lead.assignedTo && lead.assignedTo.user)
    ? `${readText(lead.assignedTo.user.firstName)} ${readText(lead.assignedTo.user.lastName)}`.trim()
    : `${readText(lead.assignedTo?.firstName)} ${readText(lead.assignedTo?.lastName)}`.trim();
  const name = `${readText(lead.firstName)} ${readText(lead.lastName)}`.trim() || "Lead";

  return {
    id: lead.id,
    name,
    company: lead.companyName || "Residential Prospect",
    value: Number(lead.potentialValue || 0),
    temperature,
    stage,
    daysInStage: daysSinceUpdate,
    source: lead.leadSource?.name || "Direct",
    assignee: assignee || "Unassigned",
    address: propertyAddress || "Address pending",
    jobType: readText(lead.serviceType) || "Software sales",
    nextAction: getLeadNextAction(stage, temperature),
    phone: readText(lead.phone),
    email: readText(lead.email),
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
    isStalled: daysSinceUpdate >= 5 && stage !== "won" && stage !== "lost",
  };
}

function mapInvoice(invoice: DashboardInvoice): InvoiceItem {
  const due = new Date(invoice.dueDate);
  const now = new Date();
  const daysOverdue = invoice.status === "OVERDUE" && !Number.isNaN(due.getTime())
    ? Math.max(0, Math.floor((now.getTime() - due.getTime()) / 86400000))
    : undefined;
  const clientName = invoice.client?.companyName
    || [invoice.client?.firstName, invoice.client?.lastName].filter(Boolean).join(" ")
    || "Client";
  const statusMap: Record<string, InvoiceItem["status"]> = {
    OVERDUE: "overdue",
    SENT: "pending",
    VIEWED: "pending",
    PARTIALLY_PAID: "pending",
    PAID: "paid",
    DRAFT: "draft",
    CANCELLED: "draft",
    REFUNDED: "draft",
  };

  return {
    id: invoice.id,
    client: clientName,
    amount: Number(invoice.total || 0),
    outstandingAmount: Number(invoice.amountDue || invoice.total || 0),
    dueDate: formatDateLabel(invoice.dueDate),
    paidAt: invoice.paidAt || null,
    status: statusMap[invoice.status] || "draft",
    daysOverdue,
    invoiceNo: invoice.invoiceNumber,
  };
}

function mapProject(project: DashboardProject): JobItem {
  const clientName = project.client?.companyName
    || [project.client?.firstName, project.client?.lastName].filter(Boolean).join(" ")
    || "Client";
  const status = mapJobStatus(project.status || "");
  const value = Number(("contractValue" in project ? project.contractValue : undefined) ?? project.budget ?? 0);
  const crewCount = (project.members || []).filter((member) => member.employee).length;

  return {
    id: project.id,
    name: project.name,
    client: clientName,
    address: readText("jobSiteAddress" in project ? project.jobSiteAddress : undefined)
      || readText("address" in project ? project.address : undefined)
      || readText("location" in project ? project.location : undefined)
      || "Address pending",
    value,
    crew: crewCount > 0 ? `${crewCount} crew member${crewCount === 1 ? "" : "s"}` : "Assign crew",
    deadline: project.endDate ? formatDateLabel(project.endDate) : "Pending",
    status,
    statusLabel: status === "on-track" ? "On Track" : status === "at-risk" ? "At Risk" : status === "delayed" ? "Delayed" : "Completed",
    type: readText("projectType" in project ? project.projectType : undefined) || "Sales Deal",
  };
}

function mapDeal(project: DashboardProject | ProjectEntity): DealItem {
  const clientName = project.client && "clientName" in project.client ? project.client.clientName : undefined;
  const companyName = project.client && "companyName" in project.client ? project.client.companyName : undefined;
  const firstName = project.client && "firstName" in project.client ? project.client.firstName : undefined;
  const lastName = project.client && "lastName" in project.client ? project.client.lastName : undefined;
  const contactName = [firstName, lastName].filter(Boolean).join(" ");
  const value = Number(
    ("dealValue" in project ? project.dealValue : undefined)
      ?? ("contractValue" in project ? project.contractValue : undefined)
      ?? ("expectedDealValue" in project ? project.expectedDealValue : undefined)
      ?? project.budget
      ?? ("total" in project ? project.total : undefined)
      ?? 0,
  );
  const dealStatus = "dealStatus" in project ? project.dealStatus : undefined;
  const closedDate = "closedDate" in project ? project.closedDate : undefined;
  const actualEndDate = "actualEndDate" in project ? project.actualEndDate : undefined;
  const updatedAt = "updatedAt" in project ? project.updatedAt : undefined;

  return {
    id: project.id,
    name: project.name,
    client: readText(clientName) || readText(companyName) || contactName || project.name,
    value: Number.isFinite(value) ? value : 0,
    stage: toDashboardDealStage(dealStatus, project.status),
    closedAt: closedDate || actualEndDate || updatedAt,
  };
}

function mapQuote(quote: DashboardQuote): EstimateItem {
  const leadName = quote.lead
    ? `${readText(quote.lead.firstName)} ${readText(quote.lead.lastName)}`.trim()
    : "";
  const normalizedStatus = readText(quote.status).toLowerCase() || (quote.sentAt ? "sent" : "draft");

  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    status: normalizedStatus,
    total: Number(quote.total || 0),
    recipientName: readText(quote.client?.clientName) || leadName || readText(quote.lead?.companyName) || "Proposal recipient",
    createdAt: quote.createdAt,
    validUntil: quote.validUntil,
    sentAt: quote.sentAt || null,
  };
}

function mapInspection(inspection: DashboardInspection): SiteVisitItem {
  const customerName = inspection.lead
    ? `${readText(inspection.lead.firstName)} ${readText(inspection.lead.lastName)}`.trim() || readText(inspection.lead.companyName) || "Client"
    : readText(inspection.client?.clientName) || readText(inspection.client?.companyName) || "Client";

  const address = inspection.lead
    ? buildAddress([
      inspection.lead?.propertyAddress,
      inspection.lead?.city,
      inspection.lead?.state,
      inspection.lead?.zipCode,
    ])
    : buildAddress([
      inspection.client?.streetAddress,
      inspection.client?.city,
      inspection.client?.province,
      inspection.client?.postalCode,
    ]);

  return {
    id: inspection.id,
    leadId: inspection.leadId,
    clientName: customerName,
    address: address || "Address pending",
    inspectionType: readText(inspection.inspectionType) || "Meeting",
    scheduledAt: inspection.inspectionDate ? new Date(inspection.inspectionDate) : null,
    estimateValue: Number(inspection.totalEstimate || 0),
  };
}

function mapClient(client: DashboardClient): ClientItem {
  return {
    id: readText(client.id ?? client.Id) || readText(client.clientName ?? client.ClientName ?? client.name ?? client.Name),
    name: readText(client.clientName ?? client.ClientName ?? client.name ?? client.Name) || "Client",
    phone: readText(
      client.primaryPhone
      ?? client.primaryContactPhone
      ?? client.directPhone
      ?? client.phone
      ?? client.mobile
      ?? client.contactNo,
    ),
    email: readText(client.primaryEmail ?? client.email ?? client.contactEmail),
    lastContacted: readText(client.lastInteractionDate ?? client.lastContacted),
  };
}

function getTemperatureBadgeClasses(temperature: LeadItem["temperature"]): string {
  if (temperature === "hot") return "bg-destructive/10 text-destructive";
  if (temperature === "warm") return "bg-warning/10 text-warning";
  return "bg-primary/10 text-primary";
}

function getJobStatusBadgeClasses(status: JobItem["status"]): string {
  if (status === "completed") return "bg-success/10 text-success";
  if (status === "delayed") return "bg-destructive/10 text-destructive";
  if (status === "at-risk") return "bg-warning/10 text-warning";
  return "bg-primary/10 text-primary";
}

// Decorative welcome-hero artwork for the redesigned dashboard. Fully
// self-contained and driven by semantic tokens so it stays on-brand in both
// light and dark mode without any hardcoded palette.
function DashboardHeroArt() {
  return (
    <svg viewBox="0 0 360 230" fill="none" aria-hidden="true" className="h-auto w-full">
      <defs>
        <linearGradient id="dashHeroBar" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="dashHeroLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="hsl(var(--success))" />
          <stop offset="100%" stopColor="hsl(var(--primary))" />
        </linearGradient>
      </defs>
      <rect x="30" y="34" width="300" height="168" rx="18" fill="hsl(var(--card))" stroke="hsl(var(--primary) / 0.18)" />
      <circle cx="52" cy="56" r="4" fill="hsl(var(--primary) / 0.5)" />
      <circle cx="66" cy="56" r="4" fill="hsl(var(--warning) / 0.6)" />
      <circle cx="80" cy="56" r="4" fill="hsl(var(--success) / 0.6)" />
      <rect x="52" y="140" width="26" height="42" rx="6" fill="url(#dashHeroBar)" />
      <rect x="90" y="118" width="26" height="64" rx="6" fill="url(#dashHeroBar)" />
      <rect x="128" y="98" width="26" height="84" rx="6" fill="url(#dashHeroBar)" />
      <rect x="166" y="128" width="26" height="54" rx="6" fill="url(#dashHeroBar)" />
      <rect x="204" y="86" width="26" height="96" rx="6" fill="url(#dashHeroBar)" />
      <path d="M65 120 L103 96 L141 78 L179 104 L217 66 L268 84" stroke="url(#dashHeroLine)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="217" cy="66" r="5.5" fill="hsl(var(--card))" stroke="hsl(var(--primary))" strokeWidth="3" />
      <rect x="238" y="120" width="76" height="46" rx="12" fill="hsl(var(--card))" stroke="hsl(var(--primary) / 0.2)" />
      <path d="M252 150 L262 140 L270 146 L284 132" stroke="hsl(var(--success))" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="300" cy="134" r="4" fill="hsl(var(--success))" />
      <circle cx="322" cy="44" r="12" fill="hsl(var(--primary) / 0.12)" />
      <circle cx="24" cy="188" r="9" fill="hsl(var(--primary) / 0.14)" />
    </svg>
  );
}

function PipelineFunnelArt() {
  return (
    <svg viewBox="0 0 220 64" fill="none" aria-hidden="true" className="h-14 w-auto">
      <defs>
        <linearGradient id="pipeFunnel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.9" />
          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={i * 44 + 4} y={8 + i * 4} width={36} height={48 - i * 8} rx={8} fill="url(#pipeFunnel)" opacity={1 - i * 0.14} />
      ))}
      <circle cx={204} cy={14} r={6} fill="hsl(var(--success))" opacity="0.9" />
      <path d="M196 36 L204 28 L212 36" stroke="hsl(var(--success))" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const Index = () => {
  const navigate = useNavigate();
  const { isMobile } = useIsMobile();
  const { toast } = useToast();
  const { branding } = useWorkspaceBranding();
  const { resolvedTheme, setTheme } = useTheme();
  const companyName = branding?.companyName?.trim() || "ZODO CRM";
  const companyLogoUrl = branding?.logoUrl || "/landing/zodofavicon512by512.svg";
  const isDarkMode = resolvedTheme === "dark";
  const [accessRevision, setAccessRevision] = useState(0);
  const [accessReady, setAccessReady] = useState(false);
  const dashboardAccess = useMemo(() => ({
    canViewLeads: canAccessFeature(dashboardWidgetConfig.leads.featureId) && canAccessModule(dashboardWidgetConfig.leads.permissionModule),
    canViewInvoices: canAccessFeature(dashboardWidgetConfig.invoices.featureId) && canAccessModule(dashboardWidgetConfig.invoices.permissionModule),
    canViewQuotes: canAccessFeature(dashboardWidgetConfig.quotes.featureId) && canAccessModule(dashboardWidgetConfig.quotes.permissionModule),
    canViewClients: canAccessFeature(dashboardWidgetConfig.clients.featureId) && canAccessModule(dashboardWidgetConfig.clients.permissionModule),
    canViewProjects: canAccessFeature(dashboardWidgetConfig.projects.featureId) && canAccessModule(dashboardWidgetConfig.projects.permissionModule),
    canViewRoofEstimator: isRoofingProductVariant && canAccessFeature(dashboardWidgetConfig.roofEstimator.featureId) && canAccessModule(dashboardWidgetConfig.roofEstimator.permissionModule),
    canViewSiteVisits: isRoofingProductVariant && canAccessFeature(dashboardWidgetConfig.inspections.featureId) && canAccessModule(dashboardWidgetConfig.inspections.permissionModule),
    canViewTasks: canAccessFeature(dashboardWidgetConfig.tasks.featureId) && canAccessModule(dashboardWidgetConfig.tasks.permissionModule),
    canViewCalendar: canAccessFeature(dashboardWidgetConfig.calendar.featureId) && canAccessModule(dashboardWidgetConfig.calendar.permissionModule),
    canViewAiAssistant: canAccessFeature(dashboardWidgetConfig.aiAssistant.featureId) && canAccessModule(dashboardWidgetConfig.aiAssistant.permissionModule),
    canCreateLeads: canPerformAction("leads", "create"),
    canCreateProjects: canPerformAction("projects", "create"),
  }), [accessRevision]);

  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  const [isNotificationsLoading, setIsNotificationsLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [deals, setDeals] = useState<DealItem[]>([]);
  const [quotes, setQuotes] = useState<EstimateItem[]>([]);
  const [siteVisits, setSiteVisits] = useState<SiteVisitItem[]>([]);
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [pendingTasksCount, setPendingTasksCount] = useState(0);
  const [revenueSummary, setRevenueSummary] = useState({
    available: false,
    collected: 0,
    currentPeriod: 0,
    previousPeriod: 0,
  });

  const notificationRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const loadStoredUser = () => {
      const storedUser = localStorage.getItem("user");
      if (!storedUser) {
        setUser(null);
        setAccessRevision((value) => value + 1);
        setAccessReady(true);
        return;
      }

      try {
        const parsedUser = JSON.parse(storedUser) as User;
        setUser({
          ...parsedUser,
          role: getStoredEmployeeRoleName(getStoredEmployee()) || parsedUser.role || "Team Member",
        });
      } catch {
        setUser(null);
        console.error("Failed to parse user data");
      }
      setAccessRevision((value) => value + 1);
      setAccessReady(true);
    };

    loadStoredUser();
    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, loadStoredUser);
    return () => window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, loadStoredUser);
  }, []);

  useEffect(() => {
    if (!accessReady) return;
    let cancelled = false;
    const loadDashboard = async () => {
      setIsLoading(true);
      try {
        const [data, allDeals] = await Promise.all([
          fetchDashboardData({
            canViewLeads: dashboardAccess.canViewLeads,
            canViewInvoices: dashboardAccess.canViewInvoices,
            canViewQuotes: dashboardAccess.canViewQuotes,
            canViewProjects: dashboardAccess.canViewProjects,
            canViewClients: dashboardAccess.canViewClients,
            canViewInspections: dashboardAccess.canViewSiteVisits,
            canViewTasks: dashboardAccess.canViewTasks,
          }),
          !isRoofingProductVariant && dashboardAccess.canViewProjects
            ? loadAllDeals().catch((error) => {
                console.warn("Dashboard: failed to fetch full deal list", error);
                return null;
              })
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        setLeads(data.leads.map(mapLead));
        setInvoices(data.invoices.map(mapInvoice));
        setJobs(data.projects.map(mapProject));
        setDeals((allDeals ?? data.projects).map(mapDeal));
        setQuotes(data.quotes.map(mapQuote));
        setSiteVisits(data.inspections.map(mapInspection));
        setClients(data.clients.map(mapClient));
        setPendingTasksCount(data.pendingTasks);
        setRevenueSummary({
          available: dashboardAccess.canViewInvoices && data.revenueAvailable,
          collected: data.revenueCollected,
          currentPeriod: data.revenueCurrentPeriod,
          previousPeriod: data.revenuePreviousPeriod,
        });
      } catch (error) {
        if (cancelled) return;
        console.error("Error fetching dashboard data:", error);
        setLeads([]);
        setInvoices([]);
        setJobs([]);
        setDeals([]);
        setQuotes([]);
        setSiteVisits([]);
        setClients([]);
        setPendingTasksCount(0);
        setRevenueSummary({ available: false, collected: 0, currentPeriod: 0, previousPeriod: 0 });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    const loadNotifications = async () => {
      setIsNotificationsLoading(true);
      try {
        const data = await getNotifications({ limit: 10 });
        setNotifications(data.map(mapApiNotification));
      } catch (error) {
        console.error("Failed to fetch notifications for dashboard:", error);
      } finally {
        setIsNotificationsLoading(false);
      }
    };

    loadDashboard();
    loadNotifications();
    return () => { cancelled = true; };
  }, [
    accessReady,
    accessRevision,
    dashboardAccess.canViewClients,
    dashboardAccess.canViewInvoices,
    dashboardAccess.canViewLeads,
    dashboardAccess.canViewProjects,
    dashboardAccess.canViewQuotes,
    dashboardAccess.canViewSiteVisits,
    dashboardAccess.canViewTasks,
  ]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setShowProfileMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        setShowSearchModal(true);
        setTimeout(() => searchInputRef.current?.focus(), 100);
      }

      if (event.key === "Escape") {
        setShowSearchModal(false);
        setShowNotifications(false);
        setShowProfileMenu(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  const getGreeting = () => {
    const hour = currentTime.getHours();
    if (hour < 12) return "Good Morning";
    if (hour < 18) return "Good Afternoon";
    return "Good Evening";
  };

  const toggleDarkMode = () => {
    const nextMode = isDarkMode ? "light" : "dark";
    setTheme(nextMode);
    syncLegacyThemeStorage(nextMode);
  };

  const handleMarkAllAsRead = async () => {
    setNotifications((previous) => previous.map((notification) => ({ ...notification, read: true })));
    try {
      await markAllNotificationsRead();
    } catch {
      // Keep optimistic UI.
    }
  };

  const handleLogout = async () => {
    await logoutCurrentSession().catch(() => undefined);
    navigate("/login");
  };

  const handleClientCall = (client: ClientItem) => {
    if (!client.phone) {
      toast({
        title: "Phone number missing",
        description: `Add a phone number for ${client.name} before calling from the dashboard.`,
      });
      return;
    }

    window.location.href = formatPhoneHref(client.phone);
  };

  const handleLeadSuggestion = (lead: LeadItem) => {
    if (lead.stage === "lead" || lead.stage === "contacted") {
      navigate(dashboardAccess.canViewSiteVisits ? "/calendar" : "/leads/pipeline");
      return;
    }

    if (lead.stage === "won") {
      navigate("/deals");
      return;
    }

    navigate(dashboardAccess.canViewQuotes ? "/proposals" : "/leads/pipeline");
  };

  const handleLeadDragStart = (event: DragEvent<HTMLDivElement>, leadId: string) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/lead-id", leadId);
    setDraggedLeadId(leadId);
  };

  const handleLeadDrop = async (stage: Exclude<RevenuePipelineStage, "lost">) => {
    if (!draggedLeadId) return;

    const previousLead = leads.find((lead) => lead.id === draggedLeadId);
    if (!previousLead || previousLead.stage === stage) {
      setDraggedLeadId(null);
      return;
    }

    setLeads((previous) => previous.map((lead) => (
      lead.id === draggedLeadId
        ? { ...lead, stage, nextAction: getLeadNextAction(stage, lead.temperature), isStalled: false, daysInStage: 0 }
        : lead
    )));

    try {
      await updateLeadStatus(draggedLeadId, stageToLeadStatus[stage]);
      toast({
        title: "Pipeline updated",
        description: `${previousLead.name} moved to ${stage.replace("-", " ")}.`,
      });
    } catch (error) {
      console.error("Failed to update lead status:", error);
      setLeads((previous) => previous.map((lead) => (
        lead.id === draggedLeadId ? previousLead : lead
      )));
      toast({
        title: "Could not update pipeline",
        description: "The lead stayed in its previous stage. Please try again.",
        variant: "destructive",
      });
    } finally {
      setDraggedLeadId(null);
    }
  };

  const unreadNotificationsCount = notifications.filter((notification) => !notification.read).length;

  const quickActions = useMemo<QuickActionItem[]>(() => {
    const items: QuickActionItem[] = [];

    if (dashboardAccess.canCreateLeads) {
      items.push({
        id: "add-lead",
        label: "Add Lead",
        description: "Create a new sales opportunity",
        icon: Target,
        path: "/leads",
        variant: "default",
      });
    }

    if (dashboardAccess.canCreateProjects) {
      items.push({
        id: "create-deal",
        label: "Create Deal",
        description: "Open a new pipeline deal",
        icon: Briefcase,
        path: "/deals",
        variant: "outline",
      });
    }

    if (dashboardAccess.canViewLeads) {
      items.push({
        id: "view-pipeline",
        label: "View Pipeline",
        description: "Work the deals closest to revenue",
        icon: Target,
        path: "/leads/pipeline",
        variant: "outline",
      });
    }

    if (dashboardAccess.canViewInvoices) {
      items.push({
        id: "view-invoices",
        label: "View Invoices",
        description: "Collect overdue and pending payments",
        icon: Receipt,
        path: "/invoice",
        variant: "outline",
      });
    }

    return items;
  }, [
    dashboardAccess.canViewInvoices,
    dashboardAccess.canCreateLeads,
    dashboardAccess.canCreateProjects,
    dashboardAccess.canViewLeads,
  ]);

  const filteredQuickActions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return quickActions;

    return quickActions.filter((action) => (
      `${action.label} ${action.description}`.toLowerCase().includes(query)
    ));
  }, [quickActions, searchQuery]);

  const hotLeads = useMemo(() => (
    dashboardAccess.canViewLeads
      ? leads.filter((lead) => lead.temperature === "hot" && lead.stage !== "won" && lead.stage !== "lost")
      : []
  ), [dashboardAccess.canViewLeads, leads]);

  const overdueInvoices = useMemo(() => (
    dashboardAccess.canViewInvoices
      ? invoices.filter((invoice) => invoice.status === "overdue")
      : []
  ), [dashboardAccess.canViewInvoices, invoices]);

  const pendingPayments = useMemo(() => (
    dashboardAccess.canViewInvoices
      ? invoices.filter((invoice) => invoice.status === "pending" || invoice.status === "overdue")
      : []
  ), [dashboardAccess.canViewInvoices, invoices]);

  const draftEstimates = useMemo(() => (
    dashboardAccess.canViewQuotes
      ? quotes.filter(isEstimateDraft)
      : []
  ), [dashboardAccess.canViewQuotes, quotes]);

  const sentEstimates = useMemo(() => (
    dashboardAccess.canViewQuotes
      ? quotes.filter(isEstimateSent)
      : []
  ), [dashboardAccess.canViewQuotes, quotes]);

  const nextSiteVisit = useMemo(() => {
    if (!dashboardAccess.canViewSiteVisits) return null;

    return [...siteVisits]
      .filter((visit) => visit.scheduledAt && visit.scheduledAt.getTime() >= Date.now())
      .sort((left, right) => (left.scheduledAt?.getTime() || 0) - (right.scheduledAt?.getTime() || 0))[0] || null;
  }, [dashboardAccess.canViewSiteVisits, siteVisits]);

  const activeJobs = useMemo(() => (
    dashboardAccess.canViewProjects
      ? [...jobs]
          .filter((job) => job.status !== "completed")
          .sort((left, right) => left.deadline.localeCompare(right.deadline))
          .slice(0, 4)
      : []
  ), [dashboardAccess.canViewProjects, jobs]);

  const recentClients = useMemo(() => (
    dashboardAccess.canViewClients
      ? [...clients]
          .sort((left, right) => {
            const leftTime = left.lastContacted ? new Date(left.lastContacted).getTime() : 0;
            const rightTime = right.lastContacted ? new Date(right.lastContacted).getTime() : 0;
            return rightTime - leftTime;
          })
          .slice(0, 5)
      : []
  ), [clients, dashboardAccess.canViewClients]);

  const openPipelineLeads = useMemo(() => (
    dashboardAccess.canViewLeads
      ? leads.filter((lead) => lead.stage !== "won" && lead.stage !== "lost")
      : []
  ), [dashboardAccess.canViewLeads, leads]);

  const totalPotentialRevenue = openPipelineLeads.reduce((sum, lead) => sum + lead.value, 0) + pendingPayments.reduce((sum, invoice) => sum + invoice.outstandingAmount, 0);
  const hotLeadsValue = hotLeads.reduce((sum, lead) => sum + lead.value, 0);
  const estimatesSentValue = sentEstimates.reduce((sum, quote) => sum + quote.total, 0);
  const pendingPaymentsValue = pendingPayments.reduce((sum, invoice) => sum + invoice.outstandingAmount, 0);
  const stalledLeadValue = leads.filter((lead) => lead.isStalled).reduce((sum, lead) => sum + lead.value, 0);
  const estimateNotSentValue = draftEstimates.reduce((sum, quote) => sum + quote.total, 0);
  const missedRevenueValue = stalledLeadValue + estimateNotSentValue;

  const totalPotentialTrend = openPipelineLeads.length > 0
    ? Math.round((hotLeadsValue / Math.max(openPipelineLeads.reduce((sum, lead) => sum + lead.value, 0), 1)) * 100)
    : 0;
  const hotLeadsTrend = openPipelineLeads.length > 0
    ? Math.round((hotLeads.length / Math.max(openPipelineLeads.length, 1)) * 100)
    : 0;
  const estimatesSentTrend = quotes.length > 0
    ? Math.round((sentEstimates.length / Math.max(quotes.length, 1)) * 100)
    : 0;
  const pendingPaymentsTrend = invoices.length > 0
    ? Math.round((pendingPayments.length / Math.max(invoices.length, 1)) * 100)
    : 0;

  const actionCenterItems = useMemo<ActionCenterItem[]>(() => {
    const items: ActionCenterItem[] = [];

    if (dashboardAccess.canViewLeads) {
      items.push({
        id: "follow-up-hot-leads",
        tone: "danger",
        label: `Follow up: ${hotLeads.length} hot lead${hotLeads.length === 1 ? "" : "s"}`,
        detail: hotLeads.length > 0
          ? `${formatMoney(hotLeadsValue)} ready for a call back today`
          : "No hot leads waiting right now",
        actionLabel: "Open Pipeline",
        path: "/leads/pipeline",
      });
    }

    if (dashboardAccess.canViewQuotes) {
      items.push({
        id: "proposals-not-sent",
        tone: "warning",
        label: `${draftEstimates.length} proposal${draftEstimates.length === 1 ? "" : "s"} not sent`,
        detail: draftEstimates.length > 0
          ? `${formatMoney(estimateNotSentValue)} still sitting in draft`
          : "Every proposal in the queue has been sent",
        actionLabel: "Open Proposals",
        path: "/proposals",
      });
    }

    if (dashboardAccess.canViewSiteVisits) {
      items.push({
        id: "next-meeting",
        tone: "success",
        label: nextSiteVisit
          ? `Meeting at ${formatTimeLabel(nextSiteVisit.scheduledAt)} - ${nextSiteVisit.clientName}`
          : "Meeting calendar is open",
        detail: nextSiteVisit
          ? `${nextSiteVisit.inspectionType} with ${nextSiteVisit.clientName}`
          : "Schedule the next demo, call, or customer meeting",
        actionLabel: nextSiteVisit ? "Open Calendar" : "Schedule Meeting",
        path: "/calendar",
      });
    }

    if (dashboardAccess.canViewInvoices) {
      items.push({
        id: "invoice-overdue",
        tone: "danger",
        label: `Invoice overdue: ${formatMoney(overdueInvoices.reduce((sum, invoice) => sum + invoice.outstandingAmount, 0))}`,
        detail: overdueInvoices.length > 0
          ? `${overdueInvoices.length} invoice${overdueInvoices.length === 1 ? "" : "s"} need collection follow-up`
          : "No overdue invoices right now",
        actionLabel: "Open Invoices",
        path: "/invoice",
      });
    }

    return items;
  }, [
    dashboardAccess.canViewInvoices,
    dashboardAccess.canViewLeads,
    dashboardAccess.canViewQuotes,
    dashboardAccess.canViewSiteVisits,
    draftEstimates.length,
    estimateNotSentValue,
    hotLeads.length,
    hotLeadsValue,
    nextSiteVisit,
    overdueInvoices,
  ]);

  const kanbanColumns = useMemo(() => ([
    { id: "lead" as const, title: "Lead", leads: leads.filter((lead) => lead.stage === "lead") },
    { id: "contacted" as const, title: "Contacted", leads: leads.filter((lead) => lead.stage === "contacted") },
    { id: "estimate-sent" as const, title: "Proposal Sent", leads: leads.filter((lead) => lead.stage === "estimate-sent") },
    { id: "negotiation" as const, title: "Negotiation", leads: leads.filter((lead) => lead.stage === "negotiation") },
    { id: "won" as const, title: "Won", leads: leads.filter((lead) => lead.stage === "won") },
  ]), [leads]);

  const mobilePipelineColumns = useMemo(() => (
    kanbanColumns.map((column) => ({
      ...column,
      totalValue: column.leads.reduce((sum, lead) => sum + lead.value, 0),
    }))
  ), [kanbanColumns]);

  const totalPipelineCards = useMemo(() => (
    mobilePipelineColumns.reduce((sum, column) => sum + column.leads.length, 0)
  ), [mobilePipelineColumns]);

  const recentActivity = useMemo(() => notifications.slice(0, 4), [notifications]);

  const mobileActionCenterPath = dashboardAccess.canViewTasks
    ? "/tasks"
    : dashboardAccess.canViewLeads
      ? "/leads/pipeline"
      : dashboardAccess.canViewInvoices
        ? "/invoice"
        : dashboardAccess.canViewQuotes
          ? "/proposals"
          : "/notifications";

  const hasAnyDashboardModuleAccess =
    dashboardAccess.canViewLeads ||
    dashboardAccess.canViewInvoices ||
    dashboardAccess.canViewQuotes ||
    dashboardAccess.canViewProjects ||
    dashboardAccess.canViewClients ||
    dashboardAccess.canViewRoofEstimator ||
    dashboardAccess.canViewSiteVisits ||
    dashboardAccess.canViewTasks ||
    dashboardAccess.canViewCalendar ||
    dashboardAccess.canViewAiAssistant;

  const wonLeads = leads.filter((lead) => lead.stage === "won");
  const openDeals = isRoofingProductVariant
    ? openPipelineLeads
    : deals.filter((deal) => deal.stage !== "won" && deal.stage !== "lost");
  const wonDeals = isRoofingProductVariant
    ? wonLeads
    : deals.filter((deal) => deal.stage === "won");
  const openDealsValue = openDeals.reduce((sum, deal) => sum + deal.value, 0);
  const totalDeals = isRoofingProductVariant
    ? jobs.length || leads.filter((lead) => lead.stage !== "lead").length
    : deals.length;
  const conversionRate = leads.length > 0 ? Math.round((wonLeads.length / leads.length) * 100) : 0;
  const forecastWeights: Record<RevenuePipelineStage, number> = {
    lead: 0.15,
    contacted: 0.35,
    "estimate-sent": 0.6,
    negotiation: 0.8,
    won: 1,
    lost: 0,
  };
  const currentPeriodStart = new Date(currentTime.getTime() - 7 * 86400000);
  const previousPeriodStart = new Date(currentTime.getTime() - 14 * 86400000);
  const newLeadsCurrentPeriod = leads.filter((lead) => isDateInRange(lead.createdAt, currentPeriodStart, currentTime)).length;
  const newLeadsPreviousPeriod = leads.filter((lead) => isDateInRange(lead.createdAt, previousPeriodStart, currentPeriodStart)).length;
  const wonDealsCurrentPeriod = isRoofingProductVariant
    ? wonLeads.filter((lead) => isDateInRange(lead.updatedAt, currentPeriodStart, currentTime)).length
    : deals.filter((deal) => deal.stage === "won" && isDateInRange(deal.closedAt, currentPeriodStart, currentTime)).length;
  const wonDealsPreviousPeriod = isRoofingProductVariant
    ? wonLeads.filter((lead) => isDateInRange(lead.updatedAt, previousPeriodStart, currentPeriodStart)).length
    : deals.filter((deal) => deal.stage === "won" && isDateInRange(deal.closedAt, previousPeriodStart, currentPeriodStart)).length;
  const kpiTrends = {
    newLeads: formatTrend(newLeadsCurrentPeriod, newLeadsPreviousPeriod),
    wonDeals: formatTrend(wonDealsCurrentPeriod, wonDealsPreviousPeriod),
    revenue: revenueSummary.available
      ? formatTrend(revenueSummary.currentPeriod, revenueSummary.previousPeriod)
      : undefined,
  };
  const todaysActivities = siteVisits.filter((visit) => {
    if (!visit.scheduledAt) return false;
    const today = new Date();
    return visit.scheduledAt.toDateString() === today.toDateString();
  });
  const pipelineHealthStages = [
    { id: "lead", title: isRoofingProductVariant ? "New Lead" : "Qualification", color: "bg-primary" },
    { id: "contacted", title: isRoofingProductVariant ? "Qualified" : "Demo", color: "bg-primary" },
    { id: "estimate-sent", title: "Proposal", color: "bg-warning" },
    { id: "negotiation", title: "Negotiation", color: "bg-accent" },
    { id: "won", title: "Won", color: "bg-success" },
  ].map((stage) => {
    const matchingItems = isRoofingProductVariant
      ? leads.filter((lead) => lead.stage === stage.id)
      : deals.filter((deal) => deal.stage === stage.id);
    return {
      ...stage,
      count: matchingItems.length,
      value: matchingItems.reduce((sum, deal) => sum + deal.value, 0),
      cards: matchingItems.slice(0, 3).map((item) => ({
        id: item.id,
        name: item.name,
        company: "company" in item ? item.company : item.client,
        value: item.value,
        path: isRoofingProductVariant ? `/leads/${item.id}` : `/deals?dealId=${item.id}`,
      })),
    };
  });
  const maxPipelineStageCount = Math.max(...pipelineHealthStages.map((stage) => stage.count), 1);
  const leadSourceBreakdown = Object.values(leads.reduce<Record<string, { source: string; count: number; value: number }>>((acc, lead) => {
    const source = lead.source || "Direct";
    acc[source] = acc[source] || { source, count: 0, value: 0 };
    acc[source].count += 1;
    acc[source].value += lead.value;
    return acc;
  }, {})).sort((left, right) => right.count - left.count).slice(0, 5);
  const newLeadCount = leads.filter((lead) => lead.stage === "lead").length;
  const qualifiedLeadCount = leads.filter((lead) => ["contacted", "estimate-sent", "negotiation", "won"].includes(lead.stage)).length;
  const recentRevenueRecords = isRoofingProductVariant ? [
    ...leads.slice(0, 4).map((lead) => ({
      id: `lead-${lead.id}`,
      title: lead.name,
      meta: `${lead.company} · ${lead.source}`,
      value: formatMoney(lead.value),
      path: `/leads/${lead.id}`,
      type: "Lead",
    })),
    ...jobs.slice(0, 4).map((deal) => ({
      id: `deal-${deal.id}`,
      title: deal.name,
      meta: `${deal.client} · ${deal.statusLabel}`,
      value: formatMoney(deal.value),
      path: `/deals`,
      type: "Deal",
    })),
  ].slice(0, 6) : deals.slice(0, 6).map((deal) => ({
    id: `deal-${deal.id}`,
    title: deal.name,
    meta: `${deal.client} · ${deal.stage === "estimate-sent" ? "Proposal Sent" : deal.stage === "contacted" ? "Demo" : deal.stage === "lead" ? "Qualification" : deal.stage === "won" ? "Won" : deal.stage === "lost" ? "Lost" : "Negotiation"}`,
    value: formatMoney(deal.value),
    path: `/deals?dealId=${deal.id}`,
    type: "Deal",
  }));
  const salesLeaderboard = Object.values(leads.reduce<Record<string, { rep: string; leads: number; revenue: number; won: number }>>((acc, lead) => {
    const rep = lead.assignee || "Unassigned";
    acc[rep] = acc[rep] || { rep, leads: 0, revenue: 0, won: 0 };
    acc[rep].leads += 1;
    acc[rep].revenue += lead.stage === "won" ? lead.value : lead.value * forecastWeights[lead.stage];
    acc[rep].won += lead.stage === "won" ? 1 : 0;
    return acc;
  }, {})).sort((left, right) => right.revenue - left.revenue).slice(0, 5);

  const kpiCards = [
    { label: "Total Leads", value: leads.length.toLocaleString(), detail: `${hotLeads.length} hot leads`, icon: Target, tone: "text-primary", bg: "bg-primary/10" },
    { label: "Total Deals", value: totalDeals.toLocaleString(), detail: `${openDeals.length} open opportunities`, icon: Briefcase, tone: "text-primary", bg: "bg-primary/10" },
    { label: "Revenue Collected", value: revenueSummary.available ? formatMoney(revenueSummary.collected) : "Unavailable", detail: "Net of refunds", icon: DollarSign, tone: "text-success", bg: "bg-success/10" },
    { label: "Conversion Rate", value: `${conversionRate}%`, detail: "Lead to won conversion", icon: ArrowUpRight, tone: "text-warning", bg: "bg-warning/10" },
  ];

  const renderPanelHeader = (title: string, description: string, Icon: ElementType) => (
    <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
      <div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Icon size={16} />
          </div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  );

  const renderSalesDashboard = () => {
    const compactCard = "rounded-[18px] border border-border bg-card shadow-card";
    const dateRange = `${currentTime.toLocaleDateString("en-US", { month: "short", day: "numeric" })} - ${new Date(currentTime.getTime() + 6 * 86400000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
    const pipelineColumns = pipelineHealthStages;
    const sourceColors = ["hsl(var(--chart-4))", "hsl(var(--chart-2))", "hsl(var(--chart-1))", "hsl(var(--chart-5))", "hsl(var(--border))"];
    const sourceTotal = leadSourceBreakdown.reduce((sum, source) => sum + source.count, 0);
    const upcomingActivities = todaysActivities.slice(0, 5).map((activity) => ({
          id: activity.id,
          title: activity.clientName,
          detail: activity.inspectionType,
          time: formatTimeLabel(activity.scheduledAt),
          tag: "Meeting",
        }));
    const recentDeals = recentRevenueRecords.slice(0, 5);

    return (
      <div className={cn("page-enter text-foreground", isMobile ? "space-y-4 p-3" : "min-h-[calc(100vh-48px)] space-y-4 overflow-visible p-4 pb-16 md:p-6")}>
        <CrmPageHeader
          page="/dashboard"
          description={`${getGreeting()}, ${user ? user.firstName : "there"} — here's what's happening with ${companyName} today.`}
          actions={
            <div className="hidden items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2 text-xs font-medium text-muted-foreground shadow-soft lg:flex">
              <Calendar size={14} />
              {dateRange}
            </div>
          }
        />

        <section className="relative mt-4 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/[0.12] via-primary/[0.04] to-primary/[0.14]">
          <div className="relative z-10 flex flex-col gap-6 p-6 md:flex-row md:items-center md:justify-between md:p-8">
            <div className="max-w-xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-card/70 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">
                <Sparkles size={13} /> Sales Command Center
              </span>
              <h2 className="mt-4 text-2xl font-extrabold leading-tight tracking-[-0.03em] text-foreground md:text-[32px]">
                {getGreeting()}, {user ? user.firstName : "there"}
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
                Your live sales snapshot for {companyName} — leads, pipeline and revenue updated in real time.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {dashboardAccess.canViewLeads ? (
                  <button type="button" onClick={() => navigate("/leads")} className="inline-flex items-center gap-2 rounded-[10px] bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-soft transition hover:bg-primary/90">
                    <Target size={15} /> View Leads
                  </button>
                ) : null}
                {(isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects) ? (
                  <button type="button" onClick={() => navigate("/deals")} className="inline-flex items-center gap-2 rounded-[10px] border border-primary/25 bg-card/80 px-4 py-2 text-xs font-semibold text-foreground transition hover:border-primary/50 hover:text-primary">
                    <Briefcase size={15} /> Open Deals
                  </button>
                ) : null}
                {dashboardAccess.canViewInvoices ? (
                  <button type="button" onClick={() => navigate("/invoice")} className="inline-flex items-center gap-2 rounded-[10px] border border-primary/25 bg-card/80 px-4 py-2 text-xs font-semibold text-foreground transition hover:border-primary/50 hover:text-primary">
                    <DollarSign size={15} /> Revenue
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mx-auto hidden w-full max-w-[330px] shrink-0 md:block" aria-hidden="true">
              <DashboardHeroArt />
            </div>
          </div>
        </section>

      {!hasAnyDashboardModuleAccess ? (
        <div className={`${compactCard} px-5 py-4`}>
          <h2 className="text-sm font-semibold text-foreground">Dashboard Access Limited</h2>
          <p className="mt-1 text-sm text-muted-foreground">This account can open the dashboard, but sales widgets are hidden by permissions.</p>
        </div>
      ) : null}

        <section className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: "New Leads", value: newLeadCount.toLocaleString(), detail: "vs previous 7 days", icon: Target, tone: "text-brand-active", bg: "bg-brand-surface", trend: kpiTrends.newLeads, path: "/leads", visible: dashboardAccess.canViewLeads },
          { label: "Open Deals", value: openDeals.length.toLocaleString(), detail: "Current snapshot", icon: Briefcase, tone: "text-primary", bg: "bg-brand-surface", path: "/deals", visible: isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects },
          { label: "Revenue", value: revenueSummary.available ? formatMoney(revenueSummary.currentPeriod) : "Unavailable", detail: revenueSummary.available ? "Net collected in last 7 days vs prior 7 days" : "Collection data unavailable", icon: DollarSign, tone: "text-success", bg: "bg-success/10", trend: kpiTrends.revenue, path: "/invoice", visible: dashboardAccess.canViewInvoices },
          { label: "Won Deals", value: wonDeals.length.toLocaleString(), detail: "vs previous 7 days", icon: FileText, tone: "text-warning", bg: "bg-warning/10", trend: kpiTrends.wonDeals, path: "/deals", visible: isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects },
          { label: "Open Tasks", value: pendingTasksCount.toLocaleString(), detail: "Current snapshot", icon: Clock, tone: "text-info", bg: "bg-info/10", path: "/tasks", visible: dashboardAccess.canViewTasks },
        ].filter((card) => card.visible).map((card, index) => (
          <motion.button
            key={card.label}
            type="button"
            onClick={() => navigate(card.path)}
            whileHover={{ y: -2 }}
              className={`${compactCard} min-h-[150px] p-5 text-left transition-shadow hover:shadow-pop`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-[12px] font-semibold text-muted-foreground">{card.label}</p>
              <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", card.bg, card.tone)}>
                <card.icon size={17} />
              </div>
            </div>
            <p className="mt-1 text-[26px] font-extrabold leading-none tracking-[-0.03em] text-foreground">{isLoading ? "..." : card.value}</p>
            <p className={cn(
              "mt-2 text-[11px] font-semibold",
              card.trend?.tone === "positive" ? "text-success" : card.trend?.tone === "negative" ? "text-destructive" : "text-muted-foreground",
            )}>{card.trend?.label || card.detail}</p>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{card.trend ? card.detail : "Live count from CRM data"}</p>
            <svg className="mt-3 h-9 w-full" viewBox="0 0 100 36" preserveAspectRatio="none" fill="none" aria-hidden="true">
              <path d={(index % 2 === 0 ? "M2 31 C14 29 13 13 28 16 C43 19 40 4 55 9 C70 14 68 31 82 17 C89 9 94 11 98 14" : "M2 29 C13 25 15 23 28 24 C40 25 37 11 52 10 C67 9 66 24 78 17 C87 12 89 2 98 9") + " L98 36 L2 36 Z"} fill="currentColor" opacity="0.12" className={card.tone} />
              <path d={index % 2 === 0 ? "M2 31 C14 29 13 13 28 16 C43 19 40 4 55 9 C70 14 68 31 82 17 C89 9 94 11 98 14" : "M2 29 C13 25 15 23 28 24 C40 25 37 11 52 10 C67 9 66 24 78 17 C87 12 89 2 98 9"} stroke="currentColor" strokeWidth="2" className={card.tone} />
            </svg>
          </motion.button>
        ))}
      </section>

        <section className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[1.65fr_0.9fr]">
          {(isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects) ? <div className={`${compactCard} flex flex-col overflow-hidden`}>
            <div className="flex items-center justify-between gap-4 border-b border-border px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Briefcase size={17} /></div>
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Sales Pipeline</h2>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{openDeals.length} open deals · {formatMoney(isRoofingProductVariant ? totalPotentialRevenue : openDealsValue)} pipeline value</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="hidden lg:block" aria-hidden="true"><PipelineFunnelArt /></div>
                <button onClick={() => navigate(isRoofingProductVariant ? "/leads/pipeline" : "/deals")} className="rounded-lg border border-border px-3 py-1.5 text-[11px] font-semibold text-muted-foreground hover:border-primary/30 hover:text-primary">Open Pipeline</button>
              </div>
            </div>
            <div className="grid flex-1 grid-cols-2 min-h-[190px] gap-px bg-[rgba(15,23,42,0.05)] md:grid-cols-5">
              {pipelineColumns.map((stage, stageIndex) => (
                <div key={stage.id} className={cn("flex flex-col bg-card p-2.5", stageIndex === pipelineColumns.length - 1 && "max-md:col-span-2")}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("h-2 w-2 rounded-full", stage.color)} />
                        <p className="truncate text-[11px] font-semibold text-foreground">{stage.title}</p>
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">{formatMoney(stage.value)}</p>
                    </div>
                    <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{stage.count}</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
                    <div className={cn("h-full rounded-full", stage.color)} style={{ width: `${Math.min(100, (stage.value / Math.max(pipelineColumns.reduce((sum, column) => sum + column.value, 0), 1)) * 100)}%` }} />
                  </div>
                  <div className="mt-2 flex flex-1 flex-col space-y-1.5">
                    {stage.cards.map((deal) => (
                      <button key={deal.id} onClick={() => navigate(deal.path)} className="w-full rounded-card border border-border bg-card px-2.5 py-2 text-left transition hover:border-primary/30 hover:bg-brand-hover">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-semibold text-foreground">{deal.name}</p>
                            <p className="truncate text-[10px] text-muted-foreground">{deal.company}</p>
                          </div>
                          <p className="shrink-0 text-[11px] font-semibold text-foreground">{formatMoney(deal.value)}</p>
                        </div>
                      </button>
                    ))}
                    {stage.cards.length === 0 && (isRoofingProductVariant ? dashboardAccess.canCreateLeads : dashboardAccess.canCreateProjects) ? <button onClick={() => navigate(isRoofingProductVariant ? "/leads" : "/deals")} className="group flex w-full flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background px-2 py-6 text-center hover:border-primary/30 hover:bg-brand-hover">
                      <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className="mx-auto h-10 w-10">
                        <circle cx="24" cy="24" r="15" stroke="hsl(var(--primary))" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />
                        <path d="M24 18v12M18 24h12" stroke="hsl(var(--primary))" strokeWidth="2.5" strokeLinecap="round" />
                      </svg>
                      <span className="mt-1.5 block text-[10px] font-semibold text-muted-foreground group-hover:text-primary">Add deal</span>
                    </button> : null}
                  </div>
                  {stage.count > stage.cards.length ? <button onClick={() => navigate(isRoofingProductVariant ? "/leads/pipeline" : "/deals")} className="mt-2 text-[10px] font-semibold text-primary">+ {stage.count - stage.cards.length} more</button> : null}
                </div>
              ))}
            </div>
            <div className="mt-auto flex items-center justify-between gap-4 border-t border-border bg-gradient-to-r from-primary/10 via-primary/5 to-transparent px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success"><TrendingUp size={15} /></div>
                <div>
                  <p className="text-[11px] font-semibold text-foreground">Pipeline health</p>
                  <p className="text-[10px] text-muted-foreground">{pipelineColumns[pipelineColumns.length - 1]?.count || 0} won of {pipelineColumns.reduce((sum, column) => sum + column.count, 0)} tracked deals</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-bold text-success">{Math.round(((pipelineColumns[pipelineColumns.length - 1]?.count || 0) / Math.max(pipelineColumns.reduce((sum, column) => sum + column.count, 0), 1)) * 100)}% win rate</span>
                <svg viewBox="0 0 96 28" fill="none" aria-hidden="true" className="hidden h-7 w-24 sm:block">
                  <path d="M2 22 C18 20 22 10 36 12 C50 14 54 6 68 8 C80 9 86 4 94 3 L94 28 L2 28 Z" fill="hsl(var(--success))" opacity="0.12" />
                  <path d="M2 22 C18 20 22 10 36 12 C50 14 54 6 68 8 C80 9 86 4 94 3" stroke="hsl(var(--success))" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="94" cy="3" r="2.5" fill="hsl(var(--success))" />
                </svg>
              </div>
            </div>
          </div> : null}

          <div className="space-y-3">
            {dashboardAccess.canViewCalendar ? <div className={`${compactCard} overflow-hidden`}>
              <div className="flex h-11 items-center justify-between border-b border-border px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-info/10 text-info"><Calendar size={13} /></div>
                  <h2 className="text-sm font-semibold text-foreground">Upcoming Activities</h2>
                </div>
                <button onClick={() => navigate("/calendar")} className="text-[11px] font-semibold text-brand-active">View Calendar</button>
              </div>
              <div className="divide-y divide-border">
                {upcomingActivities.slice(0, 5).map((activity) => (
                  <div key={activity.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-info/10 text-info"><Calendar size={13} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-muted-foreground">{activity.title}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{activity.detail}</p>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{activity.time}</span>
                    <span className="rounded-full bg-brand-surface px-2 py-0.5 text-[10px] font-semibold text-brand-active">{activity.tag}</span>
                  </div>
                ))}
                {upcomingActivities.length === 0 && <p className="px-4 py-4 text-xs text-muted-foreground">No upcoming activities.</p>}
              </div>
            </div> : null}

            {dashboardAccess.canViewTasks ? <div className={`${compactCard} overflow-hidden`}>
              <div className="flex h-10 items-center justify-between px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning/10 text-warning"><Clock size={13} /></div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Tasks</h2>
                    <p className="text-[10px] text-muted-foreground">{pendingTasksCount} pending</p>
                  </div>
                </div>
                <button onClick={() => navigate("/tasks")} className="text-[11px] font-semibold text-brand-active">View All</button>
              </div>
              <p className="px-4 py-3 text-xs text-muted-foreground">{pendingTasksCount === 0 ? "No open tasks." : "Open Tasks to review due dates and assignments."}</p>
            </div> : null}

            {dashboardAccess.canViewAiAssistant && (dashboardAccess.canViewLeads || dashboardAccess.canViewTasks || dashboardAccess.canViewProjects) ? <div className={`${compactCard} overflow-hidden`}>
              <div className="flex h-10 items-center justify-between px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary"><Sparkles size={13} /></div>
                  <h2 className="text-sm font-semibold text-foreground">Sales Highlights</h2>
                </div>
                <button onClick={() => navigate("/ai/sales-assistant")} className="text-[11px] font-semibold text-brand-active">Ask AI</button>
              </div>
              <div className="space-y-2 px-4 pb-3">
                {[
                  dashboardAccess.canViewLeads && `${hotLeads.length} hot leads need attention`,
                  dashboardAccess.canViewLeads && `${leads.filter((lead) => lead.isStalled).length} stalled leads need follow-up`,
                  dashboardAccess.canViewTasks && `${pendingTasksCount} open follow-ups remain`,
                  dashboardAccess.canViewProjects && `${openDeals.slice(0, 3).length} deals should have next action checked`,
                ].filter((insight): insight is string => Boolean(insight)).map((insight) => (
                  <button key={insight} onClick={() => navigate("/ai/sales-assistant")} className="flex w-full items-center gap-2 rounded-lg bg-background px-3 py-2 text-left text-[11px] text-muted-foreground hover:bg-brand-hover">
                    <Sparkles size={13} className="text-primary" />
                    {insight}
                  </button>
                ))}
              </div>
            </div> : null}

            {(isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects) ? <div className={`${compactCard} overflow-hidden`}>
              <div className="flex h-10 items-center justify-between px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-success/10 text-success"><Briefcase size={13} /></div>
                  <h2 className="text-sm font-semibold text-foreground">Recent Deals</h2>
                </div>
                <button onClick={() => navigate("/deals")} className="text-[11px] font-semibold text-brand-active">View All</button>
              </div>
              <div className="px-4 pb-2">
                {recentDeals.map((deal) => (
                  <button key={deal.id} onClick={() => navigate(deal.path)} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 py-1 text-left">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-muted-foreground">{deal.title}</p>
                      <p className="truncate text-[10px] text-muted-foreground">{deal.type}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-foreground">{deal.value}</span>
                  </button>
                ))}
              </div>
            </div> : null}
          </div>
        </section>

        <section className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr] xl:grid-cols-[0.72fr_0.72fr_1fr]">
          {dashboardAccess.canViewInvoices ? <div className={`${compactCard} p-4`}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Net Collections</h2>
              <span className="text-[11px] text-muted-foreground">Last 14 days</span>
            </div>
            {revenueSummary.available ? (
              <div className="space-y-4 pt-4">
                {[
                  { label: "Prior 7 days", amount: revenueSummary.previousPeriod },
                  { label: "Last 7 days", amount: revenueSummary.currentPeriod },
                ].map(({ label, amount }) => (
                  <div key={label}>
                    <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{label}</span>
                      <span className="font-semibold text-foreground">{formatMoney(amount)}</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded bg-sunken">
                      <div
                        className={cn("h-full rounded", amount < 0 ? "bg-destructive" : "bg-success")}
                        style={{ width: `${Math.abs(amount) / Math.max(Math.abs(revenueSummary.currentPeriod), Math.abs(revenueSummary.previousPeriod), 1) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="pt-4 text-xs text-muted-foreground">Collection data is unavailable.</p>}
          </div> : null}

          {dashboardAccess.canViewLeads ? <div className={`${compactCard} p-4`}>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Deal Sources</h2>
              <span className="text-[11px] text-muted-foreground">All time</span>
            </div>
            <div className="flex items-center gap-4">
              <div className="grid h-[132px] w-[132px] place-items-center rounded-full" style={{ background: sourceTotal > 0 ? `conic-gradient(${leadSourceBreakdown.map((source, index) => `${sourceColors[index]} 0 ${(source.count / sourceTotal) * 100}%`).join(", ")})` : "hsl(var(--border))" }}>
                <div className="grid h-[78px] w-[78px] place-items-center rounded-full bg-card text-center">
                  <span className="text-lg font-semibold text-foreground">{leads.length}</span>
                  <span className="-mt-6 text-[10px] text-muted-foreground">Total Leads</span>
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                {leadSourceBreakdown.slice(0, 5).map((source, index) => (
                  <div key={source.source} className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="flex min-w-0 items-center gap-2 truncate text-muted-foreground"><span className="h-2 w-2 rounded-full" style={{ background: sourceColors[index] }} />{source.source}</span>
                    <span className="font-medium text-muted-foreground">{Math.round((source.count / sourceTotal) * 100)}%</span>
                  </div>
                ))}
                {sourceTotal === 0 && <p className="text-xs text-muted-foreground">No lead sources yet.</p>}
              </div>
            </div>
          </div> : null}

          {dashboardAccess.canViewAiAssistant ? <div className={`${compactCard} flex items-center gap-4 p-4`}>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-surface text-primary"><Sparkles size={22} /></div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-foreground">Let AI work for you</h2>
              <p className="mt-1 text-[11px] text-muted-foreground">Your AI Sales Assistant is ready to help close more deals.</p>
            </div>
            <button onClick={() => navigate("/ai/sales-assistant")} className="rounded-lg bg-success px-4 py-2 text-[11px] font-semibold text-success-foreground shadow-sm">Open AI Assistant</button>
          </div> : null}
        </section>
      </div>
    );
  };
  return (
    <div className="min-h-full w-full">
      <main>
        {/* Mobile-only chrome: at md+ the global WorkspaceCommandBar is the
            single header, so this embedded bar must not render there or the
            page shows two stacked command bars. */}
        <header
          className={cn(
            "crm-module-header sticky top-0 z-30 bg-card backdrop-blur-sm border-b border-border md:hidden",
            isMobile ? "pt-[env(safe-area-inset-top,7px)]" : "pt-0",
          )}
        >
          {isMobile ? (
            <div className="flex h-12 items-center justify-between px-4">
              <div className="flex items-center gap-2">
                {companyLogoUrl ? (
                  <img src={companyLogoUrl} alt={companyName} className="h-8 w-8 rounded-md object-contain" />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/10 text-[11px] font-bold uppercase text-primary">
                    {companyName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <span className="max-w-[160px] truncate text-sm font-bold text-foreground tracking-tight">{companyName}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigate("/profile")}
                  className="p-1.5 rounded-full text-muted-foreground"
                >
                  <div className="h-7 w-7 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-[10px] font-bold">
                    {user ? `${user.firstName[0]}${user.lastName[0]}`.toUpperCase() : "ZU"}
                  </div>
                </button>
                <div ref={notificationRef} className="relative">
                  <button
                    onClick={() => setShowNotifications(!showNotifications)}
                    className="relative p-1.5 rounded-full text-muted-foreground"
                  >
                    <Bell size={20} />
                    {unreadNotificationsCount > 0 ? (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] bg-accent text-accent-foreground text-[8px] font-bold rounded-full flex items-center justify-center border-2 border-card z-10">
                        {unreadNotificationsCount}
                      </span>
                    ) : null}
                  </button>
                  <AnimatePresence>
                    {showNotifications ? (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                        className="absolute right-0 mt-2 w-[calc(100vw-2rem)] max-w-80 bg-card border border-border shadow-card rounded-card overflow-hidden z-50"
                      >
                        <div className="p-4 border-b border-border">
                          <div className="flex items-center justify-between">
                            <h4 className="font-semibold text-foreground">Notifications</h4>
                            <button
                              onClick={handleMarkAllAsRead}
                              className="text-xs text-primary font-medium cursor-pointer hover:underline"
                            >
                              Mark all as read
                            </button>
                          </div>
                        </div>
                        <div className="max-h-80 overflow-y-auto">
                          {notifications.map((notification) => {
                            const colors = getColorClasses(notification.color);
                            return (
                              <div
                                key={notification.id}
                                className={cn(
                                  "p-3 hover:bg-card transition-colors cursor-pointer border-b border-border last:border-0",
                                  !notification.read && "bg-primary/5",
                                )}
                              >
                                <div className="flex gap-3">
                                  <div className={cn("w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0", colors.light)}>
                                    <notification.icon size={16} className={colors.text} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium text-foreground">{notification.title}</p>
                                    <p className="text-[11px] text-muted-foreground line-clamp-2">{notification.message}</p>
                                    <p className="text-[10px] text-muted-foreground mt-0.5">{notification.time}</p>
                                  </div>
                                  {!notification.read ? <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0 mt-2" /> : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="p-2.5 bg-card text-center border-t border-border">
                          <button
                            onClick={() => navigate("/notifications")}
                            className="text-xs text-primary font-medium hover:underline"
                          >
                            View All Notifications
                          </button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-12 items-center justify-between px-3 md:px-5">
              <div className="flex items-center gap-2 md:gap-6 flex-1 min-w-0">
                <div className="crm-toolbar-search flex-1 max-w-[160px] sm:max-w-xs md:max-w-none md:flex-none md:w-72">
                  <Search className="crm-toolbar-search-icon" />
                  <input
                    type="text"
                    placeholder="Search leads, deals, contacts..."
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onClick={() => setShowSearchModal(true)}
                    className="crm-toolbar-search-input h-10 pr-4 text-sm md:pr-14"
                  />
                  <kbd className="crm-toolbar-kbd absolute right-3 top-1/2 -translate-y-1/2 hidden md:flex">
                    <Command size={10} />
                    K
                  </kbd>
                </div>
              </div>

              <div className="crm-toolbar-actions flex-shrink-0 gap-1.5 sm:gap-2 md:gap-3">
                <div className="hidden lg:flex items-center gap-2">
                  {quickActions.slice(0, 3).map((action) => (
                    <Button
                      key={action.id}
                      size="sm"
                      onClick={() => navigate(action.path)}
                      className={cn(
                        "crm-toolbar-button",
                        action.variant === "default" ? "crm-toolbar-button-primary" : "crm-toolbar-button-secondary"
                      )}
                    >
                      <action.icon />
                      <span>{action.label}</span>
                    </Button>
                  ))}
                </div>

                <button
                  onClick={toggleDarkMode}
                  className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button text-muted-foreground"
                >
                  {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
                </button>

                <div ref={notificationRef} className="relative">
                  <button
                    onClick={() => setShowNotifications(!showNotifications)}
                    className="crm-toolbar-button crm-toolbar-button-secondary crm-toolbar-icon-button relative overflow-visible text-muted-foreground"
                  >
                    <Bell size={15} />
                    {unreadNotificationsCount > 0 ? (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] bg-accent text-accent-foreground text-[9px] font-bold rounded-full flex items-center justify-center border-2 border-card z-10">
                        {unreadNotificationsCount}
                      </span>
                    ) : null}
                  </button>
                  <AnimatePresence>
                    {showNotifications ? (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                        className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-80 max-w-80 bg-card border border-border shadow-card rounded-card overflow-hidden z-50"
                      >
                        <div className="p-4 border-b border-border">
                          <div className="flex items-center justify-between">
                            <h4 className="font-semibold text-foreground">Notifications</h4>
                            <button
                              onClick={handleMarkAllAsRead}
                              className="text-xs text-primary font-medium cursor-pointer hover:underline"
                            >
                              Mark all as read
                            </button>
                          </div>
                        </div>
                        <div className="max-h-80 overflow-y-auto">
                          {notifications.map((notification) => {
                            const colors = getColorClasses(notification.color);
                            return (
                              <div
                                key={notification.id}
                                className={cn(
                                  "p-4 hover:bg-card transition-colors cursor-pointer border-b border-border last:border-0",
                                  !notification.read && "bg-primary/5",
                                )}
                              >
                                <div className="flex gap-3">
                                  <div className={cn("w-10 h-10 rounded-md flex items-center justify-center flex-shrink-0", colors.light)}>
                                    <notification.icon size={18} className={colors.text} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium text-foreground">{notification.title}</p>
                                    <p className="text-sm text-muted-foreground">{notification.message}</p>
                                    <p className="text-xs text-muted-foreground mt-1">{notification.time}</p>
                                  </div>
                                  {!notification.read ? <div className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-2" /> : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="p-3 bg-card text-center border-t border-border">
                          <button
                            onClick={() => navigate("/notifications")}
                            className="text-sm text-primary font-medium hover:underline"
                          >
                            View All Notifications
                          </button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>

                <div ref={profileRef} className="relative flex items-center gap-3 pl-3 ml-3 border-l border-border hidden md:flex">
                  <div className="text-right hidden sm:block">
                    <p className="text-sm font-semibold text-foreground">
                      {user ? `${user.firstName} ${user.lastName}` : "Guest User"}
                    </p>
                    <p className="text-xs text-muted-foreground">{user?.role || "Team Member"}</p>
                  </div>
                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    onClick={() => setShowProfileMenu(!showProfileMenu)}
                    className="relative cursor-pointer flex items-center gap-2"
                  >
                    <div className="h-8 w-8 rounded-md bg-primary flex items-center justify-center text-primary-foreground text-xs font-bold">
                      {user ? `${user.firstName[0]}${user.lastName[0]}`.toUpperCase() : "ZU"}
                    </div>
                    <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-success rounded-full border-2 border-border" />
                  </motion.button>
                  <ChevronDown size={16} className={cn("text-muted-foreground transition-transform", showProfileMenu && "rotate-180")} />
                  <AnimatePresence>
                    {showProfileMenu ? (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                        className="absolute right-0 top-full mt-2 w-56 bg-card border border-border shadow-card rounded-card overflow-hidden z-50"
                      >
                        <div className="p-4 border-b border-border">
                          <p className="font-semibold text-foreground">
                            {user ? `${user.firstName} ${user.lastName}` : "Guest User"}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">{user?.email || "guest@zodo.ca"}</p>
                        </div>
                        <div className="p-2">
                          <button
                            onClick={() => navigate("/profile")}
                            className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-card hover:text-foreground rounded-md transition-colors"
                          >
                            Profile Settings
                          </button>
                          <button
                            onClick={() => navigate("/settings")}
                            className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-card hover:text-foreground rounded-md transition-colors"
                          >
                            Account Settings
                          </button>
                          <button
                            onClick={() => navigate("/help")}
                            className="w-full px-3 py-2 text-left text-sm text-muted-foreground hover:bg-card hover:text-foreground rounded-md transition-colors"
                          >
                            Help and Support
                          </button>
                        </div>
                        <div className="p-2 border-t border-border">
                          <button
                            onClick={handleLogout}
                            className="w-full px-3 py-2 text-left text-sm text-destructive hover:bg-destructive/10 hover:text-destructive rounded-md transition-colors"
                          >
                            Sign Out
                          </button>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          )}
        </header>

        {renderSalesDashboard()}

        <div className={cn("hidden space-y-4 md:space-y-6 page-enter", isMobile ? "p-3" : "p-4 md:p-6")}>
          <div className={cn(
            "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between",
            isMobile && `${sectionCardClassName} p-4`,
          )}>
            <div>
              <h1 className="crm-toolbar-title">
                {getGreeting()}, {user ? user.firstName : "there"}
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {currentTime.toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary bg-primary/10 px-2 py-1 rounded">
                Live
              </span>
              <span className="text-[10px] text-muted-foreground">Revenue engine updated just now</span>
            </div>
          </div>

          {!hasAnyDashboardModuleAccess ? (
            <div className={`${sectionCardClassName} px-5 py-4`}>
              <h2 className="text-sm font-semibold text-foreground">Dashboard Access Limited</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                This account can access the dashboard shell, but revenue widgets are hidden by permissions.
              </p>
            </div>
          ) : null}

          {hasAnyDashboardModuleAccess ? (
            isMobile ? (
              <>
                {quickActions.length > 0 ? (
                  <motion.section
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.03 }}
                    className={sectionCardClassName}
                  >
                    <div className="p-4 border-b border-border">
                      <h2 className="text-sm font-semibold text-foreground">Quick Actions</h2>
                      <p className="mt-1 text-[11px] text-muted-foreground">Jump straight into the work that moves revenue today.</p>
                    </div>
                    <div className="grid grid-cols-2 gap-3 p-4">
                      {quickActions.map((action) => (
                        <button
                          key={action.id}
                          onClick={() => navigate(action.path)}
                          className={cn(
                            "rounded-md border p-4 text-left transition-colors",
                            action.variant === "default"
                              ? "border-primary/15 bg-primary/5"
                              : "border-border bg-card",
                          )}
                        >
                          <div className={cn(
                            "flex h-10 w-10 items-center justify-center rounded-md",
                            action.variant === "default" ? "bg-primary/10 text-primary" : "bg-subtle text-muted-foreground",
                          )}>
                            <action.icon size={18} />
                          </div>
                          <p className="mt-4 text-sm font-semibold text-foreground">{action.label}</p>
                          <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{action.description}</p>
                        </button>
                      ))}
                    </div>
                  </motion.section>
                ) : isLoading ? (
                  <DashboardMobileQuickActionsSkeleton />
                ) : null}

                {isLoading ? (
                  <DashboardMobileListSkeleton rows={4} />
                ) : (
                  <motion.section
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.06 }}
                    className={sectionCardClassName}
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                      <div>
                        <h2 className="text-sm font-semibold text-foreground">Tasks & Follow-up</h2>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          {dashboardAccess.canViewTasks
                            ? `${pendingTasksCount} open task${pendingTasksCount === 1 ? "" : "s"} plus follow-up work across the CRM`
                            : "Priority work from leads, proposals, meetings, and collections"}
                        </p>
                      </div>
                      <button
                        onClick={() => navigate(mobileActionCenterPath)}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Open
                      </button>
                    </div>
                    <div className="divide-y divide-border">
                      {actionCenterItems.length > 0 ? actionCenterItems.map((item) => {
                        const toneClasses = item.tone === "danger"
                          ? { bg: "bg-destructive/10", text: "text-destructive" }
                          : item.tone === "warning"
                            ? { bg: "bg-warning/10", text: "text-warning" }
                            : { bg: "bg-success/10", text: "text-success" };

                        return (
                          <button
                            key={item.id}
                            onClick={() => navigate(item.path)}
                            className="w-full px-4 py-4 text-left transition-colors hover:bg-background"
                          >
                            <div className="flex items-start gap-3">
                              <div className={cn("mt-0.5 flex h-9 w-9 items-center justify-center rounded-md", toneClasses.bg)}>
                                {item.tone === "danger" ? (
                                  <AlertTriangle size={15} className={toneClasses.text} />
                                ) : item.tone === "warning" ? (
                                  <FileText size={15} className={toneClasses.text} />
                                ) : (
                                  <Calendar size={15} className={toneClasses.text} />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-semibold text-foreground">{item.label}</p>
                                <p className="mt-1 text-[11px] text-muted-foreground">{item.detail}</p>
                                <p className="mt-2 text-[11px] font-medium text-primary">{item.actionLabel}</p>
                              </div>
                            </div>
                          </button>
                        );
                      }) : (
                        <div className="px-4 py-6 text-sm text-muted-foreground">
                          No priority work is queued for this account right now.
                        </div>
                      )}
                    </div>
                  </motion.section>
                )}

                <motion.section
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.08 }}
                  className="space-y-3"
                >
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Revenue Snapshot</h2>
                    <p className="mt-1 text-[11px] text-muted-foreground">Pipeline, proposals, and collections in one swipeable row.</p>
                  </div>
                  <div className="-mx-1 overflow-x-auto pb-1">
                    <div className="flex items-stretch gap-3 px-1">
                      <div className="flex min-w-[250px] flex-none">
                        <StatCard
                          title="Total Potential Revenue"
                          value={formatMoney(totalPotentialRevenue)}
                          subtitle="Open pipeline plus receivables"
                          trend={totalPotentialTrend}
                          comparison="hot share"
                          icon={DollarSign}
                          color="orange"
                          isLoading={isLoading}
                          lastUpdated="Updated just now"
                          aiInsight={totalPotentialRevenue > 0 ? "Focus on pipeline and collections today" : undefined}
                        />
                      </div>
                      <div className="flex min-w-[250px] flex-none">
                        <StatCard
                          title="Hot Leads Value"
                          value={formatMoney(hotLeadsValue)}
                          subtitle={`${hotLeads.length} hot sales opportunities`}
                          trend={hotLeadsTrend}
                          comparison="of open leads"
                          icon={Target}
                          color="yellow"
                          isLoading={isLoading}
                          lastUpdated="Updated just now"
                          aiInsight={hotLeads.length > 0 ? "Call these first for fastest revenue" : undefined}
                        />
                      </div>
                      <div className="flex min-w-[250px] flex-none">
                        <StatCard
                          title="Proposals Sent Value"
                          value={formatMoney(estimatesSentValue)}
                          subtitle={`${sentEstimates.length} proposal${sentEstimates.length === 1 ? "" : "s"} out with clients`}
                          trend={estimatesSentTrend}
                          comparison="sent rate"
                          icon={FileText}
                          color="cyan"
                          isLoading={isLoading}
                          lastUpdated="Updated just now"
                          aiInsight={sentEstimates.length > 0 ? "Follow up before validity dates expire" : undefined}
                        />
                      </div>
                      <div className="flex min-w-[250px] flex-none">
                        <StatCard
                          title="Pending Payments Value"
                          value={formatMoney(pendingPaymentsValue)}
                          subtitle={`${pendingPayments.length} invoice${pendingPayments.length === 1 ? "" : "s"} awaiting payment`}
                          trend={pendingPaymentsTrend}
                          comparison="receivable mix"
                          icon={Receipt}
                          color="green"
                          isLoading={isLoading}
                          lastUpdated="Updated just now"
                          aiInsight={pendingPayments.length > 0 ? "Collection follow-up is revenue protection" : undefined}
                        />
                      </div>
                    </div>
                  </div>
                </motion.section>

                {isNotificationsLoading ? (
                  <DashboardMobileListSkeleton rows={3} />
                ) : (
                  <motion.section
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1 }}
                    className={sectionCardClassName}
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                      <div>
                        <h2 className="text-sm font-semibold text-foreground">Recent Activity</h2>
                        <p className="mt-1 text-[11px] text-muted-foreground">The latest alerts and updates from your workspace.</p>
                      </div>
                      <button
                        onClick={() => navigate("/notifications")}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        View all
                      </button>
                    </div>
                    <div className="divide-y divide-border">
                      {recentActivity.length > 0 ? recentActivity.map((notification) => {
                        const colors = getColorClasses(notification.color);
                        return (
                          <button
                            key={notification.id}
                            onClick={() => navigate("/notifications")}
                            className="flex w-full items-start gap-3 px-4 py-4 text-left transition-colors hover:bg-background"
                          >
                            <div className={cn("flex h-9 w-9 items-center justify-center rounded-md", colors.light)}>
                              <notification.icon size={15} className={colors.text} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-foreground line-clamp-1">{notification.title}</p>
                                {!notification.read ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
                              </div>
                              <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{notification.message}</p>
                              <p className="mt-2 text-[11px] text-muted-foreground">{notification.time}</p>
                            </div>
                          </button>
                        );
                      }) : (
                        <div className="px-4 py-6 text-sm text-muted-foreground">
                          No recent activity has come in yet.
                        </div>
                      )}
                    </div>
                  </motion.section>
                )}

                {dashboardAccess.canViewInvoices ? (
                  isLoading ? (
                    <DashboardMobileListSkeleton rows={3} />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.12 }}
                      className={sectionCardClassName}
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">Invoices</h2>
                          <p className="mt-1 text-[11px] text-muted-foreground">Invoices waiting for payment or collection follow-up.</p>
                        </div>
                        <button
                          onClick={() => navigate("/invoice")}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Open
                        </button>
                      </div>
                      <div className="divide-y divide-border">
                        {pendingPayments.length > 0 ? pendingPayments.slice(0, 4).map((invoice) => (
                          <button
                            key={invoice.id}
                            onClick={() => navigate("/invoice")}
                            className="w-full px-4 py-4 text-left transition-colors hover:bg-background"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground line-clamp-1">{invoice.client}</p>
                                <p className="mt-1 text-[11px] text-muted-foreground">{invoice.invoiceNo} · Due {invoice.dueDate}</p>
                              </div>
                              <div className="text-right">
                                <p className="text-sm font-semibold text-foreground">{formatMoney(invoice.outstandingAmount)}</p>
                                <p className={cn(
                                  "mt-1 text-[11px] font-medium",
                                  invoice.status === "overdue" ? "text-destructive" : "text-warning",
                                )}>
                                  {invoice.status === "overdue" ? "Overdue" : "Pending"}
                                </p>
                              </div>
                            </div>
                          </button>
                        )) : (
                          <div className="px-4 py-6 text-sm text-muted-foreground">
                            No invoices are waiting on action right now.
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )
                ) : null}

                {dashboardAccess.canViewLeads ? (
                  isLoading ? (
                    <DashboardMobileListSkeleton rows={5} />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.14 }}
                      className={sectionCardClassName}
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">Pipeline Snapshot</h2>
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            {totalPipelineCards} lead{totalPipelineCards === 1 ? "" : "s"} across the revenue funnel
                          </p>
                        </div>
                        <button
                          onClick={() => navigate("/leads/pipeline")}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          View
                        </button>
                      </div>
                      <div className="space-y-4 p-4">
                        {mobilePipelineColumns.map((column) => {
                          const width = totalPipelineCards > 0
                            ? Math.max(8, Math.round((column.leads.length / totalPipelineCards) * 100))
                            : 0;

                          return (
                            <div key={column.id}>
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <p className="text-sm font-semibold text-foreground">{column.title}</p>
                                  <p className="text-[11px] text-muted-foreground">{column.leads.length} lead{column.leads.length === 1 ? "" : "s"}</p>
                                </div>
                                <p className="text-sm font-semibold text-foreground">{formatMoney(column.totalValue)}</p>
                              </div>
                              <div className="mt-2 h-2 overflow-hidden rounded-full bg-sunken">
                                <div
                                  className="h-full rounded-full bg-primary"
                                  style={{ width: `${width}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </motion.section>
                  )
                ) : null}

                {dashboardAccess.canViewProjects ? (
                  isLoading ? (
                    <DashboardMobileListSkeleton rows={3} />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.16 }}
                      className={sectionCardClassName}
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">Active Deals</h2>
                          <p className="mt-1 text-[11px] text-muted-foreground">Open customer opportunities already moving through the pipeline.</p>
                        </div>
                        <button
                          onClick={() => navigate("/deals")}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          View
                        </button>
                      </div>
                      <div className="divide-y divide-border">
                        {activeJobs.length > 0 ? activeJobs.map((job) => (
                          <button
                            key={job.id}
                            onClick={() => navigate("/deals")}
                            className="w-full px-4 py-4 text-left transition-colors hover:bg-background"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground line-clamp-1">{job.name}</p>
                                <p className="mt-1 text-[11px] text-muted-foreground line-clamp-1">{job.client} · {job.deadline}</p>
                              </div>
                              <span className={cn("rounded px-2 py-0.5 text-[10px] font-semibold", getJobStatusBadgeClasses(job.status))}>
                                {job.statusLabel}
                              </span>
                            </div>
                          </button>
                        )) : (
                          <div className="px-4 py-6 text-sm text-muted-foreground">
                            No active deals are in the pipeline yet.
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )
                ) : null}

                {dashboardAccess.canViewClients ? (
                  isLoading ? (
                    <DashboardMobileListSkeleton rows={3} />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.18 }}
                      className={sectionCardClassName}
                    >
                      <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">Recent Clients</h2>
                          <p className="mt-1 text-[11px] text-muted-foreground">Recent homeowners and commercial accounts.</p>
                        </div>
                        <button
                          onClick={() => navigate("/client-list")}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          View
                        </button>
                      </div>
                      <div className="divide-y divide-border">
                        {recentClients.length > 0 ? recentClients.map((client) => (
                          <div key={client.id} className="px-4 py-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground">{client.name}</p>
                                <p className="mt-1 text-[11px] text-muted-foreground">
                                  {client.lastContacted ? `Last contacted ${formatDateLabel(client.lastContacted)}` : "Newly added client"}
                                </p>
                              </div>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleClientCall(client)}
                              >
                                <PhoneCall />
                                <span>Call</span>
                              </Button>
                            </div>
                          </div>
                        )) : (
                          <div className="px-4 py-6 text-sm text-muted-foreground">
                            No recent clients are available yet.
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )
                ) : null}

                {(dashboardAccess.canViewQuotes || dashboardAccess.canViewSiteVisits) ? (
                  <div className="grid grid-cols-1 gap-4">
                    {dashboardAccess.canViewQuotes ? (
                      isLoading ? (
                        <DashboardMobileListSkeleton rows={3} />
                      ) : (
                        <motion.section
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.2 }}
                          className={sectionCardClassName}
                        >
                          <div className="border-b border-border p-4">
                            <h2 className="text-sm font-semibold text-foreground">Proposal Queue</h2>
                            <p className="mt-1 text-[11px] text-muted-foreground">Drafts and sent proposals ready for follow-up.</p>
                          </div>
                          <div className="divide-y divide-border">
                            {[...draftEstimates, ...sentEstimates].slice(0, 4).map((estimate) => (
                              <button
                                key={estimate.id}
                                onClick={() => navigate("/proposals")}
                                className="w-full px-4 py-4 text-left transition-colors hover:bg-background"
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground line-clamp-1">{estimate.recipientName}</p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                      {estimate.quoteNumber} · {isEstimateDraft(estimate) ? "Draft" : "Sent"}
                                    </p>
                                  </div>
                                  <div className="text-right">
                                    <p className="text-sm font-semibold text-foreground">{formatMoney(estimate.total)}</p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">Valid {formatDateLabel(estimate.validUntil)}</p>
                                  </div>
                                </div>
                              </button>
                            ))}
                            {draftEstimates.length + sentEstimates.length === 0 ? (
                              <div className="px-4 py-6 text-sm text-muted-foreground">No proposals are in the queue yet.</div>
                            ) : null}
                          </div>
                        </motion.section>
                      )
                    ) : null}

                    {dashboardAccess.canViewSiteVisits ? (
                      isLoading ? (
                        <DashboardMobileListSkeleton rows={3} />
                      ) : (
                        <motion.section
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.22 }}
                          className={sectionCardClassName}
                        >
                          <div className="border-b border-border p-4">
                            <h2 className="text-sm font-semibold text-foreground">Meetings</h2>
                            <p className="mt-1 text-[11px] text-muted-foreground">Upcoming demos, calls, and customer meetings.</p>
                          </div>
                          <div className="divide-y divide-border">
                            {siteVisits
                              .filter((visit) => visit.scheduledAt)
                              .sort((left, right) => (left.scheduledAt?.getTime() || 0) - (right.scheduledAt?.getTime() || 0))
                              .slice(0, 4)
                              .map((visit) => (
                                <button
                                  key={visit.id}
                                  onClick={() => navigate("/calendar")}
                                  className="w-full px-4 py-4 text-left transition-colors hover:bg-background"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className="text-sm font-semibold text-foreground">{visit.clientName}</p>
                                      <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">{visit.address}</p>
                                    </div>
                                    <div className="text-right">
                                      <p className="text-sm font-semibold text-foreground">{formatTimeLabel(visit.scheduledAt)}</p>
                                      <p className="mt-1 text-[11px] text-muted-foreground">{formatDateTimeLabel(visit.scheduledAt)}</p>
                                    </div>
                                  </div>
                                </button>
                              ))}
                            {siteVisits.filter((visit) => visit.scheduledAt).length === 0 ? (
                              <div className="px-4 py-6 text-sm text-muted-foreground">No meetings are scheduled yet.</div>
                            ) : null}
                          </div>
                        </motion.section>
                      )
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <>
              <div className="grid grid-cols-1 gap-4 md:gap-6 xl:grid-cols-[1.4fr,0.9fr]">
                {isLoading ? (
                  <>
                    <DashboardActionCenterSkeleton />
                    <DashboardAlertSkeleton />
                  </>
                ) : (
                  <>
                    <motion.section
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.05 }}
                      className={sectionCardClassName}
                    >
                      <div className="p-5 border-b border-border">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center">
                              <Target size={16} className="text-primary" />
                            </div>
                            <div>
                              <h2 className="text-sm font-semibold text-foreground">What should I do today?</h2>
                              <p className="text-[11px] text-muted-foreground">Work the tasks that move revenue fastest</p>
                            </div>
                          </div>
                          {dashboardAccess.canViewLeads ? (
                            <button
                              onClick={() => navigate("/leads/pipeline")}
                              className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                            >
                              Open Pipeline
                              <ArrowUpRight size={12} />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="divide-y divide-border">
                        {actionCenterItems.length > 0 ? actionCenterItems.map((item) => {
                          const toneClasses = item.tone === "danger"
                            ? { bg: "bg-destructive/10", text: "text-destructive" }
                            : item.tone === "warning"
                              ? { bg: "bg-warning/10", text: "text-warning" }
                              : { bg: "bg-success/10", text: "text-success" };

                          return (
                            <button
                              key={item.id}
                              onClick={() => navigate(item.path)}
                              className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-background transition-colors"
                            >
                              <div className={cn("w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0", toneClasses.bg)}>
                                {item.tone === "danger" ? (
                                  <AlertTriangle size={14} className={toneClasses.text} />
                                ) : item.tone === "warning" ? (
                                  <FileText size={14} className={toneClasses.text} />
                                ) : (
                                  <Calendar size={14} className={toneClasses.text} />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold text-foreground">{item.label}</p>
                                <p className="text-[11px] text-muted-foreground">{item.detail}</p>
                              </div>
                              <span className="text-[11px] font-medium text-primary whitespace-nowrap">{item.actionLabel}</span>
                            </button>
                          );
                        }) : (
                          <div className="px-5 py-6 text-sm text-muted-foreground">
                            No action center items are available for this account yet.
                          </div>
                        )}
                      </div>
                    </motion.section>

                    <motion.section
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1 }}
                      className="rounded-md border border-destructive/15 bg-destructive/5 px-5 py-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-md bg-destructive/10 flex items-center justify-center flex-shrink-0">
                          <AlertTriangle size={16} className="text-destructive" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h2 className="text-sm font-semibold text-foreground">Missed Revenue Alert</h2>
                          <p className="text-[11px] text-muted-foreground mt-1">Lost momentum that can still be recovered this week.</p>
                          <p className="text-lg font-bold text-destructive mt-3">{formatMoney(missedRevenueValue)}</p>
                          <div className="mt-4 space-y-2">
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <span className="text-muted-foreground">No follow-up</span>
                              <span className="font-semibold text-foreground">{formatMoney(stalledLeadValue)}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 text-xs">
                              <span className="text-muted-foreground">Proposal not sent</span>
                              <span className="font-semibold text-foreground">{formatMoney(estimateNotSentValue)}</span>
                            </div>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-4"
                            onClick={() => navigate(draftEstimates.length > 0 ? "/proposals" : "/leads/pipeline")}
                          >
                            Recover Revenue
                          </Button>
                        </div>
                      </div>
                    </motion.section>
                  </>
                )}
              </div>

              <motion.section
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Revenue Snapshot</h2>
                    <p className="text-[11px] text-muted-foreground">Pipeline, proposals, and collections in one view</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-4">
                  <StatCard
                    title="Total Potential Revenue"
                    value={formatMoney(totalPotentialRevenue)}
                    subtitle="Open pipeline plus receivables"
                    trend={totalPotentialTrend}
                    comparison="hot share"
                    icon={DollarSign}
                    color="orange"
                    isLoading={isLoading}
                    lastUpdated="Updated just now"
                    aiInsight={totalPotentialRevenue > 0 ? "Focus on pipeline and collections today" : undefined}
                  />
                  <StatCard
                    title="Hot Leads Value"
                    value={formatMoney(hotLeadsValue)}
                    subtitle={`${hotLeads.length} hot sales opportunities`}
                    trend={hotLeadsTrend}
                    comparison="of open leads"
                    icon={Target}
                    color="yellow"
                    isLoading={isLoading}
                    lastUpdated="Updated just now"
                    aiInsight={hotLeads.length > 0 ? "Call these first for fastest revenue" : undefined}
                  />
                  <StatCard
                    title="Proposals Sent Value"
                    value={formatMoney(estimatesSentValue)}
                    subtitle={`${sentEstimates.length} proposal${sentEstimates.length === 1 ? "" : "s"} out with clients`}
                    trend={estimatesSentTrend}
                    comparison="sent rate"
                    icon={FileText}
                    color="cyan"
                    isLoading={isLoading}
                    lastUpdated="Updated just now"
                    aiInsight={sentEstimates.length > 0 ? "Follow up before validity dates expire" : undefined}
                  />
                  <StatCard
                    title="Pending Payments Value"
                    value={formatMoney(pendingPaymentsValue)}
                    subtitle={`${pendingPayments.length} invoice${pendingPayments.length === 1 ? "" : "s"} awaiting payment`}
                    trend={pendingPaymentsTrend}
                    comparison="receivable mix"
                    icon={Receipt}
                    color="green"
                    isLoading={isLoading}
                    lastUpdated="Updated just now"
                    aiInsight={pendingPayments.length > 0 ? "Collection follow-up is revenue protection" : undefined}
                  />
                </div>
              </motion.section>

              {dashboardAccess.canViewLeads ? (
                isLoading ? (
                  <DashboardKanbanSkeleton />
                ) : (
                <motion.section
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 }}
                  className={sectionCardClassName}
                >
                  <div className="p-5 border-b border-border">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center">
                          <FolderKanban size={16} className="text-primary" />
                        </div>
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">Sales Pipeline</h2>
                          <p className="text-[11px] text-muted-foreground">Move leads through qualification, proposal, negotiation, and close</p>
                        </div>
                      </div>
                      <button
                        onClick={() => navigate("/leads/pipeline")}
                        className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                      >
                        View Pipeline
                        <ArrowUpRight size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <div className="grid min-w-[980px] grid-cols-5 gap-4 p-5">
                      {kanbanColumns.map((column) => (
                        <div
                          key={column.id}
                          onDragOver={(event) => event.preventDefault()}
                          onDrop={() => handleLeadDrop(column.id)}
                          className={cn(
                            "rounded-md border border-border bg-background p-3 min-h-[360px]",
                            draggedLeadId && "border-dashed",
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 mb-3">
                            <h3 className="text-xs font-semibold text-foreground">{column.title}</h3>
                            <span className="px-2 py-0.5 rounded bg-card text-[10px] font-semibold text-muted-foreground border border-border">
                              {column.leads.length}
                            </span>
                          </div>

                          <div className="space-y-3">
                            {column.leads.length > 0 ? column.leads.map((lead) => (
                              <div
                                key={lead.id}
                                draggable
                                onDragStart={(event) => handleLeadDragStart(event, lead.id)}
                                onDragEnd={() => setDraggedLeadId(null)}
                                className={cn(
                                  "bg-card rounded-card border border-border p-4 cursor-grab active:cursor-grabbing transition-all hover:shadow-md hover:border-border",
                                  draggedLeadId === lead.id && "opacity-60",
                                )}
                              >
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-foreground">{lead.name}</p>
                                    <p className="mt-1 text-[11px] text-muted-foreground flex items-start gap-1">
                                      <MapPin size={12} className="mt-0.5 flex-shrink-0" />
                                      <span className="line-clamp-2">{lead.address}</span>
                                    </p>
                                  </div>
                                  <span className="text-xs font-semibold text-foreground whitespace-nowrap">{formatMoney(lead.value)}</span>
                                </div>

                                <div className="mt-3 flex flex-wrap gap-2">
                                  <span className={cn("px-2 py-0.5 rounded text-[10px] font-semibold capitalize", getTemperatureBadgeClasses(lead.temperature))}>
                                    {lead.temperature}
                                  </span>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-subtle text-muted-foreground">
                                    {lead.jobType}
                                  </span>
                                </div>

                                <div className="mt-4 flex items-end justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">Next Action</p>
                                    <p className="text-xs font-medium text-muted-foreground">{lead.nextAction}</p>
                                  </div>
                                  {dashboardAccess.canViewAiAssistant ? (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleLeadSuggestion(lead)}
                                    >
                                      <Sparkles />
                                      <span>{lead.stage === "won" ? "Open deal?" : "Follow up?"}</span>
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            )) : (
                              <div className="rounded-card border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                                No items in this stage
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.section>
                )
              ) : null}

              <div className="grid grid-cols-1 gap-4 md:gap-6 xl:grid-cols-[1.2fr,0.8fr]">
                {dashboardAccess.canViewProjects ? (
                  isLoading ? (
                    <DashboardJobsSkeleton />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.25 }}
                      className={sectionCardClassName}
                    >
                      <div className="p-5 border-b border-border">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center">
                              <Briefcase size={16} className="text-primary" />
                            </div>
                            <div>
                              <h2 className="text-sm font-semibold text-foreground">Active Deals</h2>
                              <p className="text-[11px] text-muted-foreground">Customer opportunities already sold or in active follow-up</p>
                            </div>
                          </div>
                          <button
                            onClick={() => navigate("/deals")}
                            className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                          >
                            View Deals
                            <ArrowUpRight size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-4 p-5 md:grid-cols-2">
                        {activeJobs.length > 0 ? activeJobs.map((job) => (
                          <div key={job.id} className="rounded-card border border-border bg-card p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground line-clamp-1">{job.name}</p>
                                <p className="text-[11px] text-muted-foreground line-clamp-1">{job.client}</p>
                              </div>
                              <span className={cn("px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap", getJobStatusBadgeClasses(job.status))}>
                                {job.statusLabel}
                              </span>
                            </div>

                            <div className="mt-4 space-y-3 text-xs">
                              <div className="flex items-start gap-2 text-muted-foreground">
                                <MapPin size={13} className="mt-0.5 flex-shrink-0 text-muted-foreground" />
                                <span>{job.address}</span>
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">Value</span>
                                <span className="font-semibold text-foreground">{formatMoney(job.value)}</span>
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">Owner</span>
                                <span className="font-medium text-muted-foreground">{job.crew}</span>
                              </div>
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">Deadline</span>
                                <span className="font-medium text-muted-foreground">{job.deadline}</span>
                              </div>
                            </div>

                            <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4">
                              <span className="text-[11px] text-muted-foreground">{job.type}</span>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => navigate("/deals")}
                              >
                                View Deal
                              </Button>
                            </div>
                          </div>
                        )) : (
                          <div className="md:col-span-2 rounded-md border border-dashed border-border bg-background px-4 py-10 text-center text-sm text-muted-foreground">
                            No active deals are in the pipeline yet.
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )
                ) : null}

                {dashboardAccess.canViewClients ? (
                  isLoading ? (
                    <DashboardClientsSkeleton />
                  ) : (
                    <motion.section
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.3 }}
                      className={sectionCardClassName}
                    >
                      <div className="p-5 border-b border-border">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center">
                              <Users size={16} className="text-primary" />
                            </div>
                            <div>
                              <h2 className="text-sm font-semibold text-foreground">Recent Clients</h2>
                              <p className="text-[11px] text-muted-foreground">Recent homeowners and commercial accounts</p>
                            </div>
                          </div>
                          <button
                            onClick={() => navigate("/client-list")}
                            className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                          >
                            View Clients
                            <ArrowUpRight size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-border">
                        {recentClients.length > 0 ? recentClients.map((client) => (
                          <div key={client.id} className="px-5 py-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground">{client.name}</p>
                                <p className="text-[11px] text-muted-foreground">
                                  {client.lastContacted ? `Last contacted ${formatDateLabel(client.lastContacted)}` : "Newly added client"}
                                </p>
                              </div>
                              {dashboardAccess.canViewAiAssistant ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => navigate("/proposals")}
                                >
                                  <Sparkles />
                                  <span>Send proposal?</span>
                                </Button>
                              ) : null}
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleClientCall(client)}
                              >
                                <PhoneCall />
                                <span>Call</span>
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => navigate("/proposals")}
                              >
                                <FileText />
                                <span>Send Proposal</span>
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => navigate("/deals")}
                              >
                                <Briefcase />
                                <span>View Deals</span>
                              </Button>
                            </div>
                          </div>
                        )) : (
                          <div className="px-5 py-8 text-sm text-muted-foreground">
                            No recent clients are available yet.
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )
                ) : null}
              </div>

              {(dashboardAccess.canViewQuotes || dashboardAccess.canViewInvoices || dashboardAccess.canViewSiteVisits) ? (
                <motion.section
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.35 }}
                  className="grid grid-cols-2 gap-4 md:gap-6 xl:grid-cols-3"
                >
                  {dashboardAccess.canViewQuotes ? (
                    isLoading ? (
                      <DashboardQueueSkeleton />
                    ) : (
                    <div className={sectionCardClassName}>
                      <div className="p-5 border-b border-border">
                        <h2 className="text-sm font-semibold text-foreground">Proposal Queue</h2>
                        <p className="text-[11px] text-muted-foreground">Drafts and sent proposals ready for follow-up</p>
                      </div>
                      <div className="divide-y divide-border">
                        {[...draftEstimates, ...sentEstimates].slice(0, 4).map((estimate) => (
                          <div key={estimate.id} className="px-5 py-4 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground line-clamp-1">{estimate.recipientName}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {estimate.quoteNumber} · {isEstimateDraft(estimate) ? "Draft" : "Sent"}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-xs font-semibold text-foreground">{formatMoney(estimate.total)}</p>
                              <p className="text-[11px] text-muted-foreground">Valid {formatDateLabel(estimate.validUntil)}</p>
                            </div>
                          </div>
                        ))}
                        {draftEstimates.length + sentEstimates.length === 0 ? (
                          <div className="px-5 py-8 text-sm text-muted-foreground">No proposals are in the queue yet.</div>
                        ) : null}
                      </div>
                    </div>
                    )
                  ) : null}

                  {dashboardAccess.canViewSiteVisits ? (
                    isLoading ? (
                      <DashboardQueueSkeleton />
                    ) : (
                    <div className={sectionCardClassName}>
                      <div className="p-5 border-b border-border">
                        <h2 className="text-sm font-semibold text-foreground">Meetings</h2>
                        <p className="text-[11px] text-muted-foreground">Upcoming demos, calls, and customer meetings</p>
                      </div>
                      <div className="divide-y divide-border">
                        {siteVisits
                          .filter((visit) => visit.scheduledAt)
                          .sort((left, right) => (left.scheduledAt?.getTime() || 0) - (right.scheduledAt?.getTime() || 0))
                          .slice(0, 4)
                          .map((visit) => (
                            <div key={visit.id} className="px-5 py-4">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-foreground">{visit.clientName}</p>
                                  <p className="text-[11px] text-muted-foreground line-clamp-1">{visit.address}</p>
                                </div>
                                <div className="text-right">
                                  <p className="text-xs font-semibold text-foreground">{formatTimeLabel(visit.scheduledAt)}</p>
                                  <p className="text-[11px] text-muted-foreground">{formatDateTimeLabel(visit.scheduledAt)}</p>
                                </div>
                              </div>
                            </div>
                          ))}
                        {siteVisits.filter((visit) => visit.scheduledAt).length === 0 ? (
                          <div className="px-5 py-8 text-sm text-muted-foreground">No meetings are scheduled yet.</div>
                        ) : null}
                      </div>
                    </div>
                    )
                  ) : null}

                  {dashboardAccess.canViewInvoices ? (
                    isLoading ? (
                      <DashboardQueueSkeleton />
                    ) : (
                    <div className={sectionCardClassName}>
                      <div className="p-5 border-b border-border">
                        <h2 className="text-sm font-semibold text-foreground">Pending Payments</h2>
                        <p className="text-[11px] text-muted-foreground">Invoices waiting for payment or collection</p>
                      </div>
                      <div className="divide-y divide-border">
                        {pendingPayments.slice(0, 4).map((invoice) => (
                          <div key={invoice.id} className="px-5 py-4 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground line-clamp-1">{invoice.client}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {invoice.invoiceNo} · Due {invoice.dueDate}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-xs font-semibold text-foreground">{formatMoney(invoice.outstandingAmount)}</p>
                              <p className={cn(
                                "text-[11px] font-medium",
                                invoice.status === "overdue" ? "text-destructive" : "text-warning",
                              )}>
                                {invoice.status === "overdue" ? "Overdue" : "Pending"}
                              </p>
                            </div>
                          </div>
                        ))}
                        {pendingPayments.length === 0 ? (
                          <div className="px-5 py-8 text-sm text-muted-foreground">No pending payments right now.</div>
                        ) : null}
                      </div>
                    </div>
                    )
                  ) : null}
                </motion.section>
              ) : null}
              </>
            )
          ) : null}
        </div>

        {!isMobile ? (
          <footer className="px-6 py-4 bg-background border-b border-border">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 md:gap-4 text-xs md:text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <span>{new Date().getFullYear()}</span>
                <span className="font-semibold text-foreground">ZODO</span>
                <span className="text-primary font-semibold">Dashboard</span>
                <span>All rights reserved</span>
              </div>
              <div className="flex items-center gap-4">
                <a href="/privacy-policy" className="hover:text-primary transition-colors">Privacy</a>
                <a href="/terms-of-service" className="hover:text-primary transition-colors">Terms</a>
                <a href="/help" className="hover:text-primary transition-colors">Support</a>
              </div>
            </div>
          </footer>
        ) : null}

        {isMobile ? <div className="h-20" /> : null}
      </main>

      <AnimatePresence>
        {showSearchModal ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-foreground/60 backdrop-blur-md"
            onClick={() => setShowSearchModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-2xl bg-card border border-border shadow-card rounded-md overflow-hidden"
            >
              <div className="flex items-center gap-3 p-4 border-b border-border">
                <Search size={20} className="text-muted-foreground" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search actions across leads, deals, and contacts..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="flex-1 bg-transparent text-lg text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                <button
                  onClick={() => setShowSearchModal(false)}
                  className="p-1.5 rounded-md hover:bg-subtle text-muted-foreground transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Quick Actions</p>
                <div className="space-y-1">
                  {filteredQuickActions.length > 0 ? filteredQuickActions.map((action) => {
                    const colors = action.variant === "default"
                      ? { light: "bg-primary/10", text: "text-primary" }
                      : getColorClasses(action.id === "view-invoices" ? "navy" : action.id === "view-pipeline" ? "gold" : "teal");

                    return (
                      <button
                        key={action.id}
                        onClick={() => {
                          navigate(action.path);
                          setShowSearchModal(false);
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-md hover:bg-card transition-colors group"
                      >
                        <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", colors.light)}>
                          <action.icon size={18} className={colors.text} />
                        </div>
                        <div className="text-left">
                          <p className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">{action.label}</p>
                          <p className="text-xs text-muted-foreground">{action.description}</p>
                        </div>
                        <ArrowUpRight size={14} className="ml-auto text-muted-foreground group-hover:text-primary transition-colors" />
                      </button>
                    );
                  }) : (
                    <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                      No dashboard actions match "{searchQuery}".
                    </div>
                  )}
                </div>
              </div>

              <div className="px-4 py-3 bg-card border-t border-border">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1">
                      <kbd className="px-1.5 py-0.5 rounded bg-subtle border border-border font-mono">Enter</kbd>
                      to select
                    </span>
                    <span className="flex items-center gap-1">
                      <kbd className="px-1.5 py-0.5 rounded bg-subtle border border-border font-mono">Esc</kbd>
                      to close
                    </span>
                  </div>
                  <span>Powered by ZODO Dashboard</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
};

export default Index;
