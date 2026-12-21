import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { pageWindow } from "@/components/planora/utils";
import Icon from "@/components/planora/tpl/Icon";
import { MiniBars, Sparkline } from "@/components/planora/tpl/Charts";
import {
  Avatar,
  Card,
  Checkbox,
  Chip,
  CountUp,
  Drawer,
  Empty,
  Field,
  Logo,
  Menu,
  Modal,
  PageHead,
  Popover,
  Progress,
  Ring,
  SearchInput,
  Segmented,
  Select as TplSelect,
} from "@/components/planora/tpl/ui";
import { DAY, ago, compact, cx, dateLong, dateShort, hueOf, startOfDay, sum, until } from "@/components/planora/tpl/format";
import { downloadCsv } from "@/components/planora/tpl/files";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { getAllClients, getClientById } from "@/features/clients/services/clients-service";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { getQuotes } from "@/features/quotes/services/quotes-service";
import { getLeads } from "@/features/leads/services/leads-service";
import {
  createDeal,
  createProjectTask,
  deleteProjectById,
  getDealById,
  getSalesReps,
  markDealLost,
  markDealWon,
  moveDealStage,
  updateDeal,
  type ProjectEntity,
  type ProjectUserOption,
} from "@/features/projects/services/projects-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import api from "@/lib/axios";
import { isValidEmailAddress } from "@contracts/contact";
import { buildLinkedDealDraft, type LinkedDealContact } from "./deal-create-context";
import { loadAllDeals } from "./deal-list";
import { getDealMeetings } from "./deal-meetings";
import "./Deals.css";

/*
 * Deals — a same-to-same copy of the Planora template Deals page
 * (template-reference/src/pages/Deals.jsx + modals/Drawers.jsx DealDrawer),
 * fed with CRM deals. Template markup and class names are kept verbatim;
 * CRM-only features (group view, extra filters, linked records, quick actions)
 * sit in template parts: a Segmented option, a filter Popover, drawer sections.
 */

// Stage colours follow the Planora pipeline: cool to warm as a deal advances.
const DEAL_STATUSES = [
  { name: "Qualification", type: "Open", probability: 25, color: "var(--pl-blue)", tone: "blue" },
  { name: "Demo Scheduled", type: "Open", probability: 40, color: "var(--pl-teal)", tone: "teal" },
  { name: "Demo Completed", type: "Open", probability: 45, color: "var(--pl-accent)", tone: "accent" },
  { name: "Proposal Sent", type: "Open", probability: 50, color: "var(--pl-pink)", tone: "pink" },
  { name: "Negotiation", type: "Open", probability: 60, color: "var(--pl-amber)", tone: "amber" },
  { name: "Won", type: "Won", probability: 100, color: "var(--pl-green)", tone: "green" },
  { name: "Lost", type: "Lost", probability: 0, color: "var(--pl-muted)", tone: "muted" },
];
const OPEN_STAGES = DEAL_STATUSES.filter((stage) => stage.type === "Open");
/** The drawer stepper: every open stage, then Won (Lost is the link under it). */
const PIPELINE = [...OPEN_STAGES.map((stage) => stage.name), "Won"];
const LIST_PAGE_SIZE = 25;

const EMPLOYEE_OPTIONS = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"];

const VIEWS = [
  { value: "pipeline", label: "Board", icon: "board" },
  { value: "list", label: "List", icon: "list" },
  { value: "group", label: "Group by stage", icon: "layers" },
];
type SortKey = { by: "at" | "close" | "value" | "name" | "stage"; dir: "asc" | "desc"; label?: string };
const PRESETS: Record<string, SortKey> = {
  recent: { by: "at", dir: "desc", label: "Last activity" },
  close: { by: "close", dir: "asc", label: "Closing soonest" },
  high: { by: "value", dir: "desc", label: "Highest value" },
  low: { by: "value", dir: "asc", label: "Lowest value" },
};
const STATE_ITEMS = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
];

type DealFormState = {
  id?: string;
  organization: string;
  nextStep: string;
  dealStatus: string;
  dealOwnerId: string;
  probability: string;
  expectedDealValue: string;
  dealValue: string;
  expectedClosureDate: string;
  closedDate: string;
  clientId: string;
  leadId: string;
  sourceId: string;
  leadName: string;
  organizationName: string;
  website: string;
  noOfEmployees: string;
  jobTitle: string;
  territory: string;
  currency: string;
  exchangeRate: string;
  annualRevenue: string;
  salutation: string;
  firstName: string;
  lastName: string;
  email: string;
  mobileNo: string;
  phone: string;
  gender: string;
  contactId: string;
  total: string;
  netTotal: string;
  lostReason: string;
  lostNotes: string;
  description: string;
};

type PipelineFilters = {
  owner: string;
  stage: string;
  source: string;
  closeFrom: string;
  closeTo: string;
  minValue: string;
  maxValue: string;
  state: string;
};

type DealActionPermissions = {
  updateDeal: boolean;
  viewMeetings: boolean;
  viewEmails: boolean;
  viewInvoices: boolean;
  viewSubscriptions: boolean;
  sendEmail: boolean;
  logCall: boolean;
  createProposal: boolean;
  viewProposal: boolean;
  createContract: boolean;
  createInvoice: boolean;
  uploadDocument: boolean;
  startSequence: boolean;
  viewSalesAssistant: boolean;
  viewDealInsights: boolean;
  viewEmailGenerator: boolean;
};

const emptyDealForm: DealFormState = {
  organization: "",
  nextStep: "",
  dealStatus: "Qualification",
  dealOwnerId: "",
  probability: "25",
  expectedDealValue: "",
  dealValue: "",
  expectedClosureDate: "",
  closedDate: "",
  clientId: "",
  leadId: "",
  sourceId: "",
  leadName: "",
  organizationName: "",
  website: "",
  noOfEmployees: "",
  jobTitle: "",
  territory: "",
  currency: "CAD",
  exchangeRate: "1",
  annualRevenue: "",
  salutation: "",
  firstName: "",
  lastName: "",
  email: "",
  mobileNo: "",
  phone: "",
  gender: "",
  contactId: "",
  total: "",
  netTotal: "",
  lostReason: "",
  lostNotes: "",
  description: "",
};

const defaultFilters: PipelineFilters = {
  owner: "all",
  stage: "all",
  source: "all",
  closeFrom: "",
  closeTo: "",
  minValue: "",
  maxValue: "",
  state: "all",
};

const toNumber = (value: unknown) => {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
};

const money = (value: unknown, currency = "CAD") =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency, maximumFractionDigits: 0 }).format(toNumber(value));

const dateLabel = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
};

/** Timestamp of an ISO date, or NaN. */
const ts = (value?: string | null) => (value ? Date.parse(String(value)) : NaN);

const normalizeStage = (stage?: string | null) => {
  const value = String(stage || "Qualification").trim();
  return DEAL_STATUSES.some((item) => item.name === value) ? value : "Qualification";
};

const statusMeta = (status?: string | null) => DEAL_STATUSES.find((item) => item.name === normalizeStage(status)) || DEAL_STATUSES[0];
const ownerId = (deal: ProjectEntity) => String(deal.dealOwnerId || deal.salesRepId || deal.projectManagerId || "");
const accountName = (deal: ProjectEntity) => deal.client?.clientName || deal.organizationName || deal.organization || deal.name || "Account";
const contactName = (deal: ProjectEntity) =>
  String((deal.contacts as any[])?.find((item) => item.isPrimary)?.contact?.contactName || [deal.firstName, deal.lastName].filter(Boolean).join(" ") || deal.leadName || "No contact");
const dealValue = (deal: ProjectEntity) => toNumber(deal.dealValue ?? deal.contractValue ?? deal.expectedDealValue ?? deal.budget ?? deal.total);
const dealTitle = (deal: ProjectEntity) => String(deal.name || deal.organizationName || "Deal");
const closeOf = (deal: ProjectEntity) => (deal.expectedClosureDate || deal.estimatedEndDate || null) as string | null;
const closedAtOf = (deal: ProjectEntity) => ts((deal.closedDate || deal.actualEndDate || (deal as any).updatedAt) as string);
const activityAtOf = (deal: ProjectEntity) => ts(((deal as any).updatedAt || (deal as any).createdAt) as string);
const probabilityOf = (deal: ProjectEntity) => toNumber(deal.probability ?? statusMeta(deal.dealStatus).probability);
const isOpenDeal = (deal: ProjectEntity) => statusMeta(deal.dealStatus).type === "Open";
const currencyOf = (deal: ProjectEntity) => String(deal.currency || "CAD");
/** Template letter-mark for an account: colour from a stable hue of its name. */
const logoOf = (name: string) => ({ name, color: `hsl(${hueOf(name)} 62% 58%)` });

function readDealForm(deal: ProjectEntity): DealFormState {
  return {
    ...emptyDealForm,
    id: deal.id,
    organization: String(deal.name || deal.organization || deal.organizationName || ""),
    nextStep: String(deal.nextStep || ""),
    dealStatus: normalizeStage(deal.dealStatus),
    dealOwnerId: ownerId(deal),
    probability: String(deal.probability ?? statusMeta(deal.dealStatus).probability),
    expectedDealValue: String(deal.expectedDealValue ?? deal.budget ?? ""),
    dealValue: String(deal.dealValue ?? deal.contractValue ?? ""),
    expectedClosureDate: String(deal.expectedClosureDate || deal.estimatedEndDate || "").slice(0, 10),
    closedDate: String(deal.closedDate || deal.actualEndDate || "").slice(0, 10),
    clientId: String(deal.clientId || deal.client?.id || ""),
    leadId: String(deal.leadId || deal.lead?.id || ""),
    sourceId: String(deal.sourceId || ""),
    leadName: String(deal.leadName || [deal.lead?.firstName, deal.lead?.lastName].filter(Boolean).join(" ") || ""),
    organizationName: String(deal.organizationName || deal.organization || deal.name || ""),
    website: String(deal.website || ""),
    noOfEmployees: String(deal.noOfEmployees || ""),
    jobTitle: String(deal.jobTitle || ""),
    territory: String(deal.territory || ""),
    currency: String(deal.currency || "CAD"),
    exchangeRate: String(deal.exchangeRate ?? "1"),
    annualRevenue: String(deal.annualRevenue ?? ""),
    salutation: String(deal.salutation || ""),
    firstName: String(deal.firstName || ""),
    lastName: String(deal.lastName || ""),
    email: String(deal.email || ""),
    mobileNo: String(deal.mobileNo || ""),
    phone: String(deal.phone || ""),
    gender: String(deal.gender || ""),
    contactId: String(deal.contactId || (deal.contacts as any[])?.find((item) => item.isPrimary)?.contactId || (deal.contacts as any[])?.[0]?.contactId || ""),
    total: String(deal.total ?? ""),
    netTotal: String(deal.netTotal ?? ""),
    lostReason: String(deal.lostReason || ""),
    lostNotes: String(deal.lostNotes || ""),
    description: String(deal.description || ""),
  };
}

