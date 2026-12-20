import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  DollarSign,
  MessageSquare,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

import { useToast } from "@/components/ui/use-toast";
import {
  getNotificationCounts,
  getNotifications,
  markAllAsRead as markAllNotificationsAsRead,
  markNotificationAsRead,
  type NotificationEntity,
} from "@/features/notifications";
import { resolveNotificationTarget } from "@/features/notifications/utils/notification-navigation";
import {
  NOTIFICATION_PREFERENCES_UPDATED_EVENT,
  readStoredNotificationPreferences,
  writeStoredNotificationPreferences,
} from "@/features/settings/lib/notification-preferences";
import {
  getNotificationSettings,
  type NotificationSettings,
} from "@/features/settings/services/settings-service";
import { cn } from "@/lib/utils";
import { isLiveDataOn, isQuietHoursNow } from "@/lib/appearance-prefs";
import { pageIsVisible, queryClient, sharedKeys } from "@/lib/query-client";
import { onLiveChange } from "@/lib/live-events";

interface NotificationBellProps {
  className?: string;
  buttonClassName?: string;
  iconClassName?: string;
  iconSize?: number;
  badgeClassName?: string;
  dropdownClassName?: string;
}

interface BellNotification {
  id: string;
  title: string;
  message: string;
  read: boolean;
  target?: string;
  time: string;
  icon: LucideIcon;
  iconClassName: string;
  iconBgClassName: string;
}

const notificationTypeConfig: Record<
  string,
  { icon: LucideIcon; iconClassName: string; iconBgClassName: string }
> = {
  info: {
    icon: Activity,
    iconClassName: "text-primary",
    iconBgClassName: "bg-primary/10",
  },
  success: {
    icon: CheckCircle2,
    iconClassName: "text-success",
    iconBgClassName: "bg-success/10",
  },
  warning: {
    icon: AlertTriangle,
    iconClassName: "text-warning",
    iconBgClassName: "bg-warning/10",
  },
  error: {
    icon: AlertTriangle,
    iconClassName: "text-destructive",
    iconBgClassName: "bg-destructive/10",
  },
  message: {
    icon: MessageSquare,
    iconClassName: "text-primary",
    iconBgClassName: "bg-primary/10",
  },
  task: {
    icon: CheckCircle2,
    iconClassName: "text-primary",
    iconBgClassName: "bg-primary/10",
  },
  deal: {
    icon: DollarSign,
    iconClassName: "text-success",
    iconBgClassName: "bg-success/10",
  },
  calendar: {
    icon: Calendar,
    iconClassName: "text-primary",
    iconBgClassName: "bg-primary/10",
  },
  system: {
    icon: Settings,
    iconClassName: "text-muted-foreground",
    iconBgClassName: "bg-subtle",
  },
  mention: {
    icon: Users,
    iconClassName: "text-primary",
    iconBgClassName: "bg-primary/10",
  },
};

