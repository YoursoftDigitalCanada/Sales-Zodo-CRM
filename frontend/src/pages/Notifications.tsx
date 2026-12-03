// src/pages/Notifications.tsx
import { useState, useMemo, useCallback } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import useIsMobile from "@/hooks/useIsMobile";
import {
  Bell, BellOff, BellRing, Search, X, CheckCheck, Trash2,
  MailOpen, Users, Calendar,
  DollarSign, Settings, AlertTriangle, CheckCircle2, Info, MessageSquare,
  RefreshCw, Loader2,
  type LucideIcon,
} from "lucide-react";
import {
  getNotificationPage,
  getNotificationCounts,
  markNotificationAsRead,
  markManyAsRead,
  markAllAsRead,
  deleteNotification as deleteNotificationApi,
} from "@/features/notifications";
import { resolveNotificationTarget } from "@/features/notifications/utils/notification-navigation";

// ============================================
// TYPES
// ============================================
interface Notification {
  id: string;
  type: "info" | "success" | "warning" | "error" | "message" | "task" | "deal" | "calendar" | "system" | "mention";
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  actionUrl?: string;
  actionLabel?: string;
  metadata?: Record<string, unknown>;
  sender?: { name: string; avatar?: string };
}

// ============================================
// CONSTANTS
// ============================================
const typeConfig: Record<string, { icon: LucideIcon; color: string; bg: string }> = {
  info: { icon: Info, color: "text-info", bg: "bg-info" },
  success: { icon: CheckCircle2, color: "text-success", bg: "bg-success" },
  warning: { icon: AlertTriangle, color: "text-warning", bg: "bg-warning" },
  error: { icon: AlertTriangle, color: "text-destructive", bg: "bg-destructive" },
  message: { icon: MessageSquare, color: "text-primary", bg: "bg-primary/10" },
  task: { icon: CheckCircle2, color: "text-primary", bg: "bg-primary" },
  deal: { icon: DollarSign, color: "text-success", bg: "bg-success" },
  calendar: { icon: Calendar, color: "text-primary", bg: "bg-primary/10" },
  system: { icon: Settings, color: "text-muted-foreground", bg: "bg-subtle" },
  mention: { icon: Users, color: "text-primary", bg: "bg-primary/10" },
};

const typeOptions = [
  { value: "all", label: "All Types" },
  { value: "INFO", label: "Info" },
  { value: "SUCCESS", label: "Success" },
  { value: "WARNING", label: "Warning" },
  { value: "ERROR", label: "Error" },
  { value: "SYSTEM", label: "System" },
];

/** Normalise an API record into the local Notification shape */
const normalise = (n: Record<string, any>): Notification => ({
  id: n.id,
  type: (
    typeof n.type === "string" && n.type.toLowerCase() in typeConfig
      ? n.type.toLowerCase()
      : "info"
  ) as Notification["type"],
  title: n.title ?? "",
  message: n.message ?? n.description ?? "",
  timestamp: n.createdAt ?? n.timestamp ?? new Date().toISOString(),
  read: n.isRead ?? n.read ?? false,
  actionUrl: resolveNotificationTarget({ actionUrl: n.actionUrl, link: n.link, metadata: n.metadata }),
  actionLabel: n.actionLabel,
  metadata: n.metadata,
  sender: n.sender,
});

const formatTimestamp = (ts: string) => {
  const now = new Date();
  const date = new Date(ts);
  if (isNaN(date.getTime())) return "";
  const diff = (now.getTime() - date.getTime()) / 1000;
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 172800) return "Yesterday";
  return date.toLocaleDateString("en-CA", { month: "short", day: "numeric" });
};

const getInitials = (name: string) => name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);

function notificationErrorMessage(error: unknown, fallback: string) {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string };
  return candidate.response?.data?.message || candidate.message || fallback;
}

