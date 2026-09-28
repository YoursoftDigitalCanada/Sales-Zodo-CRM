// src/pages/Notifications.tsx
import { useState, useMemo, useCallback } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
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
  info: { icon: Info, color: "text-blue-600", bg: "bg-blue-100" },
  success: { icon: CheckCircle2, color: "text-green-600", bg: "bg-green-100" },
  warning: { icon: AlertTriangle, color: "text-amber-600", bg: "bg-amber-100" },
  error: { icon: AlertTriangle, color: "text-red-600", bg: "bg-red-100" },
  message: { icon: MessageSquare, color: "text-[#0891B2]", bg: "bg-[#0891B2]/10" },
  task: { icon: CheckCircle2, color: "text-purple-600", bg: "bg-purple-100" },
  deal: { icon: DollarSign, color: "text-green-600", bg: "bg-green-100" },
  calendar: { icon: Calendar, color: "text-[#0891B2]", bg: "bg-[#0891B2]/10" },
  system: { icon: Settings, color: "text-[#475569]", bg: "bg-[#F1F5F9]" },
  mention: { icon: Users, color: "text-[#0891B2]", bg: "bg-[#0891B2]/10" },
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
        className={cn("group flex items-start gap-4 p-4 border-b border-[rgba(15,23,42,0.06)] transition-colors",
          (n.actionUrl || !n.read) && "cursor-pointer",
          !n.read ? "bg-[#0891B2]/5 hover:bg-[#0891B2]/8" : "hover:bg-[#F8FAFC]")}>
        {/* Checkbox + Icon */}
        <div className="flex items-center gap-3 pt-0.5" onClick={(e) => e.stopPropagation()}>
          <Checkbox checked={selectedIds.has(n.id)} aria-label={`Select ${n.title}`}
            onCheckedChange={(c) => { const s = new Set(selectedIds); if (c) s.add(n.id); else s.delete(n.id); setSelectedIds(s); }}
            className="border-slate-300 data-[state=checked]:bg-[#0891B2] data-[state=checked]:border-[#22D3EE]" />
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
                {!n.read && <div className="w-2 h-2 rounded-full bg-[#0891B2] shrink-0" />}
                <p className={cn("text-sm truncate", !n.read ? "font-semibold text-[#0F172A]" : "font-medium text-[#475569]")}>{n.title}</p>
              </div>
              <p className="text-xs text-[#94A3B8] mt-0.5 line-clamp-2">{n.message}</p>
              {n.sender && <p className="text-xs text-[#94A3B8] mt-1">from {n.sender.name}</p>}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="text-xs text-[#94A3B8] whitespace-nowrap">{formatTimestamp(n.timestamp)}</span>
            </div>
          </div>
          {/* Actions */}
          <div className="flex items-center gap-2 mt-2">
            {n.actionLabel && n.actionUrl && (
              <Button size="sm" variant="outline" className="h-7 text-xs rounded-md border-[rgba(15,23,42,0.06)] text-[#0891B2]"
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
                className="p-1.5 rounded-md hover:bg-white/10 transition-colors" title="Mark read">
                <MailOpen size={14} className="text-[#0891B2]" />
              </motion.button>}
              <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={(e) => { e.stopPropagation(); handleDeleteNotification(n.id); }}
                className="p-1.5 rounded-md hover:bg-red-50 transition-colors" title="Delete">
                <Trash2 size={14} className="text-[#94A3B8] hover:text-red-500" />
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
        <div className="px-4 py-2 bg-[#F8FAFC] border-b border-[rgba(15,23,42,0.06)]">
          <p className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">{title} ({items.length})</p>
        </div>
        <AnimatePresence>{items.map(renderNotification)}</AnimatePresence>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      <div className="flex-1 overflow-auto">
        <div className={cn("max-w-[1200px] mx-auto", isMobile ? "p-3" : "p-6")}>
          {/* Header */}
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className={cn("mb-6 flex", isMobile ? "flex-col gap-4" : "items-center justify-between")}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-[#0891B2]/10 flex items-center justify-center">
                <Bell size={20} className="text-[#0891B2]" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-[#0F172A]">Notifications</h1>
                <p className="text-sm text-[#94A3B8]">{stats ? `${stats.unread} unread · ${stats.total} total` : "Counts unavailable"}</p>
              </div>
            </div>
            <div className={cn("flex items-center gap-3", isMobile && "w-full flex-wrap")}>
              <Button variant="outline" size="sm" className="rounded-md border-[rgba(15,23,42,0.06)]"
                onClick={refreshNotifications} disabled={listQuery.isFetching || countsQuery.isFetching}>
                {listQuery.isFetching || countsQuery.isFetching ? <Loader2 size={16} className="mr-2 animate-spin" /> : <RefreshCw size={16} className="mr-2" />}Refresh
              </Button>
              <Button variant="outline" size="sm" className="rounded-md border-[rgba(15,23,42,0.06)]" onClick={handleMarkAllRead}
                disabled={!stats?.unread}>
                <CheckCheck size={16} className="mr-2" />Mark All Read
              </Button>
            </div>
          </motion.div>

          {/* Stats Cards */}
          <div className={cn("mb-6", isMobile ? "-mx-1 overflow-x-auto pb-1" : "")}>
            <div className={cn("grid gap-3 sm:gap-4", isMobile ? "grid-flow-col auto-cols-[180px] px-1" : "grid-cols-1 sm:grid-cols-2")}>
            {[
              { label: "Unread", value: stats?.unread ?? "-", icon: BellRing, color: "text-[#0891B2]", bg: "bg-[#0891B2]/10", onClick: () => { setSelectedIds(new Set()); setStatusFilter("unread"); } },
              { label: "Total", value: stats?.total ?? "-", icon: Bell, color: "text-[#475569]", bg: "bg-[#F1F5F9]", onClick: () => { setSelectedIds(new Set()); setStatusFilter("all"); } },
            ].map((stat, i) => (
              <motion.button key={i} type="button" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                whileHover={{ y: -4 }} onClick={stat.onClick} aria-pressed={statusFilter === (stat.label === "Unread" ? "unread" : "all")}
                className="w-full bg-white rounded-md p-4 border border-[rgba(15,23,42,0.06)] text-left hover:border-[#22D3EE]/30 hover:shadow-lg transition-all cursor-pointer">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-[#94A3B8]">{stat.label}</p>
                    <p className="text-xl sm:text-2xl font-bold text-[#0F172A]">{stat.value}</p>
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
            className="bg-white rounded-t-md border border-[rgba(15,23,42,0.06)] border-b-0 p-4">
            <div className={cn("flex items-center gap-3 flex-wrap", isMobile && "flex-col items-stretch")}>
              <div className="relative flex-1 min-w-[200px]">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                <Input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search loaded notifications..." aria-label="Search loaded notifications" className="pl-10 rounded-md border-[rgba(15,23,42,0.06)] h-10" />
                {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"><X size={14} /></button>}
              </div>
              <div className={cn("flex border border-[rgba(15,23,42,0.06)] rounded-md overflow-hidden", isMobile && "overflow-x-auto")}>
                {(["all", "unread", "read"] as const).map(s => (
                  <button key={s} onClick={() => { setSelectedIds(new Set()); setStatusFilter(s); }}
                    className={cn("px-3 py-2 text-xs font-medium transition-colors capitalize",
                      statusFilter === s ? "bg-[#0891B2] text-white" : "text-[#475569] hover:bg-[#F8FAFC]")}>
                    {s}
                  </button>
                ))}
              </div>
              <Select value={typeFilter} onValueChange={(value) => { setSelectedIds(new Set()); setTypeFilter(value); }}>
                <SelectTrigger className={cn("rounded-md border-[rgba(15,23,42,0.06)] h-10", isMobile ? "w-full" : "w-[150px]")}><SelectValue /></SelectTrigger>
                <SelectContent>{typeOptions.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {/* Bulk Actions */}
            <AnimatePresence>
              {selectedIds.size > 0 && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                  className={cn("mt-3 pt-3 border-t border-[rgba(15,23,42,0.06)]", isMobile ? "flex flex-wrap items-center gap-2" : "flex items-center gap-3")}>
                  <span className="text-sm text-[#475569]">{selectedIds.size} selected</span>
                  <Button size="sm" variant="outline" className="h-7 text-xs rounded-md" onClick={bulkMarkRead}>
                    <CheckCheck size={14} className="mr-1" />Mark Read
                  </Button>
                  <Button size="sm" variant="outline" className="h-7 text-xs rounded-md text-red-600 border-red-200 hover:bg-red-50" onClick={bulkDelete}>
                    <Trash2 size={14} className="mr-1" />Delete
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 text-xs rounded-md" onClick={() => setSelectedIds(new Set())}>Clear</Button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Notification List */}
          <div className="bg-white rounded-b-md border border-[rgba(15,23,42,0.06)] border-t-0 overflow-hidden">
            {listQuery.isPending ? (
              <div className="p-16 text-center">
                <Loader2 size={32} className="text-[#0891B2] animate-spin mx-auto mb-4" />
                <p className="text-[#94A3B8]">Loading notifications...</p>
              </div>
            ) : listQuery.isError && !notifications.length ? (
              <div className="p-12 text-center" role="alert">
                <p className="font-medium text-red-700">Notifications could not be loaded.</p>
                <Button className="mt-3" variant="outline" onClick={() => void listQuery.refetch()}>Retry</Button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-16 text-center">
                <div className="w-16 h-16 rounded-full bg-[#F1F5F9] flex items-center justify-center mx-auto mb-4">
                  <BellOff size={32} className="text-[#94A3B8]" />
                </div>
                <h3 className="text-lg font-semibold text-[#0F172A] mb-2">No matching notifications</h3>
                <p className="text-[#94A3B8]">Try another filter or load more records.</p>
              </div>
            ) : (
              <>
                {renderGroup("Today", grouped.today)}
                {renderGroup("Yesterday", grouped.yesterday)}
                {renderGroup("Earlier", grouped.older)}
              </>
            )}
            {listQuery.isError && notifications.length > 0 && <div className="border-t border-red-200 bg-red-50 p-3 text-center text-sm text-red-700" role="alert">The latest notifications could not be loaded. <Button size="sm" variant="ghost" onClick={() => void listQuery.refetch()}>Retry</Button></div>}
            {listQuery.hasNextPage && <div className="border-t border-[rgba(15,23,42,0.06)] p-3 text-center"><Button variant="outline" onClick={() => void listQuery.fetchNextPage()} disabled={listQuery.isFetchingNextPage}>{listQuery.isFetchingNextPage ? "Loading..." : "Load more notifications"}</Button></div>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotificationsPage;
