import React, { useEffect, useState, useCallback } from "react";
import TplIcon from "@/components/planora/tpl/Icon";
import { Avatar as TAvatar, Card, CardHead, Checkbox as TCheckbox, Chip, Empty, Field, Menu, Modal, PageHead, Select as TSelect } from "@/components/planora/tpl/ui";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, TplError, TplLoading, TplNotice, TplPage } from "./Leads/tpl-kit";
import { useParams, useNavigate } from "react-router-dom";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList,
  BreadcrumbPage, BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { getClientById, updateClient } from "@/services/clientService";
import { getTasks, createTask, updateTask } from "@/features/tasks/services/tasks-service";
import { getProjects } from "@/features/projects/services/projects-service";
import { getFiles, getDownloadUrl } from "@/features/files/services/files-service";
import { getEmails } from "@/features/emails/services/emails-service";
import { getInvoices } from "@/features/invoices/services/invoice-service";
import { getPayments, getSubscriptions } from "@/features/billing/services/billing-service";
import { getLeads } from "@/features/leads";
import { ComposeEmailSheet } from "@/features/emails/components/ComposeEmailSheet";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  Mail, Phone, MapPin, Tag, User, Plus, MoreHorizontal,
  Pencil, MessageSquare, FileText, CheckSquare, TrendingUp, FolderOpen,
  Send, ArrowLeft, Loader2, DollarSign, Clock, Download, X,
  Globe, BanIcon,
  Building2, CircleDollarSign,
  PhoneCall, StickyNote, ExternalLink, ClipboardList
} from "lucide-react";

// ── Interfaces ──────────────────────────────────────────────────────
interface ClientData {
  id: string; clientName: string; companyName?: string; clientType: string;
  clientLogo?: string; primaryEmail: string; primaryPhone: string;
  secondaryPhone?: string; status: string;
  lifecycleStage?: string; assignedOwner?: any;
  streetAddress?: string; suite?: string; city?: string; province?: string;
  postalCode?: string; country?: string;
  website?: string; industry?: string; territory?: string; organizationAddress?: string;
  noOfEmployees?: string; annualRevenue?: number; exchangeRate?: number;
  leadSource?: string; clientCategory?: string; budgetRange?: string;
  urgencyLevel?: string;
  creditLimit?: number; paymentTerms?: string; currency?: string; totalRevenue?: number;
  preferredContactMethod?: string; bestTimeToContact?: string; language?: string;
  doNotContact?: boolean; nextFollowUp?: string;
  internalNotes?: string; tags?: any;
  contactName?: string; position?: string; directPhone?: string;
  _count?: { contacts?: number; projects?: number; invoices?: number; quotes?: number; files?: number };
  createdAt?: string; updatedAt?: string;
}

interface ClientTask {
  id: string; title: string; dueDate: string; completed: boolean;
  priority: 'High' | 'Medium' | 'Low';
}

interface RelatedLeadSummary {
  id: string;
  convertedAt: string | null;
  leadSource: string | null;
  name: string;
}

// ── Helpers ─────────────────────────────────────────────────────────
const toClientTypeLabel = (t?: string) => {
  if (!t) return "Business";
  const u = t.toUpperCase();
  return u === "BUSINESS" ? "Business" : u === "INDIVIDUAL" ? "Individual" : t;
};

const mapPriority = (p: string): 'High' | 'Medium' | 'Low' => {
  const u = (p || '').toUpperCase();
  if (u === 'HIGH' || u === 'URGENT') return 'High';
  if (u === 'LOW') return 'Low';
  return 'Medium';
};

const toStatusLabel = (s?: string) => {
  if (!s) return "Active";
  const u = s.toUpperCase();
  return u === "ACTIVE" ? "Active" : u === "INACTIVE" ? "Inactive" : s;
};

const normalizeTags = (tags: unknown): string[] => {
  if (Array.isArray(tags)) return tags.map(String);
  if (typeof tags === "string") return tags.split(",").map(t => t.trim()).filter(Boolean);
  return [];
};

const formatAssignedOwner = (o: unknown): string => {
  if (!o) return "";
  if (typeof o === "string") return o;
  const x = o as any;
  return `${x.firstName || x.user?.firstName || ""} ${x.lastName || x.user?.lastName || ""}`.trim();
};

const buildAddress = (d: ClientData) =>
  [d.streetAddress, d.suite, d.city, d.province, d.postalCode, d.country].filter(Boolean).join(", ");

const getInitials = (name: string) =>
  name ? name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : "CL";

const fmtCurrency = (n?: number, currency = 'CAD') =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency, minimumFractionDigits: 2 }).format(n || 0);

const fmtDate = (d?: string) => d ? new Date(d).toLocaleDateString() : "—";

const fmtPhone = (p?: string) => {
  if (!p) return "";
  const digits = p.replace(/\D/g, '');
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits[0] === '1') return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  return p;
};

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

