import * as React from "react";

import { cn } from "@/lib/utils";

// Planora `.input` (Dashboard 26 ui.css): soft fill, accent border + glow on focus.
const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-[var(--pl-h-field)] px-[calc(15px*var(--pl-z))] py-0 w-full rounded-[var(--pl-rz-btn)] border-[1.5px] border-transparent bg-pl-soft text-[length:var(--pl-fs)] text-pl-ink transition-[border-color,background-color,box-shadow] duration-200 placeholder:text-pl-muted hover:bg-pl-soft-2 focus-visible:border-pl-accent focus-visible:bg-pl-card focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--pl-accent)_14%,transparent)] disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-pl-red file:border-0 file:bg-transparent file:text-[length:var(--pl-fs)] file:font-semibold file:text-pl-ink",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
