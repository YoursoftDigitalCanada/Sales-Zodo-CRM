import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { toneColor, vars, type Tone } from "./utils";

/**
 * Chip tinted with any colour, for things that carry their own colour
 * (pipeline stages, tags, lead sources). Fixed status tones use `<Badge>`.
 */
export function ColorChip({ color, children, dot = true, className }: { color: string; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn("pl-color-chip", className)} style={vars({ "--sc": color })}>
      {dot ? <i aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Thin progress bar in any colour (template `.progress.thin`). `value` is 0–100. */
export function ColorBar({ value, color = "var(--pl-accent)", label, className }: { value: number; color?: string; label?: string; className?: string }) {
  const v = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <span className={cn("pl-color-bar", className)} style={vars({ "--sc": color })} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <i style={{ width: `${v}%` }} />
    </span>
  );
}

export type StepItem = { id: string; label: ReactNode };

type StepperProps = {
  steps: StepItem[];
  /** Id of the current step; earlier steps show as done. */
  current: string | null;
  /** Finished outcome colours every bar: green for won, red for lost. */
  outcome?: "won" | "lost";
  /** Makes the other steps clickable. */
  onSelect?: (id: string) => void;
  label?: string;
};

/** Stage stepper (template modals.css `.stepper`): one bar per step, filled up to the current one. */
export function Stepper({ steps, current, outcome, onSelect, label = "Stage" }: StepperProps) {
  const currentIndex = steps.findIndex((s) => s.id === current);
  return (
    <div className={cn("pl-stepper", outcome && `is-${outcome}`)} style={vars({ "--n": steps.length })} aria-label={label}>
      {steps.map((step, index) => {
        const done = Boolean(outcome) || (currentIndex >= 0 && index <= currentIndex);
        const isCur = step.id === current;
        const className = cn("pl-step", done && "is-done", isCur && "is-cur");
        const style = vars({ "--i": index });
        return onSelect && !isCur ? (
          <button key={step.id} type="button" className={className} style={style} onClick={() => onSelect(step.id)}>
            <i />
            {step.label}
          </button>
        ) : (
          <span key={step.id} className={className} style={style} aria-current={isCur ? "step" : undefined}>
            <i />
            {step.label}
          </span>
        );
      })}
    </div>
  );
}

/** Inline message banner: errors, warnings, info (soft tone fill, optional action). */
export function Notice({ tone = "red", children, action, className }: { tone?: Extract<Tone, "red" | "amber" | "blue" | "green" | "accent">; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === "red" ? "alert" : "status"} className={cn("pl-notice", className)} style={vars({ "--nc": toneColor[tone] })}>
      <span>{children}</span>
      {action}
    </div>
  );
}
