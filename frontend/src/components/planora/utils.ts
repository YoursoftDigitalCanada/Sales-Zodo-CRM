import type { CSSProperties } from "react";

/** Template design px scaled like the rest of the UI (`calc(px × --pl-z)`). */
export const z = (px: number) => `calc(${px}px * var(--pl-z))`;

/** CSS custom properties in a style object without casts at every call site. */
export const vars = (style: Record<string, string | number | undefined>) => style as CSSProperties;

/** Stable hue per name so a person or company keeps the same colour everywhere. */
export function hueFrom(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

export function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Template tones; each maps to a token pair (`--pl-x` / `--pl-x-bg`). */
export type Tone = "accent" | "green" | "amber" | "red" | "blue" | "pink" | "teal" | "muted";

export const toneColor: Record<Tone, string> = {
  accent: "var(--pl-accent)",
  green: "var(--pl-green)",
  amber: "var(--pl-amber)",
  red: "var(--pl-red)",
  blue: "var(--pl-blue)",
  pink: "var(--pl-pink)",
  teal: "var(--pl-teal)",
  muted: "var(--pl-muted)",
};

/** Page numbers to show: first, last and two either side of the current one. */
export function pageWindow(page: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const keep = new Set([0, count - 1, page - 1, page, page + 1].filter((p) => p >= 0 && p < count));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(null);
    out.push(p);
  });
  return out;
}
