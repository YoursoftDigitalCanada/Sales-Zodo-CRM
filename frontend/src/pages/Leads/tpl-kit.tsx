/* eslint-disable react-refresh/only-export-components */
// Shared Planora-template building blocks for the Leads & accounts pages
// (leads, pipeline, lead sources, forms, organizations, clients, groups).
// Markup and class names are copied from the template pages (Deals.jsx KPI
// strip, Contacts.jsx table card / pager, ui Empty) so these pages read the
// same as the ported Contacts and Deals pages.
import React, { useEffect, useState } from "react";
import Icon from "@/components/planora/tpl/Icon";
import { Card, CountUp, Empty, Ring } from "@/components/planora/tpl/ui";
import { MiniBars, Sparkline } from "@/components/planora/tpl/Charts";
import { cx } from "@/components/planora/tpl/format";
import "./leads-planora.css";

/* ---------------- page frame ---------------- */
/** `.pl-tpl` scope + the template's `<main>` entrance staging + page root. */
export function TplPage({
  root,
  children,
  className,
  testId,
  ...rest
}: {
  root: string;
  children: React.ReactNode;
  className?: string;
  testId?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 1700);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={cx("pl-tpl", className)} data-testid={testId} {...rest}>
      <div className={cx("main quick", settled && "settled")} style={{ "--base": "0ms", "--stagger": 0.32, paddingBottom: 34 }}>
        <div className={root}>{children}</div>
      </div>
    </div>
  );
}

/* ---------------- KPI strip (Deals.jsx `.dk-row`) ---------------- */
export type KpiCard = {
  id: string;
  label: string;
  icon: string;
  value: number;
  /** formats the counted-up number; defaults to a whole number */
  fmt?: (n: number) => string;
  /** shown instead of the counted number (e.g. "—") */
  display?: string;
  note?: string;
  color: string;
  /** real per-period values; drawn only when there are at least two */
  spark?: number[];
  bars?: number[];
  /** 0–1 share drawn as a ring when there is no series */
  ring?: number;
  ringLabel?: string;
  onClick?: () => void;
};

const intFmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function KpiRow({ cards, className }: { cards: KpiCard[]; className?: string }) {
  return (
    <section className={cx("dk-row", className)} style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>
      {cards.map((c, i) => {
        const hasSpark = (c.spark?.length ?? 0) > 1 && c.spark!.some((v) => v > 0);
        const hasBars = (c.bars?.length ?? 0) > 1 && c.bars!.some((v) => v > 0);
        const graph = hasSpark ? (
          <Sparkline values={c.spark} color={c.color} height={52} />
        ) : hasBars ? (
          <MiniBars values={c.bars} color={c.color} height={48} />
        ) : c.ring != null ? (
          <Ring value={Math.max(0, Math.min(1, c.ring))} size={58} stroke={7} color={c.color}>
            <small className="dk-ring">{c.ringLabel ?? `${Math.round(c.ring * 100)}%`}</small>
          </Ring>
        ) : null;
        return (
          <Card
            key={c.id}
            className={cx("dk", c.onClick && "lp-click")}
            d={i * 70}
            style={{ "--kc": c.color }}
            onClick={c.onClick}
            role={c.onClick ? "button" : undefined}
            tabIndex={c.onClick ? 0 : undefined}
          >
            <div className="dk-main">
              <span className="dk-label rv" style={{ "--i": 0 }}>
                <span className="dk-ic">
                  <Icon name={c.icon} size={16} stroke={2} />
                </span>
                {c.label}
              </span>
              <strong className="dk-val rv" style={{ "--i": 1 }}>
                {c.display != null ? c.display : <CountUp value={c.value} format={(n) => (c.fmt ?? intFmt)(Math.round(n))} delay={i * 80} />}
              </strong>
              {c.note ? (
                <small className="dk-note rv" style={{ "--i": 2 }}>
                  {c.note}
                </small>
              ) : null}
            </div>
            {graph ? <div className="dk-graph">{graph}</div> : null}
          </Card>
        );
      })}
    </section>
  );
}

/* ---------------- pager (Contacts.jsx / Deals.jsx `.pager`) ---------------- */
export function TplPager({
  page,
  pages,
  onPage,
  summary,
  disabled,
}: {
  /** 1-based */
  page: number;
  pages: number;
  onPage: (page: number) => void;
  summary: React.ReactNode;
  disabled?: boolean;
}) {
  const list = pageList(page, pages);
  return (
    <div className="pager">
      <span>{summary}</span>
      {pages > 1 ? (
        <div className="pager-btns">
          <button type="button" className="icon-btn sm" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <Icon name="chevLeft" size={17} />
          </button>
          {list.map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} className="lp-gap">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={cx("pg", p === page && "on")}
                disabled={disabled}
                onClick={() => onPage(p)}
                aria-label={`Page ${p}`}
                aria-current={p === page ? "page" : undefined}
              >
                {p}
              </button>
            ),
          )}
          <button type="button" className="icon-btn sm" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
            <Icon name="chevRight" size={17} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function pageList(page: number, pages: number): Array<number | "gap"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | "gap"> = [1];
  const lo = Math.max(2, page - 1);
  const hi = Math.min(pages - 1, page + 1);
  if (lo > 2) out.push("gap");
  for (let p = lo; p <= hi; p += 1) out.push(p);
  if (hi < pages - 1) out.push("gap");
  out.push(pages);
  return out;
}

/* ---------------- states ---------------- */
export function TplError({ title, body, onRetry }: { title: string; body?: string; onRetry?: () => void }) {
  return (
    <Empty
      icon="info"
      title={title}
      body={body}
      action={
        onRetry ? (
          <button type="button" className="btn sm soft" onClick={onRetry}>
            <Icon name="refresh" size={15} /> Try again
          </button>
        ) : null
      }
    />
  );
}

/** Template-style shimmer rows while a list loads. */
export function TplLoading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="lp-skel" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} style={{ "--i": i } as React.CSSProperties} />
      ))}
    </div>
  );
}

/** Inline amber notice (offline, permission or sync problems). */
export function TplNotice({ children, action, tone = "amber" }: { children: React.ReactNode; action?: React.ReactNode; tone?: "amber" | "red" | "accent" }) {
  return (
    <div className={cx("lp-notice", tone)} role="status">
      <Icon name="info" size={16} />
      <span>{children}</span>
      {action}
    </div>
  );
}

/* ---------------- colours ---------------- */
/** Template chip tones for the CRM lead stages. */
export const LEAD_STATUS_TONE: Record<string, string> = {
  NEW: "accent",
  CONTACTED: "blue",
  QUALIFIED: "teal",
  PROPOSAL: "amber",
  PROPOSAL_SENT: "amber",
  NEGOTIATION: "pink",
  WON: "green",
  LOST: "red",
  DUPLICATE: "muted",
  UNQUALIFIED: "muted",
  NO_RESPONSE: "amber",
  OUT_OF_SERVICE_AREA: "muted",
  FUTURE_FOLLOW_UP: "blue",
  DORMANT_PROPOSAL: "muted",
  ARCHIVED: "muted",
};

export const TONE_COLOR: Record<string, string> = {
  accent: "var(--accent)",
  blue: "var(--blue)",
  teal: "var(--teal)",
  amber: "var(--amber)",
  pink: "var(--pink)",
  green: "var(--green)",
  red: "var(--red)",
  muted: "var(--faint)",
};

export const toneOfStatus = (status?: string | null) => LEAD_STATUS_TONE[String(status || "").toUpperCase()] ?? "muted";

export const SRC_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
