import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { toneColor, vars, z, type Tone } from "./utils";

type EntityDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Accessible title; also shown in the head unless `head` is given. */
  title: string;
  /** Small line above the title, e.g. "Deal · Proposal stage". */
  kicker?: ReactNode;
  /** Logo or avatar left of the title. */
  media?: ReactNode;
  /** Replace the default head entirely. */
  head?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Template px; the template uses 460. */
  width?: number;
};

/**
 * Planora record drawer (template `Drawer` + `.dr-*`): the side panel for a
 * lead, contact, deal, invoice… Use DetailGrid, DrawerSection and ActivityFeed
 * inside so every record reads the same way.
 */
export function EntityDrawer({ open, onOpenChange, title, kicker, media, head, children, footer, width = 460 }: EntityDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="flex flex-col outline-none sm:max-w-none"
        style={{ width: `min(${z(width)}, calc(100% - 1.5rem))` }}
        // Focus the panel, not its first button, so no focus ring flashes on open.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        {head ?? (
          <div className="pl-dr-head">
            {media}
            <span>
              {kicker ? <small>{kicker}</small> : null}
              <SheetTitle asChild>
                <h3>{title}</h3>
              </SheetTitle>
            </span>
          </div>
        )}
        {head ? <SheetTitle className="sr-only">{title}</SheetTitle> : null}
        <SheetDescription className="sr-only">{title} details</SheetDescription>
        <div className="mt-[calc(18px*var(--pl-z))] min-h-0 flex-1">{children}</div>
        {footer ? <SheetFooter className="mt-[calc(18px*var(--pl-z))]">{footer}</SheetFooter> : null}
      </SheetContent>
    </Sheet>
  );
}

/** Big headline value with something on the right (stage chip, ring…). */
export function DrawerValue({ value, aside }: { value: ReactNode; aside?: ReactNode }) {
  return (
    <div className="pl-dr-value">
      <strong>{value}</strong>
      {aside}
    </div>
  );
}

export type DetailItem = { label: ReactNode; value: ReactNode; note?: ReactNode; wide?: boolean };

/** Soft panel of label/value pairs, two per row (template `.dr-grid`). */
export function DetailGrid({ items, className }: { items: DetailItem[]; className?: string }) {
  return (
    <dl className={cn("pl-dr-grid", className)}>
      {items.map((item, i) => (
        <div key={i} className={item.wide ? "is-wide" : undefined}>
          <dt>{item.label}</dt>
          <dd>
            {item.value ?? "—"}
            {item.note ? <small className="block text-[length:var(--pl-fs-xs)] font-medium text-pl-muted">{item.note}</small> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Row of equal-width buttons, e.g. Email / Call / Create deal. */
export function DrawerActions({ children }: { children: ReactNode }) {
  return <div className="pl-dr-actions">{children}</div>;
}

export function DrawerSection({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h4 className="pl-dr-title">{title}</h4>
        {action}
      </div>
      {children}
    </section>
  );
}

export type FeedItem = { id: string | number; icon: LucideIcon; tone?: Tone; title: ReactNode; meta?: ReactNode };

/** Compact activity list with tinted icons (template `.mini-feed`). */
export function ActivityFeed({ items }: { items: FeedItem[] }) {
  return (
    <ul className="pl-feed">
      {items.map(({ id, icon: Icon, tone = "accent", title, meta }) => (
        <li key={id}>
          <span className="pl-feed-ic" style={vars({ "--fc": toneColor[tone] })}>
            <Icon />
          </span>
          <span className="min-w-0">
            {title}
            {meta ? <small>{meta}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
