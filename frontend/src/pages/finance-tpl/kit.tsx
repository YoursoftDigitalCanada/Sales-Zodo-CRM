/* eslint-disable react-refresh/only-export-components */
/**
 * Template (Planora "Dashboard 26") building blocks for the Finance pages —
 * proposals, contracts, invoices, payments, subscriptions, bookkeeping,
 * services and pricing plans. The markup is copied from the template's
 * Contacts page (page head, `.ct-kpis` strip, `.ct-table-card` + `.toolbar`
 * + `.table`), so every finance module reads exactly like the template.
 *
 * Styles live in src/styles/planora/tpl (scoped under `.pl-tpl`) plus the
 * small adapter sheet ./finance-tpl.css.
 */
import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { Slot } from "@radix-ui/react-slot";
import { useInRouterContext, useLocation } from "react-router-dom";
import { buttonVariants } from "@/components/ui/button";
import { badgeVariants } from "@/components/ui/badge";
import { Card, CountUp, Empty, PageHead, Ring } from "@/components/planora/tpl/ui";
import { Sparkline } from "@/components/planora/tpl/Charts";
import Icon from "@/components/planora/tpl/Icon";
import { resolveCrmPage } from "@/config/crm-pages";
import { cn } from "@/lib/utils";
import "./finance-tpl.css";

const cx = (...parts: unknown[]) => parts.filter(Boolean).join(" ");
const animateCounts = import.meta.env.MODE !== "test";

/* ---------------- page frame ---------------- */
/**
 * `.pl-tpl` scope + the template's `<main class="main">` (its reveal
 * timings) + the Contacts page grid (`.contacts`: 22px gap, flush head).
 */
export function FinPage({ className, children, testId }: { className?: string; children: ReactNode; testId?: string }) {
  return (
    <div className="pl-tpl">
      <div className="main quick settled">
        <div className={cx("contacts fin-page", className)} data-testid={testId}>
          {children}
        </div>
      </div>
    </div>
  );
}

function usePathname() {
  const inRouter = useInRouterContext();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- stable per mount
  return inRouter ? useLocation().pathname : window.location.pathname;
}

