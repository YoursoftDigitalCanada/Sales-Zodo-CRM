// Ported from the Planora template (pages/Analytics.jsx) and shared with the
// Analytics page (../analytics/parts). Serves /reports, /reports/sales,
// /reports/revenue and /reports/custom with real report data.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { toast } from "sonner";
import Icon from "@/components/planora/tpl/Icon";
import {
  Avatar,
  Card,
  CardHead,
  CountUp,
  Empty,
  Field,
  PageHead,
  Progress,
  Segmented,
  Select,
} from "@/components/planora/tpl/ui";
import { AreaChart, Bars } from "@/components/planora/tpl/Charts";
import { compact, cx, hueOf, num } from "@/components/planora/tpl/format";
import {
  getSalesSummary,
  getSalesRepPerformance,
  getRevenueOverTime,
  getSalesReps,
  exportReportCsv,
  type SalesSummary,
  type SalesRepPerformance,
  type RevenueDataPoint,
  type SalesRep,
} from "@/features/reports/services/reports-service";
import { useHasPermission } from "@/hooks/usePermissionAccess";
import {
  AnKpi,
  AnNote,
  DonutLegend,
  StateCard,
  toNumber,
  uniqueLabels,
} from "../analytics/parts";
import "../analytics/analytics-page.css";
import { formatWorkspaceMoney } from "@/lib/workspace-currency";

type DatePreset = "7d" | "30d" | "90d" | "1y" | "all" | "custom";

const PRESETS: Array<{ value: DatePreset; label: string }> = [
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "90d", label: "90D" },
  { value: "1y", label: "1Y" },
  { value: "all", label: "All" },
  { value: "custom", label: "Custom" },
];
const PRESET_TEXT: Record<DatePreset, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
  "1y": "Last year",
  all: "All time",
  custom: "Custom range",
};

function getDateRange(preset: DatePreset): {
  dateFrom?: string;
  dateTo?: string;
} {
  if (preset === "all" || preset === "custom") return {};
  const now = new Date();
  const from = new Date();
  if (preset === "7d") from.setDate(now.getDate() - 7);
  else if (preset === "30d") from.setDate(now.getDate() - 30);
  else if (preset === "90d") from.setDate(now.getDate() - 90);
  else if (preset === "1y") from.setFullYear(now.getFullYear() - 1);
  return {
    dateFrom: from.toISOString().split("T")[0],
    dateTo: now.toISOString().split("T")[0],
  };
}

// compact() already adds the workspace currency symbol.
const k$ = (v: number) => compact(toNumber(v));
const usd0 = (v: number) => formatWorkspaceMoney(Math.round(toNumber(v)));

const COLUMNS: Array<{
  key: keyof SalesRepPerformance;
  label: string;
  num?: boolean;
}> = [
  { key: "name", label: "Rep" },
  { key: "totalProjects", label: "Total", num: true },
  { key: "wonProjects", label: "Won", num: true },
  { key: "lostProjects", label: "Lost", num: true },
  { key: "openProjects", label: "Open", num: true },
  { key: "winRate", label: "Win rate" },
  { key: "revenue", label: "Revenue", num: true },
  { key: "avgDealSize", label: "Avg size", num: true },
  { key: "pipeline", label: "Pipeline", num: true },
];

