import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Planora `.chip` (Dashboard 26 ui.css): 26px tall, 8px corners, tinted fill.
// Status variants use the template's soft status pairs (colour + -bg).
const badgeVariants = cva(
  "inline-flex h-[var(--pl-h-chip)] items-center gap-[calc(6px*var(--pl-z))] whitespace-nowrap rounded-[var(--pl-rz-chip)] border-0 px-[calc(11px*var(--pl-z))] text-[length:var(--pl-fs-xs)] font-[650] leading-none transition-colors focus:outline-none focus:ring-2 focus:ring-pl-accent focus:ring-offset-2 [&_svg]:size-[calc(13px*var(--pl-z))]",
  {
    variants: {
      variant: {
        default: "bg-pl-accent text-white",
        secondary: "bg-pl-soft text-pl-ink-2",
        destructive: "bg-pl-red-bg text-pl-red",
        outline: "bg-pl-card text-pl-ink-2 shadow-[inset_0_0_0_1.5px_var(--pl-line-2)]",
        brand: "bg-pl-accent-soft text-pl-accent",
        success: "bg-pl-green-bg text-pl-green",
        warning: "bg-pl-amber-bg text-[color-mix(in_srgb,var(--pl-amber)_80%,var(--pl-ink))]",
        info: "bg-pl-blue-bg text-pl-blue",
        pink: "bg-pl-pink-bg text-pl-pink",
        teal: "bg-pl-teal-bg text-pl-teal",
        muted: "bg-pl-soft text-pl-muted",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {
  /** Leading status dot in the chip colour (template `.chip-dot`). */
  dot?: boolean;
}

function Badge({ className, variant, dot = false, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {dot ? <span className="pl-chip-dot" aria-hidden /> : null}
      {children}
    </div>
  );
}

export { Badge, badgeVariants };
