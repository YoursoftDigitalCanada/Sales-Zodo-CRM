import { useCallback, useEffect, useMemo, useState, type ElementType } from "react";
import { ArrowRight, BarChart3, CheckCircle2, CircleDot, Clock3, Mail, MessageCircle, Plug, RefreshCw, Search, Send, Settings2, Workflow } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getEmailSettings } from "@/features/settings/services/settings-service";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { getWebsiteAnalyticsSites } from "@/features/website-analytics";

type IntegrationStatus = "configured" | "available" | "managed" | "coming-soon" | "unavailable";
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
  configured: "border-emerald-200 bg-emerald-50 text-emerald-700",
  available: "border-cyan-200 bg-cyan-50 text-cyan-700",
  managed: "border-blue-200 bg-blue-50 text-blue-700",
  "coming-soon": "border-slate-200 bg-slate-100 text-slate-600",
  unavailable: "border-amber-200 bg-amber-50 text-amber-700",
};

const statusLabel: Record<IntegrationStatus, string> = {
  configured: "Configured",
  available: "Available",
  managed: "Managed",
  "coming-soon": "Coming soon",
  unavailable: "Check access",
};

export default function IntegrationsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [emailStatus, setEmailStatus] = useState<{ smtp: boolean; imap: boolean } | null>(null);
  const [leadSourceCount, setLeadSourceCount] = useState<number | null>(null);
  const [websiteCount, setWebsiteCount] = useState<number | null>(null);

  const loadStatuses = useCallback(async () => {
    setIsLoading(true);
    const [email, leadSources, websites] = await Promise.allSettled([
      getEmailSettings(),
      getLeadSources({ limit: 200 }),
      getWebsiteAnalyticsSites(),
    ]);
    setEmailStatus(email.status === "fulfilled" ? { smtp: email.value.smtp.configured, imap: email.value.imap.configured } : null);
    setLeadSourceCount(leadSources.status === "fulfilled" ? leadSources.value.length : null);
    setWebsiteCount(websites.status === "fulfilled" ? websites.value.length : null);
    setIsLoading(false);
  }, []);

  useEffect(() => { void loadStatuses(); }, [loadStatuses]);

  const items = useMemo<IntegrationItem[]>(() => [
    {
      id: "smtp",
      name: "Email delivery",
      category: "Communication",
      description: "Send CRM messages through your organization’s SMTP provider.",
      status: emailStatus === null ? "unavailable" : emailStatus.smtp ? "configured" : "available",
      detail: emailStatus === null ? "Email settings could not be read with your current access." : emailStatus.smtp ? "SMTP sending is configured." : "Add SMTP credentials to enable sending.",
      route: "/settings/email",
      action: "Open email settings",
      icon: Send,
    },
    {
      id: "imap",
      name: "Mailbox sync",
      category: "Communication",
      description: "Sync inbound mail through your organization’s IMAP mailbox.",
      status: emailStatus === null ? "unavailable" : emailStatus.imap ? "configured" : "available",
      detail: emailStatus === null ? "Mailbox settings could not be read with your current access." : emailStatus.imap ? "IMAP inbox sync is configured." : "Add IMAP credentials to enable inbox sync.",
      route: "/settings/email",
      action: "Open email settings",
      icon: Mail,
    },
    {
      id: "website-analytics",
      name: "Website analytics",
      category: "Analytics",
      description: "Track sessions, journeys, conversions, recordings, and funnels from your websites.",
      status: websiteCount === null ? "unavailable" : websiteCount > 0 ? "configured" : "available",
      detail: websiteCount === null ? "Website access is unavailable for this role." : websiteCount > 0 ? `${websiteCount} website${websiteCount === 1 ? "" : "s"} connected.` : "Add a website and install its tracking snippet.",
      route: "/website-analytics",
      action: "Manage websites",
      icon: BarChart3,
    },
    {
      id: "lead-sources",
      name: "Lead capture sources",
      category: "Sales",
      description: "Connect forms and source tracking to route captured leads into the CRM.",
      status: leadSourceCount === null ? "unavailable" : leadSourceCount > 0 ? "configured" : "available",
      detail: leadSourceCount === null ? "Lead-source access is unavailable for this role." : leadSourceCount > 0 ? `${leadSourceCount} lead source${leadSourceCount === 1 ? "" : "s"} configured.` : "Create a lead source or public form.",
      route: "/leads/sources",
      action: "Manage lead sources",
      icon: Workflow,
    },
    {
      id: "twilio",
      name: "Twilio SMS",
      category: "Communication",
      description: "SMS delivery for approved notification and authentication workflows.",
      status: "managed",
      detail: "Credentials are managed securely by the Zodo deployment. Secrets are never exposed here.",
      route: "/help",
      action: "Contact support",
      icon: MessageCircle,
    },
    {
      id: "whatsapp",
      name: "WhatsApp Business",
      category: "Communication",
      description: "Managed WhatsApp messaging for customer conversations.",
      status: "coming-soon",
      detail: "Provider verification and server-side delivery are not enabled in this release.",
      icon: MessageCircle,
    },
    {
      id: "developer-api",
      name: "Developer API and webhooks",
      category: "Developer",
      description: "Create scoped API credentials and event delivery endpoints.",
      status: "coming-soon",
      detail: "API-key and webhook creation will appear here after server-side credential management ships.",
      icon: Plug,
    },
    {
      id: "accounting-connectors",
      name: "Accounting connectors",
      category: "Finance",
      description: "Connect external accounting providers to Bookkeeping.",
      status: "coming-soon",
      detail: "CSV and bank-statement imports are available now in Bookkeeping.",
      route: "/bookkeeping",
      action: "Open Bookkeeping",
      icon: Settings2,
    },
  ], [emailStatus, leadSourceCount, websiteCount]);

  const focus = searchParams.get("focus");
  const filtered = items.filter((item) => {
    const term = query.trim().toLowerCase();
    return !term || `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(term);
  });
  const configuredCount = items.filter((item) => item.status === "configured").length;

  return <div className="min-h-screen bg-[#F8FAFC]">
    <header className="border-b border-[#E2E8F0] bg-white"><div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8"><div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#E0F2FE] text-[#0369A1]"><Plug size={20} /></div><div><h1 className="text-xl font-semibold text-[#0F172A]">Integrations</h1><p className="text-sm text-[#64748B]">Live configuration status for services connected to this workspace.</p></div></div><Button variant="outline" className="gap-2 self-start" onClick={() => void loadStatuses()} disabled={isLoading}><RefreshCw className={isLoading ? "animate-spin" : ""} size={16} />Refresh status</Button></div></header>
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="grid gap-3 sm:grid-cols-3"><div className="border-b border-[#CBD5E1] pb-3"><p className="text-sm text-[#64748B]">Configured</p><p className="mt-1 text-2xl font-semibold text-[#0F172A]">{isLoading ? "-" : configuredCount}</p></div><div className="border-b border-[#CBD5E1] pb-3"><p className="text-sm text-[#64748B]">Managed by Zodo</p><p className="mt-1 text-2xl font-semibold text-[#0F172A]">1</p></div><div className="border-b border-[#CBD5E1] pb-3"><p className="text-sm text-[#64748B]">Coming soon</p><p className="mt-1 text-2xl font-semibold text-[#0F172A]">3</p></div></div>
      <div className="relative max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search integrations" className="pl-9" /></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map((item) => { const Icon = item.icon; const focused = focus === item.id; return <article id={`integration-${item.id}`} key={item.id} className={`flex min-h-[250px] flex-col rounded-lg border bg-white p-5 ${focused ? "border-[#0891B2] ring-2 ring-[#0891B2]/15" : "border-[#E2E8F0]"}`}><div className="flex items-start justify-between gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#F1F5F9] text-[#334155]"><Icon size={20} /></div><Badge variant="outline" className={statusStyle[item.status]}>{item.status === "configured" ? <CheckCircle2 className="mr-1" size={12} /> : item.status === "coming-soon" ? <Clock3 className="mr-1" size={12} /> : <CircleDot className="mr-1" size={12} />}{statusLabel[item.status]}</Badge></div><p className="mt-4 text-xs font-medium uppercase text-[#64748B]">{item.category}</p><h2 className="mt-1 text-lg font-semibold text-[#0F172A]">{item.name}</h2><p className="mt-2 text-sm leading-6 text-[#475569]">{item.description}</p><p className="mt-3 text-xs leading-5 text-[#64748B]">{isLoading && ["smtp", "imap", "website-analytics", "lead-sources"].includes(item.id) ? "Checking configuration..." : item.detail}</p><div className="mt-auto pt-5">{item.route ? <Button variant="outline" className="w-full justify-between" onClick={() => navigate(item.route!)}>{item.action}<ArrowRight size={16} /></Button> : <Button variant="outline" className="w-full" disabled>{item.action || "Not available yet"}</Button>}</div></article>; })}</div>
      {!filtered.length && <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-white p-10 text-center"><p className="font-medium text-[#0F172A]">No integrations match your search</p></div>}
      <div className="rounded-lg border border-cyan-200 bg-cyan-50 p-4 text-sm text-cyan-900"><strong>No simulated connections:</strong> this page only reports configuration returned by live CRM services. Unsupported providers cannot be marked connected, create fake keys, or send fake webhook tests.</div>
    </main>
  </div>;
}
