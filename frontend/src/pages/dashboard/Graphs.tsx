// Ported from the Planora template (pages/dashboard/Graphs.jsx). Same markup and
// classes; seed data is replaced by CRM series passed in as props.
import { useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import { Card, CardHead, CountUp, Delta, Menu, Segmented } from "@/components/planora/tpl/ui";
import { AreaChart, DivergingBars, Donut, Gauge, MultiRing } from "@/components/planora/tpl/Charts";
import { compact, cx, num, sum } from "@/components/planora/tpl/format";
import { downloadCsv } from "@/components/planora/tpl/files";
import { formatWorkspaceMoney } from "@/lib/workspace-currency";

const RANGES = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

/* ============================================================
   Revenue overview — the wave chart
   ============================================================ */
export function RevenueCard({ d, series: all, deltas }: any) {
  const [range, setRange] = useState("year");
  const data = all[range];
  const series = [{ name: "Revenue", values: data.revenue, color: "var(--accent)", fill: true }];
  const total = sum(data.revenue);
  return (
    <Card className="rev-card" d={d}>
      <CardHead title="Revenue overview" sub="Payments collected on invoices">
        <Segmented size="sm" items={RANGES} value={range} onChange={setRange} label="Range" />
      </CardHead>
      <div className="rev-sum rv" style={{ "--i": 1 }}>
        <div>
          <strong>
            <CountUp value={total} format={(n: number) => formatWorkspaceMoney(Math.round(n))} duration={1100} />
          </strong>
          <span>
            {deltas[range] != null ? (
              <>
                <Delta value={deltas[range]} /> vs previous {range}
              </>
            ) : (
              `No collections in the previous ${range}`
            )}
          </span>
        </div>
        <div className="legend">
          <span>
            <i className="sw" style={{ background: "var(--accent)" }} /> Revenue
          </span>
        </div>
      </div>
      <div className="rv" style={{ "--i": 2 }}>
        <AreaChart key={range} labels={data.labels} series={series} height={238} format={(v: number) => compact(v)} tickFormat={(v: number) => compact(v)} every={range === "month" ? 5 : 1} zero />
      </div>
    </Card>
  );
}

/* ============================================================
   Lead sources — donut
   ============================================================ */
const SRC_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];

