/**
 * Start downloading a page's code when the pointer rests on (or keyboard focus
 * reaches) its menu link, so the click shows the page without waiting for the
 * chunk. Same import specifiers as the lazy routes in App.tsx, so the bundler
 * serves the very same chunk.
 */
const ROUTE_IMPORTERS: Record<string, () => Promise<unknown>> = {
  "/dashboard": () => import("@/pages/Index"),
  "/tasks": () => import("@/pages/Tasks"),
  "/leads": () => import("@/pages/Leads/AllLeads"),
  "/deals": () => import("@/pages/Deals"),
  "/pipeline": () => import("@/pages/Kanban"),
  "/contacts": () => import("@/pages/ClientContactList"),
  "/client-list": () => import("@/pages/ClientList"),
  "/mail": () => import("@/pages/LetterBoxPage"),
  "/chats": () => import("@/pages/Chat"),
  "/calendar": () => import("@/pages/Calendar"),
  "/time-tracking": () => import("@/pages/TimeTracking"),
  "/quotes": () => import("@/pages/Quotes"),
  "/notifications": () => import("@/pages/Notifications"),
  "/reports": () => import("@/pages/reports/ReportsPage"),
  "/settings": () => import("@/pages/settings/SettingsPage"),
};

const started = new Set<string>();

export function prefetchRoute(path: string): void {
  const base = `/${path.split(/[?#]/)[0].split("/").filter(Boolean)[0] || ""}`;
  const importer = ROUTE_IMPORTERS[base];
  if (!importer || started.has(base)) return;
  started.add(base);
  importer().catch(() => started.delete(base));
}

/** Props for a menu link: prefetch on hover or keyboard focus. */
export const prefetchProps = (path: string) => ({
  onPointerEnter: () => prefetchRoute(path),
  onFocus: () => prefetchRoute(path),
});