function formatRelativeTime(timestamp: string): string {
  const date = new Date(timestamp).getTime();

  if (Number.isNaN(date)) {
    return "";
  }

  const diffSeconds = Math.floor((Date.now() - date) / 1000);

  if (diffSeconds < 60) return "Just now";
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`;
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`;
  if (diffSeconds < 172800) return "Yesterday";

  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function normalizeNotification(notification: NotificationEntity): BellNotification {
  const normalizedType = typeof notification.type === "string" ? notification.type.toLowerCase() : "info";
  const config = notificationTypeConfig[normalizedType] || notificationTypeConfig.info;

  return {
    id: notification.id,
    title: notification.title || "Notification",
    message: notification.message || "",
    read: Boolean(notification.isRead),
    target: resolveNotificationTarget(notification),
    time: formatRelativeTime(notification.createdAt),
    icon: config.icon,
    iconClassName: config.iconClassName,
    iconBgClassName: config.iconBgClassName,
  };
}

/** After a read change, other bells, the menu badge and the Notifications page refresh. */
function invalidateNotificationCaches() {
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  void queryClient.invalidateQueries({ queryKey: sharedKeys.notificationCounts });
  void queryClient.invalidateQueries({ queryKey: sharedKeys.navBadges });
}

export function NotificationBell({
  className,
  buttonClassName,
  iconClassName,
  iconSize = 18,
  badgeClassName,
  dropdownClassName,
}: NotificationBellProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const panelId = useId();
  const hasLoadedRef = useRef(false);
  const announcedIdsRef = useRef<Set<string>>(new Set());
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  // The dropdown shows the latest 10; the badge uses the server's unread total.
  const [serverUnread, setServerUnread] = useState<number | null>(null);
  const [preferences, setPreferences] = useState<NotificationSettings>(() => readStoredNotificationPreferences());

  useEffect(() => {
    let isActive = true;

    const loadPreferences = async () => {
      try {
        const nextPreferences = await getNotificationSettings();

        if (!isActive) {
          return;
        }

        const stored = writeStoredNotificationPreferences(nextPreferences);
        setPreferences(stored);
      } catch {
        // Some users may not have permission to read workspace notification settings directly.
      }
    };

    void loadPreferences();

    const handlePreferencesUpdate = (event: Event) => {
      const detail = (event as CustomEvent<NotificationSettings>).detail;

      if (detail) {
        setPreferences(detail);
        return;
      }

      setPreferences(readStoredNotificationPreferences());
    };

    window.addEventListener(NOTIFICATION_PREFERENCES_UPDATED_EVENT, handlePreferencesUpdate as EventListener);

    return () => {
      isActive = false;
      window.removeEventListener(NOTIFICATION_PREFERENCES_UPDATED_EVENT, handlePreferencesUpdate as EventListener);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    // Move focus into the panel so keyboard users land on the list.
    const raf = window.requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      window.cancelAnimationFrame(raf);
    };
  }, [isOpen]);

  // The panel is anchored to the bell, which isn't at the screen edge on phones;
  // nudge it back inside the viewport instead of letting it run off the left side.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!isOpen || !panel) return;
    panel.style.transform = "";
    const rect = panel.getBoundingClientRect();
    const margin = 8;
    if (rect.left < margin) {
      panel.style.transform = `translateX(${Math.ceil(margin - rect.left)}px)`;
    }
  }, [isOpen]);

  const loadedUnread = useMemo(
    () => notifications.filter((notification) => !notification.read).length,
    [notifications],
  );
  const unreadCount = serverUnread === null ? loadedUnread : Math.max(serverUnread, loadedUnread);

  const openTarget = useCallback(
    (target?: string) => {
      if (!target) {
        navigate("/notifications");
        return;
      }

      if (/^https?:\/\//i.test(target)) {
        window.open(target, "_blank", "noopener,noreferrer");
        return;
      }

      navigate(target.startsWith("/") ? target : `/${target}`);
    },
    [navigate],
  );

  // Read through a ref so a settings change doesn't rebuild the loader and refetch.
  const desktopNotificationsRef = useRef(preferences.desktopNotifications);
  desktopNotificationsRef.current = preferences.desktopNotifications;

  const maybeShowDesktopNotifications = useCallback((items: BellNotification[]) => {
    if (
      typeof window === "undefined"
      || !("Notification" in window)
      || Notification.permission !== "granted"
      || !desktopNotificationsRef.current
    ) {
      return;
    }

    // Settings › Notifications › Quiet hours: alerts stay in the bell but don't pop up.
    const quiet = isQuietHoursNow();

    for (const item of items) {
      if (item.read || announcedIdsRef.current.has(item.id)) {
        continue;
      }

      announcedIdsRef.current.add(item.id);
      if (quiet) {
        continue;
      }

      const browserNotification = new Notification(item.title, {
        body: item.message,
        tag: item.id,
      });

      browserNotification.onclick = () => {
        window.focus();
        openTarget(item.target);
        browserNotification.close();
      };
    }
  }, [openTarget]);

  const loadNotifications = useCallback(
    async (silent = false) => {
      if (!silent) {
        setIsLoading(true);
      }

      try {
        // Shared cache: other bells on the page and the Notifications screen reuse
        // these answers instead of each sending their own request. Opening the
        // dropdown (non-silent) always asks the server again.
        const staleTime = silent ? 20_000 : 0;
        const [data, counts] = await Promise.all([
          queryClient.fetchQuery({
            queryKey: sharedKeys.bellNotifications,
            queryFn: () => getNotifications({ limit: 10 }),
            staleTime,
          }),
          queryClient
            .fetchQuery({ queryKey: sharedKeys.notificationCounts, queryFn: getNotificationCounts, staleTime })
            .catch(() => null),
        ]);
        const nextNotifications = data.map(normalizeNotification);
        setNotifications(nextNotifications);
        setServerUnread(counts && typeof counts.unread === "number" ? counts.unread : null);

        if (hasLoadedRef.current) {
          maybeShowDesktopNotifications(nextNotifications);
        } else {
          nextNotifications.forEach((item) => announcedIdsRef.current.add(item.id));
          hasLoadedRef.current = true;
        }
      } catch (error) {
        if (!silent) {
          toast({
            title: "Notifications unavailable",
            description: "Could not load notifications right now.",
            variant: "destructive",
          });
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [maybeShowDesktopNotifications, toast],
  );

  useEffect(() => {
    void loadNotifications(true);

    const intervalId = window.setInterval(() => {
      // Settings › Appearance › Live data turns background refreshes off; hidden tabs don't poll.
      if (!isLiveDataOn() || !pageIsVisible()) return;
      void loadNotifications(true);
    }, 60000);

    // A new notification arrives as a live signal (the shared cache is already invalidated).
    const stopLive = onLiveChange(["notifications"], () => void loadNotifications(true));

    return () => {
      window.clearInterval(intervalId);
      stopLive();
    };
  }, [loadNotifications]);

  const handleNotificationClick = useCallback(
    async (notification: BellNotification) => {
      setNotifications((current) =>
        current.map((item) =>
          item.id === notification.id
            ? {
                ...item,
                read: true,
              }
            : item,
        ),
      );

      try {
        if (!notification.read) {
          await markNotificationAsRead(notification.id);
          invalidateNotificationCaches();
          setServerUnread((current) => (current === null ? current : Math.max(0, current - 1)));
        }
      } catch {
        // Keep the optimistic UI state.
      }

      setIsOpen(false);
      openTarget(notification.target);
    },
    [openTarget],
  );

  const handleMarkAllRead = useCallback(async () => {
    setNotifications((current) =>
      current.map((notification) => ({
        ...notification,
        read: true,
      })),
    );

    try {
      await markAllNotificationsAsRead();
      invalidateNotificationCaches();
      setServerUnread(0);
    } catch {
      toast({
        title: "Could not update notifications",
        description: "Please try again in a moment.",
        variant: "destructive",
      });
      // Show the real read state again instead of the optimistic one.
      void loadNotifications(true);
    }
  }, [loadNotifications, toast]);

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => {
          const nextOpen = !isOpen;
          setIsOpen(nextOpen);

          if (nextOpen) {
            // Asks the server again; the list we already have stays on screen meanwhile.
            void loadNotifications();
          }
        }}
        className={cn(
          "relative overflow-visible rounded-card border border-border bg-card p-2 text-muted-foreground transition-colors hover:text-muted-foreground",
          buttonClassName,
        )}
      >
        <Bell size={iconSize} className={cn("text-muted-foreground", iconClassName)} />
        {unreadCount > 0 && (
          <span
            className={cn(
              "absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-card bg-accent px-1 text-[9px] font-bold leading-none text-accent-foreground",
              badgeClassName,
            )}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* CSS entrance (same fade/scale/rise as before) keeps the animation library out of the first download. */}
      {isOpen && (
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="Notifications"
            tabIndex={-1}
            className={cn(
              "outline-none animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-2 duration-150",
              "absolute right-0 z-50 mt-2 w-[calc(100vw-2rem)] max-w-80 overflow-hidden rounded-card border border-border bg-card shadow-card sm:w-80",
              dropdownClassName,
            )}
          >
            <div className="flex items-center justify-between border-b border-border p-4">
              <h4 className="font-semibold text-foreground">Notifications</h4>
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground"
                disabled={unreadCount === 0}
              >
                Mark all as read
              </button>
            </div>

            {isLoading && notifications.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground" role="status">Loading notifications…</div>
            ) : notifications.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm font-medium text-foreground">No notifications yet</p>
                <p className="mt-1 text-xs text-muted-foreground">You&apos;re all caught up.</p>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto">
                {notifications.map((notification) => {
                  const Icon = notification.icon;

                  return (
                    <button
                      key={notification.id}
                      type="button"
                      onClick={() => void handleNotificationClick(notification)}
                      className={cn(
                        "flex w-full items-start gap-3 border-b border-border p-4 text-left transition-colors last:border-b-0 hover:bg-background",
                        !notification.read && "bg-primary/5",
                      )}
                    >
                      <div
                        className={cn(
                          "flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-md",
                          notification.iconBgClassName,
                        )}
                      >
                        <Icon size={18} className={notification.iconClassName} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2">
                          {!notification.read && (
                            <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-primary" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                "truncate text-sm text-foreground",
                                notification.read ? "font-medium" : "font-semibold",
                              )}
                            >
                              {notification.title}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                              {notification.message}
                            </p>
                            <p className="mt-1 text-[11px] text-muted-foreground">{notification.time}</p>
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="border-t border-border bg-card p-3 text-center">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  navigate("/notifications");
                }}
                className="text-sm font-medium text-primary hover:underline"
              >
                View all notifications
              </button>
            </div>
          </div>
      )}
    </div>
  );
}