export function LeadSourcesCard({ d, sources, onGo, toast }: any) {
  const [active, setActive] = useState<number | null>(null);
  const total = sum(sources.map((s: any) => s.v));
  const cur = active != null ? sources[active] : null;
  return (
    <Card className="src-card" d={d}>
      <CardHead title="Lead sources" sub="Where your recent leads came from">
        <Menu
          items={[
            { label: "View leads", icon: "users", run: () => onGo("/leads") },
            { label: "Manage sources", icon: "sliders", run: () => onGo("/leads/sources") },
            {
              label: "Export CSV",
              icon: "download",
              run: () => {
                downloadCsv("zodo-lead-sources", sources, [
                  { label: "Source", get: (s: any) => s.name },
                  { label: "Leads", get: (s: any) => s.v },
                  { label: "Share %", get: (s: any) => ((s.v / (total || 1)) * 100).toFixed(1) },
                ]);
                toast({ title: "Lead sources exported" });
              },
            },
          ]}
        />
      </CardHead>
      <div className="src-body">
        <Donut data={sources} colors={SRC_COLORS} size={196} stroke={24} active={active} onActive={setActive}>
          <span key={cur?.name ?? "all"} className="donut-txt">
            <small>{cur ? cur.name : "Total leads"}</small>
            <strong>{cur ? num(cur.v) : <CountUp value={total} delay={300} />}</strong>
            <em>{cur ? `${((cur.v / total) * 100).toFixed(1)}%` : "recent leads"}</em>
          </span>
        </Donut>
        {sources.length ? (
          <ul className="src-legend">
            {sources.map((s: any, i: number) => (
              <li key={s.name} className={cx(active === i && "on", active != null && active !== i && "dim")} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} style={{ "--i": i }}>
                <i className="sw" style={{ background: SRC_COLORS[i % SRC_COLORS.length] }} />
                <span>{s.name}</span>
                <b>{Math.round((s.v / total) * 100)}%</b>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="src-legend">
            <li>
              <span>No lead sources yet.</span>
            </li>
          </ul>
        )}
      </div>
    </Card>
  );
}

/* ============================================================
   Won vs lost — diverging (up and down) bars
   ============================================================ */
export function WinLossCard({ d, data }: any) {
  const won = sum(data.map((m: any) => m.won));
  const lost = sum(data.map((m: any) => m.lost));
  const fmt = (v: number) => compact(v);
  return (
    <Card className="wl-card" d={d}>
      <CardHead title="Won vs lost" sub="Deal value per month — up is won, down is lost">
        <div className="legend">
          <span>
            <i className="sw" style={{ background: "var(--accent)" }} /> Won
          </span>
          <span>
            <i className="sw" style={{ background: "var(--red)" }} /> Lost
          </span>
        </div>
      </CardHead>
      <div className="rv" style={{ "--i": 1 }}>
        <DivergingBars data={data} height={210} format={fmt} />
      </div>
      <div className="wl-sum rv" style={{ "--i": 2 }}>
        <div>
          <small>Won</small>
          <strong className="up">
            <CountUp value={won} format={fmt} />
          </strong>
        </div>
        <div>
          <small>Lost</small>
          <strong className="down">
            <CountUp value={lost} format={fmt} />
          </strong>
        </div>
        <div>
          <small>Net</small>
          <strong>
            <CountUp value={won - lost} format={fmt} />
          </strong>
        </div>
        <div>
          <small>Win rate</small>
          <strong>{won + lost ? <CountUp value={(won / (won + lost)) * 100} format={(n: number) => `${n.toFixed(1)}%`} /> : "—"}</strong>
        </div>
      </div>
    </Card>
  );
}

/* ============================================================
   Team activity — concentric rings, this month against last month
   ============================================================ */
export function TargetsCard({ d, goals }: any) {
  const [active, setActive] = useState<number | null>(null);
  const ratio = (g: any) => Math.round((g.value / Math.max(g.goal, 1)) * 100);
  const avg = goals.length ? Math.round(sum(goals.map(ratio)) / goals.length) : 0;
  return (
    <Card className="tg-card" d={d}>
      <CardHead title="Team targets" sub="This month against last month" />
      <div className="tg-body">
        <div className="tg-rings rv" style={{ "--i": 1 }}>
          <MultiRing items={goals.map((g: any) => ({ ...g, goal: Math.max(g.goal, 1) }))} size={178} stroke={15} gap={6} active={active} onActive={setActive} />
          <span className="tg-center">
            <strong>
              <CountUp value={active != null ? ratio(goals[active]) : avg} format={(n: number) => `${Math.round(n)}%`} duration={600} />
            </strong>
            <small>{active != null ? goals[active].label : "of last month"}</small>
          </span>
        </div>
        <ul className="tg-list">
          {goals.map((g: any, i: number) => (
            <li key={g.id} className={cx(active === i && "on", active != null && active !== i && "dim")} onMouseEnter={() => setActive(i)} onMouseLeave={() => setActive(null)} style={{ "--i": i }}>
              <i className="sw" style={{ background: g.color }} />
              <span>
                <small>{g.label}</small>
                <strong>
                  <CountUp value={g.value} delay={400 + i * 100} /> <em>/ {g.goal} last month</em>
                </strong>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

/* ============================================================
   Win rate — gauge (the template's satisfaction card)
   ============================================================ */
export function WinRateCard({ d, won, lost, open }: any) {
  const closed = won + lost;
  const rate = closed ? (won / closed) * 100 : 0;
  const all = won + lost + open || 1;
  const split = [
    { label: "Won", v: Math.round((won / all) * 100), color: "var(--green)" },
    { label: "Open", v: Math.round((open / all) * 100), color: "var(--amber)" },
    { label: "Lost", v: Math.round((lost / all) * 100), color: "var(--red)" },
  ];
  return (
    <Card className="cs-card" d={d}>
      <CardHead title="Win rate" sub={`${num(closed)} closed deal${closed === 1 ? "" : "s"}`}>
        <span className="chip green">
          <Icon name="trophy" size={14} /> {num(won)} won
        </span>
      </CardHead>
      <div className="rv" style={{ "--i": 1 }}>
        <Gauge value={rate / 100} size={210} stroke={16}>
          <strong className="cs-score">
            <CountUp value={rate} format={(n: number) => n.toFixed(1)} duration={1800} delay={400} />
            <em>%</em>
          </strong>
        </Gauge>
      </div>
      <div className="cs-split rv" style={{ "--i": 2 }}>
        {split.map((s) => (
          <i key={s.label} style={{ flex: s.v, background: s.color }} data-tip={`${s.label} ${s.v}%`} />
        ))}
      </div>
      <ul className="cs-legend rv" style={{ "--i": 3 }}>
        {split.map((s) => (
          <li key={s.label}>
            <i className="sw" style={{ background: s.color }} />
            {s.label}
            <b>{s.v}%</b>
          </li>
        ))}
      </ul>
    </Card>
  );
}
