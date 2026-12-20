import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getTransactionTimeline } from "@/features/bookkeeping/services/bookkeeping-service";
import { Loader2, GitCommit, Search, Sparkles, Server, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";

function humanizeKey(key: string) {
  return key.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

function formatDetailValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number" || typeof value === "string") return String(value);
  if (Array.isArray(value)) return value.map(formatDetailValue).join(", ") || "-";
  return JSON.stringify(value);
}

/** Readable key/value list for an event's details, instead of a raw JSON dump. */
function EventDetails({ details }: { details: unknown }) {
  if (details === null || details === undefined) return null;
  if (typeof details !== "object" || Array.isArray(details)) {
    return <p className="text-xs text-muted-foreground mt-2 break-words">{formatDetailValue(details)}</p>;
  }
  const entries = Object.entries(details as Record<string, unknown>);
  if (!entries.length) return null;
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border border-sunken bg-subtle p-2 text-xs">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="font-medium text-muted-foreground">{humanizeKey(key)}</dt>
          <dd className="min-w-0 break-words text-foreground">{formatDetailValue(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function formatTimestamp(value: unknown) {
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function DecisionTimelineDialog({ transactionId, open, onOpenChange }: { transactionId: string | null, open: boolean, onOpenChange: (open: boolean) => void }) {
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (open && transactionId) {
      setLoading(true);
      setLoadError(false);
      getTransactionTimeline(transactionId)
        .then(res => setTimeline(res.data || []))
        .catch(err => {
          console.error("Failed to load timeline", err);
          setTimeline([]);
          setLoadError(true);
        })
        .finally(() => setLoading(false));
    } else {
      setTimeline([]);
    }
  }, [open, transactionId, attempt]);

  const getIcon = (eventType: string) => {
    if (eventType.includes("Import")) return <Server className="h-4 w-4 text-muted-foreground" />;
    if (eventType.includes("Duplicate") || eventType.includes("Transfer")) return <Search className="h-4 w-4 text-warning" />;
    if (eventType.includes("Ai")) return <Sparkles className="h-4 w-4 text-primary" />;
    if (eventType.includes("Validated") || eventType.includes("Posted")) return <CheckCircle2 className="h-4 w-4 text-success" />;
    return <GitCommit className="h-4 w-4 text-muted-foreground" />;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-foreground flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            AI Decision Timeline
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Transparent event sourcing log explaining exactly how this transaction was processed.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : loadError ? (
          <div role="alert" className="text-center p-8 text-destructive text-sm">
            <p>Could not load the timeline for this transaction.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </div>
        ) : timeline.length === 0 ? (
          <div className="text-center p-8 text-muted-foreground text-sm">
            No events found for this transaction.
          </div>
        ) : (
          <div className="space-y-6 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-border before:to-transparent mt-4">
            {timeline.map((event, i) => (
              <div key={i} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                <div className="flex items-center justify-center w-10 h-10 rounded-full border-4 border-card bg-sunken text-muted-foreground shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2 z-10 relative">
                  {getIcon(event.event)}
                </div>
                
                <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded-2xl border border-border bg-card shadow-sm transition-all hover:border-primary/30 hover:shadow-md">
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="font-semibold text-sm text-foreground">{event.event.replace("AccountingEvent", "").replace(/([A-Z])/g, ' $1').trim()}</h3>
                    <time dateTime={String(event.timestamp || "")} className="text-xs text-muted-foreground shrink-0 ml-2">{formatTimestamp(event.timestamp)}</time>
                  </div>
                  <EventDetails details={event.details} />
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
