import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "@/lib/utils";

// Planora `.seg` (Dashboard 26 ui.css): soft track, white raised active tab.
const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex h-auto items-center justify-center gap-[2px] rounded-[var(--pl-rz-seg)] bg-pl-soft p-[calc(4px*var(--pl-z))] text-pl-muted",
      className,
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    type="button"
    className={cn(
      "inline-flex h-[var(--pl-h-seg)] items-center justify-center gap-[calc(7px*var(--pl-z))] whitespace-nowrap rounded-[var(--pl-rz-seg-item)] px-[calc(14px*var(--pl-z))] text-[length:var(--pl-fs-sm)] font-semibold text-pl-muted transition-[color,background-color,box-shadow] duration-300 hover:text-pl-ink-2 data-[state=active]:bg-pl-card data-[state=active]:text-pl-ink data-[state=active]:shadow-[0_2px_8px_-2px_rgba(30,30,80,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-[var(--pl-icon)]",
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-[calc(16px*var(--pl-z))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent focus-visible:ring-offset-2",
      className,
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