function buildDealPayload(form: DealFormState) {
  const stage = statusMeta(form.dealStatus);
  return {
    name: form.organization || form.organizationName || "Untitled Deal",
    description: form.description || null,
    clientId: form.clientId || null,
    leadId: form.leadId || null,
    salesRepId: form.dealOwnerId || null,
    projectManagerId: form.dealOwnerId || null,
    status: form.dealStatus === "Won" ? "COMPLETED" : form.dealStatus === "Lost" ? "CANCELLED" : "ACTIVE",
    priority: form.dealStatus === "Negotiation" ? "HIGH" : "NORMAL",
    currency: form.currency || "CAD",
    organization: form.organization || form.organizationName || null,
    organizationName: form.organizationName || form.organization || null,
    nextStep: form.nextStep || null,
    dealStatus: form.dealStatus,
    dealOwnerId: form.dealOwnerId || null,
    probability: Number(form.probability || stage.probability),
    expectedDealValue: form.expectedDealValue ? Number(form.expectedDealValue) : null,
    dealValue: form.dealValue ? Number(form.dealValue) : null,
    contractValue: form.dealValue ? Number(form.dealValue) : null,
    budget: form.expectedDealValue ? Number(form.expectedDealValue) : null,
    expectedClosureDate: form.expectedClosureDate || null,
    estimatedEndDate: form.expectedClosureDate || null,
    closedDate: form.closedDate || null,
    sourceId: form.sourceId || null,
    leadName: form.leadName || null,
    website: form.website || null,
    noOfEmployees: form.noOfEmployees || null,
    jobTitle: form.jobTitle || null,
    territory: form.territory || null,
    exchangeRate: Number(form.exchangeRate || 1),
    annualRevenue: form.annualRevenue ? Number(form.annualRevenue) : null,
    salutation: form.salutation || null,
    firstName: form.firstName || null,
    lastName: form.lastName || null,
    email: form.email || null,
    mobileNo: form.mobileNo || form.phone || null,
    phone: form.phone || form.mobileNo || null,
    gender: form.gender || null,
    contactId: form.contactId || null,
    total: form.total ? Number(form.total) : form.dealValue ? Number(form.dealValue) : null,
    netTotal: form.netTotal ? Number(form.netTotal) : form.dealValue ? Number(form.dealValue) : null,
    lostReason: form.lostReason || null,
    lostNotes: form.lostNotes || null,
  } as any;
}

function linkedCount(deal: ProjectEntity, key: string) {
  const value = (deal as any)[key];
  if (Array.isArray(value)) return value.length;
  return deal._count?.[key] || 0;
}

const isOverdue = (deal: ProjectEntity) => {
  const close = closeOf(deal);
  if (!close || !isOpenDeal(deal)) return false;
  const date = new Date(close);
  return !Number.isNaN(date.getTime()) && date.getTime() < new Date().setHours(0, 0, 0, 0);
};

