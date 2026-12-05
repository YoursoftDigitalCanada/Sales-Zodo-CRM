import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { z } from "./utils";

type RingProps = {
  /** 0–1. */
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  className?: string;
};

/** Planora `.ring`: progress arc with content in the middle. Sizes are template px. */
export function Ring({ value, size = 96, stroke = 9, color = "var(--pl-accent)", track = "var(--pl-soft-2)", children, className }: RingProps) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <span className={cn("pl-ring", className)} style={{ width: z(size), height: z(size) }}>
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          className="pl-ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
        />
      </svg>
      {children ? <span className="pl-ring-body">{children}</span> : null}
    </span>
  );
}
