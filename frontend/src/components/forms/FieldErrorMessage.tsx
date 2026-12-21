import * as React from "react";
import { XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

type FieldErrorMessageProps = React.HTMLAttributes<HTMLDivElement> & {
  message?: React.ReactNode;
  /** Kept for callers; the message is a compact inline line and goes away when the field is fixed. */
  onDismiss?: () => void;
};

const FieldErrorMessage = React.forwardRef<HTMLDivElement, FieldErrorMessageProps>(
  ({ className, message, onDismiss: _onDismiss, ...props }, ref) => {
    if (!message) {
      return null;
    }

    return (
      <div
        ref={ref}
        role="alert"
        className={cn(
          "mt-1.5 flex items-start gap-1.5 text-xs font-medium text-destructive",
          className,
        )}
        {...props}
      >
        <XCircle className="mt-[3px] h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 leading-5">{message}</div>
      </div>
    );
  },
);

FieldErrorMessage.displayName = "FieldErrorMessage";

export default FieldErrorMessage;
