// Shared navigation state for the Planora shell. Loads the user's features,
// permissions and tenant modules once (and the live badge counts the old
// sidebar showed), so the rail and the top-bar tabs read the same data.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { getTasks, type TaskEntity } from "@/features/tasks/services/tasks-service";
import { getNotificationCounts } from "@/features/notifications";
import { getEmails } from "@/features/emails/services/emails-service";
import { getTicketStats } from "@/services/supportTicketsService";
import { getLeaveRequests, getMyLeaveRequests } from "@/features/users/services/users-service";
import { getLeads, type LeadEntity } from "@/features/leads/services/leads-service";
import { getConversations } from "@/features/chat";
import { getStoredPermissions } from "@/lib/access-control";
import { getEnabledFeatures, subscribeEnabledFeatures, type FeatureId } from "@/lib/enabled-features";
import {
  AUTH_ACCESS_UPDATED_EVENT,
  getStoredEmployee,
  getStoredTenant,
  isStoredEmployeeAdmin,
} from "@/features/auth/lib/auth-storage";
import {
  NAV_META_KEYS,
  findActiveNav,
  getVisibleNavGroups,
  hasFeatureAccess,
  hasNavigationAccess,
  type NavGroup,
  type NavGroupId,
  type NavItem,
  type NavRuntimeMeta,
} from "./navigation";
import { isLiveDataOn } from "@/lib/appearance-prefs";

/** True while the workspace shell is on screen; pages that still render their own chrome check it. */
export const SidebarSuppressionContext = createContext<boolean>(false);

const RECENT_LEAD_WINDOW_MS = 1000 * 60 * 60 * 24 * 3;
const META_REFRESH_MS = 60_000;
const LAST_PATH_STORAGE_KEY = "zodo.shell.lastPathByGroup";

function isPendingTask(task: TaskEntity): boolean {
  const status = String(task.status || "").toUpperCase();
  return status !== "DONE" && status !== "COMPLETED" && status !== "CANCELLED";
}

function isRecentLead(lead: LeadEntity): boolean {
  const createdAt = new Date(String(lead.createdAt || ""));
  if (Number.isNaN(createdAt.getTime())) return false;
  return Date.now() - createdAt.getTime() <= RECENT_LEAD_WINDOW_MS;
}

