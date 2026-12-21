import { Children, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  fetchDashboardData,
  type DashboardInspection,
  type DashboardLead,
  type DashboardInvoice,
  type DashboardProject,
} from "@/features/dashboard";
import {
  deleteNotification,
  getNotifications,
  markNotificationAsRead,
} from "@/features/notifications";
import { getTasks, updateTaskStatus } from "@/features/tasks";
import { getCalendarEvents } from "@/features/calendar";
import { getEmployees } from "@/features/users";
import { getInvoices } from "@/features/invoices";
import { getCalls } from "@/features/engagement/services/engagement-service";
import { useToast } from "@/hooks/use-toast";
import {
  canAccessAnyPermission,
  canAccessFeature,
  canAccessModule,
  canAccessPermission,
  canPerformAction,
} from "@/lib/access-control";
import {
  AUTH_ACCESS_UPDATED_EVENT,
  getStoredEmployee,
  getStoredEmployeeRoleName,
} from "@/features/auth/lib/auth-storage";
import { isRoofingProductVariant } from "@/lib/public-product-config";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import type { ProjectEntity } from "@/features/projects/services/projects-service";
import { Card, Empty } from "@/components/planora/tpl/ui";
import { DAYS, MONTHS, addDays, cx, sameDay, startOfDay, startOfWeek, usd } from "@/components/planora/tpl/format";
import { Boards, Hero, KpiRow } from "./dashboard/Top";
import { AssignmentsCard, AssistantCard, CalendarCard, GoalCards, MeetingCard, NotificationsCard, PremiumCard, TodayTasks } from "./dashboard/Widgets";
import { LeadSourcesCard, RevenueCard, TargetsCard, WinLossCard, WinRateCard } from "./dashboard/Graphs";
import { CollectionsCard, HighlightsCard, PipelineSection, RecentDealsCard } from "./dashboard/Extras";
import { UpcomingMeetingsCard } from "@/features/ai-rep/booking/UpcomingMeetingsCard";
import {
  changePct,
  inMonth,
  mapEvent,
  mapNote,
  mapPerson,
  mapTask,
  perDay,
  perMonth,
  perWeek,
  type DashEvent,
  type DashNote,
  type DashTask,
  type Person,
} from "./dashboard/model";
import "./dashboard/dashboard.css";
import { loadAllDeals } from "./deal-list";
import { formatWorkspaceMoney } from "@/lib/workspace-currency";

type RevenuePipelineStage = "lead" | "contacted" | "estimate-sent" | "negotiation" | "won" | "lost";

interface User {
  firstName: string;
  lastName: string;
  email?: string;
  role?: string;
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
  /** Delivery health from the deal's project status; used by the top-bar priority filter. */
  health: JobItem["status"];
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

function readText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  return "";
}

function buildAddress(parts: Array<unknown>): string {
  return parts.map(readText).filter(Boolean).join(", ");
}

