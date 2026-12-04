import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { WorkspaceThemeToggle } from "@/components/WorkspaceThemeToggle";
import { NotificationBell } from "@/components/NotificationBell";
import { useWorkspaceProfile } from "@/components/useWorkspaceProfile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  ChevronDown,
  Download,
  LayoutGrid,
  Mail,
  MessageSquare,
  Plus,
  RotateCw,
  Save,
  Search,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
} from "lucide-react";

interface WorkspaceCommandBarProps {
  onOpenSearch: () => void;
  onCreate: () => void;
  onSave: () => void;
  onExport: () => void;
}

// Sales CRM route copy — same command-bar anatomy as the reference design, with
// sales wording/paths. Create/save/export actions flow through the app-level
// shortcut handlers (resolveCreateRoute + UI action registry), so every button
// keeps working on pages that do not listen for custom events yet.
const routeCopy = (pathname: string) => {
  const path = pathname || "/dashboard";

  if (path === "/dashboard") return { placeholder: "Search leads, deals, invoices...", action: "Create Deal", intent: "create" as const, primaryEvent: "zodo:dashboard-create", priorityEvent: "zodo:dashboard-priority" };
  if (path.startsWith("/leads/sources/forms")) return { placeholder: "Search forms, leads, sources...", action: "Create Form", intent: "create" as const, primaryEvent: "zodo:forms-create" };
  if (path.startsWith("/leads/sources")) return { placeholder: "Search lead sources, channels...", action: "Add Lead Source", intent: "create" as const, primaryEvent: "zodo:lead-sources-create" };
  if (path.startsWith("/leads")) return { placeholder: "Search leads, contacts, companies...", action: "Add Lead", intent: "create" as const, primaryEvent: "zodo:leads-create", priorityEvent: "zodo:leads-priority" };
  if (path.startsWith("/pipeline")) return { placeholder: "Search tasks, deals, leads...", action: "Add Task", intent: "create" as const, primaryEvent: "zodo:pipeline-create", priorityEvent: "zodo:pipeline-priority" };
  if (path.startsWith("/contacts")) return { placeholder: "Search contacts, companies...", action: "Add Contact", intent: "create" as const };
  if (path.startsWith("/organizations")) return { placeholder: "Search organizations, contacts...", action: "Add Organization", intent: "create" as const, primaryEvent: "zodo:organizations-create" };
  if (path.startsWith("/deals")) return { placeholder: "Search deals, leads, invoices...", action: "Create Deal", intent: "create" as const };
  if (path.startsWith("/notes")) return { placeholder: "Search notes, leads, deals...", action: "New Note", intent: "create" as const, primaryEvent: "zodo:notes-create" };
  if (path.startsWith("/tasks")) return { placeholder: "Search tasks, deals, leads...", action: "Add Task", intent: "create" as const, primaryEvent: "zodo:tasks-create" };
  if (path.startsWith("/calendar")) return { placeholder: "Search events, meetings, calls...", action: "Add Event", intent: "create" as const, priorityEvent: "zodo:calendar-priority" };
  if (path.startsWith("/meetings")) return { placeholder: "Search meetings, leads, contacts...", action: "New Meeting", intent: "create" as const };
  if (path.startsWith("/calls")) return { placeholder: "Search calls, leads, contacts...", action: "New Call", intent: "create" as const, primaryEvent: "zodo:calls-create" };
  if (path.startsWith("/inspections")) return { placeholder: "Search inspections, leads...", action: "New Inspection", intent: "create" as const };
  if (path.startsWith("/time-tracking")) return { placeholder: "Search time entries, tasks...", action: "Add Time Entry", intent: "create" as const };
  if (path.startsWith("/sequences")) return { placeholder: "Search sequences, emails...", action: "New Sequence", intent: "create" as const, primaryEvent: "zodo:sequences-create" };
  if (path.startsWith("/email-templates")) return { placeholder: "Search templates, emails...", action: "New Template", intent: "create" as const, primaryEvent: "zodo:email-templates-create" };
  if (path.startsWith("/proposals") || path.startsWith("/quotes")) return { placeholder: "Search proposals, leads, deals...", action: "New Proposal", intent: "create" as const };
  if (path.startsWith("/contracts")) return { placeholder: "Search contracts, leads, deals...", action: "New Contract", intent: "create" as const };
  if (path === "/invoice/create") return {
    placeholder: "",
    action: "",
    intent: "create" as const,
    hideSearch: true,
    hideAction: true,
    showPriority: false,
  };
  if (path === "/invoice" || path === "/invoice/list") return {
    placeholder: "Search invoices, clients, or payments...",
    action: "Create Invoice",
    intent: "create" as const,
    showPriority: false,
  };
  if (path.startsWith("/invoice")) return { placeholder: "Search invoices, clients, amounts...", action: "Create Invoice", intent: "create" as const };
  if (path.startsWith("/payments")) return { placeholder: "Search payments, invoices...", action: "Record Payment", intent: "create" as const, primaryEvent: "zodo:payments-create", showPriority: false };
  if (path.startsWith("/bookkeeping")) return { placeholder: "Search transactions, accounts...", action: "Add Transaction", intent: "create" as const, primaryEvent: "zodo:bookkeeping-create", showPriority: false };
  if (path.startsWith("/services")) return { placeholder: "Search services, items...", action: "Add Service", intent: "create" as const, primaryEvent: "zodo:services-create", showPriority: false };
  if (path.startsWith("/subscriptions")) return { placeholder: "Search subscriptions, clients...", action: "New Subscription", intent: "create" as const, primaryEvent: "zodo:subscriptions-create", showPriority: false };
  if (path.startsWith("/pricing-plans")) return { placeholder: "Search pricing plans...", action: "New Plan", intent: "create" as const, primaryEvent: "zodo:pricing-plans-create", showPriority: false };
  if (path.startsWith("/mail")) return { placeholder: "Search emails, contacts, files...", action: "Compose", intent: "create" as const, primaryEvent: "zodo:mail-compose", showPriority: false };
  if (path.startsWith("/chats")) return { placeholder: "Search conversations, messages, contacts...", action: "New Chat", intent: "create" as const, primaryEvent: "zodo:chats-new", showPriority: false };
  if (path.startsWith("/notifications")) return {
    placeholder: "",
    action: "Refresh",
    intent: "refresh" as const,
    primaryEvent: "zodo:notifications-refresh",
    hideSearch: true,
    showPriority: false,
  };
  if (path.startsWith("/documents")) return { placeholder: "Search files and folders...", action: "Upload Document", intent: "create" as const, primaryEvent: "zodo:documents-create", showPriority: false };
  if (path.startsWith("/ai/sales-assistant")) return { placeholder: "Search leads, deals, insights...", action: "New Conversation", intent: "create" as const, showPriority: false };
  if (path.startsWith("/ai/email-generator")) return { placeholder: "Search emails, templates...", action: "Generate Email", intent: "create" as const, showPriority: false };
  if (path.startsWith("/ai/lead-scoring")) return { placeholder: "Search leads, scores...", action: "Run Scoring", intent: "create" as const, showPriority: false };
  if (path.startsWith("/ai/deal-insights")) return { placeholder: "Search deals, insights...", action: "Run Insights", intent: "create" as const, showPriority: false };
  if (path.startsWith("/employees")) return { placeholder: "Search employees, teams, departments...", action: "Add Employee", intent: "create" as const, primaryEvent: "zodo:employees-create", showPriority: false };
  if (path.startsWith("/users")) return {
    placeholder: "Search by name, email or role...",
    action: "Add User",
    intent: "create" as const,
    primaryEvent: "zodo:users-create",
    secondaryAction: "Invite Users",
    secondaryEvent: "zodo:users-invite",
    showPriority: false,
  };
  if (path.startsWith("/roles")) return {
    placeholder: "Search by role name or permission...",
    action: "New Role",
    intent: "create" as const,
    primaryEvent: "zodo:roles-create",
    secondaryAction: "Export",
    secondaryEvent: "zodo:roles-export",
    showPriority: false,
  };
  if (path.startsWith("/profile")) return { placeholder: "Search or type a command...", action: "", intent: "save" as const, hideAction: true, showPriority: false };
  if (path.startsWith("/settings")) return { placeholder: "Search anything...", action: "Save Changes", intent: "save" as const, showPriority: false };
  if (path.includes("integrations")) return { placeholder: "Search integrations, apps...", action: "Connect App", intent: "create" as const, showPriority: false };
  if (path.startsWith("/automation")) return { placeholder: "Search workflows, triggers...", action: "New Workflow", intent: "create" as const, showPriority: false };
  if (path.startsWith("/data-import")) return { placeholder: "Search imports, records...", action: "Import Data", intent: "create" as const, primaryEvent: "zodo:data-import-create", showPriority: false };
  if (path.startsWith("/reports")) return {
    placeholder: "Search by rep, deal, or company...",
    action: "Export CSV",
    intent: "export" as const,
    secondaryAction: "Refresh",
    secondaryEvent: "zodo:reports-refresh",
    showPriority: false,
  };
  if (path.startsWith("/forecast")) return { placeholder: "Search forecasts, deals, reps...", action: "Export Report", intent: "export" as const, showPriority: false };
  if (path.startsWith("/website-analytics")) return { placeholder: "Search pages, campaigns, sources...", action: "Export Report", intent: "export" as const, showPriority: false };
  if (path.startsWith("/help")) return {
    placeholder: "Search help articles...",
    action: "Contact Support",
    intent: "create" as const,
    primaryEvent: "zodo:help-contact",
    showPriority: false,
  };
  if (path.startsWith("/support")) return {
    placeholder: "",
    action: "New Ticket",
    intent: "create" as const,
    primaryEvent: "zodo:support-new-ticket",
    secondaryAction: "Refresh",
    secondaryEvent: "zodo:support-refresh",
    hideSearch: true,
    showPriority: false,
  };
  return { placeholder: "Search leads, deals, invoices...", action: "Create", intent: "create" as const };
};

