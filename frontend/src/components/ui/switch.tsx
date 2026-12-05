import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";

import { cn } from "@/lib/utils";

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "peer relative inline-flex h-[calc(26px*var(--pl-z))] w-[calc(44px*var(--pl-z))] shrink-0 cursor-pointer items-center rounded-full border-0 transition-colors duration-300 data-[state=checked]:bg-pl-accent data-[state=unchecked]:bg-pl-soft-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-[calc(20px*var(--pl-z))] w-[calc(20px*var(--pl-z))] rounded-full bg-white shadow-[0_2px_6px_rgba(20,24,54,0.22)] ring-0 transition-transform duration-[350ms] ease-pl-spring data-[state=checked]:translate-x-[calc(21px*var(--pl-z))] data-[state=unchecked]:translate-x-[calc(3px*var(--pl-z))]",
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };
