import { Sparkles, TrendingUp, type LucideIcon } from "lucide-react";
import { KpiTile, Ring, toneColor, type Tone } from "@/components/planora";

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

const toneOf: Record<NonNullable<StatCardProps["color"]>, Tone> = {
  cyan: "accent",
  purple: "accent",
  green: "green",
  orange: "pink",
  yellow: "amber",
};

/** Dashboard KPI: the Planora KPI tile with trend, optional progress ring and insight. */
export function StatCard({
  title,
  value,
  subtitle,
  trend,
  icon = TrendingUp,
  color = "cyan",
  progress,
  isLoading = false,
  delay = 0,
  comparison,
  lastUpdated,
  aiInsight,
}: StatCardProps) {
  const tone = toneOf[color];
  const extra =
    aiInsight || lastUpdated ? (
      <>
        {aiInsight ? (
          <span className="flex items-center gap-1.5 font-semibold text-pl-accent">
            <Sparkles size={11} className="shrink-0" />
            {aiInsight}
          </span>
        ) : null}
        {lastUpdated ? <span className="mt-1 block">{lastUpdated}</span> : null}
      </>
    ) : undefined;

  return (
    <KpiTile
      className="h-full w-full"
      label={title}
      icon={icon}
      tone={tone}
      index={Math.round(delay * 10)}
      value={isLoading ? <span className="pl-skeleton h-[1em] w-16 align-middle" /> : value}
      delta={trend}
      note={comparison ? `${subtitle} · ${comparison}` : subtitle}
      graph={
        progress !== undefined ? (
          <Ring value={progress / 100} size={62} stroke={7} color={toneColor[tone]}>
            <b className="text-[length:var(--pl-fs-sm)] font-extrabold text-pl-ink">{progress}%</b>
          </Ring>
        ) : undefined
      }
      extra={extra}
    />
  );
}