/** Template page head; title, eyebrow and copy come from the CRM page registry. */
export function FinHead({
  page,
  title,
  sub,
  eyebrow,
  children,
}: {
  page?: string;
  title?: string;
  sub?: ReactNode;
  eyebrow?: string | false;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const meta = resolveCrmPage(page ?? pathname);
  return (
    <PageHead
      title={title ?? meta?.title ?? "Finance"}
      eyebrow={eyebrow === false ? undefined : eyebrow ?? meta?.section}
      sub={sub ?? meta?.description}
    >
      {children}
    </PageHead>
  );
}

/* ---------------- KPI strip (template Contacts `.ct-kpis`) ---------------- */
export type FinKpi = {
  id: string;
  label: string;
  value: ReactNode;
  /** Template icon name (components/planora/tpl/Icon). */
  icon?: string;
  /** CSS colour for the icon tile, e.g. "var(--green)". */
  tone?: string;
  note?: ReactNode;
  /** Ring variant (the template's 4th "score" tile): 0..1. */
  ring?: number;
  ringLabel?: ReactNode;
  /** Unit shown after the value in the ring tile. */
  unit?: ReactNode;
  format?: (n: number) => string;
  onClick?: () => void;
  testId?: string;
  /** Real per-period series for a template sparkline (needs 2+ points). */
  spark?: number[];
};

function KpiValue({ value, format, delay }: { value: ReactNode; format?: (n: number) => string; delay: number }) {
  if (typeof value === "number" && animateCounts) return <CountUp value={value} format={format} delay={delay} />;
  if (typeof value === "number") return <>{format ? format(value) : Math.round(value).toLocaleString("en-US")}</>;
  return <>{value}</>;
}

export function FinKpis({ tiles, className }: { tiles: FinKpi[]; className?: string }) {
  return (
    <div className={cx("ct-kpis", className)} style={{ "--n": tiles.length } as CSSProperties}>
      {tiles.map((t, i) => {
        const tone = t.tone ?? "var(--accent)";
        const clickable = Boolean(t.onClick);
        const body = (
          <div>
            <small className="rv" style={{ "--i": 1 } as CSSProperties}>
              {t.label}
            </small>
            <strong className="rv" style={{ "--i": 2 } as CSSProperties}>
              <KpiValue value={t.value} format={t.format} delay={i * 90} />
              {t.unit ? <span className="ct-unit"> {t.unit}</span> : null}
            </strong>
            {t.note != null && t.note !== "" ? (
              <em className="rv" style={{ "--i": 3 } as CSSProperties}>
                {t.note}
              </em>
            ) : null}
          </div>
        );
        return (
          <Card
            key={t.id}
            className={cx("ct-kpi", t.ring != null && "score", clickable && "fin-click")}
            d={160 + i * 80}
            style={{ "--kc": tone } as CSSProperties}
            data-testid={t.testId}
            {...(clickable
              ? {
                  role: "button",
                  tabIndex: 0,
                  onClick: t.onClick,
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      t.onClick?.();
                    }
                  },
                }
              : {})}
          >
            {t.ring != null ? (
              <Ring value={t.ring} size={62} stroke={7} color={tone}>
                <b className="ct-ring-val">{t.ringLabel ?? `${Math.round(t.ring * 100)}%`}</b>
              </Ring>
            ) : (
              <span className="ct-kpi-ic rv" style={{ "--i": 0 } as CSSProperties}>
                <Icon name={t.icon ?? "chart"} size={19} stroke={2} />
              </span>
            )}
            {body}
            {t.spark && t.spark.length > 1 && t.spark.some((v) => v !== t.spark![0]) ? (
              <Sparkline values={t.spark} color={tone} width={84} height={38} className="fin-kpi-spark" />
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------- cards ---------------- */
/** Template `.card` with optional `.card-head`. */
export function FinCard({
  title,
  sub,
  actions,
  className,
  d = 460,
  children,
  testId,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  className?: string;
  d?: number;
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <Card className={cx("fin-card", className)} d={d} data-testid={testId}>
      {title || actions ? (
        <header className="card-head rv" style={{ "--i": 0 } as CSSProperties}>
          <div>
            {title ? <h3>{title}</h3> : null}
            {sub ? <p>{sub}</p> : null}
          </div>
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      {children}
    </Card>
  );
}

/** Template `.toolbar` row (search left, controls right). */
export function FinToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("toolbar rv", className)} style={{ "--i": 0 } as CSSProperties}>
      {children}
    </div>
  );
}

/** Template `.search-input` field, wired as a controlled CRM input. */
export function FinSearch({
  value,
  onChange,
  placeholder = "Search…",
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  return (
    <label className={cx("search-input", className)}>
      <Icon name="search" size={17} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label ?? placeholder} />
      {value ? (
        <button type="button" className="search-clear" onClick={() => onChange("")} aria-label="Clear search">
          <Icon name="close" size={14} stroke={2.4} />
        </button>
      ) : null}
    </label>
  );
}

/* ---------------- states ---------------- */
export function FinEmpty({ icon = "file", title, body, action }: { icon?: string; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return <Empty icon={icon} title={title} body={body} action={action} />;
}

export function FinLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="empty fin-loading" role="status" aria-live="polite">
      <span className="empty-ic">
        <Icon name="refresh" size={22} className="fin-spin" />
      </span>
      <strong>{label}</strong>
    </div>
  );
}

/* ---------------- chips ---------------- */
export type FinTone = "accent" | "green" | "red" | "amber" | "blue" | "pink" | "teal" | "neutral";

const BADGE_VARIANT: Record<FinTone, string> = {
  accent: "brand",
  green: "success",
  red: "destructive",
  amber: "warning",
  blue: "info",
  pink: "pink",
  teal: "teal",
  neutral: "muted",
};

/**
 * Template `.chip`. Also carries the CRM Badge classes (same Planora chip
 * design), so a chip shown in a dialog — which portals outside `.pl-tpl` —
 * still renders correctly.
 */
export function FinChip({ tone = "neutral", dot = true, children, className }: { tone?: FinTone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx(badgeVariants({ variant: BADGE_VARIANT[tone] as never }), "chip", tone !== "neutral" && tone, className)}>
      {dot ? <span className="chip-dot pl-chip-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/** Maps common CRM document statuses to template chip tones. */
export function statusTone(status: unknown): FinTone {
  const s = String(status ?? "").toLowerCase().replace(/[\s_-]+/g, "");
  if (["paid", "signed", "accepted", "approved", "active", "completed", "complete", "won", "succeeded", "success", "reconciled", "posted", "cleared", "converted"].includes(s)) return "green";
  if (["overdue", "rejected", "declined", "failed", "cancelled", "canceled", "void", "voided", "expired", "lost", "refunded", "terminated", "error", "pastdue"].includes(s)) return "red";
  if (["partial", "partiallypaid", "pending", "processing", "awaitingsignature", "pendingsignature", "due", "trialing", "trial", "paused", "review", "inreview", "unpaid", "open"].includes(s)) return "amber";
  if (["sent", "viewed", "issued", "scheduled", "renewing", "outstanding"].includes(s)) return "blue";
  if (["draft", "new"].includes(s)) return "accent";
  return "neutral";
}

/* ---------------- buttons ---------------- */
type TplButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: string | null;
  size?: string | null;
  asChild?: boolean;
};

const TPL_VARIANT: Record<string, string> = {
  default: "accent",
  solid: "solid",
  destructive: "danger",
  outline: "outline",
  secondary: "soft",
  ghost: "ghost",
};

/**
 * Drop-in replacement for the CRM `Button`. Inside a `.pl-tpl` page the
 * template's `.btn` rules win (the template resets bare `button`s, so the
 * Tailwind look would be wiped); outside the scope (dialogs, sheets and
 * menus portal to <body>) the scoped `.btn` rules don't apply and the CRM
 * Planora button styles render instead — the same design either way.
 */
export const Button = forwardRef<HTMLButtonElement, TplButtonProps>(function TplButton(
  { className, variant, size, asChild = false, ...props },
  ref,
) {
  const Comp = asChild ? Slot : "button";
  const v = variant ?? "default";
  const base = cn(buttonVariants({ variant: v as never, size: size as never }), className);
  let tpl = "";
  if (v === "link") tpl = "link-btn";
  else if (size === "icon") tpl = cx("icon-btn", v === "outline" && "fin-icon-outline", v === "default" && "fin-icon-accent", v === "destructive" && "fin-icon-danger");
  else if (TPL_VARIANT[v]) tpl = cx("btn", TPL_VARIANT[v], size === "sm" && "sm", size === "lg" && "lg");
  return <Comp ref={ref} className={cx(base, tpl)} {...props} />;
});

export { Icon };
