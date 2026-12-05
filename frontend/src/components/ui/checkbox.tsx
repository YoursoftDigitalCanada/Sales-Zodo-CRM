import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      "peer grid h-[calc(20px*var(--pl-z))] w-[calc(20px*var(--pl-z))] shrink-0 place-items-center rounded-[var(--pl-rz-check)] border-0 bg-transparent shadow-[inset_0_0_0_1.7px_var(--pl-faint)] transition-[background-color,box-shadow,transform] duration-200 ease-pl-spring hover:shadow-[inset_0_0_0_1.7px_var(--pl-accent)] active:scale-[0.88] data-[state=checked]:bg-pl-accent data-[state=checked]:text-white data-[state=checked]:shadow-none data-[state=indeterminate]:bg-pl-accent data-[state=indeterminate]:text-white data-[state=indeterminate]:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pl-accent focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className={cn("flex items-center justify-center text-current")}>
      <Check className="h-[calc(14px*var(--pl-z))] w-[calc(14px*var(--pl-z))]" strokeWidth={3} />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
