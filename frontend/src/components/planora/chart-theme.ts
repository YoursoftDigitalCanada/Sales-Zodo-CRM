// Template chart palette and recharts defaults (Dashboard 26 charts.css).
/** Template chart series colours (`--c1`…`--c6`), in order. */
export const PL_CHART_COLORS = [
  "var(--pl-c1)",
  "var(--pl-c2)",
  "var(--pl-c3)",
  "var(--pl-c4)",
  "var(--pl-c5)",
  "var(--pl-c6)",
] as const;

export const plChartColor = (index: number) => PL_CHART_COLORS[index % PL_CHART_COLORS.length];

/** Shared recharts props so every chart has the same axes and grid. */
export const plAxisProps = { axisLine: false, tickLine: false, tickMargin: 10 } as const;
export const plGridProps = { strokeDasharray: "4 6", vertical: false } as const;
