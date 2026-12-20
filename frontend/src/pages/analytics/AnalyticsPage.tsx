// /analytics and /forecast — a copy of the Planora template's Analytics page
// (pages/Analytics.jsx) fed by the CRM's sales analytics API. The template's
// single page is the "Overview" section; the CRM's other sections (leads,
// pipeline, revenue, subscriptions, reps, sources, forecast) are built from the
// same template parts and reached through the section switcher.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import Icon from "@/components/planora/tpl/Icon";
import { AreaChart, Bars, Heatmap } from "@/components/planora/tpl/Charts";
import { Card, CardHead, Chip, CountUp, Empty, Field, PageHead, Popover, Segmented } from "@/components/planora/tpl/ui";
import { MONTHS, compact, cx, num, sum, usd } from "@/components/planora/tpl/format";
import { downloadCsv } from "@/components/planora/tpl/files";
import { useToast } from "@/components/ui/use-toast";
import {
  getRevenueVsTarget,
  getSalesAnalyticsSummary,
  getSalesDealAnalytics,
  getSalesForecast,
  getSalesLeadAnalytics,
  getSalesRepPerformance,
  getSalesRevenueAnalytics,
  getSalesSourcePerformance,
  getSalesSubscriptionAnalytics,
  type SalesAnalyticsFilters,
} from "@/features/analytics";
import { AnKpi, AnNote, DonutLegend, Leaderboard, SafeFunnel, StateCard, TableCard, money, percent, toNumber, uniqueLabels } from "./parts";
import "./analytics-page.css";

type Section = "overview" | "leads" | "pipeline" | "revenue" | "subscriptions" | "reps" | "sources" | "forecast";

// Base options: the Deals page's stage list, known plan names and the client
// status values. Stages and plans found in the tenant's own data are added to these.
const STAGES = ["Qualification", "Demo Scheduled", "Demo Completed", "Proposal Sent", "Negotiation", "Won", "Lost"];
const PLANS = ["Starter", "Professional", "Enterprise", "Sales CRM"];
const ACCOUNT_STATUSES = [
  { value: "ACTIVE", label: "Active" },
  { value: "PROSPECT", label: "Prospect" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "CHURNED", label: "Churned" },
];

/** Adds new names to a list, keeping order and skipping blanks and duplicates. */
function mergeNames(base: string[], extra: unknown[]) {
  const out = [...base];
  extra.forEach((value) => {
    const name = String(value ?? "").trim();
    if (name && !out.includes(name)) out.push(name);
  });
  return out;
}

const RANGES = [
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "90d", label: "90D" },
  { value: "12m", label: "12M" },
  { value: "ytd", label: "YTD" },
];
const RANGE_LABEL: Record<string, string> = {
  "7d": "last 7 days",
  "30d": "last 30 days",
  "90d": "last 90 days",
  "12m": "last 12 months",
  ytd: "year to date",
};

const SECTIONS: Array<{ value: Section; label: string; icon: string }> = [
  { value: "overview", label: "Overview", icon: "grid" },
  { value: "leads", label: "Leads", icon: "userPlus" },
  { value: "pipeline", label: "Pipeline", icon: "board" },
  { value: "revenue", label: "Revenue", icon: "dollar" },
  { value: "subscriptions", label: "Subscriptions", icon: "refresh" },
  { value: "reps", label: "Reps", icon: "users" },
  { value: "sources", label: "Sources", icon: "target" },
  { value: "forecast", label: "Forecast", icon: "trend" },
];

function dateRangeToFilters(range: string) {
  const now = new Date();
  const start = new Date(now);
  if (range === "7d") start.setDate(now.getDate() - 7);
  if (range === "30d") start.setDate(now.getDate() - 30);
  if (range === "90d") start.setDate(now.getDate() - 90);
  if (range === "12m") start.setMonth(now.getMonth() - 12);
  if (range === "ytd") start.setMonth(0, 1);
  start.setHours(0, 0, 0, 0);
  return { startDate: start.toISOString(), endDate: now.toISOString() };
}

/** "Dec 2026" → sortable number; unknown labels keep their order. */
function monthKey(label: string) {
  const [mon, year] = String(label || "").split(" ");
  const m = MONTHS.indexOf(mon);
  const y = Number(year);
  return m >= 0 && Number.isFinite(y) ? y * 12 + m : Number.MAX_SAFE_INTEGER;
}

