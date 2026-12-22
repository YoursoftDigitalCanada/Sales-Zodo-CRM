import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { CalendarDays, Download, FileText, Mail, Pencil, Plus, Settings2, Trash2, Upload, UserPlus, X, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { PL_CLOSE_BTN, PL_MODAL_DESC, PL_MODAL_SURFACE, PL_MODAL_TITLE, PL_VEIL } from "./planora";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      PL_VEIL,
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/* template Forms.jsx: an invalid submit shakes the modal (once per submit) */
let lastShake = 0;
function shakeOnInvalid(event: React.FormEvent<HTMLElement>) {
  const now = Date.now();
  if (now - lastShake < 300) return;
  lastShake = now;
  const el = event.currentTarget;
  el.classList.remove("pl-shake");
  void el.offsetWidth;
  el.classList.add("pl-shake");
  window.setTimeout(() => el.classList.remove("pl-shake"), 400);
}

type DialogContentProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  /** When true, Escape, an outside click and the X ask before throwing away typed input. */
  dirty?: boolean;
  confirmMessage?: string;
};

const DialogContent = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Content>, DialogContentProps>(
  ({ className, children, dirty = false, confirmMessage, onEscapeKeyDown, onPointerDownOutside, ...props }, ref) => {
    // Returns true when closing should go ahead.
    const allowClose = () =>
      !dirty || typeof window === "undefined" || window.confirm(confirmMessage || "Discard your unsaved changes?");
    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            PL_MODAL_SURFACE,
            "pl-dialog fixed left-[50%] top-[50%] z-50 grid w-[calc(100%-2rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-[calc(18px*var(--pl-z))]",
            className,
          )}
          onInvalidCapture={(event) => {
            shakeOnInvalid(event);
            props.onInvalidCapture?.(event);
          }}
          onEscapeKeyDown={(event) => {
            onEscapeKeyDown?.(event);
            if (!event.defaultPrevented && !allowClose()) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            onPointerDownOutside?.(event);
            if (!event.defaultPrevented && !allowClose()) event.preventDefault();
          }}
          {...props}
        >
          {children}
          {/* z-20: stays above sticky dialog heads (e.g. Add Lead's z-10 header band), which hid it (NEW-046). */}
          <DialogPrimitive.Close
            className={cn(PL_CLOSE_BTN, "pl-dialog-x z-20")}
            onClick={(event) => {
              if (!allowClose()) event.preventDefault();
            }}
          >
            <X />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPortal>
    );
  },
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

/** Plain text of a React subtree, used to pick the head icon from the title. */
function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (React.isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return "";
}

const HEAD_ICONS: [RegExp, LucideIcon][] = [
  [/\b(delete|remove|discard|archive|disconnect|cancel)\b/i, Trash2],
  [/\b(edit|update|rename|change|modify|reschedule)\b/i, Pencil],
  [/\b(import|upload)\b/i, Upload],
  [/\b(export|download)\b/i, Download],
  [/\b(email|mail|send|compose|reply|forward)\b/i, Mail],
  [/\b(invite|user|member|employee|contact|team)\b/i, UserPlus],
  [/\b(meeting|event|schedule|calendar|booking|leave)\b/i, CalendarDays],
  [/\b(settings|configure|setup|preferences)\b/i, Settings2],
  [/\b(add|new|create|log)\b/i, Plus],
];

/**
 * Template modal head (.modal-head): icon tile + title + line. Pass `icon` to
 * choose the tile, or `icon={false}` for none; otherwise it follows the title.
 */
const DialogHeader = ({
  className,
  children,
  icon,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { icon?: React.ReactNode | false }) => {
  let tile: React.ReactNode = null;
  if (icon !== false) {
    if (icon) tile = icon;
    else {
      const text = textOf(children);
      const Found = HEAD_ICONS.find(([re]) => re.test(text))?.[1] ?? FileText;
      tile = <Found />;
    }
  }
  return (
    <div className={cn("pl-modal-head pr-[calc(40px*var(--pl-z))] text-left", className)} {...props}>
      {tile ? (
        <span className="pl-modal-ic" aria-hidden="true">
          {tile}
        </span>
      ) : null}
      <div className="flex flex-col gap-[calc(4px*var(--pl-z))]">{children}</div>
    </div>
  );
};
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("pl-modal-foot flex flex-col-reverse gap-[calc(10px*var(--pl-z))] pt-[calc(4px*var(--pl-z))] sm:flex-row sm:justify-end", className)} {...props} />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(PL_MODAL_TITLE, className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn(PL_MODAL_DESC, className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
