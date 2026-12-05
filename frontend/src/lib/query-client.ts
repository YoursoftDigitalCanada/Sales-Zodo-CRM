import { QueryClient } from "@tanstack/react-query";

/* One app-wide cache. Any screen (or non-hook code through fetchQuery) that asks
   for the same key inside staleTime gets the cached answer instead of a new
   request, so the shell, the bell and a page no longer each fetch their own copy. */
export const SHARED_STALE_MS = 30_000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: SHARED_STALE_MS,
      gcTime: 10 * 60_000,
      retry: 1,
      // Pollers using refetchInterval stop while the tab is hidden.
      refetchIntervalInBackground: false,
    },
  },
});

export const pageIsVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

/** Shared keys for data more than one part of the app reads. */
export const sharedKeys = {
  notificationCounts: ["notification-counts"] as const,
  bellNotifications: ["notifications", "bell"] as const,
  navBadges: ["nav-badges"] as const,
  accessContext: ["access-context"] as const,
  branding: (tenantId: string) => ["workspace-branding", tenantId] as const,
};
