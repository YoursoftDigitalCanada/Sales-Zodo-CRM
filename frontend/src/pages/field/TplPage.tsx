// Page frame for the field-work modules (projects, inspections, estimators,
// documents, files, notes, time, calls, bookings). These modules have no page
// in the Planora template, so they are assembled from the template's own
// markup: the Contacts page shell (`.contacts` grid, `.page-head`, `.ct-kpis`
// KPI strip) plus the generic `.card`, `.card-head`, `.toolbar`, `.table`,
// `.empty` and `.btn` classes. Keep the markup in step with
// template-reference/src/pages/Contacts.jsx.
/* eslint-disable react-refresh/only-export-components */
import type { CSSProperties, ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { resolveCrmPage } from "@/config/crm-pages";
import { Card, CardHead, CountUp, Empty, PageHead, Ring } from "@/components/planora/tpl/ui";
import Icon from "@/components/planora/tpl/Icon";
import "./field.css";

export const cx = (...parts: unknown[]) => parts.filter(Boolean).join(" ");

/** Template page: `.pl-tpl › .main › .contacts` with the word-by-word head. */
export function TplPage({
  page,
  title,
  sub,
  eyebrow,
  actions,
  children,
  className,
  testId,
}: {
  page?: string;
  title?: string;
  sub?: ReactNode;
  eyebrow?: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  const { pathname } = useLocation();
  const meta = resolveCrmPage(page ?? pathname);
  return (
    <div className="pl-tpl" data-testid={testId}>
      <div className="main quick settled" style={{ "--base": "0ms", "--stagger": 0.32, paddingBottom: 34 } as CSSProperties}>
        <div className={cx("contacts", className)}>
          <PageHead title={title ?? meta?.title ?? "Workspace"} sub={sub ?? meta?.description} eyebrow={eyebrow ?? meta?.section}>
            {actions}
          </PageHead>
          {children}
        </div>
      </div>
    </div>
  );
}

export type TplTile = {
  id: string;
  label: string;
  /** Numbers count up; strings (money, durations) show as given. */
  value: number | string;
  icon: string;
  tone?: string;
  note?: ReactNode;
  unit?: ReactNode;
  /** 0..1 — renders the template's ring tile instead of an icon tile. */
  ring?: number;
  onClick?: () => void;
};

/** The template's KPI strip (Contacts `.ct-kpis`). */
export function TplKpis({ tiles, cols }: { tiles: TplTile[]; cols?: number }) {
  return (
    <div className="ct-kpis" style={cols ? ({ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } as CSSProperties) : undefined}>
      {tiles.map((t, i) => {
        const tone = t.tone ?? "var(--accent)";
        const body = (
          <div>
            <small className="rv" style={{ "--i": 1 } as CSSProperties}>
              {t.label}
            </small>
            <strong className="rv" style={{ "--i": 2 } as CSSProperties}>
              {typeof t.value === "number" ? <CountUp value={t.value} delay={i * 90} /> : t.value}
              {t.unit ? <span className="ct-unit"> {t.unit}</span> : null}
            </strong>
            {t.note ? (
              <em className="rv" style={{ "--i": 3 } as CSSProperties}>
                {t.note}
              </em>
            ) : null}
          </div>
        );
        return (
          <Card
            key={t.id}
            className={cx("ct-kpi", t.ring != null && "score", t.onClick && "click")}
            d={160 + i * 80}
            style={{ "--kc": tone, cursor: t.onClick ? "pointer" : undefined }}
            onClick={t.onClick}
          >
            {t.ring != null ? (
              <Ring value={Math.max(0, Math.min(1, t.ring))} size={62} stroke={7} color={tone}>
                <b className="ct-ring-val">{Math.round(Math.max(0, Math.min(1, t.ring)) * 100)}%</b>
              </Ring>
            ) : (
              <span className="ct-kpi-ic rv" style={{ "--i": 0 } as CSSProperties}>
                <Icon name={t.icon} size={19} stroke={2} />
              </span>
            )}
            {body}
          </Card>
        );
      })}
    </div>
  );
}

/** A template card with an optional `.card-head`. */
export function TplCard({
  title,
  sub,
  actions,
  children,
  className,
  d = 460,
  style,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  d?: number;
  style?: CSSProperties;
}) {
  return (
    <Card className={className} d={d} style={style}>
      {title ? (
        <CardHead title={title} sub={sub}>
          {actions}
        </CardHead>
      ) : null}
      {children}
    </Card>
  );
}

/** Template empty state inside its own card. */
export function TplEmpty({ icon = "search", title, body, action }: { icon?: string; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return <Empty icon={icon} title={title} body={body} action={action} />;
}

/** Template loading row (spinner icon + text) used while data loads. */
export function TplLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="empty" role="status">
      <span className="empty-ic">
        <Icon name="refresh" size={22} className="tpl-spin" />
      </span>
      <p>{label}</p>
    </div>
  );
}

/** Template error notice with a retry action. */
export function TplError({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <span className="empty-ic" style={{ background: "var(--red-bg)", color: "var(--red)" }}>
        <Icon name="info" size={22} />
      </span>
      <strong>{children}</strong>
      {onRetry ? (
        <button type="button" className="btn outline sm" onClick={onRetry}>
          <Icon name="refresh" size={15} /> Retry
        </button>
      ) : null}
    </div>
  );
}

export { Icon };
