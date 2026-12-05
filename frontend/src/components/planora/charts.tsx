import type { ReactNode } from "react";
import { plChartColor } from "./chart-theme";

type TooltipEntry = { name?: ReactNode; value?: ReactNode; color?: string; dataKey?: string | number; payload?: { fill?: string } };

export type ChartTooltipProps = {
  active?: boolean;
  label?: ReactNode;
  payload?: TooltipEntry[];
  format?: (value: unknown) => ReactNode;
  labelFormat?: (label: ReactNode) => ReactNode;
};

/**
 * Template `.chart-tip` for recharts: `<Tooltip content={<ChartTooltip format={usd} />} />`.
 */
export function ChartTooltip({ active, label, payload, format = (v) => v as ReactNode, labelFormat = (l) => l }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="pl-chart-tip">
      {label != null && label !== "" ? <b>{labelFormat(label)}</b> : null}
      {payload.map((entry, i) => (
        <span key={`${entry.dataKey ?? i}`}>
          <i className="pl-sw" style={{ background: entry.color ?? entry.payload?.fill ?? plChartColor(i) }} />
          {entry.name}
          <strong>{format(entry.value)}</strong>
        </span>
      ))}
    </div>
  );
}

/** Swatch legend under a chart or next to a donut. */
export function ChartLegend({ items }: { items: { label: ReactNode; color?: string; value?: ReactNode }[] }) {
  return (
    <div className="pl-legend">
      {items.map((item, i) => (
        <span key={i}>
          <i className="pl-sw" style={{ background: item.color ?? plChartColor(i) }} />
          {item.label}
          {item.value != null ? <b className="text-pl-ink">{item.value}</b> : null}
        </span>
      ))}
    </div>
  );
}
