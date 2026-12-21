import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button. Defaults to true when the message talks about deleting or removing. */
  destructive?: boolean;
}

const DESTRUCTIVE = /\b(delete|remove|permanently|discard|revoke|disconnect)\b/i;

function ConfirmHost({
  message,
  options,
  onDone,
}: {
  message: string;
  options: ConfirmOptions;
  onDone: (ok: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<boolean | null>(null);
  const destructive = options.destructive ?? DESTRUCTIVE.test(message);
  const title = options.title ?? (destructive ? "Are you sure?" : "Please confirm");
  const confirmLabel = options.confirmLabel ?? (/\bdelete\b/i.test(message) ? "Delete" : "Confirm");

  useEffect(() => setOpen(true), []);

  /* let the exit animation play before the host unmounts */
  useEffect(() => {
    if (open || result === null) return undefined;
    const t = window.setTimeout(() => onDone(result), 240);
    return () => window.clearTimeout(t);
  }, [open, result, onDone]);

  // The first answer wins: clicking Confirm also makes Radix call onOpenChange(false),
  // which must not overwrite the true that was just chosen.
  const close = (ok: boolean) => {
    setResult((prev) => (prev === null ? ok : prev));
    setOpen(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => (!next ? close(false) : undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => close(false)}>{options.cancelLabel ?? "Cancel"}</AlertDialogCancel>
          <AlertDialogAction
            className={destructive ? buttonVariants({ variant: "destructive" }) : undefined}
            onClick={() => close(true)}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Template-styled replacement for `window.confirm`: resolves true when the
 * user confirms, false on cancel / Escape / clicking outside.
 */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (ok: boolean) => {
      resolve(ok);
      root.unmount();
      host.remove();
    };
    root.render(<ConfirmHost message={message} options={options} onDone={done} />);
  });
}