export default function ReportsPage() {
  const location = useLocation();
  const canExport = useHasPermission("reports.export");
  const isRevenueReport = location.pathname.includes("/reports/revenue");
  const isCustomReport = location.pathname.includes("/reports/custom");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [selectedRep, setSelectedRep] = useState("");
  const [granularity, setGranularity] = useState<"week" | "month">("month");
  const [sortField, setSortField] =
    useState<keyof SalesRepPerformance>("revenue");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [activeStage, setActiveStage] = useState<number | null>(null);

  const [summary, setSummary] = useState<SalesSummary | null>(null);
  const [repPerf, setRepPerf] = useState<SalesRepPerformance[]>([]);
  const [revOverTime, setRevOverTime] = useState<RevenueDataPoint[]>([]);
  const [salesReps, setSalesReps] = useState<SalesRep[]>([]);
  const [exporting, setExporting] = useState(false);

  // A reversed custom range is not sent to the API; the form shows an error instead.
  const rangeInvalid =
    datePreset === "custom" && Boolean(customFrom && customTo && customFrom > customTo);

  const filters = useMemo(() => {
    const range =
      datePreset === "custom"
        ? { dateFrom: customFrom || undefined, dateTo: customTo || undefined }
        : getDateRange(datePreset);
    return { ...range, salesRepId: selectedRep || undefined, granularity };
  }, [datePreset, customFrom, customTo, selectedRep, granularity]);

  const loadData = useCallback(async () => {
    if (rangeInvalid) return;
    setLoading(true);
    setLoadError(false);
    try {
      const [s, r, rot, reps] = await Promise.all([
        getSalesSummary(filters),
        getSalesRepPerformance(filters),
        getRevenueOverTime(filters),
        getSalesReps(),
      ]);
      setSummary(s);
      setRepPerf(r);
      setRevOverTime(rot);
      setSalesReps(reps);
    } catch (err) {
      console.error("Failed to load reports:", err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [filters, rangeInvalid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  /* the top bar's "Refresh" action */
  useEffect(() => {
    const refresh = () => void loadData();
    window.addEventListener("zodo:reports-refresh", refresh);
    return () => window.removeEventListener("zodo:reports-refresh", refresh);
  }, [loadData]);

  const sortedReps = useMemo(() => {
    return [...repPerf].sort((a, b) => {
      const aVal = a[sortField] ?? 0;
      const bVal = b[sortField] ?? 0;
      if (typeof aVal === "string" && typeof bVal === "string")
        return sortDir === "asc"
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      return sortDir === "asc"
        ? (aVal as number) - (bVal as number)
        : (bVal as number) - (aVal as number);
    });
  }, [repPerf, sortField, sortDir]);

  const handleSort = (field: keyof SalesRepPerformance) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const handleExport = async () => {
    if (!canExport) return;
    if (rangeInvalid) {
      toast.error("Fix the date range before exporting.");
      return;
    }
    setExporting(true);
    try {
      await exportReportCsv(filters, isRevenueReport ? "revenue" : "sales");
      toast.success("Report exported");
    } catch (err) {
      console.error("Export failed:", err);
      toast.error("Report export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  /* ---------- derived ---------- */
  const totalRevenueFromSeries = revOverTime.reduce(
    (sum, point) => sum + toNumber(point.revenue),
    0,
  );
  const totalCompletedFromSeries = revOverTime.reduce(
    (sum, point) => sum + toNumber(point.count),
    0,
  );
  const topRevenueRep =
    [...repPerf].sort((left, right) => right.revenue - left.revenue)[0] || null;
  const pipelineBreakdown = summary
    ? [
        { name: "Open", v: summary.openProjects },
        { name: "Won", v: summary.completedProjects },
        { name: "Lost", v: summary.cancelledProjects },
        {
          name: "Other",
          v: Math.max(
            0,
            summary.totalProjects -
              summary.openProjects -
              summary.completedProjects -
              summary.cancelledProjects,
          ),
        },
      ].filter((item) => item.v > 0)
    : [];
  const repPipelineValue = repPerf.reduce(
    (sum, rep) => sum + toNumber(rep.pipeline),
    0,
  );
  const revValues = revOverTime.map((point) => toNumber(point.revenue));
  const hasRevenue = revValues.some((v) => v > 0);
  const bestPoint = revOverTime.length
    ? revOverTime.reduce((best, point) =>
        toNumber(point.revenue) > toNumber(best.revenue) ? point : best,
      )
    : null;
  const repChartRows = repPerf.slice(0, 8);
  const repLabels = uniqueLabels(repChartRows.map((rep) => rep.name));
  const repBars = repChartRows.map((rep, i) => ({
    label: repLabels[i],
    v: isRevenueReport ? toNumber(rep.revenue) : toNumber(rep.winRate),
  }));
  const topBar = repBars.reduce(
    (best, row, i) => (row.v > (repBars[best]?.v ?? -1) ? i : best),
    0,
  );

  const kpis = summary
    ? isRevenueReport
      ? [
          {
            label: "Total revenue",
            value: totalRevenueFromSeries,
            format: k$,
            icon: "dollar",
            color: "var(--green)",
            note: `${revOverTime.length} period${revOverTime.length === 1 ? "" : "s"}`,
          },
          {
            label: "Won deals",
            value: totalCompletedFromSeries,
            format: (n: number) => num(Math.round(n)),
            icon: "target",
            color: "var(--accent)",
            note: `${repPerf.filter((rep) => rep.revenue > 0).length} active reps`,
          },
          {
            label: "Avg deal size",
            value:
              totalCompletedFromSeries > 0
                ? totalRevenueFromSeries / totalCompletedFromSeries
                : 0,
            format: k$,
            icon: "chart",
            color: "var(--amber)",
            note: `${summary.openProjects} open deals`,
          },
          {
            label: "Top revenue rep",
            value: topRevenueRep ? topRevenueRep.revenue : 0,
            format: k$,
            icon: "users",
            color: "var(--blue)",
            note: topRevenueRep?.name || "No revenue yet",
          },
        ]
      : [
          {
            label: "Total deals",
            value: summary.totalProjects,
            format: (n: number) => num(Math.round(n)),
            icon: "chart",
            color: "var(--accent)",
            note: `${summary.openProjects} open`,
          },
          {
            label: "Revenue generated",
            value: summary.totalRevenue,
            format: k$,
            icon: "dollar",
            color: "var(--green)",
            note: `${summary.completedProjects} won`,
          },
          {
            label: "Win rate",
            value: summary.winRate,
            format: (n: number) => `${Math.round(n)}%`,
            icon: "target",
            color: "var(--amber)",
            note: `${summary.cancelledProjects} lost`,
          },
          {
            label: "Avg deal cycle",
            value: summary.avgDealCycle,
            format: (n: number) => `${Math.round(n)} days`,
            icon: "clock",
            color: "var(--blue)",
            note: `${usd0(summary.avgDealSize)} avg size`,
          },
        ]
    : [];

  const title = isRevenueReport
    ? "Revenue Report"
    : isCustomReport
      ? "Custom Sales Report"
      : "Sales Performance";
  // There is no report builder yet: describe what the page really offers.
  const sub = isRevenueReport
    ? "Revenue trends across won deals and top-producing reps"
    : isCustomReport
      ? "Sales performance filtered by your own date range, sales rep and week or month periods"
      : "Real-time insights across your pipeline";
  const repOptions = [
    { value: "", label: "All sales reps" },
    ...salesReps.map((rep) => ({ value: rep.id, label: rep.name })),
  ];

  return (
    <div className="pl-tpl">
      <div className="analytics">
        <PageHead title={title} eyebrow="Reports" sub={sub}>
          <Segmented
            items={PRESETS}
            value={datePreset}
            onChange={setDatePreset}
            label="Date range"
          />
          <Select
            value={selectedRep}
            options={repOptions}
            onChange={setSelectedRep}
            icon="users"
            label="Sales rep"
            align="end"
          />
          <button
            type="button"
            className="icon-btn"
            onClick={() => void loadData()}
            disabled={loading}
            aria-label="Refresh"
            data-tip="Refresh"
          >
            <Icon name="refresh" size={18} className={loading ? "spin" : ""} />
          </button>
          {canExport ? (
            <button
              type="button"
              className="btn outline"
              onClick={handleExport}
              disabled={exporting}
            >
              <Icon
                name={exporting ? "refresh" : "download"}
                size={17}
                className={exporting ? "spin" : ""}
              />{" "}
              Export CSV
            </button>
          ) : null}
        </PageHead>

        {datePreset === "custom" ? (
          <Card className="an-range-card" d={60}>
            <div className="an-range form">
              <Field label="From">
                <input
                  type="date"
                  className="input"
                  value={customFrom}
                  max={customTo || undefined}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="From date"
                  aria-invalid={rangeInvalid || undefined}
                  aria-describedby={rangeInvalid ? "report-range-error" : undefined}
                />
              </Field>
              <Field label="To">
                <input
                  type="date"
                  className="input"
                  value={customTo}
                  min={customFrom || undefined}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="To date"
                  aria-invalid={rangeInvalid || undefined}
                  aria-describedby={rangeInvalid ? "report-range-error" : undefined}
                />
              </Field>
            </div>
            {rangeInvalid ? (
              <p id="report-range-error" className="an-range-error" role="alert">
                “From” must be on or before “To”. The report was not updated.
              </p>
            ) : null}
          </Card>
        ) : null}

        {loading && !summary ? (
          <StateCard icon="chart" title="Loading report…" />
        ) : loadError && !summary ? (
          <StateCard
            alert
            icon="info"
            title="Reports could not be loaded."
            body="Check your connection and try again."
            action={
              <button
                type="button"
                className="btn accent sm"
                onClick={() => void loadData()}
              >
                Retry
              </button>
            }
          />
        ) : summary ? (
          <div className={cx("an-body", loading && "updating")} aria-busy={loading}>
            {loading ? (
              <AnNote icon="refresh">Updating report for the new filters…</AnNote>
            ) : loadError ? (
              <AnNote tone="warn" icon="info">
                The latest refresh failed, so the figures below are from the previous load and may not match the selected filters.{" "}
                <button type="button" className="link-btn" onClick={() => void loadData()}>
                  Retry
                </button>
              </AnNote>
            ) : null}
            <div className="an-kpis">
              {kpis.map((kpi, i) => (
                <AnKpi
                  key={kpi.label}
                  label={kpi.label}
                  value={kpi.value}
                  format={kpi.format}
                  icon={kpi.icon}
                  color={kpi.color}
                  note={kpi.note}
                  d={80 + i * 60}
                />
              ))}
            </div>

            <div className="an-row r1">
              <Card className="an-rev" d={320}>
                <CardHead
                  title="Revenue over time"
                  sub={`${isRevenueReport ? "Recognized revenue from won deals" : "Won deal revenue"} · ${PRESET_TEXT[datePreset]}`}
                >
                  <Segmented
                    size="sm"
                    items={[
                      { value: "week", label: "Week" },
                      { value: "month", label: "Month" },
                    ]}
                    value={granularity}
                    onChange={setGranularity}
                    label="Granularity"
                  />
                </CardHead>
                {hasRevenue ? (
                  <>
                    <div className="an-rev-sum rv" style={{ "--i": 1 }}>
                      <div>
                        <small>Total</small>
                        <strong>
                          <CountUp
                            value={totalRevenueFromSeries}
                            format={k$}
                            duration={900}
                          />
                        </strong>
                      </div>
                      <div>
                        <small>Deals won</small>
                        <strong>{num(totalCompletedFromSeries)}</strong>
                      </div>
                      <div>
                        <small>Best period</small>
                        <strong>{bestPoint?.period ?? "—"}</strong>
                      </div>
                      <div>
                        <small>Average</small>
                        <strong>
                          {k$(
                            totalRevenueFromSeries /
                              Math.max(1, revOverTime.length),
                          )}
                        </strong>
                      </div>
                    </div>
                    <div className="rv" style={{ "--i": 2 }}>
                      {revOverTime.length > 1 ? (
                        <AreaChart
                          labels={revOverTime.map((point) => point.period)}
                          series={[
                            {
                              name: "Revenue",
                              values: revValues,
                              color: "var(--accent)",
                              fill: true,
                            },
                          ]}
                          height={260}
                          format={k$}
                        />
                      ) : (
                        <Bars
                          data={revOverTime.map((point) => ({
                            label: point.period,
                            v: toNumber(point.revenue),
                          }))}
                          height={260}
                          format={k$}
                        />
                      )}
                    </div>
                  </>
                ) : (
                  <div className="an-chart-empty">
                    <Empty
                      icon="chart"
                      title="No revenue data for this period"
                      body="Won deals with a value appear here by period."
                    />
                  </div>
                )}
              </Card>

              <Card className="an-ind" d={400}>
                <CardHead
                  title="Sales pipeline overview"
                  sub="Deals in the selected scope"
                >
                  <Link to="/leads/pipeline" className="link-btn">
                    View pipeline <Icon name="arrowRight" size={14} />
                  </Link>
                </CardHead>
                {pipelineBreakdown.length ? (
                  <DonutLegend
                    items={pipelineBreakdown}
                    active={activeStage}
                    onActive={setActiveStage}
                    centerLabel="Deals"
                    centerNote={`Count · ${k$(repPipelineValue)} open pipeline value`}
                    format={(v) => num(v)}
                  />
                ) : (
                  <div className="an-chart-empty">
                    <Empty icon="board" title="No deals in this period" />
                  </div>
                )}
              </Card>
            </div>

            <Card d={480}>
              <CardHead
                title={
                  isRevenueReport
                    ? "Revenue by sales rep"
                    : "Win rate by sales rep"
                }
                sub={
                  isRevenueReport
                    ? "Top-producing reps ranked by closed revenue"
                    : "Percentage of closed deals won per rep"
                }
              />
              {repBars.length ? (
                <div className="rv" style={{ "--i": 1 }}>
                  <Bars
                    data={repBars}
                    height={268}
                    highlight={topBar}
                    format={
                      isRevenueReport ? k$ : (v: number) => `${Math.round(v)}%`
                    }
                  />
                </div>
              ) : (
                <div className="an-chart-empty">
                  <Empty icon="users" title="No rep data available" />
                </div>
              )}
            </Card>

            <Card className="an-table-card" d={540}>
              <CardHead
                title={
                  isRevenueReport
                    ? "Revenue by sales rep"
                    : "Sales rep performance"
                }
                sub={`${repPerf.length} reps · sorted by ${COLUMNS.find((c) => c.key === sortField)?.label.toLowerCase() ?? sortField}`}
              />
              {sortedReps.length ? (
                <div className="table-wrap">
                  <table className="table an-table">
                    <thead>
                      <tr>
                        {COLUMNS.map((col) => (
                          <th
                            key={col.key}
                            className={cx(col.num && "num")}
                            aria-sort={
                              sortField === col.key
                                ? sortDir === "asc"
                                  ? "ascending"
                                  : "descending"
                                : undefined
                            }
                          >
                            <button
                              type="button"
                              className={cx(
                                "th-sort",
                                sortField === col.key && "on",
                              )}
                              onClick={() => handleSort(col.key)}
                            >
                              {col.label}
                              {sortField === col.key ? (
                                <Icon
                                  name={
                                    sortDir === "asc" ? "chevUp" : "chevDown"
                                  }
                                  size={13}
                                  stroke={2.4}
                                />
                              ) : null}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sortedReps.map((rep, i) => (
                        <tr key={rep.salesRepId} style={{ "--i": i }}>
                          <td>
                            <div className="person">
                              <Avatar
                                name={rep.name}
                                hue={hueOf(rep.name)}
                                size={30}
                              />
                              <strong>{rep.name}</strong>
                            </div>
                          </td>
                          <td className="num">{num(rep.totalProjects)}</td>
                          <td className="num">{num(rep.wonProjects)}</td>
                          <td className="num">{num(rep.lostProjects)}</td>
                          <td className="num">{num(rep.openProjects)}</td>
                          <td>
                            <span className="lb-att">
                              <Progress
                                value={Math.min(toNumber(rep.winRate), 100)}
                                thin
                              />
                              <b>{Math.round(toNumber(rep.winRate))}%</b>
                            </span>
                          </td>
                          <td className="num">{k$(rep.revenue)}</td>
                          <td className="num">{k$(rep.avgDealSize)}</td>
                          <td className="num">{k$(rep.pipeline)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  icon="users"
                  title="Nothing to show"
                  body="No sales rep data found for the selected filters."
                />
              )}
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  );
}
