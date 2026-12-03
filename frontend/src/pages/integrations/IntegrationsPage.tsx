import { useCallback, useEffect, useMemo, useState, type ElementType } from "react";
import { ArrowRight, BarChart3, CheckCircle2, CircleDot, Mail, Plug, RefreshCw, Search, Send, Settings, ShieldCheck, Workflow } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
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

// Decorative hero artwork ported from the reference Integrations hub. Colours
// stay on the sales palette (brand violet + semantic success) so the shell
// remains consistent in light and dark mode.
function IntegrationArt() {
  return (
    <svg viewBox="0 0 440 270" fill="none" aria-hidden="true" className="h-auto w-full">
      <path d="M44 88c80-54 159-62 240-29M302 72c41 9 77 41 91 77M59 188c39 22 88 23 131 7" stroke="hsl(var(--primary) / 0.35)" strokeWidth="2" strokeDasharray="5 7" />
      <rect x="113" y="68" width="211" height="143" rx="17" fill="hsl(var(--primary) / 0.55)" />
      <rect x="122" y="76" width="193" height="123" rx="12" fill="hsl(var(--primary))" />
      <path d="M95 211h247l19 25H75l20-25Z" fill="hsl(var(--primary) / 0.3)" />
      <rect x="144" y="98" width="58" height="58" rx="14" fill="hsl(var(--primary) / 0.7)" />
      <rect x="234" y="98" width="58" height="58" rx="14" fill="hsl(var(--primary) / 0.7)" />
      <path d="m155 126 11-11 13 13-12 12m34-12 16-16 16 16-16 16-16-16Zm35 0 14-14 14 14-14 14-14-14Z" stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      <circle cx="62" cy="78" r="22" fill="hsl(var(--card))" /><path d="M52 78h20m-10-10v20" stroke="hsl(var(--primary))" strokeWidth="4" strokeLinecap="round" />
      <circle cx="371" cy="95" r="23" fill="hsl(var(--card))" /><path d="m359 95 8 8 16-18" stroke="hsl(var(--success))" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="374" cy="198" r="17" fill="hsl(var(--success) / 0.15)" /><circle cx="65" cy="185" r="13" fill="hsl(var(--primary) / 0.12)" />
    </svg>
  );
}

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

  const availableCount = items.filter((item) => item.status === "available").length;

  return <div className="min-h-full">
    <header className="crm-page-header sticky top-0 z-30 mx-4 mt-4 md:mx-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <CrmPageHeaderMeta page="/integrations" />
        <Button variant="outline" className="gap-2 self-start" onClick={() => void loadStatuses()} disabled={isLoading || !canLoadAnyStatus}><RefreshCw className={isLoading ? "animate-spin" : ""} size={16} />Refresh status</Button>
      </div>
    </header>
    <main className="page-shell">
      <section className="relative mb-6 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/12 via-primary/5 to-primary/15">
        <div className="relative z-10 grid items-center gap-6 p-6 md:grid-cols-[minmax(0,1.2fr)_minmax(240px,0.8fr)] md:p-8">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">Integrations Hub</span>
            <h2 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight text-foreground md:text-[38px]">Connect everything.<br /><em className="not-italic text-primary">Work smarter.</em></h2>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">Explore the services available to your workspace and configure supported connections.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-card/80 px-3 py-1.5 text-[11px] font-bold text-foreground"><ShieldCheck size={15} className="text-primary" /> Workspace controls</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-card/80 px-3 py-1.5 text-[11px] font-bold text-foreground"><Settings size={15} className="text-primary" /> Service settings</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-card/80 px-3 py-1.5 text-[11px] font-bold text-foreground"><Mail size={15} className="text-primary" /> Mailbox configuration</span>
            </div>
          </div>
          <div className="mx-auto hidden w-full max-w-[360px] md:block" aria-hidden="true"><IntegrationArt /></div>
        </div>
      </section>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div><p className="text-xs font-medium text-muted-foreground">Configured</p><p className="mt-2 text-2xl font-semibold text-foreground">{isLoading ? "-" : configuredCount}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-success/15 bg-success/10 text-success"><CheckCircle2 size={20} /></span>
        </div>
        <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div><p className="text-xs font-medium text-muted-foreground">Available</p><p className="mt-2 text-2xl font-semibold text-foreground">{availableCount}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-info/15 bg-info/10 text-info"><Plug size={20} /></span>
        </div>
        <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-5 shadow-sm">
          <div><p className="text-xs font-medium text-muted-foreground">In catalog</p><p className="mt-2 text-2xl font-semibold text-foreground">{items.length}</p></div>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/15 bg-primary/10 text-primary"><BarChart3 size={20} /></span>
        </div>
      </div>

      <div className="relative mb-5 max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search integrations" className="pl-9" /></div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map((item) => { const Icon = item.icon; const focused = focus === item.id; const isChecking = isLoading && ((["smtp", "imap"].includes(item.id) && canReadEmailSettings) || (item.id === "website-analytics" && canViewWebsiteAnalytics) || (item.id === "lead-sources" && canViewLeadSources)); return <article id={`integration-${item.id}`} key={item.id} className={cn("flex min-h-[250px] flex-col rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md", focused ? "border-primary ring-2 ring-primary/15" : "border-border")}><div className="flex items-start justify-between gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-lg border border-primary/15 bg-primary/10 text-primary"><Icon size={21} /></div><Badge variant="outline" className={statusStyle[item.status]}>{item.status === "configured" ? <CheckCircle2 className="mr-1" size={12} /> : <CircleDot className="mr-1" size={12} />}{statusLabel[item.status]}</Badge></div><p className="mt-4 text-xs font-medium uppercase text-muted-foreground">{item.category}</p><h2 className="mt-1 text-lg font-semibold text-foreground">{item.name}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{item.description}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">{isChecking ? "Checking configuration..." : item.detail}</p><div className="mt-auto pt-5">{item.route ? <Button variant="outline" className="w-full justify-between" onClick={() => navigate(item.route!)}>{item.action}<ArrowRight size={16} /></Button> : <Button variant="outline" className="w-full" disabled>{item.action || "Access unavailable"}</Button>}</div></article>; })}</div>
      {!filtered.length && <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card p-12 text-center"><span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Plug size={26} /></span><p className="mt-4 font-semibold text-foreground">No integrations match your search</p><p className="mt-1 max-w-sm text-sm text-muted-foreground">Try another search term to find a workspace service.</p></div>}
    </main>
  </div>;
}