// ── Animated Counter ────────────────────────────────────────────────
function AnimatedNumber({ value, prefix = "", suffix = "" }: { value: number; prefix?: string; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (value === 0) { setDisplay(0); return; }
    const duration = 600;
    const start = Date.now();
    const tick = () => {
      const elapsed = Date.now() - start;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [value]);
  return <>{prefix}{display.toLocaleString()}{suffix}</>;
}

// ── Card Wrapper (template Card) ────────────────────────────────────
function DashCard({ children, className = "", delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <Card className={className} d={delay}>
      {children}
    </Card>
  );
}

function CardHeader({ title, count, action, actionLabel = "View All", onAction }: {
  icon?: React.ReactNode; title: string; count?: number; action?: () => void;
  actionLabel?: string; onAction?: () => void;
}) {
  return (
    <CardHead title={count !== undefined ? `${title} · ${count}` : title}>
      {(action || onAction) ? (
        <button type="button" className="link-btn" onClick={action || onAction}>
          {actionLabel}
        </button>
      ) : null}
    </CardHead>
  );
}

function EmptyState({ title, subtitle, cta, onCta, icon = "inbox" }: {
  icon?: string; title: string; subtitle: string; cta?: string; onCta?: () => void;
}) {
  return (
    <Empty
      icon={icon}
      title={title}
      body={subtitle}
      action={cta && onCta ? (
        <button type="button" className="btn accent sm" onClick={onCta}>
          <TplIcon name="plus" size={15} /> {cta}
        </button>
      ) : null}
    />
  );
}

function InfoField({ label, value, href, onClick }: { label: string; value?: string | null; icon?: any; href?: string; onClick?: () => void }) {
  if (!value) return null;
  const content = onClick ? (
    <button type="button" onClick={onClick} className="lp-link" style={{ textAlign: "left", overflowWrap: "anywhere" }}>
      {value}
    </button>
  ) : href ? (
    <a href={href} className="lp-link">{value}</a>
  ) : (
    value
  );
  return (
    <div>
      <dt>{label}</dt>
      <dd>{content}</dd>
    </div>
  );
}

function KvRows({ rows }: { rows: Array<{ label: string; value: React.ReactNode; danger?: boolean }> }) {
  return (
    <ul className="lp-rows">
      {rows.map((row) => (
        <li key={row.label} className="lp-row">
          <span className="muted">{row.label}</span>
          <b style={row.danger ? { color: "var(--red)" } : undefined}>{row.value}</b>
        </li>
      ))}
    </ul>
  );
}

const DEAL_TONE: Record<string, string> = { COMPLETED: "green", ON_HOLD: "amber", CANCELLED: "red" };
const PRIORITY_TONE_CD: Record<string, string> = { High: "red", Medium: "amber", Low: "green" };
// ── Main Component ──────────────────────────────────────────────────
const ClientDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  const canUploadDocuments = useCanPerformAction("files", "create");
  const canCreateDeals = useCanPerformAction("projects", "create");
  const canUpdateClient = useCanPerformAction("clients", "update");
  const canCreateTasks = useCanPerformAction("tasks", "create");
  const canCreateInvoices = useCanPerformAction("invoices", "create");
  const [client, setClient] = useState<ClientData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [clientLoadError, setClientLoadError] = useState<string | null>(null);
  const [relatedLeadId, setRelatedLeadId] = useState<string | null>(null);
  const [relatedLeadConvertedAt, setRelatedLeadConvertedAt] = useState<string | null>(null);
  const [relatedLeadSummary, setRelatedLeadSummary] = useState<RelatedLeadSummary | null>(null);

  // Notes
  const [internalNotes, setInternalNotes] = useState("");
  const [newNote, setNewNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [showNoteForm, setShowNoteForm] = useState(false);

  // Tasks
  const [tasks, setTasks] = useState<ClientTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);

  // Deals, Documents, Emails, Invoices
  const [deals, setDeals] = useState<any[]>([]);
  const [loadingDeals, setLoadingDeals] = useState(false);
  const [documents, setDocuments] = useState<any[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState(false);
  const [emails, setEmails] = useState<any[]>([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);

  // Task Modal
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDate, setNewTaskDate] = useState("");
  const [newTaskPriority, setNewTaskPriority] = useState<"High" | "Medium" | "Low">("Medium");
  const [savingTask, setSavingTask] = useState(false);

  // More actions dropdown
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showComposeEmail, setShowComposeEmail] = useState(false);

  // ── Data Fetching ───────────────────────────────────────────────
  const fetchClient = useCallback(async () => {
    try {
      setIsLoading(true);
      setClientLoadError(null);
      const data = await getClientById(id!) as any;
      if (data) { setClient(data); setInternalNotes(data.internalNotes || ""); }
      else setClientLoadError("This organization could not be found.");
    } catch (error: any) {
      console.error("Error fetching client:", error);
      setClientLoadError(
        error?.response?.status === 404
          ? "This organization could not be found. It may have been deleted."
          : error?.response?.data?.message || "Check your connection and try again.",
      );
    }
    finally { setIsLoading(false); }
  }, [id]);

  const fetchRelatedLead = useCallback(async () => {
    try {
      const leads = await getLeads({ convertedToClientId: id!, limit: 1, sortBy: "createdAt", sortOrder: "desc" }) as any[];
      const relatedLead = Array.isArray(leads) ? leads[0] : null;
      setRelatedLeadId(relatedLead?.id || null);
      setRelatedLeadConvertedAt(relatedLead?.convertedAt || null);
      setRelatedLeadSummary(relatedLead ? {
        id: relatedLead.id,
        convertedAt: relatedLead.convertedAt || null,
        leadSource: relatedLead.leadSource || null,
        name: `${relatedLead.firstName || ""} ${relatedLead.lastName || ""}`.trim() || relatedLead.companyName || "Converted lead",
      } : null);
    } catch {
      setRelatedLeadId(null);
      setRelatedLeadConvertedAt(null);
      setRelatedLeadSummary(null);
    }
  }, [id]);

  const fetchTasks = useCallback(async () => {
    try {
      setLoadingTasks(true);
      const [directTasks, projectTasks] = await Promise.all([
        getTasks({ clientId: id!, limit: 100 }) as Promise<any[]>,
        Promise.all(
          deals
            .map((deal) => deal?.id)
            .filter(Boolean)
            .map((projectId) => getTasks({ projectId, limit: 100 }) as Promise<any[]>),
        ),
      ]);

      const data = dedupeById([...(Array.isArray(directTasks) ? directTasks : []), ...projectTasks.flat()]);
      const sortedTasks = [...data].sort((a: any, b: any) => {
        const aTime = a?.dueDate || a?.updatedAt || a?.createdAt;
        const bTime = b?.dueDate || b?.updatedAt || b?.createdAt;
        return new Date(aTime || 0).getTime() - new Date(bTime || 0).getTime();
      });

      setTasks(sortedTasks.map((t: any) => ({
        id: t.id, title: t.title,
        dueDate: t.dueDate ? new Date(t.dueDate).toLocaleDateString() : "No Date",
        completed: t.status === "DONE" || t.status === "COMPLETED",
        priority: mapPriority(t.priority),
      })));
    } catch (error) {
      console.error("Failed to load customer tasks", error);
    } finally { setLoadingTasks(false); }
  }, [deals, id]);

  const fetchDeals = useCallback(async () => {
    try {
      setLoadingDeals(true);
      const [clientProjects, leadProjects] = await Promise.all([
        getProjects({ clientId: id!, limit: 100 }),
        relatedLeadId ? getProjects({ leadId: relatedLeadId, limit: 100 }) : Promise.resolve([]),
      ]);
      setDeals(sortByNewest(dedupeById([...(clientProjects || []), ...(leadProjects || [])]), "updatedAt", "createdAt"));
    }
    catch (error) {
      console.error("Failed to load customer deals", error);
    } finally { setLoadingDeals(false); }
  }, [id, relatedLeadId]);

  const fetchDocuments = useCallback(async () => {
    try {
      setLoadingDocs(true);
      setDocsError(false);
      setDocuments([]);
      const [clientDocs, leadDocs] = await Promise.all([
        getFiles({ clientId: id!, limit: 100 }),
        relatedLeadId ? getFiles({ leadId: relatedLeadId, limit: 100 }) : Promise.resolve([]),
      ]);
      setDocuments(sortByNewest(dedupeById([...(Array.isArray(clientDocs) ? clientDocs : []), ...(Array.isArray(leadDocs) ? leadDocs : [])]), "createdAt", "updatedAt"));
    }
    catch (error) {
      console.error("Failed to load customer documents", error);
      setDocsError(true);
    } finally { setLoadingDocs(false); }
  }, [id, relatedLeadId]);

  const fetchEmails = useCallback(async () => {
    try {
      setLoadingEmails(true);
      const [clientEmails, leadEmails] = await Promise.all([
        getEmails({ clientId: id!, limit: 50 }),
        relatedLeadId ? getEmails({ leadId: relatedLeadId, limit: 50 }) : Promise.resolve([]),
      ]);
      setEmails(sortByNewest(dedupeById([...(Array.isArray(clientEmails) ? clientEmails : []), ...(Array.isArray(leadEmails) ? leadEmails : [])]), "sentAt", "receivedAt", "createdAt"));
    }
    catch (error) {
      console.error("Failed to load customer emails", error);
    } finally { setLoadingEmails(false); }
  }, [id, relatedLeadId]);

  const fetchInvoices = useCallback(async () => {
    try {
      setLoadingInvoices(true);
      const [invoiceData, subscriptionData, paymentData] = await Promise.all([
        getInvoices({ clientId: id! }),
        getSubscriptions({ clientId: id! }),
        getPayments({ clientId: id! }),
      ]);
      setInvoices(Array.isArray(invoiceData) ? invoiceData : []);
      setSubscriptions(Array.isArray(subscriptionData?.data) ? subscriptionData.data : []);
      setPayments(Array.isArray(paymentData) ? paymentData : []);
    }
    catch (error) {
      console.error("Failed to load customer billing history", error);
    } finally { setLoadingInvoices(false); }
  }, [id]);

  useEffect(() => {
    fetchClient();
    fetchRelatedLead();
  }, [fetchClient, fetchRelatedLead]);

  useEffect(() => {
    fetchDeals();
    fetchDocuments();
    fetchEmails();
    fetchInvoices();
  }, [fetchDeals, fetchDocuments, fetchEmails, fetchInvoices]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // ── Actions ─────────────────────────────────────────────────────
  const handleAddNote = async () => {
    if (!newNote.trim()) return;
    setSavingNote(true);
    try {
      const updated = internalNotes ? `${newNote.trim()}\n\n---\n\n${internalNotes}` : newNote.trim();
      await updateClient(id!, { internalNotes: updated });
      setInternalNotes(updated); setNewNote(""); setShowNoteForm(false);
      toast({ title: "Note Saved", description: "Your note has been saved." });
    } catch {
      toast({ title: "Error", description: "Failed to save note.", variant: "destructive" });
    } finally { setSavingNote(false); }
  };

  const toggleTask = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const newStatus = task.completed ? "TODO" : "DONE";
    setTasks(tasks.map(t => t.id === taskId ? { ...t, completed: !t.completed } : t));
    try { await updateTask(taskId, { status: newStatus }); } catch {
      setTasks(tasks.map(t => t.id === taskId ? { ...t, completed: task.completed } : t));
      toast({ title: "Error", description: "Failed to update task.", variant: "destructive" });
    }
  };

  const handleAddTask = async () => {
    if (!newTaskTitle.trim()) {
      toast({ title: "Task title required", description: "Enter a task title before saving.", variant: "destructive" });
      return;
    }
    setSavingTask(true);
    try {
      await createTask({ title: newTaskTitle, dueDate: newTaskDate || undefined, priority: newTaskPriority.toUpperCase(), clientId: id, status: "TODO" });
      setNewTaskTitle(""); setNewTaskDate(""); setNewTaskPriority("Medium"); setIsTaskModalOpen(false);
      toast({ title: "Task Created" }); fetchTasks();
    } catch {
      toast({ title: "Error", description: "Failed to create task.", variant: "destructive" });
    } finally { setSavingTask(false); }
  };

  // ── Render ──────────────────────────────────────────────────────
  if (isLoading) return (
    <TplPage root="lp-page client-detail-page">
      <Card>
        <TplLoading rows={5} />
      </Card>
    </TplPage>
  );
  if (!client) return (
    <TplPage root="lp-page client-detail-page" testId="client-detail-page">
      <div>
        <button type="button" className="link-btn" onClick={() => navigate('/client-list')}>
          <TplIcon name="arrowLeft" size={14} /> Organizations
        </button>
      </div>
      <Card>
        <TplError
          title="Organization could not be loaded."
          body={clientLoadError || "Check your connection and try again."}
          onRetry={() => void fetchClient()}
        />
      </Card>
    </TplPage>
  );

  const address = buildAddress(client);
  const tags = normalizeTags(client.tags);
  const ownerName = formatAssignedOwner(client.assignedOwner);
  const statusLabel = toStatusLabel(client.status);
  const typeLabel = toClientTypeLabel(client.clientType);
  const openTasks = tasks.filter(t => !t.completed).length;
  const totalRevenue = Number(client.totalRevenue) || 0;
  const paidInvoices = invoices.filter((i: any) => (i.status || '').toUpperCase() === 'PAID');
  const overdueInvoices = invoices.filter((i: any) => (i.status || '').toUpperCase() === 'OVERDUE');
  const openInvoices = invoices.filter((i: any) => !['PAID', 'CANCELLED'].includes((i.status || '').toUpperCase()));
  const outstandingAmount = openInvoices.reduce((s: number, i: any) => s + (Number(i.amountDue) || Number(i.total) || 0) - (Number(i.amountPaid) || 0), 0);
  const lastEmail = emails.length > 0 ? emails[0] : null;
  const lastContactedDate = lastEmail?.sentAt ? new Date(lastEmail.sentAt).toLocaleDateString() : null;
  const activityHighlights = [
    relatedLeadSummary ? {
      id: "lead-conversion",
      title: "Lead converted into organization",
      description: `${relatedLeadSummary.name} was converted into this organization record.`,
      date: fmtDate(relatedLeadSummary.convertedAt || client.createdAt),
      actionLabel: "Open Lead",
      action: () => navigate(`/leads/${relatedLeadSummary.id}`),
    } : null,
    (client.leadSource || relatedLeadSummary?.leadSource) ? {
      id: "lead-source",
      title: "Organization source recorded",
      description: `This organization came from ${client.leadSource || relatedLeadSummary?.leadSource}.`,
      date: fmtDate(client.createdAt),
    } : null,
  ].filter(Boolean) as Array<{
    id: string;
    title: string;
    description: string;
    date: string;
    actionLabel?: string;
    action?: () => void;
  }>;

  return (
    <TplPage root="lp-page client-detail-page" testId="client-detail-page" style={{ paddingBottom: isMobile ? 96 : 0 }}>
      <div>
        <button type="button" className="link-btn" onClick={() => navigate('/client-list')}>
          <TplIcon name="arrowLeft" size={14} /> Organizations
        </button>
      </div>
      <PageHead
        eyebrow={`Organization since ${fmtDate(client.createdAt)}${ownerName ? ` · Assigned to ${ownerName}` : ""}`}
        title={client.clientName}
      >
        {client.primaryPhone ? (
          <a href={`tel:${client.primaryPhone}`} className="btn outline">
            <TplIcon name="phone" size={16} /> Call
          </a>
        ) : null}
        <button type="button" className="btn outline" onClick={() => setShowComposeEmail(true)}>
          <TplIcon name="mail" size={16} /> Email
        </button>
        <WhatsAppActionButton contactName={client.clientName} phoneNumber={client.primaryPhone} className="btn outline" />
        {canUpdateClient ? (
          <button type="button" className="btn outline" onClick={() => setShowNoteForm(true)}>
            <TplIcon name="note" size={16} /> Add Note
          </button>
        ) : null}
        {canCreateDeals ? (
          <button type="button" className="btn accent" onClick={() => navigate(`/deals?create=1&clientId=${encodeURIComponent(id || "")}`)}>
            <TplIcon name="dollar" size={16} /> Create Deal
          </button>
        ) : null}
        <Menu
          label="More actions"
          items={[
            ...(canUpdateClient ? [{ label: "Edit Organization", icon: "edit", run: () => navigate(`/client-list/${id}/edit`) }] : []),
            { label: "View on Map", icon: "pin", run: () => window.open(`https://maps.google.com/?q=${encodeURIComponent(address)}`, '_blank') },
          ]}
        />
      </PageHead>

      {/* KPI STATS ROW */}
      <KpiRow
        cards={[
          { id: "deals", label: "Total Deals", icon: "briefcase", value: deals.length, note: "Linked to this account", color: "var(--accent)", onClick: () => navigate('/deals') },
          { id: "tasks", label: "Open Tasks", icon: "check", value: openTasks, note: `${tasks.length} tasks in total`, color: "var(--amber)", ring: tasks.length ? openTasks / tasks.length : 0 },
          { id: "revenue", label: "Total Revenue", icon: "dollar", value: totalRevenue, fmt: (n) => fmtCurrency(n), note: `${paidInvoices.length} paid invoices`, color: "var(--green)" },
          { id: "last", label: "Last Contacted", icon: "clock", value: 0, display: lastContactedDate || "Never", note: lastEmail ? "Last email sent" : "No emails yet", color: lastContactedDate ? "var(--blue)" : "var(--red)" },
        ]}
      />

      <div className="lp-detail">
        {/* Profile + contact (drawer header pattern as a page column) */}
        <div className="lp-stack">
          <Card d={160}>
            <div className="lp-profile">
              <TAvatar name={client.clientName} hue={hueOf(client.clientName)} size={72} />
              <h2>{client.clientName}</h2>
              <p>{client.contactName || client.primaryEmail || typeLabel}</p>
              <div className="lp-chips">
                <Chip tone="muted">{typeLabel}</Chip>
                <Chip tone={statusLabel === 'Active' ? "green" : "red"} dot>
                  {statusLabel}
                </Chip>
                {client.doNotContact ? <Chip tone="red">DNC</Chip> : null}
              </div>
            </div>
            <CardHeader title="Contact Information" actionLabel={canUpdateClient ? "Edit" : undefined} action={canUpdateClient ? () => navigate(`/client-list/${id}/edit`) : undefined} />
            <dl className="lp-kv">
              <InfoField label="Primary Email" value={client.primaryEmail} onClick={() => setShowComposeEmail(true)} />
              <InfoField label="Contact Person" value={client.contactName} />
              <InfoField label="Primary Phone" value={fmtPhone(client.primaryPhone)} href={`tel:${client.primaryPhone}`} />
              <InfoField label="Direct Line" value={fmtPhone(client.directPhone)} href={client.directPhone ? `tel:${client.directPhone}` : undefined} />
              <InfoField label="Alternate Phone" value={fmtPhone(client.secondaryPhone)} href={client.secondaryPhone ? `tel:${client.secondaryPhone}` : undefined} />
              <InfoField label="Preferred Contact" value={client.preferredContactMethod} />
              <InfoField label="Best Time to Contact" value={client.bestTimeToContact} />
            </dl>
            {address ? (
              <div className="lp-quote">
                <small>Address</small>
                <p>{address}</p>
                <a href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer" className="lp-link" style={{ fontSize: 12.5 }}>
                  View on Map ↗
                </a>
              </div>
            ) : null}
          </Card>

          {/* Lead & Source Tracking */}
          <DashCard delay={220}>
            <CardHeader title="Lead & Source" actionLabel={canUpdateClient ? "Edit" : undefined} action={canUpdateClient ? () => navigate(`/client-list/${id}/edit`) : undefined} />
            <KvRows
              rows={[
                { label: "Lead Source", value: client.leadSource || "—" },
                { label: "Category", value: client.clientCategory || "—" },
                { label: "Budget Range", value: client.budgetRange || "—" },
                { label: "Urgency Level", value: client.urgencyLevel || "—" },
                { label: "Lifecycle Stage", value: client.lifecycleStage || "—" },
                { label: "Conversion Date", value: fmtDate(relatedLeadConvertedAt || client.createdAt) },
              ]}
            />
            {tags.length > 0 && (
              <div className="lp-chips" style={{ margin: "14px 0 0" }}>
                {tags.map((tag, i) => (
                  <Chip key={i} tone="accent">
                    {tag}
                  </Chip>
                ))}
              </div>
            )}
          </DashCard>
        </div>

        <div className="lp-cards">
          {/* Deals */}
          <DashCard delay={280}>
            <CardHeader title="Deals" count={deals.length} actionLabel="View All" action={() => navigate('/deals')} />
            {loadingDeals ? (
              <TplLoading rows={3} />
            ) : deals.length === 0 ? (
              <EmptyState icon="dollar" title="No deals yet" subtitle="Create your first deal to start tracking revenue" cta={canCreateDeals ? "Create New Deal" : undefined} onCta={canCreateDeals ? () => navigate(`/deals?create=1&clientId=${encodeURIComponent(id || "")}`) : undefined} />
            ) : (
              <ul className="lp-rows">
                {deals.slice(0, 4).map((deal: any) => {
                  const status = (deal.status || 'IN_PROGRESS').toUpperCase();
                  const label = status === 'IN_PROGRESS' ? 'In Progress' : status === 'ON_HOLD' ? 'On Hold' : status.charAt(0) + status.slice(1).toLowerCase();
                  return (
                    <li key={deal.id}>
                      <button type="button" className="lp-row" onClick={() => navigate(`/deals?dealId=${encodeURIComponent(deal.id)}`)}>
                        <span>
                          <strong>{deal.name || deal.Name}</strong>
                          <small>
                            {[(deal.budget || deal.Budget) ? fmtCurrency(Number(deal.budget || deal.Budget)) : null, (deal.dueDate || deal.DueDate) ? fmtDate(deal.dueDate || deal.DueDate) : null].filter(Boolean).join(" · ") || "—"}
                          </small>
                        </span>
                        <Chip tone={DEAL_TONE[status] || "blue"} dot>
                          {label}
                        </Chip>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </DashCard>

          {/* Tasks */}
          <DashCard delay={340}>
            <CardHeader title="Tasks" count={tasks.length} actionLabel="View All" action={() => navigate('/tasks')} />
            {loadingTasks ? (
              <TplLoading rows={3} />
            ) : tasks.length === 0 ? (
              <EmptyState icon="check" title="No tasks yet" subtitle="Create a task to keep track of to-dos" cta={canCreateTasks ? "Add New Task" : undefined} onCta={canCreateTasks ? () => setIsTaskModalOpen(true) : undefined} />
            ) : (
              <>
                <ul className="lp-rows">
                  {tasks.slice(0, 4).map((task) => (
                    <li key={task.id} className="lp-row">
                      <TCheckbox checked={task.completed} onChange={() => toggleTask(task.id)} label={`Complete ${task.title}`} />
                      <span>
                        <strong style={task.completed ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{task.title}</strong>
                        <small>Due {task.dueDate || "—"}</small>
                      </span>
                      <Chip tone={PRIORITY_TONE_CD[task.priority] || "muted"}>{task.priority}</Chip>
                    </li>
                  ))}
                </ul>
                {canCreateTasks && (
                  <button type="button" className="lane-add" style={{ width: "100%", marginTop: 8 }} onClick={() => setIsTaskModalOpen(true)}>
                    <TplIcon name="plus" size={15} stroke={2.4} /> Add New Task
                  </button>
                )}
              </>
            )}
          </DashCard>

          {/* Financial Summary */}
          <DashCard delay={400}>
            <CardHeader title="Financial Summary" actionLabel="View Details" action={() => navigate('/invoice')} />
            <KvRows
              rows={[
                { label: "Total Revenue", value: fmtCurrency(totalRevenue, client.currency) },
                { label: "Open Invoices", value: openInvoices.length.toString() },
                { label: "Subscriptions", value: subscriptions.length.toString() },
                { label: "Payments", value: payments.length.toString() },
                { label: "Overdue Invoices", value: overdueInvoices.length.toString(), danger: overdueInvoices.length > 0 },
                { label: "Outstanding Amount", value: fmtCurrency(outstandingAmount, client.currency), danger: outstandingAmount > 0 },
                { label: "Lifetime Value", value: fmtCurrency(totalRevenue + paidInvoices.reduce((s: number, i: any) => s + (Number(i.total) || 0), 0), client.currency) },
              ]}
            />
            {canCreateInvoices ? (
              <button type="button" className="lane-add" style={{ width: "100%", marginTop: 8 }} onClick={() => navigate(`/invoice/create?clientId=${encodeURIComponent(id || "")}`)}>
                <TplIcon name="plus" size={15} stroke={2.4} /> Create Invoice
              </button>
            ) : null}
          </DashCard>

          {/* Company Profile */}
          <DashCard delay={460}>
            <CardHeader title="Company Profile" actionLabel={canUpdateClient ? "Edit" : undefined} action={canUpdateClient ? () => navigate(`/client-list/${id}/edit`) : undefined} />
            {!client.industry && !client.website && !client.noOfEmployees && !client.lifecycleStage ? (
              <EmptyState icon="building" title="No company profile" subtitle="Add industry, website, lifecycle, and account ownership details" cta="Add Company Profile" onCta={() => navigate(`/client-list/${id}/edit`)} />
            ) : (
              <dl className="lp-kv">
                <InfoField label="Website" value={client.website} href={client.website ? (/^https?:\/\//i.test(client.website) ? client.website : `https://${client.website}`) : undefined} />
                <InfoField label="Industry" value={client.industry} />
                <InfoField label="Company Size" value={client.noOfEmployees} />
                <InfoField label="Territory" value={client.territory} />
                <InfoField label="Lifecycle Stage" value={client.lifecycleStage?.replace(/_/g, " ")} />
                <InfoField label="Account Manager" value={ownerName || undefined} />
                <InfoField label="Lead Source" value={client.leadSource} />
                <InfoField label="Category" value={client.clientCategory} />
              </dl>
            )}
          </DashCard>

          {/* Account Engagement */}
          <DashCard delay={520}>
            <CardHeader title="Account Engagement" actionLabel="Open Calendar" action={() => navigate('/calendar')} />
            <ul className="lp-rows">
              {[
                { label: "Open tasks", icon: "check", value: openTasks.toString(), helper: openTasks > 0 ? "Follow-ups waiting" : "No pending follow-ups", action: () => navigate('/tasks') },
                { label: "Active deals", icon: "briefcase", value: deals.length.toString(), helper: deals.length > 0 ? "Opportunities in progress" : "No linked deals yet", action: () => navigate('/deals') },
                { label: "Documents", icon: "file", value: documents.length.toString(), helper: documents.length > 0 ? "Files linked to this account" : "No linked documents", action: () => navigate(`/documents?linkedEntityType=Client&linkedEntityId=${id}`) },
                { label: "Open invoices", icon: "receipt", value: openInvoices.length.toString(), helper: outstandingAmount > 0 ? `${fmtCurrency(outstandingAmount, client.currency)} outstanding` : "No outstanding balance", action: () => navigate('/invoice') },
              ].map((row) => (
                <li key={row.label}>
                  <button type="button" className="lp-row" onClick={row.action}>
                    <span className="lp-ic">
                      <TplIcon name={row.icon} size={16} />
                    </span>
                    <span>
                      <strong>{row.label}</strong>
                      <small>{row.helper}</small>
                    </span>
                    <b>{row.value}</b>
                  </button>
                </li>
              ))}
            </ul>
            <div className="lp-chips" style={{ margin: "12px 0 0" }}>
              {canCreateTasks ? (
                <button type="button" className="btn soft sm" onClick={() => setIsTaskModalOpen(true)}>
                  <TplIcon name="plus" size={14} /> Add Task
                </button>
              ) : null}
              <button type="button" className="btn soft sm" onClick={() => setShowComposeEmail(true)}>
                <TplIcon name="mail" size={14} /> Email Contact
              </button>
            </div>
          </DashCard>

          {/* Documents */}
          <DashCard delay={580}>
            <CardHeader title="Documents" count={docsError ? undefined : documents.length} />
            {loadingDocs ? (
              <TplLoading rows={3} />
            ) : docsError ? (
              <TplError title="Documents could not be loaded." onRetry={() => void fetchDocuments()} />
            ) : documents.length === 0 ? (
              <EmptyState icon="file" title="No documents uploaded" subtitle="Upload certificates, contracts, and files" cta={canUploadDocuments ? "Upload Document" : undefined} onCta={canUploadDocuments ? () => navigate(`/documents?linkedEntityType=Client&linkedEntityId=${encodeURIComponent(id || "")}&upload=1`) : undefined} />
            ) : (
              <ul className="lp-rows">
                {documents.slice(0, 4).map((doc: any) => {
                  const ext = doc.extension || doc.name?.split('.').pop() || '';
                  const sizeKb = doc.size ? (Number(doc.size) / 1024).toFixed(1) : '—';
                  return (
                    <li key={doc.id} className="lp-row">
                      <span className="lp-ic">
                        <TplIcon name="file" size={16} />
                      </span>
                      <span>
                        <strong>{doc.originalName || doc.name}</strong>
                        <small>{sizeKb} KB · {ext.toUpperCase()} · {doc.createdAt ? new Date(doc.createdAt).toLocaleDateString() : ''}</small>
                      </span>
                      <a href={getDownloadUrl(doc.id)} target="_blank" rel="noreferrer" className="icon-btn sm" aria-label={`Download ${doc.originalName || doc.name}`}>
                        <TplIcon name="download" size={15} />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </DashCard>

          {/* Recent Activity / Timeline */}
          <DashCard delay={640}>
            <CardHeader title="Recent Activity" />
            {activityHighlights.length > 0 ? (
              <div className="lp-stack" style={{ gap: 10, marginBottom: 14 }}>
                {activityHighlights.map((item) => (
                  <TplNotice
                    key={item.id}
                    tone="accent"
                    action={item.action ? (
                      <button type="button" className="btn ghost sm" onClick={item.action}>
                        {item.actionLabel || "Open"}
                      </button>
                    ) : null}
                  >
                    <strong>{item.title}</strong> — {item.description} <span className="muted">({item.date})</span>
                  </TplNotice>
                ))}
              </div>
            ) : null}
            <div className="lp-scroll">
              <ActivityTimeline entityType="Client" entityId={id!} />
            </div>
          </DashCard>

          {/* Notes */}
          <DashCard delay={700}>
            <CardHeader title="Internal Notes" actionLabel={canUpdateClient ? "+ Add Note" : undefined} action={canUpdateClient ? () => setShowNoteForm(!showNoteForm) : undefined} />
            {showNoteForm && (
              <div className="lp-note-box">
                <textarea className="input" rows={4} placeholder="Type your note here..." value={newNote} onChange={(e) => setNewNote(e.target.value)} autoFocus />
                <div className="lp-chips" style={{ margin: 0 }}>
                  <button type="button" className="btn ghost sm" onClick={() => setShowNoteForm(false)}>Cancel</button>
                  <button type="button" className="btn accent sm" onClick={handleAddNote} disabled={savingNote || !newNote.trim()}>
                    {savingNote ? "Saving..." : "Save Note"}
                  </button>
                </div>
              </div>
            )}
            {!internalNotes && !showNoteForm ? (
              <EmptyState icon="note" title="No notes yet" subtitle="Add a note to keep track of important information" cta={canUpdateClient ? "Add Note" : undefined} onCta={canUpdateClient ? () => setShowNoteForm(true) : undefined} />
            ) : internalNotes ? (
              <ul className="lp-notes">
                {internalNotes.split('\n\n---\n\n').map((note, index) => (
                  <li key={index}>
                    <p>{note}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </DashCard>
        </div>
      </div>

      {/* TASK MODAL (template Modal) */}
      <Modal
        open={isTaskModalOpen}
        onClose={() => setIsTaskModalOpen(false)}
        title="Add New Task"
        icon="check"
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setIsTaskModalOpen(false)}>Cancel</button>
            <button type="button" className="btn accent" onClick={handleAddTask} disabled={savingTask || !newTaskTitle.trim()} title={!newTaskTitle.trim() ? "Enter a task title first" : undefined}>
              {savingTask ? "Saving…" : "Add Task"}
            </button>
          </>
        }
      >
        <div className="form">
          <Field label="Task Title">
            <input className="input" placeholder="Enter task description..." value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} autoFocus={isTaskModalOpen} />
          </Field>
          <div className="field-row">
            <Field label="Due Date">
              <input className="input" type="date" value={newTaskDate} onChange={(e) => setNewTaskDate(e.target.value)} />
            </Field>
            <Field label="Priority">
              <TSelect
                block
                label="Priority"
                value={newTaskPriority}
                onChange={(value: "High" | "Medium" | "Low") => setNewTaskPriority(value)}
                options={[
                  { value: "High", label: "High" },
                  { value: "Medium", label: "Medium" },
                  { value: "Low", label: "Low" },
                ]}
              />
            </Field>
          </div>
        </div>
      </Modal>
      {isMobile && (
        <div className="bulkbar lp-mobile-bulk">
          {client.primaryPhone ? (
            <a href={`tel:${client.primaryPhone}`} className="btn outline" style={{ flex: 1 }}>
              <TplIcon name="phone" size={15} /> Call
            </a>
          ) : (
            <button type="button" className="btn outline" style={{ flex: 1 }} disabled>
              <TplIcon name="phone" size={15} /> Call
            </button>
          )}
          <button type="button" className="btn outline" style={{ flex: 1 }} onClick={() => setShowComposeEmail(true)}>
            <TplIcon name="mail" size={15} /> Email
          </button>
          {canUpdateClient && (
            <button type="button" className="btn accent" style={{ flex: 1 }} onClick={() => navigate(`/client-list/${id}/edit`)}>
              <TplIcon name="edit" size={15} /> Edit
            </button>
          )}
        </div>
      )}
      <ComposeEmailSheet
        isOpen={showComposeEmail}
        onClose={() => setShowComposeEmail(false)}
        defaultRecipientEmail={client.primaryEmail}
        defaultRecipientName={client.clientName}
        clientId={client.id}
        onSent={fetchEmails}
      />
    </TplPage>
  );
};
export default ClientDetailPage;
