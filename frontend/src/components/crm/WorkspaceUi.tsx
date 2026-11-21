import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { motion } from "framer-motion";

type WorkspaceHeroProps = {
  eyebrow: string;
  title: string;
  accent?: string;
  description: string;
  icon: LucideIcon;
  actions?: ReactNode;
};

export function WorkspaceHero({ eyebrow, title, accent, description, icon: Icon, actions }: WorkspaceHeroProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col gap-5 rounded-md border border-border bg-subtle p-5 md:flex-row md:items-center md:justify-between md:p-6"
    >
      <div className="flex min-w-0 items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon size={21} />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">{eyebrow}</p>
          <h1 className="mt-1 text-2xl font-bold text-foreground">
            {title}{accent ? <> <span className="text-primary">{accent}</span></> : null}
          </h1>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </motion.section>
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

const toneStyles = {
  cyan: "bg-primary/10 text-primary",
  green: "bg-success/10 text-success",
  amber: "bg-warning/10 text-warning",
  blue: "bg-info/10 text-info",
};

export function WorkspaceMetric({ title, value, subtitle, icon: Icon, tone = "cyan", delay = 0 }: WorkspaceMetricProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      className="rounded-card border border-border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
          <p className="mt-2 truncate text-xl font-semibold text-foreground">{value}</p>
          {subtitle ? <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${toneStyles[tone]}`}>
          <Icon size={18} />
        </div>
      </div>
    </motion.div>
  );
}