// Decorative hero artwork (self-contained gradients) ported from the reference design.
function NotificationHeroArt() {
  return (
    <svg viewBox="0 0 640 190" fill="none" aria-hidden="true" className="h-auto w-full">
      <defs>
        <linearGradient id="ntHeroGp" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#9480f8" />
          <stop offset="100%" stopColor="#6c5ce7" />
        </linearGradient>
        <linearGradient id="ntHeroGb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#82a6fb" />
          <stop offset="100%" stopColor="#5f7cf9" />
        </linearGradient>
      </defs>
      <g fill="#efeaff">
        <ellipse cx="120" cy="60" rx="46" ry="13" />
        <ellipse cx="152" cy="50" rx="28" ry="9" />
        <ellipse cx="470" cy="42" rx="40" ry="11" />
        <ellipse cx="500" cy="33" rx="22" ry="7" />
        <ellipse cx="300" cy="30" rx="30" ry="9" />
      </g>
      <ellipse cx="360" cy="168" rx="120" ry="16" fill="#e6e0fa" />
      <ellipse cx="360" cy="162" rx="96" ry="13" fill="#f1edff" />
      <g transform="rotate(-12 190 92)">
        <rect x="160" y="78" width="56" height="38" rx="6" fill="#ffd9a0" />
        <path d="M160 84 L 188 104 L 216 84" stroke="#f3b64a" strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
      <path d="M236 40 l44 -14 -30 30 -6 -8 Z" fill="#5f9df8" />
      <path d="M244 44 l-4 14 10 -10 Z" fill="#3f8cf3" />
      <path d="M214 66 q 18 10 34 4" stroke="#b9c6fb" strokeWidth="2.5" strokeDasharray="1 7" strokeLinecap="round" />
      <g>
        <path d="M360 34 c 6 0 10 4 10 10 v 4 c 26 8 38 30 38 58 c 0 22 6 30 12 36 H 300 c 6 -6 12 -14 12 -36 c 0 -28 12 -50 38 -58 v -4 c 0 -6 4 -10 10 -10 Z" fill="url(#ntHeroGp)" />
        <path d="M344 146 a 16 16 0 0 0 32 0 Z" fill="#5b4bd1" />
        <circle cx="408" cy="46" r="17" fill="#ef4444" />
        <text x="408" y="52" textAnchor="middle" fontSize="17" fontWeight="800" fill="#ffffff" fontFamily="Inter, sans-serif">3</text>
      </g>
      <g>
        <path d="M470 128 q -4 -24 8 -38 q 10 16 4 38 Z" fill="#7ed491" />
        <path d="M462 130 q -13 -13 -9 -29 q 15 7 15 27 Z" fill="#5cc479" />
        <path d="M486 130 q 13 -13 9 -29 q -15 7 -15 27 Z" fill="#5cc479" />
        <path d="M458 128 h34 l-5 26 h-24 Z" fill="#ffffff" stroke="#e2dcf8" strokeWidth="2" />
      </g>
      <g>
        <rect x="540" y="66" width="72" height="44" rx="14" fill="url(#ntHeroGb)" />
        <path d="M556 108 l-6 14 18 -12 Z" fill="#7c8cf8" />
        <circle cx="562" cy="88" r="4" fill="#ffffff" />
        <circle cx="576" cy="88" r="4" fill="#ffffff" />
        <circle cx="590" cy="88" r="4" fill="#ffffff" />
      </g>
      <g fill="#a78bfa">
        <path d="M90 118 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" />
        <path d="M520 130 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" fill="#8a6cf6" />
        <path d="M270 120 l2.5 7 7 2.5 -7 2.5 -2.5 7 -2.5 -7 -7 -2.5 7 -2.5 Z" fill="#c3b4f9" />
        <circle cx="440" cy="70" r="3.5" fill="#c3b4f9" />
        <circle cx="250" cy="96" r="3" fill="#d9d2f6" />
      </g>
    </svg>
  );
}