/** Keeps the last value mounted for the exit animation after it is cleared. */
function usePresence<T>(value: T | null, ms = 300): [T | null, boolean] {
  const [shown, setShown] = useState<T | null>(value);
  useEffect(() => {
    if (value) {
      setShown(value);
      return undefined;
    }
    const timer = window.setTimeout(() => setShown(null), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return [value ?? shown, Boolean(value)];
}

/** Money per month over the last `count` months (oldest first), from real deal dates. */
function monthlySeries(deals: ProjectEntity[], at: (deal: ProjectEntity) => number, value: (deal: ProjectEntity) => number, count = 12) {
  const now = new Date();
  const out = Array.from({ length: count }, () => 0);
  deals.forEach((deal) => {
    const time = at(deal);
    if (!Number.isFinite(time)) return;
    const date = new Date(time);
    const back = (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth();
    if (back >= 0 && back < count) out[count - 1 - back] += value(deal);
  });
  return out;
}
/** A graph is drawn only when at least two months carry real data. */
const hasTrend = (values: number[]) => values.filter((value) => value > 0).length >= 2;

/** Template-style inline notice (errors, permission and link problems). */
function Banner({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="dl-notice" role="alert">
      <Icon name="info" size={17} />
      <span>{children}</span>
      {action}
    </div>
  );
}

export function DealModal({
  open,
  onOpenChange,
  initialDeal,
  owners,
  clients,
  leads,
  sources,
  clientsLoading,
  clientsError,
  onRetryClients,
  canCreate,
  canUpdate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialDeal: ProjectEntity | null;
  owners: ProjectUserOption[];
  clients: Array<{ id: string; name: string }>;
  leads: Array<{ id: string; name: string; email?: string; phone?: string; organization?: string }>;
  sources: Array<{ id: string; name: string }>;
  clientsLoading?: boolean;
  clientsError?: boolean;
  onRetryClients?: () => void;
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState<DealFormState>(emptyDealForm);
  const [tab, setTab] = useState("organization");
  const [errors, setErrors] = useState<Partial<Record<"clientId" | "email" | "dealValue" | "lostReason", string>>>({});
  const canSave = form.id ? canUpdate : canCreate;
  /* The form as filled when the dialog opened; closing with changes asks first (UX-060). */
  const formBaselineRef = useRef<string | null>(null);

  useEffect(() => {
    const next = initialDeal ? readDealForm(initialDeal) : emptyDealForm;
    setForm(next);
    formBaselineRef.current = JSON.stringify(next);
    setTab("organization");
    setErrors({});
  }, [initialDeal, open]);

  // On a validation error: open the tab that holds the field, mark the field, and explain why
  // inline. No toast here: on phones it covered the Save Deal button (UX-036).
  const fail = (field: keyof typeof errors, fieldTab: string, description: string) => {
    setErrors({ [field]: description });
    setTab(fieldTab);
    return false;
  };

  const validate = () => {
    if (!form.clientId) {
      return fail("clientId", "organization", "Every deal must belong to an Account.");
    }
    if (!form.contactId && !isValidEmailAddress(form.email.trim())) {
      return fail("email", "contacts", "Enter a valid email to link or create a Contact for this deal.");
    }
    if (form.dealStatus === "Won" && !toNumber(form.dealValue || form.total || form.expectedDealValue)) {
      return fail("dealValue", "value", "Won deals must have a value.");
    }
    if (form.dealStatus === "Lost" && !form.lostReason.trim()) {
      return fail("lostReason", "lost", "Add the reason before marking this deal Lost.");
    }
    setErrors({});
    return true;
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!canSave) throw new Error("You do not have permission to save this deal.");
      if (!validate()) return null;
      const payload = buildDealPayload(form);
      return form.id ? updateDeal(form.id, payload) : createDeal(payload);
    },
    onSuccess: (deal) => {
      if (!deal) return;
      queryClient.invalidateQueries({ queryKey: ["deals"] });
      queryClient.invalidateQueries({ queryKey: ["deal-detail"] });
      onOpenChange(false);
      toast({ title: "Deal saved" });
    },
    onError: (error: any) => {
      toast({ title: "Deal save failed", description: error?.response?.data?.message || error?.message, variant: "destructive" });
    },
  });

  const set = (key: keyof DealFormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key in errors) setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const fieldError = (key: keyof typeof errors) =>
    errors[key] ? <p id={`deal-${key}-error`} role="alert" className="text-xs text-destructive">{errors[key]}</p> : null;

  const selectLead = (id: string) => {
    const lead = leads.find((item) => item.id === id);
    setForm((current) => ({
      ...current,
      leadId: id,
      leadName: lead?.name || current.leadName,
      organization: lead?.organization || current.organization,
      organizationName: lead?.organization || current.organizationName,
      email: lead?.email || current.email,
      mobileNo: lead?.phone || current.mobileNo,
      phone: lead?.phone || current.phone,
    }));
  };

  /* Escape, an outside click, the X and Cancel all come through here. Saving closes directly. */
  const requestClose = async () => {
    if (saveMutation.isPending) return;
    const dirty = formBaselineRef.current !== null && formBaselineRef.current !== JSON.stringify(form);
    if (dirty) {
      const discard = await confirmDialog(
        form.id ? "Close without saving? Your changes to this deal will be lost." : "Close without saving? The details you entered for this deal will be lost.",
        { title: "Discard unsaved changes?", confirmLabel: "Discard changes", cancelLabel: "Keep editing" },
      );
      if (!discard) return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) onOpenChange(true); else void requestClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto overflow-x-hidden sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{form.id ? "Edit Deal" : "Create Deal"}</DialogTitle>
          <DialogDescription>Capture the account, contact, value, stage, owner, and next action for this sales opportunity.</DialogDescription>
        </DialogHeader>

        {/* min-w-0 lets the tab strip scroll inside the dialog on phones instead of widening it. */}
        <Tabs value={tab} onValueChange={setTab} className="mt-2 min-w-0">
          <TabsList className="flex w-full min-w-0 max-w-full justify-start overflow-x-auto sm:grid sm:grid-cols-5">
            <TabsTrigger className="shrink-0" value="organization">Account</TabsTrigger>
            <TabsTrigger className="shrink-0" value="contacts">Contacts</TabsTrigger>
            <TabsTrigger className="shrink-0" value="lead">Lead</TabsTrigger>
            <TabsTrigger className="shrink-0" value="value">Value</TabsTrigger>
            <TabsTrigger className="shrink-0" value="lost">Lost Details</TabsTrigger>
          </TabsList>

          <TabsContent value="organization" className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="deal-deal-name">Deal Name <span className="text-xs font-normal text-muted-foreground">(defaults to the account name)</span></Label>
                <Input id="deal-deal-name" value={form.organization} onChange={(event) => set("organization", event.target.value)} placeholder="Account expansion, new subscription..." />
              </div>
              <div className="space-y-2">
                <Label htmlFor="deal-stage">Stage</Label>
                <Select
                  value={form.dealStatus}
                  onValueChange={(value) => {
                    const meta = statusMeta(value);
                    setForm((current) => ({ ...current, dealStatus: value, probability: String(meta.probability) }));
                  }}
                >
                  <SelectTrigger id="deal-stage"><SelectValue /></SelectTrigger>
                  <SelectContent>{DEAL_STATUSES.map((status) => <SelectItem key={status.name} value={status.name}>{status.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="deal-account">Account *</Label>
                <Select value={form.clientId || "none"} onValueChange={(value) => setForm((current) => {
                  const clientId = value === "none" ? "" : value;
                  if (clientId) setErrors((errs) => ({ ...errs, clientId: undefined }));
                  return current.clientId === clientId ? current : {
                    ...current,
                    clientId,
                    organizationName: clients.find((client) => client.id === clientId)?.name || "",
                    contactId: "",
                    firstName: "",
                    lastName: "",
                    email: "",
                    phone: "",
                    mobileNo: "",
                  };
                })}>
                  <SelectTrigger id="deal-account" aria-invalid={errors.clientId ? true : undefined} className={errors.clientId ? "border-destructive" : undefined}><SelectValue placeholder="Select account" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Select account</SelectItem>
                    {clients.map((client) => <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {fieldError("clientId")}
                {clientsLoading && !clients.length ? <p className="text-xs text-muted-foreground">Loading accounts...</p> : null}
                {clientsError ? <div role="alert" className="flex items-center gap-2 text-xs text-destructive">Accounts could not be loaded.<Button size="sm" variant="outline" onClick={onRetryClients}>Retry</Button></div> : null}
              </div>
              <div className="space-y-2"><Label htmlFor="deal-account-name">Account Name</Label><Input id="deal-account-name" value={form.organizationName} onChange={(event) => set("organizationName", event.target.value)} /></div>
              <div className="space-y-2">
                <Label htmlFor="deal-owner">Owner</Label>
                <Select value={form.dealOwnerId || "unassigned"} onValueChange={(value) => set("dealOwnerId", value === "unassigned" ? "" : value)}>
                  <SelectTrigger id="deal-owner"><SelectValue placeholder="Select owner" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {owners.map((owner) => <SelectItem key={owner.id} value={String(owner.id)}>{owner.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="deal-next-step">Next Step</Label><Input id="deal-next-step" value={form.nextStep} onChange={(event) => set("nextStep", event.target.value)} placeholder="Schedule demo, send proposal..." /></div>
              <div className="space-y-2"><Label htmlFor="deal-probability">Probability</Label><Input id="deal-probability" type="number" min="0" max="100" value={form.probability} onChange={(event) => set("probability", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-expected-close-date">Expected Close Date</Label><Input id="deal-expected-close-date" type="date" value={form.expectedClosureDate} onChange={(event) => set("expectedClosureDate", event.target.value)} /></div>
            </div>
          </TabsContent>

          <TabsContent value="contacts" className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="deal-first-name">First Name</Label><Input id="deal-first-name" value={form.firstName} onChange={(event) => set("firstName", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-last-name">Last Name</Label><Input id="deal-last-name" value={form.lastName} onChange={(event) => set("lastName", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-email">Email</Label><Input id="deal-email" aria-invalid={errors.email ? true : undefined} aria-describedby={errors.email ? "deal-email-error" : undefined} className={errors.email ? "border-destructive" : undefined} type="email" value={form.email} onChange={(event) => set("email", event.target.value)} />{fieldError("email")}</div>
              <div className="space-y-2"><Label htmlFor="deal-phone">Phone</Label><Input id="deal-phone" value={form.phone} onChange={(event) => set("phone", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-mobile-no">Mobile No.</Label><Input id="deal-mobile-no" value={form.mobileNo} onChange={(event) => set("mobileNo", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-role-title">Role / Title</Label><Input id="deal-role-title" value={form.jobTitle} onChange={(event) => set("jobTitle", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-salutation">Salutation</Label><Input id="deal-salutation" value={form.salutation} onChange={(event) => set("salutation", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-gender">Gender</Label><Input id="deal-gender" value={form.gender} onChange={(event) => set("gender", event.target.value)} /></div>
            </div>
          </TabsContent>

          <TabsContent value="lead" className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="deal-lead">Lead</Label>
                <Select value={form.leadId || "none"} onValueChange={(value) => value === "none" ? set("leadId", "") : selectLead(value)}>
                  <SelectTrigger id="deal-lead"><SelectValue placeholder="Select lead" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No lead</SelectItem>
                    {leads.map((lead) => <SelectItem key={lead.id} value={lead.id}>{lead.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="deal-lead-name">Lead Name</Label><Input id="deal-lead-name" value={form.leadName} onChange={(event) => set("leadName", event.target.value)} /></div>
              <div className="space-y-2">
                <Label htmlFor="deal-source">Source</Label>
                <Select value={form.sourceId || "none"} onValueChange={(value) => set("sourceId", value === "none" ? "" : value)}>
                  <SelectTrigger id="deal-source"><SelectValue placeholder="Select source" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No source</SelectItem>
                    {sources.map((source) => <SelectItem key={source.id} value={source.id}>{source.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="deal-website">Website</Label><Input id="deal-website" value={form.website} onChange={(event) => set("website", event.target.value)} /></div>
              <div className="space-y-2">
                <Label htmlFor="deal-company-size">Company Size</Label>
                <Select value={form.noOfEmployees || "none"} onValueChange={(value) => set("noOfEmployees", value === "none" ? "" : value)}>
                  <SelectTrigger id="deal-company-size"><SelectValue placeholder="Select size" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not set</SelectItem>
                    {EMPLOYEE_OPTIONS.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2"><Label htmlFor="deal-territory">Territory</Label><Input id="deal-territory" value={form.territory} onChange={(event) => set("territory", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-annual-revenue">Annual Revenue</Label><Input id="deal-annual-revenue" type="number" min="0" value={form.annualRevenue} onChange={(event) => set("annualRevenue", event.target.value)} /></div>
            </div>
          </TabsContent>

          <TabsContent value="value" className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="deal-expected-deal-value">Expected Deal Value</Label><Input id="deal-expected-deal-value" type="number" min="0" value={form.expectedDealValue} onChange={(event) => set("expectedDealValue", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-deal-value">Deal Value</Label><Input id="deal-deal-value" aria-invalid={errors.dealValue ? true : undefined} aria-describedby={errors.dealValue ? "deal-dealValue-error" : undefined} className={errors.dealValue ? "border-destructive" : undefined} type="number" min="0" value={form.dealValue} onChange={(event) => set("dealValue", event.target.value)} />{fieldError("dealValue")}</div>
              <div className="space-y-2"><Label htmlFor="deal-currency">Currency</Label><Input id="deal-currency" value={form.currency} onChange={(event) => set("currency", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-exchange-rate">Exchange Rate</Label><Input id="deal-exchange-rate" type="number" min="0" value={form.exchangeRate} onChange={(event) => set("exchangeRate", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-total">Total</Label><Input id="deal-total" type="number" min="0" value={form.total} onChange={(event) => set("total", event.target.value)} /></div>
              <div className="space-y-2"><Label htmlFor="deal-net-total">Net Total</Label><Input id="deal-net-total" type="number" min="0" value={form.netTotal} onChange={(event) => set("netTotal", event.target.value)} /></div>
            </div>
            <Textarea value={form.description} onChange={(event) => set("description", event.target.value)} placeholder="Package, seats, requirements, or notes" rows={4} />
          </TabsContent>

          <TabsContent value="lost" className="mt-5 space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="deal-lost-reason">Lost Reason</Label><Input id="deal-lost-reason" aria-invalid={errors.lostReason ? true : undefined} aria-describedby={errors.lostReason ? "deal-lostReason-error" : undefined} className={errors.lostReason ? "border-destructive" : undefined} value={form.lostReason} onChange={(event) => set("lostReason", event.target.value)} placeholder="Price, timing, no fit..." />{fieldError("lostReason")}</div>
              <div className="space-y-2"><Label htmlFor="deal-closed-date">Closed Date</Label><Input id="deal-closed-date" type="date" value={form.closedDate} onChange={(event) => set("closedDate", event.target.value)} /></div>
            </div>
            <Textarea value={form.lostNotes} onChange={(event) => set("lostNotes", event.target.value)} placeholder="Lost notes" rows={4} />
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => void requestClose()}>Cancel</Button>
          {canSave ? (
            <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving..." : "Save Deal"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============================================================
   Deal drawer — template DealDrawer: value, stage stepper,
   quick actions, details grid, then the CRM's linked records.
   ============================================================ */
export function DealDetailDialog({
  deal,
  open,
  onOpenChange,
  onEdit,
  onStageAction,
  onCreateTask,
  onDelete,
  ownerName,
  sourceName,
  permissions,
}: {
  deal: ProjectEntity | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (deal: ProjectEntity) => void;
  onStageAction: (deal: ProjectEntity, stage: string) => void;
  onCreateTask: (deal: ProjectEntity) => void;
  onDelete?: (deal: ProjectEntity) => void;
  ownerName?: (deal: ProjectEntity) => string;
  sourceName?: (id: string) => string;
  permissions: DealActionPermissions;
}) {
  const detailQuery = useQuery({
    queryKey: ["deal-detail", deal?.id],
    queryFn: () => getDealById(deal!.id),
    enabled: open && Boolean(deal?.id),
  });
  const meetingsQuery = useQuery({
    queryKey: ["deal-meetings", deal?.id],
    queryFn: () => getDealMeetings(deal!.id),
    enabled: open && Boolean(deal?.id) && permissions.viewMeetings,
  });
  const proposalsQuery = useQuery({
    queryKey: ["deal-proposals", deal?.id],
    queryFn: () => getQuotes({ dealId: deal!.id, limit: 100 }),
    enabled: open && Boolean(deal?.id) && permissions.viewProposal,
  });
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  const current = detailQuery.data || deal;
  if (!current) return null;
  if (detailQuery.isPending || detailQuery.isError) {
    return (
      <Drawer
        open={open}
        onClose={close}
        title="Deal details"
        width={480}
        head={
          <div className="dr-head">
            <Logo item={logoOf(accountName(current))} size={48} />
            <div>
              <small>Deal</small>
              <h3>{dealTitle(current)}</h3>
            </div>
          </div>
        }
      >
        <Empty
          icon={detailQuery.isError ? "info" : "clock"}
          title={detailQuery.isPending ? "Loading the latest deal details..." : "Deal details could not be loaded. Related records are unavailable."}
          action={detailQuery.isError ? (
            <button type="button" className="btn outline sm" onClick={() => void detailQuery.refetch()}>
              <Icon name="refresh" size={15} /> Retry
            </button>
          ) : undefined}
        />
      </Drawer>
    );
  }

  const stage = statusMeta(current.dealStatus);
  const k = PIPELINE.indexOf(stage.name);
  const contacts = ((current.contacts as any[]) || []).map((item) => item.contact || item);
  const tasks = Array.from(new Map(
    [...(((current as any).tasks || []) as any[]), ...(((current as any).projectTasks || []) as any[])]
      .map((task) => [task.id, task]),
  ).values());
  const emails = ((current as any).emails || []) as any[];
  const invoices = ((current as any).invoices || []) as any[];
  const subscriptions = ((current as any).customerSubscriptions || []) as any[];
  const meetings = meetingsQuery.data || [];
  const close_ = closeOf(current);
  const closeTime = ts(close_);
  const lastActivity = activityAtOf(current);
  const owner = ownerName?.(current) || "Unassigned";
  const source = current.sourceId ? sourceName?.(String(current.sourceId)) || "Linked source" : "No source";
  const go = (path: string) => window.location.assign(path);
  const quickActions = [
    permissions.viewSalesAssistant ? { label: "Ask AI", icon: "sparkle", run: () => go(`/ai/sales-assistant?dealId=${current.id}`) } : null,
    permissions.viewDealInsights ? { label: "AI Insight", icon: "target", run: () => go(`/ai/deal-insights?dealId=${current.id}`) } : null,
    permissions.viewEmailGenerator ? { label: "Generate Email", icon: "mail", run: () => go(`/ai/email-generator?dealId=${current.id}`) } : null,
    permissions.updateDeal ? { label: "Move to Demo Scheduled", icon: "calendar", run: () => onStageAction(current, "Demo Scheduled") } : null,
    permissions.createProposal ? { label: "Create Proposal", icon: "file", run: () => go(`/proposals?dealId=${current.id}&create=1`) } : null,
    permissions.createContract ? { label: "Create Contract", icon: "file", run: () => go(`/contracts/new?dealId=${encodeURIComponent(current.id)}`) } : null,
    permissions.createInvoice ? { label: "Create Invoice", icon: "receipt", run: () => go(`/invoice/create?dealId=${current.id}`) } : null,
    permissions.uploadDocument ? { label: "Upload Document", icon: "upload", run: () => go(`/documents?linkedEntityType=Deal&linkedEntityId=${current.id}&upload=1`) } : null,
    permissions.updateDeal ? { label: "Add Note", icon: "note", run: () => go(`/notes?dealId=${current.id}&create=1`) } : null,
    permissions.startSequence ? { label: "Start Sequence", icon: "workflow", run: () => go(`/sequences?targetType=Deal&targetId=${current.id}`) } : null,
  ].filter(Boolean) as Array<{ label: string; icon: string; run: () => void }>;

  const footer = onDelete || (permissions.updateDeal && stage.name !== "Won") ? (
    <>
      {onDelete ? (
        <button type="button" className="btn soft" onClick={() => onDelete(current)}>
          <Icon name="trash" size={17} /> Delete
        </button>
      ) : null}
      {permissions.updateDeal && stage.name !== "Won" ? (
        <button type="button" className="btn accent" onClick={() => onStageAction(current, "Won")}>
          <Icon name="trophy" size={17} /> Mark as won
        </button>
      ) : null}
    </>
  ) : undefined;

  return (
    <Drawer
      open={open}
      onClose={close}
      title={dealTitle(current)}
      width={480}
      head={
        <div className="dr-head">
          <Logo item={logoOf(accountName(current))} size={48} />
          <div>
            <small>
              {accountName(current)} · {current.nextStep || "No next action yet"}
            </small>
            <h3>{dealTitle(current)}</h3>
          </div>
        </div>
      }
      footer={footer}
    >
      <div className="dr-value">
        <strong>
          <CountUp value={dealValue(current)} format={(n: number) => money(Math.round(n), currencyOf(current))} duration={900} />
        </strong>
        <Chip tone={stage.name === "Won" ? "green" : stage.name === "Lost" ? "red" : "accent"} dot>
          {stage.name}
        </Chip>
      </div>

      <div className="stepper" role="group" aria-label="Move to stage">
        {PIPELINE.map((name, i) => (
          <button
            key={name}
            type="button"
            className={cx("step", stage.name !== "Lost" && i <= k && "done", name === stage.name && "cur")}
            disabled={!permissions.updateDeal}
            onClick={() => name !== stage.name && onStageAction(current, name)}
            style={{ "--i": i }}
          >
            <i />
            <span>{name}</span>
          </button>
        ))}
      </div>
      {permissions.updateDeal && stage.type === "Open" ? (
        <button type="button" className="link-btn lose" onClick={() => onStageAction(current, "Lost")}>
          <Icon name="close" size={14} /> Mark as lost
        </button>
      ) : null}

      <dl className="dr-grid">
        <div>
          <dt>Contact</dt>
          <dd>
            <span className="dr-person">
              <Avatar name={contactName(current)} hue={hueOf(contactName(current))} size={26} /> {contactName(current)}
            </span>
          </dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>
            <span className="dr-person">
              <Avatar name={owner} hue={hueOf(owner)} size={26} /> {owner}
            </span>
          </dd>
        </div>
        <div>
          <dt>Expected close</dt>
          <dd>
            {Number.isFinite(closeTime) ? (
              <>
                {dateLong(closeTime)} <em className={cx(isOverdue(current) && "late")}>{until(closeTime)}</em>
              </>
            ) : "Not set"}
          </dd>
        </div>
        <div>
          <dt>Probability</dt>
          <dd>{probabilityOf(current)}%</dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>{source}</dd>
        </div>
        <div>
          <dt>Last activity</dt>
          <dd>{Number.isFinite(lastActivity) ? ago(lastActivity) : "-"}</dd>
        </div>
        <div>
          <dt>Account</dt>
          <dd>{current.client?.clientName || current.organizationName || "No account linked"}</dd>
        </div>
        <div>
          <dt>Phone</dt>
          <dd>{current.client?.primaryPhone || current.phone || current.mobileNo || "No phone"}</dd>
        </div>
        <div className="wide">
          <dt>Email</dt>
          <dd>{current.client?.primaryEmail || current.email || "No email"}</dd>
        </div>
        <div className="wide">
          <dt>Next action</dt>
          <dd>{current.nextStep || "Create a next action so the opportunity keeps moving."}</dd>
        </div>
        {current.lostReason ? (
          <div className="wide">
            <dt>Lost reason</dt>
            <dd>{String(current.lostReason)}</dd>
          </div>
        ) : null}
      </dl>

      {permissions.sendEmail || permissions.logCall || permissions.updateDeal ? (
        <div className="dr-actions">
          {permissions.sendEmail ? (
            <button type="button" className="btn outline sm" onClick={() => go("/mail")}>
              <Icon name="mail" size={16} /> Open Mail
            </button>
          ) : null}
          {permissions.logCall ? (
            <button type="button" className="btn outline sm" onClick={() => go(`/calls?dealId=${current.id}`)}>
              <Icon name="phone" size={16} /> Log Call
            </button>
          ) : null}
          {permissions.updateDeal ? (
            <button type="button" className="btn outline sm" onClick={() => onEdit(current)}>
              <Icon name="pencil" size={16} /> Edit
            </button>
          ) : null}
        </div>
      ) : null}

      {quickActions.length ? (
        <>
          <h4 className="dr-title">Quick actions</h4>
          <div className="dr-actions">
            {quickActions.map((action) => (
              <button key={action.label} type="button" className="btn soft sm" onClick={action.run}>
                <Icon name={action.icon} size={15} /> {action.label}
              </button>
            ))}
          </div>
        </>
      ) : null}

      {current.description ? (
        <>
          <h4 className="dr-title">Notes</h4>
          <ul className="notes">
            <li>
              <p>{String(current.description)}</p>
            </li>
          </ul>
        </>
      ) : null}

      <h4 className="dr-title">Contacts ({contacts.length})</h4>
      {contacts.length ? (
        <ul className="dr-deals">
          {contacts.map((contact: any) => {
            const name = contact.contactName || [current.firstName, current.lastName].filter(Boolean).join(" ") || "Contact";
            return (
              <li key={contact.id || contact.email}>
                <div className="dl-static">
                  <Avatar name={name} hue={hueOf(name)} size={32} />
                  <span>
                    <strong>{name}</strong>
                    <small>
                      {contact.email || current.email || "No email"} · {contact.mobilePhone || contact.officePhone || current.phone || current.mobileNo || "No phone"}
                    </small>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <LinkedEmpty label="No contacts linked" action={permissions.updateDeal ? "Edit deal" : undefined} onClick={() => onEdit(current)} />
      )}

      <h4 className="dr-title">Tasks ({tasks.length})</h4>
      {tasks.length ? (
        <ul className="dr-deals">
          {tasks.map((task: any) => (
            <li key={task.id}>
              <div className="dl-static">
                <span>
                  <strong>{task.title}</strong>
                  <small>
                    {task.description || "No description"} · Due {dateLabel(task.dueDate)}
                  </small>
                </span>
                <Chip tone={String(task.status).toUpperCase() === "DONE" || String(task.status).toUpperCase() === "COMPLETED" ? "green" : "muted"}>{task.status || "TODO"}</Chip>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <LinkedEmpty label="No tasks yet" action={permissions.updateDeal ? "Create Task" : undefined} onClick={() => onCreateTask(current)} />
      )}

      {permissions.viewMeetings ? (
        <>
          <h4 className="dr-title">Meetings{meetingsQuery.isSuccess ? ` (${meetings.length})` : ""}</h4>
          {meetingsQuery.isPending ? (
            <p className="notes-empty">Loading meetings...</p>
          ) : meetingsQuery.isError ? (
            <LinkedEmpty label="Could not load meetings for this deal." action="Retry" onClick={() => void meetingsQuery.refetch()} alert />
          ) : meetings.length ? (
            <ul className="dr-deals">
              {meetings.map((meeting: any) => (
                <li key={meeting.id}>
                  <button type="button" onClick={() => go(`/meetings?event=${encodeURIComponent(String(meeting.id))}`)}>
                    <span>
                      <strong>{String(meeting.title || "Meeting")}</strong>
                      <small>{dateLabel(String(meeting.startTime || meeting.start))}</small>
                    </span>
                    <Icon name="chevRight" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <LinkedEmpty label="No meetings linked" action="Open Meetings" onClick={() => go("/meetings")} />
          )}
        </>
      ) : null}

      {permissions.viewEmails ? (
        <>
          <h4 className="dr-title">Emails ({emails.length})</h4>
          {emails.length ? (
            <ul className="dr-deals">
              {emails.map((email: any) => (
                <li key={email.id}>
                  <div className="dl-static">
                    <span>
                      <strong>{email.subject || "Email"}</strong>
                      <small>
                        {email.status || "DRAFT"} · {dateLabel(email.createdAt)}
                      </small>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <LinkedEmpty label="No emails linked" action={permissions.sendEmail ? "Open Mail" : undefined} onClick={() => go("/mail")} />
          )}
        </>
      ) : null}

      {permissions.viewProposal ? (
        <>
          <h4 className="dr-title">Proposal</h4>
          {proposalsQuery.isPending ? (
            <p className="notes-empty">Loading proposals...</p>
          ) : proposalsQuery.isError ? (
            <LinkedEmpty label="Could not load proposals for this deal." alert />
          ) : proposalsQuery.data?.data.length ? (
            <ul className="dr-deals">
              {proposalsQuery.data.data.map((proposal) => (
                <li key={proposal.id}>
                  <button type="button" onClick={() => go(`/proposals?quoteId=${proposal.id}`)}>
                    <span>
                      <strong>
                        {proposal.quoteNumber}
                        {proposal.title && proposal.title !== proposal.quoteNumber ? ` · ${proposal.title}` : ""}
                      </strong>
                      <small>{proposal.status}</small>
                    </span>
                    <b>{money(proposal.total, proposal.currency || currencyOf(current))}</b>
                    <Icon name="chevRight" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <LinkedEmpty label="No proposal created" action={permissions.createProposal ? "Create Proposal" : undefined} onClick={() => go(`/proposals?dealId=${current.id}&create=1`)} />
          )}
        </>
      ) : null}

      {permissions.viewInvoices || permissions.viewSubscriptions ? (
        <>
          <h4 className="dr-title">Billing</h4>
          {(permissions.viewInvoices && invoices.length) || (permissions.viewSubscriptions && subscriptions.length) ? (
            <ul className="dr-deals">
              {permissions.viewInvoices ? invoices.map((invoice: any) => (
                <li key={invoice.id}>
                  <div className="dl-static">
                    <span>
                      <strong>Invoice {invoice.invoiceNumber}</strong>
                      <small>{invoice.status}</small>
                    </span>
                    <b>{money(invoice.total, invoice.currency || currencyOf(current))}</b>
                  </div>
                </li>
              )) : null}
              {permissions.viewSubscriptions ? subscriptions.map((subscription: any) => (
                <li key={subscription.id}>
                  <div className="dl-static">
                    <span>
                      <strong>{subscription.planName || "Subscription"}</strong>
                      <small>
                        {subscription.status} · Renewal {dateLabel(subscription.renewalDate)}
                      </small>
                    </span>
                  </div>
                </li>
              )) : null}
            </ul>
          ) : (
            <LinkedEmpty label="No billing records linked" action={permissions.updateDeal ? "Mark Won" : undefined} onClick={() => onStageAction(current, "Won")} />
          )}
        </>
      ) : null}

      <h4 className="dr-title">Recent activity</h4>
      <div className="dl-timeline">
        <ActivityTimeline entityType="Project" entityId={current.id} includeRelated />
      </div>
    </Drawer>
  );
}

function LinkedEmpty({ label, action, onClick, alert }: { label: string; action?: string; onClick?: () => void; alert?: boolean }) {
  return (
    <p className={cx("notes-empty dl-linked-empty", alert && "is-alert")} role={alert ? "alert" : undefined}>
      {label}
      {action && onClick ? (
        <button type="button" className="link-btn" onClick={onClick}>
          {action}
        </button>
      ) : null}
    </p>
  );
}

/* ---------------- KPI strip (template `.dk-row`) ---------------- */
function Kpis({ deals, ready }: { deals: ProjectEntity[]; ready: boolean }) {
  const open = deals.filter(isOpenDeal);
  const won = deals.filter((deal) => statusMeta(deal.dealStatus).name === "Won");
  const pipeline = sum(open.map(dealValue));
  const weighted = sum(open.map((deal) => (dealValue(deal) * probabilityOf(deal)) / 100));
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const wonMonth = won.filter((deal) => closedAtOf(deal) >= monthStart);
  const live = deals.filter((deal) => statusMeta(deal.dealStatus).name !== "Lost");
  const avg = live.length ? sum(live.map(dealValue)) / live.length : 0;
  const winRate = deals.length ? won.length / deals.length : 0;
  const openShare = deals.length ? open.length / deals.length : 0;

  // Real monthly history only: pipeline added (by created date), value won (by close date), average size.
  const createdAt = (deal: ProjectEntity) => ts((deal as any).createdAt);
  const openTrend = monthlySeries(open, createdAt, dealValue);
  const wonTrend = monthlySeries(won, closedAtOf, dealValue);
  const liveCount = monthlySeries(live, createdAt, () => 1);
  const avgTrend = monthlySeries(live, createdAt, dealValue).map((total, i) => (liveCount[i] ? total / liveCount[i] : 0)).filter((value) => value > 0);

  const ring = (value: number, color: string) => (
    <Ring value={value} size={58} stroke={7} color={color}>
      <small className="dk-ring">{Math.round(value * 100)}%</small>
    </Ring>
  );
  const cards = [
    {
      id: "open",
      label: "Open pipeline",
      icon: "board",
      value: pipeline,
      note: `${open.length} open deal${open.length === 1 ? "" : "s"}`,
      color: "var(--accent)",
      graph: hasTrend(openTrend) ? <Sparkline values={openTrend} height={52} /> : ring(openShare, "var(--accent)"),
    },
    {
      id: "weighted",
      label: "Weighted forecast",
      icon: "target",
      value: weighted,
      note: "by stage probability",
      color: "var(--pink)",
      graph: ring(pipeline ? weighted / pipeline : 0, "var(--pink)"),
    },
    {
      id: "won",
      label: "Won this month",
      icon: "trophy",
      value: sum(wonMonth.map(dealValue)),
      note: `${wonMonth.length} deal${wonMonth.length === 1 ? "" : "s"} closed · ${Math.round(winRate * 100)}% win rate`,
      color: "var(--green)",
      graph: hasTrend(wonTrend) ? <MiniBars values={wonTrend} color="var(--green)" height={48} /> : ring(winRate, "var(--green)"),
    },
    {
      id: "avg",
      label: "Avg deal size",
      icon: "dollar",
      value: avg,
      note: `${deals.length} deal${deals.length === 1 ? "" : "s"} · excluding lost`,
      color: "var(--amber)",
      graph: avgTrend.length >= 2 ? <Sparkline values={avgTrend} color="var(--amber)" height={52} /> : null,
    },
  ];
  return (
    <section className="dk-row">
      {cards.map((card, i) => (
        <Card key={card.id} className="dk" d={i * 70} style={{ "--kc": card.color }}>
          <div className="dk-main">
            <span className="dk-label rv" style={{ "--i": 0 }}>
              <span className="dk-ic">
                <Icon name={card.icon} size={16} stroke={2} />
              </span>
              {card.label}
            </span>
            <strong className="dk-val rv" style={{ "--i": 1 }}>
              {ready ? <CountUp value={card.value} format={(n: number) => money(Math.round(n))} delay={i * 80} /> : "-"}
            </strong>
            <small className="dk-note rv" style={{ "--i": 2 }}>
              {ready ? card.note : "Loading deals…"}
            </small>
          </div>
          <div className="dk-graph">{ready ? card.graph : null}</div>
        </Card>
      ))}
    </section>
  );
}

type MenuEntry = { label: string; icon: string; run: () => void; tone?: string } | "divider";

/* ---------------- one deal on the board (template `.dcard`) ---------------- */
function DealCard({
  deal,
  i,
  isNew,
  dragging,
  draggable,
  owner,
  menu,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  deal: ProjectEntity;
  i: number;
  isNew: boolean;
  dragging: boolean;
  draggable: boolean;
  owner: string;
  menu: MenuEntry[];
  onOpen: () => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
}) {
  const stage = statusMeta(deal.dealStatus);
  const open = stage.type === "Open";
  const probability = probabilityOf(deal);
  const closeTime = ts(closeOf(deal));
  const days = Number.isFinite(closeTime) ? Math.round((+startOfDay(new Date(closeTime)) - +startOfDay(new Date())) / DAY) : null;
  const closeText = days === null
    ? "No close date"
    : open
      ? days < 0 ? `${-days}d late` : days === 0 ? "Today" : `${days}d left`
      : dateShort(closeTime);
  return (
    <article
      className={cx("dcard", isNew && "is-new", dragging && "is-drag")}
      style={{ "--i": i }}
      draggable={draggable}
      role="button"
      tabIndex={0}
      aria-label={`Open ${dealTitle(deal)} details, ${money(dealValue(deal), currencyOf(deal))}, ${stage.name}`}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onOpen();
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(deal.id));
        onDragStart(String(deal.id));
      }}
      onDragEnd={onDragEnd}
    >
      <div className="dcard-top">
        <Logo item={logoOf(accountName(deal))} size={36} />
        <span className="dcard-title">
          <strong>{dealTitle(deal)}</strong>
          <small>
            {accountName(deal)} · {contactName(deal)}
          </small>
        </span>
        <Menu icon="dotsV" size={18} label={`Actions for ${dealTitle(deal)}`} items={menu} />
      </div>
      <div className="dcard-mid">
        <b>{money(dealValue(deal), currencyOf(deal))}</b>
        <span className="dcard-prob">{probability}%</span>
      </div>
      <Progress value={probability} color={stage.color} thin />
      <span className={cx("dl-next", !deal.nextStep && "is-empty")}>
        <Icon name="target" size={13} />
        <span>{deal.nextStep || "Set next action"}</span>
      </span>
      <div className="dcard-foot">
        <span className={cx("dcard-close", open && days !== null && days < 0 && "late", open && days !== null && days >= 0 && days <= 7 && "soon")}>
          <Icon name={open ? "clock" : stage.name === "Won" ? "checkCircle" : "close"} size={13} />
          {closeText}
        </span>
        <OwnerMark name={owner} />
      </div>
    </article>
  );
}

function OwnerMark({ name, size = 26 }: { name: string; size?: number }) {
  if (name === "Unassigned") {
    return (
      <span className="avatar dl-unassigned" style={{ width: size, height: size }} title="Unassigned">
        <Icon name="user" size={size * 0.52} />
      </span>
    );
  }
  return <Avatar name={name} hue={hueOf(name)} size={size} />;
}

/* ---------------- list header cell with sort ---------------- */
function SortTh({ by, sort, onSort, children, className }: { by: SortKey["by"]; sort: SortKey; onSort: (by: SortKey["by"]) => void; children: ReactNode; className?: string }) {
  const on = sort.by === by;
  return (
    <th className={className} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" className={cx("th-sort", on && "on")} onClick={() => onSort(by)}>
        {children}
        <Icon name={on && sort.dir === "asc" ? "chevUp" : "chevDown"} size={13} stroke={2.2} />
      </button>
    </th>
  );
}

const CSV_COLUMNS = (ownerName: (deal: ProjectEntity) => string, sourceName: (id: string) => string) => [
  { label: "ID", get: (deal: ProjectEntity) => deal.id },
  { label: "Deal", get: dealTitle },
  { label: "Account", get: accountName },
  { label: "Contact", get: contactName },
  { label: "Stage", get: (deal: ProjectEntity) => statusMeta(deal.dealStatus).name },
  { label: "Value", get: dealValue },
  { label: "Currency", get: currencyOf },
  { label: "Probability (%)", get: probabilityOf },
  { label: "Owner", get: ownerName },
  { label: "Expected close", get: (deal: ProjectEntity) => String(closeOf(deal) || "").slice(0, 10) },
  { label: "Next step", get: (deal: ProjectEntity) => deal.nextStep || "" },
  { label: "Source", get: (deal: ProjectEntity) => (deal.sourceId ? sourceName(String(deal.sourceId)) : "") },
];

/* ============================================================
   Page
   ============================================================ */
export default function DealsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canCreateDeals = useCanPerformAction("projects", "create");
  const canUpdateDeals = useCanPerformAction("projects", "update");
  const canDeleteDeals = useCanPerformAction("projects", "delete");
  const canViewEmails = useCanPerformAction("emails", "view");
  const canViewInvoices = useCanPerformAction("invoices", "view");
  const canViewSubscriptions = useCanPerformAction("subscriptions", "view");
  const canSendEmail = useCanPerformAction("emails", "send");
  const canViewMeetings = useCanPerformAction("meetings", "view");
  const canViewCalls = useCanPerformAction("calls", "view");
  const canCreateCalls = useCanPerformAction("calls", "create");
  const canViewProposals = useCanPerformAction("quotes", "view");
  const canCreateQuotes = useCanPerformAction("quotes", "create");
  const canViewContracts = useCanPerformAction("contracts", "view");
  const canCreateContractsAction = useCanPerformAction("contracts", "create");
  const canCreateInvoices = useCanPerformAction("invoices", "create");
  const canViewDocuments = useCanPerformAction("files", "view");
  const canCreateDocuments = useCanPerformAction("files", "create");
  const canViewSequences = useCanPerformAction("sequences", "view");
  const canUpdateSequences = useCanPerformAction("sequences", "update");
  const canViewSalesAssistant = useCanPerformAction("sales_assistant", "view");
  const canViewDealInsights = useCanPerformAction("deal_insights", "view");
  const canViewEmailGenerator = useCanPerformAction("email_generator", "view");
  const canLogCalls = canViewCalls && canCreateCalls;
  const canCreateProposals = canViewProposals && canCreateQuotes;
  const canCreateContracts = canViewContracts && canCreateContractsAction;
  const canUploadDocuments = canViewDocuments && canCreateDocuments;
  const canStartSequences = canViewSequences && canUpdateSequences;
  const [searchParams, setSearchParams] = useSearchParams();
  const createRequested = searchParams.get("create") === "1";
  const requestedClientId = searchParams.get("clientId")?.trim() || "";
  const requestedContactId = searchParams.get("contactId")?.trim() || "";
  const handledCreateRef = useRef("");
  const [view, setView] = useState<"pipeline" | "list" | "group">("pipeline");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<PipelineFilters>(defaultFilters);
  const [sort, setSort] = useState<SortKey>(PRESETS.recent);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersAnchor = useRef<HTMLButtonElement>(null);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const [editingDeal, setEditingDeal] = useState<ProjectEntity | null>(null);
  const [detailDeal, setDetailDeal] = useState<ProjectEntity | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ deal: ProjectEntity; stage: string; value: string; lostReason: string } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<ProjectEntity[] | null>(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const initialIds = useRef<Set<string> | null>(null);
  const [drawerDeal, drawerOpen] = usePresence(detailDeal);
  const [confirmShown, confirmOpen] = usePresence(confirm);
  const [deleteShown, deleteOpen] = usePresence(deleteConfirm);
  const actionPermissions: DealActionPermissions = {
    updateDeal: canUpdateDeals,
    viewMeetings: canViewMeetings,
    viewEmails: canViewEmails,
    viewInvoices: canViewInvoices,
    viewSubscriptions: canViewSubscriptions,
    sendEmail: canSendEmail,
    logCall: canLogCalls,
    createProposal: canCreateProposals,
    viewProposal: canViewProposals,
    createContract: canCreateContracts,
    createInvoice: canCreateInvoices,
    uploadDocument: canUploadDocuments,
    startSequence: canStartSequences,
    viewSalesAssistant: canViewSalesAssistant,
    viewDealInsights: canViewDealInsights,
    viewEmailGenerator: canViewEmailGenerator,
  };

  const dealsQuery = useQuery({ queryKey: ["deals"], queryFn: loadAllDeals });
  const ownersQuery = useQuery({ queryKey: ["deal-owners"], queryFn: getSalesReps });
  const clientsQuery = useQuery({
    queryKey: ["deal-clients"],
    queryFn: async () =>
      (await getAllClients()).map((client: any) => ({
        id: String(client.id || client.Id),
        name: String(client.clientName || client.ClientName || client.name || client.Name || "Account"),
      })).filter((client) => client.id && client.id !== "undefined"),
  });
  const leadsQuery = useQuery({
    queryKey: ["deal-leads"],
    queryFn: async () =>
      (await getLeads({ limit: 200 })).map((lead: any) => ({
        id: String(lead.id),
        name: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || lead.fullName || "Lead",
        email: lead.email,
        phone: lead.mobileNo || lead.phone,
        organization: lead.organization || lead.companyName,
      })),
  });
  const sourcesQuery = useQuery({
    queryKey: ["deal-sources"],
    queryFn: async () => (await getLeadSources({ limit: 100 })).map((source: any) => ({ id: String(source.id), name: String(source.name || "") })),
  });
  const linkedContactQuery = useQuery({
    queryKey: ["deal-create-contact", requestedContactId],
    queryFn: async () => {
      const response = await api.get(`/contacts/${encodeURIComponent(requestedContactId)}`);
      return (response.data?.data || response.data) as LinkedDealContact;
    },
    enabled: createRequested && canCreateDeals && Boolean(requestedContactId),
  });
  const linkedClientId = requestedClientId || linkedContactQuery.data?.company?.id || "";
  const linkedClientQuery = useQuery({
    queryKey: ["deal-create-account", linkedClientId],
    queryFn: () => getClientById(linkedClientId),
    enabled: createRequested && canCreateDeals && Boolean(linkedClientId),
  });
  const linkedCreateState = useMemo(() => {
    if (!createRequested || !canCreateDeals) return { draft: null as ProjectEntity | null, error: "" };
    if (linkedContactQuery.isError || linkedClientQuery.isError) return { draft: null, error: "The linked account or contact is unavailable to your workspace." };
    if ((requestedContactId && !linkedContactQuery.isSuccess) || (linkedClientId && !linkedClientQuery.isSuccess)) return { draft: null, error: "" };
    try {
      return { draft: buildLinkedDealDraft(requestedClientId, requestedContactId, linkedClientQuery.data, linkedContactQuery.data), error: "" };
    } catch {
      return { draft: null, error: "The linked account and contact do not belong together or are unavailable." };
    }
  }, [canCreateDeals, createRequested, linkedClientId, linkedClientQuery.data, linkedClientQuery.isError, linkedClientQuery.isSuccess, linkedContactQuery.data, linkedContactQuery.isError, linkedContactQuery.isSuccess, requestedClientId, requestedContactId]);

  useEffect(() => {
    const key = `${requestedClientId}:${requestedContactId}`;
    if (!createRequested || !canCreateDeals || !linkedCreateState.draft || handledCreateRef.current === key || modalOpen) return;
    handledCreateRef.current = key;
    setEditingDeal(linkedCreateState.draft);
    setModalOpen(true);
  }, [canCreateDeals, createRequested, linkedCreateState.draft, modalOpen, requestedClientId, requestedContactId]);

  const closeDealModal = (open: boolean) => {
    setModalOpen(open);
    if (!open && createRequested) {
      const next = new URLSearchParams(searchParams);
      ["create", "clientId", "contactId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
    }
  };

  useEffect(() => {
    if (!createRequested) handledCreateRef.current = "";
  }, [createRequested]);

  const refreshDeals = () => {
    queryClient.invalidateQueries({ queryKey: ["deals"] });
    queryClient.invalidateQueries({ queryKey: ["deal-detail"] });
    queryClient.invalidateQueries({ queryKey: ["deal-meetings"] });
  };

  const sendStage = (deal: ProjectEntity, stage: string, data?: Record<string, any>) => {
    if (stage === "Won") return markDealWon(deal.id, { stage, dealStatus: stage, ...data } as any);
    if (stage === "Lost") return markDealLost(deal.id, { stage, dealStatus: stage, ...data } as any);
    return moveDealStage(deal.id, { stage, dealStatus: stage, ...data } as any);
  };

  const stageMutation = useMutation({
    mutationFn: async ({ deal, stage, data }: { deal: ProjectEntity; stage: string; data?: Record<string, any> }) => {
      if (!canUpdateDeals) throw new Error("You do not have permission to update deal stages.");
      return sendStage(deal, stage, data);
    },
    onSuccess: () => {
      refreshDeals();
      setConfirm(null);
      toast({ title: "Deal stage updated" });
    },
    onError: (error: any) => toast({ title: "Stage update failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (dealIds: string[]) => {
      if (!canDeleteDeals) throw new Error("You do not have permission to delete deals.");
      const results = await Promise.allSettled(dealIds.map((id) => deleteProjectById(id)));
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed === dealIds.length) throw (results[0] as PromiseRejectedResult).reason;
      return { deleted: dealIds.length - failed, failed };
    },
    onSuccess: ({ deleted, failed }, dealIds) => {
      refreshDeals();
      setDetailDeal((current) => (current && dealIds.includes(current.id) ? null : current));
      setSelected((current) => new Set([...current].filter((id) => !dealIds.includes(id))));
      setDeleteConfirm(null);
      toast({
        title: deleted === 1 ? "Deal deleted" : `${deleted} deals deleted`,
        description: failed ? `${failed} could not be deleted.` : undefined,
        variant: failed ? "destructive" : undefined,
      });
    },
    onError: (error: any) => toast({ title: "Delete failed", description: error?.message, variant: "destructive" }),
  });

  const taskMutation = useMutation({
    mutationFn: async (deal: ProjectEntity) => {
      if (!canUpdateDeals) throw new Error("You do not have permission to create tasks for this deal.");
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 1);
      return createProjectTask(deal.id, {
        title: `Follow up: ${accountName(deal)}`,
        description: deal.nextStep || "Confirm next action for this deal.",
        dueDate: dueDate.toISOString(),
        priority: "HIGH",
        clientId: deal.clientId || deal.client?.id || null,
        leadId: deal.leadId || null,
      });
    },
    onSuccess: () => {
      refreshDeals();
      toast({ title: "Task created" });
    },
    onError: (error: any) => toast({ title: "Task creation failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  const allDeals = useMemo(() => dealsQuery.data || [], [dealsQuery.data]);
  if (dealsQuery.data && !initialIds.current) initialIds.current = new Set(dealsQuery.data.map((deal) => String(deal.id)));
  const linkedDealId = searchParams.get("dealId");

  useEffect(() => {
    if (!linkedDealId || dealsQuery.isLoading || detailDeal?.id === linkedDealId) return;

    const loadedDeal = allDeals.find((deal) => String(deal.id) === linkedDealId);
    if (loadedDeal) {
      setDetailDeal(loadedDeal);
      return;
    }

    let cancelled = false;
    getDealById(linkedDealId)
      .then((deal) => {
        if (!cancelled) setDetailDeal(deal);
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast({
          title: "Deal not found",
          description: error?.response?.data?.message || "The linked deal is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("dealId");
        setSearchParams(next, { replace: true });
      });

    return () => { cancelled = true; };
  }, [allDeals, dealsQuery.isLoading, detailDeal?.id, linkedDealId, searchParams, setSearchParams, toast]);

  const filteredDeals = useMemo(() => {
    const term = query.trim().toLowerCase();
    const rows = allDeals.filter((deal) => {
      const stage = normalizeStage(deal.dealStatus);
      const value = dealValue(deal);
      const close = String(closeOf(deal) || "").slice(0, 10);
      const state = stage === "Won" ? "won" : stage === "Lost" ? "lost" : "open";
      const matchesText = !term || [dealTitle(deal), accountName(deal), contactName(deal), deal.nextStep, deal.leadName, deal.email, deal.phone, stage].some((item) => String(item || "").toLowerCase().includes(term));
      return matchesText
        && (filters.owner === "all" || ownerId(deal) === filters.owner)
        && (filters.stage === "all" || stage === filters.stage)
        && (filters.source === "all" || String(deal.sourceId || "") === filters.source)
        && (filters.state === "all" || state === filters.state)
        && (!filters.closeFrom || close >= filters.closeFrom)
        && (!filters.closeTo || close <= filters.closeTo)
        && (!filters.minValue || value >= Number(filters.minValue))
        && (!filters.maxValue || value <= Number(filters.maxValue));
    });
    const order = DEAL_STATUSES.map((stage) => stage.name);
    const sortValue = (deal: ProjectEntity): number | string => {
      if (sort.by === "name") return dealTitle(deal).toLowerCase();
      if (sort.by === "stage") return order.indexOf(normalizeStage(deal.dealStatus));
      if (sort.by === "value") return dealValue(deal);
      if (sort.by === "close") {
        const time = ts(closeOf(deal));
        return Number.isFinite(time) ? time : sort.dir === "asc" ? Infinity : -Infinity;
      }
      const time = activityAtOf(deal);
      return Number.isFinite(time) ? time : 0;
    };
    return [...rows].sort((a, b) => {
      const va = sortValue(a);
      const vb = sortValue(b);
      const c = typeof va === "string" ? va.localeCompare(String(vb)) : va === vb ? 0 : (va as number) < (vb as number) ? -1 : 1;
      return sort.dir === "asc" ? c : -c;
    });
  }, [allDeals, query, filters, sort]);

  useEffect(() => {
    setPage(0);
  }, [query, filters, view, sort]);

  const openCreate = (status?: string) => {
    if (!canCreateDeals) {
      toast({ title: "Permission required", description: "You do not have permission to create deals.", variant: "destructive" });
      return;
    }
    setEditingDeal(status ? ({ id: "", dealStatus: status, probability: statusMeta(status).probability } as any) : null);
    setModalOpen(true);
  };

  /* The top bar's "Create Deal" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateDeals) {
        toast({ title: "Access denied", description: "You do not have permission to create deals.", variant: "destructive" });
        return;
      }
      openCreate();
    };
    window.addEventListener("zodo:deals-create", onCreate);
    return () => window.removeEventListener("zodo:deals-create", onCreate);
  });

  const openEdit = (deal: ProjectEntity) => {
    if (!canUpdateDeals) {
      toast({ title: "Permission required", description: "You do not have permission to edit deals.", variant: "destructive" });
      return;
    }
    // The edit dialog is a CRM dialog: close the template drawer so it sits on top.
    setDetailDeal(null);
    setEditingDeal(deal);
    setModalOpen(true);
  };

  const requestStageMove = (deal: ProjectEntity, stage: string) => {
    if (!canUpdateDeals) {
      toast({ title: "Permission required", description: "You do not have permission to move deal stages.", variant: "destructive" });
      return;
    }
    if (!deal.clientId && !deal.client) {
      toast({ title: "Account required", description: "Link an Account before moving this deal.", variant: "destructive" });
      openEdit(deal);
      return;
    }
    if (stage === "Won" && !dealValue(deal)) {
      setConfirm({ deal, stage, value: "", lostReason: "" });
      return;
    }
    if (stage === "Lost" && !deal.lostReason) {
      setConfirm({ deal, stage, value: "", lostReason: "" });
      return;
    }
    stageMutation.mutate({ deal, stage });
  };

  /** Bulk move from the list: deals that need an account, value or lost reason are skipped and reported. */
  const moveSelected = async (stage: string) => {
    if (!canUpdateDeals) {
      toast({ title: "Permission required", description: "You do not have permission to move deal stages.", variant: "destructive" });
      return;
    }
    const picked = allDeals.filter((deal) => selected.has(String(deal.id)) && normalizeStage(deal.dealStatus) !== stage);
    const ready = picked.filter((deal) => (deal.clientId || deal.client) && !(stage === "Won" && !dealValue(deal)) && !(stage === "Lost" && !deal.lostReason));
    const skipped = picked.length - ready.length;
    const results = await Promise.allSettled(ready.map((deal) => sendStage(deal, stage)));
    const failed = results.filter((result) => result.status === "rejected").length;
    refreshDeals();
    toast({
      title: `${ready.length - failed} deal${ready.length - failed === 1 ? "" : "s"} moved to ${stage}`,
      description: [
        skipped ? `${skipped} skipped: open them to add an account${stage === "Won" ? ", value" : stage === "Lost" ? ", lost reason" : ""}.` : "",
        failed ? `${failed} could not be updated.` : "",
      ].filter(Boolean).join(" ") || undefined,
      variant: failed ? "destructive" : undefined,
    });
  };

  const ownerName = (deal: ProjectEntity) => ownersQuery.data?.find((item) => String(item.id) === ownerId(deal))?.name || "Unassigned";
  const ownerLabel = (id: string) => ownersQuery.data?.find((owner) => String(owner.id) === id)?.name || "Owner";
  const sourceLabel = (id: string) => sourcesQuery.data?.find((source) => source.id === id)?.name || "Source";

  const dealMenu = (deal: ProjectEntity): MenuEntry[] => {
    const stage = normalizeStage(deal.dealStatus);
    const go = (path: string) => window.location.assign(path);
    const items: MenuEntry[] = [{ label: "Open deal", icon: "eye", run: () => setDetailDeal(deal) }];
    if (canUpdateDeals) {
      items.push({ label: "Edit deal", icon: "pencil", run: () => openEdit(deal) });
      DEAL_STATUSES.filter((status) => status.name !== stage).forEach((status) => {
        items.push({ label: `Move to ${status.name}`, icon: status.name === "Won" ? "trophy" : status.name === "Lost" ? "close" : "arrowRight", run: () => requestStageMove(deal, status.name) });
      });
    }
    if (canCreateProposals) items.push({ label: "Create proposal", icon: "file", run: () => go(`/proposals?dealId=${deal.id}&create=1`) });
    if (canCreateInvoices) items.push({ label: "Create invoice", icon: "receipt", run: () => go(`/invoice/create?dealId=${deal.id}`) });
    if (canUploadDocuments) items.push({ label: "Upload document", icon: "upload", run: () => go(`/documents?linkedEntityType=Deal&linkedEntityId=${deal.id}&upload=1`) });
    if (canUpdateDeals) items.push({ label: "Create task", icon: "checkCircle", run: () => taskMutation.mutate(deal) });
    if (canDeleteDeals) items.push("divider", { label: "Delete", icon: "trash", tone: "danger", run: () => setDeleteConfirm([deal]) });
    return items;
  };

  const ready = !dealsQuery.isError && !dealsQuery.isLoading;
  const setFilter = (key: keyof PipelineFilters, value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const filterCount = [filters.stage !== "all", filters.source !== "all", filters.state !== "all", filters.closeFrom || filters.closeTo, filters.minValue || filters.maxValue].filter(Boolean).length;
  const activeFilters = [
    filters.owner !== "all" ? { key: "owner", label: ownerLabel(filters.owner), clear: () => setFilter("owner", "all") } : null,
    filters.stage !== "all" ? { key: "stage", label: filters.stage, clear: () => setFilter("stage", "all") } : null,
    filters.source !== "all" ? { key: "source", label: sourceLabel(filters.source), clear: () => setFilter("source", "all") } : null,
    filters.state !== "all" ? { key: "state", label: filters.state[0].toUpperCase() + filters.state.slice(1), clear: () => setFilter("state", "all") } : null,
    filters.closeFrom || filters.closeTo ? { key: "close", label: `Close ${filters.closeFrom ? dateLabel(filters.closeFrom) : "…"} – ${filters.closeTo ? dateLabel(filters.closeTo) : "…"}`, clear: () => setFilters((current) => ({ ...current, closeFrom: "", closeTo: "" })) } : null,
    filters.minValue || filters.maxValue ? { key: "value", label: `Value ${filters.minValue ? money(filters.minValue) : "…"} – ${filters.maxValue ? money(filters.maxValue) : "…"}`, clear: () => setFilters((current) => ({ ...current, minValue: "", maxValue: "" })) } : null,
  ].filter(Boolean) as Array<{ key: string; label: string; clear: () => void }>;

  const presetKey = Object.keys(PRESETS).find((key) => PRESETS[key].by === sort.by && PRESETS[key].dir === sort.dir);
  const sortOptions = [...Object.entries(PRESETS).map(([value, preset]) => ({ value, label: preset.label, icon: "sort" })), ...(presetKey ? [] : [{ value: "custom", label: "Custom order", icon: "sort" }])];
  const onSort = (by: SortKey["by"]) => setSort((current) => (current.by === by ? { by, dir: current.dir === "asc" ? "desc" : "asc" } : { by, dir: by === "name" || by === "stage" || by === "close" ? "asc" : "desc" }));
  const liveValue = sum(filteredDeals.filter((deal) => normalizeStage(deal.dealStatus) !== "Lost").map(dealValue));

  const exportRows = (rows: ProjectEntity[], name: string) => {
    downloadCsv(name, rows, CSV_COLUMNS(ownerName, sourceLabel));
    toast({ title: "Deals exported", description: `${rows.length} row${rows.length === 1 ? "" : "s"} saved as CSV` });
  };

  const listPages = Math.max(1, Math.ceil(filteredDeals.length / LIST_PAGE_SIZE));
  const listPage = Math.min(page, listPages - 1);
  const listRows = filteredDeals.slice(listPage * LIST_PAGE_SIZE, (listPage + 1) * LIST_PAGE_SIZE);
  const liveSelected = [...selected].filter((id) => allDeals.some((deal) => String(deal.id) === id));
  const allOn = listRows.length > 0 && listRows.every((deal) => selected.has(String(deal.id)));
  const someOn = listRows.some((deal) => selected.has(String(deal.id)));
  const toggleRow = (id: string, on: boolean) => setSelected((current) => {
    const next = new Set(current);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const toggleAll = () => setSelected((current) => {
    const next = new Set(current);
    listRows.forEach((deal) => (allOn ? next.delete(String(deal.id)) : next.add(String(deal.id))));
    return next;
  });
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const noMatch = (
    <Empty
      icon="search"
      title="No deals match"
      body="Try another search, or clear the filters to see every deal."
      action={(
        <button type="button" className="btn soft sm" onClick={() => { setQuery(""); setFilters(defaultFilters); }}>
          Clear filters
        </button>
      )}
    />
  );

  return (
    <div className="pl-tpl">
      <div className="deals-page">
        <PageHead title="Sales pipeline" eyebrow="Deals" sub="Drag deals between stages, open any card for details and keep every close date in sight.">
          <button type="button" className="btn outline" onClick={() => exportRows(filteredDeals, "zodo-deals")} disabled={!ready || !filteredDeals.length}>
            <Icon name="download" size={17} /> Export CSV
          </button>
          {canCreateDeals ? (
            <button type="button" className="btn accent" onClick={() => openCreate()}>
              <Icon name="plus" size={17} stroke={2.4} /> New deal
            </button>
          ) : null}
        </PageHead>

        {createRequested && !canCreateDeals ? <Banner>You do not have permission to create deals.</Banner> : null}
        {linkedCreateState.error ? (
          <Banner
            action={(
              <button type="button" className="btn outline sm" onClick={() => { if (requestedContactId) void linkedContactQuery.refetch(); if (linkedClientId) void linkedClientQuery.refetch(); }}>
                Retry
              </button>
            )}
          >
            {linkedCreateState.error} No deal draft was opened.
          </Banner>
        ) : null}
        {dealsQuery.isError ? (
          <Banner action={<button type="button" className="btn outline sm" onClick={() => void dealsQuery.refetch()}>Retry</button>}>
            Deals could not be loaded. Pipeline totals and records are unavailable.
          </Banner>
        ) : null}

        <Kpis deals={allDeals} ready={ready} />

        <div className="toolbar deals-toolbar rv" style={{ "--i": 6 }}>
          <SearchInput value={query} onChange={setQuery} placeholder="Search deals, accounts, contacts…" />
          <TplSelect
            value={filters.owner}
            onChange={(value: string) => setFilter("owner", value)}
            icon="users"
            label="Filter by owner"
            options={[{ value: "all", label: "All owners", icon: "users" }, ...(ownersQuery.data || []).map((owner: ProjectUserOption) => ({ value: String(owner.id), label: owner.name, icon: "user" }))]}
          />
          <TplSelect value={presetKey ?? "custom"} onChange={(value: string) => PRESETS[value] && setSort(PRESETS[value])} icon="sort" label="Sort deals" options={sortOptions} />
          <button
            ref={filtersAnchor}
            type="button"
            className={cx("select", filtersOpen && "on")}
            onClick={() => setFiltersOpen((open) => !open)}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
          >
            <Icon name="sliders" size={16} />
            <span>{filterCount ? `Filters · ${filterCount}` : "Filters"}</span>
            <Icon name="chevDown" size={15} stroke={2.2} className="select-chev" />
          </button>
          <Popover open={filtersOpen} onClose={closeFilters} anchor={filtersAnchor} align="start" className="dl-filter-pop" width={340}>
            <div className="form">
              <div className="field-row">
                <Field label="Stage">
                  <select className="input" value={filters.stage} onChange={(event) => setFilter("stage", event.target.value)} aria-label="Stage">
                    <option value="all">All stages</option>
                    {DEAL_STATUSES.map((stage) => <option key={stage.name} value={stage.name}>{stage.name}</option>)}
                  </select>
                </Field>
                <Field label="Source">
                  <select className="input" value={filters.source} onChange={(event) => setFilter("source", event.target.value)} aria-label="Source">
                    <option value="all">All sources</option>
                    {(sourcesQuery.data || []).map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
                  </select>
                </Field>
              </div>
              <div className="field">
                <span className="field-label">State</span>
                <Segmented size="sm" items={STATE_ITEMS} value={filters.state} onChange={(value: string) => setFilter("state", value)} label="Deal state" />
              </div>
              <div className="field-row">
                <Field label="Close from">
                  <input className="input" type="date" value={filters.closeFrom} onChange={(event) => setFilter("closeFrom", event.target.value)} />
                </Field>
                <Field label="Close to">
                  <input className="input" type="date" value={filters.closeTo} onChange={(event) => setFilter("closeTo", event.target.value)} />
                </Field>
              </div>
              <div className="field-row">
                <Field label="Min value">
                  <input className="input" type="number" min="0" placeholder="0" value={filters.minValue} onChange={(event) => setFilter("minValue", event.target.value)} />
                </Field>
                <Field label="Max value">
                  <input className="input" type="number" min="0" placeholder="Any" value={filters.maxValue} onChange={(event) => setFilter("maxValue", event.target.value)} />
                </Field>
              </div>
              <div className="dl-filter-foot">
                <button type="button" className="btn ghost sm" onClick={() => setFilters((current) => ({ ...defaultFilters, owner: current.owner }))}>
                  Reset
                </button>
                <button type="button" className="btn accent sm" onClick={closeFilters}>
                  Done
                </button>
              </div>
            </div>
          </Popover>
          <span className="grow" />
          <span className="deals-count">
            <b>{filteredDeals.length}</b> deals · {compact(liveValue)}
          </span>
          <Segmented iconOnly items={VIEWS} value={view} onChange={(value: string) => setView(value as typeof view)} label="Pipeline view" />
        </div>

        {activeFilters.length ? (
          <div className="dl-filters rv" style={{ "--i": 7 }}>
            {activeFilters.map((filter) => (
              <button key={filter.key} type="button" className="filter-chip" onClick={filter.clear} aria-label={`Remove filter ${filter.label}`}>
                {filter.label}
                <Icon name="close" size={13} stroke={2.4} />
              </button>
            ))}
            <button type="button" className="link-btn" onClick={() => setFilters(defaultFilters)}>
              Reset
            </button>
          </div>
        ) : null}

        <div key={view} className="deals-view">
          {dealsQuery.isLoading ? (
            <Card className="deal-list" d={260}>
              <Empty icon="clock" title="Loading deals..." />
            </Card>
          ) : null}

          {ready && view === "pipeline" ? (
            <div className="lanes">
              {DEAL_STATUSES.map((status, laneIndex) => {
                const items = filteredDeals.filter((deal) => normalizeStage(deal.dealStatus) === status.name);
                return (
                  <Card
                    key={status.name}
                    className={cx("lane", over === status.name && "over", drag && "armed")}
                    d={260 + laneIndex * 70}
                    style={{ "--sc": status.color }}
                    onDragOver={(event: ReactDragEvent) => {
                      if (!drag || !canUpdateDeals) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      if (over !== status.name) setOver(status.name);
                    }}
                    onDragLeave={(event: ReactDragEvent<HTMLElement>) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver((current) => (current === status.name ? null : current));
                    }}
                    onDrop={(event: ReactDragEvent) => {
                      event.preventDefault();
                      const id = event.dataTransfer.getData("text/plain") || drag;
                      endDrag();
                      const deal = allDeals.find((item) => String(item.id) === id);
                      if (deal && canUpdateDeals && normalizeStage(deal.dealStatus) !== status.name) requestStageMove(deal, status.name);
                    }}
                  >
                    <header className="lane-head rv" style={{ "--i": 0 }}>
                      <span className="lane-name">
                        <i />
                        {status.name}
                        <em>{items.length}</em>
                      </span>
                      <b>{compact(sum(items.map(dealValue)))}</b>
                    </header>
                    <div className="lane-body">
                      {items.map((deal, i) => (
                        <DealCard
                          key={deal.id}
                          deal={deal}
                          i={i}
                          isNew={Boolean(initialIds.current && !initialIds.current.has(String(deal.id)))}
                          dragging={drag === String(deal.id)}
                          draggable={canUpdateDeals}
                          owner={ownerName(deal)}
                          menu={dealMenu(deal)}
                          onOpen={() => setDetailDeal(deal)}
                          onDragStart={setDrag}
                          onDragEnd={endDrag}
                        />
                      ))}
                      {!items.length ? (
                        <div className="lane-empty">
                          <Icon name={status.name === "Won" ? "trophy" : "board"} size={18} />
                          {drag ? "Drop here" : canUpdateDeals || canCreateDeals ? "No deals yet" : "No deals in this stage"}
                        </div>
                      ) : null}
                      {drag && over === status.name && items.length ? <div className="lane-drop">Drop to move to {status.name}</div> : null}
                    </div>
                    {canCreateDeals && status.type === "Open" ? (
                      <button type="button" className="lane-add" onClick={() => openCreate(status.name)}>
                        <Icon name="plus" size={15} stroke={2.4} /> Add deal
                      </button>
                    ) : null}
                  </Card>
                );
              })}
            </div>
          ) : null}

          {ready && view === "list" ? (
            <Card className="deal-list" d={260}>
              {liveSelected.length ? (
                <div className="bulkbar">
                  <Icon name="checkCircle" size={17} />
                  <span>{liveSelected.length} selected</span>
                  <span className="grow" />
                  {canUpdateDeals ? (
                    <TplSelect
                      value=""
                      label="Move selected deals"
                      options={[{ value: "", label: "Move to…", icon: "arrowRight" }, ...DEAL_STATUSES.map((stage) => ({ value: stage.name, label: stage.name }))]}
                      onChange={(value: string) => value && void moveSelected(value)}
                      align="end"
                    />
                  ) : null}
                  <button type="button" className="btn sm outline" onClick={() => exportRows(allDeals.filter((deal) => selected.has(String(deal.id))), "zodo-deals-selected")}>
                    <Icon name="download" size={15} /> Export
                  </button>
                  {canDeleteDeals ? (
                    <button type="button" className="btn sm soft danger-txt" onClick={() => setDeleteConfirm(allDeals.filter((deal) => selected.has(String(deal.id))))}>
                      <Icon name="trash" size={15} /> Delete
                    </button>
                  ) : null}
                  <button type="button" className="icon-btn sm" onClick={() => setSelected(new Set())} aria-label="Clear selection">
                    <Icon name="close" size={16} />
                  </button>
                </div>
              ) : null}
              {filteredDeals.length ? (
                <>
                  <div className="table-wrap">
                    <table className="table deals-table">
                      <thead>
                        <tr>
                          <th className="col-check">
                            <Checkbox checked={allOn} mixed={!allOn && someOn} onChange={toggleAll} label="Select all deals on this page" />
                          </th>
                          <SortTh by="name" sort={sort} onSort={onSort}>Deal</SortTh>
                          <th className="hide-md">Contact</th>
                          <SortTh by="stage" sort={sort} onSort={onSort}>Stage</SortTh>
                          <th className="hide-sm">Owner</th>
                          <th className="hide-md">Probability</th>
                          <SortTh by="close" sort={sort} onSort={onSort} className="hide-sm">Close date</SortTh>
                          <th className="hide-md">Links</th>
                          <SortTh by="value" sort={sort} onSort={onSort} className="num">Value</SortTh>
                          <th className="col-check"><span className="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {listRows.map((deal, i) => {
                          const stage = statusMeta(deal.dealStatus);
                          const owner = ownerName(deal);
                          const late = isOverdue(deal);
                          const closeTime = ts(closeOf(deal));
                          const id = String(deal.id);
                          return (
                            <tr key={id} className={cx("click", selected.has(id) && "sel")} style={{ "--i": i }} onClick={() => setDetailDeal(deal)}>
                              <td className="col-check" onClick={(event) => event.stopPropagation()}>
                                <Checkbox checked={selected.has(id)} onChange={(on: boolean) => toggleRow(id, on)} label={`Select ${dealTitle(deal)}`} />
                              </td>
                              <td>
                                <span className="person">
                                  <Logo item={logoOf(accountName(deal))} size={34} />
                                  <span>
                                    <strong>{dealTitle(deal)}</strong>
                                    <small>
                                      {accountName(deal)} · {deal.nextStep || "No next action"}
                                    </small>
                                  </span>
                                </span>
                              </td>
                              <td className="hide-md">{contactName(deal)}</td>
                              <td>
                                <Chip tone={stage.tone} dot>
                                  {stage.name}
                                </Chip>
                              </td>
                              <td className="hide-sm">
                                <span className="owner-cell">
                                  <OwnerMark name={owner} />
                                  {owner}
                                </span>
                              </td>
                              <td className="hide-md">
                                <span className="dl-prob">
                                  <Progress value={probabilityOf(deal)} color={stage.color} thin />
                                  <b>{probabilityOf(deal)}%</b>
                                </span>
                              </td>
                              <td className={cx("hide-sm", late && "late-cell")}>
                                {Number.isFinite(closeTime) ? dateShort(closeTime) : "-"}
                                {late ? <small>Overdue</small> : null}
                              </td>
                              <td className="hide-md">
                                <span className="dl-links">
                                  <span title="Emails"><Icon name="mail" size={14} />{linkedCount(deal, "emails")}</span>
                                  <span title="Tasks"><Icon name="checkCircle" size={14} />{linkedCount(deal, "projectTasks")}</span>
                                  <span title="Messages"><Icon name="chat" size={14} />{linkedCount(deal, "projectCommunications")}</span>
                                </span>
                              </td>
                              <td className="num">
                                <b>{money(dealValue(deal), currencyOf(deal))}</b>
                              </td>
                              <td className="col-check" onClick={(event) => event.stopPropagation()}>
                                <Menu icon="dotsV" size={18} label={`Actions for ${dealTitle(deal)}`} items={dealMenu(deal)} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="pager">
                    <span>
                      Showing {listPage * LIST_PAGE_SIZE + 1}–{Math.min(filteredDeals.length, (listPage + 1) * LIST_PAGE_SIZE)} of {filteredDeals.length} deals
                    </span>
                    <div className="pager-btns">
                      <button type="button" className="icon-btn sm" disabled={listPage === 0} onClick={() => setPage(listPage - 1)} aria-label="Previous page">
                        <Icon name="chevLeft" size={17} />
                      </button>
                      {pageWindow(listPage, listPages).map((p, i) =>
                        p === null ? (
                          <span key={`gap-${i}`} className="dl-gap" aria-hidden="true">…</span>
                        ) : (
                          <button key={p} type="button" className={cx("pg", p === listPage && "on")} onClick={() => setPage(p)} aria-label={`Page ${p + 1}`} aria-current={p === listPage ? "page" : undefined}>
                            {p + 1}
                          </button>
                        ),
                      )}
                      <button type="button" className="icon-btn sm" disabled={listPage >= listPages - 1} onClick={() => setPage(listPage + 1)} aria-label="Next page">
                        <Icon name="chevRight" size={17} />
                      </button>
                    </div>
                  </div>
                </>
              ) : noMatch}
            </Card>
          ) : null}

          {ready && view === "group" ? (
            filteredDeals.length ? (
              <div className="dl-groups">
                {DEAL_STATUSES.map((status, groupIndex) => {
                  const items = filteredDeals.filter((deal) => normalizeStage(deal.dealStatus) === status.name);
                  if (!items.length) return null;
                  return (
                    <Card key={status.name} className="dl-group" d={260 + groupIndex * 70} style={{ "--sc": status.color }}>
                      <header className="lane-head rv" style={{ "--i": 0 }}>
                        <span className="lane-name">
                          <i />
                          {status.name}
                          <em>{items.length}</em>
                        </span>
                        <b>{money(sum(items.map(dealValue)))}</b>
                      </header>
                      <ul className="dr-deals">
                        {items.map((deal) => (
                          <li key={deal.id}>
                            <button type="button" onClick={() => setDetailDeal(deal)}>
                              <Logo item={logoOf(accountName(deal))} size={34} />
                              <span>
                                <strong>{dealTitle(deal)}</strong>
                                <small>
                                  {accountName(deal)} · {deal.nextStep || "No next action"}
                                </small>
                              </span>
                              <span className="dl-group-val">
                                <b>{money(dealValue(deal), currencyOf(deal))}</b>
                                <small className={cx(isOverdue(deal) && "is-late")}>{dateLabel(closeOf(deal))}</small>
                              </span>
                              <Icon name="chevRight" size={16} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Card className="deal-list" d={260}>{noMatch}</Card>
            )
          ) : null}

        </div>
      </div>

      <DealModal
        open={modalOpen}
        onOpenChange={closeDealModal}
        initialDeal={editingDeal}
        owners={ownersQuery.data || []}
        clients={(() => {
          const clients = clientsQuery.data || [];
          const linkedClient = linkedClientQuery.data;
          if (!linkedClient) return clients;
          const id = String(linkedClient.id || linkedClient.Id || "");
          return clients.some((client) => client.id === id) ? clients : [...clients, { id, name: String(linkedClient.clientName || linkedClient.ClientName || linkedClient.name || linkedClient.Name || "Account") }];
        })()}
        leads={leadsQuery.data || []}
        sources={sourcesQuery.data || []}
        clientsLoading={clientsQuery.isLoading}
        clientsError={clientsQuery.isError}
        onRetryClients={() => void clientsQuery.refetch()}
        canCreate={canCreateDeals}
        canUpdate={canUpdateDeals}
      />

      {drawerDeal ? (
        <DealDetailDialog
          deal={drawerDeal}
          open={drawerOpen}
          onOpenChange={(open) => {
            if (open) return;
            setDetailDeal(null);
            if (searchParams.has("dealId")) {
              const next = new URLSearchParams(searchParams);
              next.delete("dealId");
              setSearchParams(next, { replace: true });
            }
          }}
          onEdit={openEdit}
          onStageAction={requestStageMove}
          onCreateTask={(deal) => taskMutation.mutate(deal)}
          onDelete={canDeleteDeals ? (deal) => setDeleteConfirm([deal]) : undefined}
          ownerName={ownerName}
          sourceName={sourceLabel}
          permissions={actionPermissions}
        />
      ) : null}

      {canDeleteDeals && deleteShown ? (
        <Modal
          open={deleteOpen}
          onClose={() => setDeleteConfirm(null)}
          icon="trash"
          title={deleteShown.length === 1 ? "Delete deal" : `Delete ${deleteShown.length} deals`}
          sub={`Delete ${deleteShown.length === 1 ? dealTitle(deleteShown[0]) : `${deleteShown.length} deals`}? This action cannot be undone.`}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setDeleteConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (deleteConfirm && canDeleteDeals) deleteMutation.mutate(deleteConfirm.map((deal) => String(deal.id)));
                }}
              >
                <Icon name="trash" size={16} /> {deleteMutation.isPending ? "Deleting..." : deleteShown.length === 1 ? "Delete Deal" : "Delete Deals"}
              </button>
            </>
          )}
        />
      ) : null}

      {canUpdateDeals && confirmShown ? (
        <Modal
          open={confirmOpen}
          onClose={() => setConfirm(null)}
          icon={confirmShown.stage === "Won" ? "trophy" : "close"}
          title={confirmShown.stage === "Won" ? "Confirm Won Deal" : "Confirm Lost Deal"}
          sub={confirmShown.stage === "Won" ? "Won deals need a value before automation creates billing records." : "Lost deals need a reason for reporting and future follow-up."}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn accent"
                disabled={stageMutation.isPending}
                onClick={() => {
                  if (!confirm) return;
                  if (!canUpdateDeals) {
                    setConfirm(null);
                    toast({ title: "Permission required", description: "You do not have permission to update deal stages.", variant: "destructive" });
                    return;
                  }
                  if (confirm.stage === "Won" && !toNumber(confirm.value)) {
                    toast({ title: "Deal value required", variant: "destructive" });
                    return;
                  }
                  if (confirm.stage === "Lost" && !confirm.lostReason.trim()) {
                    toast({ title: "Lost reason required", variant: "destructive" });
                    return;
                  }
                  stageMutation.mutate({
                    deal: confirm.deal,
                    stage: confirm.stage,
                    data: confirm.stage === "Won" ? { dealValue: Number(confirm.value), contractValue: Number(confirm.value), total: Number(confirm.value), netTotal: Number(confirm.value) } : { lostReason: confirm.lostReason },
                  });
                }}
              >
                Confirm
              </button>
            </>
          )}
        >
          <div className="form">
            {confirmShown.stage === "Won" ? (
              <Field label="Deal value">
                <input
                  className="input"
                  type="number"
                  min="0"
                  autoFocus
                  value={confirm?.value ?? ""}
                  onChange={(event) => setConfirm((current) => (current ? { ...current, value: event.target.value } : current))}
                />
              </Field>
            ) : (
              <Field label="Lost reason">
                <input
                  className="input"
                  autoFocus
                  placeholder="Price, timing, no fit..."
                  value={confirm?.lostReason ?? ""}
                  onChange={(event) => setConfirm((current) => (current ? { ...current, lostReason: event.target.value } : current))}
                />
              </Field>
            )}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
