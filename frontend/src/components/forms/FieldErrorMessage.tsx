import * as React from "react";
import { X, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

type FieldErrorMessageProps = React.HTMLAttributes<HTMLDivElement> & {
  message?: React.ReactNode;
  onDismiss?: () => void;
};

const FieldErrorMessage = React.forwardRef<HTMLDivElement, FieldErrorMessageProps>(
  ({ className, message, onDismiss, ...props }, ref) => {
    if (!message) {
      return null;
    }

    return (
      <div
        ref={ref}
        role="alert"
        className={cn(
          "mt-1.5 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs font-medium text-destructive",
          className,
        )}
        {...props}
      >
        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <div className="min-w-0 flex-1 leading-5">{message}</div>
        {onDismiss ? (
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={onDismiss}
            className="shrink-0 rounded-sm p-0.5 text-destructive transition-colors hover:bg-destructive/15 hover:text-destructive"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    );
  },
);

FieldErrorMessage.displayName = "FieldErrorMessage";

export default FieldErrorMessage;
