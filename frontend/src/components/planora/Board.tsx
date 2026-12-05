import { createContext, useContext, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, Clock, LayoutGrid, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { vars } from "./utils";

type BoardDrag = {
  dragId: string | null;
  overLane: string | null;
  setDragId: (id: string | null) => void;
  setOverLane: (id: string | null) => void;
};

const BoardContext = createContext<BoardDrag | null>(null);

/**
 * Planora kanban (template Deals `.lanes`). Lanes scroll sideways; cards can be
 * dragged between lanes when the lane has `onDropItem`.
 */
export function Board({ children, className }: { children: ReactNode; className?: string }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<string | null>(null);
  const value = useMemo(() => ({ dragId, overLane, setDragId, setOverLane }), [dragId, overLane]);
  return (
    <BoardContext.Provider value={value}>
      <div className={cn("pl-lanes", className)}>{children}</div>
    </BoardContext.Provider>
  );
}

type BoardLaneProps = {
  id: string;
  title: ReactNode;
  /** Stage colour for the top bar and dot; any CSS colour or token. */
  color?: string;
  count?: number;
  /** Right side of the head, e.g. the lane's total value. */
  total?: ReactNode;
  /** Called with the dragged card's id when a card is dropped here. */
  onDropItem?: (itemId: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  emptyLabel?: string;
  emptyIcon?: LucideIcon;
  index?: number;
  children?: ReactNode;
  className?: string;
};

export function BoardLane({
  id,
  title,
  color = "var(--pl-accent)",
  count,
  total,
  onDropItem,
  onAdd,
  addLabel = "Add",
  emptyLabel = "Nothing here yet",
  emptyIcon: EmptyIcon = LayoutGrid,
  index = 0,
  children,
  className,
}: BoardLaneProps) {
  const board = useContext(BoardContext);
  const dragging = Boolean(board?.dragId);
  const over = board?.overLane === id;
  const hasItems = Array.isArray(children) ? children.some(Boolean) : Boolean(children);
  return (
    <section
      className={cn("pl-lane", dragging && onDropItem && "is-armed", over && "is-over", className)}
      style={vars({ "--sc": color, "--i": index })}
      onDragOver={(event) => {
        if (!board?.dragId || !onDropItem) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (board.overLane !== id) board.setOverLane(id);
      }}
      onDragLeave={(event) => {
        if (!board || event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        if (board.overLane === id) board.setOverLane(null);
      }}
      onDrop={(event) => {
        if (!board || !onDropItem) return;
        event.preventDefault();
        const itemId = event.dataTransfer.getData("text/plain") || board.dragId;
        board.setDragId(null);
        board.setOverLane(null);
        if (itemId) onDropItem(itemId);
      }}
    >
      <header className="pl-lane-head">
        <span className="pl-lane-name">
          <i />
          <span>{title}</span>
          {count != null ? <em>{count}</em> : null}
        </span>
        {total != null ? <b>{total}</b> : null}
      </header>
      <div className="pl-lane-body">
        {children}
        {!hasItems ? (
          <div className="pl-lane-empty">
            <EmptyIcon />
            {dragging && onDropItem ? "Drop here" : emptyLabel}
          </div>
        ) : null}
      </div>
      {onAdd ? (
        <button type="button" className="pl-lane-add" onClick={onAdd}>
          <Plus strokeWidth={2.4} /> {addLabel}
        </button>
      ) : null}
    </section>
  );
}

type BoardCardProps = {
  id: string;
  children: ReactNode;
  onOpen?: () => void;
  /** Allow dragging to another lane (needs a lane with `onDropItem`). */
  draggable?: boolean;
  index?: number;
  label?: string;
  className?: string;
};

/** Planora `.dcard` shell; fill it with BoardCardTop / BoardCardMid / BoardCardFoot or your own rows. */
export function BoardCard({ id, children, onOpen, draggable = false, index = 0, label, className }: BoardCardProps) {
  const board = useContext(BoardContext);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!onOpen || (event.key !== "Enter" && event.key !== " ")) return;
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <article
      className={cn("pl-bcard", board?.dragId === id && "is-drag", className)}
      style={vars({ "--i": index })}
      draggable={draggable}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
        board?.setDragId(id);
      }}
      onDragEnd={() => {
        board?.setDragId(null);
        board?.setOverLane(null);
      }}
    >
      {children}
    </article>
  );
}

/** Logo/avatar, title and subtitle, plus an optional menu on the right. */
export function BoardCardTop({ media, title, sub, menu }: { media?: ReactNode; title: ReactNode; sub?: ReactNode; menu?: ReactNode }) {
  return (
    <div className="pl-bcard-top">
      {media}
      <span className="pl-bcard-title">
        <strong>{title}</strong>
        {sub ? <small>{sub}</small> : null}
      </span>
      {menu ? (
        <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
          {menu}
        </span>
      ) : null}
    </div>
  );
}

/** Big value on the left, small meta (e.g. probability) on the right. */
export function BoardCardMid({ value, meta }: { value: ReactNode; meta?: ReactNode }) {
  return (
    <div className="pl-bcard-mid">
      <b>{value}</b>
      {meta ? <small>{meta}</small> : null}
    </div>
  );
}

export function BoardCardFoot({ children }: { children: ReactNode }) {
  return <div className="pl-bcard-foot">{children}</div>;
}

/** Due-date pill: amber within a week, red when late (template `.dcard-close`). */
export function DueChip({ date, now = new Date(), done = false, label }: { date: Date | string | null | undefined; now?: Date; done?: boolean; label?: ReactNode }) {
  if (!date) return null;
  const when = new Date(date);
  if (Number.isNaN(when.getTime())) return null;
  const day = 86_400_000;
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(when) - start(now)) / day);
  const text = label ?? (done ? when.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : days < 0 ? `${-days}d late` : days === 0 ? "Today" : `${days}d left`);
  const late = !done && days < 0;
  const soon = !done && days >= 0 && days <= 7;
  const Icon = late ? AlertCircle : Clock;
  return (
    <span className={cn("pl-due", late && "is-late", soon && "is-soon")}>
      <Icon />
      {text}
    </span>
  );
}
