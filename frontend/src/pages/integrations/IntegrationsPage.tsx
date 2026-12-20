// Ported from the Planora template (pages/Integrations.jsx). The template
// store is replaced by the workspace's real integration status: email
// delivery and mailbox sync (email settings), website analytics, lead
// capture sources and WhatsApp Business connections.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Icon from "@/components/planora/tpl/Icon";
import { Card, Chip, CountUp, Empty, Logo, Menu, PageHead, SearchInput, Segmented, Toggle } from "@/components/planora/tpl/ui";
import { cx } from "@/components/planora/tpl/format";
import { getEmailSettings } from "@/features/settings/services/settings-service";
import { getLeadSources } from "@/features/leads/services/lead-sources-service";
import { getWebsiteAnalyticsSites } from "@/features/website-analytics";
import { useHasAnyPermission, useHasPermission } from "@/hooks/usePermissionAccess";
import { useToast } from "@/components/ui/use-toast";
import "./integrations-planora.css";

type IntegrationStatus = "configured" | "available" | "unavailable";
type App = {
  id: string;
  name: string;
  glyph: string;
  color: string;
  category: string;
  desc: string;
  detail: string;
  status: IntegrationStatus;
  popular?: boolean;
  route?: string;
  action: string;
  /** Chip text once set up (default "Settings saved"). */
  onLabel?: string;
  /** Its status could not be loaded: offer a retry, not "Set up". */
  loadFailed?: boolean;
  /** Whether this page can tell if it is set up; cards it cannot check are left out of the "set up" count. */
  trackable?: boolean;
};

const CATEGORIES = ["All", "Communication", "Analytics", "Sales"];
/** How long a card stays highlighted after ?focus= or the top bar's "Connect App". */
const HIGHLIGHT_MS = 4000;

const EMAIL_SETTINGS_READ_PERMISSIONS = [
  "settings.view",
  "settings.manage-integrations",
  "emails.view",
  "emails.send",
];

/** Set up / Settings saved control (the template's Connect / Connected control). */
function ConnectControl({ app, checking, onRefresh, solid = false }: any) {
  const navigate = useNavigate();
  if (checking) {
    return (
      <button type="button" className="btn sm soft" disabled>
        <Icon name="refresh" size={14} className="spin" /> Checking…
      </button>
    );
  }
  if (app.status === "configured") {
    return (
      <span className="ig-on">
        <Chip tone="green" className="ig-chip">
          <Icon name="check" size={13} stroke={2.8} /> {app.onLabel || "Settings saved"}
        </Chip>
        <Menu
          icon="gear"
          label={`Manage ${app.name}`}
          size={17}
          items={[
            { label: "Check status", icon: "refresh", run: onRefresh },
            ...(app.route ? [{ label: app.action, icon: "sliders", run: () => navigate(app.route) }] : []),
          ]}
        />
      </span>
    );
  }
  if (app.loadFailed) {
    return (
      <button type="button" className="btn sm soft" onClick={onRefresh}>
        <Icon name="refresh" size={14} /> Try again
      </button>
    );
  }
  if (!app.route) {
    return (
      <button type="button" className="btn sm soft" disabled>
        <Icon name="lock" size={14} /> {app.action}
      </button>
    );
  }
  return (
    <button type="button" className={cx("btn sm", solid ? "solid" : "accent")} onClick={() => navigate(app.route)}>
      <Icon name="plus" size={14} stroke={2.6} /> Set up
    </button>
  );
}

/**
 * WhatsApp Business: each business owner connects its own WhatsApp number
 * (Meta or Twilio) in Settings › Channels & AI, so the card links there.
 */
function WhatsAppControl({ app, solid = false }: { app: App; solid?: boolean }) {
  const navigate = useNavigate();
  if (!app.route) {
    return (
      <button type="button" className="btn sm soft" disabled data-tip="Your role cannot open workspace settings">
        <Icon name="lock" size={14} /> {app.action}
      </button>
    );
  }
  return (
    <button type="button" className={cx("btn sm", solid ? "solid" : "accent")} onClick={() => navigate(app.route as string)}>
      <Icon name="sliders" size={14} /> {app.action}
    </button>
  );
}