// ============================================
// MAIN COMPONENT
// ============================================
const NotificationsPage = () => {
  const { isMobile } = useIsMobile();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "unread" | "read">("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const listQuery = useInfiniteQuery({
    queryKey: ["notifications", statusFilter, typeFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getNotificationPage({
      page: pageParam,
      limit: 50,
      ...(statusFilter === "all" ? {} : { isRead: statusFilter === "read" }),
      ...(typeFilter === "all" ? {} : { type: typeFilter }),
    }),
    getNextPageParam: (lastPage) => lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined,
  });
  const countsQuery = useQuery({ queryKey: ["notification-counts"], queryFn: getNotificationCounts });
  const notifications = useMemo(() => listQuery.data?.pages.flatMap((page) => page.data.map(normalise)) || [], [listQuery.data]);
  const stats = countsQuery.data;
  const refreshNotifications = useCallback(() => {
    void Promise.all([listQuery.refetch(), countsQuery.refetch()]);
  }, [countsQuery, listQuery]);
  const refreshAfterMutation = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["notification-counts"] });
  }, [queryClient]);

  // Filtered
  const filtered = useMemo(() => {
    let result = notifications;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(n => n.title.toLowerCase().includes(q) || n.message.toLowerCase().includes(q));
    }
    return result;
  }, [notifications, searchQuery]);

  // Grouped by time
  const grouped = useMemo(() => {
    const now = new Date();
    const today: Notification[] = [], yesterday: Notification[] = [], older: Notification[] = [];
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
    const yesterdayStart = new Date(todayStart); yesterdayStart.setDate(yesterdayStart.getDate() - 1);
    filtered.forEach(n => {
      const ts = new Date(n.timestamp);
      if (ts >= todayStart) today.push(n);
      else if (ts >= yesterdayStart) yesterday.push(n);
      else older.push(n);
    });
    return { today, yesterday, older };
  }, [filtered]);

  // Handlers — call backend APIs
  const markAsRead = useCallback(async (id: string) => {
    try {
      await markNotificationAsRead(id);
      refreshAfterMutation();
      return true;
    } catch (error) {
      console.error("Failed to mark notification as read", error);
      toast({
        title: "Notification not updated",
        description: notificationErrorMessage(error, "Could not mark this notification as read."),
        variant: "destructive",
      });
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
    if (!notification.read) {
      await markAsRead(notification.id);
    }
    openTarget(notification.actionUrl);
  }, [markAsRead, openTarget]);
  const handleDeleteNotification = useCallback(async (id: string) => {
    try {
      await deleteNotificationApi(id);
      refreshAfterMutation();
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast({ title: "Deleted", description: "Notification deleted." });
    } catch (error) {
      console.error("Failed to delete notification", error);
      toast({
        title: "Notification not deleted",
        description: notificationErrorMessage(error, "Could not delete this notification."),
        variant: "destructive",
      });
    }
  }, [refreshAfterMutation, toast]);
  const handleMarkAllRead = async () => {
    try {
      await markAllAsRead();
      refreshAfterMutation();
      toast({ title: "All Read", description: "All notifications marked as read." });
    } catch (error) {
      console.error("Failed to mark all notifications as read", error);
      toast({
        title: "Notifications not updated",
        description: notificationErrorMessage(error, "Could not mark all notifications as read."),
        variant: "destructive",
      });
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
      toast({
        title: "Notifications not updated",
        description: notificationErrorMessage(error, "Could not mark the selected notifications as read."),
        variant: "destructive",
      });
    }
  };
  const bulkDelete = async () => {
    const ids = Array.from(selectedIds);
    const results = await Promise.allSettled(ids.map((id) => deleteNotificationApi(id)));
    const deletedIds = ids.filter((_, index) => results[index].status === "fulfilled");
    const failedIds = ids.filter((_, index) => results[index].status === "rejected");

    if (deletedIds.length) {
      refreshAfterMutation();
    }
    setSelectedIds(new Set(failedIds));

    if (failedIds.length) {
      toast({
        title: "Some notifications were not deleted",
        description: `${deletedIds.length} deleted; ${failedIds.length} could not be deleted. Try the selected items again.`,
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Deleted", description: `${deletedIds.length} notifications deleted.` });
  };

  const renderNotification = useCallback((n: Notification) => {
    const config = typeConfig[n.type] || typeConfig.info;
    const Icon = config.icon;
    return (
      <motion.div key={n.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
        onClick={n.actionUrl || !n.read ? () => void handleOpenNotification(n) : undefined}
        className={cn("group flex items-start gap-4 p-4 border-b border-border transition-colors",
          (n.actionUrl || !n.read) && "cursor-pointer",
          !n.read ? "bg-primary/5 hover:bg-primary/8" : "hover:bg-background")}>
        {/* Checkbox + Icon */}
        <div className="flex items-center gap-3 pt-0.5" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={selectedIds.has(n.id)} aria-label={`Select ${n.title}`}
            onCheckedChange={(c) => { const s = new Set(selectedIds); if (c) s.add(n.id); else s.delete(n.id); setSelectedIds(s); }}
            className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary" />
          <div className={cn("w-10 h-10 rounded-md flex items-center justify-center shrink-0", config.bg)}>
            {n.sender ? (
              <span className={cn("text-xs font-bold", config.color)}>{getInitials(n.sender.name)}</span>
            ) : (
              <Icon size={18} className={config.color} />
            )}
          </div>
        </div>
        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {!n.read && <div className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                <p className={cn("text-sm truncate", !n.read ? "font-semibold text-foreground" : "font-medium text-muted-foreground")}>{n.title}</p>
                {!n.read && (
                  <span className="shrink-0 rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">New</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{n.message}</p>
              {n.sender && <p className="text-xs text-muted-foreground mt-1">from {n.sender.name}</p>}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-xs text-muted-foreground whitespace-nowrap">{formatTimestamp(n.timestamp)}</span>
            </div>
          </div>
          {/* Actions */}
          <div className="flex items-center gap-2 mt-2">
            {n.actionLabel && n.actionUrl && (
              <Button size="sm" variant="outline" className="h-7 text-xs rounded-md border-border text-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleOpenNotification(n);
                }}>
                {n.actionLabel}
              </Button>
            )}
            <div className="flex-1" />
            <div className={cn("flex items-center gap-0.5 transition-opacity", isMobile ? "opacity-100" : "opacity-0 group-hover:opacity-100")}>
              {!n.read && <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={(e) => { e.stopPropagation(); void markAsRead(n.id); }}
                className="p-1.5 rounded-md hover:bg-brand-hover transition-colors" title="Mark read">
                <MailOpen size={14} className="text-primary" />
              </motion.button>}
              <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={(e) => { e.stopPropagation(); handleDeleteNotification(n.id); }}
                className="p-1.5 rounded-md hover:bg-destructive transition-colors" title="Delete">
                <Trash2 size={14} className="text-muted-foreground hover:text-destructive" />
              </motion.button>
            </div>
          </div>
        </div>
      </motion.div>
    );
  }, [handleDeleteNotification, handleOpenNotification, isMobile, markAsRead, selectedIds]);

  const renderGroup = (title: string, items: Notification[]) => {
    if (items.length === 0) return null;
    return (
      <div>
        <div className="px-4 py-2 bg-background border-b border-border">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{title} ({items.length})</p>
        </div>
        <AnimatePresence>{items.map(renderNotification)}</AnimatePresence>
      </div>
    );
  };

  return (
    <div className="flex min-h-full">
      <div className="flex-1 overflow-auto">
        <div className={cn("w-full", isMobile ? "p-3" : "p-6")}>
          {/* Header */}
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className={cn("crm-page-header mb-6 flex flex-col gap-4", !isMobile && "sm:flex-row sm:items-center sm:justify-between")}>
            <CrmPageHeaderMeta page="/notifications" description={stats ? `${stats.unread} unread · ${stats.total} total` : "Counts unavailable"} />
            <div className={cn("flex items-center gap-3", isMobile && "w-full flex-wrap")}>
              <Button variant="outline" size="sm" className="rounded-md border-border"
                onClick={refreshNotifications} disabled={listQuery.isFetching || countsQuery.isFetching}>
                {listQuery.isFetching || countsQuery.isFetching ? <Loader2 size={16} className="mr-2 animate-spin" /> : <RefreshCw size={16} className="mr-2" />}Refresh
              </Button>
              <Button variant="outline" size="sm" className="rounded-md border-border" onClick={handleMarkAllRead}
                disabled={!stats?.unread}>
                <CheckCheck size={16} className="mr-2" />Mark All Read
              </Button>
            </div>
          </motion.div>

          {/* Hero banner (decorative reference artwork, tokenized) */}
          <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            className="mb-6 overflow-hidden rounded-card border border-border bg-card shadow-sm">
            <div className="flex flex-col items-center gap-4 p-5 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-foreground">Stay Ahead, Stay Informed</h2>
                <p className="mt-1 max-w-md text-sm text-muted-foreground">
                  Never miss an important update. Keep notifications on and your team in the loop.
                </p>
                <Button variant="outline" size="sm" className="mt-3 rounded-md border-border text-primary" onClick={() => navigate("/settings/notifications")}>
                  <Settings size={16} className="mr-2" />Manage Preferences
                </Button>
              </div>
              <div className="w-full max-w-[320px] shrink-0" aria-hidden="true">
                <NotificationHeroArt />
              </div>
            </div>
          </motion.section>

          {/* Stats Cards */}
          <div className="mb-6">
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {[
              { label: "Unread", value: stats?.unread ?? "-", icon: BellRing, color: "text-primary", bg: "bg-primary/10", onClick: () => { setSelectedIds(new Set()); setStatusFilter("unread"); } },
              { label: "Total", value: stats?.total ?? "-", icon: Bell, color: "text-muted-foreground", bg: "bg-subtle", onClick: () => { setSelectedIds(new Set()); setStatusFilter("all"); } },
            ].map((stat, i) => (
              <motion.button key={i} type="button" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                whileHover={{ y: -4 }} onClick={stat.onClick} aria-pressed={statusFilter === (stat.label === "Unread" ? "unread" : "all")}
                className="w-full bg-card rounded-card p-4 border border-border text-left hover:border-primary/30 hover:shadow-lg transition-all cursor-pointer">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="text-xl sm:text-2xl font-bold text-foreground">{stat.value}</p>
                  </div>
                  <div className={cn("w-10 h-10 rounded-md flex items-center justify-center", stat.bg)}>
                    <stat.icon size={18} className={stat.color} />
                  </div>
                </div>
              </motion.button>
            ))}
            </div>
          </div>

          {/* Toolbar */}
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="bg-card rounded-t-md border border-border border-b-0 p-4">
            <div className={cn("flex items-center gap-3 flex-wrap", isMobile && "flex-col items-stretch")}>
              <div className="relative flex-1 min-w-[200px]">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search loaded notifications..." aria-label="Search loaded notifications" className="pl-10 rounded-md border-border h-10" />
                {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"><X size={14} /></button>}
              </div>
              <div className={cn("flex border border-border rounded-md overflow-hidden", isMobile && "overflow-x-auto")}>
                {(["all", "unread", "read"] as const).map(s => (
                  <button key={s} onClick={() => { setSelectedIds(new Set()); setStatusFilter(s); }}
                    className={cn("px-3 py-2 text-xs font-medium transition-colors capitalize",
                      statusFilter === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-background")}>
                    {s}
                  </button>
                ))}
              </div>
              <Select value={typeFilter} onValueChange={(value) => { setSelectedIds(new Set()); setTypeFilter(value); }}>
                <SelectTrigger className={cn("rounded-md border-border h-10", isMobile ? "w-full" : "w-[150px]")}><SelectValue /></SelectTrigger>
                <SelectContent>{typeOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {/* Bulk Actions */}
            <AnimatePresence>
              {selectedIds.size > 0 && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                  className={cn("mt-3 pt-3 border-t border-border", isMobile ? "flex flex-wrap items-center gap-2" : "flex items-center gap-3")}>
                  <span className="text-sm text-muted-foreground">{selectedIds.size} selected</span>
                  <Button size="sm" variant="outline" className="h-7 text-xs rounded-md" onClick={bulkMarkRead}>
                    <CheckCheck size={14} className="mr-1" />Mark Read
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 text-xs rounded-md text-destructive border-destructive hover:bg-destructive" onClick={bulkDelete}>
                    <Trash2 size={14} className="mr-1" />Delete
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs rounded-md" onClick={() => setSelectedIds(new Set())}>Clear</Button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Notification List */}
          <div className="bg-card rounded-b-md border border-border border-t-0 overflow-hidden">
            {listQuery.isPending ? (
              <div className="p-16 text-center">
                <Loader2 size={32} className="text-primary animate-spin mx-auto mb-4" />
                <p className="text-muted-foreground">Loading notifications...</p>
              </div>
            ) : listQuery.isError && !notifications.length ? (
              <div className="p-12 text-center" role="alert">
                <p className="font-medium text-destructive">Notifications could not be loaded.</p>
                <Button className="mt-3" variant="outline" onClick={() => void listQuery.refetch()}>Retry</Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-16 text-center">
                <div className="w-16 h-16 rounded-md bg-subtle flex items-center justify-center mx-auto mb-4">
                  <BellOff size={32} className="text-muted-foreground" />
                </div>
                <h3 className="text-lg font-semibold text-foreground mb-2">No matching notifications</h3>
                <p className="text-muted-foreground">Try another filter or load more records.</p>
              </div>
            ) : (
              <>
                {renderGroup("Today", grouped.today)}
                {renderGroup("Yesterday", grouped.yesterday)}
                {renderGroup("Earlier", grouped.older)}
              </>
            )}
            {listQuery.isError && notifications.length > 0 && <div className="border-t border-destructive bg-destructive p-3 text-center text-sm text-destructive" role="alert">The latest notifications could not be loaded. <Button size="sm" variant="ghost" onClick={() => void listQuery.refetch()}>Retry</Button></div>}
            {listQuery.hasNextPage && <div className="border-t border-border p-3 text-center"><Button variant="outline" onClick={() => void listQuery.fetchNextPage()} disabled={listQuery.isFetchingNextPage}>{listQuery.isFetchingNextPage ? "Loading..." : "Load more notifications"}</Button></div>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotificationsPage;
