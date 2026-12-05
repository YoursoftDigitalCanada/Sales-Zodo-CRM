import type { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Row of search, filters and view controls above a table or board (template `.toolbar`). */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("pl-toolbar", className)}>{children}</div>;
}

/** Pushes the following toolbar items to the right. */
export function ToolbarSpacer() {
  return <span className="pl-grow" />;
}

type SearchFieldProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  "aria-label"?: string;
};

/** Template `.search-input`: soft field with a clear button. */
export function SearchField({ value, onChange, placeholder = "Search…", className, autoFocus, ...rest }: SearchFieldProps) {
  return (
    <label className={cn("pl-search", className)}>
      <Search aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={rest["aria-label"] ?? placeholder}
      />
      {value ? (
        <button type="button" onClick={() => onChange("")} aria-label="Clear search">
          <X size={14} strokeWidth={2.4} />
        </button>
      ) : null}
    </label>
  );
}

/** Active filter shown as a removable accent chip. */
export function FilterChip({ children, onRemove, media }: { children: ReactNode; onRemove: () => void; media?: ReactNode }) {
  return (
    <button type="button" className="pl-filter-chip" onClick={onRemove}>
      {media}
      {children}
      <X strokeWidth={2.4} aria-label="Remove filter" />
    </button>
  );
}

/** Count pill for tabs and segmented controls; turns accent when its tab is active. */
export function Count({ children }: { children: ReactNode }) {
  return <em className="pl-count">{children}</em>;
}

/** Accent bar that replaces the toolbar while rows are selected (template `.bulkbar`). */
export function BulkBar({ count, children, onClear }: { count: number; children?: ReactNode; onClear?: () => void }) {
  if (!count) return null;
  return (
    <div className="pl-bulkbar" role="region" aria-label="Selection actions">
      <span className="pl-grow">{count} selected</span>
      {children}
      {onClear ? (
        <button type="button" className="pl-pg-nav" onClick={onClear} aria-label="Clear selection">
          <X />
        </button>
      ) : null}
    </div>
  );
}
