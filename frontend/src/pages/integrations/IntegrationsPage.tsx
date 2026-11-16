import { useCallback, useEffect, useMemo, useState, type ElementType } from "react";
import { ArrowRight, BarChart3, CheckCircle2, CircleDot, Mail, Plug, RefreshCw, Search, Send, Workflow } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getEmailSettings } from "@/features/settings/services/settings-service";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { getWebsiteAnalyticsSites } from "@/features/website-analytics";
import { useHasAnyPermission, useHasPermission } from "@/hooks/usePermissionAccess";

type IntegrationStatus = "configured" | "available" | "unavailable";
type IntegrationItem = {
  id: string;
  name: string;
  category: string;
  description: string;
  status: IntegrationStatus;
  detail: string;
  route?: string;
  action?: string;
  icon: ElementType;
};

const statusStyle: Record<IntegrationStatus, string> = {
  configured: "border-success bg-success text-success",
  available: "border-info bg-info text-info",
  unavailable: "border-warning bg-warning text-warning",
};

const statusLabel: Record<IntegrationStatus, string> = {
  configured: "Settings saved",
  available: "Setup available",
  unavailable: "Check access",
};

const EMAIL_SETTINGS_READ_PERMISSIONS = [
  "settings.view",
  "settings.manage-integrations",
  "emails.view",
  "emails.send",
];

