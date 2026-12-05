import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A titled group of fields inside a long form: the template's section label
 * (small caps, muted) over a two-column `.field-row` grid. Children that
 * should span both columns take `className="md:col-span-2"`.
 */
export function FormSection({
  title,
  hint,
  children,
  className,
  columns = 2,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  columns?: 1 | 2 | 3;
}) {
  return (
    <section className={cn("pl-form-section", className)}>
      <header className="pl-form-section-head">
        <h3>{title}</h3>
        {hint ? <p>{hint}</p> : null}
      </header>
      <div
        className={cn(
          "grid gap-x-[calc(14px*var(--pl-z))] gap-y-[calc(16px*var(--pl-z))]",
          columns === 2 && "md:grid-cols-2",
          columns === 3 && "md:grid-cols-3",
        )}
      >
        {children}
      </div>
    </section>
  );
}
