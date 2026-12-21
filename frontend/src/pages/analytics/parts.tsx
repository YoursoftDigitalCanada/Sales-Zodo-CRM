// Parts shared by the Analytics, Forecast and Reports pages. Markup and class
// names follow the Planora template's Analytics page (pages/Analytics.jsx and
// pages/analytics/Parts.jsx); the numbers always come from the CRM.
/* eslint-disable react-refresh/only-export-components */
import type { KeyboardEvent, ReactNode } from "react";
import Icon from "@/components/planora/tpl/Icon";
import { Donut } from "@/components/planora/tpl/Charts";
import { Avatar, Card, CardHead, CountUp, Empty, Progress, Ring } from "@/components/planora/tpl/ui";
import { compact, cx, hueOf } from "@/components/planora/tpl/format";
import { formatWorkspaceMoney } from "@/lib/workspace-currency";

export const SERIES_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];

/** Template colours first; past six slices, distinct hues so no two slices share a colour. */
export const seriesColor = (i: number) =>
  i < SERIES_COLORS.length ? SERIES_COLORS[i] : `hsl(${(i * 137.5 + 20) % 360} 62% 58%)`;

/** Enter or Space runs a clickable table row's action (rows are focusable). */
const rowKeys = (run?: () => void) =>
  run
    ? {
        tabIndex: 0,
        onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            run();
          }
        },
      }
    : {};

export const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Short money label used on chart axes and summaries ($12.4k). */
export const money = (value: unknown) => compact(toNumber(value));

export const percent = (value: unknown, dp = 1) =>
  `${toNumber(value).toLocaleString("en-US", { maximumFractionDigits: dp })}%`;

/** Chart labels must be unique (they are React keys): first names, with a last initial when two clash. */
export function uniqueLabels(names: string[]) {
  const first = names.map((name) => String(name || "Unknown").trim().split(/\s+/)[0] || "Unknown");
  return names.map((name, index) => {
    const label = first[index];
    if (first.filter((item) => item === label).length < 2) return label;
    const last = String(name || "").trim().split(/\s+/).slice(1).join(" ");
    const withInitial = last ? `${label} ${last[0]}.` : label;
    const sameSoFar = names.slice(0, index).filter((_, i) => first[i] === label).length;
    return sameSoFar ? `${withInitial} ${sameSoFar + 1}` : withInitial;
  });
}

/** One KPI tile (template `.an-kpi`). Graphs are drawn only from a real series. */
export function AnKpi({
  label,
  value,
  format,
  icon,
  color,
  note,
  d = 0,
  spark,
}: {
  label: string;
  value: number;
  format: (n: number) => string;
  icon: string;
  color: string;
  note?: ReactNode;
  d?: number;
  spark?: ReactNode;
}) {
  return (
    <Card className="an-kpi" d={d} style={{ "--kc": color }}>
      <div className="an-kpi-top rv" style={{ "--i": 0 }}>
        <span className="an-kpi-ic">
          <Icon name={icon} size={17} stroke={2} />
        </span>
        <span>{label}</span>
      </div>
      <strong className="an-kpi-val rv" style={{ "--i": 1 }}>
        <CountUp value={toNumber(value)} format={format} duration={1200} />
      </strong>
      {spark ? <div className="an-kpi-spark">{spark}</div> : null}
      {note ? (
        <small className="rv" style={{ "--i": 2 }}>
          {note}
        </small>
      ) : null}
    </Card>
  );
}

/** A card holding a plain template table. */
export function TableCard({
  title,
  sub,
  head,
  columns,
  rows,
  empty,
  d = 0,
  className,
}: {
  title: string;
  sub?: string;
  head?: ReactNode;
  columns: Array<{ label: string; num?: boolean; hide?: boolean }>;
  rows: Array<{ key: string; cells: ReactNode[]; onClick?: () => void }>;
  empty: string;
  d?: number;
  className?: string;
}) {
  return (
    <Card className={cx("an-table-card", className)} d={d}>
      <CardHead title={title} sub={sub}>
        {head}
      </CardHead>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table an-table">
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.label} className={cx(column.num && "num", column.hide && "lb-hide")}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.key} className={row.onClick ? "click" : undefined} style={{ "--i": index }} onClick={row.onClick} {...rowKeys(row.onClick)}>
                  {row.cells.map((cell, cellIndex) => (
                    <td key={cellIndex} className={cx(columns[cellIndex]?.num && "num", columns[cellIndex]?.hide && "lb-hide")}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon="chart" title="Nothing to show" body={empty} />
      )}
    </Card>
  );
}

/** Loading / error / empty states, drawn as a template card. */
export function StateCard({ icon = "chart", title, body, action, alert = false }: { icon?: string; title: string; body?: string; action?: ReactNode; alert?: boolean }) {
  return (
    <Card className="an-state" d={140}>
      <div role={alert ? "alert" : "status"}>
        <Empty icon={icon} title={title} body={body} action={action} />
      </div>
    </Card>
  );
}

/** Template-style inline notice (insights, risks, partial failures). */
export function AnNote({ children, tone, icon = "sparkle" }: { children: ReactNode; tone?: "warn"; icon?: string }) {
  return (
    <p className={cx("an-note", tone === "warn" && "warn")}>
      <Icon name={icon} size={14} />
      <span>{children}</span>
    </p>
  );
}

const ringColor = (p: number) => (p >= 0.6 ? "var(--green)" : p >= 0.45 ? "var(--accent)" : p >= 0.3 ? "var(--amber)" : "var(--red)");

