import api from "@/lib/axios";

export type NavBadgeSource = "tasks" | "leads" | "emails" | "chat" | "support" | "notifications" | "leave";

export interface NavBadges {
  tasksPending?: number;
  leadsRecent?: boolean;
  emailsUnread?: number;
  chatUnread?: number;
  ticketsActive?: number;
  notificationsUnread?: number;
  leavePending?: number;
}

/** Every workspace-menu count in one request (backend: GET /nav/badges). */
export async function getNavBadges(sources: NavBadgeSource[]): Promise<NavBadges> {
  if (sources.length === 0) return {};
  const response = await api.get("/nav/badges", { params: { sources: sources.join(",") } });
  return (response.data?.data ?? response.data ?? {}) as NavBadges;
}
