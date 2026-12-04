import { LucideIcon, TrendingUp, TrendingDown, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  trend: number;
  icon?: LucideIcon;
  color?: "cyan" | "green" | "orange" | "yellow" | "purple";
  progress?: number;
  isLoading?: boolean;
  delay?: number;
  comparison?: string;
  lastUpdated?: string;
  aiInsight?: string;
}

const colorMap = {
  cyan: { icon: "hsl(var(--primary))", bg: "rgba(102,55,244,0.06)" },
  green: { icon: "hsl(var(--success))", bg: "rgba(1,196,74,0.06)" },
  orange: { icon: "hsl(var(--accent))", bg: "rgba(255,123,54,0.06)" },
  yellow: { icon: "hsl(var(--warning))", bg: "rgba(217,119,6,0.06)" },
  purple: { icon: "hsl(var(--primary))", bg: "rgba(102,55,244,0.06)" },
};

/* Token-driven artwork tints so the KPI illustration never hardcodes a colour. */
const glowMap: Record<NonNullable<StatCardProps["color"]>, string> = {
  cyan: "hsl(var(--primary) / 0.18)",
  green: "hsl(var(--success) / 0.18)",
  orange: "hsl(var(--accent) / 0.18)",
  yellow: "hsl(var(--warning) / 0.18)",
  purple: "hsl(var(--primary) / 0.18)",
};

export function StatCard({
  title,
  value,
  subtitle,
  trend,
  icon: Icon,
  color = "cyan",
  progress,
  isLoading = false,
  comparison,
  lastUpdated,
  aiInsight,
}: StatCardProps) {
  const isPositive = trend >= 0;
  const cm = colorMap[color];

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-2xl bg-card p-4 card-interactive shadow-card">
      {/* Decorative KPI artwork: brand glow, sparkline and mini bars */}
      <div className="stat-card-glow" style={{ backgroundColor: glowMap[color] }} aria-hidden="true" />
      <div className="stat-card-art" aria-hidden="true">
        <svg viewBox="0 0 118 64" fill="none">
          <path d="M2 46 C18 40 28 52 42 38 C54 26 66 44 82 24 C94 10 104 20 116 8" stroke={cm.icon} strokeOpacity="0.5" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M2 58 C22 54 34 60 52 52 C72 43 86 52 116 34" stroke={cm.icon} strokeOpacity="0.2" strokeWidth="2" strokeLinecap="round" />
          <rect x="6" y="30" width="7" height="18" rx="3" fill={cm.icon} fillOpacity="0.16" />
          <rect x="18" y="22" width="7" height="26" rx="3" fill={cm.icon} fillOpacity="0.22" />
          <rect x="30" y="34" width="7" height="14" rx="3" fill={cm.icon} fillOpacity="0.14" />
          <circle cx="116" cy="8" r="3.5" fill={cm.icon} fillOpacity="0.6" />
        </svg>
      </div>
      {/* Header: Title + Trend */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          {Icon && (
            <div className="w-8 h-8 rounded-md flex items-center justify-center"
              style={{ backgroundColor: cm.bg }}>
              <Icon size={15} style={{ color: cm.icon }} strokeWidth={1.75} />
            </div>
          )}
          <span className="metric-label">{title}</span>
        </div>
        <div
          className={cn(
            "flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded",
            isPositive
              ? "text-success bg-success/6"
              : "text-destructive bg-destructive/6"
          )}
        >
          {isPositive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
          {Math.abs(trend)}%
        </div>
      </div>

      {/* Value */}
      <p className="metric-value mb-0.5">
        {isLoading ? (
          <span className="inline-block w-16 h-6 bg-subtle animate-pulse rounded" />
        ) : (
          value
        )}
      </p>

      {/* Subtitle + Comparison */}
      <div className="flex items-center gap-2">
        <p className="text-[11px] text-muted-foreground">{subtitle}</p>
        {comparison && (
          <>
            <span className="text-border">·</span>
            <p className={cn(
              "text-[11px] font-medium",
              isPositive ? "text-success" : "text-destructive"
            )}>
              {comparison}
            </p>
          </>
        )}
      </div>

      {/* Progress bar */}
      {progress !== undefined && (
        <div className="mt-3">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] text-muted-foreground">Progress</span>
            <span className="text-[10px] font-semibold" style={{ color: cm.icon }}>{progress}%</span>
          </div>
          <div className="h-1 bg-subtle rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ backgroundColor: cm.icon, width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Context label */}
      {lastUpdated && (
        <p className="text-[10px] text-muted-foreground mt-2">{lastUpdated}</p>
      )}

      {/* AI Insight */}
      {aiInsight && (
        <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-border ai-insight-enter">
          <Sparkles size={10} className="text-primary flex-shrink-0" />
          <span className="text-[10px] text-primary font-medium">{aiInsight}</span>
        </div>
      )}
    </div>
  );
}
