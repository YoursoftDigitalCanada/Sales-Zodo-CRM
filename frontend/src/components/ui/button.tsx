import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] text-[13px] font-semibold tracking-[-0.01em] ring-offset-background transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.25)] hover:bg-brand-active active:translate-y-px",
        destructive: "bg-destructive text-destructive-foreground shadow-[0_1px_2px_hsl(var(--destructive)/0.25)] hover:bg-destructive/90",
        outline: "border border-border bg-card text-foreground hover:border-primary/30 hover:bg-brand-hover hover:text-brand-active",
        secondary: "border border-border bg-secondary text-secondary-foreground hover:bg-sunken",
        ghost: "text-muted-foreground hover:bg-brand-hover hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
        hero: "rounded-full bg-primary text-primary-foreground shadow-[0_16px_34px_-18px_hsl(var(--primary)/0.55)] hover:bg-brand-active",
        accent: "rounded-full bg-accent text-accent-foreground shadow-[0_16px_34px_-18px_hsl(var(--accent)/0.55)] hover:bg-accent/92",
        heroOutline: "rounded-full border border-border/70 bg-card text-foreground shadow-sm hover:border-accent/35 hover:bg-card",
        darkOutline: "rounded-full border border-section-dark-foreground/15 bg-transparent text-section-dark-foreground hover:bg-section-dark-foreground/10",
      },
      size: {
        default: "h-9 px-3.5 py-2",
        sm: "h-8 rounded-[10px] px-3 text-[12.5px]",
        lg: "h-10 rounded-[10px] px-5",
        xl: "h-12 rounded-full px-6 text-sm font-semibold",
        icon: "h-9 w-9",
      },
    },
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
