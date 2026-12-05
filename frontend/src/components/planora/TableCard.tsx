import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { pageWindow } from "./utils";

type TableCardProps = {
  /** Toolbar, tabs or bulk bar above the table. */
  header?: ReactNode;
  /** The table itself (use components/ui/table). */
  children: ReactNode;
  /** Pager or summary line under the table. */
  footer?: ReactNode;
  className?: string;
};

/**
 * Planora list page body: one card holding the toolbar, the table and the
 * pager (template Contacts `.ct-table-card`). The table scrolls sideways on
 * small screens instead of squashing columns.
 */
export function TableCard({ header, children, footer, className }: TableCardProps) {
  return (
    <Card className={cn("pl-table-card", className)}>
      {header}
      <div className="pl-table-wrap">{children}</div>
      {footer}
    </Card>
  );
}

type PagerProps = {
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  total?: number;
  pageSize?: number;
  /** Shown instead of "Showing a–b of n", e.g. a summary of the rows. */
  summary?: ReactNode;
};

/** Template `.pager`: range on the left, numbered pages on the right. Pages are 0-based. */
export function Pager({ page, pageCount, onPage, total, pageSize, summary }: PagerProps) {
  const from = total && pageSize ? page * pageSize + 1 : 0;
  const to = total && pageSize ? Math.min(total, (page + 1) * pageSize) : 0;
  const pages = pageWindow(page, pageCount);
  return (
    <div className="pl-pager">
      <span>
        {summary ??
          (total ? (
            <>
              Showing <b>{from}</b>–<b>{to}</b> of <b>{total}</b>
            </>
          ) : null)}
      </span>
      {pageCount > 1 ? (
        <div className="pl-pager-btns">
          <button type="button" className="pl-pg-nav" disabled={page <= 0} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <ChevronLeft />
          </button>
          {pages.map((p, i) =>
            p === null ? (
              <span key={`gap-${i}`} className="pl-pg" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={cn("pl-pg", p === page && "is-on")}
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
              >
                {p + 1}
              </button>
            ),
          )}
          <button type="button" className="pl-pg-nav" disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)} aria-label="Next page">
            <ChevronRight />
          </button>
        </div>
      ) : null}
    </div>
  );
}
