// Shared template scaffolding for CRM modules that have no page of their own
// in the Planora template (employees, users, roles, AI tools, support…).
// Everything here is copied from template markup: the page wrapper is the
// template's `<main className="main quick settled">`, the header is the
// template PageHead, and the KPI strip is the Contacts page's `.ct-kpis`
// (template pages/Contacts.jsx › PeopleKpis).
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useInRouterContext, useLocation } from "react-router-dom";
import { resolveCrmPage } from "@/config/crm-pages";
import { Card, CountUp, PageHead, Ring } from "@/components/planora/tpl/ui";
import Icon from "@/components/planora/tpl/Icon";
import { cx } from "@/components/planora/tpl/format";
import "./workspace-tpl.css";

/** `.pl-tpl › .main.quick(.settled) › .wtp.<rootClass>` */
export function TplPage({ rootClass, children, testId, className }: { rootClass?: string; children: ReactNode; testId?: string; className?: string }) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className={cx("pl-tpl", className)} data-testid={testId}>
      <div className={cx("main quick", settled && "settled")} style={{ "--base": "0ms", "--stagger": 0.32, paddingBottom: 34 }}>
        <div className={cx("wtp", rootClass)}>{children}</div>
      </div>
    </div>
  );
}

function RoutedHead(props: TplHeadProps) {
  const { pathname } = useLocation();
  return <HeadContent {...props} pathname={pathname} />;
}

type TplHeadProps = { page?: string; title?: string; sub?: ReactNode; eyebrow?: string; children?: ReactNode };

function HeadContent({ page, title, sub, eyebrow, children, pathname }: TplHeadProps & { pathname: string }) {
  const meta = resolveCrmPage(page ?? pathname);
  return (
    <PageHead title={title ?? meta?.title ?? "Workspace"} sub={sub ?? meta?.description} eyebrow={eyebrow ?? meta?.section}>
      {children}
    </PageHead>
  );
}

/** Template PageHead with the CRM page registry's title, description and section. */
export function TplHead(props: TplHeadProps) {
  const inRouter = useInRouterContext();
  return inRouter ? <RoutedHead {...props} /> : <HeadContent {...props} pathname={window.location.pathname} />;
}

export type TplKpi = {
  id: string;
  label: string;
  value: number | string;
  /** Template icon name or a lucide icon component. */
  icon?: string | ComponentType<{ size?: number; strokeWidth?: number }>;
  tone?: string;
  note?: ReactNode;
  unit?: string;
  /** 0–1: render the tile with a ring instead of an icon (template "score" tile). */
  ring?: number;
  ringLabel?: ReactNode;
  format?: (n: number) => string;
  onClick?: () => void;
};

const TONES: Record<string, string> = {
  accent: "var(--accent)",
  violet: "var(--accent)",
  cyan: "var(--accent)",
  green: "var(--green)",
  red: "var(--red)",
  amber: "var(--amber)",
  blue: "var(--blue)",
  pink: "var(--pink)",
  teal: "var(--teal)",
};

export const toneVar = (tone?: string) => (tone ? TONES[tone] ?? tone : "var(--accent)");

function KpiIcon({ icon }: { icon: TplKpi["icon"] }) {
  if (!icon) return <Icon name="chart" size={19} stroke={2} />;
  if (typeof icon === "string") return <Icon name={icon} size={19} stroke={2} />;
  const Lucide = icon;
  return <Lucide size={19} strokeWidth={2} />;
}

/** Template Contacts KPI strip (`.ct-kpis › .ct-kpi`). */
export function TplKpis({ tiles, cols }: { tiles: TplKpi[]; cols?: number }) {
  return (
    <div className="ct-kpis wtp-kpis" style={cols ? { "--wtp-cols": cols } : undefined}>
      {tiles.map((t, i) => {
        const tone = toneVar(t.tone);
        const value =
          typeof t.value === "number" ? <CountUp value={t.value} delay={i * 90} format={t.format} /> : t.value;
        const Tag = t.onClick ? "button" : "section";
        return (
          <Card
            key={t.id}
            as={Tag}
            type={t.onClick ? "button" : undefined}
            onClick={t.onClick}
            className={cx("ct-kpi", t.ring != null && "score", t.onClick && "wtp-kpi-btn")}
            d={160 + i * 80}
            style={{ "--kc": tone }}
          >
            {t.ring != null ? (
              <Ring value={Math.max(0, Math.min(1, t.ring))} size={62} stroke={7} color={tone}>
                <b className="ct-ring-val">{t.ringLabel ?? `${Math.round(t.ring * 100)}%`}</b>
              </Ring>
            ) : (
              <span className="ct-kpi-ic rv" style={{ "--i": 0 }}>
                <KpiIcon icon={t.icon} />
              </span>
            )}
            <div>
              <small className="rv" style={{ "--i": 1 }}>
                {t.label}
              </small>
              <strong className="rv" style={{ "--i": 2 }}>
                {value}
                {t.unit ? <span className="ct-unit"> {t.unit}</span> : null}
              </strong>
              {t.note != null && t.note !== "" ? (
                <em className="rv" style={{ "--i": 3 }}>
                  {t.note}
                </em>
              ) : null}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/** Template table/empty/loader helpers built from ui.css classes. */
export function TplEmpty({ icon = "search", title, body, action }: { icon?: string; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-ic">
        <Icon name={icon} size={22} />
      </span>
      <strong>{title}</strong>
      {body ? <p>{body}</p> : null}
      {action}
    </div>
  );
}

export function TplLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="empty wtp-loading" role="status" aria-live="polite">
      <span className="empty-ic">
        <Icon name="refresh" size={22} className="wtp-spin" />
      </span>
      <strong>{label}</strong>
    </div>
  );
}

export function TplAlert({ children, action, tone = "red" }: { children: ReactNode; action?: ReactNode; tone?: "red" | "amber" | "green" | "accent" }) {
  return (
    <div role="alert" className={cx("wtp-alert", tone)}>
      <Icon name={tone === "green" ? "checkCircle" : "info"} size={17} />
      <span className="grow">{children}</span>
      {action}
    </div>
  );
}

export { Icon };
