import { localDay, localDayAgo, localDayEnd, localDayStart } from "@/features/website-analytics/utils/local-date";
import { DEFAULT_WEBHOOK_EVENTS, formatBytes, isValidWebhookUrl, parseWebhookEvents } from "@/features/website-analytics/utils/webhook-form";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import rrwebPlayer from "rrweb-player";
import "rrweb-player/dist/style.css";
import { Activity, AlertTriangle, Bot, ChevronDown, Clock, Copy, Eye, Globe2, MessageSquare, MousePointerClick, Plus, RefreshCw, Search, Share2, SlidersHorizontal, Sparkles, Star, Tags, Wifi, X, LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card as TplCard, Chip } from "@/components/planora/tpl/ui";
import { Icon as TplIcon, TplAlert, TplHead, TplKpis, TplLoading, TplPage } from "@/pages/workspace-tpl/parts";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  analyzeWebsiteBehaviorSession,
  analyzeWebsiteJourneys,
  createWebsiteAiConversation,
  createWebsiteAiMessage,
  createWebsiteLiveEventSource,
  createWebsiteFunnel,
  createWebsiteAnalyticsSegment,
  createWebsiteSessionTag,
  createWebsiteHeatmapSnapshot,
  createWebsiteAnalyticsSite,
  createWebsiteAnalyticsIntegration,
  deleteWebsiteAnalyticsSite,
  deleteWebsiteAnalyticsSegment,
  deleteWebsiteAnalyticsIntegration,
  deleteWebsiteSessionTag,
  generateWebsiteAiInsight,
  getWebsiteAiConversations,
  getWebsiteAiInsights,
  getWebsiteAiMessages,
  getWebsiteAnalyticsIngestionHealth,
  getWebsiteAnalyticsIntegrationDeliveries,
  getWebsiteAnalyticsIntegrations,
  getWebsiteAnalyticsReportAcquisition,
  getWebsiteAnalyticsReportBehavior,
  getWebsiteAnalyticsReportConversions,
  getWebsiteAnalyticsReportOverview,
  getWebsiteAnalyticsReportPages,
  getWebsiteAnalyticsReportTechnical,
  getWebsiteAnalyticsRetentionPreview,
  getWebsiteAnalyticsStorageUsage,
  getWebsiteLiveOverview,
  getWebsiteLiveSessions,
  getWebsiteBehaviorIssue,
  getWebsiteBehaviorIssues,
  getWebsiteBehaviorSignals,
  getWebsiteFunnelRunSessions,
  getWebsiteFunnels,
  getWebsiteJourneyAggregates,
  getWebsiteJourneyPath,
  getWebsiteJourneyPaths,
  getWebsiteAnalyticsSegments,
  getWebsiteFilterOptions,
  getWebsiteHeatmapPoints,
  getWebsiteHeatmaps,
  getWebsiteAnalyticsSites,
  getWebsiteAnalyticsSnippet,
  getWebsiteRecording,
  getWebsiteRecordingChunks,
  getWebsiteRecordings,
  getWebsiteSession,
  getWebsiteSessions,
  setWebsiteRecordingFavorite,
  setWebsiteRecordingLabels,
  shareWebsiteRecording,
  runWebsiteFunnel,
  deleteWebsiteAnalyticsVisitor,
  exportWebsiteAnalyticsVisitor,
  runWebsiteAnalyticsRetentionCleanup,
  summarizeWebsiteAiRecording,
  summarizeWebsiteAiSession,
  updateWebsiteAiInsightStatus,
  updateWebsiteBehaviorIssueStatus,
  updateWebsiteAnalyticsSegment,
  updateWebsiteAnalyticsIntegration,
  updateWebsiteAnalyticsSite,
  testWebsiteAnalyticsIntegration,
  type WebsiteAnalyticsSegment,
  type WebsiteAnalyticsIntegration,
  type WebsiteAnalyticsWebhookDelivery,
  type WebsiteAiConversation,
  type WebsiteAiInsight,
  type WebsiteAiMessage,
  type WebsiteLiveSessionState,
  type WebsiteBehaviorSignal,
  type WebsiteFunnel,
  type WebsiteFunnelRun,
  type WebsiteFunnelStep,
  type WebsiteJourneyPath,
  type WebsitePathAggregate,
  type WebsiteHeatmapPoint,
  type WebsiteHeatmapSnapshot,
  type WebsiteIssueGroup,
  type WebsiteAnalyticsSite,
  type WebsiteRecording,
  type WebsiteSession,
} from "@/features/website-analytics";
import { prepareReplayEvents } from "@/features/website-analytics/utils/replay-events";
import { getReplayUnavailableState } from "@/features/website-analytics/utils/replay-availability";
import { getWebsiteTrackingState } from "@/features/website-analytics/utils/tracking-status";
import { getWebsiteAnalyticsActionDateRange } from "@/features/website-analytics/utils/action-date-range";
import { toast } from "@/hooks/use-toast";
import { downloadCsv } from "@/components/planora/tpl/files";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { confirmDialog } from "@/components/ui/confirm-dialog";

type WebsiteAnalyticsWriteAction = "create" | "update" | "delete";
type PrivacyInputKey = "dataRetentionDays" | "recordingRetentionDays" | "maskSelectors" | "blockSelectors" | "allowedDomains" | "blockedCountries";

function showWebsiteAnalyticsError(error: unknown) {
  const responseMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  const message = responseMessage || (error instanceof Error ? error.message : "Please try again.");
  toast({ title: "Website analytics action failed", description: message, variant: "destructive" });
}

function withWebsiteAnalyticsPermission<TResult>(
  allowed: boolean,
  action: WebsiteAnalyticsWriteAction,
  operation: () => Promise<TResult>,
): () => Promise<TResult>;
function withWebsiteAnalyticsPermission<TArg, TResult>(
  allowed: boolean,
  action: WebsiteAnalyticsWriteAction,
  operation: (arg: TArg) => Promise<TResult>,
): (arg: TArg) => Promise<TResult>;
function withWebsiteAnalyticsPermission<TArgs extends unknown[], TResult>(
  allowed: boolean,
  action: WebsiteAnalyticsWriteAction,
  operation: (...args: TArgs) => Promise<TResult>,
): (...args: TArgs) => Promise<TResult> {
  return (...args: TArgs) => {
    if (!allowed) {
      const error = new Error(`Missing website_analytics.${action} permission`);
      showWebsiteAnalyticsError(error);
      throw error;
    }

    return operation(...args).catch((error: unknown) => {
      showWebsiteAnalyticsError(error);
      throw error;
    });
  };
}

function formatNumber(value: number | undefined) {
  return new Intl.NumberFormat().format(value || 0);
}

function formatDuration(ms?: number | null) {
  if (!ms) return "0s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${rest}s`;
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function formatBehaviorType(value?: string) {
  return String(value || "").toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** A readable value for the admin key/value lists. */
function readableValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return /bytes$/i.test(key) ? formatBytes(value) : formatNumber(value);
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}T/.test(value) ? formatDate(value) : value;
  if (Array.isArray(value)) return value.every((item) => typeof item !== "object" || item === null) ? value.join(", ") || "None" : `${value.length} item${value.length === 1 ? "" : "s"}`;
  return JSON.stringify(value);
}

const humanKey = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Admin data (ingestion health, retention preview) as labelled rows instead of raw JSON. Nested objects get one indented level. */
function KeyValueList({ data, className }: { data: unknown; className?: string }) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return <p className={cn("rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground", className)}>{readableValue("", data)}</p>;
  }
  const entries = Object.entries(data as Record<string, unknown>);
  if (!entries.length) return <p className={cn("rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground", className)}>Nothing to show.</p>;
  return (
    <dl className={cn("overflow-auto rounded-xl border border-border bg-background p-4 text-sm", className)}>
      {entries.map(([key, value]) => (
        value && typeof value === "object" && !Array.isArray(value) ? (
          <div key={key} className="py-1.5">
            <dt className="font-medium text-foreground">{humanKey(key)}</dt>
            <dd className="mt-1 space-y-1 pl-3">
              {Object.entries(value as Record<string, unknown>).map(([innerKey, innerValue]) => (
                <div key={innerKey} className="flex justify-between gap-3 text-muted-foreground">
                  <span className="shrink-0">{humanKey(innerKey)}</span>
                  <span className="min-w-0 truncate text-right text-foreground" title={readableValue(innerKey, innerValue)}>{readableValue(innerKey, innerValue)}</span>
                </div>
              ))}
            </dd>
          </div>
        ) : (
          <div key={key} className="flex justify-between gap-3 py-1.5 text-muted-foreground">
            <dt className="shrink-0">{humanKey(key)}</dt>
            <dd className="min-w-0 truncate text-right text-foreground" title={readableValue(key, value)}>{readableValue(key, value)}</dd>
          </div>
        )
      ))}
    </dl>
  );
}

/** What the server uses when a privacy setting has never been saved (website-analytics.service defaultPrivacySettings). */
const PRIVACY_DEFAULTS: Record<string, boolean> = {
  trackingEnabled: true,
  consentMode: false,
  requireConsentForRecording: true,
  requireConsentForCookies: false,
  recordingsEnabled: true,
  heatmapsEnabled: true,
  aiProcessingEnabled: true,
  maskAllInputs: true,
  maskTextByDefault: false,
  respectDoNotTrack: true,
  ipAnonymizationEnabled: true,
  piiRedactionEnabled: true,
};

function severityBadgeVariant(severity?: string) {
  return severity === "HIGH" ? "destructive" : severity === "MEDIUM" ? "default" : "secondary";
}

const STAT_TONE: Record<string, string> = {
  teal: "var(--accent)",
  gold: "var(--amber)",
  navy: "var(--ink-2)",
  purple: "var(--accent)",
  green: "var(--green)",
  red: "var(--red)",
  blue: "var(--blue)",
  orange: "var(--amber)",
  rose: "var(--pink)",
};

/** Template Contacts KPI tile (`.ct-kpi`) used for every analytics stat. */
const StatCard = ({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
  trend,
  delay = 0,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  color: "teal" | "gold" | "navy" | "purple" | "green" | "red" | "blue" | "orange" | "rose";
  trend?: { value: number; positive: boolean };
  delay?: number;
}) => (
  <TplCard className="ct-kpi" d={Math.round(delay * 1000)} style={{ "--kc": STAT_TONE[color] ?? "var(--accent)" }}>
    <span className="ct-kpi-ic"><Icon size={20} strokeWidth={2} /></span>
    <div>
      <small>{title}</small>
      <strong>
        {value}
        {trend ? <Chip tone={trend.positive ? "green" : "red"} className="wtp-trend">{trend.positive ? "+" : "-"}{trend.value}%</Chip> : null}
      </strong>
      <em>{subtitle}</em>
    </div>
  </TplCard>
);

const QueryState = ({
  label,
  query,
}: {
  label: string;
  query: { isPending: boolean; isError: boolean; refetch: () => Promise<unknown> };
}) => {
  if (query.isPending) return <TplLoading label={`Loading ${label}...`} />;
  if (query.isError) return <TplAlert action={<button type="button" className="btn outline sm" onClick={() => void query.refetch()}>Retry</button>}>Could not load {label}.</TplAlert>;
  return null;
};