/* ============================================================
   Page
   ============================================================ */
export default function IntegrationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const canReadEmailSettings = useHasAnyPermission(EMAIL_SETTINGS_READ_PERMISSIONS);
  const canViewLeadSources = useHasPermission("lead-sources.view");
  const canViewWebsiteAnalytics = useHasPermission("website_analytics.view");
  // Settings › Channels & AI is shown to roles with settings.view.
  const canOpenChannelSettings = useHasPermission("settings.view");
  const canLoadAnyStatus = canReadEmailSettings || canViewLeadSources || canViewWebsiteAnalytics;
  const [isLoading, setIsLoading] = useState(true);
  const [emailStatus, setEmailStatus] = useState<{ smtp: boolean; imap: boolean } | null>(null);
  const [leadSourceCount, setLeadSourceCount] = useState<number | null>(null);
  const [websiteCount, setWebsiteCount] = useState<number | null>(null);
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const { toast } = useToast();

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

  const integrations = useMemo<App[]>(() => [
    {
      id: "smtp",
      name: "Email delivery",
      glyph: "E",
      color: "var(--accent)",
      category: "Communication",
      popular: true,
      desc: "Send CRM messages through your organization’s SMTP provider.",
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
      loadFailed: canReadEmailSettings && !isLoading && emailStatus === null,
      trackable: true,
    },
    {
      id: "imap",
      name: "Mailbox sync",
      glyph: "M",
      color: "var(--blue)",
      category: "Communication",
      desc: "Sync inbound mail through your organization’s IMAP mailbox.",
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
      loadFailed: canReadEmailSettings && !isLoading && emailStatus === null,
      trackable: true,
    },
    {
      id: "whatsapp",
      name: "WhatsApp Business",
      glyph: "W",
      color: "var(--green)",
      category: "Communication",
      popular: true,
      desc: "Connect your own WhatsApp Business number through Meta or Twilio and chat with leads inside CRM.",
      status: canOpenChannelSettings ? "available" : "unavailable",
      detail: canOpenChannelSettings
        ? "Connect your WhatsApp Business number with your own Meta or Twilio account in Settings › Channels & AI."
        : "Your role cannot open channel settings. Ask a workspace admin to connect WhatsApp.",
      route: canOpenChannelSettings ? "/settings/channels" : undefined,
      action: canOpenChannelSettings ? "Set up in Settings" : "Access unavailable",
    },
    {
      id: "website-analytics",
      name: "Website analytics",
      glyph: "A",
      color: "var(--amber)",
      category: "Analytics",
      popular: true,
      desc: "Track sessions, journeys, conversions, recordings, and funnels from your websites.",
      status: !canViewWebsiteAnalytics || websiteCount === null ? "unavailable" : websiteCount > 0 ? "configured" : "available",
      detail: !canViewWebsiteAnalytics
        ? "Your role cannot view website analytics."
        : websiteCount === null
          ? "Website analytics could not be loaded."
          : websiteCount > 0
            ? `${websiteCount} website${websiteCount === 1 ? "" : "s"} added. Check the site's dashboard to confirm tracking.`
            : "Add a website and install its tracking snippet.",
      route: canViewWebsiteAnalytics ? "/website-analytics" : undefined,
      action: canViewWebsiteAnalytics ? "Manage websites" : "Access unavailable",
      onLabel: "Website added",
      loadFailed: canViewWebsiteAnalytics && !isLoading && websiteCount === null,
      trackable: true,
    },
    {
      id: "lead-sources",
      name: "Lead capture sources",
      glyph: "L",
      color: "var(--pink)",
      category: "Sales",
      desc: "Connect forms and source tracking to route captured leads into the CRM.",
      status: !canViewLeadSources || leadSourceCount === null ? "unavailable" : leadSourceCount > 0 ? "configured" : "available",
      detail: !canViewLeadSources
        ? "Your role cannot view lead sources."
        : leadSourceCount === null
          ? "Lead sources could not be loaded."
          : leadSourceCount > 0
            ? `${leadSourceCount} lead source${leadSourceCount === 1 ? "" : "s"} added.`
            : "Create a lead source or public form.",
      route: canViewLeadSources ? "/leads/sources" : undefined,
      action: canViewLeadSources ? "Manage lead sources" : "Access unavailable",
      onLabel: "Source added",
      loadFailed: canViewLeadSources && !isLoading && leadSourceCount === null,
      trackable: true,
    },
  ], [canOpenChannelSettings, canReadEmailSettings, canViewLeadSources, canViewWebsiteAnalytics, emailStatus, isLoading, leadSourceCount, websiteCount]);

  // `/integrations?focus=<id>` (e.g. the old WhatsApp settings link) highlights that card.
  // The highlight fades after a few seconds and the parameter is dropped, so it does not stay on for the whole visit.
  const focus = searchParams.get("focus");
  useEffect(() => {
    if (!focus) return;
    const scroll = window.setTimeout(() => {
      document.getElementById(`integration-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 400);
    const clear = window.setTimeout(() => {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("focus");
        return next;
      }, { replace: true });
    }, HIGHLIGHT_MS);
    return () => {
      window.clearTimeout(scroll);
      window.clearTimeout(clear);
    };
  }, [focus, setSearchParams]);
  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  /* The top bar's "Connect App" action: bring the first integration that can still be set up
     into view, highlight it and focus its Set up button. */
  useEffect(() => {
    const onConnect = () => {
      const next = integrations.find((app) => app.status === "available" && app.route && app.id !== "whatsapp");
      if (!next) {
        if (!canLoadAnyStatus) {
          toast({ title: "Access denied", description: "You do not have permission to set up integrations.", variant: "destructive" });
        } else if (isLoading) {
          toast({ title: "Checking integrations", description: "Integration status is still loading. Try again in a moment." });
        } else if (integrations.some((app) => app.status === "configured")) {
          toast({ title: "All set", description: "Every integration you can configure is already set up." });
        } else {
          toast({ title: "No integration to set up", description: "Integration status could not be checked. Refresh status and try again." });
        }
        return;
      }
      setQ("");
      setCat("All");
      setOnlyOn(false);
      setHighlight(next.id);
      window.setTimeout(() => {
        const card = document.getElementById(`integration-${next.id}`);
        card?.scrollIntoView({ behavior: "smooth", block: "center" });
        card?.querySelector<HTMLButtonElement>(".ig-foot button:not([disabled])")?.focus({ preventScroll: true });
      }, 80);
    };
    window.addEventListener("zodo:integrations-connect", onConnect);
    return () => window.removeEventListener("zodo:integrations-connect", onConnect);
  }, [canLoadAnyStatus, integrations, isLoading, toast]);

  const highlighted = (id: string) => focus === id || highlight === id;

  const isChecking = (id: string) =>
    isLoading && ((["smtp", "imap"].includes(id) && canReadEmailSettings) || (id === "website-analytics" && canViewWebsiteAnalytics) || (id === "lead-sources" && canViewLeadSources));

  const control = (app: App, solid = false) =>
    app.id === "whatsapp" ? (
      <WhatsAppControl app={app} solid={solid} />
    ) : (
      <ConnectControl app={app} checking={isChecking(app.id)} onRefresh={() => void loadStatuses()} solid={solid} />
    );

  const connected = integrations.filter((a) => a.status === "configured").length;
  // WhatsApp is connected in Settings › Channels & AI and is not checked here, so it is not counted.
  const trackableCount = integrations.filter((a) => a.trackable).length;
  const featured = integrations.filter((a) => a.popular).slice(0, 3);
  const term = q.trim().toLowerCase();
  const shown = integrations
    .filter((a) => cat === "All" || a.category === cat)
    .filter((a) => !onlyOn || a.status === "configured")
    .filter((a) => !term || a.name.toLowerCase().includes(term) || a.desc.toLowerCase().includes(term) || a.category.toLowerCase().includes(term));
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, c === "All" ? integrations.length : integrations.filter((a) => a.category === c).length]));

  return (
    <div className="pl-tpl">
      <div className="ig-page">
        <PageHead eyebrow="Connected apps" title="Integrations" sub="Explore the services available to your workspace and configure supported connections.">
          <span className="ig-count">
            <b>
              <CountUp value={connected} duration={700} />
            </b>
            / {trackableCount} set up
          </span>
          <button type="button" className="btn outline" onClick={() => void loadStatuses()} disabled={isLoading || !canLoadAnyStatus}>
            <Icon name="refresh" size={17} className={isLoading ? "spin" : undefined} /> Refresh status
          </button>
        </PageHead>

        <section className="ig-featured">
          {featured.map((app, i) => (
            <Card key={app.id} className={cx("ig-feat", highlighted(app.id) && "ig-focus")} d={80 + i * 80} style={{ "--lc": app.color }}>
              <span className="ig-feat-glow" aria-hidden="true" />
              <div className="ig-feat-top rv" style={{ "--i": 0 }}>
                <Logo item={app} size={54} />
                <Chip tone="amber" className="sm">
                  <Icon name="star" size={11} stroke={2.4} /> Popular
                </Chip>
              </div>
              <h4 className="rv" style={{ "--i": 1 }}>
                {app.name}
              </h4>
              <p className="rv" style={{ "--i": 2 }}>
                {app.desc}
              </p>
              <div className="ig-feat-foot rv" style={{ "--i": 3 }}>
                <small>{app.category}</small>
                {control(app, true)}
              </div>
            </Card>
          ))}
        </section>

        <div className="toolbar ig-toolbar rv" style={{ "--i": 0 }}>
          <Segmented items={CATEGORIES.map((c) => ({ value: c, label: c, count: counts[c] }))} value={cat} onChange={setCat} label="Category" />
          <span className="grow" />
          <label className="ig-only">
            <Toggle on={onlyOn} onChange={setOnlyOn} size="sm" label="Set up only" />
            Set up only
          </label>
          <SearchInput value={q} onChange={setQ} placeholder="Search integrations…" />
        </div>

        {shown.length ? (
          <div className="ig-grid">
            {shown.map((app, i) => (
              <Card
                key={app.id}
                id={`integration-${app.id}`}
                className={cx("ig", app.status === "configured" && "on", highlighted(app.id) && "ig-focus")}
                d={320 + i * 50}
                k={i}
                style={{ "--lc": app.color }}
              >
                <div className="ig-top rv" style={{ "--i": 0 }}>
                  <Logo item={app} size={46} />
                  {app.popular ? (
                    <span className="ig-pop" data-tip="Popular with sales teams">
                      <Icon name="star" size={13} stroke={2.2} />
                    </span>
                  ) : null}
                </div>
                <h4 className="rv" style={{ "--i": 1 }}>
                  {app.name}
                </h4>
                <p className="rv" style={{ "--i": 2 }}>
                  {app.desc}
                </p>
                <small className="ig-detail rv" style={{ "--i": 2 }}>
                  {isChecking(app.id) ? "Checking configuration…" : app.detail}
                </small>
                <div className="ig-foot rv" style={{ "--i": 3 }}>
                  <Chip tone="muted" className="sm">
                    {app.category}
                  </Chip>
                  {control(app)}
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <Card d={320}>
            <Empty
              icon="plug"
              title="No integrations match"
              body={onlyOn ? "Nothing is set up in this category yet." : "Try a different search or category."}
              action={
                <button
                  type="button"
                  className="btn sm accent"
                  onClick={() => {
                    setQ("");
                    setCat("All");
                    setOnlyOn(false);
                  }}
                >
                  Show all integrations
                </button>
              }
            />
          </Card>
        )}

        {canOpenChannelSettings ? (
          <p className="ig-plan-note muted">
            If you connect WhatsApp, its messages are billed by your provider (Meta or Twilio), not by Zodo CRM.
          </p>
        ) : null}
      </div>

    </div>
  );
}
