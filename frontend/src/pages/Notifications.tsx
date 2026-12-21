// Ported from the Planora template (pages/Activity.jsx). Keep in step with the
// template; notifications, counts and actions come from the CRM.
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import Icon from "@/components/planora/tpl/Icon";
import { Avatar, Card, CardHead, Checkbox, Chip, CountUp, Empty, PageHead, Progress, SearchInput, Segmented, Select } from "@/components/planora/tpl/ui";
import { Bars, MultiRing } from "@/components/planora/tpl/Charts";
import { DAYS_LONG, ago, cx, dateLong, hueOf, sameDay, sum } from "@/components/planora/tpl/format";
import { useNow } from "@/components/planora/tpl/hooks";
import { downloadCsv } from "@/components/planora/tpl/files";
import { useToast } from "@/components/ui/use-toast";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import {
  getNotificationPage,
  getNotificationCounts,
  markNotificationAsRead,
  markManyAsRead,
  markAllAsRead,
  deleteNotification as deleteNotificationApi,
} from "@/features/notifications";
import { resolveNotificationTarget } from "@/features/notifications/utils/notification-navigation";
import "./notifications-page.css";

interface Notification {
  id: string;
  type: "info" | "success" | "warning" | "error" | "message" | "task" | "deal" | "calendar" | "system" | "mention";
  title: string;
  message: string;
  timestamp: string;
  time: number;
  read: boolean;
  actionUrl?: string;
  actionLabel?: string;
  metadata?: Record<string, unknown>;
  sender?: { name: string; avatar?: string };
}

/* how each CRM notification type is drawn */
const LOOK: Record<string, { label: string; icon: string; tone: string; color: string }> = {
  info: { label: "Info", icon: "info", tone: "blue", color: "var(--blue)" },
  success: { label: "Success", icon: "checkCircle", tone: "green", color: "var(--green)" },
  warning: { label: "Warning", icon: "flag", tone: "amber", color: "var(--amber)" },
  error: { label: "Error", icon: "info", tone: "red", color: "var(--red)" },
  message: { label: "Message", icon: "chat", tone: "", color: "var(--accent)" },
  task: { label: "Task", icon: "note", tone: "amber", color: "var(--amber)" },
  deal: { label: "Deal", icon: "dollar", tone: "green", color: "var(--green)" },
  calendar: { label: "Calendar", icon: "calendar", tone: "blue", color: "var(--blue)" },
  system: { label: "System", icon: "gear", tone: "pink", color: "var(--pink)" },
  mention: { label: "Mention", icon: "users", tone: "", color: "var(--accent)" },
};

/* server-side type filter (the API filters by these values) */
const TYPES = [
  { value: "INFO", label: "Info", icon: "info", color: "var(--blue)", key: "info" },
  { value: "SUCCESS", label: "Success", icon: "checkCircle", color: "var(--green)", key: "success" },
  { value: "WARNING", label: "Warning", icon: "flag", color: "var(--amber)", key: "warning" },
  { value: "ERROR", label: "Error", icon: "info", color: "var(--red)", key: "error" },
  { value: "SYSTEM", label: "System", icon: "bolt", color: "var(--pink)", key: "system" },
];
const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const LIVE_MS = 60000;

const dayLabel = (ts: number, now: number) => {
  const d = new Date(ts);
  const today = new Date(now);
  const yest = new Date(now - 86400000);
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, yest)) return "Yesterday";
  return `${DAYS_LONG[d.getDay()]}, ${dateLong(ts)}`;
};

/** Normalise an API record into the local Notification shape */
const normalise = (n: Record<string, any>): Notification => {
  const timestamp = n.createdAt ?? n.timestamp ?? new Date().toISOString();
  const time = new Date(timestamp).getTime();
  return {
    id: n.id,
    type: (typeof n.type === "string" && n.type.toLowerCase() in LOOK ? n.type.toLowerCase() : "info") as Notification["type"],
    title: n.title ?? "",
    message: n.message ?? n.description ?? "",
    timestamp,
    time: Number.isFinite(time) ? time : Date.now(),
    read: n.isRead ?? n.read ?? false,
    actionUrl: resolveNotificationTarget({ actionUrl: n.actionUrl, link: n.link, metadata: n.metadata }),
    actionLabel: n.actionLabel,
    metadata: n.metadata,
    sender: n.sender,
  };
};