function readLastPaths(): Partial<Record<NavGroupId, string>> {
  try {
    return JSON.parse(sessionStorage.getItem(LAST_PATH_STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

interface WorkspaceNavigationValue {
  groups: NavGroup[];
  activeGroup: NavGroup | null;
  activeItem: NavItem | null;
  /** Where a rail click on this group should go: the last module visited in it, else its first. */
  groupEntryPath: (group: NavGroup) => string;
}

const WorkspaceNavigationContext = createContext<WorkspaceNavigationValue | null>(null);

export function WorkspaceNavigationProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [enabledFeatures, setEnabledFeatures] = useState<FeatureId[]>(() => getEnabledFeatures());
  const [userPermissions, setUserPermissions] = useState<string[] | null>(() => getStoredPermissions());
  const [enabledTenantModules, setEnabledTenantModules] = useState<unknown>(() => getStoredTenant()?.enabledModules);
  const [isOwnerOrAdmin, setIsOwnerOrAdmin] = useState(() => isStoredEmployeeAdmin(getStoredEmployee()));
  const [runtimeMeta, setRuntimeMeta] = useState<NavRuntimeMeta>({});
  const lastPaths = useRef(readLastPaths());
  const lastGroupId = useRef<NavGroupId | null>(null);

  useEffect(() => subscribeEnabledFeatures(() => setEnabledFeatures(getEnabledFeatures())), []);

  useEffect(() => {
    const loadAccess = () => {
      try {
        setUserPermissions(getStoredPermissions());
        setIsOwnerOrAdmin(isStoredEmployeeAdmin(getStoredEmployee()));
        setEnabledTenantModules(getStoredTenant()?.enabledModules);
      } catch {
        console.error("Failed to parse permissions");
      }
    };
    loadAccess();
    window.addEventListener("storage", loadAccess);
    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, loadAccess);
    return () => {
      window.removeEventListener("storage", loadAccess);
      window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, loadAccess);
    };
  }, []);

  const enabledFeatureSet = useMemo(() => new Set<FeatureId>(enabledFeatures), [enabledFeatures]);

  const groups = useMemo(
    () => getVisibleNavGroups({ enabledFeatures: enabledFeatureSet, enabledTenantModules, userPermissions, isOwnerOrAdmin }, runtimeMeta),
    [enabledFeatureSet, enabledTenantModules, isOwnerOrAdmin, runtimeMeta, userPermissions],
  );

  // Live badge counts — same sources, rules and refresh cadence as the old sidebar.
  useEffect(() => {
    const canAccess = (featureId?: FeatureId, permissionModule?: string) =>
      hasFeatureAccess(featureId, enabledFeatureSet)
      && hasNavigationAccess({ permissionModule }, userPermissions, isOwnerOrAdmin, enabledTenantModules);

    let cancelled = false;
    const loadMeta = async () => {
      const requests: Array<Promise<NavRuntimeMeta>> = [];

      if (canAccess("tasks", "tasks")) {
        requests.push(
          getTasks({ limit: 200 })
            .then((tasks) => {
              const pending = tasks.filter(isPendingTask).length;
              return pending > 0 ? { [NAV_META_KEYS.tasks]: { badge: pending, badgeColor: "red" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      if (canAccess("leads", "leads")) {
        requests.push(
          getLeads({ limit: 20, sortBy: "createdAt", sortOrder: "desc" })
            .then((leads) => ({ [NAV_META_KEYS.pipeline]: { isNew: leads.some(isRecentLead) } }))
            .catch(() => ({})),
        );
      }

      if (canAccess("letterbox", "emails")) {
        requests.push(
          getEmails({ folder: "INBOX", limit: 200 })
            .then((emails) => {
              const unread = emails.filter((email) => !email.isRead).length;
              return unread > 0 ? { [NAV_META_KEYS.letterbox]: { badge: unread, badgeColor: "teal" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      if (canAccess("chat", "chat")) {
        requests.push(
          getConversations()
            .then((conversations) => {
              const unread = conversations.reduce((total, conversation) => total + Number(conversation.unreadCount || 0), 0);
              return unread > 0 ? { [NAV_META_KEYS.chats]: { badge: unread, badgeColor: "teal" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      if (canAccess("support", "support")) {
        requests.push(
          getTicketStats()
            .then((stats) => {
              const active = Number(stats.open || 0) + Number(stats.inProgress || 0) + Number(stats.waiting || 0);
              return active > 0 ? { [NAV_META_KEYS.tickets]: { badge: active, badgeColor: "red" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      if (canAccess(undefined, "notifications")) {
        requests.push(
          getNotificationCounts()
            .then((counts) => {
              const unread = Number(counts.unread || 0);
              return unread > 0 ? { [NAV_META_KEYS.notifications]: { badge: unread, badgeColor: "red" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      if (canAccess("team", "employees")) {
        requests.push(
          (isOwnerOrAdmin ? getLeaveRequests() : getMyLeaveRequests())
            .then((list) => {
              const pending = list.filter((request) => request.status === "pending").length;
              return pending > 0 ? { [NAV_META_KEYS.leaveRequests]: { badge: pending, badgeColor: "gold" as const } } : {};
            })
            .catch(() => ({})),
        );
      }

      const results = await Promise.all(requests);
      if (!cancelled) setRuntimeMeta(Object.assign({}, ...results));
    };

    void loadMeta();
    const intervalId = window.setInterval(() => {
      // Settings › Appearance › Live data turns background refreshes off.
      if (isLiveDataOn()) void loadMeta();
    }, META_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [enabledFeatureSet, enabledTenantModules, isOwnerOrAdmin, location.pathname, userPermissions]);

  const active = useMemo(() => findActiveNav(location.pathname, groups), [groups, location.pathname]);

  // Pages outside any module (profile, detail screens) keep the group the user came from.
  const activeGroup = active?.group
    ?? groups.find((group) => group.id === lastGroupId.current)
    ?? null;

  useEffect(() => {
    if (!active) return;
    lastGroupId.current = active.group.id;
    lastPaths.current = { ...lastPaths.current, [active.group.id]: location.pathname + location.search };
    try {
      sessionStorage.setItem(LAST_PATH_STORAGE_KEY, JSON.stringify(lastPaths.current));
    } catch {
      // Session storage is optional; the rail falls back to the group's first module.
    }
  }, [active, location.pathname, location.search]);

  const groupEntryPath = useCallback((group: NavGroup) => {
    const remembered = lastPaths.current[group.id];
    const rememberedPath = remembered?.split("?")[0];
    const stillAllowed = rememberedPath && findActiveNav(rememberedPath, [group]);
    return stillAllowed ? remembered : group.items[0].path;
  }, []);

  const value = useMemo<WorkspaceNavigationValue>(
    () => ({ groups, activeGroup, activeItem: active?.item ?? null, groupEntryPath }),
    [active, activeGroup, groupEntryPath, groups],
  );

  return <WorkspaceNavigationContext.Provider value={value}>{children}</WorkspaceNavigationContext.Provider>;
}

export function useWorkspaceNavigation(): WorkspaceNavigationValue {
  const value = useContext(WorkspaceNavigationContext);
  if (!value) throw new Error("useWorkspaceNavigation must be used inside WorkspaceNavigationProvider");
  return value;
}