export default function WebsiteAnalyticsPage() {
  const queryClient = useQueryClient();
  const canCreateWebsiteAnalytics = useCanPerformAction("website_analytics", "create");
  const canUpdateWebsiteAnalytics = useCanPerformAction("website_analytics", "update");
  const canDeleteWebsiteAnalytics = useCanPerformAction("website_analytics", "delete");
  const [selectedSiteId, setSelectedSiteId] = useState<string>("");
  const [form, setForm] = useState({ name: "", domain: "" });
  const [snippet, setSnippet] = useState("");
  const [privacyDraft, setPrivacyDraft] = useState<{ siteId: string; values: Record<string, unknown> } | null>(null);
  const [privacyInputDraft, setPrivacyInputDraft] = useState<{ siteId: string; values: Partial<Record<PrivacyInputKey, string>> } | null>(null);
  const [shareUrl, setShareUrl] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [selectedRecordingId, setSelectedRecordingId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [activeTab, setActiveTab] = useState("websites");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [heatmapForm, setHeatmapForm] = useState({
    path: "/",
    dateFrom: localDayAgo(7),
    dateTo: localDay(),
    deviceType: "all",
    type: "click",
  });
  const [selectedHeatmapId, setSelectedHeatmapId] = useState<string>("");
  const [compareHeatmapId, setCompareHeatmapId] = useState<string>("");
  const [filters, setFilters] = useState({
    segmentId: "",
    dateFrom: localDayAgo(7),
    dateTo: localDay(),
    country: "",
    browser: "",
    os: "",
    device: "",
    path: "",
    referrer: "",
    externalUserId: "",
    tags: "",
    labels: "",
    hasJsError: "all",
    hasRecording: "all",
    isFavorite: "all",
    behaviorTypes: "",
  });
  // Text filters update the queries after typing pauses, not on every keystroke.
  const [debouncedFilters, setDebouncedFilters] = useState(filters);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFilters(filters), 400);
    return () => window.clearTimeout(timer);
  }, [filters]);
  const [segmentName, setSegmentName] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  const [behaviorFilters, setBehaviorFilters] = useState({ type: "all", severity: "all", status: "OPEN", path: "" });
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [funnelForm, setFunnelForm] = useState({
    name: "",
    description: "",
    steps: [
      { name: "Pricing page", type: "page", operator: "contains", value: "/pricing" },
      { name: "Lead created", type: "custom_event", operator: "equals", value: "lead_created" },
    ] as WebsiteFunnelStep[],
  });
  const [selectedFunnelId, setSelectedFunnelId] = useState<string>("");
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [selectedJourneyId, setSelectedJourneyId] = useState<string | null>(null);
  const [aiFilters, setAiFilters] = useState({ type: "all", severity: "all", status: "GENERATED" });
  const [selectedAiConversationId, setSelectedAiConversationId] = useState<string>("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [liveFilters, setLiveFilters] = useState({ path: "", country: "", device: "", hasJsError: "all", hasBehaviorSignal: "all" });
  const [liveStatus, setLiveStatus] = useState<"connecting" | "connected" | "disconnected">("disconnected");
  const [liveEvents, setLiveEvents] = useState<Array<{ id: string; type: string; payload: any; at: string }>>([]);
  const [integrationForm, setIntegrationForm] = useState({ provider: "CUSTOM_WEBHOOK", name: "", webhookUrl: "", signingSecret: "", events: DEFAULT_WEBHOOK_EVENTS });
  const [selectedIntegrationId, setSelectedIntegrationId] = useState<string>("");
  const [privacyTool, setPrivacyTool] = useState({ visitorId: "", externalUserId: "" });
  const [privacyExport, setPrivacyExport] = useState<Record<string, unknown> | null>(null);
  const requestedSnippetSiteId = useRef<string | null>(null);
  const playerRef = useRef<HTMLDivElement | null>(null);

  const sitesQuery = useQuery({ queryKey: ["website-analytics", "sites"], queryFn: getWebsiteAnalyticsSites });
  const sites = sitesQuery.data || [];
  const selectedSite = sites.find((site) => site.id === selectedSiteId) || sites[0];
  const activeSiteId = selectedSite?.id;
  const latestSessionQuery = useQuery({
    queryKey: ["website-analytics", "latest-session", activeSiteId],
    queryFn: () => getWebsiteSessions({ siteId: activeSiteId, limit: 1 }),
    enabled: Boolean(activeSiteId),
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  const analyticsFilters = useMemo(() => ({
    siteId: activeSiteId,
    limit: 100,
    ...(debouncedFilters.segmentId ? { segmentId: debouncedFilters.segmentId } : {}),
    ...(debouncedFilters.dateFrom ? { dateFrom: localDayStart(debouncedFilters.dateFrom) } : {}),
    ...(debouncedFilters.dateTo ? { dateTo: localDayEnd(debouncedFilters.dateTo) } : {}),
    ...(debouncedFilters.country ? { country: debouncedFilters.country } : {}),
    ...(debouncedFilters.browser ? { browser: debouncedFilters.browser } : {}),
    ...(debouncedFilters.os ? { os: debouncedFilters.os } : {}),
    ...(debouncedFilters.device ? { device: debouncedFilters.device } : {}),
    ...(debouncedFilters.path ? { path: debouncedFilters.path } : {}),
    ...(debouncedFilters.referrer ? { referrer: debouncedFilters.referrer } : {}),
    ...(debouncedFilters.externalUserId ? { externalUserId: debouncedFilters.externalUserId } : {}),
    ...(debouncedFilters.tags ? { tags: debouncedFilters.tags.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
    ...(debouncedFilters.labels ? { labels: debouncedFilters.labels.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
    ...(debouncedFilters.hasJsError !== "all" ? { hasJsError: debouncedFilters.hasJsError } : {}),
    ...(debouncedFilters.hasRecording !== "all" ? { hasRecording: debouncedFilters.hasRecording } : {}),
    ...(debouncedFilters.isFavorite !== "all" ? { isFavorite: debouncedFilters.isFavorite } : {}),
    ...(debouncedFilters.behaviorTypes ? { behaviorTypes: debouncedFilters.behaviorTypes.split(",").map((item) => item.trim()).filter(Boolean) } : {}),
  }), [activeSiteId, debouncedFilters]);

  const sessionsQuery = useQuery({
    queryKey: ["website-analytics", "sessions", analyticsFilters],
    queryFn: () => getWebsiteSessions(analyticsFilters),
    enabled: Boolean(activeSiteId) && activeTab === "sessions",
  });

  const sessionDetailQuery = useQuery({
    queryKey: ["website-analytics", "session", selectedSessionId],
    queryFn: () => getWebsiteSession(selectedSessionId!),
    enabled: Boolean(selectedSessionId),
  });
  const recordingsQuery = useQuery({
    queryKey: ["website-analytics", "recordings", analyticsFilters],
    queryFn: () => getWebsiteRecordings(analyticsFilters),
    enabled: Boolean(activeSiteId) && activeTab === "recordings",
  });
  const heatmapsQuery = useQuery({
    queryKey: ["website-analytics", "heatmaps", analyticsFilters],
    queryFn: () => getWebsiteHeatmaps(analyticsFilters),
    enabled: Boolean(activeSiteId) && activeTab === "heatmaps",
  });
  const segmentsQuery = useQuery({
    queryKey: ["website-analytics", "segments", activeSiteId],
    queryFn: () => getWebsiteAnalyticsSegments({ siteId: activeSiteId }),
    enabled: Boolean(activeSiteId) && showAdvancedFilters,
  });
  const filterOptionsQuery = useQuery({
    queryKey: ["website-analytics", "filter-options", activeSiteId, filters.dateFrom, filters.dateTo],
    queryFn: () => getWebsiteFilterOptions({ siteId: activeSiteId, ...(filters.dateFrom ? { dateFrom: localDayStart(filters.dateFrom) } : {}), ...(filters.dateTo ? { dateTo: localDayEnd(filters.dateTo) } : {}) }),
    enabled: Boolean(activeSiteId) && showAdvancedFilters,
  });
  const funnelsQuery = useQuery({
    queryKey: ["website-analytics", "funnels", activeSiteId],
    queryFn: () => getWebsiteFunnels({ siteId: activeSiteId }),
    enabled: Boolean(activeSiteId) && activeTab === "funnels",
  });
  const selectedFunnel = (funnelsQuery.data || []).find((funnel) => funnel.id === selectedFunnelId) || (funnelsQuery.data || [])[0];
  const selectedRun = selectedRunId
    ? ((selectedFunnel?.runs || []).find((run) => run.id === selectedRunId) as WebsiteFunnelRun | undefined)
    : (selectedFunnel?.runs?.[0] as WebsiteFunnelRun | undefined);
  const runSessionsQuery = useQuery({
    queryKey: ["website-analytics", "funnel-run-sessions", selectedRun?.id],
    queryFn: () => getWebsiteFunnelRunSessions(selectedRun!.id, { droppedOff: true }),
    enabled: activeTab === "funnels" && Boolean(selectedRun?.id),
  });
  const journeyAggregatesQuery = useQuery({
    queryKey: ["website-analytics", "journey-aggregates", analyticsFilters],
    queryFn: () => getWebsiteJourneyAggregates(analyticsFilters),
    enabled: Boolean(activeSiteId) && activeTab === "funnels",
  });
  const journeyPathsQuery = useQuery({
    queryKey: ["website-analytics", "journey-paths", analyticsFilters],
    queryFn: () => getWebsiteJourneyPaths(analyticsFilters),
    enabled: Boolean(activeSiteId) && activeTab === "funnels",
  });
  const journeyDetailQuery = useQuery({
    queryKey: ["website-analytics", "journey-path", selectedJourneyId],
    queryFn: () => getWebsiteJourneyPath(selectedJourneyId!),
    enabled: Boolean(selectedJourneyId),
  });
  const effectiveHeatmapId = selectedHeatmapId || heatmapsQuery.data?.[0]?.id || "";
  const heatmapPointsQuery = useQuery({
    queryKey: ["website-analytics", "heatmap-points", effectiveHeatmapId, heatmapForm.type],
    queryFn: () => getWebsiteHeatmapPoints(effectiveHeatmapId, { type: heatmapForm.type, limit: 8000 }),
    enabled: activeTab === "heatmaps" && Boolean(effectiveHeatmapId),
  });
  const comparePointsQuery = useQuery({
    queryKey: ["website-analytics", "heatmap-points", compareHeatmapId, heatmapForm.type],
    queryFn: () => getWebsiteHeatmapPoints(compareHeatmapId, { type: heatmapForm.type, limit: 8000 }),
    enabled: activeTab === "heatmaps" && Boolean(compareHeatmapId),
  });
  const behaviorQueryParams = {
    ...analyticsFilters,
    limit: 200,
    ...(behaviorFilters.type !== "all" ? { type: behaviorFilters.type } : {}),
    ...(behaviorFilters.severity !== "all" ? { severity: behaviorFilters.severity } : {}),
    ...(behaviorFilters.status !== "all" ? { status: behaviorFilters.status } : {}),
    ...(behaviorFilters.path.trim() ? { path: behaviorFilters.path.trim() } : {}),
  };
  const behaviorIssuesQuery = useQuery({
    queryKey: ["website-analytics", "behavior-issues", behaviorQueryParams],
    queryFn: () => getWebsiteBehaviorIssues(behaviorQueryParams),
    enabled: Boolean(activeSiteId) && activeTab === "behavior",
  });
  const behaviorSignalsQuery = useQuery({
    queryKey: ["website-analytics", "behavior-signals", behaviorQueryParams],
    queryFn: () => getWebsiteBehaviorSignals(behaviorQueryParams),
    enabled: Boolean(activeSiteId) && activeTab === "behavior",
  });
  const issueDetailQuery = useQuery({
    queryKey: ["website-analytics", "behavior-issue", selectedIssueId],
    queryFn: () => getWebsiteBehaviorIssue(selectedIssueId!),
    enabled: Boolean(selectedIssueId),
  });
  const recordingDetailQuery = useQuery({
    queryKey: ["website-analytics", "recording", selectedRecordingId],
    queryFn: () => getWebsiteRecording(selectedRecordingId!),
    enabled: Boolean(selectedRecordingId),
  });
  const recordingChunksQuery = useQuery({
    queryKey: ["website-analytics", "recording", selectedRecordingId, "chunks"],
    queryFn: () => getWebsiteRecordingChunks(selectedRecordingId!),
    enabled: Boolean(selectedRecordingId),
  });
  const aiInsightParams = {
    siteId: activeSiteId,
    ...(filters.dateFrom ? { dateFrom: localDayStart(filters.dateFrom) } : {}),
    ...(filters.dateTo ? { dateTo: localDayEnd(filters.dateTo) } : {}),
    ...(aiFilters.type !== "all" ? { type: aiFilters.type } : {}),
    ...(aiFilters.severity !== "all" ? { severity: aiFilters.severity } : {}),
    ...(aiFilters.status !== "all" ? { status: aiFilters.status } : {}),
  };
  const aiInsightsQuery = useQuery({
    queryKey: ["website-analytics", "ai-insights", aiInsightParams],
    queryFn: () => getWebsiteAiInsights(aiInsightParams),
    enabled: Boolean(activeSiteId) && activeTab === "ai",
  });
  const aiConversationsQuery = useQuery({
    queryKey: ["website-analytics", "ai-conversations", activeSiteId],
    queryFn: () => getWebsiteAiConversations({ siteId: activeSiteId }),
    enabled: Boolean(activeSiteId) && activeTab === "ai",
  });
  const selectedAiConversation = selectedAiConversationId
    ? (aiConversationsQuery.data || []).find((item) => item.id === selectedAiConversationId)
    : (aiConversationsQuery.data || [])[0];
  const aiMessagesQuery = useQuery({
    queryKey: ["website-analytics", "ai-messages", selectedAiConversation?.id],
    queryFn: () => getWebsiteAiMessages(selectedAiConversation!.id),
    enabled: activeTab === "ai" && Boolean(selectedAiConversation?.id),
  });
  const liveQueryParams = {
    siteId: activeSiteId,
    ...(liveFilters.path ? { path: liveFilters.path } : {}),
    ...(liveFilters.country ? { country: liveFilters.country } : {}),
    ...(liveFilters.device ? { device: liveFilters.device } : {}),
    ...(liveFilters.hasJsError !== "all" ? { hasJsError: liveFilters.hasJsError } : {}),
    ...(liveFilters.hasBehaviorSignal !== "all" ? { hasBehaviorSignal: liveFilters.hasBehaviorSignal } : {}),
  };
  const liveOverviewQuery = useQuery({
    queryKey: ["website-analytics", "live-overview", liveQueryParams],
    queryFn: () => getWebsiteLiveOverview(liveQueryParams),
    enabled: Boolean(activeSiteId) && activeTab === "live",
    refetchInterval: activeTab === "live" ? 5000 : false,
  });
  const liveSessionsQuery = useQuery({
    queryKey: ["website-analytics", "live-sessions", liveQueryParams],
    queryFn: () => getWebsiteLiveSessions(liveQueryParams),
    enabled: Boolean(activeSiteId) && activeTab === "live",
    refetchInterval: activeTab === "live" ? 5000 : false,
  });
  const integrationsQuery = useQuery({
    queryKey: ["website-analytics", "integrations", activeSiteId],
    queryFn: () => getWebsiteAnalyticsIntegrations({ siteId: activeSiteId }),
    enabled: Boolean(activeSiteId) && activeTab === "integrations",
  });
  const selectedIntegration = selectedIntegrationId
    ? (integrationsQuery.data || []).find((item) => item.id === selectedIntegrationId)
    : (integrationsQuery.data || [])[0];
  const integrationDeliveriesQuery = useQuery({
    queryKey: ["website-analytics", "integration-deliveries", selectedIntegration?.id],
    queryFn: () => getWebsiteAnalyticsIntegrationDeliveries(selectedIntegration!.id),
    enabled: activeTab === "integrations" && Boolean(selectedIntegration?.id),
  });
  const reportOverviewQuery = useQuery({ queryKey: ["website-analytics", "report-overview", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportOverview(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const reportPagesQuery = useQuery({ queryKey: ["website-analytics", "report-pages", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportPages(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const reportAcquisitionQuery = useQuery({ queryKey: ["website-analytics", "report-acquisition", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportAcquisition(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const reportBehaviorQuery = useQuery({ queryKey: ["website-analytics", "report-behavior", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportBehavior(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const reportTechnicalQuery = useQuery({ queryKey: ["website-analytics", "report-technical", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportTechnical(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const reportConversionsQuery = useQuery({ queryKey: ["website-analytics", "report-conversions", analyticsFilters], queryFn: () => getWebsiteAnalyticsReportConversions(analyticsFilters), enabled: Boolean(activeSiteId) && activeTab === "reports" });
  const retentionPreviewQuery = useQuery({ queryKey: ["website-analytics", "retention-preview", activeSiteId], queryFn: () => getWebsiteAnalyticsRetentionPreview({ siteId: activeSiteId }), enabled: Boolean(activeSiteId) && activeTab === "admin" });
  const storageUsageQuery = useQuery({ queryKey: ["website-analytics", "storage", activeSiteId], queryFn: () => getWebsiteAnalyticsStorageUsage({ siteId: activeSiteId }), enabled: Boolean(activeSiteId) && activeTab === "admin" });
  const ingestionHealthQuery = useQuery({ queryKey: ["website-analytics", "ingestion", activeSiteId], queryFn: () => getWebsiteAnalyticsIngestionHealth({ siteId: activeSiteId }), enabled: Boolean(activeSiteId) && activeTab === "admin" });

  /* The top bar's "Export Report" action: download the Reports tab data (same filters and
     query cache) as one CSV. */
  const reportExportRunning = useRef(false);
  useEffect(() => {
    const onExport = async () => {
      if (reportExportRunning.current) return;
      if (!activeSiteId) {
        toast({ title: "Nothing to export yet", description: "Add a website and collect some traffic, then export the report." });
        return;
      }
      reportExportRunning.current = true;
      try {
        const fetchReport = <T,>(name: string, fn: (params: Record<string, unknown>) => Promise<T>) =>
          queryClient.fetchQuery({ queryKey: ["website-analytics", name, analyticsFilters], queryFn: () => fn(analyticsFilters) });
        const [overview, pages, acquisition, behavior, technical, conversions] = await Promise.all([
          fetchReport("report-overview", getWebsiteAnalyticsReportOverview),
          fetchReport("report-pages", getWebsiteAnalyticsReportPages),
          fetchReport("report-acquisition", getWebsiteAnalyticsReportAcquisition),
          fetchReport("report-behavior", getWebsiteAnalyticsReportBehavior),
          fetchReport("report-technical", getWebsiteAnalyticsReportTechnical),
          fetchReport("report-conversions", getWebsiteAnalyticsReportConversions),
        ]);
        const rows: Array<{ section: string; item: string; value: unknown }> = [];
        const o = overview || {};
        [["Sessions", o.sessions], ["Unique visitors", o.uniqueVisitors], ["Page views", o.pageViews], ["Average duration (ms)", o.averageDurationMs], ["Behavior issues", o.behaviorIssues], ["Funnel conversions", o.funnelConversions]]
          .forEach(([item, value]) => rows.push({ section: "Overview", item: String(item), value: value ?? "" }));
        (pages || []).forEach((row: any) => rows.push({ section: "Top pages", item: row.path || "-", value: row.pageViews ?? "" }));
        (acquisition || []).forEach((row: any) => rows.push({ section: "Acquisition", item: row.name || "-", value: row.sessions ?? "" }));
        (behavior || []).forEach((row: any) => rows.push({ section: "Behavior issues", item: row.type || "-", value: row.occurrenceCount ?? "" }));
        (technical || []).forEach((row: any) => rows.push({ section: "Technical errors", item: [row.message, row.path].filter(Boolean).join(" · ") || "-", value: row.count ?? "" }));
        (conversions || []).forEach((row: any) => rows.push({ section: "Funnel conversions (%)", item: row.funnel?.name || "-", value: row.conversionRate ?? "" }));
        downloadCsv(`zodo-website-analytics-${filters.dateFrom || "start"}-to-${filters.dateTo || "today"}`, rows, [
          { label: "Section", get: (r: any) => r.section },
          { label: "Item", get: (r: any) => r.item },
          { label: "Value", get: (r: any) => r.value },
        ]);
        toast({ title: "Report exported", description: `${selectedSite?.name || "Website"} analytics saved as CSV.` });
      } catch (error) {
        showWebsiteAnalyticsError(error);
      } finally {
        reportExportRunning.current = false;
      }
    };
    const listener = () => { void onExport(); };
    window.addEventListener("zodo:website-analytics-export", listener);
    return () => window.removeEventListener("zodo:website-analytics-export", listener);
  }, [activeSiteId, analyticsFilters, filters.dateFrom, filters.dateTo, queryClient, selectedSite?.name]);

  const createMutation = useMutation<WebsiteAnalyticsSite, Error, Parameters<typeof createWebsiteAnalyticsSite>[0]>({
    mutationFn: withWebsiteAnalyticsPermission(canCreateWebsiteAnalytics, "create", createWebsiteAnalyticsSite),
    onSuccess: async (site) => {
      setForm({ name: "", domain: "" });
      setSelectedSiteId(site.id);
      requestedSnippetSiteId.current = null;
      setSnippet("");
      setPrivacyDraft(null);
      setPrivacyInputDraft(null);
      setActiveTab("privacy");
      await queryClient.invalidateQueries({ queryKey: ["website-analytics"] });
      toast({ title: "Website added", description: "Generate its tracking script and install it on your website." });
    },
  });

  const snippetMutation = useMutation({
    mutationFn: getWebsiteAnalyticsSnippet,
    onMutate: (siteId: string) => {
      requestedSnippetSiteId.current = siteId;
      setSnippet("");
    },
    onSuccess: (data, siteId) => {
      if (requestedSnippetSiteId.current === siteId) setSnippet(data.snippet);
    },
    onError: (error: Error) => toast({ title: "Could not load tracking script", description: error.message, variant: "destructive" }),
  });
  const updateSiteMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, privacySettings }: { id: string; privacySettings: Record<string, unknown> }) => updateWebsiteAnalyticsSite(id, { privacySettings }),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "sites"] });
      setPrivacyDraft(null);
      setPrivacyInputDraft(null);
      toast({ title: "Privacy settings saved" });
    },
  });
  const siteStatusMutation = useMutation<WebsiteAnalyticsSite, Error, { id: string; isActive: boolean }>({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, isActive }: { id: string; isActive: boolean }) => updateWebsiteAnalyticsSite(id, { isActive }),
    ),
    onSuccess: async (_site, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "sites"] });
      toast({ title: variables.isActive ? "Website reactivated" : "Website disabled" });
    },
  });
  const disableSiteMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canDeleteWebsiteAnalytics, "delete", deleteWebsiteAnalyticsSite),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "sites"] });
      toast({ title: "Website disabled", description: "Public tracking calls for this site will now be rejected." });
    },
  });
  const favoriteMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, isFavorite }: { id: string; isFavorite: boolean }) => setWebsiteRecordingFavorite(id, isFavorite),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "recordings"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "recording", selectedRecordingId] });
    },
  });
  const labelsMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, labels }: { id: string; labels: string[] }) => setWebsiteRecordingLabels(id, labels),
    ),
    onSuccess: async () => {
      setLabelDraft("");
      toast({ title: "Recording labels saved" });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "recordings"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "recording", selectedRecordingId] });
    },
  });
  const shareMutation = useMutation<Awaited<ReturnType<typeof shareWebsiteRecording>>, Error, string>({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", shareWebsiteRecording),
    onSuccess: async (result) => {
      const url = `${window.location.origin}/shared-recording/${result.shareToken}`;
      setShareUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        toast({ title: "Share link copied" });
      } catch {
        toast({ title: "Share link ready", description: "Copy the link shown in the recording details." });
      }
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "recording", selectedRecordingId] });
    },
  });
  const heatmapMutation = useMutation<Awaited<ReturnType<typeof createWebsiteHeatmapSnapshot>>, Error, Parameters<typeof createWebsiteHeatmapSnapshot>[0]>({
    mutationFn: withWebsiteAnalyticsPermission(canCreateWebsiteAnalytics, "create", createWebsiteHeatmapSnapshot),
    onSuccess: async (snapshot) => {
      setSelectedHeatmapId(snapshot.id);
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "heatmaps"] });
      toast({ title: "Heatmap generated", description: "Snapshot is ready to inspect." });
    },
  });
  const segmentMutation = useMutation<WebsiteAnalyticsSegment, Error, void>({
    mutationFn: withWebsiteAnalyticsPermission(canCreateWebsiteAnalytics, "create", () => createWebsiteAnalyticsSegment({
        name: segmentName,
        siteId: activeSiteId,
        filters: analyticsFilters,
        isShared: true,
      })),
    onSuccess: async (segment) => {
      setSegmentName("");
      setFilters((current) => ({ ...current, segmentId: segment.id }));
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "segments"] });
      toast({ title: "Segment saved", description: "The current filters are now reusable." });
    },
  });
  const deleteSegmentMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canDeleteWebsiteAnalytics, "delete", deleteWebsiteAnalyticsSegment),
    onSuccess: async () => {
      setFilters((current) => ({ ...current, segmentId: "" }));
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "segments"] });
      toast({ title: "Segment deleted" });
    },
  });
  const defaultSegmentMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, isDefault }: { id: string; isDefault: boolean }) => updateWebsiteAnalyticsSegment(id, { isDefault }),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "segments"] });
      toast({ title: "Default segment updated" });
    },
  });
  const tagMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ sessionId, name }: { sessionId: string; name: string }) => createWebsiteSessionTag(sessionId, { name }),
    ),
    onSuccess: async () => {
      setTagDraft("");
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "session", selectedSessionId] });
    },
  });
  const createFunnelMutation = useMutation<WebsiteFunnel, Error, void>({
    mutationFn: withWebsiteAnalyticsPermission(
      canCreateWebsiteAnalytics,
      "create",
      () => createWebsiteFunnel({ siteId: activeSiteId, name: funnelForm.name, description: funnelForm.description, steps: funnelForm.steps, segmentId: filters.segmentId || undefined }),
    ),
    onSuccess: async (funnel) => {
      setSelectedFunnelId(funnel.id);
      setFunnelForm((current) => ({ ...current, name: "", description: "" }));
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "funnels"] });
      toast({ title: "Funnel saved" });
    },
  });
  const runFunnelMutation = useMutation<WebsiteFunnelRun, Error, string>({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      (id: string) => runWebsiteFunnel(id, { ...getWebsiteAnalyticsActionDateRange(filters.dateFrom, filters.dateTo), segmentId: filters.segmentId || undefined, filters: analyticsFilters }),
    ),
    onSuccess: async (run) => {
      setSelectedRunId(run.id);
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "funnels"] });
      toast({ title: "Funnel analyzed", description: `${run.totalConversions} conversions from ${run.totalEntrants} entrants.` });
    },
  });
  const journeyAnalyzeMutation = useMutation<Awaited<ReturnType<typeof analyzeWebsiteJourneys>>, Error, void>({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      () => analyzeWebsiteJourneys({ ...analyticsFilters, limit: undefined, siteId: activeSiteId, ...getWebsiteAnalyticsActionDateRange(filters.dateFrom, filters.dateTo) }),
    ),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "journey"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "journey-paths"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "journey-aggregates"] });
      toast({ title: "Journeys analyzed", description: `${result.pathCount} paths extracted.` });
    },
  });
  const deleteTagMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ sessionId, tagId }: { sessionId: string; tagId: string }) => deleteWebsiteSessionTag(sessionId, tagId),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "sessions"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "session", selectedSessionId] });
    },
  });
  const issueStatusMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, status }: { id: string; status: "OPEN" | "IGNORED" | "RESOLVED" }) => updateWebsiteBehaviorIssueStatus(id, status),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "behavior-issues"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "behavior-issue", selectedIssueId] });
      toast({ title: "Issue status updated" });
    },
  });
  const analyzeSessionMutation = useMutation<Awaited<ReturnType<typeof analyzeWebsiteBehaviorSession>>, Error, string>({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", analyzeWebsiteBehaviorSession),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "behavior"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "behavior-issues"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "behavior-signals"] });
      toast({ title: "Session analyzed", description: `${result.signalCount} behavior signals found.` });
    },
  });
  const generateAiInsightMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", (type: string) => generateWebsiteAiInsight({
        type,
        siteId: activeSiteId,
        filters: analyticsFilters,
        dateFrom: filters.dateFrom ? localDayStart(filters.dateFrom) : undefined,
        dateTo: filters.dateTo ? localDayEnd(filters.dateTo) : undefined,
      })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-insights"] });
      toast({ title: "AI insight generated" });
    },
  });
  const updateAiInsightMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      ({ id, status }: { id: string; status: "GENERATED" | "DISMISSED" | "ARCHIVED" }) => updateWebsiteAiInsightStatus(id, status),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-insights"] });
    },
  });
  const createAiConversationMutation = useMutation<WebsiteAiConversation, Error, void>({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      () => createWebsiteAiConversation({ siteId: activeSiteId, filters: analyticsFilters, title: "Website analytics chat" }),
    ),
    onSuccess: async (conversation) => {
      setSelectedAiConversationId(conversation.id);
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-conversations"] });
    },
  });
  const sendAiMessageMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", async () => {
      const content = aiPrompt.trim();
      if (!content) throw new Error("Message is required");
      const conversation = selectedAiConversation || await createWebsiteAiConversation({ siteId: activeSiteId, filters: analyticsFilters, title: content.slice(0, 80) });
      setSelectedAiConversationId(conversation.id);
      return createWebsiteAiMessage(conversation.id, { content });
    }),
    onSuccess: async () => {
      setAiPrompt("");
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-conversations"] });
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-messages"] });
    },
  });
  const sessionAiSummaryMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", summarizeWebsiteAiSession),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-insights"] });
      toast({ title: "Session AI summary generated" });
    },
  });
  const recordingAiSummaryMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", summarizeWebsiteAiRecording),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "ai-insights"] });
      toast({ title: "Recording AI summary generated" });
    },
  });
  const createIntegrationMutation = useMutation<WebsiteAnalyticsIntegration, Error, void>({
    mutationFn: withWebsiteAnalyticsPermission(canCreateWebsiteAnalytics, "create", () => createWebsiteAnalyticsIntegration({
        siteId: activeSiteId,
        provider: integrationForm.provider,
        name: integrationForm.name || integrationForm.provider.replace(/_/g, " "),
        config: { webhookUrl: integrationForm.webhookUrl.trim(), events: parseWebhookEvents(integrationForm.events) },
        secretConfig: integrationForm.signingSecret ? { signingSecret: integrationForm.signingSecret } : {},
      })),
    onSuccess: async (integration) => {
      setSelectedIntegrationId(integration.id);
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "integrations"] });
      toast({ title: "Integration saved" });
    },
  });
  const funnelStepsReady = funnelForm.steps.length >= 2 && funnelForm.steps.every((step) => String(step.value || "").trim());
  const webhookUrlInvalid = integrationForm.webhookUrl.trim() !== "" && !isValidWebhookUrl(integrationForm.webhookUrl);
  // Only custom webhooks deliver anything today; the other providers have no connection yet.
  const canSaveIntegration = integrationForm.provider === "CUSTOM_WEBHOOK" && isValidWebhookUrl(integrationForm.webhookUrl);
  const deleteIntegrationMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canDeleteWebsiteAnalytics, "delete", deleteWebsiteAnalyticsIntegration),
    onSuccess: async () => {
      setSelectedIntegrationId("");
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "integrations"] });
      toast({ title: "Integration deleted" });
    },
  });
  const testIntegrationMutation = useMutation<WebsiteAnalyticsWebhookDelivery, Error, string>({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", testWebsiteAnalyticsIntegration),
    onSuccess: async (delivery) => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics", "integration-deliveries"] });
      toast({
        title: delivery.status === "SENT" ? "Integration test delivered" : "Integration test failed",
        description: delivery.status === "SENT" ? undefined : delivery.responseBody || "Check the delivery log.",
        variant: delivery.status === "SENT" ? undefined : "destructive",
      });
    },
  });
  const visitorExportMutation = useMutation<Awaited<ReturnType<typeof exportWebsiteAnalyticsVisitor>>, Error, Parameters<typeof exportWebsiteAnalyticsVisitor>[0]>({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", exportWebsiteAnalyticsVisitor),
    onSuccess: (data, variables) => {
      setPrivacyExport(data);
      // "Export" should hand the visitor's data back as a file, not only render it.
      const identifier = String(variables.visitorId || variables.externalUserId || "visitor").trim().replace(/[^a-zA-Z0-9_-]/g, "_");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `visitor-export-${identifier}-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.URL.revokeObjectURL(url);
      toast({ title: "Visitor data exported", description: "The JSON export has been downloaded." });
    },
  });
  const visitorDeleteMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(canUpdateWebsiteAnalytics, "update", deleteWebsiteAnalyticsVisitor),
    onSuccess: async () => {
      setPrivacyExport(null);
      await queryClient.invalidateQueries({ queryKey: ["website-analytics"] });
      toast({ title: "Visitor data deleted" });
    },
  });
  const retentionCleanupMutation = useMutation({
    mutationFn: withWebsiteAnalyticsPermission(
      canUpdateWebsiteAnalytics,
      "update",
      () => runWebsiteAnalyticsRetentionCleanup({ siteId: activeSiteId }),
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["website-analytics"] });
      toast({ title: "Retention cleanup completed" });
    },
  });

  const lastVisit = latestSessionQuery.data?.[0]?.startedAt;
  const trackingState = selectedSite && !latestSessionQuery.isPending && !latestSessionQuery.isError
    ? getWebsiteTrackingState(selectedSite, lastVisit)
    : null;
  const trackingLabel = trackingState === "paused" ? "Tracking paused"
    : trackingState === "recent" ? "Visits in the last 7 days"
    : trackingState === "quiet" ? "No visits in the last 7 days"
    : trackingState === "awaiting" ? "Awaiting first visit"
    : latestSessionQuery.isError ? "Last visit unavailable" : "Checking activity";
  const selectSite = (id: string) => {
    setSelectedSiteId(id);
    requestedSnippetSiteId.current = null;
    setSnippet("");
    setPrivacyDraft(null);
    setPrivacyInputDraft(null);
    setFilters((current) => ({ ...current, segmentId: "" }));
    // Selections belong to the previous site; clear them so its data is not shown under this one.
    setSelectedSessionId(null);
    setSelectedRecordingId(null);
    setSelectedHeatmapId("");
    setCompareHeatmapId("");
    setSelectedIssueId(null);
    setSelectedFunnelId("");
    setSelectedRunId("");
    setSelectedJourneyId(null);
    setSelectedAiConversationId("");
    setSelectedIntegrationId("");
  };
  const setDatePreset = (days: number | null) => {
    const today = new Date();
    setFilters((current) => ({
      ...current,
      dateFrom: days === null ? "" : localDayAgo(days, today),
      dateTo: days === null ? "" : localDay(today),
    }));
  };
  const clearAdvancedFilters = () => setFilters((current) => ({
    ...current,
    segmentId: "", country: "", browser: "", os: "", device: "", path: "", referrer: "",
    externalUserId: "", tags: "", labels: "", hasJsError: "all", hasRecording: "all",
    isFavorite: "all", behaviorTypes: "",
  }));
  const showAllSessions = () => {
    clearAdvancedFilters();
    setDatePreset(null);
    setActiveTab("sessions");
  };
  const sessions = sessionsQuery.data || [];
  const sessionDetail = sessionDetailQuery.data;
  const recordings = recordingsQuery.data || [];
  const heatmaps = heatmapsQuery.data || [];
  const segments = segmentsQuery.data || [];
  const filterOptions = filterOptionsQuery.data;
  const behaviorIssues = behaviorIssuesQuery.data || [];
  const behaviorSignals = behaviorSignalsQuery.data || [];
  const selectedIssue = issueDetailQuery.data;
  const aiInsights = aiInsightsQuery.data || [];
  const aiConversations = aiConversationsQuery.data || [];
  const aiMessages = aiMessagesQuery.data || [];
  const liveOverview = liveOverviewQuery.data;
  const liveSessions = liveSessionsQuery.data || [];
  const integrations = integrationsQuery.data || [];
  const integrationDeliveries = integrationDeliveriesQuery.data || [];
  const reportOverview = reportOverviewQuery.data || {};
  const funnels = funnelsQuery.data || [];
  const journeyAggregates = journeyAggregatesQuery.data || [];
  const journeyPaths = journeyPathsQuery.data || [];
  const selectedJourney = journeyDetailQuery.data;
  const runSessions = runSessionsQuery.data || [];
  const selectedHeatmap = heatmaps.find((item) => item.id === effectiveHeatmapId) || heatmaps[0];
  const compareHeatmap = heatmaps.find((item) => item.id === compareHeatmapId);
  const heatmapPoints = heatmapPointsQuery.data || [];
  const comparePoints = comparePointsQuery.data || [];
  const recordingDetail = recordingDetailQuery.data;
  const replayEvents = useMemo(
    () => prepareReplayEvents((recordingChunksQuery.data?.chunks || []).flatMap((chunk) => chunk.events || [])),
    [recordingChunksQuery.data],
  );
  const replayUnavailableState = getReplayUnavailableState({
    chunks: recordingChunksQuery.data?.chunks,
    status: recordingDetail?.status,
    isLoading: recordingChunksQuery.isPending,
    isError: recordingChunksQuery.isError,
  });
  const behaviorSummary = useMemo(() => {
    const types = ["RAGE_CLICK", "DEAD_CLICK", "QUICK_BACK", "EXCESSIVE_SCROLL", "JS_ERROR", "BROKEN_INTERACTION"];
    return types.map((type) => ({
      type,
      count: behaviorIssues.filter((issue) => issue.type === type).reduce((sum, issue) => sum + (issue.occurrenceCount || 0), 0),
    }));
  }, [behaviorIssues]);
  const severitySummary = useMemo(() => {
    return ["HIGH", "MEDIUM", "LOW"].map((severity) => ({
      severity,
      count: behaviorIssues.filter((issue) => issue.severity === severity).length,
    }));
  }, [behaviorIssues]);
  const topAffectedPages = useMemo(() => {
    const map = new Map<string, number>();
    behaviorIssues.forEach((issue) => {
      const key = issue.path || issue.url || "Unknown page";
      map.set(key, (map.get(key) || 0) + (issue.occurrenceCount || 0));
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [behaviorIssues]);

  useEffect(() => {
    if (!playerRef.current || replayEvents.length < 2) return;
    const target = playerRef.current;
    target.replaceChildren();
    const player = new rrwebPlayer({
      target,
      props: {
        events: replayEvents,
        width: Math.min(900, target.clientWidth || 900),
        height: 520,
        showController: true,
        speedOption: [0.5, 1, 1.5, 2, 4],
      },
    } as any);
    return () => {
      if ("$destroy" in player && typeof player.$destroy === "function") {
        player.$destroy();
      }
      target.replaceChildren();
    };
  }, [replayEvents]);

  useEffect(() => {
    setShareUrl("");
  }, [selectedRecordingId]);

  useEffect(() => {
    if (!activeSiteId || activeTab !== "live") {
      setLiveStatus("disconnected");
      return;
    }
    setLiveStatus("connecting");
    const source = createWebsiteLiveEventSource(liveQueryParams);
    const refresh = () => {
      void liveOverviewQuery.refetch();
      void liveSessionsQuery.refetch();
    };
    source.onopen = () => setLiveStatus("connected");
    source.addEventListener("connected", () => setLiveStatus("connected"));
    source.onerror = () => setLiveStatus("disconnected");
    ["overview.updated", "session.started", "session.updated", "session.ended", "event.received", "error.received", "behavior.detected", "recording.started", "recording.ended"].forEach((type) => {
      source.addEventListener(type, (event) => {
        let payload: Record<string, unknown> = {};
        try {
          payload = JSON.parse((event as MessageEvent).data || "{}");
        } catch {
          refresh();
          return;
        }
        if (["event.received", "error.received", "behavior.detected"].includes(type)) {
          setLiveEvents((current) => [{ id: `${type}-${Date.now()}-${Math.random()}`, type, payload, at: new Date().toISOString() }, ...current].slice(0, 80));
        }
        refresh();
      });
    });
    return () => source.close();
  }, [activeSiteId, activeTab, liveFilters.path, liveFilters.country, liveFilters.device, liveFilters.hasJsError, liveFilters.hasBehaviorSignal]);

  const copySnippet = async () => {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet);
      toast({ title: "Snippet copied", description: "Paste it before the closing body tag on your website." });
    } catch {
      toast({ title: "Could not copy snippet", description: "Select the script text and copy it manually.", variant: "destructive" });
    }
  };

  const privacy = (selectedSite && privacyDraft?.siteId === selectedSite.id ? privacyDraft.values : selectedSite?.privacySettings || {}) as Record<string, any>;
  const privacyDirty = Boolean(selectedSite && (privacyDraft?.siteId === selectedSite.id || privacyInputDraft?.siteId === selectedSite.id));
  const updatePrivacy = (patch: Record<string, unknown>) => {
    if (!canUpdateWebsiteAnalytics || !selectedSite) return;
    setPrivacyDraft({ siteId: selectedSite.id, values: { ...privacy, ...patch } });
  };
  const getPrivacyInputValue = (key: PrivacyInputKey): string => {
    if (selectedSite && privacyInputDraft?.siteId === selectedSite.id && privacyInputDraft.values[key] !== undefined) {
      return privacyInputDraft.values[key]!;
    }
    if (key === "dataRetentionDays") return String(privacy.dataRetentionDays || privacy.retentionDays || 30);
    if (key === "recordingRetentionDays") return String(privacy.recordingRetentionDays || 30);
    return Array.isArray(privacy[key]) ? privacy[key].join(", ") : "";
  };
  const updatePrivacyInput = (key: PrivacyInputKey, value: string) => {
    if (!canUpdateWebsiteAnalytics || !selectedSite) return;
    setPrivacyInputDraft((current) => ({
      siteId: selectedSite.id,
      values: { ...(current?.siteId === selectedSite.id ? current.values : {}), [key]: value },
    }));
  };
  const savePrivacy = () => {
    if (!canUpdateWebsiteAnalytics || !selectedSite || !privacyDirty) return;
    const nextPrivacy = { ...privacy };
    const inputs = privacyInputDraft?.siteId === selectedSite.id ? privacyInputDraft.values : {};
    for (const [key, value] of Object.entries(inputs) as Array<[PrivacyInputKey, string]>) {
      if (key === "dataRetentionDays" || key === "recordingRetentionDays") {
        const days = Number(value);
        if (!Number.isInteger(days) || days < 1) {
          toast({ title: "Invalid retention period", description: "Enter a whole number of days greater than zero.", variant: "destructive" });
          return;
        }
        nextPrivacy[key] = days;
        if (key === "dataRetentionDays") nextPrivacy.retentionDays = days;
      } else {
        nextPrivacy[key] = value.split(",").map((item) => item.trim()).filter(Boolean);
      }
    }
    updateSiteMutation.mutate({ id: selectedSite.id, privacySettings: nextPrivacy });
  };

  const generateHeatmap = () => {
    if (!canCreateWebsiteAnalytics || !activeSiteId) return;
    if (heatmapForm.dateFrom > heatmapForm.dateTo) {
      toast({ title: "Invalid date range", description: "The end date must be on or after the start date.", variant: "destructive" });
      return;
    }
    heatmapMutation.mutate({
      siteId: activeSiteId,
      path: heatmapForm.path || "/",
      deviceType: heatmapForm.deviceType,
      dateFrom: new Date(`${heatmapForm.dateFrom}T00:00:00`).toISOString(),
      dateTo: new Date(`${heatmapForm.dateTo}T23:59:59`).toISOString(),
    });
  };

  const renderHeatmapCanvas = (points: WebsiteHeatmapPoint[], snapshot?: WebsiteHeatmapSnapshot, label = "Heatmap") => {
    const displayPoints = points.filter((point) => point.type.toLowerCase() === heatmapForm.type || (heatmapForm.type === "click" && point.type === "CLICK")).slice(0, 1200);
    return (
      <div className="card wtp-flush">
        <div className="border-b border-border p-4">
          <h3 className="text-sm font-semibold text-foreground">{label}</h3>
          <p className="mt-1 truncate text-xs text-muted-foreground">{snapshot?.path || heatmapForm.path || "/"}</p>
        </div>
        <div className="relative mx-auto my-5 h-[min(520px,70vh)] min-h-[320px] w-full max-w-[840px] overflow-hidden rounded-md border border-border bg-gradient-to-b from-card to-background">
          <div className="absolute inset-x-0 top-0 truncate border-b border-dashed border-border bg-card/80 px-3 py-2 text-xs text-muted-foreground" title={snapshot?.url || undefined}>{snapshot?.url ? `Page: ${snapshot.url}` : "Page layout not captured. Dots show where visitors interacted, scaled to the page."}</div>
          {heatmapForm.type === "scroll" ? (
            <div className="absolute inset-x-0 top-10 bottom-0">
              {((snapshot?.metadata?.scrollBands as any[]) || []).map((band, index) => (
                <div key={band.depth} className="absolute inset-x-0 border-t border-border" style={{ top: `${Math.max(0, Math.min(75, band.depth - 25))}%`, height: "25%", background: `hsl(var(--primary) /  ${0.08 + (band.percentage / 100) * 0.42})` }}>
                  <span className="ml-3 text-xs font-medium text-foreground">{band.depth}% depth · {band.percentage}%</span>
                </div>
              ))}
            </div>
          ) : displayPoints.map((point, index) => (
            <span
              key={`${point.id}-${index}`}
              className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[1px]"
              style={{
                left: `${Math.max(0, Math.min(1, point.normalizedX ?? 0)) * 100}%`,
                top: `${Math.max(0, Math.min(1, point.normalizedY ?? 0)) * 100}%`,
                background: heatmapForm.type === "click" ? "rgba(239,68,68,0.5)" : "hsl(var(--primary) / 0.35)",
                boxShadow: heatmapForm.type === "click" ? "0 0 18px rgba(239,68,68,0.75)" : "0 0 18px hsl(var(--primary) / 0.55)",
              }}
              title={point.selector || point.type}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <TplPage rootClass="wtp-web-analytics">
      <TplHead page="/website-analytics">
        <button type="button" className="btn outline" onClick={() => { void queryClient.invalidateQueries({ queryKey: ["website-analytics"] }); }}>
          <TplIcon name="refresh" size={16} /> Refresh
        </button>
      </TplHead>

      <div className="wtp-stack">
        {sitesQuery.isError ? (
          <TplAlert action={<button type="button" className="btn outline sm" onClick={() => void sitesQuery.refetch()}>Retry</button>}>
            Websites could not be loaded. Check your connection or access and try again.
          </TplAlert>
        ) : null}

        <section className="card wtp-row wtp-site-bar" style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <div className="w-full max-w-sm space-y-1.5">
            <Label htmlFor="analytics-site" className="text-xs font-semibold text-muted-foreground">Website</Label>
            <select id="analytics-site" className="input" value={activeSiteId || ""} onChange={(event) => selectSite(event.target.value)} disabled={sitesQuery.isPending || sites.length === 0}>
              {sites.length === 0 ? <option value="">{sitesQuery.isPending ? "Loading websites..." : "No websites connected"}</option> : null}
              {sites.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.domain})</option>)}
            </select>
          </div>
          {selectedSite ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span className={cn("inline-flex items-center gap-2 font-medium", trackingState === "recent" ? "text-emerald-700 dark:text-emerald-400" : trackingState === "quiet" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
                <span className={cn("h-2 w-2 rounded-full", trackingState === "recent" ? "bg-emerald-500" : trackingState === "quiet" ? "bg-amber-500" : "bg-slate-400")} />
                {trackingLabel}
              </span>
              <span className="text-muted-foreground">Last visit: {latestSessionQuery.isPending ? "Checking..." : latestSessionQuery.isError ? "Unavailable" : lastVisit ? formatDate(lastVisit) : "None recorded"}</span>
              <Button size="sm" variant="outline" className="h-8 border-border" disabled={snippetMutation.isPending} onClick={() => { setActiveTab("privacy"); snippetMutation.mutate(selectedSite.id); }}>Tracking setup</Button>
            </div>
          ) : null}
        </section>

        {selectedSite ? (
          <section aria-label="All-time website totals">
            <p className="wtp-muted" style={{ margin: "0 0 12px" }}>All-time totals for {selectedSite.domain}. Date filters below apply to the analysis tabs, not these totals.</p>
            <TplKpis
              cols={5}
              tiles={[
                { id: "sessions", label: "Sessions", value: formatNumber(selectedSite.metrics?.totalSessions), icon: "layers", tone: "accent" },
                { id: "views", label: "Page views", value: formatNumber(selectedSite.metrics?.pageViews), icon: "eye", tone: "blue" },
                { id: "visitors", label: "Visitors", value: formatNumber(selectedSite.metrics?.uniqueVisitors), icon: "users", tone: "green" },
                { id: "errors", label: "JS errors", value: formatNumber(selectedSite.metrics?.jsErrors), icon: "info", tone: "red" },
                { id: "duration", label: "Avg. duration", value: formatDuration(selectedSite.metrics?.averageDurationMs), icon: "clock", tone: "amber" },
              ]}
            />
          </section>
        ) : !sitesQuery.isPending && !sitesQuery.isError ? (
          <TplAlert tone="accent">Add a website below to begin collecting analytics.</TplAlert>
        ) : null}

        {selectedSite && trackingState === "quiet" ? (
          <TplAlert
            tone="amber"
            action={(
              <span className="wtp-row" style={{ gap: 8 }}>
                <button type="button" className="btn outline sm" onClick={showAllSessions}>Browse history</button>
                <button type="button" className="btn outline sm" disabled={snippetMutation.isPending} onClick={() => { setActiveTab("privacy"); snippetMutation.mutate(selectedSite.id); }}>Check script</button>
              </span>
            )}
          >
            No visits were recorded recently. Check that the tracking script is installed, or review older sessions.
          </TplAlert>
        ) : null}

        <section className="card space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="analytics-date-from" className="text-xs font-medium text-muted-foreground">From</Label>
                <Input id="analytics-date-from" type="date" className="h-9 w-[150px] border-border bg-card" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="analytics-date-to" className="text-xs font-medium text-muted-foreground">To</Label>
                <Input id="analytics-date-to" type="date" className="h-9 w-[150px] border-border bg-card" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))} />
              </div>
              <div className="flex h-9 items-center gap-1" aria-label="Date presets">
                <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setDatePreset(7)}>7 days</Button>
                <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setDatePreset(30)}>30 days</Button>
                <Button size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setDatePreset(null)}>All time</Button>
              </div>
            </div>
            <Button size="sm" variant="outline" aria-expanded={showAdvancedFilters} aria-controls="analytics-advanced-filters" className="h-9 gap-2 border-border" onClick={() => setShowAdvancedFilters((value) => !value)}>
              <SlidersHorizontal size={15} /> Advanced filters <ChevronDown size={15} className={cn("transition-transform", showAdvancedFilters && "rotate-180")} />
            </Button>
          </div>
          {showAdvancedFilters ? <div id="analytics-advanced-filters" className="space-y-4 pt-2">
            {canCreateWebsiteAnalytics ? (
              <div className="flex flex-wrap items-center gap-3">
                <Input aria-label="Segment name" className="h-9 w-56 border-border bg-card" value={segmentName} onChange={(event) => setSegmentName(event.target.value)} placeholder="Segment name" />
                <Button disabled={!segmentName.trim() || segmentMutation.isPending} onClick={() => segmentMutation.mutate()} className="h-9 bg-primary text-white hover:bg-brand-active">Save segment</Button>
              </div>
            ) : null}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <div className="space-y-1.5">
              <Label htmlFor="wa-segment" className="text-xs font-medium text-muted-foreground">Segment</Label>
              <select id="wa-segment" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={filters.segmentId} onChange={(event) => setFilters((current) => ({ ...current, segmentId: event.target.value }))}>
                <option value="">Current filters</option>
                {segments.map((segment: WebsiteAnalyticsSegment) => <option key={segment.id} value={segment.id}>{segment.isDefault ? "★ " : ""}{segment.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="wa-country" className="text-xs font-medium text-muted-foreground">Country</Label><Input id="wa-country" list="wa-countries" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.country} onChange={(event) => setFilters((current) => ({ ...current, country: event.target.value }))} placeholder="Canada" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-browser" className="text-xs font-medium text-muted-foreground">Browser</Label><Input id="wa-browser" list="wa-browsers" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.browser} onChange={(event) => setFilters((current) => ({ ...current, browser: event.target.value }))} placeholder="Chrome" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-device" className="text-xs font-medium text-muted-foreground">Device</Label><Input id="wa-device" list="wa-devices" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.device} onChange={(event) => setFilters((current) => ({ ...current, device: event.target.value }))} placeholder="Desktop" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-os-2" className="text-xs font-medium text-muted-foreground">OS</Label><Input id="wa-os-2" list="wa-os" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.os} onChange={(event) => setFilters((current) => ({ ...current, os: event.target.value }))} placeholder="macOS" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-url-path" className="text-xs font-medium text-muted-foreground">URL / Path</Label><Input id="wa-url-path" list="wa-pages" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.path} onChange={(event) => setFilters((current) => ({ ...current, path: event.target.value }))} placeholder="/pricing" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-referrer" className="text-xs font-medium text-muted-foreground">Referrer</Label><Input id="wa-referrer" list="wa-referrers" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.referrer} onChange={(event) => setFilters((current) => ({ ...current, referrer: event.target.value }))} placeholder="google.com" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-user-id" className="text-xs font-medium text-muted-foreground">User ID</Label><Input id="wa-user-id" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.externalUserId} onChange={(event) => setFilters((current) => ({ ...current, externalUserId: event.target.value }))} placeholder="user_123" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-tags-2" className="text-xs font-medium text-muted-foreground">Tags</Label><Input id="wa-tags-2" list="wa-tags" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.tags} onChange={(event) => setFilters((current) => ({ ...current, tags: event.target.value }))} placeholder="pricing-interest" /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-labels-2" className="text-xs font-medium text-muted-foreground">Labels</Label><Input id="wa-labels-2" list="wa-labels" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.labels} onChange={(event) => setFilters((current) => ({ ...current, labels: event.target.value }))} placeholder="bug, vip" /></div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-errors" className="text-xs font-medium text-muted-foreground">Errors</Label>
              <select id="wa-errors" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={filters.hasJsError} onChange={(event) => setFilters((current) => ({ ...current, hasJsError: event.target.value }))}>
                <option value="all">All</option><option value="true">With errors</option><option value="false">No errors</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-recording" className="text-xs font-medium text-muted-foreground">Recording</Label>
              <select id="wa-recording" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={filters.hasRecording} onChange={(event) => setFilters((current) => ({ ...current, hasRecording: event.target.value }))}>
                <option value="all">All</option><option value="true">Available</option><option value="false">Missing</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-favorite" className="text-xs font-medium text-muted-foreground">Favorite</Label>
              <select id="wa-favorite" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={filters.isFavorite} onChange={(event) => setFilters((current) => ({ ...current, isFavorite: event.target.value }))}>
                <option value="all">All</option><option value="true">Favorites</option><option value="false">Not favorite</option>
              </select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="wa-behavior" className="text-xs font-medium text-muted-foreground">Behavior</Label><Input id="wa-behavior" list="wa-behaviors" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20" value={filters.behaviorTypes} onChange={(event) => setFilters((current) => ({ ...current, behaviorTypes: event.target.value }))} placeholder="RAGE_CLICK" /></div>
          </div>
          <div className="mt-6 flex flex-wrap gap-3 pt-4 border-t border-border">
            {filters.segmentId && canUpdateWebsiteAnalytics ? <Button variant="outline" className="rounded-xl border-border" disabled={defaultSegmentMutation.isPending} onClick={() => defaultSegmentMutation.mutate({ id: filters.segmentId, isDefault: true })}>Mark Default</Button> : null}
            {filters.segmentId && canDeleteWebsiteAnalytics ? <Button variant="outline" className="rounded-xl border-border text-destructive hover:text-destructive hover:bg-destructive/10" disabled={deleteSegmentMutation.isPending} onClick={async () => { if (await confirmDialog("Delete this saved segment? This cannot be undone.")) deleteSegmentMutation.mutate(filters.segmentId); }}>Delete Segment</Button> : null}
            <Button variant="outline" className="rounded-xl border-border" onClick={clearAdvancedFilters}>Clear advanced filters</Button>
          </div>
          </div> : null}
          <datalist id="wa-countries">{(filterOptions?.countries || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-browsers">{(filterOptions?.browsers || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-devices">{(filterOptions?.devices || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-os">{(filterOptions?.operatingSystems || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-pages">{(filterOptions?.pages || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-referrers">{(filterOptions?.referrers || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-tags">{(filterOptions?.tags || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-labels">{(filterOptions?.labels || []).map((item) => <option key={item} value={item} />)}</datalist>
          <datalist id="wa-behaviors">{(filterOptions?.behaviorTypes || []).map((item) => <option key={item} value={item} />)}</datalist>
        </section>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <div className="w-full overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0">
            <TabsList className="seg wtp-tabs-seg">
              {[
                { value: "websites", label: "Websites", icon: Globe2 },
                { value: "reports", label: "Reports", icon: Search },
                { value: "sessions", label: "Sessions", icon: Activity },
                { value: "live", label: "Live", icon: Wifi },
                { value: "recordings", label: "Recordings", icon: MousePointerClick },
                { value: "heatmaps", label: "Heatmaps", icon: Eye },
                { value: "funnels", label: "Funnels", icon: Activity },
                { value: "behavior", label: "Behavior", icon: AlertTriangle },
                { value: "ai", label: "AI Insights", icon: Sparkles },
                { value: "integrations", label: "Integrations", icon: Share2 },
                { value: "privacy", label: "Tracking & Privacy", icon: Eye },
                { value: "admin", label: "Admin", icon: SlidersHorizontal },
              ].map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} disabled={!activeSiteId && value !== "websites"} className="wtp-tab-trigger">
                  <Icon size={15} />{label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value="websites" className="mt-0 space-y-6">
            <section className={cn("grid gap-6", canCreateWebsiteAnalytics ? "lg:grid-cols-[360px_minmax(0,1fr)]" : "lg:grid-cols-1")}>
              {canCreateWebsiteAnalytics ? <div className="card">
                <div className="mb-6 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Plus size={20} />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Add Website</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">Start tracking a new domain</p>
                  </div>
                </div>
                <div className="space-y-4">
                  <div className="space-y-1.5"><Label htmlFor="wa-name" className="text-xs font-medium text-muted-foreground">Name</Label><Input id="wa-name" className="h-11 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Company website" /></div>
                  <div className="space-y-1.5"><Label htmlFor="wa-domain" className="text-xs font-medium text-muted-foreground">Domain</Label><Input id="wa-domain" className="h-11 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={form.domain} onChange={(event) => setForm((current) => ({ ...current, domain: event.target.value }))} placeholder="example.com" /></div>
                  <Button disabled={createMutation.isPending || !form.name.trim() || !form.domain.trim()} onClick={() => createMutation.mutate(form)} className="w-full h-11 rounded-xl bg-primary hover:bg-brand-active text-white shadow-sm transition-all mt-2">Create Tracking Site</Button>
                </div>
              </div> : null}

              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">Connected Websites</h2>
                <div className="mt-4 divide-y divide-border border-y border-border">
                  {sitesQuery.isPending ? <p className="p-5 text-sm text-muted-foreground md:col-span-2">Loading websites...</p> : null}
                  {!sitesQuery.isPending && !sitesQuery.isError && sites.length === 0 ? <p className="p-5 text-sm text-muted-foreground md:col-span-2">No websites connected yet. Add one to generate its tracking script.</p> : null}
                  {sitesQuery.isError ? <p className="p-5 text-sm text-destructive md:col-span-2">Could not load websites. Use Retry above.</p> : null}
                  {sites.map((site: WebsiteAnalyticsSite) => (
                    <div key={site.id} className={cn("px-3 py-4", activeSiteId === site.id && "border-l-2 border-primary bg-brand-hover")}>
                      <button type="button" onClick={() => selectSite(site.id)} className="w-full text-left">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">{site.name}</span>
                          <Badge variant={site.isActive ? "default" : "secondary"} className={site.isActive ? "bg-primary hover:bg-primary/90" : ""}>{site.isActive ? "Active" : "Inactive"}</Badge>
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground font-medium">{site.domain}</p>
                        <div className="mt-3 flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><Activity size={14} />{formatNumber(site.metrics?.totalSessions)} sessions</span>
                          <span className="flex items-center gap-1"><Globe2 size={14} />{formatNumber(site.metrics?.uniqueVisitors)} visitors</span>
                        </div>
                      </button>
                      <div className="mt-5 flex flex-wrap gap-2 pt-4 border-t border-border">
                        <Button size="sm" variant="outline" className="rounded-lg border-border bg-card" onClick={() => { selectSite(site.id); setActiveTab("reports"); }}>View reports</Button>
                        <Button size="sm" variant="outline" className="rounded-lg border-border bg-card" disabled={snippetMutation.isPending} onClick={() => { selectSite(site.id); setActiveTab("privacy"); snippetMutation.mutate(site.id); }}>Tracking script</Button>
                        {site.isActive && canDeleteWebsiteAnalytics ? (
                          <Button size="sm" variant="outline" className="rounded-lg border-border bg-card text-destructive hover:text-destructive hover:bg-destructive/10" disabled={disableSiteMutation.isPending || siteStatusMutation.isPending} onClick={async () => {
                            if (await confirmDialog(`Stop tracking ${site.domain}? Visits will not be recorded until you reactivate it. Collected data stays.`)) disableSiteMutation.mutate(site.id);
                          }}>Disable</Button>
                        ) : !site.isActive && canUpdateWebsiteAnalytics ? (
                          <Button size="sm" variant="outline" className="rounded-lg border-border bg-card text-[#1d7a58] hover:text-[#16613f] hover:bg-success/10 dark:text-success dark:hover:text-success" disabled={siteStatusMutation.isPending} onClick={() => siteStatusMutation.mutate({ id: site.id, isActive: true })}>Reactivate</Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="privacy" className="mt-0 space-y-6">
            <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
              <div className="card flex flex-col">
                <div className="mb-5 flex flex-col gap-2">
                  <h2 className="text-base font-semibold text-foreground">Tracking Snippet</h2>
                  <p className="text-sm text-muted-foreground">{selectedSite ? `Install this on ${selectedSite.domain}.` : "Create a website to generate a script."}</p>
                </div>
                <div className="mt-2 flex flex-wrap gap-3">
                  <Button variant="outline" className="rounded-xl border-border h-10 px-4" disabled={!activeSiteId || snippetMutation.isPending} onClick={() => activeSiteId && snippetMutation.mutate(activeSiteId)}>Generate Script</Button>
                  <Button variant="outline" className="gap-2 rounded-xl border-border h-10 px-4 bg-background" disabled={!snippet} onClick={() => void copySnippet()}><Copy size={16} />Copy to clipboard</Button>
                </div>
                <Textarea readOnly aria-label="Tracking snippet" value={snippet || "Tracking snippet will appear here."} className="mt-5 flex-1 min-h-[160px] rounded-xl border-border bg-[#0F172A] p-4 font-mono text-xs text-[#E2E8F0] shadow-inner focus-visible:ring-0" />
              </div>

              <div className="card">
                <div className="mb-5 flex flex-col gap-2">
                  <h2 className="text-base font-semibold text-foreground">Privacy Settings</h2>
                  <p className="text-xs text-muted-foreground">Manage data collection rules</p>
                </div>
                <div className="mt-4 grid gap-3">
                  {[
                    ["trackingEnabled", "Enable tracking"],
                    ["consentMode", "Consent mode"],
                    ["requireConsentForRecording", "Require recording consent"],
                    ["requireConsentForCookies", "Require cookie consent"],
                    ["recordingsEnabled", "Record sessions"],
                    ["heatmapsEnabled", "Collect heatmaps"],
                    ["aiProcessingEnabled", "Allow AI processing"],
                    ["maskAllInputs", "Mask all inputs"],
                    ["maskTextByDefault", "Mask text by default"],
                    ["respectDoNotTrack", "Respect Do Not Track"],
                    ["ipAnonymizationEnabled", "Anonymize IP"],
                    ["piiRedactionEnabled", "Redact PII"],
                  ].map(([key, label]) => (
                    <label key={key} className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-sm font-medium text-muted-foreground transition-all hover:border-border">
                      <span>{label}</span>
                      <input type="checkbox" className="h-4 w-4 rounded border-border text-primary focus:ring-primary" checked={Boolean(privacy[key] ?? PRIVACY_DEFAULTS[key])} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacy({ [key]: event.target.checked })} />
                    </label>
                  ))}
                  <div className="space-y-2">
                    <Label htmlFor="wa-retention-days">Retention Days</Label>
                    <Input id="wa-retention-days" type="number" min={1} value={getPrivacyInputValue("dataRetentionDays")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("dataRetentionDays", event.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="wa-recording-retention-days">Recording Retention Days</Label>
                    <Input id="wa-recording-retention-days" type="number" min={1} value={getPrivacyInputValue("recordingRetentionDays")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("recordingRetentionDays", event.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="wa-mask-selectors">Mask Selectors</Label>
                    <Input id="wa-mask-selectors" value={getPrivacyInputValue("maskSelectors")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("maskSelectors", event.target.value)} placeholder=".private, [data-secret]" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="wa-block-selectors">Block Selectors</Label>
                    <Input id="wa-block-selectors" value={getPrivacyInputValue("blockSelectors")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("blockSelectors", event.target.value)} placeholder=".billing-card, iframe" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="wa-allowed-domains">Allowed Domains</Label>
                    <Input id="wa-allowed-domains" value={getPrivacyInputValue("allowedDomains")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("allowedDomains", event.target.value)} placeholder="example.com, app.example.com" />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="wa-blocked-countries">Blocked Countries</Label>
                    <Input id="wa-blocked-countries" value={getPrivacyInputValue("blockedCountries")} disabled={!canUpdateWebsiteAnalytics || updateSiteMutation.isPending} onChange={(event) => updatePrivacyInput("blockedCountries", event.target.value)} placeholder="EU, Germany" />
                  </div>
                </div>
                {canUpdateWebsiteAnalytics ? <Button className="mt-4 w-full bg-primary text-white hover:bg-brand-active" disabled={!privacyDirty || updateSiteMutation.isPending} onClick={savePrivacy}>{updateSiteMutation.isPending ? "Saving..." : "Save privacy settings"}</Button> : null}
              </div>
            </section>
            <section className="card">
              <h2 className="text-sm font-semibold text-foreground">Visitor Privacy Tools</h2>
              <div className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto_auto]">
                <Input value={privacyTool.visitorId} onChange={(event) => setPrivacyTool((current) => ({ ...current, visitorId: event.target.value }))} placeholder="Visitor ID" aria-label="Visitor ID" />
                <Input value={privacyTool.externalUserId} onChange={(event) => setPrivacyTool((current) => ({ ...current, externalUserId: event.target.value }))} placeholder="External user ID" aria-label="External user ID" />
                <Button variant="outline" disabled={!canUpdateWebsiteAnalytics || (!privacyTool.visitorId.trim() && !privacyTool.externalUserId.trim()) || visitorExportMutation.isPending} onClick={() => visitorExportMutation.mutate(privacyTool)}>Export</Button>
                <Button variant="outline" disabled={!canUpdateWebsiteAnalytics || (!privacyTool.visitorId.trim() && !privacyTool.externalUserId.trim()) || visitorDeleteMutation.isPending} onClick={async () => { if (await confirmDialog("Permanently delete this visitor's tracked data?")) visitorDeleteMutation.mutate(privacyTool); }}>Delete</Button>
              </div>
              {privacyExport ? <pre className="mt-4 max-h-80 overflow-auto rounded-md bg-background p-3 text-xs text-muted-foreground">{JSON.stringify(privacyExport, null, 2)}</pre> : null}
            </section>
          </TabsContent>

          <TabsContent value="sessions" className="mt-0">
            <div className="card wtp-flush">
              <div className="border-b border-border p-6 bg-background">
                <h2 className="text-base font-semibold text-foreground">Sessions</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Click a session to inspect page views, clicks, scrolls, and errors.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-sm">
                  <thead className="bg-card border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      {["Started", "Entry URL", "Duration", "Browser", "Device", "Country", "Pages", "Events", "Errors"].map((item) => <th key={item} className="px-6 py-4 font-semibold tracking-wider">{item}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {sessions.map((session: WebsiteSession) => (
                      <tr key={session.id} tabIndex={0} aria-label={`Open session started ${formatDate(session.startedAt)}`} onClick={() => setSelectedSessionId(session.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedSessionId(session.id); } }} className="cursor-pointer hover:bg-background focus-visible:bg-background focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap text-foreground font-medium">{formatDate(session.startedAt)}</td>
                        <td className="max-w-[260px] truncate px-6 py-4 text-muted-foreground">{session.entryUrl}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDuration(session.durationMs)}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.browser || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.device || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.country || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-foreground">{session.pageCount}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-foreground">{session.eventCount}</td>
                        <td className="px-6 py-4 whitespace-nowrap">{session.hasJsError ? <Badge variant="destructive">Yes</Badge> : <Badge variant="secondary">No</Badge>}</td>
                      </tr>
                    ))}
                    {sessions.length === 0 ? <tr><td colSpan={9} className="px-6 py-10 text-center text-muted-foreground bg-background">
                      {sessionsQuery.isPending ? "Loading sessions..." : sessionsQuery.isError ? (
                        <span>Could not load sessions. <Button size="sm" variant="link" onClick={() => void sessionsQuery.refetch()}>Retry</Button></span>
                      ) : !selectedSite ? "Select a website to view sessions." : selectedSite.metrics?.totalSessions || lastVisit ? (
                        <span>No sessions match the selected period or filters. <Button size="sm" variant="link" onClick={showAllSessions}>Remove filters</Button></span>
                      ) : (
                        <span>No sessions recorded yet. <Button size="sm" variant="link" onClick={() => { setActiveTab("privacy"); snippetMutation.mutate(selectedSite.id); }}>Open tracking setup</Button></span>
                      )}
                    </td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="recordings" className="mt-0">
            <div className="card wtp-flush">
              <div className="border-b border-border p-6 bg-background">
                <h2 className="text-base font-semibold text-foreground">Session Recordings</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Replay rrweb recordings captured by the tracking script.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead className="bg-card border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      {["", "Started", "Entry URL", "Duration", "Browser", "Device", "Country", "Events", "JS Error", "Labels", "Replay"].map((item) => <th key={item} className="px-6 py-4 font-semibold tracking-wider">{item}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {recordings.map((recording: WebsiteRecording) => (
                      <tr key={recording.id} className="hover:bg-background transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap"><button type="button" aria-label={recording.isFavorite ? "Remove from favourites" : "Add to favourites"} aria-pressed={Boolean(recording.isFavorite)} disabled={!canUpdateWebsiteAnalytics || favoriteMutation.isPending} onClick={() => favoriteMutation.mutate({ id: recording.id, isFavorite: !recording.isFavorite })} className="hover:scale-110 transition-transform disabled:cursor-not-allowed disabled:opacity-60"><Star size={18} className={recording.isFavorite ? "fill-amber-400 text-amber-500" : "text-muted-foreground"} /></button></td>
                        <td className="px-6 py-4 whitespace-nowrap text-foreground font-medium">{formatDate(recording.startedAt)}</td>
                        <td className="max-w-[260px] truncate px-6 py-4 text-muted-foreground">{recording.session?.entryUrl || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDuration(recording.durationMs)}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{recording.session?.browser || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{recording.session?.device || "-"}</td>
                        <td className="px-4 py-3">{recording.session?.country || "-"}</td>
                        <td className="px-4 py-3">{recording.eventCount}</td>
                        <td className="px-4 py-3">{recording.session?.hasJsError ? <Badge variant="destructive">Yes</Badge> : <Badge variant="secondary">No</Badge>}</td>
                        <td className="px-4 py-3">{(recording.labels || []).join(", ") || "-"}</td>
                        <td className="px-4 py-3"><Button size="sm" variant="outline" onClick={() => setSelectedRecordingId(recording.id)} className="gap-2"><Eye size={14} />Open</Button></td>
                      </tr>
                    ))}
                    {recordings.length === 0 ? <tr><td colSpan={11} className="px-4 py-10 text-center text-muted-foreground">
                      {recordingsQuery.isPending ? "Loading recordings..." : recordingsQuery.isError ? <span>Could not load recordings. <Button size="sm" variant="link" onClick={() => void recordingsQuery.refetch()}>Retry</Button></span> : "No recordings yet. Recordings appear after the snippet is installed and visitors browse your website."}
                    </td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="live" className="mt-0 space-y-6">
            <QueryState label="live overview" query={liveOverviewQuery} />
            {!liveOverviewQuery.isPending && !liveOverviewQuery.isError ? <section className="grid grid-cols-2 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard title="Active Sessions" subtitle="Now on site" value={formatNumber(liveOverview?.activeSessionCount)} icon={Wifi} color="teal" delay={0.1} />
              <StatCard title="Active Visitors" subtitle="Live distinct users" value={formatNumber(liveOverview?.activeVisitors)} icon={Globe2} color="blue" delay={0.2} />
              <StatCard title="Live Errors" subtitle="Recent JS errors" value={formatNumber(liveOverview?.liveErrorsCount)} icon={AlertTriangle} color="red" delay={0.3} />
              <StatCard title="Behavior Alerts" subtitle="Recent anomalies" value={formatNumber(liveOverview?.liveBehaviorAlertsCount)} icon={MousePointerClick} color="gold" delay={0.4} />
              <StatCard title="Recording Now" subtitle="Active recordings" value={formatNumber(liveOverview?.activeRecordingsCount)} icon={Eye} color="purple" delay={0.5} />
            </section> : null}

            <section className="card">
              <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><Wifi size={18} className="text-primary" />Live Analytics</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">Connection: <span className={liveStatus === "connected" ? "text-success font-medium" : "text-warning font-medium"}>{liveStatus}</span></p>
                </div>
                <Button variant="outline" onClick={() => { void liveOverviewQuery.refetch(); void liveSessionsQuery.refetch(); }} className="gap-2 rounded-xl h-10 px-4 border-border"><RefreshCw size={16} />Refresh</Button>
              </div>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                <div className="space-y-1.5"><Label htmlFor="wa-page-path" className="text-xs font-medium text-muted-foreground">Page / Path</Label><Input id="wa-page-path" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={liveFilters.path} onChange={(event) => setLiveFilters((current) => ({ ...current, path: event.target.value }))} placeholder="/pricing" /></div>
                <div className="space-y-1.5"><Label htmlFor="wa-country-2" className="text-xs font-medium text-muted-foreground">Country</Label><Input id="wa-country-2" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={liveFilters.country} onChange={(event) => setLiveFilters((current) => ({ ...current, country: event.target.value }))} placeholder="Canada" /></div>
                <div className="space-y-1.5"><Label htmlFor="wa-device-2" className="text-xs font-medium text-muted-foreground">Device</Label><Input id="wa-device-2" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={liveFilters.device} onChange={(event) => setLiveFilters((current) => ({ ...current, device: event.target.value }))} placeholder="Desktop" /></div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-errors-2" className="text-xs font-medium text-muted-foreground">Errors</Label>
                  <select id="wa-errors-2" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={liveFilters.hasJsError} onChange={(event) => setLiveFilters((current) => ({ ...current, hasJsError: event.target.value }))}>
                    <option value="all">All</option><option value="true">With errors</option><option value="false">No errors</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-behavior-2" className="text-xs font-medium text-muted-foreground">Behavior</Label>
                  <select id="wa-behavior-2" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={liveFilters.hasBehaviorSignal} onChange={(event) => setLiveFilters((current) => ({ ...current, hasBehaviorSignal: event.target.value }))}>
                    <option value="all">All</option><option value="true">With alerts</option><option value="false">No alerts</option>
                  </select>
                </div>
              </div>
            </section>

            <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="card wtp-flush flex flex-col">
                <div className="border-b border-border p-6 bg-background">
                  <h2 className="text-base font-semibold text-foreground">Live Sessions</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">Active means the visitor sent an event or heartbeat in the last 2 minutes.</p>
                </div>
                <div className="overflow-x-auto flex-1">
                  <table className="w-full min-w-[1040px] text-sm">
                    <thead className="bg-card border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        {["Current Page", "Visitor / User", "Country", "Browser", "Device", "Started", "Last Event", "Pages", "Events", "Recording", "Alerts", "Open"].map((item) => <th key={item} className="px-6 py-4 font-semibold tracking-wider">{item}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {liveSessions.map((session: WebsiteLiveSessionState) => (
                        <tr key={session.id} className="hover:bg-background transition-colors">
                          <td className="max-w-[260px] truncate px-6 py-4 text-foreground font-medium">{session.currentPath || session.currentUrl || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.session?.visitor?.identity?.externalUserId || session.session?.visitor?.anonymousId || session.visitorId || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.country || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.browser || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{session.device || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDate(session.startedAt)}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDate(session.lastEventAt)}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-foreground">{session.pageCount}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-foreground">{session.eventCount}</td>
                          <td className="px-6 py-4 whitespace-nowrap">{session.isRecording ? <Badge variant="default" className="bg-primary">Live</Badge> : <Badge variant="secondary">No</Badge>}</td>
                          <td className="px-6 py-4 whitespace-nowrap">{session.hasJsError || session.hasBehaviorSignal ? <Badge variant="destructive">Yes</Badge> : <Badge variant="secondary">No</Badge>}</td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex gap-2">
                              <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedSessionId(session.sessionId)}>Session</Button>
                              {session.session?.recordings?.[0]?.id ? <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedRecordingId(session.session?.recordings?.[0]?.id || null)}>Replay</Button> : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {liveSessions.length === 0 ? <tr><td colSpan={12} className="px-6 py-12 text-center text-muted-foreground bg-background">
                        {liveSessionsQuery.isPending ? "Loading live sessions..." : liveSessionsQuery.isError ? <span>Could not load live sessions. <Button size="sm" variant="link" onClick={() => void liveSessionsQuery.refetch()}>Retry</Button></span> : "No active visitors right now."}
                      </td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </div>

              <aside className="space-y-6">
                <div className="card">
                  <h3 className="text-base font-semibold text-foreground">Top Live Pages</h3>
                  <div className="mt-4 space-y-2">
                    {!liveOverviewQuery.isPending && !liveOverviewQuery.isError && (liveOverview?.topCurrentPages || []).length === 0 ? <p className="text-sm text-muted-foreground">No live pages yet.</p> : null}
                    {!liveOverviewQuery.isPending && !liveOverviewQuery.isError ? (liveOverview?.topCurrentPages || []).map((page) => (
                      <div key={page.path} className="flex items-center justify-between gap-3 rounded-xl bg-background px-4 py-3 text-sm border border-border">
                        <span className="truncate text-muted-foreground font-medium">{page.path}</span>
                        <Badge variant="secondary" className="bg-card">{page.count}</Badge>
                      </div>
                    )) : null}
                  </div>
                </div>
                <div className="card">
                  <h3 className="text-base font-semibold text-foreground">Live Event Feed</h3>
                  <div className="mt-4 max-h-[520px] space-y-3 overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-[rgba(15,23,42,0.1)]">
                    {liveEvents.length === 0 ? <p className="text-sm text-muted-foreground">Waiting for live events.</p> : null}
                    {liveEvents.map((event) => (
                      <div key={event.id} className="rounded-xl border border-border bg-background p-4 text-sm transition-all hover:border-border">
                        <div className="flex items-center justify-between gap-2">
                          <Badge variant={event.type.includes("error") || event.type.includes("behavior") ? "destructive" : "outline"}>{event.type}</Badge>
                          <span className="text-xs text-muted-foreground">{formatDate(event.at)}</span>
                        </div>
                        <p className="mt-2 truncate text-muted-foreground">{event.payload?.path || event.payload?.currentPath || event.payload?.url || "-"}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </aside>
            </section>
          </TabsContent>

          <TabsContent value="heatmaps" className="mt-0 space-y-6">
            <section className="card">
              <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr_1fr_1fr_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor="wa-url-path-2" className="text-xs font-medium text-muted-foreground">URL / Path</Label>
                  <Input id="wa-url-path-2" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={heatmapForm.path} onChange={(event) => setHeatmapForm((current) => ({ ...current, path: event.target.value }))} placeholder="/pricing" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-date-from" className="text-xs font-medium text-muted-foreground">Date From</Label>
                  <Input id="wa-date-from" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" type="date" value={heatmapForm.dateFrom} onChange={(event) => setHeatmapForm((current) => ({ ...current, dateFrom: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-date-to" className="text-xs font-medium text-muted-foreground">Date To</Label>
                  <Input id="wa-date-to" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" type="date" value={heatmapForm.dateTo} onChange={(event) => setHeatmapForm((current) => ({ ...current, dateTo: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-device-3" className="text-xs font-medium text-muted-foreground">Device</Label>
                  <select id="wa-device-3" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={heatmapForm.deviceType} onChange={(event) => setHeatmapForm((current) => ({ ...current, deviceType: event.target.value }))}>
                    <option value="all">All</option>
                    <option value="desktop">Desktop</option>
                    <option value="tablet">Tablet</option>
                    <option value="mobile">Mobile</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <Button disabled={!canCreateWebsiteAnalytics || !activeSiteId || !heatmapForm.dateFrom || !heatmapForm.dateTo || heatmapForm.dateFrom > heatmapForm.dateTo || heatmapMutation.isPending} onClick={generateHeatmap} className="w-full h-10 px-6 rounded-xl bg-primary hover:bg-brand-active text-white shadow-sm transition-all">Generate</Button>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                {["click", "scroll", "engagement"].map((type) => (
                  <Button key={type} variant={heatmapForm.type === type ? "default" : "outline"} onClick={() => setHeatmapForm((current) => ({ ...current, type }))} className={`h-9 rounded-lg capitalize transition-all ${heatmapForm.type === type ? "bg-primary text-white" : "border-border text-muted-foreground hover:bg-background hover:text-foreground"}`}>{type}</Button>
                ))}
              </div>
            </section>

            <section className="grid gap-6 xl:grid-cols-[280px_minmax(0,1fr)]">
              <div className="card flex flex-col">
                <h2 className="text-base font-semibold text-foreground">Snapshots</h2>
                <div className="mt-4 space-y-3 flex-1 overflow-y-auto">
                  {heatmaps.length === 0 ? <p className="rounded-xl bg-background p-4 text-sm text-muted-foreground text-center border border-border">No heatmap snapshots yet.</p> : null}
                  {heatmaps.map((snapshot) => (
                    <button key={snapshot.id} onClick={() => setSelectedHeatmapId(snapshot.id)} className={`w-full rounded-xl border p-4 text-left text-sm transition-all ${selectedHeatmap?.id === snapshot.id ? "border-primary bg-brand-hover shadow-sm" : "border-border hover:border-border bg-background"}`}>
                      <div className="font-semibold text-foreground truncate">{snapshot.path}</div>
                      <div className="mt-1.5 text-xs text-muted-foreground font-medium capitalize">{snapshot.deviceType || "all"} · {snapshot.clickCount} clicks</div>
                    </button>
                  ))}
                </div>
                <div className="mt-6 pt-5 border-t border-border space-y-2">
                  <Label htmlFor="wa-compare-with" className="text-xs font-medium text-muted-foreground">Compare With</Label>
                  <select id="wa-compare-with" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={compareHeatmapId} onChange={(event) => setCompareHeatmapId(event.target.value)}>
                    <option value="">No comparison</option>
                    {heatmaps.filter((snapshot) => snapshot.id !== selectedHeatmap?.id).map((snapshot) => <option key={snapshot.id} value={snapshot.id}>{snapshot.path} · {formatDate(snapshot.createdAt)}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-6">
                <div className={compareHeatmap ? "grid gap-6 xl:grid-cols-2" : ""}>
                  {renderHeatmapCanvas(heatmapPoints, selectedHeatmap, "Selected Heatmap")}
                  {compareHeatmap ? renderHeatmapCanvas(comparePoints, compareHeatmap, "Comparison Heatmap") : null}
                </div>
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="card">
                    <h3 className="text-base font-semibold text-foreground">Scroll Depth Summary</h3>
                    <div className="mt-4 space-y-3 text-sm text-muted-foreground">
                      <div className="flex justify-between items-center py-2 border-b border-border"><span>Max depth</span><span className="font-semibold text-foreground">{selectedHeatmap?.maxScrollDepth ?? 0}%</span></div>
                      <div className="flex justify-between items-center py-2 border-b border-border"><span>Average depth</span><span className="font-semibold text-foreground">{selectedHeatmap?.avgScrollDepth ?? 0}%</span></div>
                      <div className="flex justify-between items-center py-2"><span>Samples</span><span className="font-semibold text-foreground">{selectedHeatmap?.scrollSampleCount ?? 0}</span></div>
                    </div>
                  </div>
                  <div className="card">
                    <h3 className="text-base font-semibold text-foreground">Top Clicked Areas</h3>
                    <div className="mt-4 space-y-3">
                      {((selectedHeatmap?.metadata?.topClickedAreas as any[]) || []).length === 0 ? <p className="text-sm text-muted-foreground">No click areas yet.</p> : null}
                      {((selectedHeatmap?.metadata?.topClickedAreas as any[]) || []).map((item) => (
                        <div key={item.selector} className="flex items-center justify-between rounded-xl bg-background px-4 py-3 border border-border text-sm">
                          <span className="truncate text-muted-foreground font-medium mr-4">{item.selector}</span>
                          <Badge variant="secondary" className="bg-card">{item.count}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="behavior" className="mt-0 space-y-6">
            <section className="grid grid-cols-2 gap-4 sm:grid-cols-2 xl:grid-cols-6">
              {behaviorSummary.map((item) => (
                <div key={item.type} className="card">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{formatBehaviorType(item.type)}</p>
                  <p className="mt-3 text-3xl font-bold text-foreground tracking-tight">{formatNumber(item.count)}</p>
                </div>
              ))}
            </section>

            <section className="card">
              <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1fr_1.3fr_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor="wa-issue-type" className="text-xs font-medium text-muted-foreground">Issue Type</Label>
                  <select id="wa-issue-type" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={behaviorFilters.type} onChange={(event) => setBehaviorFilters((current) => ({ ...current, type: event.target.value }))}>
                    <option value="all">All</option>
                    {["RAGE_CLICK", "DEAD_CLICK", "QUICK_BACK", "EXCESSIVE_SCROLL", "JS_ERROR", "BROKEN_INTERACTION"].map((type) => <option key={type} value={type}>{formatBehaviorType(type)}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-severity" className="text-xs font-medium text-muted-foreground">Severity</Label>
                  <select id="wa-severity" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={behaviorFilters.severity} onChange={(event) => setBehaviorFilters((current) => ({ ...current, severity: event.target.value }))}>
                    <option value="all">All</option>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-status" className="text-xs font-medium text-muted-foreground">Status</Label>
                  <select id="wa-status" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={behaviorFilters.status} onChange={(event) => setBehaviorFilters((current) => ({ ...current, status: event.target.value }))}>
                    <option value="all">All</option>
                    <option value="OPEN">Open</option>
                    <option value="IGNORED">Ignored</option>
                    <option value="RESOLVED">Resolved</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wa-page-path-2" className="text-xs font-medium text-muted-foreground">Page Path</Label>
                  <Input id="wa-page-path-2" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={behaviorFilters.path} onChange={(event) => setBehaviorFilters((current) => ({ ...current, path: event.target.value }))} placeholder="/pricing" />
                </div>
                <div className="flex items-end">
                  <Button variant="outline" onClick={() => { void behaviorIssuesQuery.refetch(); void behaviorSignalsQuery.refetch(); }} className="w-full h-10 px-6 rounded-xl border-border gap-2"><RefreshCw size={16} />Refresh</Button>
                </div>
              </div>
            </section>

            <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="card wtp-flush flex flex-col">
                <div className="border-b border-border p-6 bg-background">
                  <h2 className="text-base font-semibold text-foreground">Issue Groups</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">Grouped behavior problems across visitor sessions.</p>
                </div>
                <div className="overflow-x-auto flex-1">
                  <table className="w-full min-w-[980px] text-sm">
                    <thead className="bg-card border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        {["Type", "Severity", "Page", "Selector / Message", "Occurrences", "Sessions", "Last Seen", "Status", "Open"].map((item) => <th key={item} className="px-6 py-4 font-semibold tracking-wider">{item}</th>)}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border bg-card">
                      {behaviorIssues.map((issue: WebsiteIssueGroup) => (
                        <tr key={issue.id} className="hover:bg-background transition-colors">
                          <td className="px-6 py-4 whitespace-nowrap font-medium text-foreground">{formatBehaviorType(issue.type)}</td>
                          <td className="px-6 py-4 whitespace-nowrap"><Badge variant={severityBadgeVariant(issue.severity) as any}>{issue.severity}</Badge></td>
                          <td className="max-w-[220px] truncate px-6 py-4 text-muted-foreground">{issue.path || issue.url || "-"}</td>
                          <td className="max-w-[260px] truncate px-6 py-4 text-muted-foreground">{issue.selector || issue.message || "-"}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-foreground">{issue.occurrenceCount}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-foreground">{issue.affectedSessionCount}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDate(issue.lastSeenAt)}</td>
                          <td className="px-6 py-4 whitespace-nowrap"><Badge variant={issue.status === "OPEN" ? "default" : "secondary"}>{issue.status}</Badge></td>
                          <td className="px-6 py-4 whitespace-nowrap"><Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedIssueId(issue.id)}>Details</Button></td>
                        </tr>
                      ))}
                      {behaviorIssues.length === 0 ? <tr><td colSpan={9} className="px-6 py-12 text-center text-muted-foreground bg-background">No behavior issues match these filters yet.</td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </div>

              <aside className="space-y-6">
                <div className="card">
                  <h3 className="text-base font-semibold text-foreground">Severity Breakdown</h3>
                  <div className="mt-4 space-y-2">
                    {severitySummary.map((item) => (
                      <div key={item.severity} className="flex items-center justify-between rounded-xl bg-background px-4 py-3 text-sm border border-border">
                        <span className="font-medium text-muted-foreground">{item.severity}</span>
                        <Badge variant={severityBadgeVariant(item.severity) as any}>{item.count}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="card">
                  <h3 className="text-base font-semibold text-foreground">Top Affected Pages</h3>
                  <div className="mt-4 space-y-2">
                    {topAffectedPages.length === 0 ? <p className="text-sm text-muted-foreground">No affected pages yet.</p> : null}
                    {topAffectedPages.map(([path, count]) => (
                      <div key={path} className="flex items-center justify-between gap-3 rounded-xl bg-background px-4 py-3 text-sm border border-border">
                        <span className="truncate text-muted-foreground font-medium">{path}</span>
                        <Badge variant="secondary" className="bg-card">{count}</Badge>
                      </div>
                    ))}
                  </div>
                </div>
              </aside>
            </section>

            <section className="card wtp-flush">
              <div className="border-b border-border p-6 bg-background">
                <h2 className="text-base font-semibold text-foreground">Signals by Session</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Individual rage clicks, dead clicks, errors, quick backs, and broken interactions.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-sm">
                  <thead className="bg-card border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      {["Timestamp", "Type", "Severity", "Page", "Browser", "Device", "Country", "Recording"].map((item) => <th key={item} className="px-6 py-4 font-semibold tracking-wider">{item}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {behaviorSignals.map((signal: WebsiteBehaviorSignal) => (
                      <tr key={signal.id} className="hover:bg-background transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{formatDate(signal.firstSeenAt)}</td>
                        <td className="px-6 py-4 whitespace-nowrap font-medium text-foreground">{formatBehaviorType(signal.type)}</td>
                        <td className="px-6 py-4 whitespace-nowrap"><Badge variant={severityBadgeVariant(signal.severity) as any}>{signal.severity}</Badge></td>
                        <td className="max-w-[260px] truncate px-6 py-4 text-muted-foreground">{signal.path || signal.url}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{signal.session?.browser || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{signal.session?.device || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap text-muted-foreground">{signal.session?.country || "-"}</td>
                        <td className="px-6 py-4 whitespace-nowrap">{signal.recordingId ? <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedRecordingId(signal.recordingId!)}>Open</Button> : "-"}</td>
                      </tr>
                    ))}
                    {behaviorSignals.length === 0 ? <tr><td colSpan={8} className="px-6 py-12 text-center text-muted-foreground bg-background">No behavior signals collected yet.</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="funnels" className="mt-0 space-y-6">
            <section className={cn("grid gap-6", canCreateWebsiteAnalytics ? "xl:grid-cols-[360px_minmax(0,1fr)]" : "xl:grid-cols-1")}>
              {canCreateWebsiteAnalytics ? <div className="card">
                <h2 className="text-base font-semibold text-foreground">Create Funnel</h2>
                <div className="mt-5 space-y-4">
                  <div className="space-y-1.5"><Label htmlFor="wa-name-2" className="text-xs font-medium text-muted-foreground">Name</Label><Input id="wa-name-2" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={funnelForm.name} onChange={(event) => setFunnelForm((current) => ({ ...current, name: event.target.value }))} placeholder="Pricing to lead" /></div>
                  <div className="space-y-1.5"><Label htmlFor="wa-description" className="text-xs font-medium text-muted-foreground">Description</Label><Input id="wa-description" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={funnelForm.description} onChange={(event) => setFunnelForm((current) => ({ ...current, description: event.target.value }))} placeholder="Track pricing page visitors into leads" /></div>
                  <div className="space-y-4">
                    {funnelForm.steps.map((step, index) => (
                      <div key={index} className="rounded-xl border border-border bg-background p-4 relative transition-all hover:border-border">
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Step {index + 1}</span>
                          <Button size="sm" variant="ghost" aria-label={`Remove step ${index + 1}`} title={funnelForm.steps.length <= 1 ? "A funnel needs at least one step" : `Remove step ${index + 1}`} disabled={funnelForm.steps.length <= 1} className="h-6 w-6 p-0 text-muted-foreground hover:text-red-500 rounded-full" onClick={() => setFunnelForm((current) => ({ ...current, steps: current.steps.filter((_, stepIndex) => stepIndex !== index) }))}><X size={14}/></Button>
                        </div>
                        <div className="grid gap-3">
                          <Input className="h-9 rounded-lg border-border focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" aria-label={`Step ${index + 1} name`} value={step.name} onChange={(event) => setFunnelForm((current) => ({ ...current, steps: current.steps.map((item, stepIndex) => stepIndex === index ? { ...item, name: event.target.value } : item) }))} placeholder="Step name" />
                          <div className="grid grid-cols-2 gap-2">
                            <select className="h-9 rounded-lg border border-border bg-card px-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" aria-label={`Step ${index + 1} type`} value={step.type} onChange={(event) => setFunnelForm((current) => ({ ...current, steps: current.steps.map((item, stepIndex) => stepIndex === index ? { ...item, type: event.target.value } : item) }))}>
                              <option value="page">Page</option>
                              <option value="custom_event">Custom Event</option>
                              <option value="click">Click Selector</option>
                              <option value="behavior_signal">Behavior Signal</option>
                              <option value="tag">Session Tag</option>
                              <option value="js_error">JS Error</option>
                            </select>
                            <select className="h-9 rounded-lg border border-border bg-card px-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" aria-label={`Step ${index + 1} operator`} value={step.operator} onChange={(event) => setFunnelForm((current) => ({ ...current, steps: current.steps.map((item, stepIndex) => stepIndex === index ? { ...item, operator: event.target.value } : item) }))}>
                              <option value="contains">Contains</option>
                              <option value="equals">Equals</option>
                              <option value="selector">Selector</option>
                            </select>
                          </div>
                          <Input className="h-9 rounded-lg border-border focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" aria-label={`Step ${index + 1} value`} value={step.value || ""} onChange={(event) => setFunnelForm((current) => ({ ...current, steps: current.steps.map((item, stepIndex) => stepIndex === index ? { ...item, value: event.target.value } : item) }))} placeholder="/pricing, lead_created, #signup" />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-3">
                    <Button variant="outline" className="rounded-xl border-border flex-1" onClick={() => setFunnelForm((current) => ({ ...current, steps: [...current.steps, { name: `Step ${current.steps.length + 1}`, type: "page", operator: "contains", value: "" }] }))}>Add Step</Button>
                    <Button disabled={!activeSiteId || !funnelForm.name.trim() || !funnelStepsReady || createFunnelMutation.isPending} title={!funnelStepsReady ? "Add at least two steps, each with a value" : undefined} className="rounded-xl bg-primary hover:bg-brand-active text-white flex-1" onClick={() => createFunnelMutation.mutate()}>Save Funnel</Button>
                  </div>
                  {!funnelStepsReady ? <p className="text-xs text-muted-foreground">A funnel needs at least two steps, and each step needs a value to match.</p> : null}
                </div>
              </div> : null}

              <div className="space-y-6">
                <div className="card">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="space-y-1.5 w-full lg:w-auto">
                      <Label htmlFor="wa-saved-funnels" className="text-xs font-medium text-muted-foreground">Saved Funnels</Label>
                      <select id="wa-saved-funnels" className="h-10 w-full lg:min-w-[280px] rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={selectedFunnel?.id || ""} onChange={(event) => { setSelectedFunnelId(event.target.value); setSelectedRunId(""); }}>
                        {funnels.length === 0 ? <option value="">No funnels yet</option> : null}
                        {funnels.map((funnel: WebsiteFunnel) => <option key={funnel.id} value={funnel.id}>{funnel.name}</option>)}
                      </select>
                    </div>
                    <Button disabled={!canUpdateWebsiteAnalytics || !selectedFunnel?.id || runFunnelMutation.isPending} onClick={() => selectedFunnel?.id && runFunnelMutation.mutate(selectedFunnel.id)} className="h-10 px-6 rounded-xl bg-primary hover:bg-brand-active text-white w-full lg:w-auto">Run Funnel</Button>
                  </div>
                  {selectedRun ? (
                    <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
                      <StatCard title="Entrants" subtitle="Users who entered" value={formatNumber(selectedRun.totalEntrants)} icon={Activity} color="teal" delay={0.1} />
                      <StatCard title="Conversions" subtitle="Completed funnel" value={formatNumber(selectedRun.totalConversions)} icon={MousePointerClick} color="blue" delay={0.2} />
                      <StatCard title="Conversion Rate" subtitle="% of entrants" value={`${selectedRun.conversionRate || 0}%`} icon={Search} color="purple" delay={0.3} />
                    </div>
                  ) : <p className="mt-6 rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground text-center">Run a funnel to see conversion and drop-off metrics.</p>}
                </div>

                {selectedRun?.results?.steps ? (
                  <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                    {selectedRun.results.steps.map((step) => (
                      <div key={step.index} className="card">
                        <p className="text-sm font-semibold text-foreground">{step.name}</p>
                        <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                          <div className="flex justify-between items-center py-1 border-b border-border"><span>Entrants</span><span className="font-medium text-foreground">{step.entrants}</span></div>
                          <div className="flex justify-between items-center py-1 border-b border-border"><span>Drop-offs</span><span className="font-medium text-foreground">{step.dropOffs}</span></div>
                          <div className="flex justify-between items-center py-1 border-b border-border"><span>Avg time</span><span className="font-medium text-foreground">{formatDuration(step.avgTimeFromPreviousMs)}</span></div>
                          <div className="flex justify-between items-center py-1"><span>Median time</span><span className="font-medium text-foreground">{formatDuration(step.medianTimeFromPreviousMs)}</span></div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                <div className="card wtp-flush">
                  <div className="border-b border-border p-6 bg-background">
                    <h2 className="text-base font-semibold text-foreground">Drop-off Sessions</h2>
                  </div>
                  <div className="divide-y divide-border">
                    {runSessions.map((session) => (
                      <div key={session.id} className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-background transition-colors text-sm">
                        <div>
                          <p className="font-medium text-foreground">{session.entryUrl}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">{session.browser || "-"} / {session.device || "-"} / {formatDuration(session.durationMs)}</p>
                        </div>
                        <div className="flex gap-2">
                          {session.recordings?.[0]?.id ? <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedRecordingId(session.recordings?.[0]?.id || null)}>Recording</Button> : null}
                          <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedSessionId(session.id)}>Session</Button>
                        </div>
                      </div>
                    ))}
                    {runSessions.length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">No drop-off sessions for the selected run yet.</p> : null}
                  </div>
                </div>
              </div>
            </section>

            <section className="grid gap-6 xl:grid-cols-2">
              <div className="card wtp-flush flex flex-col">
                <div className="flex items-center justify-between border-b border-border p-6 bg-background">
                  <div>
                    <h2 className="text-base font-semibold text-foreground">Top Journey Paths</h2>
                    <p className="text-sm text-muted-foreground mt-0.5">Common page and custom-event paths.</p>
                  </div>
                  <Button variant="outline" className="rounded-xl border-border h-10 px-4" disabled={!canUpdateWebsiteAnalytics || !activeSiteId || journeyAnalyzeMutation.isPending} onClick={() => journeyAnalyzeMutation.mutate()}>Analyze</Button>
                </div>
                <div className="divide-y divide-border flex-1 overflow-y-auto">
                  {journeyAggregates.map((path: WebsitePathAggregate) => (
                    <div key={path.id} className="p-5 hover:bg-background transition-colors">
                      <div className="flex items-center justify-between gap-4">
                        <p className="text-sm font-medium text-foreground">{path.steps.map((step) => step.label).join(" → ")}</p>
                        <Badge variant="secondary" className="bg-card border border-border">{path.occurrenceCount}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">Conversions: {path.conversionCount} · Avg duration: {formatDuration(path.avgDurationMs)}</p>
                    </div>
                  ))}
                  {journeyAggregates.length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">Analyze journeys to populate common paths.</p> : null}
                </div>
              </div>

              <div className="card wtp-flush flex flex-col">
                <div className="border-b border-border p-6 bg-background">
                  <h2 className="text-base font-semibold text-foreground">Session Journeys</h2>
                </div>
                <div className="divide-y divide-border flex-1 overflow-y-auto">
                  {journeyPaths.map((path: WebsiteJourneyPath) => (
                    <div key={path.id} className="flex items-center justify-between gap-4 p-5 hover:bg-background transition-colors">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{path.steps.map((step) => step.label).join(" → ")}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{path.stepCount} steps · {path.converted ? `Converted: ${path.conversionEvent}` : "Dropped off"}</p>
                      </div>
                      <Button size="sm" variant="outline" className="rounded-lg border-border whitespace-nowrap" onClick={() => setSelectedJourneyId(path.id)}>Open</Button>
                    </div>
                  ))}
                  {journeyPaths.length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">No journey paths yet.</p> : null}
                </div>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="ai" className="mt-0 space-y-6">
            <section className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
              <div className="space-y-6">
                <div className="card">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div>
                      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><Sparkles size={18} className="text-primary" />AI Insights</h2>
                      <p className="mt-1 text-sm text-muted-foreground">Evidence-based summaries from sessions, behavior issues, heatmaps, funnels, and journeys.</p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <Button variant="outline" className="rounded-xl border-border" disabled={!canUpdateWebsiteAnalytics || !activeSiteId || generateAiInsightMutation.isPending} onClick={() => generateAiInsightMutation.mutate("TREND_SUMMARY")}>Trend Summary</Button>
                      <Button variant="outline" className="rounded-xl border-border" disabled={!canUpdateWebsiteAnalytics || !activeSiteId || generateAiInsightMutation.isPending} onClick={() => generateAiInsightMutation.mutate("RECOMMENDATION")}>Recommendations</Button>
                      <Button disabled={!canUpdateWebsiteAnalytics || !activeSiteId || generateAiInsightMutation.isPending} onClick={() => generateAiInsightMutation.mutate("BEHAVIOR_INSIGHT")} className="rounded-xl bg-primary hover:bg-brand-active text-white">Generate Insight</Button>
                    </div>
                  </div>
                  <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="wa-type" className="text-xs font-medium text-muted-foreground">Type</Label>
                      <select id="wa-type" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={aiFilters.type} onChange={(event) => setAiFilters((current) => ({ ...current, type: event.target.value }))}>
                        <option value="all">All</option>
                        {["RECORDING_SUMMARY", "SESSION_SUMMARY", "HEATMAP_INSIGHT", "BEHAVIOR_INSIGHT", "FUNNEL_INSIGHT", "JOURNEY_INSIGHT", "TREND_SUMMARY", "RECOMMENDATION"].map((type) => <option key={type} value={type}>{formatBehaviorType(type)}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wa-severity-2" className="text-xs font-medium text-muted-foreground">Severity</Label>
                      <select id="wa-severity-2" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={aiFilters.severity} onChange={(event) => setAiFilters((current) => ({ ...current, severity: event.target.value }))}>
                        <option value="all">All</option>
                        <option value="HIGH">High</option>
                        <option value="MEDIUM">Medium</option>
                        <option value="LOW">Low</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wa-status-2" className="text-xs font-medium text-muted-foreground">Status</Label>
                      <select id="wa-status-2" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={aiFilters.status} onChange={(event) => setAiFilters((current) => ({ ...current, status: event.target.value }))}>
                        <option value="all">All</option>
                        <option value="GENERATED">Generated</option>
                        <option value="DISMISSED">Dismissed</option>
                        <option value="ARCHIVED">Archived</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  {aiInsights.map((insight: WebsiteAiInsight) => (
                    <article key={insight.id} className="card flex flex-col">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="border-border">{formatBehaviorType(insight.type)}</Badge>
                            {insight.severity ? <Badge variant={severityBadgeVariant(insight.severity) as any}>{insight.severity}</Badge> : null}
                            {typeof insight.confidence === "number" ? <Badge variant="secondary" className="bg-background">{Math.round(insight.confidence * 100)}% confidence</Badge> : null}
                          </div>
                          <h3 className="mt-4 text-base font-semibold text-foreground">{insight.title}</h3>
                        </div>
                        {canUpdateWebsiteAnalytics ? <div className="flex gap-2">
                          <Button size="sm" variant="outline" className="rounded-lg border-border" disabled={updateAiInsightMutation.isPending} onClick={() => updateAiInsightMutation.mutate({ id: insight.id, status: "DISMISSED" })}>Dismiss</Button>
                          <Button size="sm" variant="outline" className="rounded-lg border-border" disabled={updateAiInsightMutation.isPending} onClick={() => updateAiInsightMutation.mutate({ id: insight.id, status: "ARCHIVED" })}>Archive</Button>
                        </div> : null}
                      </div>
                      <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted-foreground flex-1">{insight.summary}</p>
                      {(insight.recommendations || []).length ? (
                        <div className="mt-5 rounded-xl border border-border bg-background p-4">
                          <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Recommendations</p>
                          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                            {(insight.recommendations || []).map((item, index) => <li key={`${item}-${index}`} className="flex gap-2"><span className="text-primary">•</span> <span>{item}</span></li>)}
                          </ul>
                        </div>
                      ) : null}
                      <div className="mt-5 pt-4 border-t border-border flex flex-wrap gap-2">
                        {insight.sourceType && insight.sourceId ? <Badge variant="secondary" className="bg-card border border-border">{insight.sourceType}: {insight.sourceId.slice(0, 8)}</Badge> : null}
                        {((insight.evidence?.citations || insight.evidence || []) as any[]).slice?.(0, 6)?.map((citation: any, index: number) => <Badge key={`${citation.type}-${citation.id}-${index}`} variant="secondary" className="bg-card border border-border">{citation.type || "Source"} {String(citation.id || "").slice(0, 8)}</Badge>)}
                      </div>
                    </article>
                  ))}
                  {aiInsights.length === 0 ? <p className="card wtp-center wtp-muted lg:col-span-2">No AI insights yet. Generate a trend summary or inspect a session/recording to create the first one.</p> : null}
                </div>
              </div>

              <aside className="card flex flex-col">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><MessageSquare size={18} className="text-primary" />AI Chat</h2>
                    <p className="mt-1 text-xs text-muted-foreground">Ask questions using the selected site, date range, and segment context.</p>
                  </div>
                  <Button size="sm" variant="outline" className="rounded-lg border-border" disabled={!canUpdateWebsiteAnalytics || !activeSiteId || createAiConversationMutation.isPending} onClick={() => createAiConversationMutation.mutate()}>New</Button>
                </div>
                <div className="mt-5 space-y-1.5">
                  <Label htmlFor="wa-conversation" className="text-xs font-medium text-muted-foreground">Conversation</Label>
                  <select id="wa-conversation" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={selectedAiConversation?.id || ""} onChange={(event) => setSelectedAiConversationId(event.target.value)}>
                    {aiConversations.length === 0 ? <option value="">Start a chat</option> : null}
                    {aiConversations.map((conversation: WebsiteAiConversation) => <option key={conversation.id} value={conversation.id}>{conversation.title || formatDate(conversation.createdAt)}</option>)}
                  </select>
                </div>
                <div className="mt-5 flex-1 min-h-[440px] space-y-4 overflow-y-auto rounded-xl bg-background p-4 border border-border scrollbar-thin scrollbar-thumb-[rgba(15,23,42,0.1)]">
                  {aiMessages.map((message: WebsiteAiMessage) => (
                    <div key={message.id} className={`rounded-2xl p-4 text-sm transition-all ${message.role === "USER" ? "border border-border bg-card ml-6 shadow-sm" : "border border-primary/20 bg-brand-hover mr-6"}`}>
                      <p className={`mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${message.role === "USER" ? "text-muted-foreground" : "text-primary"}`}>{message.role === "USER" ? "You" : <><Bot size={14} />AI Analyst</>}</p>
                      <p className={`whitespace-pre-line leading-6 ${message.role === "USER" ? "text-foreground" : "text-foreground"}`}>{message.content}</p>
                      {(message.citations || []).length ? <div className="mt-3 flex flex-wrap gap-2 pt-3 border-t border-border">{message.citations?.slice(0, 5).map((citation: any, index: number) => <Badge key={`${citation.type}-${citation.id}-${index}`} variant="outline" className="bg-card border-border">{citation.type} {String(citation.id).slice(0, 8)}</Badge>)}</div> : null}
                    </div>
                  ))}
                  {aiMessages.length === 0 ? <div className="rounded-xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground text-center">Try: “Why are users dropping off?” or “Which recordings should I watch first?”</div> : null}
                </div>
                <div className="mt-5 space-y-3">
                      <Textarea aria-label="Question for AI insights" value={aiPrompt} disabled={!canUpdateWebsiteAnalytics} onChange={(event) => setAiPrompt(event.target.value)} placeholder="Ask about drop-offs, rage clicks, recordings, funnels, or pages..." className="min-h-[100px] rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground resize-none" />
                  <Button disabled={!canUpdateWebsiteAnalytics || !activeSiteId || !aiPrompt.trim() || sendAiMessageMutation.isPending} onClick={() => sendAiMessageMutation.mutate()} className="w-full h-10 rounded-xl bg-primary hover:bg-brand-active text-white">Ask AI</Button>
                </div>
              </aside>
            </section>
          </TabsContent>

          <TabsContent value="integrations" className="mt-0 space-y-6">
            <section className={cn("grid gap-6", canCreateWebsiteAnalytics ? "xl:grid-cols-[380px_minmax(0,1fr)]" : "xl:grid-cols-1")}>
              {canCreateWebsiteAnalytics ? <div className="card">
                <h2 className="text-base font-semibold text-foreground">Create Integration</h2>
                <div className="mt-5 space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="wa-integration-provider">Provider</Label>
                    <select id="wa-integration-provider" className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={integrationForm.provider} onChange={(event) => setIntegrationForm((current) => ({ ...current, provider: event.target.value }))}>
                      {["CUSTOM_WEBHOOK", "GOOGLE_ANALYTICS", "GOOGLE_TAG_MANAGER", "SHOPIFY", "ADS"].map((provider) => <option key={provider} value={provider}>{formatBehaviorType(provider)}{provider === "CUSTOM_WEBHOOK" ? "" : " (coming soon)"}</option>)}
                    </select>
                  </div>
                  {integrationForm.provider === "CUSTOM_WEBHOOK" ? (
                    <>
                      <div className="space-y-1.5">
                        <Label htmlFor="wa-integration-name">Name (optional)</Label>
                        <Input id="wa-integration-name" className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={integrationForm.name} onChange={(event) => setIntegrationForm((current) => ({ ...current, name: event.target.value }))} placeholder="Custom webhook" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wa-integration-url">Webhook URL</Label>
                        <Input id="wa-integration-url" type="url" inputMode="url" required aria-invalid={webhookUrlInvalid || undefined} aria-describedby={webhookUrlInvalid ? "wa-integration-url-error" : undefined} className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={integrationForm.webhookUrl} onChange={(event) => setIntegrationForm((current) => ({ ...current, webhookUrl: event.target.value }))} placeholder="https://example.com/webhook" />
                        {webhookUrlInvalid ? <p id="wa-integration-url-error" className="text-xs text-destructive">Enter a full URL starting with https://</p> : null}
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wa-integration-secret">Signing secret (optional)</Label>
                        <Input id="wa-integration-secret" type="password" autoComplete="new-password" spellCheck={false} className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={integrationForm.signingSecret} onChange={(event) => setIntegrationForm((current) => ({ ...current, signingSecret: event.target.value }))} placeholder="Used to sign each delivery" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wa-integration-events">Events</Label>
                        <Textarea id="wa-integration-events" aria-describedby="wa-integration-events-hint" className="min-h-[100px] rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground resize-none" value={integrationForm.events} onChange={(event) => setIntegrationForm((current) => ({ ...current, events: event.target.value }))} placeholder={DEFAULT_WEBHOOK_EVENTS} />
                        <p id="wa-integration-events-hint" className="text-xs text-muted-foreground">Separate event names with commas, for example: {DEFAULT_WEBHOOK_EVENTS}. Leave empty to send these defaults.</p>
                      </div>
                    </>
                  ) : <p className="rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground leading-6">Coming soon: connecting {formatBehaviorType(integrationForm.provider)} is not available yet, so it cannot be saved. Use a custom webhook to send events today.</p>}
                  <Button disabled={!activeSiteId || createIntegrationMutation.isPending || !canSaveIntegration} title={integrationForm.provider !== "CUSTOM_WEBHOOK" ? "Coming soon" : undefined} onClick={() => createIntegrationMutation.mutate()} className="w-full h-10 rounded-xl bg-primary hover:bg-brand-active text-white">{createIntegrationMutation.isPending ? "Saving..." : "Save Integration"}</Button>
                </div>
              </div> : null}
              <div className="card wtp-flush flex flex-col">
                <div className="border-b border-border p-6 bg-background"><h2 className="text-base font-semibold text-foreground">Integrations</h2></div>
                <div className="divide-y divide-border flex-1 overflow-y-auto">
                  {integrations.map((integration: WebsiteAnalyticsIntegration) => (
                    <div key={integration.id} className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-background transition-colors">
                      <button className="text-left" onClick={() => setSelectedIntegrationId(integration.id)}>
                        <p className="font-medium text-foreground">{integration.name}</p>
                        <p className="text-xs text-muted-foreground mt-1">{formatBehaviorType(integration.provider)} · <span className={integration.status === "ACTIVE" ? "text-emerald-600" : ""}>{integration.status}</span> · {integration.lastError || "No errors"}</p>
                      </button>
                      <div className="flex gap-2">
                        {canUpdateWebsiteAnalytics ? <Button size="sm" variant="outline" className="rounded-lg border-border" disabled={testIntegrationMutation.isPending} onClick={() => testIntegrationMutation.mutate(integration.id)}>Test</Button> : null}
                        {canDeleteWebsiteAnalytics ? <Button size="sm" variant="outline" className="rounded-lg border-border text-destructive hover:bg-destructive/10" disabled={deleteIntegrationMutation.isPending} onClick={async () => { if (await confirmDialog(`Delete the "${integration.name || integration.provider}" integration? Webhook deliveries will stop.`)) deleteIntegrationMutation.mutate(integration.id); }}>Delete</Button> : null}
                      </div>
                    </div>
                  ))}
                  {integrations.length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">No integrations configured yet.</p> : null}
                </div>
              </div>
            </section>
            <section className="card wtp-flush flex flex-col">
              <div className="border-b border-border p-6 bg-background">
                <h2 className="text-base font-semibold text-foreground">Delivery Log</h2>
              </div>
              <div className="divide-y divide-border flex-1 overflow-y-auto">
                {integrationDeliveries.map((delivery: WebsiteAnalyticsWebhookDelivery) => (
                  <div key={delivery.id} className="grid grid-cols-2 gap-4 p-5 text-sm md:grid-cols-5 hover:bg-background transition-colors text-muted-foreground">
                    <span className="font-medium text-foreground">{delivery.eventType}</span>
                    <span className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${delivery.status === "SENT" || delivery.status === "SUCCESS" ? "bg-emerald-500" : delivery.status === "FAILED" ? "bg-red-500" : "bg-amber-500"}`} />
                      {delivery.status}
                    </span>
                    <span>{delivery.attempts} attempts</span>
                    <span>{delivery.responseStatus || "-"}</span>
                    <span className="truncate">{delivery.responseBody || "-"}</span>
                  </div>
                ))}
                {integrationDeliveries.length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">Select an integration to inspect deliveries.</p> : null}
              </div>
            </section>
          </TabsContent>

          <TabsContent value="reports" className="mt-0 space-y-6">
            <QueryState label="report overview" query={reportOverviewQuery} />
            {!reportOverviewQuery.isPending && !reportOverviewQuery.isError ? <section className="grid grid-cols-2 gap-4 sm:grid-cols-2 xl:grid-cols-6">
              <StatCard title="Sessions" subtitle="Total tracked" value={formatNumber(reportOverview.sessions)} icon={Activity} color="teal" delay={0.1} />
              <StatCard title="Visitors" subtitle="Unique users" value={formatNumber(reportOverview.uniqueVisitors)} icon={Globe2} color="blue" delay={0.15} />
              <StatCard title="Page Views" subtitle="Total viewed" value={formatNumber(reportOverview.pageViews)} icon={Search} color="purple" delay={0.2} />
              <StatCard title="Avg Duration" subtitle="Session length" value={formatDuration(reportOverview.averageDurationMs)} icon={Clock} color="orange" delay={0.25} />
              <StatCard title="Behavior Issues" subtitle="Rage clicks, etc" value={formatNumber(reportOverview.behaviorIssues)} icon={AlertTriangle} color="rose" delay={0.3} />
              <StatCard title="Conversions" subtitle="Completed funnels" value={formatNumber(reportOverview.funnelConversions)} icon={MousePointerClick} color="teal" delay={0.35} />
            </section> : null}
            <section className="grid gap-6 xl:grid-cols-2">
              {[
                ["Top Pages", reportPagesQuery, "path", "pageViews"],
                ["Acquisition", reportAcquisitionQuery, "name", "sessions"],
                ["Behavior Issues", reportBehaviorQuery, "type", "occurrenceCount"],
                ["Technical Errors", reportTechnicalQuery, "message", "count"],
                ["Funnel Conversions", reportConversionsQuery, "funnel.name", "conversionRate"],
              ].map(([title, query, labelKey, valueKey]: any) => (
                <div key={title} className="card wtp-flush flex flex-col">
                  <div className="border-b border-border p-6 bg-background"><h2 className="text-base font-semibold text-foreground">{title}</h2></div>
                  <div className="divide-y divide-border flex-1 overflow-y-auto">
                    <QueryState label={title.toLowerCase()} query={query} />
                    {!query.isPending && !query.isError ? (query.data || []).slice(0, 8).map((row: any, index: number) => {
                      const label = labelKey.includes(".") ? row.funnel?.name : labelKey === "message" ? (row.message ? `${row.message}${row.path ? ` · ${row.path}` : ""}` : row.path) : row[labelKey];
                      const value = valueKey === "conversionRate" ? `${row.conversionRate ?? 0}%` : row[valueKey];
                      return <div key={`${title}-${index}`} className="flex justify-between items-center gap-4 p-5 hover:bg-background transition-colors"><span className="truncate text-sm font-medium text-foreground" title={label || undefined}>{label || "-"}</span><Badge variant="secondary" className="bg-card border border-border">{String(value ?? "-")}</Badge></div>;
                    }) : null}
                    {!query.isPending && !query.isError && (query.data || []).length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">No data yet.</p> : null}
                  </div>
                </div>
              ))}
            </section>
          </TabsContent>

          <TabsContent value="admin" className="mt-0 space-y-6">
            <QueryState label="storage usage" query={storageUsageQuery} />
            {!storageUsageQuery.isPending && !storageUsageQuery.isError ? <section className="grid grid-cols-2 gap-4 md:grid-cols-3">
              <StatCard title="Recording Storage" subtitle="Used space" value={formatBytes(storageUsageQuery.data?.recordingBytes)} icon={Eye} color="teal" delay={0.1} />
              <StatCard title="Events Stored" subtitle="Total events" value={formatNumber(storageUsageQuery.data?.eventCount)} icon={Activity} color="blue" delay={0.2} />
              <StatCard title="Sessions Stored" subtitle="Total sessions" value={formatNumber(storageUsageQuery.data?.sessionCount)} icon={Globe2} color="purple" delay={0.3} />
            </section> : null}
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="card flex flex-col">
                <h2 className="text-base font-semibold text-foreground">Ingestion Health</h2>
                <QueryState label="ingestion health" query={ingestionHealthQuery} />
                {!ingestionHealthQuery.isPending && !ingestionHealthQuery.isError ? <KeyValueList data={ingestionHealthQuery.data} className="mt-5 flex-1" /> : null}
              </div>
              <div className="card flex flex-col">
                <h2 className="text-base font-semibold text-foreground">Retention Preview</h2>
                <QueryState label="retention preview" query={retentionPreviewQuery} />
                {!retentionPreviewQuery.isPending && !retentionPreviewQuery.isError ? <KeyValueList data={retentionPreviewQuery.data} className="mt-5 flex-1 max-h-[300px]" /> : null}
                <Button className="mt-5 h-10 w-full rounded-xl bg-primary hover:bg-brand-active text-white" disabled={!canUpdateWebsiteAnalytics || retentionCleanupMutation.isPending} onClick={async () => { if (await confirmDialog("Run retention cleanup now? Sessions, events and recordings older than this site's retention settings will be permanently deleted.")) retentionCleanupMutation.mutate(); }}>Run Cleanup</Button>
              </div>
            </section>
          </TabsContent>
        </Tabs>
      </div>

      <Sheet open={Boolean(selectedSessionId)} onOpenChange={(open) => !open && setSelectedSessionId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl bg-background border-l-border">
          <SheetHeader className="mb-6">
            <SheetTitle className="text-xl font-semibold text-foreground">Session Detail</SheetTitle>
          </SheetHeader>
          {sessionDetail ? (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <StatCard title="Pages" subtitle="Pages viewed" value={String(sessionDetail.pageCount)} icon={Search} color="teal" delay={0.1} />
                <StatCard title="Events" subtitle="Total events" value={String(sessionDetail.eventCount)} icon={MousePointerClick} color="blue" delay={0.2} />
              </div>
              <div className="card flex flex-col">
                <div className="space-y-3 text-sm text-muted-foreground">
                  <p className="flex justify-between gap-3 border-b border-border pb-2"><span className="shrink-0 font-medium text-foreground">Entry:</span> <span className="min-w-0 truncate" title={sessionDetail.entryUrl || undefined}>{sessionDetail.entryUrl || "-"}</span></p>
                  <p className="flex justify-between gap-3 border-b border-border pb-2"><span className="shrink-0 font-medium text-foreground">Exit:</span> <span className="min-w-0 truncate" title={sessionDetail.exitUrl || undefined}>{sessionDetail.exitUrl || "-"}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Browser:</span> <span>{sessionDetail.browser || "-"} / {sessionDetail.os || "-"}</span></p>
                  <p className="flex justify-between gap-3 border-b border-border pb-2"><span className="shrink-0 font-medium text-foreground">Visitor:</span> <span className="min-w-0 truncate">{sessionDetail.visitor?.anonymousId || sessionDetail.visitorId || "-"}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">User ID:</span> <span>{sessionDetail.visitor?.identity?.externalUserId || "-"}</span></p>
                </div>
                {sessionDetail.visitor?.identity?.traits ? <pre className="mt-5 max-h-32 overflow-auto rounded-xl border border-border bg-background p-4 text-xs text-muted-foreground scrollbar-thin scrollbar-thumb-[rgba(15,23,42,0.1)]">{JSON.stringify(sessionDetail.visitor.identity.traits, null, 2)}</pre> : null}
                <div className="mt-5 pt-5 border-t border-border flex flex-wrap gap-2">
                  {(sessionDetail.tags || []).map((tag) => (
                    <Badge key={tag.id} variant="secondary" className="bg-background border border-border gap-2 pr-1">
                      {tag.name}
                      {canUpdateWebsiteAnalytics ? <button type="button" aria-label={`Remove tag ${tag.name}`} disabled={deleteTagMutation.isPending} className="rounded-full hover:bg-muted p-0.5 disabled:cursor-not-allowed disabled:opacity-60" onClick={() => deleteTagMutation.mutate({ sessionId: sessionDetail.id, tagId: tag.id })}><X size={12} /></button> : null}
                    </Badge>
                  ))}
                </div>
                <div className="mt-4 flex gap-3">
                  <Input className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={tagDraft} disabled={!canUpdateWebsiteAnalytics} onChange={(event) => setTagDraft(event.target.value)} placeholder="Add tag" aria-label="New session tag" />
                  <Button variant="outline" className="h-10 rounded-xl border-border" disabled={!canUpdateWebsiteAnalytics || !tagDraft.trim() || tagMutation.isPending} onClick={() => tagMutation.mutate({ sessionId: sessionDetail.id, name: tagDraft })}>Add</Button>
                </div>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button variant="outline" className="h-10 rounded-xl border-border flex-1" disabled={!canUpdateWebsiteAnalytics || analyzeSessionMutation.isPending} onClick={() => analyzeSessionMutation.mutate(sessionDetail.id)}>Analyze Behavior</Button>
                  <Button disabled={!canUpdateWebsiteAnalytics || sessionAiSummaryMutation.isPending} onClick={() => sessionAiSummaryMutation.mutate(sessionDetail.id)} className="h-10 rounded-xl bg-primary hover:bg-brand-active text-white flex-1 gap-2"><Sparkles size={16} />Generate AI Summary</Button>
                </div>
              </div>
              <div className="space-y-4 relative">
                <div className="absolute left-6 top-6 bottom-6 w-px bg-border" />
                {(sessionDetail.events || []).map((event) => (
                  <div key={event.id} className="card relative ml-4">
                    <div className="absolute -left-[21px] top-6 w-2.5 h-2.5 rounded-full bg-primary border-2 border-background shadow-sm" />
                    <div className="flex items-center justify-between gap-4">
                      <Badge variant="outline" className="border-border">{event.type}</Badge>
                      <span className="text-xs font-medium text-muted-foreground">{formatDate(event.createdAt)}</span>
                    </div>
                    <p className="mt-3 truncate text-sm font-medium text-foreground">{event.url}</p>
                    {event.payload ? <pre className="mt-4 max-h-44 overflow-auto rounded-xl border border-border bg-background p-4 text-xs text-muted-foreground scrollbar-thin scrollbar-thumb-[rgba(15,23,42,0.1)]">{JSON.stringify(event.payload, null, 2)}</pre> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : sessionDetailQuery.isError ? (
            <div role="alert" className="mt-8 text-center text-sm text-muted-foreground">
              <p>Could not load this session.</p>
              <Button variant="outline" className="mt-3" disabled={sessionDetailQuery.isFetching} onClick={() => void sessionDetailQuery.refetch()}>{sessionDetailQuery.isFetching ? "Retrying..." : "Retry"}</Button>
            </div>
          ) : <p className="mt-8 text-center text-sm text-muted-foreground">Loading session...</p>}
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(selectedRecordingId)} onOpenChange={(open) => !open && setSelectedRecordingId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-[1200px] bg-background border-l-border p-0">
          <div className="p-6">
            <SheetHeader className="mb-6">
              <SheetTitle className="text-xl font-semibold text-foreground">Session Recording Replay</SheetTitle>
            </SheetHeader>
            {recordingDetail ? (
              <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="space-y-6">
                  <div className="card wtp-flush">
                    {replayEvents.length >= 2 ? <div ref={playerRef} className="min-h-[600px]" /> : <div className="p-12 flex flex-col items-center justify-center min-h-[600px] text-center"><div className="w-12 h-12 rounded-full bg-background flex items-center justify-center mb-4"><Eye size={20} className="text-muted-foreground" /></div><p className="text-sm font-medium text-foreground">{replayUnavailableState.title}</p><p className="text-sm text-muted-foreground mt-2 max-w-sm">{replayUnavailableState.message}</p>{(recordingChunksQuery.isError || replayUnavailableState.title.startsWith("Waiting")) ? <Button variant="outline" className="mt-4" onClick={() => recordingChunksQuery.refetch()}>Retry loading</Button> : null}</div>}
                  </div>
                  <div className="card">
                    <h3 className="text-base font-semibold text-foreground">Event Markers</h3>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {(recordingDetail.session?.events || []).filter((event) => ["click", "page_view", "js_error", "unhandled_rejection"].includes(event.type)).slice(0, 80).map((event) => (
                        <Badge key={event.id} variant={event.type.includes("error") ? "destructive" : "secondary"} className={!event.type.includes("error") ? "bg-background border-border" : ""}>{event.type}</Badge>
                      ))}
                      {(recordingDetail.session?.behaviorSignals || []).slice(0, 40).map((signal) => (
                        <Badge key={signal.id} variant={severityBadgeVariant(signal.severity) as any}>{formatBehaviorType(signal.type)}</Badge>
                      ))}
                    </div>
                  </div>
                </div>
                <aside className="space-y-6">
                  <div className="card">
                    <div className="flex flex-col gap-3">
                      <Button variant={recordingDetail.isFavorite ? "default" : "outline"} disabled={!canUpdateWebsiteAnalytics || favoriteMutation.isPending} onClick={() => favoriteMutation.mutate({ id: recordingDetail.id, isFavorite: !recordingDetail.isFavorite })} className={`h-10 rounded-xl gap-2 ${recordingDetail.isFavorite ? "bg-amber-100 text-amber-700 hover:bg-amber-200 border-amber-200" : "border-border"}`}><Star size={16} className={recordingDetail.isFavorite ? "fill-current" : ""} />{recordingDetail.isFavorite ? "Favorited" : "Favorite"}</Button>
                      <Button variant="outline" disabled={!canUpdateWebsiteAnalytics || shareMutation.isPending} onClick={() => shareMutation.mutate(recordingDetail.id)} className="h-10 rounded-xl border-border gap-2"><Share2 size={16} />Share</Button>
                      <Button disabled={!canUpdateWebsiteAnalytics || recordingAiSummaryMutation.isPending} onClick={() => recordingAiSummaryMutation.mutate(recordingDetail.id)} className="h-10 rounded-xl bg-primary hover:bg-brand-active text-white gap-2"><Sparkles size={16} />AI Summary</Button>
                    </div>
                    {shareUrl ? <Input readOnly aria-label="Recording share link" value={shareUrl} className="mt-3 w-full text-xs" onFocus={(event) => event.target.select()} /> : null}
                    <div className="mt-6 pt-6 border-t border-border space-y-3 text-sm text-muted-foreground">
                      <p className="flex justify-between"><span className="font-medium text-foreground">Site:</span> <span>{recordingDetail.site?.name}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Entry:</span> <span className="truncate max-w-[150px]">{recordingDetail.session?.entryUrl || "-"}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Exit:</span> <span className="truncate max-w-[150px]">{recordingDetail.session?.exitUrl || "-"}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Browser:</span> <span>{recordingDetail.session?.browser || "-"} / {recordingDetail.session?.os || "-"}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Device:</span> <span>{recordingDetail.session?.device || "-"}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Country:</span> <span>{recordingDetail.session?.country || "-"}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Duration:</span> <span>{formatDuration(recordingDetail.durationMs)}</span></p>
                      <p className="flex justify-between"><span className="font-medium text-foreground">Events:</span> <span>{recordingDetail.eventCount}</span></p>
                    </div>
                  </div>
                  <div className="card">
                    <h3 className="flex items-center gap-2 text-base font-semibold text-foreground"><Tags size={18} className="text-primary" />Labels</h3>
                    <div className="mt-4 flex flex-wrap gap-2">{(recordingDetail.labels || []).map((label) => (
                      <Badge key={label} variant="secondary" className="gap-1 bg-background border border-border">
                        {label}
                        {canUpdateWebsiteAnalytics ? (
                          <button type="button" aria-label={`Remove label ${label}`} className="text-muted-foreground hover:text-foreground" disabled={labelsMutation.isPending} onClick={() => labelsMutation.mutate({ id: recordingDetail.id, labels: (recordingDetail.labels || []).filter((item) => item !== label) })}>×</button>
                        ) : null}
                      </Badge>
                    ))}</div>
                    <div className="mt-5 flex gap-3">
                      <Input className="h-10 rounded-xl border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-foreground" value={labelDraft} disabled={!canUpdateWebsiteAnalytics} onChange={(event) => setLabelDraft(event.target.value)} placeholder="hot, bug, pricing" aria-label="New recording labels, comma separated" />
                      <Button variant="outline" className="h-10 rounded-xl border-border" disabled={!canUpdateWebsiteAnalytics || labelsMutation.isPending || !labelDraft.trim()} onClick={() => labelsMutation.mutate({ id: recordingDetail.id, labels: Array.from(new Set([...(recordingDetail.labels || []), ...labelDraft.split(",").map((item) => item.trim()).filter(Boolean)])) })}>Add</Button>
                    </div>
                  </div>
                </aside>
              </div>
            ) : recordingDetailQuery.isError ? (
              <div role="alert" className="mt-8 text-center text-sm text-muted-foreground">
                <p>Could not load this recording.</p>
                <Button variant="outline" className="mt-3" disabled={recordingDetailQuery.isFetching} onClick={() => void recordingDetailQuery.refetch()}>{recordingDetailQuery.isFetching ? "Retrying..." : "Retry"}</Button>
              </div>
            ) : <p className="mt-8 text-center text-sm text-muted-foreground">Loading recording...</p>}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(selectedIssueId)} onOpenChange={(open) => !open && setSelectedIssueId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl bg-background border-l-border">
          <SheetHeader className="mb-6">
            <SheetTitle className="text-xl font-semibold text-foreground">Behavior Issue Detail</SheetTitle>
          </SheetHeader>
          {selectedIssue ? (
            <div className="space-y-6">
              <div className="card">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="border-border">{formatBehaviorType(selectedIssue.type)}</Badge>
                  <Badge variant={severityBadgeVariant(selectedIssue.severity) as any}>{selectedIssue.severity}</Badge>
                  <Badge variant={selectedIssue.status === "OPEN" ? "default" : "secondary"} className={selectedIssue.status !== "OPEN" ? "bg-background border-border" : ""}>{selectedIssue.status}</Badge>
                </div>
                <div className="mt-6 space-y-3 text-sm text-muted-foreground">
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Page:</span> <span>{selectedIssue.path || selectedIssue.url || "-"}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Selector:</span> <span>{selectedIssue.selector || "-"}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Message:</span> <span className="max-w-[300px] text-right truncate">{selectedIssue.message || "-"}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Occurrences:</span> <span>{selectedIssue.occurrenceCount}</span></p>
                  <p className="flex justify-between border-b border-border pb-2"><span className="font-medium text-foreground">Affected sessions:</span> <span>{selectedIssue.affectedSessionCount}</span></p>
                  <p className="flex justify-between"><span className="font-medium text-foreground">Last seen:</span> <span>{formatDate(selectedIssue.lastSeenAt)}</span></p>
                </div>
                <div className="mt-6 pt-6 border-t border-border flex flex-wrap gap-3">
                  {(["OPEN", "IGNORED", "RESOLVED"] as const).map((status) => (
                    <Button key={status} variant={selectedIssue.status === status ? "default" : "outline"} className={`h-10 rounded-xl flex-1 ${selectedIssue.status === status ? "bg-primary hover:bg-brand-active text-white" : "border-border"}`} disabled={!canUpdateWebsiteAnalytics || issueStatusMutation.isPending} onClick={() => issueStatusMutation.mutate({ id: selectedIssue.id, status })}>{status}</Button>
                  ))}
                </div>
              </div>

              <div className="card wtp-flush flex flex-col">
                <div className="border-b border-border p-6 bg-background">
                  <h3 className="text-base font-semibold text-foreground">Occurrences</h3>
                </div>
                <div className="divide-y divide-border">
                  {(selectedIssue.signals || []).map((signal) => (
                    <div key={signal.id} className="p-5 hover:bg-background transition-colors">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <Badge variant={severityBadgeVariant(signal.severity) as any}>{signal.severity}</Badge>
                          <span className="text-sm font-medium text-foreground">{formatDate(signal.firstSeenAt)}</span>
                        </div>
                        {signal.recordingId ? <Button size="sm" variant="outline" className="rounded-lg border-border" onClick={() => setSelectedRecordingId(signal.recordingId!)}>Open Recording</Button> : null}
                      </div>
                      <p className="mt-3 truncate text-sm text-muted-foreground">{signal.url}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{signal.session?.browser || "-"} / {signal.session?.device || "-"} / {signal.session?.country || "-"}</p>
                    </div>
                  ))}
                  {(selectedIssue.signals || []).length === 0 ? <p className="p-6 text-sm text-muted-foreground text-center bg-background">No individual signals returned for this issue.</p> : null}
                </div>
              </div>
            </div>
          ) : <p className="mt-8 text-center text-sm text-muted-foreground">Loading behavior issue...</p>}
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(selectedJourneyId)} onOpenChange={(open) => !open && setSelectedJourneyId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-3xl bg-background border-l-border">
          <SheetHeader className="mb-6">
            <SheetTitle className="text-xl font-semibold text-foreground">Journey Detail</SheetTitle>
          </SheetHeader>
          {selectedJourney ? (
            <div className="space-y-6">
              <div className="card">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={selectedJourney.converted ? "default" : "secondary"} className={selectedJourney.converted ? "bg-success/15 text-[#1d7a58] hover:bg-success/20 dark:text-success" : "bg-background border-border"}>{selectedJourney.converted ? "Converted" : "Dropped off"}</Badge>
                  <Badge variant="outline" className="border-border">{selectedJourney.stepCount} steps</Badge>
                  <Badge variant="outline" className="border-border">{formatDuration(selectedJourney.durationMs)}</Badge>
                </div>
                <div className="mt-6 space-y-4 relative">
                  <div className="absolute left-4 top-4 bottom-4 w-px bg-border" />
                  {(selectedJourney.steps || []).map((step, index) => (
                    <div key={`${step.label}-${index}`} className="relative rounded-xl border border-border bg-background p-4 text-sm ml-8 shadow-sm">
                      <div className="absolute -left-[21px] top-4 w-2 h-2 rounded-full bg-primary border border-card" />{/* centred on the line: card starts at 33px (ml-8 + border), line at 16px */}
                      <p className="font-medium text-foreground">{index + 1}. {step.label}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{step.type} · {formatDate(step.at)}</p>
                    </div>
                  ))}
                </div>
              </div>
              {selectedJourney.session?.behaviorSignals?.length ? (
                <div className="card">
                  <h3 className="text-base font-semibold text-foreground">Behavior Signals</h3>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {selectedJourney.session.behaviorSignals.map((signal) => <Badge key={signal.id} variant={severityBadgeVariant(signal.severity) as any}>{formatBehaviorType(signal.type)}</Badge>)}
                  </div>
                </div>
              ) : null}
              <div className="flex gap-3">
                {selectedJourney.session?.recordings?.[0]?.id ? <Button variant="outline" className="h-10 rounded-xl border-border flex-1" onClick={() => setSelectedRecordingId(selectedJourney.session?.recordings?.[0]?.id || null)}>Open Recording</Button> : null}
                {selectedJourney.sessionId ? <Button variant="outline" className="h-10 rounded-xl border-border flex-1" onClick={() => setSelectedSessionId(selectedJourney.sessionId || null)}>Open Session</Button> : null}
              </div>
            </div>
          ) : <p className="mt-8 text-center text-sm text-muted-foreground">Loading journey...</p>}
        </SheetContent>
      </Sheet>
    </TplPage>
  );
}
