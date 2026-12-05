import * as React from "react";

import { cn } from "@/lib/utils";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[calc(96px*var(--pl-z))] px-[calc(15px*var(--pl-z))] py-[calc(12px*var(--pl-z))] leading-[1.5] w-full rounded-[var(--pl-rz-btn)] border-[1.5px] border-transparent bg-pl-soft text-[length:var(--pl-fs)] text-pl-ink transition-[border-color,background-color,box-shadow] duration-200 placeholder:text-pl-muted hover:bg-pl-soft-2 focus-visible:border-pl-accent focus-visible:bg-pl-card focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--pl-accent)_14%,transparent)] disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-pl-red",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
