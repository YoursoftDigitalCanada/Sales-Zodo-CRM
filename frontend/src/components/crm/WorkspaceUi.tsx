import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { KpiTile } from "@/components/planora";

type WorkspaceHeroProps = {
  eyebrow: string;
  title: string;
  accent?: string;
  description: string;
  /** Kept for API compatibility; the template page head has no icon tile. */
  icon: LucideIcon;
  actions?: ReactNode;
};

/** Planora `PageHead`: same look as CrmPageHeader for pages that build their own. */
export function WorkspaceHero({ eyebrow, title, accent, description, actions }: WorkspaceHeroProps) {
  const words = (accent ? `${title} ${accent}` : title).split(" ");
  return (
    <header className="crm-page-header">
      <div className="crm-page-header-row">
        <div className="crm-page-header-meta">
          <div className="crm-page-header-copy">
            <span className="crm-page-header-eyebrow">{eyebrow}</span>
            <h1 className="crm-page-header-title" aria-label={words.join(" ")}>
              {words.map((word, i) => (
                <span key={`${word}-${i}`} className="crm-page-header-word" style={{ "--i": i } as CSSProperties} aria-hidden="true">
                  {word}
                  {i < words.length - 1 ? " " : ""}
                </span>
              ))}
            </h1>
            <p className="crm-page-header-description" style={{ "--i": words.length } as CSSProperties}>
              {description}
            </p>
          </div>
        </div>
        {actions ? (
          <div className="crm-page-header-actions" style={{ "--i": words.length + 1 } as CSSProperties}>
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}

type WorkspaceMetricProps = {
  title: string;
  value: ReactNode;
  subtitle?: string;
  icon: LucideIcon;
  tone?: "cyan" | "green" | "amber" | "blue";
  delay?: number;
};

const toneOf = { cyan: "accent", green: "green", amber: "amber", blue: "blue" } as const;

/** Planora KPI tile; kept as a thin wrapper so older pages keep their props. */
export function WorkspaceMetric({ title, value, subtitle, icon, tone = "cyan", delay = 0 }: WorkspaceMetricProps) {
  return <KpiTile label={title} value={value} note={subtitle} icon={icon} tone={toneOf[tone]} index={Math.round(delay * 10)} />;
}
