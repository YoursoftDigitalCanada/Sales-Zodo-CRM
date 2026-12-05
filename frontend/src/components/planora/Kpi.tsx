import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { toneColor, vars, type Tone } from "./utils";

/** Grid of KPI tiles; columns fit the width (template `.kpis`). */
export function KpiGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("pl-kpis", className)}>{children}</div>;
}

type KpiTileProps = {
  label: ReactNode;
  value: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  /** Small muted line under the value. */
  note?: ReactNode;
  /** Percent change shown as a green/red pill before the note. */
  delta?: number;
  /** Text trend pill instead of a number, e.g. "+100%" or "New activity". */
  trend?: { label: ReactNode; tone: "positive" | "negative" | "neutral" };
  /** Optional sparkline, ring or mini chart on the right. */
  graph?: ReactNode;
  /** Extra line under the foot, e.g. an insight or "updated 2m ago". */
  extra?: ReactNode;
  /** Position in the row, for the staggered entrance. */
  index?: number;
  onClick?: () => void;
  className?: string;
};

/** Planora `.kpi` tile (Dashboard 26 dashboard.css). */
export function KpiTile({ label, value, icon: Icon, tone = "accent", note, delta, trend, graph, extra, index = 0, onClick, className }: KpiTileProps) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn("pl-kpi", className)}
      style={vars({ "--kc": toneColor[tone], animationDelay: `${120 + index * 80}ms` })}
    >
      <div className="pl-kpi-main">
        <p className="pl-kpi-label">
          <span className="pl-kpi-ic">
            <Icon />
          </span>
          <span className="truncate">{label}</span>
        </p>
        <strong className="pl-kpi-val">{value}</strong>
        {note != null || delta != null || trend ? (
          <p className="pl-kpi-foot">
            {delta != null ? <Delta value={delta} /> : null}
            {trend ? (
              <span className={cn("pl-delta", trend.tone === "positive" && "is-up", trend.tone === "negative" && "is-down", trend.tone === "neutral" && "is-flat")}>
                {trend.label}
              </span>
            ) : null}
            {note != null ? <small>{note}</small> : null}
          </p>
        ) : null}
        {extra ? <div className="pl-kpi-extra">{extra}</div> : null}
      </div>
      {graph ? <div className="pl-kpi-graph">{graph}</div> : null}
    </Tag>
  );
}

/** Up/down percentage pill (template `.delta`). */
export function Delta({ value, suffix = "%" }: { value: number; suffix?: string }) {
  const up = value >= 0;
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("pl-delta", up ? "is-up" : "is-down")}>
      <Arrow strokeWidth={2.6} />
      {Math.abs(value).toLocaleString(undefined, { maximumFractionDigits: 1 })}
      {suffix}
    </span>
  );
}