export default function IntegrationsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const canReadEmailSettings = useHasAnyPermission(EMAIL_SETTINGS_READ_PERMISSIONS);
  const canViewLeadSources = useHasPermission("lead-sources.view");
  const canViewWebsiteAnalytics = useHasPermission("website_analytics.view");
  const canLoadAnyStatus = canReadEmailSettings || canViewLeadSources || canViewWebsiteAnalytics;
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [emailStatus, setEmailStatus] = useState<{ smtp: boolean; imap: boolean } | null>(null);
  const [leadSourceCount, setLeadSourceCount] = useState<number | null>(null);
  const [websiteCount, setWebsiteCount] = useState<number | null>(null);

  const loadStatuses = useCallback(async () => {
    setIsLoading(true);
    const [email, leadSources, websites] = await Promise.allSettled([
      canReadEmailSettings ? getEmailSettings() : Promise.resolve(null),
      canViewLeadSources ? getLeadSources({ limit: 100 }) : Promise.resolve(null),
      canViewWebsiteAnalytics ? getWebsiteAnalyticsSites() : Promise.resolve(null),
    ]);
    setEmailStatus(email.status === "fulfilled" && email.value
      ? { smtp: email.value.smtp.configured, imap: email.value.imap.configured }
      : null);
    setLeadSourceCount(leadSources.status === "fulfilled" && leadSources.value
      ? leadSources.value.length
      : null);
    setWebsiteCount(websites.status === "fulfilled" && websites.value
      ? websites.value.length
      : null);
    setIsLoading(false);
  }, [canReadEmailSettings, canViewLeadSources, canViewWebsiteAnalytics]);

  useEffect(() => { void loadStatuses(); }, [loadStatuses]);

  const items = useMemo<IntegrationItem[]>(() => [
    {
      id: "smtp",
      name: "Email delivery",
      category: "Communication",
      description: "Send CRM messages through your organization’s SMTP provider.",
      status: !canReadEmailSettings || emailStatus === null ? "unavailable" : emailStatus.smtp ? "configured" : "available",
      detail: !canReadEmailSettings
        ? "Your role cannot view email settings."
        : emailStatus === null
          ? "Email settings could not be loaded."
          : emailStatus.smtp
            ? "SMTP settings are saved. Delivery still depends on the provider connection."
            : "Add SMTP credentials to enable sending.",
      route: canReadEmailSettings ? "/settings/email" : undefined,
      action: canReadEmailSettings ? "Open email settings" : "Access unavailable",
      icon: Send,
    },
    {
      id: "imap",
      name: "Mailbox sync",
      category: "Communication",
      description: "Sync inbound mail through your organization’s IMAP mailbox.",
      status: !canReadEmailSettings || emailStatus === null ? "unavailable" : emailStatus.imap ? "configured" : "available",
      detail: !canReadEmailSettings
        ? "Your role cannot view mailbox settings."
        : emailStatus === null
          ? "Mailbox settings could not be loaded."
          : emailStatus.imap
            ? "IMAP settings are saved. Inbox access still depends on the provider connection."
            : "Add IMAP credentials to enable inbox sync.",
      route: canReadEmailSettings ? "/settings/email" : undefined,
      action: canReadEmailSettings ? "Open email settings" : "Access unavailable",
      icon: Mail,
    },
    {
      id: "website-analytics",
      name: "Website analytics",
      category: "Analytics",
      description: "Track sessions, journeys, conversions, recordings, and funnels from your websites.",
      status: !canViewWebsiteAnalytics || websiteCount === null ? "unavailable" : "available",
      detail: !canViewWebsiteAnalytics
        ? "Your role cannot view website analytics."
        : websiteCount === null
          ? "Website analytics could not be loaded."
          : websiteCount > 0
            ? `${websiteCount} website${websiteCount === 1 ? "" : "s"} added. Check the site's dashboard to confirm tracking.`
            : "Add a website and install its tracking snippet.",
      route: canViewWebsiteAnalytics ? "/website-analytics" : undefined,
      action: canViewWebsiteAnalytics ? "Manage websites" : "Access unavailable",
      icon: BarChart3,
    },
    {
      id: "lead-sources",
      name: "Lead capture sources",
      category: "Sales",
      description: "Connect forms and source tracking to route captured leads into the CRM.",
      status: !canViewLeadSources || leadSourceCount === null ? "unavailable" : "available",
      detail: !canViewLeadSources
        ? "Your role cannot view lead sources."
        : leadSourceCount === null
          ? "Lead sources could not be loaded."
          : leadSourceCount > 0
            ? `${leadSourceCount} lead source${leadSourceCount === 1 ? "" : "s"} added.`
            : "Create a lead source or public form.",
      route: canViewLeadSources ? "/leads/sources" : undefined,
      action: canViewLeadSources ? "Manage lead sources" : "Access unavailable",
      icon: Workflow,
    },
  ], [
    canReadEmailSettings,
    canViewLeadSources,
    canViewWebsiteAnalytics,
    emailStatus,
    leadSourceCount,
    websiteCount,
  ]);

  const focus = searchParams.get("focus");
  const filtered = items.filter((item) => {
    const term = query.trim().toLowerCase();
    return !term || `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(term);
  });
  const configuredCount = items.filter((item) => item.status === "configured").length;

  return <div className="min-h-full">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8"><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-info/10 text-info"><Plug size={20} /></div><div><h1 className="crm-toolbar-title">Integrations</h1><p className="text-sm text-muted-foreground">Manage provider settings and CRM connection workspaces.</p></div></div><Button variant="outline" className="gap-2 self-start" onClick={() => void loadStatuses()} disabled={isLoading || !canLoadAnyStatus}><RefreshCw className={isLoading ? "animate-spin" : ""} size={16} />Refresh status</Button></div></header>
    <main className="page-shell max-w-[1400px]">
      <div className="grid gap-3 sm:grid-cols-2"><div className="border-b border-border pb-3"><p className="text-sm text-muted-foreground">Mail settings saved</p><p className="mt-1 text-2xl font-semibold text-foreground">{isLoading ? "-" : configuredCount}</p></div><div className="border-b border-border pb-3"><p className="text-sm text-muted-foreground">Available workspaces</p><p className="mt-1 text-2xl font-semibold text-foreground">{items.filter((item) => item.status === "available").length}</p></div></div>
      <div className="relative max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search integrations" className="pl-9" /></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map((item) => { const Icon = item.icon; const focused = focus === item.id; const isChecking = isLoading && ((["smtp", "imap"].includes(item.id) && canReadEmailSettings) || (item.id === "website-analytics" && canViewWebsiteAnalytics) || (item.id === "lead-sources" && canViewLeadSources)); return <article id={`integration-${item.id}`} key={item.id} className={`flex min-h-[250px] flex-col rounded-lg border bg-card p-5 ${focused ? "border-primary ring-2 ring-primary/15" : "border-border"}`}><div className="flex items-start justify-between gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle text-muted-foreground"><Icon size={20} /></div><Badge variant="outline" className={statusStyle[item.status]}>{item.status === "configured" ? <CheckCircle2 className="mr-1" size={12} /> : <CircleDot className="mr-1" size={12} />}{statusLabel[item.status]}</Badge></div><p className="mt-4 text-xs font-medium uppercase text-muted-foreground">{item.category}</p><h2 className="mt-1 text-lg font-semibold text-foreground">{item.name}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">{isChecking ? "Checking configuration..." : item.detail}</p><div className="mt-auto pt-5">{item.route ? <Button variant="outline" className="w-full justify-between" onClick={() => navigate(item.route!)}>{item.action}<ArrowRight size={16} /></Button> : <Button variant="outline" className="w-full" disabled>{item.action || "Access unavailable"}</Button>}</div></article>; })}</div>
      {!filtered.length && <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center"><p className="font-medium text-foreground">No integrations match your search</p></div>}
    </main>
  </div>;
}