function notificationErrorMessage(error: unknown, fallback: string) {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string };
  return candidate.response?.data?.message || candidate.message || fallback;
}

export default function NotificationsPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const now = useNow(15000);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "unread" | "read">("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [live, setLive] = useState(true);
  const [ring, setRing] = useState<number | null>(null);

  const listQuery = useInfiniteQuery({
    queryKey: ["notifications", statusFilter, typeFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getNotificationPage({
      page: pageParam,
      limit: 50,
      ...(statusFilter === "all" ? {} : { isRead: statusFilter === "read" }),
      ...(typeFilter === "all" ? {} : { type: typeFilter }),
    }),
    getNextPageParam: (lastPage) => (lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined),
    refetchInterval: live ? LIVE_MS : false,
  });
  const countsQuery = useQuery({ queryKey: ["notification-counts"], queryFn: getNotificationCounts, refetchInterval: live ? LIVE_MS : false });
  const notifications = useMemo(() => listQuery.data?.pages.flatMap((page) => page.data.map(normalise)) || [], [listQuery.data]);
  const stats = countsQuery.data;
  const unread = stats?.unread ?? 0;

  const refreshNotifications = useCallback(() => {
    void Promise.all([listQuery.refetch(), countsQuery.refetch()]);
  }, [countsQuery, listQuery]);
  const refreshAfterMutation = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["notification-counts"] });
    void queryClient.invalidateQueries({ queryKey: ["nav-badges"] });
  }, [queryClient]);

  /* the top bar's "Refresh" action */
  useEffect(() => {
    window.addEventListener("zodo:notifications-refresh", refreshNotifications);
    return () => window.removeEventListener("zodo:notifications-refresh", refreshNotifications);
  }, [refreshNotifications]);

  const term = q.trim().toLowerCase();
  const filtered = useMemo(
    () => notifications.filter((n) => !term || `${n.title} ${n.message}`.toLowerCase().includes(term)).sort((a, b) => b.time - a.time),
    [notifications, term],
  );

  const groups: Array<{ label: string; items: Notification[] }> = [];
  filtered.forEach((n) => {
    const label = dayLabel(n.time, now);
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.items.push(n);
    else groups.push({ label, items: [n] });
  });

  /* ---------- today (from the notifications loaded on this page) ---------- */
  const today = notifications.filter((n) => sameDay(new Date(n.time), new Date(now)));
  const todayCount = today.length;
  const rings = [
    { label: "Read", value: today.filter((n) => n.read).length, goal: todayCount, color: "var(--green)" },
    { label: "Deals & tasks", value: today.filter((n) => ["deal", "task", "calendar"].includes(n.type)).length, goal: todayCount, color: "var(--blue)" },
    { label: "Alerts", value: today.filter((n) => ["warning", "error"].includes(n.type)).length, goal: todayCount, color: "var(--amber)" },
  ];
  const byType = Object.fromEntries(TYPES.map((t) => [t.value, today.filter((n) => n.type === t.key).length]));
  const hourNow = new Date(now).getHours();
  const hourly = HOURS.map((h) => ({ label: hourLabel(h), v: today.filter((n) => new Date(n.time).getHours() === h).length }));
  const hlHour = Math.max(0, HOURS.indexOf(Math.min(19, Math.max(8, hourNow))));

  const total = stats?.total ?? 0;
  const inbox = [
    { id: "unread", label: "Unread", icon: "bell", value: unread, max: total, status: "unread" as const },
    { id: "read", label: "Read", icon: "checkCircle", value: Math.max(0, total - unread), max: total, status: "read" as const },
    { id: "all", label: "All notifications", icon: "inbox", value: total, max: total, status: "all" as const },
  ];

  /* ---------- actions ---------- */
  const markAsRead = useCallback(async (id: string) => {
    try {
      await markNotificationAsRead(id);
      refreshAfterMutation();
      return true;
    } catch (error) {
      console.error("Failed to mark notification as read", error);
      toast({ title: "Notification not updated", description: notificationErrorMessage(error, "Could not mark this notification as read."), variant: "destructive" });
      return false;
    }
  }, [refreshAfterMutation, toast]);
  const openTarget = useCallback((target?: string) => {
    if (!target) return;
    if (/^https?:\/\//i.test(target)) {
      window.open(target, "_blank", "noopener,noreferrer");
      return;
    }
    navigate(target);
  }, [navigate]);
  const handleOpenNotification = useCallback(async (notification: Notification) => {
    if (!notification.read) await markAsRead(notification.id);
    openTarget(notification.actionUrl);
  }, [markAsRead, openTarget]);
  const handleDeleteNotification = useCallback(async (id: string, title?: string) => {
    const ok = await confirmDialog(
      `${title ? `"${title}"` : "This notification"} will be permanently deleted. This cannot be undone.`,
      { title: "Delete this notification?", confirmLabel: "Delete" },
    );
    if (!ok) return;
    try {
      await deleteNotificationApi(id);
      refreshAfterMutation();
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast({ title: "Deleted", description: "Notification deleted." });
    } catch (error) {
      console.error("Failed to delete notification", error);
      toast({ title: "Notification not deleted", description: notificationErrorMessage(error, "Could not delete this notification."), variant: "destructive" });
    }
  }, [refreshAfterMutation, toast]);
  const markAll = async () => {
    try {
      await markAllAsRead();
      refreshAfterMutation();
      toast({ title: "All Read", description: "All notifications marked as read." });
    } catch (error) {
      console.error("Failed to mark all notifications as read", error);
      toast({ title: "Notifications not updated", description: notificationErrorMessage(error, "Could not mark all notifications as read."), variant: "destructive" });
    }
  };
  const bulkMarkRead = async () => {
    const ids = Array.from(selectedIds);
    try {
      await markManyAsRead(ids);
      refreshAfterMutation();
      setSelectedIds(new Set());
      toast({ title: "Marked as Read", description: `${ids.length} notifications marked as read.` });
    } catch (error) {
      console.error("Failed to mark selected notifications as read", error);
      toast({ title: "Notifications not updated", description: notificationErrorMessage(error, "Could not mark the selected notifications as read."), variant: "destructive" });
    }
  };
  const bulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    const ok = await confirmDialog(
      `${ids.length} selected notification${ids.length === 1 ? "" : "s"} will be permanently deleted. This cannot be undone.`,
      { title: `Delete ${ids.length} notification${ids.length === 1 ? "" : "s"}?`, confirmLabel: "Delete" },
    );
    if (!ok) return;
    const results = await Promise.allSettled(ids.map((id) => deleteNotificationApi(id)));
    const deletedIds = ids.filter((_, index) => results[index].status === "fulfilled");
    const failedIds = ids.filter((_, index) => results[index].status === "rejected");
    if (deletedIds.length) refreshAfterMutation();
    setSelectedIds(new Set(failedIds));
    if (failedIds.length) {
      toast({ title: "Some notifications were not deleted", description: `${deletedIds.length} deleted; ${failedIds.length} could not be deleted. Try the selected items again.`, variant: "destructive" });
      return;
    }
    toast({ title: "Deleted", description: `${deletedIds.length} notifications deleted.` });
  };
  const exportFeed = () => {
    downloadCsv(`zodo-notifications-${new Date(now).toISOString().slice(0, 10)}`, filtered, [
      { label: "When", get: (n: Notification) => new Date(n.time).toISOString().replace("T", " ").slice(0, 16) },
      { label: "Type", get: (n: Notification) => LOOK[n.type]?.label ?? n.type },
      { label: "Title", get: (n: Notification) => n.title },
      { label: "Details", get: (n: Notification) => n.message },
      { label: "From", get: (n: Notification) => n.sender?.name ?? "System" },
      { label: "Read", get: (n: Notification) => (n.read ? "Yes" : "No") },
    ]);
  };
  const pickStatus = (value: "all" | "unread" | "read") => {
    setSelectedIds(new Set());
    setStatusFilter(value);
  };
  const pickType = (value: string) => {
    setSelectedIds(new Set());
    setTypeFilter(value);
  };
  const allShownSelected = filtered.length > 0 && filtered.every((n) => selectedIds.has(n.id));
  const someShownSelected = !allShownSelected && filtered.some((n) => selectedIds.has(n.id));
  const toggleSelectAll = (on: boolean) => {
    setSelectedIds(on ? new Set(filtered.map((n) => n.id)) : new Set());
  };
  const activateOnKey = (event: KeyboardEvent<HTMLElement>, action: () => void) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  };
  const toggleSelected = (id: string, on: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const filters = [
    { value: "all", label: "All", count: stats ? total : undefined },
    { value: "unread", label: "Unread", count: stats ? unread : undefined },
    { value: "read", label: "Read", count: stats ? Math.max(0, total - unread) : undefined },
  ];
  const fetching = listQuery.isFetching || countsQuery.isFetching;

  return (
    <div className="pl-tpl">
      <div className="activity">
        <PageHead title="Notifications" sub={stats ? `${unread} unread · ${total} total — every update across your pipeline, inbox and team.` : "Counts unavailable"}>
          <button type="button" className="btn outline" onClick={refreshNotifications} disabled={fetching}>
            <Icon name="refresh" size={17} className={fetching ? "spin" : ""} /> Refresh
          </button>
          <button type="button" className="btn outline" onClick={exportFeed} disabled={!filtered.length}>
            <Icon name="download" size={17} /> Export
          </button>
          <button type="button" className="btn accent" onClick={markAll} disabled={!unread}>
            <Icon name="checkCircle" size={17} /> Mark all read{unread ? ` (${unread})` : ""}
          </button>
        </PageHead>

        <div className="ac-layout">
          <Card className="ac-feed" d={140}>
            <CardHead title="Timeline" sub={`${filtered.length} notification${filtered.length === 1 ? "" : "s"} loaded`}>
              <button
                type="button"
                className={cx("live-pill", live && "on")}
                onClick={() => setLive((v) => !v)}
                aria-pressed={live}
                data-tip={live ? "Pause live updates" : "Resume live updates"}
              >
                <i />
                {live ? "Live" : "Paused"}
                <Icon name={live ? "pause" : "play"} size={13} stroke={2.4} />
              </button>
            </CardHead>

            <div className="ac-tools rv" style={{ "--i": 1 }}>
              <SearchInput value={q} onChange={setQ} placeholder="Search loaded notifications…" />
              <div className="ac-filter">
                <Segmented size="sm" items={filters} value={statusFilter} onChange={pickStatus} label="Filter notifications" />
              </div>
              <Select
                value={typeFilter}
                onChange={pickType}
                icon="filter"
                label="Filter by type"
                options={[{ value: "all", label: "All types" }, ...TYPES.map((t) => ({ value: t.value, label: t.label, icon: t.icon }))]}
              />
            </div>

            {filtered.length > 0 ? (
              <div className="nt-selectall">
                <Checkbox
                  checked={allShownSelected}
                  mixed={someShownSelected}
                  onChange={toggleSelectAll}
                  label={allShownSelected ? "Clear selection" : `Select all ${filtered.length} shown notifications`}
                />
                <span>{allShownSelected ? `All ${filtered.length} shown selected` : `Select all ${filtered.length} shown`}</span>
              </div>
            ) : null}

            {selectedIds.size > 0 ? (
              <div className="bulkbar">
                <span>{selectedIds.size} selected</span>
                <span className="grow" />
                <button type="button" className="btn sm outline" onClick={bulkMarkRead}>
                  <Icon name="checkCircle" size={14} /> Mark read
                </button>
                <button type="button" className="btn sm danger" onClick={bulkDelete}>
                  <Icon name="trash" size={14} /> Delete
                </button>
                <button type="button" className="btn sm ghost" onClick={() => setSelectedIds(new Set())}>
                  Clear
                </button>
              </div>
            ) : null}

            {listQuery.isPending ? (
              <Empty icon="bell" title="Loading notifications..." />
            ) : listQuery.isError && !notifications.length ? (
              <div role="alert">
                <Empty
                  icon="info"
                  title="Notifications could not be loaded."
                  body="Check your connection and try again."
                  action={<button type="button" className="btn accent sm" onClick={() => void listQuery.refetch()}>Retry</button>}
                />
              </div>
            ) : groups.length ? (
              <div className="tl" key={`${statusFilter}-${typeFilter}-${term}`}>
                {groups.map((g) => (
                  <section key={g.label} className="tl-group">
                    <h5 className="tl-day">
                      {g.label}
                      <em>{g.items.length}</em>
                    </h5>
                    <ul>
                      {g.items.map((n, i) => {
                        const t = LOOK[n.type] ?? LOOK.info;
                        const clickable = Boolean(n.actionUrl) || !n.read;
                        return (
                          <li
                            key={n.id}
                            className={cx("tl-item", !n.read && "fresh", clickable && "nt-click", selectedIds.has(n.id) && "nt-sel")}
                            style={{ "--i": i, "--tc": t.color }}
                            onClick={clickable ? () => void handleOpenNotification(n) : undefined}
                            tabIndex={clickable ? 0 : undefined}
                            onKeyDown={clickable ? (event) => activateOnKey(event, () => void handleOpenNotification(n)) : undefined}
                            aria-label={clickable ? `${n.title}${n.read ? "" : " (unread)"}. ${n.actionUrl ? "Press Enter to open" : "Press Enter to mark as read"}` : undefined}
                          >
                            <span className={cx("tl-ic", t.tone)}>
                              <Icon name={t.icon} size={17} />
                            </span>
                            <div className="tl-body">
                              <div className="tl-top">
                                <span className="nt-check" onClick={(e) => e.stopPropagation()}>
                                  <Checkbox checked={selectedIds.has(n.id)} onChange={(on: boolean) => toggleSelected(n.id, on)} label={`Select ${n.title}`} />
                                </span>
                                <strong>{n.title}</strong>
                                {!n.read ? <Chip tone="accent" className="sm tl-new">New</Chip> : null}
                                <time dateTime={new Date(n.time).toISOString()}>{ago(n.time, now)}</time>
                              </div>
                              <p>{n.message}</p>
                              <div className="tl-meta">
                                {n.sender ? (
                                  <span className="tl-who">
                                    <Avatar name={n.sender.name} hue={hueOf(n.sender.name)} size={22} />
                                    {n.sender.name}
                                  </span>
                                ) : (
                                  <span className="tl-who auto">
                                    <span className="tl-bot">
                                      <Icon name="bolt" size={12} stroke={2.2} />
                                    </span>
                                    Zodo
                                  </span>
                                )}
                                <span className="tl-type">
                                  <i style={{ background: t.color }} />
                                  {t.label}
                                </span>
                                <span className="nt-actions" onClick={(e) => e.stopPropagation()}>
                                  {n.actionLabel && n.actionUrl ? (
                                    <button type="button" className="btn sm outline" onClick={() => void handleOpenNotification(n)}>
                                      {n.actionLabel}
                                    </button>
                                  ) : null}
                                  {!n.read ? (
                                    <button type="button" className="icon-btn sm" onClick={() => void markAsRead(n.id)} aria-label="Mark read" data-tip="Mark read">
                                      <Icon name="checkCircle" size={15} />
                                    </button>
                                  ) : null}
                                  <button type="button" className="icon-btn sm nt-del" onClick={() => void handleDeleteNotification(n.id, n.title)} aria-label={`Delete ${n.title}`} data-tip="Delete">
                                    <Icon name="trash" size={15} />
                                  </button>
                                </span>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            ) : (
              <Empty icon="bell" title="No matching notifications" body={term ? `Nothing loaded matches “${q}”. Try another filter or load more records.` : "Try another filter or load more records."} />
            )}

            {listQuery.isError && notifications.length > 0 ? (
              <div className="nt-alert" role="alert">
                The latest notifications could not be loaded.
                <button type="button" className="btn ghost sm" onClick={() => void listQuery.refetch()}>Retry</button>
              </div>
            ) : null}

            {listQuery.hasNextPage ? (
              <button type="button" className="ac-more" onClick={() => void listQuery.fetchNextPage()} disabled={listQuery.isFetchingNextPage}>
                {listQuery.isFetchingNextPage ? "Loading..." : "Load more notifications"} <Icon name="chevDown" size={16} />
              </button>
            ) : filtered.length > 10 ? (
              <p className="ac-end">You’ve reached the beginning ✨</p>
            ) : null}
          </Card>

          <aside className="ac-side">
            <Card className="ac-glance" d={220}>
              <CardHead title="Today at a glance" sub={`${todayCount} notification${todayCount === 1 ? "" : "s"} so far`} />
              <div className="gl-body">
                <div className="gl-rings rv" style={{ "--i": 1 }}>
                  <MultiRing items={rings} size={150} stroke={12} gap={5} active={ring} onActive={setRing} />
                  <span className="gl-center">
                    <strong>
                      <CountUp value={ring != null ? rings[ring].value : todayCount} duration={600} />
                    </strong>
                    <small>{ring != null ? rings[ring].label : "today"}</small>
                  </span>
                </div>
                <ul className="gl-list">
                  {rings.map((r, i) => (
                    <li key={r.label} className={cx(ring === i && "on", ring != null && ring !== i && "dim")} onMouseEnter={() => setRing(i)} onMouseLeave={() => setRing(null)} style={{ "--i": i }}>
                      <i className="sw" style={{ background: r.color }} />
                      <span>{r.label}</span>
                      <b>
                        {r.value}
                        <em>/{r.goal}</em>
                      </b>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="gl-types rv" style={{ "--i": 3 }}>
                {TYPES.map((t) => (
                  <button key={t.value} type="button" className={cx("gl-type", typeFilter === t.value && "on")} onClick={() => pickType(typeFilter === t.value ? "all" : t.value)} style={{ "--tc": t.color }}>
                    <Icon name={t.icon} size={15} />
                    <b>{byType[t.value]}</b>
                    <small>{t.label}</small>
                  </button>
                ))}
              </div>
            </Card>

            <Card className="ac-hours" d={300}>
              <CardHead title="Notifications by hour" sub={`Today · ${sum(hourly.map((h) => h.v))} received`} />
              <div className="rv" style={{ "--i": 1 }}>
                <Bars data={hourly} height={150} highlight={hlHour} format={(v: number) => `${v} notifications`} />
              </div>
            </Card>

            <Card className="ac-top" d={380}>
              <CardHead title="Inbox status" sub="Stay ahead, stay informed">
                <button type="button" className="link-btn" onClick={() => navigate("/settings/notifications")}>
                  Preferences <Icon name="arrowRight" size={14} />
                </button>
              </CardHead>
              <ol className="tp-list">
                {inbox.map((row, i) => (
                  <li
                    key={row.id}
                    style={{ "--i": i }}
                    className={cx("nt-status", statusFilter === row.status && "on")}
                    role="button"
                    tabIndex={0}
                    onClick={() => pickStatus(row.status)}
                    onKeyDown={(event) => activateOnKey(event, () => pickStatus(row.status))}
                    aria-pressed={statusFilter === row.status}
                    aria-label={`Show ${row.label.toLowerCase()}${stats ? ` (${row.value})` : ""}`}
                  >
                    <span className="tp-rank">
                      <Icon name={row.icon} size={14} />
                    </span>
                    <div className="tp-main">
                      <div className="tp-top">
                        <strong>{row.label}</strong>
                        <b>{stats ? <CountUp value={row.value} delay={500 + i * 80} /> : "-"}</b>
                      </div>
                      <Progress value={row.max ? (row.value / row.max) * 100 : 0} color={i === 0 ? "var(--accent)" : "var(--accent-2)"} thin />
                    </div>
                  </li>
                ))}
              </ol>
            </Card>
          </aside>
        </div>
      </div>
    </div>
  );
}