export interface LeaderRow {
  id: string;
  name: string;
  sub?: string;
  value: number;
  /** 0–100 */
  rate: number;
  cells?: ReactNode[];
}

/** Team leaderboard (template `.lb-table`), ranked as given. The bar is the rep's win rate. */
export function Leaderboard({
  rows,
  valueLabel = "Closed won",
  extra = [],
  onRow,
}: {
  rows: LeaderRow[];
  valueLabel?: string;
  extra?: Array<{ label: string; hide?: boolean }>;
  onRow?: (row: LeaderRow) => void;
}) {
  if (!rows.length) return <Empty icon="users" title="No rep data yet" body="Reps appear here once they own leads or deals in this period." />;
  return (
    <div className="table-wrap">
      <table className="table lb-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Rep</th>
            <th className="num">{valueLabel}</th>
            <th>Win rate</th>
            {extra.map((column) => (
              <th key={column.label} className={cx("num", column.hide && "lb-hide")}>
                {column.label}
              </th>
            ))}
            <th aria-label="Win rate ring" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const att = Math.max(0, Math.min(1, row.rate / 100));
            return (
              <tr
                key={row.id || `${row.name}-${i}`}
                className={onRow ? "click" : undefined}
                style={{ "--i": i }}
                onClick={onRow ? () => onRow(row) : undefined}
                {...rowKeys(onRow ? () => onRow(row) : undefined)}
              >
                <td>
                  <span className={cx("lb-rank", i < 3 && row.value > 0 && `top${i + 1}`)}>{i < 3 && row.value > 0 ? <Icon name="trophy" size={14} /> : i + 1}</span>
                </td>
                <td>
                  <div className="person">
                    <Avatar name={row.name} hue={hueOf(row.name)} size={36} />
                    <div>
                      <strong>{row.name}</strong>
                      {row.sub ? <small>{row.sub}</small> : null}
                    </div>
                  </div>
                </td>
                <td className="num">
                  <CountUp value={row.value} format={(n: number) => formatWorkspaceMoney(Math.round(n))} delay={500 + i * 60} />
                </td>
                <td>
                  <span className="lb-att">
                    <Progress value={row.rate} color={ringColor(att)} />
                    <b>{Math.round(row.rate)}%</b>
                  </span>
                </td>
                {(row.cells || []).map((cell, cellIndex) => (
                  <td key={cellIndex} className={cx("num", extra[cellIndex]?.hide && "lb-hide")}>
                    {cell}
                  </td>
                ))}
                <td className="lb-ring">
                  <Ring value={att} size={36} stroke={4} color={ringColor(att)} delay={i * 60}>
                    <Icon name={att >= 0.6 ? "check" : "target"} size={13} stroke={2.2} style={{ color: ringColor(att) }} />
                  </Ring>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Conversion funnel (template Charts `Funnel`, copied here because the shared
 * one divides by the previous stage and prints "Infinity%" when it is 0).
 */
export function SafeFunnel({ data, format = (v: number) => v.toLocaleString("en-US") }: { data: Array<{ label: string; v: number }>; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  return (
    <ol className="funnel">
      {data.map((d, i) => {
        const w = 22 + (Math.log10(d.v + 1) / Math.log10(max + 1)) * 78;
        const prev = i ? data[i - 1].v : 0;
        const conv = i && prev > 0 ? Math.round((d.v / prev) * 1000) / 10 : null;
        return (
          <li key={d.label} style={{ "--i": i }}>
            <span className="funnel-label">{d.label}</span>
            <span className="funnel-bar" style={{ width: `${w}%`, "--o": 1 - i * 0.14 }}>
              <strong>
                <CountUp value={d.v} format={(n: number) => format(Math.round(n))} delay={500 + i * 120} />
              </strong>
            </span>
            <span className="funnel-conv">{conv != null ? `${conv}%` : "—"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Donut + legend body (template `.ind-body`). */
export function DonutLegend({
  items,
  active,
  onActive,
  centerLabel,
  centerNote,
  format = money,
  size = 186,
}: {
  items: Array<{ name: string; v: number }>;
  active: number | null;
  onActive: (i: number | null) => void;
  centerLabel: string;
  centerNote: string;
  format?: (v: number) => string;
  size?: number;
}) {
  const total = items.reduce((sum, item) => sum + item.v, 0);
  const colors = items.map((_, i) => seriesColor(i));
  return (
    <div className="ind-body">
      <Donut data={items} colors={colors} size={size} stroke={24} active={active} onActive={onActive}>
        <span key={active ?? "all"} className="ind-center">
          <small>{active != null ? items[active].name : centerLabel}</small>
          <strong>{format(active != null ? items[active].v : total)}</strong>
          <em>{active != null && total ? `${Math.round((items[active].v / total) * 100)}% of total` : centerNote}</em>
        </span>
      </Donut>
      <ul className="ind-legend">
        {items.map((item, i) => (
          <li
            key={item.name}
            className={cx(active === i && "on", active != null && active !== i && "dim")}
            onMouseEnter={() => onActive(i)}
            onMouseLeave={() => onActive(null)}
            // Focus and tap show the same value and share as hover. A tap focuses the row first, so the
            // click only selects (a toggle here switched it straight back off); tapping elsewhere clears it.
            onFocus={() => onActive(i)}
            onBlur={() => onActive(null)}
            onClick={() => onActive(i)}
            tabIndex={0}
            aria-label={`${item.name}: ${format(item.v)}${total ? `, ${Math.round((item.v / total) * 100)}% of total` : ""}`}
            style={{ "--i": i }}
          >
            <i className="sw" style={{ background: colors[i] }} />
            <span>{item.name}</span>
            <b>{format(item.v)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
