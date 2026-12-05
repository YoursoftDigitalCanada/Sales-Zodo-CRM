import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon?: LucideIcon;
  title: ReactNode;
  body?: ReactNode;
  /** A small button, e.g. "Clear filters" or "Add contact". */
  action?: ReactNode;
  className?: string;
};

/** Planora `.empty`: accent icon tile, title, one helpful line and an action. */
export function EmptyState({ icon: Icon = Inbox, title, body, action, className }: EmptyStateProps) {
  return (
    <div className={cn("pl-empty", className)}>
      <span className="pl-empty-ic">
        <Icon />
      </span>
      <strong>{title}</strong>
      {body ? <p>{body}</p> : null}
      {action ? <div className="pl-empty-action">{action}</div> : null}
    </div>
  );
}