// Lucide equivalents of the reference Font Awesome glyphs, sized to match each
// command-bar slot. Keeps the shell consistent with the project's icon system.
const secondaryIcon = (action: string): LucideIcon =>
  action === "Export"
    ? Download
    : action === "Refresh"
      ? RotateCw
      : action === "Preferences"
        ? SlidersHorizontal
        : Mail;

export function WorkspaceCommandBar({ onOpenSearch, onCreate, onSave, onExport }: WorkspaceCommandBarProps) {
  const location = useLocation();
  const isCalendar = /^\/calendar(?:\/|$)/.test(location.pathname);
  const isDashboard = /^\/dashboard?$/.test(location.pathname);
  const isLeadPriority = /^\/(?:leads|pipeline)(?:\/|$)/.test(location.pathname);
  const copy = useMemo(() => routeCopy(location.pathname), [location.pathname]);
  const [priority, setPriority] = useState("all");
  const profile = useWorkspaceProfile();
  const hideAction = "hideAction" in copy && copy.hideAction === true;
  const showPriority = !("showPriority" in copy && copy.showPriority === false);
  const currentDate = new Intl.DateTimeFormat("en-CA", { month: "long", day: "numeric" }).format(new Date());

  // Sales pages expose create/save/export through the app-level shortcut
  // registry; custom events stay available for pages that opt in (e.g. Calendar).
  const handleAction = () => {
    if ("primaryEvent" in copy && copy.primaryEvent) {
      window.dispatchEvent(new Event(copy.primaryEvent));
      return;
    }
    if (copy.intent === "save") {
      onSave();
      return;
    }
    if (copy.intent === "export") {
      onExport();
      return;
    }
    if (copy.intent === "refresh") {
      window.dispatchEvent(new Event("zodo:workspace-refresh"));
      return;
    }
    onCreate();
  };

  const PrimaryIcon: LucideIcon =
    copy.intent === "refresh"
      ? RotateCw
      : copy.action === "Save Changes"
        ? Save
        : copy.action === "Contact Support"
          ? MessageSquare
          : copy.intent === "export"
            ? Download
            : Plus;
  const SecondaryIcon: LucideIcon | null =
    "secondaryAction" in copy ? secondaryIcon(copy.secondaryAction) : null;

  return (
    <header
      // No `zodo-crm-v2` here on purpose: that scope re-activates the legacy
      // `.zodo-crm-v2 .header-*` rules, which out-specify the identical
      // `.workspace-command-*` shell styles and collapse the bar. Matches the
      // reference header markup exactly.
      className="top-header al-top-header workspace-command-bar !hidden md:!flex"
      data-testid="workspace-command-bar"
    >
      <button type="button" className="workspace-command-icon" onClick={onOpenSearch} aria-label="Open applications">
        <LayoutGrid size={18} aria-hidden />
      </button>

      <button data-guidance="global-search" type="button" className="header-search workspace-command-search" onClick={onOpenSearch} aria-label={copy.placeholder || "Search workspace"}>
        <Search size={16} aria-hidden />
        <span>{copy.placeholder || "Search workspace..."}</span>
        <span className="shortcut">Ctrl + K</span>
      </button>

      {showPriority ? (
        <label className="header-priority workspace-command-priority">
          <Zap size={14} aria-hidden />
          <select value={priority} onChange={(event) => {
            setPriority(event.target.value);
            if ("priorityEvent" in copy && copy.priorityEvent) window.dispatchEvent(new CustomEvent(copy.priorityEvent, { detail: event.target.value }));
          }} aria-label="Priority filter">
            <option value="all">All Priorities</option>
            {isDashboard ? <>
              <option value="at-risk">At Risk</option><option value="delayed">Delayed</option><option value="on-track">On Track</option><option value="completed">Completed</option>
            </> : isLeadPriority ? <>
              <option value="hot">Hot</option><option value="warm">Warm</option><option value="cold">Cold</option>
            </> : <>
              <option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
            </>}
          </select>
          <ChevronDown size={14} aria-hidden />
        </label>
      ) : null}

      <div className="header-right workspace-command-actions">

      {"secondaryAction" in copy ? (
        <button
          type="button"
          className="workspace-command-secondary"
          aria-label={copy.secondaryAction}
          title={copy.secondaryAction}
          data-shortcut-ignore="true"
          onClick={() => window.dispatchEvent(new Event(copy.secondaryEvent))}
        >
          {SecondaryIcon ? <SecondaryIcon size={15} aria-hidden /> : null}
          <span>{copy.secondaryAction}</span>
        </button>
      ) : null}

      {isCalendar ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="header-create-btn workspace-command-create" aria-label="Add calendar item" data-shortcut-ignore="true">
              <Plus size={15} aria-hidden /><span>Add Event</span><ChevronDown size={14} aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => window.dispatchEvent(new CustomEvent("zodo:calendar-create", { detail: "work" }))}>Add Event</DropdownMenuItem>
            <DropdownMenuItem onClick={() => window.dispatchEvent(new CustomEvent("zodo:calendar-create", { detail: "meeting" }))}>Add Meeting</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : !hideAction ? (
        <button
          type="button"
          className="header-create-btn workspace-command-create"
          aria-label={copy.action}
          title={copy.action}
          data-shortcut-ignore="true"
          onClick={handleAction}
        >
          <PrimaryIcon size={15} aria-hidden />
          <span>{copy.action}</span>
          {copy.intent === "refresh" ? null : <ChevronDown size={14} aria-hidden />}
        </button>
      ) : null}

      </div>

      <time className="workspace-command-date" dateTime={new Date().toLocaleDateString("en-CA")}>{currentDate}</time>

      <WorkspaceThemeToggle />

      <NotificationBell buttonClassName="header-notification workspace-command-notification" />

      <Link to="/profile" className="workspace-command-user" aria-label="Open profile">
        <span className="workspace-command-user-copy">
          <strong className="max-w-40 truncate" title={profile.name}>{profile.name}</strong>
          <small className="max-w-40 truncate" title={profile.role}>{profile.role}</small>
        </span>
        <span className="header-avatar workspace-command-avatar">
          {profile.initials}
          <span className="online-dot" aria-hidden />
        </span>
      </Link>
    </header>
  );
}
