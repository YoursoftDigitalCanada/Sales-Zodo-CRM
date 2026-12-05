import { useCallback, useEffect, useState } from "react";
import { Activity, LogIn, LogOut, RefreshCw, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAuditLogs, type AuditLogItem } from "@/features/settings/services/settings-service";
import { UserSessionHistory } from "./UserSessionHistory";

type ActivityState =
  | { status: "loading"; logs: AuditLogItem[] }
  | { status: "ready"; logs: AuditLogItem[] }
  | { status: "error"; logs: AuditLogItem[] };

export function UserRecentActivity({ userId, formatTime, canViewSessionHistory = false }: { userId: string; formatTime: (value: string) => string; canViewSessionHistory?: boolean }) {
  const [state, setState] = useState<ActivityState>({ status: "loading", logs: [] });
  const [retryCount, setRetryCount] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);

  const load = useCallback(async (isCurrent: () => boolean) => {
    setState({ status: "loading", logs: [] });
    try {
      const logs = await getAuditLogs({ userId, page: 1, limit: 10, sortBy: "createdAt", sortOrder: "desc" });
      if (isCurrent()) {
        setState({ status: "ready", logs });
        setPage(1);
        setHasMore(logs.length === 10);
      }
    } catch {
      if (isCurrent()) setState({ status: "error", logs: [] });
    }
  }, [userId]);

  useEffect(() => {
    let current = true;
    void load(() => current);
    return () => { current = false; };
  }, [load, retryCount]);

  const loadMore = async () => {
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const nextPage = page + 1;
      const logs = await getAuditLogs({ userId, page: nextPage, limit: 10, sortBy: "createdAt", sortOrder: "desc" });
      setState((current) => current.status === "ready" ? { status: "ready", logs: [...current.logs, ...logs] } : current);
      setPage(nextPage);
      setHasMore(logs.length === 10);
    } catch {
      setLoadMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  return <div className="space-y-4">
    {canViewSessionHistory && <UserSessionHistory userId={userId} />}
    <h3 className="font-semibold text-foreground">Recent Activity</h3>
    {state.status === "loading" && <p className="py-8 text-center text-muted-foreground">Loading activity...</p>}
    {state.status === "error" && <div className="py-6 text-center text-sm text-muted-foreground">
      <p>Could not load activity.</p>
      <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setRetryCount((count) => count + 1)}>
        <RefreshCw size={14} className="mr-2" />Retry
      </Button>
    </div>}
    {state.status === "ready" && state.logs.length === 0 && <p className="py-8 text-center text-muted-foreground">No activity recorded yet</p>}
    {state.status === "ready" && state.logs.length > 0 && <div className="space-y-3">
      {state.logs.map((log) => <div key={log.id} className="flex items-start gap-4 rounded-md bg-background p-4">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md bg-primary/10">
          {log.action === "LOGIN" ? <LogIn size={18} className="text-primary" />
            : log.action === "LOGOUT" ? <LogOut size={18} className="text-muted-foreground" />
              : log.action === "UPDATE" ? <UserCog size={18} className="text-warning" />
                : <Activity size={18} className="text-muted-foreground" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{log.description}</p>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>{formatTime(log.createdAt)}</span>
            {log.module && <span>Module: {log.module}</span>}
            {log.ipAddress && <span>IP: {log.ipAddress}</span>}
          </div>
        </div>
      </div>)}
    </div>}
    {loadMoreError && <p role="alert" className="text-sm text-destructive">Could not load more activity. Try again.</p>}
    {state.status === "ready" && hasMore && <Button type="button" variant="outline" size="sm" disabled={loadingMore} onClick={() => void loadMore()}>
      {loadingMore ? "Loading..." : "Load more activity"}
    </Button>}
  </div>;
}