function formatMoney(amount: number): string {
  return formatWorkspaceMoney(Math.round(amount || 0));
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

/** Records per request when paging a list (the backend's general maximum). */
const DASHBOARD_PAGE_SIZE = 100;
/** Hard stop for one dashboard list, so a huge workspace never pulls an unbounded list. */
const DASHBOARD_LIST_CAP = 5000;

/**
 * Page through a list endpoint until a short page (the last one) or the cap. The cards built
 * from tasks and invoices (task trail, weekly follow-ups, billing totals) need every record,
 * not the first page. When the cap is hit, `label` goes into `capped` so the page can say so.
 */
async function pageThrough<T>(
  label: string,
  capped: string[],
  fetchPage: (page: number, limit: number) => Promise<T[]>,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const batch = await fetchPage(page, DASHBOARD_PAGE_SIZE);
    items.push(...batch);
    if (batch.length < DASHBOARD_PAGE_SIZE) return items;
    if (items.length >= DASHBOARD_LIST_CAP) {
      capped.push(label);
      return items.slice(0, DASHBOARD_LIST_CAP);
    }
  }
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
    company: lead.companyName || "No company",
    value: Number(lead.potentialValue || 0),
    temperature,
    stage,
    daysInStage: daysSinceUpdate,
    source: lead.leadSource?.name || "Direct",
    assignee: assignee || "Unassigned",
    address: propertyAddress || "Address pending",
    jobType: readText(lead.serviceType) || "Not set",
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
    health: mapJobStatus(readText(project.status)),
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

/** Template colours for the pipeline lanes. */
const DASHBOARD_STAGE_COLORS: Record<string, string> = {
  lead: "var(--blue)",
  contacted: "var(--accent)",
  "estimate-sent": "var(--amber)",
  negotiation: "var(--pink)",
  won: "var(--green)",
};

interface RevenuePoint {
  amount: number;
  date: Date;
}

/** A template `.dash-row`; when permissions hide some of its cards the rest share the row. */
function DashRow({ className, expected, children }: { className: string; expected: number; children: ReactNode }) {
  const items = Children.toArray(children);
  if (!items.length) return null;
  return <div className={cx("dash-row", className, items.length < expected && `n${items.length}`)}>{items}</div>;
}

const sumBetween = (points: RevenuePoint[], from: Date, to: Date) =>
  points.reduce((total, p) => (p.date >= from && p.date < to ? total + p.amount : total), 0);

const Index = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { branding } = useWorkspaceBranding();
  const companyName = branding?.companyName?.trim() || "ZODO CRM";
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
    canViewContacts: canAccessFeature("clients") && canAccessModule("contacts"),
    canViewMail: canAccessFeature("letterbox") && canAccessAnyPermission(["emails.view", "emails.send"]),
    canViewSequences: canAccessFeature("letterbox") && canAccessModule("sequences"),
    canViewCalls: canAccessFeature("letterbox") && canAccessModule("calls"),
    canViewTeam: canAccessFeature("team") && canAccessModule("users"),
    canViewBilling: canAccessPermission("settings.view"),
    canCreateLeads: canPerformAction("leads", "create"),
    canCreateProjects: canPerformAction("projects", "create"),
    canCreateInvoices: canAccessFeature("finance") && canPerformAction("invoices", "create"),
    canCreateTasks: canPerformAction("tasks", "create"),
    canUpdateTasks: canPerformAction("tasks", "update"),
    canCreateEvents: canPerformAction("calendar", "create"),
  }), [accessRevision]);

  const [isLoading, setIsLoading] = useState(true);
  // Main summary load failure: shown as an error card instead of fake zeros.
  const [loadError, setLoadError] = useState<string | null>(null);
  // Secondary card loaders (notifications, tasks, ...) that failed on the last load.
  const [failedExtras, setFailedExtras] = useState<string[]>([]);
  // Sources behind the summary (leads, deals...) that failed, and lists cut off at the page cap.
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [cappedExtras, setCappedExtras] = useState<string[]>([]);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [jobRecords, setJobs] = useState<JobItem[]>([]);
  const [dealRecords, setDeals] = useState<DealItem[]>([]);
  // Top-bar "priority" select on the dashboard filters deals by health (at-risk, delayed, on-track, completed).
  const [healthFilter, setHealthFilter] = useState<"all" | JobItem["status"]>("all");
  const jobs = useMemo(() => (healthFilter === "all" ? jobRecords : jobRecords.filter((job) => job.status === healthFilter)), [healthFilter, jobRecords]);
  const deals = useMemo(() => (healthFilter === "all" ? dealRecords : dealRecords.filter((deal) => deal.health === healthFilter)), [dealRecords, healthFilter]);
  const [siteVisits, setSiteVisits] = useState<SiteVisitItem[]>([]);
  const [pendingTasksCount, setPendingTasksCount] = useState(0);
  const [revenueSummary, setRevenueSummary] = useState({
    available: false,
    collected: 0,
    currentPeriod: 0,
    previousPeriod: 0,
  });
  const [notes, setNotes] = useState<DashNote[]>([]);
  const [tasks, setTasks] = useState<DashTask[]>([]);
  const [events, setEvents] = useState<DashEvent[]>([]);
  const [team, setTeam] = useState<Person[] | null>(null);
  const [calls, setCalls] = useState<Date[]>([]);
  const [revenuePoints, setRevenuePoints] = useState<RevenuePoint[]>([]);
  const [billing, setBilling] = useState<{ billed: number; paid: number } | null>(null);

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
      setLoadError(null);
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

        const dealListFailed = !isRoofingProductVariant && dashboardAccess.canViewProjects && allDeals === null;
        setFailedSources([
          ...(data.failedSources ?? []),
          ...(dealListFailed && !(data.failedSources ?? []).includes("deals") ? ["deals"] : []),
        ]);
        setLeads(data.leads.map(mapLead));
        setInvoices(data.invoices.map(mapInvoice));
        setJobs(data.projects.map(mapProject));
        setDeals((allDeals ?? data.projects).map(mapDeal));
        setSiteVisits(data.inspections.map(mapInspection));
        setPendingTasksCount(data.pendingTasks);
        setRevenueSummary({
          available: dashboardAccess.canViewInvoices && data.revenueAvailable,
          collected: data.revenueCollected,
          currentPeriod: data.revenueCurrentPeriod,
          previousPeriod: data.revenuePreviousPeriod,
        });
        setLastSynced(new Date());
      } catch (error) {
        if (cancelled) return;
        console.error("Error fetching dashboard data:", error);
        setLoadError((error as Error)?.message || "The dashboard summary could not be loaded.");
        setFailedSources([]);
        setLeads([]);
        setInvoices([]);
        setJobs([]);
        setDeals([]);
        setSiteVisits([]);
        setPendingTasksCount(0);
        setRevenueSummary({ available: false, collected: 0, currentPeriod: 0, previousPeriod: 0 });
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadDashboard();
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
    reloadKey,
  ]);

  // The template's cards read records the summary endpoint doesn't return:
  // notifications, tasks, calendar events, teammates, calls and invoice payments.
  useEffect(() => {
    if (!accessReady) return;
    let cancelled = false;
    const failed: string[] = [];
    const capped: string[] = [];
    const quietly = <T,>(label: string, request: () => Promise<T>, fallback: T): Promise<T> =>
      request().catch((error) => {
        console.warn(`Dashboard: failed to fetch ${label}`, error);
        failed.push(label);
        return fallback;
      });

    Promise.all([
      quietly("notifications", () => getNotifications({ limit: 20 }), []),
      dashboardAccess.canViewTasks
        ? quietly("tasks", () => pageThrough("tasks", capped, (page, limit) => getTasks({ page, limit })), [])
        : Promise.resolve([]),
      dashboardAccess.canViewCalendar ? quietly("calendar events", () => getCalendarEvents({ limit: 200 }), []) : Promise.resolve([]),
      dashboardAccess.canViewTeam || dashboardAccess.canViewTasks
        ? quietly("teammates", () => getEmployees({ isActive: true }), null)
        : Promise.resolve(null),
      dashboardAccess.canViewCalls ? quietly("calls", () => getCalls(), []) : Promise.resolve([]),
      dashboardAccess.canViewInvoices
        ? quietly("invoices", () => pageThrough("invoices", capped, (page, limit) =>
            getInvoices({ page, limit, sortBy: "issueDate", sortOrder: "desc" } as never)), [])
        : Promise.resolve([]),
    ]).then(([noteRows, taskRows, eventRows, employeeRows, callRows, invoiceRows]) => {
      if (cancelled) return;
      setFailedExtras(failed);
      setCappedExtras(capped);
      setNotes((noteRows as unknown[]).map(mapNote));
      setTasks((taskRows as unknown[]).map(mapTask));
      setEvents((eventRows as unknown[]).map(mapEvent).filter((event): event is DashEvent => Boolean(event)));
      setTeam(employeeRows ? (employeeRows as unknown[]).map(mapPerson).filter((person): person is Person => Boolean(person)) : null);
      setCalls((callRows as Array<Record<string, unknown>>)
        .map((call) => new Date(String(call.createdAt ?? "")))
        .filter((date) => !Number.isNaN(date.getTime())));

      const billable = (invoiceRows as Array<Record<string, unknown>>).filter((invoice) => !["DRAFT", "CANCELLED"].includes(String(invoice.status || "").toUpperCase()));
      setRevenuePoints(billable.flatMap((invoice) => {
        const amount = Number(invoice.amountPaid || 0);
        const date = new Date(String(invoice.paidAt || invoice.updatedAt || invoice.issueDate || ""));
        return amount > 0 && !Number.isNaN(date.getTime()) ? [{ amount, date }] : [];
      }));
      setBilling(billable.length ? {
        billed: billable.reduce((total, invoice) => total + Number(invoice.total || 0), 0),
        paid: billable.reduce((total, invoice) => total + Number(invoice.amountPaid || 0), 0),
      } : null);
    });

    return () => { cancelled = true; };
  }, [
    accessReady,
    accessRevision,
    dashboardAccess.canViewCalendar,
    dashboardAccess.canViewCalls,
    dashboardAccess.canViewInvoices,
    dashboardAccess.canViewTasks,
    dashboardAccess.canViewTeam,
    reloadKey,
  ]);

  const hotLeads = useMemo(() => (
    dashboardAccess.canViewLeads
      ? leads.filter((lead) => lead.temperature === "hot" && lead.stage !== "won" && lead.stage !== "lost")
      : []
  ), [dashboardAccess.canViewLeads, leads]);

  const pendingPayments = useMemo(() => (
    dashboardAccess.canViewInvoices
      ? invoices.filter((invoice) => invoice.status === "pending" || invoice.status === "overdue")
      : []
  ), [dashboardAccess.canViewInvoices, invoices]);

  const openPipelineLeads = useMemo(() => (
    dashboardAccess.canViewLeads
      ? leads.filter((lead) => lead.stage !== "won" && lead.stage !== "lost")
      : []
  ), [dashboardAccess.canViewLeads, leads]);

  /* ---------------- task and notification actions ---------------- */
  const employeeId = String((getStoredEmployee() as { id?: unknown } | null)?.id ?? "");

  const openTask = useCallback((task: DashTask) => navigate(`/tasks?taskId=${encodeURIComponent(task.id)}`), [navigate]);

  const toggleTask = useCallback(async (task: DashTask) => {
    if (!dashboardAccess.canUpdateTasks) {
      openTask(task);
      return;
    }
    const nextStatus = task.status === "done" ? "todo" : "done";
    const patch = (status: DashTask["status"], progress: number) =>
      setTasks((list) => list.map((item) => (item.id === task.id ? { ...item, status, progress } : item)));
    patch(nextStatus, nextStatus === "done" ? 100 : task.status === "done" ? 0 : task.progress);
    try {
      await updateTaskStatus(task.id, nextStatus === "done" ? "DONE" : "TODO");
      if (nextStatus === "done") toast({ title: "Task completed", description: task.title });
    } catch (error) {
      patch(task.status, task.progress);
      toast({ title: "Task update failed", description: (error as Error)?.message, variant: "destructive" });
    }
  }, [dashboardAccess.canUpdateTasks, openTask, toast]);

  const readNote = useCallback((note: DashNote) => {
    setNotes((list) => list.map((item) => (item.id === note.id ? { ...item, unread: false } : item)));
    markNotificationAsRead(note.id).catch((error) => console.warn("Dashboard: failed to mark notification read", error));
  }, []);

  /* Shell top bar: "Create Deal" and the priority (deal health) filter */
  useEffect(() => {
    const onCreate = () => {
      if (isRoofingProductVariant) {
        if (dashboardAccess.canViewLeads && dashboardAccess.canCreateLeads) navigate("/leads?create=1");
        else toast({ title: "Access denied", description: "You do not have permission to create leads.", variant: "destructive" });
        return;
      }
      if (dashboardAccess.canCreateProjects) navigate("/deals?create=1");
      else toast({ title: "Access denied", description: "You do not have permission to create deals.", variant: "destructive" });
    };
    const onPriority = (event: Event) => {
      const value = String((event as CustomEvent<string>).detail || "all");
      setHealthFilter(value === "at-risk" || value === "delayed" || value === "on-track" || value === "completed" ? value : "all");
    };
    window.addEventListener("zodo:dashboard-create", onCreate);
    window.addEventListener("zodo:dashboard-priority", onPriority);
    return () => {
      window.removeEventListener("zodo:dashboard-create", onCreate);
      window.removeEventListener("zodo:dashboard-priority", onPriority);
    };
  }, [dashboardAccess.canCreateLeads, dashboardAccess.canCreateProjects, dashboardAccess.canViewLeads, navigate, toast]);

  const removeNote = useCallback(async (note: DashNote) => {
    setNotes((list) => list.filter((item) => item.id !== note.id));
    try {
      await deleteNotification(note.id);
      toast({ title: "Notification deleted", description: note.title });
    } catch (error) {
      setNotes((list) => [note, ...list]);
      toast({ title: "Couldn’t delete notification", description: (error as Error)?.message, variant: "destructive" });
    }
  }, [toast]);

  // "Clear" on the card marks only the notifications it shows as read, not the whole account.
  const clearNotes = useCallback(async (shown: DashNote[]) => {
    const saved = notes;
    const ids = new Set(shown.map((note) => note.id));
    setNotes((list) => list.map((item) => (ids.has(item.id) ? { ...item, unread: false } : item)));
    try {
      await Promise.all([...ids].map((id) => markNotificationAsRead(id)));
    } catch (error) {
      setNotes(saved);
      toast({ title: "Couldn’t clear notifications", description: (error as Error)?.message, variant: "destructive" });
    }
  }, [notes, toast]);

  const openNote = useCallback((note: DashNote) => {
    if (note.unread) readNote(note);
    const link = note.link;
    if (/^https?:\/\//i.test(link)) window.open(link, "_blank", "noopener,noreferrer");
    else navigate(link || "/notifications");
  }, [navigate, readNote]);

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

  /* ---------------- pipeline figures (unchanged CRM rules) ---------------- */
  const totalPotentialRevenue = openPipelineLeads.reduce((sum, lead) => sum + lead.value, 0) + pendingPayments.reduce((sum, invoice) => sum + invoice.outstandingAmount, 0);
  const wonLeads = leads.filter((lead) => lead.stage === "won");
  const openDeals = isRoofingProductVariant
    ? openPipelineLeads
    : deals.filter((deal) => deal.stage !== "won" && deal.stage !== "lost");
  const wonDeals = isRoofingProductVariant
    ? wonLeads
    : deals.filter((deal) => deal.stage === "won");
  const openDealsValue = openDeals.reduce((sum, deal) => sum + deal.value, 0);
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
  const pipelineHealthStages = [
    { id: "lead", title: isRoofingProductVariant ? "New Lead" : "Qualification" },
    { id: "contacted", title: isRoofingProductVariant ? "Qualified" : "Demo" },
    { id: "estimate-sent", title: "Proposal" },
    { id: "negotiation", title: "Negotiation" },
    { id: "won", title: "Won" },
  ].map((stage) => {
    const matchingItems = isRoofingProductVariant
      ? leads.filter((lead) => lead.stage === stage.id)
      : deals.filter((deal) => deal.stage === stage.id);
    return {
      ...stage,
      color: DASHBOARD_STAGE_COLORS[stage.id],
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
  const leadSourceBreakdown = Object.values(leads.reduce<Record<string, { source: string; count: number; value: number }>>((acc, lead) => {
    const source = lead.source || "Direct";
    acc[source] = acc[source] || { source, count: 0, value: 0 };
    acc[source].count += 1;
    acc[source].value += lead.value;
    return acc;
  }, {})).sort((left, right) => right.count - left.count).slice(0, 6);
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

  const canViewPipeline = isRoofingProductVariant ? dashboardAccess.canViewLeads : dashboardAccess.canViewProjects;
  const canCreatePipelineItem = isRoofingProductVariant ? dashboardAccess.canCreateLeads : dashboardAccess.canCreateProjects;
  const trackedDeals = pipelineHealthStages.reduce((sum, column) => sum + column.count, 0);
  const wonTracked = pipelineHealthStages[pipelineHealthStages.length - 1]?.count || 0;

  /* Closed deals (won or lost) with the date they closed, for win rate and won-vs-lost. */
  type ClosedItem = { stage: RevenuePipelineStage; value: number; closedAt?: string | null };
  const closedItems: ClosedItem[] = (isRoofingProductVariant
    ? leads.map((lead) => ({ stage: lead.stage, value: lead.value, closedAt: lead.updatedAt }))
    : deals.map((deal) => ({ stage: deal.stage, value: deal.value, closedAt: deal.closedAt ?? null }))
  ).filter((item) => item.stage === "won" || item.stage === "lost");
  const closedDate = (item: ClosedItem) => (item.closedAt ? new Date(item.closedAt) : null);
  const wonCount = wonDeals.length;
  const lostCount = closedItems.filter((item) => item.stage === "lost").length;
  const winRate = wonCount + lostCount ? (wonCount / (wonCount + lostCount)) * 100 : 0;

  /* ---------------- template card data ---------------- */
  const now = currentTime;
  const today = startOfDay(now);
  const firstName = user?.firstName?.trim() || "there";
  const teamPeople = team ?? [];

  // A figure built from a source that failed shows "—", not a zero that looks real.
  const leadsFailed = failedSources.includes("leads");
  const pipelineFailed = isRoofingProductVariant ? leadsFailed : failedSources.includes("deals");
  const tasksFailed = failedExtras.includes("tasks");
  const leadDate = (lead: LeadItem) => (lead.createdAt ? new Date(lead.createdAt) : null);
  const live = dashboardAccess.canViewLeads
    ? (() => {
        const trail = perDay(leads, 7, now, leadDate).values;
        const count = trail[trail.length - 1];
        return leadsFailed
          ? { count: null, label: "new leads today (couldn’t load)", trail }
          : { count, label: `new lead${count === 1 ? "" : "s"} today`, trail };
      })()
    : dashboardAccess.canViewTasks
      ? (() => {
          const trail = perDay(tasks.filter((task) => task.status !== "cancelled"), 7, now, (task) => task.due).values;
          const count = trail[trail.length - 1];
          return tasksFailed
            ? { count: null, label: "tasks due today (couldn’t load)", trail }
            : { count, label: `task${count === 1 ? "" : "s"} due today`, trail };
        })()
      : null;

  const boards = [
    dashboardAccess.canViewLeads && { id: "leads", title: "Stay organized", sub: "A clear structure for your leads", art: "planner", to: "/leads" },
    dashboardAccess.canViewContacts && { id: "contacts", title: "Sync your contacts", sub: "Every contact, always in sync", art: "cards", to: "/contacts" },
    dashboardAccess.canViewMail && { id: "mail", title: "Collaborate and share", sub: "Email clients from Zodo Mail", art: "windows", to: "/mail" },
    dashboardAccess.canViewSequences && { id: "sequences", title: "Automate follow-ups", sub: "Sequences that never forget", art: "rocket", to: "/sequences" },
  ].filter(Boolean);

  const createItems = [
    !isRoofingProductVariant && dashboardAccess.canCreateProjects && { label: "New deal", icon: "briefcase", run: () => navigate("/deals?create=1") },
    dashboardAccess.canViewLeads && dashboardAccess.canCreateLeads && { label: "New lead", icon: "userPlus", run: () => navigate("/leads?create=1") },
    dashboardAccess.canViewTasks && dashboardAccess.canCreateTasks && { label: "New task", icon: "checkCircle", run: () => navigate("/tasks?create=1") },
    dashboardAccess.canViewCalendar && dashboardAccess.canCreateEvents && { label: "New event", icon: "calendar", run: () => navigate("/calendar?create=1") },
    dashboardAccess.canCreateInvoices && { label: "New invoice", icon: "receipt", run: () => navigate("/invoice/create") },
  ].filter(Boolean);

  const deltaNote = (current: number, previous: number) =>
    previous ? "Last 7 days vs previous 7" : current ? "New activity this week" : "None in the last 14 days";
  // While loading, or when the summary failed, tiles show a placeholder instead of real-looking zeros.
  const kpiPending = isLoading || Boolean(loadError);
  const pendingNote = isLoading ? "Loading…" : "Couldn’t load";
  const leadsPending = kpiPending || leadsFailed;
  const pipelinePending = kpiPending || pipelineFailed;
  const kpiTiles = [
    dashboardAccess.canViewInvoices && {
      id: "revenue",
      label: "Revenue",
      icon: "dollar",
      color: "var(--accent)",
      graph: "spark",
      value: !kpiPending && revenueSummary.available ? revenueSummary.currentPeriod : null,
      empty: kpiPending ? "—" : "Unavailable",
      fmt: (n: number) => usd(n),
      delta: !kpiPending && revenueSummary.available ? changePct(revenueSummary.currentPeriod, revenueSummary.previousPeriod) : null,
      note: kpiPending ? pendingNote : !revenueSummary.available ? "Collection data unavailable" : revenueSummary.previousPeriod ? "Net collected vs previous 7 days" : "Net collected, last 7 days",
      spark: perWeek(revenuePoints, 8, now, (point) => point.date, (point) => point.amount),
      to: "/invoice",
    },
    dashboardAccess.canViewLeads && {
      id: "leads",
      label: "New leads",
      icon: "users",
      color: "var(--green)",
      graph: "bars",
      // Value and delta use the same measure: leads created in the last 7 days.
      value: leadsPending ? null : newLeadsCurrentPeriod,
      empty: "—",
      fmt: (n: number) => Math.round(n).toLocaleString("en-US"),
      delta: leadsPending ? null : changePct(newLeadsCurrentPeriod, newLeadsPreviousPeriod),
      note: kpiPending ? pendingNote : leadsFailed ? "Leads couldn’t load" : deltaNote(newLeadsCurrentPeriod, newLeadsPreviousPeriod),
      spark: perDay(leads, 12, now, leadDate).values,
      to: "/leads",
    },
    canViewPipeline && {
      id: "won",
      label: "Deals won",
      icon: "trophy",
      color: "var(--amber)",
      graph: "spark",
      // Value and delta use the same measure: deals won in the last 7 days.
      value: pipelinePending ? null : wonDealsCurrentPeriod,
      empty: "—",
      fmt: (n: number) => Math.round(n).toLocaleString("en-US"),
      delta: pipelinePending ? null : changePct(wonDealsCurrentPeriod, wonDealsPreviousPeriod),
      note: kpiPending ? pendingNote : pipelineFailed ? `${isRoofingProductVariant ? "Leads" : "Deals"} couldn’t load` : deltaNote(wonDealsCurrentPeriod, wonDealsPreviousPeriod),
      spark: perWeek(closedItems.filter((item) => item.stage === "won"), 8, now, closedDate),
      to: "/deals",
    },
    canViewPipeline && {
      id: "rate",
      label: "Win rate",
      icon: "target",
      color: "var(--pink)",
      graph: "ring",
      value: pipelinePending ? null : winRate,
      empty: "—",
      fmt: (n: number) => `${n.toFixed(1)}%`,
      delta: null,
      note: kpiPending ? pendingNote : pipelineFailed ? `${isRoofingProductVariant ? "Leads" : "Deals"} couldn’t load` : `${wonCount} won of ${wonCount + lostCount} closed (all time)`,
      spark: [],
      to: "/deals",
    },
  ].filter(Boolean);

  const unreadNotes = notes.filter((note) => note.unread).sort((a, b) => b.time - a.time);

  const visibleTasks = tasks.filter((task) => task.status !== "cancelled");
  const assignments = visibleTasks
    .filter((task) => task.assignee)
    .sort((a, b) =>
      Number(b.assignee?.id === employeeId) - Number(a.assignee?.id === employeeId)
      || Number(a.status === "done") - Number(b.status === "done")
      || (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity))
    .slice(0, 6);
  const todayTasks = visibleTasks
    .filter((task) => task.due && sameDay(task.due, now))
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));

  const agendaEvents: DashEvent[] = [
    ...events,
    ...siteVisits
      .filter((visit) => visit.scheduledAt)
      .map((visit) => ({
        id: `visit-${visit.id}`,
        title: visit.clientName,
        start: visit.scheduledAt as Date,
        end: null,
        kind: "visit" as const,
        location: visit.address,
        link: "",
        attendees: [],
        path: visit.leadId ? `/leads/${visit.leadId}` : "/calendar",
      })),
  ];
  const nextMeeting = events
    .filter((event) => (event.kind === "meeting" || event.kind === "call") && event.start > now)
    .sort((a, b) => +a.start - +b.start)[0] ?? null;

  /* Revenue overview: payments collected, bucketed by day or month. */
  const dayLabel = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const weekSeries = perDay(revenuePoints, 7, now, (point) => point.date, (point) => point.amount);
  const monthSeries = perDay(revenuePoints, 30, now, (point) => point.date, (point) => point.amount);
  const yearSeries = perMonth(revenuePoints, 12, now, (point) => point.date, (point) => point.amount);
  const tomorrow = addDays(today, 1);
  const revenueSeries = {
    week: { labels: weekSeries.keys.map((key) => DAYS[dayLabel(key).getDay()]), revenue: weekSeries.values },
    month: { labels: monthSeries.keys.map((key) => `${dayLabel(key).getDate()} ${MONTHS[dayLabel(key).getMonth()]}`), revenue: monthSeries.values },
    year: { labels: yearSeries.labels, revenue: yearSeries.values },
  };
  const yearStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const revenueDeltas = {
    week: changePct(sumBetween(revenuePoints, addDays(today, -6), tomorrow), sumBetween(revenuePoints, addDays(today, -13), addDays(today, -6))),
    month: changePct(sumBetween(revenuePoints, addDays(today, -29), tomorrow), sumBetween(revenuePoints, addDays(today, -59), addDays(today, -29))),
    year: changePct(sumBetween(revenuePoints, yearStart, tomorrow), sumBetween(revenuePoints, new Date(yearStart.getFullYear() - 1, yearStart.getMonth(), 1), yearStart)),
  };

  const goals = [
    dashboardAccess.canViewInvoices && {
      id: "collections",
      tone: "green",
      pct: billing?.billed ? Math.round((billing.paid / billing.billed) * 100) : 0,
      eyebrow: "Collections",
      title: "Invoices paid",
      line1: billing?.billed ? `You collected ${usd(billing.paid)} of ${usd(billing.billed)}` : "No invoices billed yet",
      line2: billing?.billed ? `${usd(Math.max(0, billing.billed - billing.paid))} still outstanding` : "Nothing outstanding",
    },
    dashboardAccess.canViewTasks && (() => {
      const weekStart = startOfWeek(now);
      const weekEnd = addDays(weekStart, 7);
      const due = visibleTasks.filter((task) => task.due && task.due >= weekStart && task.due < weekEnd);
      const done = due.filter((task) => task.status === "done").length;
      return {
        id: "follow-ups",
        tone: "red",
        pct: due.length ? Math.round((done / due.length) * 100) : 0,
        eyebrow: "Follow-ups",
        title: "This week’s tasks",
        line1: due.length ? `You marked ${done} of ${due.length}` : "No follow-ups due this week",
        line2: `${due.length - done} follow-up${due.length - done === 1 ? "" : "s"} left`,
        action: "Check",
        to: "/tasks",
      };
    })(),
  ].filter(Boolean);

  const winLoss = (() => {
    const won = perMonth(closedItems.filter((item) => item.stage === "won"), 6, now, closedDate, (item) => item.value);
    const lost = perMonth(closedItems.filter((item) => item.stage === "lost"), 6, now, closedDate, (item) => item.value);
    return won.labels.map((m, i) => ({ m, won: won.values[i], lost: lost.values[i] }));
  })();

  const targets = [
    dashboardAccess.canViewCalls && {
      id: "calls",
      label: "Calls made",
      value: calls.filter((date) => inMonth(date, now)).length,
      goal: calls.filter((date) => inMonth(date, now, -1)).length,
      color: "var(--accent)",
    },
    dashboardAccess.canViewCalendar && (() => {
      const held = events.filter((event) => (event.kind === "meeting" || event.kind === "call") && event.start <= now);
      return {
        id: "meetings",
        label: "Meetings held",
        value: held.filter((event) => inMonth(event.start, now)).length,
        goal: held.filter((event) => inMonth(event.start, now, -1)).length,
        color: "var(--green)",
      };
    })(),
    canViewPipeline && {
      id: "deals",
      label: "Deals closed",
      value: closedItems.filter((item) => item.stage === "won" && inMonth(closedDate(item), now)).length,
      goal: closedItems.filter((item) => item.stage === "won" && inMonth(closedDate(item), now, -1)).length,
      color: "var(--amber)",
    },
  ].filter(Boolean);

  const highlights = [
    dashboardAccess.canViewLeads && { label: `${hotLeads.length} hot leads need attention`, sub: "Call them while they’re warm", icon: "bolt", color: "var(--red)" },
    dashboardAccess.canViewLeads && { label: `${leads.filter((lead) => lead.isStalled).length} stalled leads need follow-up`, sub: "No update for 5 days or more", icon: "clock", color: "var(--amber)" },
    dashboardAccess.canViewTasks && { label: `${pendingTasksCount} open follow-ups remain`, sub: "Tasks still to finish", icon: "checkCircle", color: "var(--accent)" },
    dashboardAccess.canViewProjects && (() => {
      // A real measure: open deals whose delivery health is at risk or delayed.
      const flagged = isRoofingProductVariant
        ? leads.filter((lead) => lead.isStalled).length
        : deals.filter((deal) => deal.stage !== "won" && deal.stage !== "lost" && (deal.health === "at-risk" || deal.health === "delayed")).length;
      return isRoofingProductVariant
        ? { label: `${openDeals.length} open leads in the pipeline`, sub: `${flagged} with no update for 5+ days`, icon: "briefcase", color: "var(--blue)" }
        : { label: `${flagged} open deal${flagged === 1 ? " is" : "s are"} at risk or delayed`, sub: "Check their next step", icon: "briefcase", color: "var(--blue)" };
    })(),
  ].filter(Boolean);

  // Every failed source once, summary sources first, for the notice above the KPI row.
  const failedNames = [...new Set([...failedSources, ...failedExtras])];

  const showHighlights = dashboardAccess.canViewAiAssistant && (dashboardAccess.canViewLeads || dashboardAccess.canViewTasks || dashboardAccess.canViewProjects);
  const go = (path: string) => navigate(path);
  const askAi = () => navigate("/ai/sales-assistant");

  return (
    <div className="pl-tpl" aria-busy={isLoading}>
      <div className="dash">
        <div className="dash-top">
          <Hero
            firstName={firstName}
            companyName={companyName}
            teamCount={team ? teamPeople.length : null}
            live={live}
            syncLabel={isLoading ? "Syncing…" : loadError ? "Last sync failed" : lastSynced ? `Synced at ${formatTimeLabel(lastSynced)}` : "Not synced yet"}
          />
          {boards.length || createItems.length ? <Boards boards={boards} createItems={createItems} onGo={go} /> : null}
        </div>

        {!hasAnyDashboardModuleAccess ? (
          <Card>
            <Empty icon="lock" title="Dashboard access limited" body="This account can open the dashboard, but sales widgets are hidden by permissions." />
          </Card>
        ) : null}

        {isLoading ? (
          <p className="dash-status" role="status">Loading your dashboard…</p>
        ) : null}

        {loadError ? (
          <Card className="dash-error" role="alert">
            <Empty
              icon="info"
              title="Couldn’t load the dashboard"
              body="The figures below are not available right now, so they are not shown as zeros. Try again in a moment."
              action={<button type="button" className="btn sm accent" onClick={() => setReloadKey((key) => key + 1)}>Retry</button>}
            />
          </Card>
        ) : !isLoading && failedNames.length ? (
          <p className="dash-status warn" role="status">
            Couldn’t load {failedNames.join(", ")}. Figures from {failedNames.length === 1 ? "it" : "them"} show “—” or may look empty.{" "}
            <button type="button" className="link-btn" onClick={() => setReloadKey((key) => key + 1)}>Retry</button>
          </p>
        ) : null}
        {!isLoading && !loadError && cappedExtras.length ? (
          <p className="dash-status" role="status">
            Based on the latest {DASHBOARD_LIST_CAP.toLocaleString("en-US")} {cappedExtras.join(" and ")}: older records aren’t counted on these cards.
          </p>
        ) : null}

        {kpiTiles.length ? <KpiRow tiles={kpiTiles} onGo={go} className={kpiTiles.length < 4 ? `n${kpiTiles.length}` : undefined} /> : null}

        <DashRow className="r-three" expected={3}>
          <NotificationsCard d={520} notes={unreadNotes} onMore={() => navigate("/notifications")} onClear={clearNotes} onRemove={removeNote} onOpenTarget={openNote} onRead={readNote} />
          {dashboardAccess.canViewTasks ? (
            <AssignmentsCard d={600} tasks={assignments} onToggle={toggleTask} onOpen={openTask} onAdd={dashboardAccess.canCreateTasks ? () => navigate("/tasks?create=1") : null} />
          ) : null}
          {dashboardAccess.canViewCalendar || dashboardAccess.canViewSiteVisits ? (
            <CalendarCard d={680} events={agendaEvents} onGo={go} onAdd={dashboardAccess.canViewCalendar && dashboardAccess.canCreateEvents ? () => navigate("/calendar?create=1") : null} />
          ) : null}
        </DashRow>

        <DashRow className="r-charts" expected={2}>
          {dashboardAccess.canViewInvoices ? <RevenueCard d={760} series={revenueSeries} deltas={revenueDeltas} /> : null}
          {dashboardAccess.canViewLeads ? (
            <LeadSourcesCard d={840} sources={leadSourceBreakdown.map((source) => ({ name: source.source, v: source.count }))} onGo={go} toast={toast} />
          ) : null}
        </DashRow>

        {canViewPipeline ? (
          <PipelineSection
            d={880}
            stages={pipelineHealthStages}
            summary={isLoading ? "Loading pipeline…" : loadError || pipelineFailed ? "Pipeline unavailable" : `${openDeals.length} open deals · ${formatMoney(isRoofingProductVariant ? totalPotentialRevenue : openDealsValue)} pipeline value`}
            health={`${wonTracked} won of ${trackedDeals} tracked deals`}
            onGo={(path: string | null) => navigate(path ?? (isRoofingProductVariant ? "/leads/pipeline" : "/deals"))}
            onAdd={canCreatePipelineItem ? () => navigate(isRoofingProductVariant ? "/leads?create=1" : "/deals?create=1") : null}
          />
        ) : null}

        <DashRow className="r-bottom" expected={3}>
          {dashboardAccess.canViewTasks ? (
            <TodayTasks
              d={900}
              tasks={todayTasks}
              team={teamPeople}
              openCount={pendingTasksCount}
              onToggle={toggleTask}
              onOpen={openTask}
              onGo={go}
              onInvite={dashboardAccess.canViewTeam ? () => navigate("/users") : undefined}
              onAdd={dashboardAccess.canCreateTasks ? () => navigate("/tasks?create=1") : null}
              toast={toast}
            />
          ) : null}
          {dashboardAccess.canViewBilling ? <PremiumCard d={960} onOpen={() => navigate("/settings/billing")} /> : null}
          {goals.length || dashboardAccess.canViewCalendar ? (
            <div className="side-stack">
              {goals.length ? <GoalCards d={1000} goals={goals} onGo={go} /> : null}
              {dashboardAccess.canViewCalendar ? <MeetingCard d={1120} event={nextMeeting} onGo={go} /> : null}
              {dashboardAccess.canViewAiAssistant ? <UpcomingMeetingsCard d={1140} allowed /> : null}
            </div>
          ) : null}
        </DashRow>

        <DashRow className="r-insights" expected={3}>
          {canViewPipeline ? <WinLossCard d={1180} data={winLoss} /> : null}
          {targets.length ? <TargetsCard d={1240} goals={targets} /> : null}
          {canViewPipeline ? <WinRateCard d={1300} won={wonCount} lost={lostCount} open={openDeals.length} /> : null}
        </DashRow>

        <DashRow className="r-bottom" expected={3}>
          {canViewPipeline ? <RecentDealsCard d={1340} deals={recentRevenueRecords.slice(0, 5)} onGo={go} /> : null}
          {dashboardAccess.canViewAiAssistant ? <AssistantCard d={1380} onOpen={askAi} /> : null}
          {dashboardAccess.canViewInvoices || (showHighlights && highlights.length) ? (
            <div className="side-stack">
              {dashboardAccess.canViewInvoices ? (
                <CollectionsCard d={1420} available={revenueSummary.available} previous={revenueSummary.previousPeriod} current={revenueSummary.currentPeriod} />
              ) : null}
              {showHighlights && highlights.length ? <HighlightsCard d={1460} items={highlights} onAsk={askAi} /> : null}
            </div>
          ) : null}
        </DashRow>
      </div>
    </div>
  );
};

export default Index;
