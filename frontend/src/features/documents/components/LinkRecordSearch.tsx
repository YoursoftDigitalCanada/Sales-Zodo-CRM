import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { searchRecords, type LinkRecordOption } from "./link-record-options";

const SEARCH_PLACEHOLDERS: Record<string, string> = {
  Client: "Search accounts by name",
  Lead: "Search leads by name",
  Deal: "Search deals by name",
  Contact: "Search contacts by name or email",
  Proposal: "Search proposals by number",
  Quote: "Search quotes by number",
  Contract: "Search contracts by number or title",
  Invoice: "Search invoices by number",
};

/** Name search for the record to link, so users don't have to paste a database ID. */
export function LinkRecordSearch({ type, selectedId, onSelect }: { type: string; selectedId: string; onSelect: (option: LinkRecordOption) => void }) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    setTerm("");
    setDebounced("");
  }, [type]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(term.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [term]);

  const enabled = debounced.length >= 2;
  const results = useQuery({
    queryKey: ["documents", "link-search", type, debounced],
    queryFn: () => searchRecords(type, debounced),
    enabled,
    staleTime: 30_000,
  });

  return (
    <div className="space-y-2">
      <Input
        id="document-link-search"
        value={term}
        onChange={(event) => setTerm(event.target.value)}
        placeholder={SEARCH_PLACEHOLDERS[type] || "Search accounts by name"}
        autoComplete="off"
      />
      {enabled ? (
        <div className="max-h-48 overflow-y-auto rounded-md border" role="listbox" aria-label="Matching records">
          {results.isLoading ? <p className="px-3 py-2 text-sm text-muted-foreground">Searching...</p>
            : results.isError ? <p className="px-3 py-2 text-sm text-destructive">Search failed. You can still paste the record ID below.</p>
              : !results.data?.length ? <p className="px-3 py-2 text-sm text-muted-foreground">No matching records.</p>
                : results.data.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="option"
                    aria-selected={option.id === selectedId}
                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-muted ${option.id === selectedId ? "bg-muted font-medium" : ""}`}
                    onClick={() => onSelect(option)}
                  >
                    <span className="block truncate">{option.label}</span>
                    {option.detail ? <span className="block truncate text-xs text-muted-foreground">{option.detail}</span> : null}
                  </button>
                ))}
        </div>
      ) : null}
    </div>
  );
}