const dateText = (value: unknown) => {
  if (!value) return "—";
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const k$ = (v: number) => compact(v);

interface AnalyticsPageProps {
  initialTab?: Section;
}

export default function AnalyticsPage({ initialTab = "overview" }: AnalyticsPageProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const forecastOnly = initialTab === "forecast";
  const [section, setSection] = useState<Section>(initialTab);
  const [range, setRange] = useState("30d");
  const [rep, setRep] = useState("all");
  const [source, setSource] = useState("all");
  const [stage, setStage] = useState("all");
  const [plan, setPlan] = useState("all");
  const [accountStatus, setAccountStatus] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersAnchor = useRef<HTMLButtonElement>(null);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  const [hideTarget, setHideTarget] = useState(false);
  const [activeStage, setActiveStage] = useState<number | null>(null);
  const [activeSource, setActiveSource] = useState<number | null>(null);

  const filters = useMemo<SalesAnalyticsFilters>(() => ({
    ...dateRangeToFilters(range),
    ...(rep !== "all" ? { salesRepId: rep } : {}),
    ...(source !== "all" ? { leadSourceId: source } : {}),
    ...(stage !== "all" ? { dealStage: stage } : {}),
    ...(plan !== "all" ? { plan } : {}),
    ...(accountStatus !== "all" ? { accountStatus } : {}),
  }), [range, rep, source, stage, plan, accountStatus]);

  const analytics = useQuery({
    queryKey: ["sales-analytics", forecastOnly ? "forecast-only" : "workspace", filters],
    // Keep the current numbers on screen while a new range or filter loads.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (forecastOnly) {
        const forecast = await getSalesForecast(filters);
        return { summary: {}, leads: {}, deals: {}, revenue: {}, subscriptions: {}, reps: [], sources: [], forecast };
      }
      const [summary, leads, deals, revenue, subscriptions, reps, sources, forecast] = await Promise.all([
        getSalesAnalyticsSummary(filters),
        getSalesLeadAnalytics(filters),
        getSalesDealAnalytics(filters),
        getSalesRevenueAnalytics(filters),
        getSalesSubscriptionAnalytics(filters),
        getSalesRepPerformance(filters),
        getSalesSourcePerformance(filters),
        getSalesForecast(filters),
      ]);
      return { summary, leads, deals, revenue, subscriptions, reps, sources, forecast };
    },
  });

  /* collected payments per month for the last 12 months (same permission as this page) */
  const history = useQuery({
    queryKey: ["sales-analytics", "revenue-vs-target"],
    queryFn: async () => {
      const rows = await getRevenueVsTarget();
      return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    },
    enabled: !forecastOnly,
  });

  const data = analytics.data;
  const summary: any = data?.summary || {};
  const leads: any = data?.leads || {};
  const deals: any = data?.deals || {};
  const revenue: any = data?.revenue || {};
  const subscriptions: any = data?.subscriptions || {};
  const reps: any[] = useMemo(() => data?.reps || [], [data?.reps]);
  const sources: any[] = useMemo(() => data?.sources || [], [data?.sources]);
  const forecast: any = data?.forecast || {};

  /* Filter options are remembered across loads: the API returns only the chosen
     rep or source when one is selected, so the lists must not shrink to it. */
  const [repOptions, setRepOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [sourceOptions, setSourceOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [stageOptions, setStageOptions] = useState<string[]>(STAGES);
  const [planOptions, setPlanOptions] = useState<string[]>(PLANS);
  useEffect(() => {
    if (!data || analytics.isPlaceholderData) return;
    const addById = (list: Array<{ id: string; name: string }>, rows: Array<{ id: unknown; name: unknown }>) => {
      const next = [...list];
      rows.forEach((row) => {
        const id = String(row.id ?? "");
        if (!id) return;
        const name = String(row.name || "Unknown");
        const at = next.findIndex((item) => item.id === id);
        if (at < 0) next.push({ id, name });
        else if (next[at].name !== name) next[at] = { id, name };
      });
      return next.length === list.length && next.every((item, i) => item === list[i]) ? list : next;
    };
    setRepOptions((list) => addById(list, reps.map((item) => ({ id: item.id, name: item.name }))));
    setSourceOptions((list) => addById(list, sources.map((item) => ({ id: item.sourceId, name: item.sourceName }))));
    setStageOptions((list) => {
      const next = mergeNames(list, (deals.byStage || []).map((row: any) => row.stage));
      return next.length === list.length ? list : next;
    });
    setPlanOptions((list) => {
      const next = mergeNames(list, (subscriptions.byPlan || []).map((row: any) => row.planName));
      return next.length === list.length ? list : next;
    });
  }, [data, analytics.isPlaceholderData, reps, sources, deals.byStage, subscriptions.byPlan]);
  const updating = analytics.isFetching && analytics.isPlaceholderData;

  const filterCount = [rep, source, stage, plan, accountStatus].filter((value) => value !== "all").length;
  const rangeLabel = RANGE_LABEL[range];

  /* ---------- overview numbers ---------- */
  const wonCount = toNumber(deals.wonCount);
  const lostCount = toNumber(deals.lostCount);

  const historyRows = history.data || [];
  const historyLabels = historyRows.map((row) => String(row.month ?? ""));
  const historyRevenue = historyRows.map((row) => toNumber(row.revenue));
  const historyTarget = historyRows.map((row) => toNumber(row.target));
  const hasHistory = historyRevenue.some((v) => v > 0);
  const hasTarget = historyTarget.some((v) => v > 0);
  const historyTotal = sum(historyRevenue);
  const targetHit = hasTarget ? Math.round((historyTotal / Math.max(1, sum(historyTarget))) * 100) : null;
  const bestMonth = hasHistory ? historyLabels[historyRevenue.indexOf(Math.max(...historyRevenue))] : "—";
  const revSeries = [
    { name: "Revenue", values: historyRevenue, color: "var(--accent)", fill: true },
    ...(hasTarget && !hideTarget ? [{ name: "Target", values: historyTarget, color: "var(--green)", dashed: true }] : []),
  ];

  const funnel = [
    { label: "Leads", v: toNumber(summary.totalLeads) },
    { label: "Qualified", v: toNumber(summary.qualifiedLeads) },
    { label: "Deals", v: toNumber(summary.totalDeals) },
    { label: "Won", v: wonCount },
  ];
  const funnelEmpty = funnel.every((step) => step.v === 0);
  const overall = funnel[0].v ? (wonCount / funnel[0].v) * 100 : null;
  const drop = funnel.slice(1).reduce<{ from: string; to: string; rate: number } | null>((worst, step, i) => {
    const prev = funnel[i];
    if (!prev.v) return worst;
    const rate = step.v / prev.v;
    return !worst || rate < worst.rate ? { from: prev.label, to: step.label, rate } : worst;
  }, null);

  const forecastMonths = useMemo(
    () => [...(forecast.byMonth || [])].map((row: any) => ({ month: String(row.month), value: toNumber(row.value) })).sort((a, b) => monthKey(a.month) - monthKey(b.month)),
    [forecast.byMonth],
  );
  const closingNext7 = forecast.dealsClosingNext7Days || [];
  const thisMonthLabel = `${MONTHS[new Date().getMonth()]} ${new Date().getFullYear()}`;
  const thisMonthForecast = forecastMonths.find((row) => row.month === thisMonthLabel)?.value ?? 0;
  const forecastByRep = [...(forecast.byRep || [])].sort((a: any, b: any) => toNumber(b.forecast) - toNumber(a.forecast));

  const stageItems = useMemo(
    () => (deals.byStage || []).map((row: any) => ({ name: String(row.stage || "Unknown"), v: toNumber(row.value) })).filter((row: any) => row.v > 0).sort((a: any, b: any) => b.v - a.v),
    [deals.byStage],
  );
  const sourceItems = useMemo(
    () => (leads.bySource || []).map((row: any) => ({ name: String(row.sourceName || "Unknown"), v: toNumber(row.count) })).filter((row: any) => row.v > 0).sort((a: any, b: any) => b.v - a.v),
    [leads.bySource],
  );

  const repLabels = uniqueLabels(reps.map((item) => String(item.name || "Unknown")));
  const repBars = reps.map((item, i) => ({ label: repLabels[i], v: Math.round(toNumber(item.revenueClosed)) }));
  const topRep = repBars.reduce((best, row, i) => (row.v > repBars[best].v ? i : best), 0);
  const heatReps = reps
    .map((item, i) => ({ label: repLabels[i], row: [toNumber(item.calls), toNumber(item.emails), toNumber(item.meetings), toNumber(item.tasksCompleted), toNumber(item.leadsAssigned)] }))
    .sort((a, b) => sum(b.row) - sum(a.row))
    .slice(0, 7);
  const heatHasData = heatReps.some((item) => sum(item.row) > 0);

  const insights = [
    ...(deals.staleDeals?.length ? [{ label: `${deals.staleDeals.length} stale deals have had no activity for 7+ days`, tone: "warn" as const }] : []),
    ...(closingNext7.length ? [{ label: `${closingNext7.length} deals are closing in the next 7 days`, tone: undefined }] : []),
    ...(deals.highValueWithoutNextTask?.length ? [{ label: `${deals.highValueWithoutNextTask.length} high-value deals need a next action`, tone: "warn" as const }] : []),
    ...(reps.filter((item) => toNumber(item.overdueTasks) > 0).length ? [{ label: "Some reps have overdue tasks", tone: "warn" as const }] : []),
    ...(sources.filter((item) => item.lowConversion).length ? [{ label: "Some lead sources have low conversion", tone: "warn" as const }] : []),
    ...(subscriptions.renewalsDue?.length ? [{ label: `${subscriptions.renewalsDue.length} subscriptions renew within 30 days`, tone: undefined }] : []),
  ];

  const leaderRows = reps.map((item) => ({
    id: String(item.id),
    name: String(item.name || "Unknown"),
    sub: `${num(toNumber(item.leadsAssigned))} leads · ${num(toNumber(item.qualifiedLeads))} qualified`,
    value: toNumber(item.revenueClosed),
    rate: toNumber(item.winRate),
    cells: [
      `${num(toNumber(item.dealsWon))} / ${num(toNumber(item.dealsLost))}`,
      num(toNumber(item.calls)),
      num(toNumber(item.meetings)),
      <span key="overdue" className={toNumber(item.overdueTasks) ? "an-overdue" : undefined}>{num(toNumber(item.overdueTasks))}</span>,
    ],
  }));

  /* ---------- export ---------- */
  const exportReport = () => {
    const rows: Array<{ section: string; metric: string; value: string | number }> = [];
    const push = (sectionName: string, metric: string, value: unknown) => rows.push({ section: sectionName, metric, value: typeof value === "number" ? value : String(value ?? "") });
    if (!forecastOnly) {
      push("Summary", "Total leads", toNumber(summary.totalLeads));
      push("Summary", "Total deals", toNumber(summary.totalDeals));
      push("Summary", "Closed won revenue", toNumber(summary.closedWonRevenue));
      push("Summary", "Conversion rate %", toNumber(summary.conversionRate));
      push("Summary", "Open pipeline", toNumber(summary.openPipelineValue));
      push("Summary", "Win rate %", toNumber(summary.winRate));
      push("Summary", "Average deal size", toNumber(summary.averageDealSize));
      push("Summary", "MRR", toNumber(summary.mrr));
      push("Summary", "ARR", toNumber(summary.arr));
      push("Revenue", "Invoiced", toNumber(revenue.invoicedRevenue));
      push("Revenue", "Paid", toNumber(revenue.paidRevenue));
      push("Revenue", "Outstanding", toNumber(revenue.outstandingBalance));
      reps.forEach((item) => push("Reps", `${item.name} closed won`, toNumber(item.revenueClosed)));
      sources.forEach((item) => push("Sources", `${item.sourceName} leads`, toNumber(item.leads)));
    }
    push("Forecast", "Weighted forecast", toNumber(forecast.weightedForecast));
    forecastMonths.forEach((row) => push("Forecast", row.month, row.value));
    const fileName = `zodo-${forecastOnly ? "forecast" : "analytics"}-${range}`;
    downloadCsv(fileName, rows, [
      { label: "Section", get: (r: any) => r.section },
      { label: "Metric", get: (r: any) => r.metric },
      { label: "Value", get: (r: any) => r.value },
    ]);
    toast({ title: "Report exported", description: `${rows.length} rows saved to ${fileName}.csv` });
  };

  /* The top bar's "Export Report" action on /forecast runs the same export as the page button. */
  const exportReportRef = useRef(exportReport);
  exportReportRef.current = exportReport;
  const reportReady = Boolean(data);
  useEffect(() => {
    const onExport = () => {
      if (!reportReady) {
        toast({ title: "Report not ready", description: "The forecast is still loading. Try again once the numbers appear." });
        return;
      }
      exportReportRef.current();
    };
    window.addEventListener("zodo:forecast-export", onExport);
    return () => window.removeEventListener("zodo:forecast-export", onExport);
  }, [reportReady, toast]);

  /* ---------- section bodies ---------- */
  const revenueCard = (
    <Card className="an-rev" d={460}>
      <CardHead title="Revenue vs target" sub="Collected payments, last 12 months">
        <div className="legend">
          <span>
            <i className="sw" style={{ background: "var(--accent)" }} /> Revenue
          </span>
          {hasTarget ? (
            <button type="button" className={hideTarget ? "off" : ""} onClick={() => setHideTarget((h) => !h)} aria-pressed={!hideTarget}>
              <i className="sw dash" style={{ color: "var(--green)" }} /> Target
            </button>
          ) : null}
        </div>
      </CardHead>
      {history.isError ? (
        <div className="an-chart-empty">
          <Empty icon="chart" title="Revenue history unavailable" body="The payment history could not be loaded." action={<button type="button" className="btn outline sm" onClick={() => void history.refetch()}>Retry</button>} />
        </div>
      ) : hasHistory ? (
        <>
          <div className="an-rev-sum rv" style={{ "--i": 1 }}>
            <div>
              <small>Total</small>
              <strong>
                <CountUp value={historyTotal} format={(n: number) => compact(n)} duration={900} />
              </strong>
            </div>
            <div>
              <small>Target hit</small>
              {targetHit != null ? (
                <strong className={targetHit >= 100 ? "good" : ""}>
                  <CountUp value={targetHit} format={(n: number) => `${Math.round(n)}%`} duration={900} />
                </strong>
              ) : (
                <strong>—</strong>
              )}
            </div>
            <div>
              <small>Best period</small>
              <strong>{bestMonth}</strong>
            </div>
            <div>
              <small>Average</small>
              <strong>{k$(historyTotal / Math.max(1, historyRevenue.length))}</strong>
            </div>
          </div>
          <div className="rv" style={{ "--i": 2 }}>
            <AreaChart key={`rev-${hideTarget}`} labels={historyLabels} series={revSeries} height={260} format={k$} />
          </div>
        </>
      ) : (
        <div className="an-chart-empty">
          <Empty icon="dollar" title={history.isLoading ? "Loading revenue…" : "No payments yet"} body={history.isLoading ? undefined : "Collected invoice payments will chart here month by month."} />
        </div>
      )}
    </Card>
  );

  const forecastCard = (d: number) => (
    <Card className="an-forecast" d={d}>
      <CardHead title="Revenue forecast" sub="Weighted pipeline by expected close month" />
      <div className="fc-sum">
        <div>
          <small>Weighted</small>
          <strong className="acc">{compact(toNumber(forecast.weightedForecast))}</strong>
        </div>
        <div>
          <small>Closing in 7 days</small>
          <strong>{num(closingNext7.length)}</strong>
        </div>
        <div>
          <small>{forecastOnly ? "Months forecast" : "Renewal risk"}</small>
          <strong>{forecastOnly ? num(forecastMonths.length) : compact(toNumber(summary.renewalRevenueAtRisk))}</strong>
        </div>
      </div>
      {forecastMonths.length >= 2 ? (
        <>
          <AreaChart labels={forecastMonths.map((row) => row.month.split(" ")[0])} series={[{ name: "Weighted", values: forecastMonths.map((row) => row.value), color: "var(--accent)", fill: true }]} height={220} format={k$} />
          <div className="legend fc-legend">
            <span>
              <i className="sw" style={{ background: "var(--accent)" }} /> Weighted forecast
            </span>
          </div>
        </>
      ) : forecastMonths.length === 1 ? (
        <Bars data={forecastMonths.map((row) => ({ label: row.month, v: Math.round(row.value) }))} height={220} format={(v: number) => compact(v)} />
      ) : (
        <div className="an-chart-empty">
          <Empty icon="trend" title="No forecast data yet" body="Open deals with a value and close date build the forecast." />
        </div>
      )}
    </Card>
  );

  const stageDonutCard = (d: number) => (
    <Card className="an-ind" d={d}>
      <CardHead title="Pipeline by stage" sub="Deal value in each stage" />
      {stageItems.length ? (
        <DonutLegend items={stageItems} active={activeStage} onActive={setActiveStage} centerLabel="Pipeline" centerNote={`${stageItems.length} stage${stageItems.length === 1 ? "" : "s"}`} />
      ) : (
        <div className="an-chart-empty">
          <Empty icon="board" title="No deal pipeline data yet" body="Deals with a value appear here by stage." />
        </div>
      )}
    </Card>
  );

  const closingRows = closingNext7.map((item: any, i: number) => ({
    key: String(item.id ?? i),
    cells: [item.name || "Untitled deal", item.stage || "—", usd(toNumber(item.value)), percent(item.probability), dateText(item.expectedCloseDate)],
    onClick: item.id ? () => navigate(`/deals?dealId=${encodeURIComponent(item.id)}`) : undefined,
  }));

  const forecastSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="Weighted forecast" value={toNumber(forecast.weightedForecast)} format={(n) => usd(n)} icon="trend" color="var(--accent)" note="Value × probability, open deals" d={140} />
        <AnKpi label="Closing next 7 days" value={closingNext7.length} format={(n) => num(Math.round(n))} icon="clock" color="var(--amber)" note="Open deals with a close date this week" d={220} />
        {forecastOnly ? (
          // The forecast-only page does not load the subscription summary, so it shows this month's forecast instead of an empty tile.
          <AnKpi label="This month" value={thisMonthForecast} format={(n) => usd(n)} icon="calendar" color="var(--red)" note="Weighted forecast closing this month" d={300} />
        ) : (
          <AnKpi label="Renewal risk" value={toNumber(summary.renewalRevenueAtRisk)} format={(n) => usd(n)} icon="refresh" color="var(--red)" note="ARR renewing within 30 days" d={300} />
        )}
        <AnKpi label="Top forecast rep" value={toNumber(forecastByRep[0]?.forecast)} format={(n) => usd(n)} icon="trophy" color="var(--green)" note={forecastByRep[0]?.repName || "No rep forecast yet"} d={380} />
      </div>
      <div className="an-row r2">
        {forecastCard(460)}
        <TableCard
          title="Forecast by stage"
          sub="Weighted value per stage"
          d={540}
          columns={[{ label: "Stage" }, { label: "Forecast", num: true }]}
          rows={(forecast.byStage || []).map((item: any, i: number) => ({ key: `${item.stage}-${i}`, cells: [item.stage || "—", usd(toNumber(item.value))] }))}
          empty="No stage forecast yet."
        />
      </div>
      <TableCard
        title="Deals closing next 7 days"
        sub={`${closingNext7.length} deal${closingNext7.length === 1 ? "" : "s"}`}
        d={620}
        columns={[{ label: "Deal" }, { label: "Stage" }, { label: "Value", num: true }, { label: "Probability", num: true }, { label: "Close date" }]}
        rows={closingRows}
        empty="No deals closing in the next 7 days."
      />
    </>
  );

  const overviewSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="Revenue" value={toNumber(summary.closedWonRevenue)} format={(n) => usd(n)} icon="dollar" color="var(--accent)" note={`Closed won, ${rangeLabel}`} d={140} />
        <AnKpi label="Deals won" value={wonCount} format={(n) => num(Math.round(n))} icon="trophy" color="var(--green)" note={`${num(lostCount)} lost, ${rangeLabel}`} d={220} />
        <AnKpi label="Avg deal size" value={toNumber(summary.averageDealSize)} format={(n) => usd(n)} icon="briefcase" color="var(--amber)" note="Won deals only" d={300} />
        <AnKpi label="Win rate" value={toNumber(summary.winRate)} format={(n) => `${n.toFixed(1)}%`} icon="target" color="var(--pink)" note="Won ÷ (won + lost)" d={380} />
      </div>
      <div className="an-kpis">
        <AnKpi label="Total leads" value={toNumber(summary.totalLeads)} format={(n) => num(Math.round(n))} icon="userPlus" color="var(--blue)" note={`${percent(summary.conversionRate)} qualified`} d={180} />
        <AnKpi label="Open pipeline" value={toNumber(summary.openPipelineValue)} format={(n) => usd(n)} icon="board" color="var(--accent)" note={`${num(toNumber(summary.totalDeals))} deals in scope`} d={260} />
        <AnKpi label="MRR" value={toNumber(summary.mrr)} format={(n) => usd(n)} icon="refresh" color="var(--teal)" note="Active, trial and past-due subscriptions" d={340} />
        <AnKpi label="ARR" value={toNumber(summary.arr)} format={(n) => usd(n)} icon="globe" color="var(--green)" note={`${num(toNumber(summary.churnedSubscriptions))} churned`} d={420} />
      </div>

      <div className="an-row r1">
        {revenueCard}
        <Card className="an-funnel" d={540}>
          <CardHead title="Conversion funnel" sub={`Leads to closed-won, ${rangeLabel}`}>
            {overall != null ? <span className="chip green sm">{overall.toFixed(2)}% overall</span> : null}
          </CardHead>
          {funnelEmpty ? (
            <div className="an-chart-empty">
              <Empty icon="filter" title="No funnel yet" body="Leads and deals in this period build the funnel." />
            </div>
          ) : (
            <SafeFunnel data={funnel} />
          )}
          {drop ? (
            <p className="an-note rv" style={{ "--i": 6 }}>
              <Icon name="sparkle" size={14} />
              <span>
                Biggest drop: <b>{drop.from} → {drop.to}</b> ({Math.round(drop.rate * 1000) / 10}% convert).
              </span>
            </p>
          ) : null}
        </Card>
      </div>

      <div className="an-row r2">
        {forecastCard(620)}
        {stageDonutCard(700)}
      </div>

      <div className="an-row r3">
        <Card className="an-reps" d={780}>
          <CardHead title="Closed won by rep" sub={`Revenue closed, ${rangeLabel}`} />
          {repBars.length ? (
            <div className="rv" style={{ "--i": 1 }}>
              <Bars data={repBars} height={268} highlight={topRep} format={(v: number) => compact(v)} />
            </div>
          ) : (
            <div className="an-chart-empty">
              <Empty icon="users" title="No rep data yet" />
            </div>
          )}
        </Card>

        <Card className="an-heat" d={860}>
          <CardHead title="How your team sells" sub={`Calls, emails, meetings, tasks and leads per rep, ${rangeLabel}`} />
          {heatHasData ? (
            <>
              <Heatmap data={heatReps.map((item) => item.row)} rows={heatReps.map((item) => item.label)} cols={["Calls", "Emails", "Meetings", "Tasks", "Leads"]} label={(v: number) => `${v} activities`} />
              <div className="heat-scale">
                <span>Less</span>
                {[0.1, 0.3, 0.55, 0.8, 1].map((v) => (
                  <i key={v} style={{ "--v": v }} />
                ))}
                <span>More</span>
              </div>
            </>
          ) : (
            <div className="an-chart-empty">
              <Empty icon="chart" title="No activity yet" body="Logged calls, emails, meetings and completed tasks appear here." />
            </div>
          )}
        </Card>
      </div>

      <Card className="an-lb" d={940}>
        <CardHead title="Risk insights" sub="What needs attention in this filter" />
        <div className="an-notes">
          {insights.length ? (
            insights.map((item) => (
              <AnNote key={item.label} tone={item.tone} icon={item.tone === "warn" ? "flag" : "sparkle"}>
                {item.label}
              </AnNote>
            ))
          ) : (
            <AnNote>No urgent sales insights for this filter.</AnNote>
          )}
        </div>
      </Card>

      <Card className="an-lb" d={1020}>
        <CardHead title="Team leaderboard" sub={`Ranked by closed-won revenue, ${rangeLabel}`}>
          {rep !== "all" ? (
            <button type="button" className="link-btn" onClick={() => setRep("all")}>
              <Icon name="close" size={15} /> Clear rep filter
            </button>
          ) : (
            <button type="button" className="link-btn" onClick={() => navigate("/settings/team")}>
              <Icon name="userPlus" size={15} /> Invite
            </button>
          )}
        </CardHead>
        <Leaderboard
          rows={leaderRows}
          extra={[{ label: "Won / lost", hide: true }, { label: "Calls" }, { label: "Meetings", hide: true }, { label: "Overdue", hide: true }]}
          onRow={(row) => setRep(row.id)}
        />
      </Card>
    </>
  );

  const leadsSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="New leads" value={toNumber(leads.newVsQualified?.new)} format={(n) => num(Math.round(n))} icon="userPlus" color="var(--accent)" note={`Status NEW, ${rangeLabel}`} d={140} />
        <AnKpi label="Qualified leads" value={toNumber(leads.newVsQualified?.qualified)} format={(n) => num(Math.round(n))} icon="checkCircle" color="var(--green)" note={`${num(toNumber(leads.total))} leads in scope`} d={220} />
        <AnKpi label="Lead to qualified" value={toNumber(leads.leadToQualifiedConversionRate)} format={(n) => `${n.toFixed(1)}%`} icon="percent" color="var(--amber)" note="Qualified ÷ all leads" d={300} />
        <AnKpi
          label="Avg first response"
          value={toNumber(leads.averageResponseTimeHours)}
          format={(n) => (leads.averageResponseTimeHours == null ? "—" : `${n.toFixed(1)} h`)}
          icon="clock"
          color="var(--pink)"
          note={leads.averageResponseTimeHours == null ? "No logged follow-up yet" : "Lead created → first logged activity"}
          d={380}
        />
      </div>
      <div className="an-row r3">
        <Card className="an-reps" d={460}>
          <CardHead title="Leads by status" sub={rangeLabel}>
            <button type="button" className="link-btn" onClick={() => navigate("/leads?temperature=HOT")}>
              Hot leads <Icon name="arrowRight" size={14} />
            </button>
          </CardHead>
          {(leads.byStatus || []).length ? (
            <Bars data={(leads.byStatus || []).map((row: any) => ({ label: String(row.status || "Unknown"), v: toNumber(row.count) }))} height={268} format={(v: number) => `${v} leads`} />
          ) : (
            <div className="an-chart-empty">
              <Empty icon="userPlus" title="No lead status data yet" />
            </div>
          )}
        </Card>
        <Card className="an-ind" d={540}>
          <CardHead title="Lead source breakdown" sub="Leads per source" />
          {sourceItems.length ? (
            <DonutLegend items={sourceItems} active={activeSource} onActive={setActiveSource} centerLabel="Leads" centerNote={`${sourceItems.length} source${sourceItems.length === 1 ? "" : "s"}`} format={(v) => num(v)} />
          ) : (
            <div className="an-chart-empty">
              <Empty icon="target" title="No lead source data yet" />
            </div>
          )}
        </Card>
      </div>
    </>
  );

  const pipelineSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="Average probability" value={toNumber(deals.averageProbability)} format={(n) => `${n.toFixed(1)}%`} icon="percent" color="var(--accent)" note="Open deals" d={140} />
        <AnKpi label="Closing this week" value={(deals.closingThisWeek || []).length} format={(n) => num(Math.round(n))} icon="clock" color="var(--amber)" note={`${num(toNumber(deals.closingThisMonth))} closing this month`} d={220} />
        <AnKpi label="Won deals" value={wonCount} format={(n) => num(Math.round(n))} icon="trophy" color="var(--green)" note={rangeLabel} d={300} />
        <AnKpi label="Lost deals" value={lostCount} format={(n) => num(Math.round(n))} icon="close" color="var(--red)" note={rangeLabel} d={380} />
      </div>
      <div className="an-row r2">
        <Card className="an-reps" d={460}>
          <CardHead title="Deals by stage" sub="Number of deals per stage">
            <button type="button" className="link-btn" onClick={() => navigate("/deals?closing=week")}>
              Deals closing this week <Icon name="arrowRight" size={14} />
            </button>
          </CardHead>
          {(deals.byStage || []).length ? (
            <Bars data={(deals.byStage || []).map((row: any) => ({ label: String(row.stage || "Unknown"), v: toNumber(row.count) }))} height={268} format={(v: number) => `${v} deals`} />
          ) : (
            <div className="an-chart-empty">
              <Empty icon="board" title="No deal stage data yet" />
            </div>
          )}
        </Card>
        <TableCard
          title="Stage health"
          sub="Value and average probability"
          d={540}
          columns={[{ label: "Stage" }, { label: "Deals", num: true }, { label: "Value", num: true }, { label: "Avg prob.", num: true }]}
          rows={(deals.byStage || []).map((row: any, i: number) => ({ key: `${row.stage}-${i}`, cells: [row.stage || "—", num(toNumber(row.count)), usd(toNumber(row.value)), percent(row.averageProbability)] }))}
          empty="No deal stage data yet."
        />
      </div>
      <div className="an-row half">
        <TableCard
          title="Stale deals"
          sub="No activity for 7+ days"
          d={620}
          columns={[{ label: "Deal" }, { label: "Account" }, { label: "Value", num: true }]}
          rows={(deals.staleDeals || []).map((item: any, i: number) => ({
            key: String(item.id ?? i),
            cells: [item.name || "Untitled deal", item.account || "—", usd(toNumber(item.value))],
            onClick: item.id ? () => navigate(`/deals?dealId=${encodeURIComponent(item.id)}`) : undefined,
          }))}
          empty="No stale deals right now."
        />
        <TableCard
          title="Lost reason breakdown"
          sub="Why deals were lost"
          d={700}
          columns={[{ label: "Reason" }, { label: "Count", num: true }]}
          rows={(deals.lostReasons || []).map((item: any, i: number) => ({ key: `${item.reason}-${i}`, cells: [item.reason, num(toNumber(item.count))] }))}
          empty="No lost reasons captured yet."
        />
      </div>
    </>
  );

  const revenueSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="Closed won" value={toNumber(revenue.closedWonRevenue)} format={(n) => usd(n)} icon="trophy" color="var(--accent)" note={rangeLabel} d={140} />
        <AnKpi label="Invoiced" value={toNumber(revenue.invoicedRevenue)} format={(n) => usd(n)} icon="receipt" color="var(--blue)" note="Invoices created in range" d={220} />
        <AnKpi label="Paid" value={toNumber(revenue.paidRevenue)} format={(n) => usd(n)} icon="checkCircle" color="var(--green)" note="Successful payments" d={300} />
        <AnKpi label="Outstanding" value={toNumber(revenue.outstandingBalance)} format={(n) => usd(n)} icon="clock" color="var(--amber)" note="Unpaid invoice balance" d={380} />
      </div>
      <div className="an-row r1">{revenueCard}
        <TableCard
          title="Revenue by source"
          sub="Closed won value"
          d={540}
          columns={[{ label: "Source" }, { label: "Revenue", num: true }]}
          rows={(revenue.revenueBySource || []).map((item: any, i: number) => ({ key: `${item.sourceName}-${i}`, cells: [item.sourceName || "Unknown", usd(toNumber(item.revenue))] }))}
          empty="No source revenue yet."
        />
      </div>
      <TableCard
        title="Revenue by rep"
        sub="Closed won value"
        d={620}
        columns={[{ label: "Rep" }, { label: "Revenue", num: true }]}
        rows={(revenue.revenueByRep || []).map((item: any, i: number) => ({ key: `${item.repId ?? item.repName}-${i}`, cells: [item.repName || "Unassigned", usd(toNumber(item.revenue))] }))}
        empty="No rep revenue yet."
      />
    </>
  );

  const subscriptionsSection = (
    <>
      <div className="an-kpis">
        <AnKpi label="Active subscriptions" value={toNumber(subscriptions.activeSubscriptions)} format={(n) => num(Math.round(n))} icon="checkCircle" color="var(--accent)" note={`${num(toNumber(subscriptions.cancelledSubscriptions))} cancelled or expired`} d={140} />
        <AnKpi label="MRR" value={toNumber(subscriptions.mrr)} format={(n) => usd(n)} icon="refresh" color="var(--teal)" note="Active subscriptions" d={220} />
        <AnKpi label="ARR" value={toNumber(subscriptions.arr)} format={(n) => usd(n)} icon="globe" color="var(--blue)" note="Active subscriptions" d={300} />
        <AnKpi label="Past due" value={toNumber(subscriptions.pastDueSubscriptions)} format={(n) => num(Math.round(n))} icon="flag" color="var(--red)" note="Need a payment follow-up" d={380} />
      </div>
      <div className="an-row half">
        <TableCard
          title="MRR / ARR by plan"
          d={460}
          columns={[{ label: "Plan" }, { label: "Subscriptions", num: true }, { label: "MRR", num: true }, { label: "ARR", num: true }]}
          rows={(subscriptions.byPlan || []).map((item: any, i: number) => ({ key: `${item.planName}-${i}`, cells: [item.planName, num(toNumber(item.count)), usd(toNumber(item.mrr)), usd(toNumber(item.arr))] }))}
          empty="No subscription plan data yet."
        />
        <TableCard
          title="Renewals within 30 days"
          d={540}
          columns={[{ label: "Account" }, { label: "Plan" }, { label: "ARR", num: true }, { label: "Renewal" }]}
          rows={(subscriptions.renewalsDue || []).map((item: any, i: number) => ({ key: String(item.id ?? i), cells: [item.account, item.planName, usd(toNumber(item.arr)), dateText(item.renewalDate)] }))}
          empty="No renewals due in the next 30 days."
        />
      </div>
    </>
  );

  const repsSection = (
    <>
      <Card className="an-lb" d={140}>
        <CardHead title="Rep leaderboard" sub={`Click a rep to filter every section, ${rangeLabel}`}>
          {rep !== "all" ? (
            <button type="button" className="link-btn" onClick={() => setRep("all")}>
              <Icon name="close" size={15} /> Clear rep filter
            </button>
          ) : null}
        </CardHead>
        <Leaderboard
          rows={reps.map((item) => ({
            id: String(item.id),
            name: String(item.name || "Unknown"),
            sub: `${num(toNumber(item.overdueTasks))} overdue task${toNumber(item.overdueTasks) === 1 ? "" : "s"}`,
            value: toNumber(item.revenueClosed),
            rate: toNumber(item.winRate),
            cells: [num(toNumber(item.leadsAssigned)), num(toNumber(item.qualifiedLeads)), num(toNumber(item.dealsWon)), num(toNumber(item.dealsLost)), num(toNumber(item.overdueTasks))],
          }))}
          valueLabel="Revenue"
          extra={[{ label: "Leads" }, { label: "Qualified", hide: true }, { label: "Won" }, { label: "Lost", hide: true }, { label: "Overdue", hide: true }]}
          onRow={(row) => setRep(row.id)}
        />
      </Card>
      <TableCard
        title="Sales activities by rep"
        sub={rangeLabel}
        d={220}
        columns={[{ label: "Rep" }, { label: "Calls", num: true }, { label: "Emails", num: true }, { label: "Meetings", num: true }, { label: "Tasks completed", num: true }]}
        rows={reps.map((item, i) => ({ key: String(item.id ?? i), cells: [item.name, num(toNumber(item.calls)), num(toNumber(item.emails)), num(toNumber(item.meetings)), num(toNumber(item.tasksCompleted))] }))}
        empty="No activity data yet."
      />
    </>
  );

  const sourcesSection = (
    <TableCard
      title="Lead source performance"
      sub={`Leads, qualification and won revenue per source, ${rangeLabel}`}
      d={140}
      columns={[{ label: "Source" }, { label: "Leads", num: true }, { label: "Qualified", num: true }, { label: "Conversion", num: true }, { label: "Revenue", num: true }, { label: "Insight" }]}
      rows={sources.map((item, i) => ({
        key: `${item.sourceId || "unknown"}-${i}`,
        cells: [
          item.sourceName,
          num(toNumber(item.leads)),
          num(toNumber(item.qualified)),
          percent(item.conversionRate),
          usd(toNumber(item.revenue)),
          item.lowConversion ? <Chip key="low" tone="amber" className="sm">Low conversion</Chip> : <Chip key="ok" tone="green" className="sm">Healthy</Chip>,
        ],
        onClick: item.sourceId ? () => setSource(String(item.sourceId)) : undefined,
      }))}
      empty="No source performance data yet."
    />
  );

  const bodies: Record<Section, JSX.Element> = {
    overview: overviewSection,
    leads: leadsSection,
    pipeline: pipelineSection,
    revenue: revenueSection,
    subscriptions: subscriptionsSection,
    reps: repsSection,
    sources: sourcesSection,
    forecast: forecastSection,
  };

  return (
    <div className="pl-tpl">
      <div className="analytics">
        <PageHead
          title={forecastOnly ? "Sales Forecast" : "Analytics"}
          eyebrow={forecastOnly ? "Forecast" : "Insights"}
          sub={forecastOnly
            ? "Weighted pipeline, expected revenue, and deals approaching their close date."
            : "Lead volume, pipeline health, revenue, subscriptions, rep performance and forecast."}
        >
          <Segmented items={RANGES} value={range} onChange={setRange} label="Date range" />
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
          <button type="button" className="icon-btn" onClick={() => { void analytics.refetch(); if (!forecastOnly) void history.refetch(); }} aria-label="Refresh" data-tip="Refresh">
            <Icon name="refresh" size={18} className={analytics.isFetching ? "spin" : ""} />
          </button>
          <button type="button" className="btn outline" onClick={exportReport} disabled={!data}>
            <Icon name="download" size={17} /> Export report
          </button>
        </PageHead>

        <Popover open={filtersOpen} onClose={closeFilters} anchor={filtersAnchor} align="end" className="an-filter-pop" width={360}>
          <div className="form">
            {!forecastOnly ? (
              <div className="field-row">
                <Field label="Rep">
                  <select className="input" value={rep} onChange={(event) => setRep(event.target.value)} aria-label="Rep">
                    <option value="all">All reps</option>
                    {repOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </Field>
                <Field label="Source">
                  <select className="input" value={source} onChange={(event) => setSource(event.target.value)} aria-label="Source">
                    <option value="all">All sources</option>
                    {sourceOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </Field>
              </div>
            ) : null}
            <div className="field-row">
              <Field label="Stage">
                <select className="input" value={stage} onChange={(event) => setStage(event.target.value)} aria-label="Stage">
                  <option value="all">All stages</option>
                  {stageOptions.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </Field>
              {!forecastOnly ? (
                <Field label="Plan">
                  <select className="input" value={plan} onChange={(event) => setPlan(event.target.value)} aria-label="Plan">
                    <option value="all">All plans</option>
                    {planOptions.map((item) => <option key={item} value={item}>{item}</option>)}
                  </select>
                </Field>
              ) : null}
            </div>
            {!forecastOnly ? (
              <Field label="Account status">
                <select className="input" value={accountStatus} onChange={(event) => setAccountStatus(event.target.value)} aria-label="Account status">
                  <option value="all">All accounts</option>
                  {ACCOUNT_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </Field>
            ) : null}
            <div className="an-filter-foot">
              <button type="button" className="btn ghost sm" onClick={() => { setRep("all"); setSource("all"); setStage("all"); setPlan("all"); setAccountStatus("all"); }}>
                Reset
              </button>
              <button type="button" className="btn accent sm" onClick={closeFilters}>
                Done
              </button>
            </div>
          </div>
        </Popover>

        {!forecastOnly ? (
          <div className="toolbar an-tabs rv" style={{ "--i": 0 }}>
            <Segmented items={SECTIONS} value={section} onChange={(value: Section) => setSection(value)} label="Analytics section" />
          </div>
        ) : null}

        {analytics.isLoading ? (
          <StateCard title="Loading sales analytics…" />
        ) : analytics.isError ? (
          <StateCard
            alert
            icon="info"
            title="Unable to load analytics"
            body="Please refresh or check API access."
            action={<button type="button" className="btn accent sm" onClick={() => void analytics.refetch()}>Retry</button>}
          />
        ) : (
          <div className={cx("an-body", updating && "updating")} aria-busy={updating}>
            {updating ? <AnNote icon="refresh">Updating for the new range and filters…</AnNote> : null}
            {bodies[forecastOnly ? "forecast" : section]}
          </div>
        )}
      </div>
    </div>
  );
}
