import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Planora `.btn` (Dashboard 26 ui.css). Sizes are template px × --pl-z, so a
// button matches the template at every breakpoint. hero / accent / heroOutline /
// darkOutline belong to the public marketing pages and keep their own look.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-[650] tracking-[-0.1px] transition-[transform,background-color,box-shadow,color,opacity] duration-200 ease-pl-spring hover:-translate-y-px active:translate-y-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-[var(--pl-icon)] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-pl-accent text-white shadow-accent hover:bg-pl-accent-deep",
        solid: "bg-pl-solid text-pl-on-solid shadow-[0_10px_22px_-12px_rgba(20,24,54,0.6)] hover:shadow-[0_14px_26px_-12px_rgba(20,24,54,0.7)]",
        destructive: "bg-pl-red text-white hover:brightness-95",
        outline: "bg-pl-card text-pl-ink-2 shadow-[inset_0_0_0_1.5px_var(--pl-line-2)] hover:text-pl-accent hover:shadow-[inset_0_0_0_1.5px_var(--pl-accent-line)]",
        secondary: "bg-pl-soft-2 text-pl-ink hover:bg-pl-soft-3",
        ghost: "bg-transparent text-pl-ink-2 hover:bg-pl-soft hover:text-pl-ink",
        link: "h-auto px-0 text-pl-accent underline-offset-4 hover:translate-y-0 hover:underline",
        hero: "rounded-full bg-primary text-primary-foreground shadow-[0_16px_34px_-18px_hsl(var(--primary)/0.55)] hover:bg-brand-active",
        accent: "rounded-full bg-accent text-accent-foreground shadow-[0_16px_34px_-18px_hsl(var(--accent)/0.55)] hover:bg-accent/92",
        heroOutline: "rounded-full border border-border/70 bg-card text-foreground shadow-sm hover:border-accent/35 hover:bg-card",
        darkOutline: "rounded-full border border-section-dark-foreground/15 bg-transparent text-section-dark-foreground hover:bg-section-dark-foreground/10",
      },
      size: {
        default: "h-[var(--pl-h)] rounded-[var(--pl-rz-btn)] px-[calc(20px*var(--pl-z))] text-[length:var(--pl-fs)]",
        sm: "h-[var(--pl-h-sm)] rounded-[var(--pl-rz-btn-sm)] px-[calc(14px*var(--pl-z))] text-[length:var(--pl-fs-sm)]",
        lg: "h-[var(--pl-h-lg)] rounded-[var(--pl-rz-btn-lg)] px-[calc(26px*var(--pl-z))] text-[length:var(--pl-fs-md)]",
        xl: "h-12 rounded-full px-6 text-sm font-semibold",
        icon: "h-[var(--pl-h-select)] w-[var(--pl-h-select)] rounded-[var(--pl-rz-btn)] p-0",
      },
    },
    compoundVariants: [
      // Size classes come after variant classes; keep the marketing pill shape and bare links.
      { variant: ["hero", "accent", "heroOutline", "darkOutline"], className: "rounded-full" },
      { variant: "link", className: "h-auto px-0" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
