import { useEffect, useState } from "react";
import { LogIn, LogOut, MapPin, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getUserSessionHistory, type UserSessionEvent } from "@/features/users/services/users-service";

function formatTimestamp(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown time" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

export function UserSessionHistory({ userId }: { userId: string }) {
  const [events, setEvents] = useState<UserSessionEvent[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(false);
    setEvents([]);
    getUserSessionHistory(userId).then((items) => {
      if (!current) return;
      setEvents(items);
      setHasMore(items.length === 25);
      setPage(1);
    }).catch(() => { if (current) setError(true); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [userId, retryCount]);

  const loadMore = async () => {
    setLoading(true);
    try {
      const items = await getUserSessionHistory(userId, page + 1);
      setEvents((existing) => [...existing, ...items]);
      setPage(page + 1);
      setHasMore(items.length === 25);
      setError(false);
    } catch { setError(true); }
    finally { setLoading(false); }
  };

  return <section className="space-y-3">
    <h3 className="font-semibold text-foreground">Sign-in and sign-out history</h3>
    <p className="text-xs text-muted-foreground">Times use your device time zone. Location is device-reported when permission was granted; it may be inaccurate or unavailable. Closing a browser does not create a sign-out event.</p>
    {error && <p className="text-sm text-red-600">Could not load session history. <Button type="button" variant="ghost" size="sm" onClick={() => setRetryCount((count) => count + 1)}><RefreshCw size={14} className="mr-1" />Retry</Button></p>}
    {!loading && !error && events.length === 0 && <p className="py-4 text-sm text-muted-foreground">No sign-in or sign-out events recorded yet.</p>}
    {events.map((event) => {
      const location = event.newValues?.location;
      const validLocation = location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude);
      return <div key={event.id} className="flex gap-3 border-b border-border py-3 last:border-0">
        {event.action === "LOGIN" ? <LogIn size={18} className="mt-0.5 shrink-0 text-primary" /> : <LogOut size={18} className="mt-0.5 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 space-y-1 text-sm">
          <p className="font-medium text-foreground">{event.description}</p>
          <p className="text-muted-foreground">{formatTimestamp(event.createdAt)}</p>
          <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin size={13} />{validLocation ? <a href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">{[location.city, location.country].filter(Boolean).join(", ") || "Device location"} ({location.latitude.toFixed(5)}, {location.longitude.toFixed(5)})</a> : "Location unavailable"}</p>
          {event.ipAddress && <p className="text-xs text-muted-foreground">IP: {event.ipAddress}</p>}
        </div>
      </div>;
    })}
    {loading && <p className="text-sm text-muted-foreground">Loading session history...</p>}
    {hasMore && !loading && <Button type="button" variant="outline" size="sm" onClick={() => void loadMore()}>Load more history</Button>}
  </section>;
}
