import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getTransactionTimeline } from "@/features/bookkeeping/services/bookkeeping-service";
import { Loader2, GitCommit, Search, Sparkles, Server, CheckCircle2 } from "lucide-react";

export function DecisionTimelineDialog({ transactionId, open, onOpenChange }: { transactionId: string | null, open: boolean, onOpenChange: (open: boolean) => void }) {
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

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
  }, [open, transactionId]);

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
            Could not load the timeline for this transaction. Close and try again.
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
                    <time className="text-xs text-muted-foreground font-mono">{new Date(event.timestamp).toLocaleTimeString()}</time>
                  </div>
                  <div className="text-xs text-muted-foreground bg-subtle p-2 rounded-lg mt-2 overflow-x-auto border border-sunken">
                    <pre className="font-mono text-[10px]">
                      {JSON.stringify(event.details, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
