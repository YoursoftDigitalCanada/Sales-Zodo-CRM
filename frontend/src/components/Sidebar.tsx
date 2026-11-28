import { createContext, useContext, useEffect, useMemo, useState, useCallback } from "react";
import { Link, useLocation } from "react-router-dom";
import useIsMobile from "@/hooks/useIsMobile";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";
import { getTasks, type TaskEntity } from "@/features/tasks/services/tasks-service";
import { getNotificationCounts } from "@/features/notifications";
import { getEmails } from "@/features/emails/services/emails-service";
import { getTicketStats } from "@/services/supportTicketsService";
import { getLeaveRequests, getMyLeaveRequests } from "@/features/users/services/users-service";
import { getLeads, type LeadEntity } from "@/features/leads/services/leads-service";
import { getConversations } from "@/features/chat";
import {
  getStoredPermissions,
  hasModulePermission,
  hasPermissionCode,
  hasTenantAccessForPermissionCode,
  hasTenantAccessForPermissionModule,
} from "@/lib/access-control";
import {
  getEnabledFeatures,
  subscribeEnabledFeatures,
  type FeatureId,
} from "@/lib/enabled-features";
import { isRoofingProductVariant } from "@/lib/public-product-config";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import {
  LayoutDashboard,
  Calculator,
  Users,
  FolderKanban,
  FileText,
  CalendarCheck,
  Receipt,
  UserCog,
  ShoppingCart,
  Mail,
  MessageSquare,
  ChevronRight,
  Menu,
  X,
  Circle,
  Briefcase,
  Landmark,
  CalendarDays,
  LogOut,
  Settings,
  ChevronDown,
  Sparkles,
  Target,
  Contact,
  Clock,
  FileStack,
  BarChart3,
  TrendingUp,
  Bell,
  Plug,
  Shield,
  HelpCircle,
  CreditCard,
  Wallet,
  PieChart,
  Calendar,
  CheckSquare,
  Headphones,
  BookOpen,
  Globe,
  Zap,
  Package,
  Truck,
  Tags,
  Megaphone,
  Building2,
  Phone,
  UserPlus,
  GitBranch,
  Layers,
  Award,
  Star,
  CalendarOff,
  UserCheck,
  BadgeDollarSign,
  FileSignature,
  ClipboardCheck,
  Timer,
  Wrench,
  Import,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import {
  AUTH_ACCESS_UPDATED_EVENT,
  getStoredEmployee,
  getStoredTenant,
  isStoredEmployeeAdmin,
} from "@/features/auth/lib/auth-storage";
import { logoutCurrentSession } from "@/features/auth/services/auth-service";
import { useCalculatorStore } from "@/features/calculator/calculator-store";
import { hasTenantModuleAccess } from "@/lib/tenant-module-access";

// ============================================
// TYPES
// ============================================

interface SubMenuItem {
  title: string;
  path: string;
  featureId?: FeatureId | FeatureId[];
  permissionModule?: string | string[];
  permissionCodes?: readonly string[];
  tenantModules?: readonly string[];
  permissionAction?: string;
  roofingOnly?: boolean;
  adminOnly?: boolean;
  badge?: string | number;
  badgeColor?: "teal" | "gold" | "red" | "blue";
  isNew?: boolean;
}

interface NavigationItem {
  title: string;
  icon?: LucideIcon;
  path?: string;
  featureId?: FeatureId | FeatureId[];
  permissionModule?: string | string[];
  permissionCodes?: readonly string[];
  tenantModules?: readonly string[];
  permissionAction?: string;
  roofingOnly?: boolean;
  adminOnly?: boolean;
  isHeader?: boolean;
  submenu?: SubMenuItem[];
  badge?: string | number;
  badgeColor?: "teal" | "gold" | "red" | "blue";
  isNew?: boolean;
  isPro?: boolean;
}

interface SidebarProps {
  collapsed?: boolean;
  setCollapsed?: (value: boolean) => void;
  forceRender?: boolean;
  mobileOpen?: boolean;
  setMobileOpen?: (value: boolean) => void;
}

type BadgeColor = NonNullable<NavigationItem["badgeColor"]>;

interface SidebarRuntimeMetaEntry {
  badge?: string | number;
  badgeColor?: BadgeColor;
  isNew?: boolean;
}

type SidebarRuntimeMeta = Record<string, SidebarRuntimeMetaEntry>;

export const SidebarSuppressionContext = createContext<boolean>(false);

const SIDEBAR_META_KEYS = {
  tasks: "/tasks",
  pipeline: "/pipeline",
  letterbox: "/mail",
  chats: "/chats",
  tickets: "/support/tickets",
  notifications: "/notifications",
  leaveRequests: "/employees/leave-requests",
} as const;

const RECENT_LEAD_WINDOW_MS = 1000 * 60 * 60 * 24 * 3;

function applyRuntimeMeta(items: NavigationItem[], runtimeMeta: SidebarRuntimeMeta): NavigationItem[] {
  return items.map((item) => {
    const itemKey = item.path;
    const itemMeta = itemKey ? runtimeMeta[itemKey] : undefined;

    return {
      ...item,
      ...(itemMeta ? itemMeta : {}),
      submenu: item.submenu?.map((subItem) => {
        const subMeta = runtimeMeta[subItem.path];
        return subMeta ? { ...subItem, ...subMeta } : subItem;
      }),
    };
  });
}

function isPendingTask(task: TaskEntity): boolean {
  const status = String(task.status || "").toUpperCase();
  return status !== "DONE" && status !== "COMPLETED" && status !== "CANCELLED";
}

function isRecentLead(lead: LeadEntity): boolean {
  const createdAt = new Date(String(lead.createdAt || ""));
  if (Number.isNaN(createdAt.getTime())) {
    return false;
  }

  return Date.now() - createdAt.getTime() <= RECENT_LEAD_WINDOW_MS;
}

// ============================================
// NAVIGATION CONFIGURATION
// ============================================

const navigationItems: NavigationItem[] = [
  {
    title: "Dashboard",
    icon: LayoutDashboard,
    path: "/dashboard",
    permissionModule: "dashboard",
  },
  {
    title: "Calendar",
    icon: Calendar,
    path: "/calendar",
    featureId: "calendar",
    permissionModule: "calendar",
  },
  {
    title: "Tasks",
    icon: CheckSquare,
    path: "/tasks",
    featureId: "tasks",
    permissionModule: "tasks",
  },

  { title: "CRM", isHeader: true },
  {
    title: "Leads",
    icon: Target,
    path: "/leads",
    featureId: "leads",
    permissionModule: "leads",
  },
  {
    title: "Lead Sources",
    icon: Megaphone,
    path: "/leads/sources",
    featureId: "leads",
    permissionModule: "lead-sources",
  },
  {
    title: "Forms",
    icon: FileText,
    path: "/leads/sources/forms",
    featureId: "leads",
    permissionModule: "forms",
    tenantModules: ["leads"],
  },
  {
    title: "Organizations",
    icon: Building2,
    path: "/organizations",
    featureId: "clients",
    permissionModule: "clients",
  },
  {
    title: "Contacts",
    icon: Contact,
    path: "/contacts",
    featureId: "clients",
    permissionModule: "contacts",
  },
  {
    title: "Deals",
    icon: Briefcase,
    path: "/deals",
    featureId: "projects",
    permissionModule: "projects",
  },
  {
    title: "Notes",
    icon: StickyNote,
    path: "/notes",
    featureId: "projects",
    permissionModule: "projects",
  },

  { title: "Sales", isHeader: true },
  {
    title: "Task Pipeline",
    icon: FolderKanban,
    path: "/pipeline",
    featureId: "kanban",
    permissionModule: "task_pipeline",
  },
  {
    title: "Meetings",
    icon: CalendarCheck,
    path: "/meetings",
    featureId: "calendar",
    permissionModule: "meetings",
  },
  {
    title: "Calls",
    icon: Phone,
    path: "/calls",
    featureId: "letterbox",
    permissionModule: "calls",
  },
  {
    title: "Inspections",
    icon: ClipboardCheck,
    path: "/inspections",
    featureId: "leads",
    permissionModule: "leads",
    roofingOnly: true,
  },
  {
    title: "Time Tracking",
    icon: Timer,
    path: "/time-tracking",
    featureId: "timeTracking",
    permissionModule: "time-tracking",
  },
  {
    title: "Sequences",
    icon: GitBranch,
    path: "/sequences",
    featureId: "letterbox",
    permissionModule: "sequences",
  },
  {
    title: "Email Templates",
    icon: Mail,
    path: "/email-templates",
    featureId: "letterbox",
    permissionModule: "email_templates",
  },

  { title: "Finance", isHeader: true },
  {
    title: "Proposals",
    icon: FileText,
    path: "/proposals",
    featureId: "finance",
    permissionModule: "quotes",
  },
  {
    title: "Contracts",
    icon: FileSignature,
    path: "/contracts",
    featureId: "finance",
    permissionModule: "contracts",
  },
  {
    title: "Invoices",
    icon: Receipt,
    path: "/invoice",
    featureId: "finance",
    permissionModule: "invoices",
  },
  {
    title: "Payments",
    icon: Wallet,
    path: "/payments",
    featureId: "finance",
    permissionModule: "payments",
  },
  {
    title: "Bookkeeping",
    icon: Landmark,
    path: "/bookkeeping",
    featureId: "finance",
    permissionModule: "bookkeeping",
  },
  {
    title: "Services",
    icon: Wrench,
    path: "/services",
    featureId: "finance",
    permissionModule: "services",
  },
  {
    title: "Subscriptions",
    icon: CreditCard,
    path: "/subscriptions",
    featureId: "finance",
    permissionModule: "subscriptions",
  },
  {
    title: "Pricing Plans",
    icon: BadgeDollarSign,
    path: "/pricing-plans",
    featureId: "finance",
    permissionModule: "pricing_plans",
  },

  { title: "Communication", isHeader: true },
  {
    title: "Zodo Mail",
    icon: Mail,
    path: "/mail",
    featureId: "letterbox",
    permissionCodes: ["emails.view", "emails.send"],
  },
  {
    title: "Chats",
    icon: MessageSquare,
    path: "/chats",
    featureId: "chat",
    permissionModule: "chat",
  },
  {
    title: "Notifications",
    icon: Bell,
    path: "/notifications",
    permissionModule: "notifications",
  },
  {
    title: "Documents",
    icon: FileStack,
    path: "/documents",
    featureId: "files",
    permissionModule: "files",
    tenantModules: ["files", "documents"],
  },

  { title: "AI", isHeader: true },
  {
    title: "Sales Assistant",
    icon: Sparkles,
    path: "/ai/sales-assistant",
    featureId: "aiAssistant",
    permissionModule: "sales_assistant",
  },
  {
    title: "Business AI Context",
    icon: Sparkles,
    path: "/ai/business-context",
    featureId: "aiAssistant",
    permissionModule: "settings",
  },
  {
    title: "Prospecting",
    icon: Sparkles,
    path: "/ai/prospecting",
    featureId: "aiAssistant",
    permissionModule: "automation",
  },
  {
    title: "Email Generator",
    icon: Zap,
    path: "/ai/email-generator",
    featureId: "aiAssistant",
    permissionModule: "email_generator",
  },
  {
    title: "Lead Scoring",
    icon: Award,
    path: "/ai/lead-scoring",
    featureId: "aiAssistant",
    permissionModule: "lead_scoring",
  },
  {
    title: "Deal Insights",
    icon: PieChart,
    path: "/ai/deal-insights",
    featureId: "aiAssistant",
    permissionModule: "deal_insights",
  },

  { title: "Team", isHeader: true },
  {
    title: "Users",
    icon: Users,
    path: "/users",
    featureId: "team",
    permissionModule: "users",
  },
  {
    title: "Roles",
    icon: Shield,
    path: "/roles",
    featureId: "team",
    permissionModule: "roles",
  },
  {
    title: "Employees",
    icon: UserCog,
    path: "/employees",
    featureId: "team",
    permissionModule: "employees",
  },

  { title: "Analytics", isHeader: true },
  {
    title: "Reports",
    icon: BarChart3,
    path: "/reports",
    featureId: "reports",
    permissionModule: "reports",
    tenantModules: ["reports"],
  },
  {
    title: "Forecast",
    icon: TrendingUp,
    path: "/forecast",
    featureId: "analytics",
    permissionModule: "forecast",
  },
  {
    title: "Website Analytics",
    icon: Globe,
    path: "/website-analytics",
    featureId: "analytics",
    permissionModule: "website_analytics",
    tenantModules: ["analytics"],
    isNew: true,
  },

  { title: "Settings", isHeader: true },
  {
    title: "Settings",
    icon: Settings,
    path: "/settings/general",
    permissionModule: "settings",
  },
  {
    title: "Integrations",
    icon: Plug,
    path: "/integrations",
    permissionCodes: ["settings.view", "settings.manage-integrations"],
  },
  {
    title: "Automation",
    icon: Zap,
    path: "/automation",
    featureId: "aiAssistant",
    permissionModule: "automation",
  },
  {
    title: "Data Import",
    icon: Import,
    path: "/data-import",
    featureId: "leads",
    permissionModule: "leads",
    permissionAction: "import",
  },
  {
    title: "Help Center",
    icon: HelpCircle,
    path: "/help",
    featureId: "support",
    permissionModule: "support",
  },
];

// ============================================
// FEATURE FILTERING
// ============================================

const hasFeatureAccess = (
  required: FeatureId | FeatureId[] | undefined,
  enabled: Set<FeatureId>
): boolean => {
  if (!required) return true;
  const list = Array.isArray(required) ? required : [required];
  return list.some((f) => enabled.has(f));
};

// ============================================
// PERMISSION-BASED FILTERING
// ============================================

const hasNavigationAccess = (
  item: Pick<NavigationItem, "permissionModule" | "permissionCodes" | "permissionAction">,
  userPermissions: string[] | null,
  isOwnerOrAdmin: boolean,
  enabledTenantModules: unknown,
): boolean => {
  if (item.permissionCodes?.length) {
    return item.permissionCodes.some((code) =>
      hasPermissionCode(code, userPermissions, isOwnerOrAdmin)
      && hasTenantAccessForPermissionCode(code, enabledTenantModules)
    );
  }

  const modules = item.permissionModule
    ? (Array.isArray(item.permissionModule) ? item.permissionModule : [item.permissionModule])
    : [];
  return modules.length === 0 || modules.some((module) =>
    hasModulePermission(module, userPermissions, isOwnerOrAdmin, item.permissionAction)
    && hasTenantAccessForPermissionModule(module, enabledTenantModules)
  );
};

const filterNavigationItems = (
  items: NavigationItem[],
  enabled: Set<FeatureId>,
  enabledTenantModules: unknown,
  userPermissions: string[] | null,
  isOwnerOrAdmin: boolean
): NavigationItem[] => {
  const sections: Array<{ header: NavigationItem | null; items: NavigationItem[] }> = [];
  let current: { header: NavigationItem | null; items: NavigationItem[] } = {
    header: null,
    items: [],
  };

  for (const item of items) {
    if (item.isHeader) {
      if (current.header || current.items.length > 0) sections.push(current);
      current = { header: item, items: [] };
      continue;
    }
    current.items.push(item);
  }
  sections.push(current);

  const filtered: NavigationItem[] = [];

  for (const section of sections) {
    const visibleItems = section.items
      .map((item) => {
        if (item.roofingOnly && !isRoofingProductVariant) return null;

        // Feature gate check
        if (!hasFeatureAccess(item.featureId, enabled)) return null;
        if (!hasTenantModuleAccess(item.tenantModules, enabledTenantModules)) return null;

        if (!isOwnerOrAdmin && item.adminOnly) return null;

        if (!hasNavigationAccess(item, userPermissions, isOwnerOrAdmin, enabledTenantModules)) return null;

        // Regular link item
        if (!item.submenu) return item;

        // Submenu group: filter children
        const submenu = item.submenu
          .filter((sub) => {
            if (sub.roofingOnly && !isRoofingProductVariant) return false;
            if (!hasFeatureAccess(sub.featureId ?? item.featureId, enabled)) return false;
            if (!hasTenantModuleAccess(sub.tenantModules, enabledTenantModules)) return false;
            if (!isOwnerOrAdmin && sub.adminOnly) return false;
            if (!hasNavigationAccess(sub, userPermissions, isOwnerOrAdmin, enabledTenantModules)) return false;
            return true;
          })
          .map((sub) => ({ ...sub }));

        if (submenu.length === 0) return null;

        return { ...item, submenu };
      })
      .filter(Boolean) as NavigationItem[];

    if (visibleItems.length === 0) continue;
    if (section.header) filtered.push(section.header);
    filtered.push(...visibleItems);
  }

  return filtered;
};

// ============================================
// BADGE COMPONENT
// ============================================

const Badge = ({
  children,
  color = "teal",
  size = "sm"
}: {
  children: React.ReactNode;
  color?: "teal" | "gold" | "red" | "blue";
  size?: "xs" | "sm";
}) => {
  const colorClasses = {
    teal: "bg-primary text-primary-foreground",
    gold: "bg-warning text-foreground",
    red: "bg-destructive text-destructive-foreground",
    blue: "bg-info text-info-foreground",
  };

  const sizeClasses = {
    xs: "text-[9px] px-1 py-0.5 min-w-[14px]",
    sm: "text-[10px] px-1.5 py-0.5 min-w-[18px]",
  };

  return (
    <span className={cn(
      "rounded-full font-bold inline-flex items-center justify-center",
      colorClasses[color],
      sizeClasses[size]
    )}>
      {children}
    </span>
  );
};

// ============================================
// NEW/PRO TAG COMPONENT
// ============================================

const Tag = ({ type }: { type: "new" | "pro" }) => {
  if (type === "new") {
    return (
      <span className="rounded-md bg-brand-surface px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-active">
        New
      </span>
    );
  }
  return (
    <span className="flex items-center gap-0.5 rounded-md bg-subtle px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
      <Star size={8} className="fill-current" />
      Pro
    </span>
  );
};

function getBrandInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "WS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

// ============================================
// MAIN SIDEBAR COMPONENT
// ============================================

export function Sidebar({
  collapsed,
  setCollapsed,
  forceRender = false,
  mobileOpen = false,
  setMobileOpen,
}: SidebarProps) {
  const suppressSidebar = useContext(SidebarSuppressionContext);
  if (suppressSidebar && !forceRender) return null;

  return (
    <SidebarContent
      collapsed={collapsed}
      setCollapsed={setCollapsed}
      forceRender={forceRender}
      mobileOpen={mobileOpen}
      setMobileOpen={setMobileOpen}
    />
  );
}

function SidebarContent({
  collapsed: controlledCollapsed,
  setCollapsed: controlledSetCollapsed,
  mobileOpen = false,
  setMobileOpen,
}: SidebarProps) {
  const { branding } = useWorkspaceBranding();
  const { isMobile, isTablet } = useIsMobile();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = isMobile ? false : (isTablet ? true : (controlledCollapsed ?? internalCollapsed));
  const setCollapsed = controlledSetCollapsed ?? setInternalCollapsed;

  const closeMobileDrawer = useCallback(() => {
    setMobileOpen?.(false);
  }, [setMobileOpen]);

  const location = useLocation();
  const [enabledFeatures, setEnabledFeaturesState] = useState<FeatureId[]>(() =>
    getEnabledFeatures()
  );
  const [openSubmenus, setOpenSubmenus] = useState<{ [key: string]: boolean }>({});
  const [user, setUser] = useState<{ firstName: string; lastName: string; email?: string; avatar?: string } | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [upgradeDismissed, setUpgradeDismissed] = useState(false);
  const [userPermissions, setUserPermissions] = useState<string[] | null>(() => getStoredPermissions());
  const [enabledTenantModules, setEnabledTenantModules] = useState<unknown>(() => getStoredTenant()?.enabledModules);
  const [isOwnerOrAdmin, setIsOwnerOrAdmin] = useState(() => isStoredEmployeeAdmin(getStoredEmployee()));
  const [runtimeNavigationMeta, setRuntimeNavigationMeta] = useState<SidebarRuntimeMeta>({});
  const openCalculator = useCalculatorStore((state) => state.openCalculator);
  const storedTenantName = getStoredTenant()?.name?.trim();
  const brandName = branding?.companyName?.trim() || storedTenantName || "Sales CRM";
  const brandLogoUrl = branding?.logoUrl || "/favicon.svg";
  const brandInitials = getBrandInitials(brandName);

  useEffect(() => {
    return subscribeEnabledFeatures(() =>
      setEnabledFeaturesState(getEnabledFeatures())
    );
  }, []);

  // Load user permissions from localStorage
  useEffect(() => {
    const loadPermissions = () => {
      try {
        setUserPermissions(getStoredPermissions());
        setIsOwnerOrAdmin(isStoredEmployeeAdmin(getStoredEmployee()));
        setEnabledTenantModules(getStoredTenant()?.enabledModules);
      } catch (e) {
        console.error("Failed to parse permissions");
      }
    };
    loadPermissions();
    window.addEventListener("storage", loadPermissions);
    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, loadPermissions);
    return () => {
      window.removeEventListener("storage", loadPermissions);
      window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, loadPermissions);
    };
  }, []);

  const enabledFeatureSet = useMemo(
    () => new Set<FeatureId>(enabledFeatures),
    [enabledFeatures]
  );

  const runtimeNavigationItems = useMemo(
    () => applyRuntimeMeta(navigationItems, runtimeNavigationMeta),
    [runtimeNavigationMeta]
  );

  const visibleNavigationItems = useMemo(
    () => filterNavigationItems(runtimeNavigationItems, enabledFeatureSet, enabledTenantModules, userPermissions, isOwnerOrAdmin),
    [enabledFeatureSet, enabledTenantModules, runtimeNavigationItems, userPermissions, isOwnerOrAdmin]
  );

  useEffect(() => {
    const canAccessItem = (featureId?: FeatureId, permissionModule?: string) =>
      hasFeatureAccess(featureId, enabledFeatureSet) &&
      hasNavigationAccess({ permissionModule }, userPermissions, isOwnerOrAdmin, enabledTenantModules);

    const loadSidebarMeta = async () => {
      const requests: Array<Promise<SidebarRuntimeMeta>> = [];

      if (canAccessItem("tasks", "tasks")) {
        requests.push(
          getTasks({ limit: 200 })
            .then((tasks) => {
              const pendingCount = tasks.filter(isPendingTask).length;
              return pendingCount > 0
                ? {
                    [SIDEBAR_META_KEYS.tasks]: {
                      badge: pendingCount,
                      badgeColor: "red" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      if (canAccessItem("leads", "leads")) {
        requests.push(
          getLeads({ limit: 20, sortBy: "createdAt", sortOrder: "desc" })
            .then((leads) => ({
              [SIDEBAR_META_KEYS.pipeline]: {
                isNew: leads.some(isRecentLead),
              },
            }))
            .catch(() => ({}))
        );
      }

      if (canAccessItem("letterbox", "emails")) {
        requests.push(
          getEmails({ folder: "INBOX", limit: 200 })
            .then((emails) => {
              const unreadCount = emails.filter((email) => !email.isRead).length;
              return unreadCount > 0
                ? {
                    [SIDEBAR_META_KEYS.letterbox]: {
                      badge: unreadCount,
                      badgeColor: "teal" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      if (canAccessItem("chat", "chat")) {
        requests.push(
          getConversations()
            .then((conversations) => {
              const unreadCount = conversations.reduce((total, conversation) => total + Number(conversation.unreadCount || 0), 0);
              return unreadCount > 0
                ? {
                    [SIDEBAR_META_KEYS.chats]: {
                      badge: unreadCount,
                      badgeColor: "teal" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      if (canAccessItem("support", "support")) {
        requests.push(
          getTicketStats()
            .then((stats) => {
              const activeTickets = Number(stats.open || 0) + Number(stats.inProgress || 0) + Number(stats.waiting || 0);
              return activeTickets > 0
                ? {
                    [SIDEBAR_META_KEYS.tickets]: {
                      badge: activeTickets,
                      badgeColor: "red" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      if (canAccessItem(undefined, "notifications")) {
        requests.push(
          getNotificationCounts()
            .then((counts) => {
              const unreadCount = Number(counts.unread || 0);
              return unreadCount > 0
                ? {
                    [SIDEBAR_META_KEYS.notifications]: {
                      badge: unreadCount,
                      badgeColor: "red" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      if (canAccessItem("team", "employees")) {
        requests.push(
          (isOwnerOrAdmin ? getLeaveRequests() : getMyLeaveRequests())
            .then((requestsList) => {
              const pendingCount = requestsList.filter((request) => request.status === "pending").length;
              return pendingCount > 0
                ? {
                    [SIDEBAR_META_KEYS.leaveRequests]: {
                      badge: pendingCount,
                      badgeColor: "gold" as const,
                    },
                  }
                : {};
            })
            .catch(() => ({}))
        );
      }

      const results = await Promise.all(requests);
      setRuntimeNavigationMeta(Object.assign({}, ...results));
    };

    void loadSidebarMeta();

    const intervalId = window.setInterval(() => {
      void loadSidebarMeta();
    }, 60000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [enabledFeatureSet, enabledTenantModules, isOwnerOrAdmin, location.pathname, userPermissions]);

  // Auto-open submenu if current path is inside it
  useEffect(() => {
    visibleNavigationItems.forEach((item) => {
      if (item.submenu) {
        const isActive = item.submenu.some((sub) =>
          location.pathname === sub.path || location.pathname.startsWith(sub.path + '/')
        );
        if (isActive) {
          setOpenSubmenus((prev) => ({ ...prev, [item.title]: true }));
        }
      }
    });
  }, [location.pathname, visibleNavigationItems]);

  useEffect(() => {
    closeMobileDrawer();
  }, [location.pathname, closeMobileDrawer]);

  useEffect(() => {
    const loadUser = () => {
      const storedUser = localStorage.getItem("user");
      if (storedUser) {
        try {
          setUser(JSON.parse(storedUser));
        } catch (e) {
          console.error("Failed to parse user data");
        }
      }
    };
    loadUser();
    window.addEventListener("storage", loadUser);
    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, loadUser);
    return () => {
      window.removeEventListener("storage", loadUser);
      window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, loadUser);
    };
  }, []);

  const toggleSubmenu = (title: string) => {
    setOpenSubmenus((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  const getInitials = () => (user ? (user.firstName[0] + user.lastName[0]).toUpperCase() : "GU");
  const getFullName = () => (user ? `${user.firstName} ${user.lastName}` : "Guest User");
  const getEmail = () => user?.email || "guest@yoursoft.ca";
  const getAvatar = () => (user?.avatar && typeof user.avatar === "string" ? user.avatar : "");

  // Check if path is active (exact match or starts with for nested routes)
  const isActive = (path: string) => {
    if (path === "/employees") {
      return location.pathname === "/employees" || location.pathname === "/employees/all";
    }
    return location.pathname === path;
  };

  // Check if any submenu item is active
  const isSubmenuActive = (submenu: SubMenuItem[]) => {
    return submenu.some((item) => {
      if (item.path === "/employees") {
        return location.pathname === "/employees" || location.pathname === "/employees/all";
      }
      return location.pathname === item.path || location.pathname.startsWith(item.path + '/');
    });
  };

  // Calculate total notifications/badges for collapsed tooltip
  const getTotalBadge = (item: NavigationItem): number | null => {
    if (item.badge && typeof item.badge === "number") return item.badge;
    if (item.submenu) {
      const total = item.submenu.reduce((acc, sub) => {
        if (sub.badge && typeof sub.badge === "number") return acc + sub.badge;
        return acc;
      }, 0);
      return total > 0 ? total : null;
    }
    return null;
  };

  // On mobile, sidebar is hidden unless mobileOpen is true
  const sidebarVisible = isMobile ? mobileOpen : true;

  return (
    <>
      {/* Mobile overlay backdrop */}
      {isMobile && mobileOpen && (
        <div
          className="sidebar-overlay"
          onClick={closeMobileDrawer}
          aria-hidden
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed top-0 left-0 h-screen z-[46] transition-all duration-300 flex flex-col bg-card border-r border-border",
          collapsed ? "w-20" : "w-60",
          isMobile && !mobileOpen && "-translate-x-full",
          isMobile && mobileOpen && "translate-x-0 shadow-panel",
        )}
      >

        {/* Header */}
        <div className="relative flex h-[62px] items-center justify-between px-5 border-b border-border flex-shrink-0">
          <AnimatePresence mode="wait">
            {!collapsed ? (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="flex flex-1 items-center"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] border border-border bg-subtle">
                    {brandLogoUrl ? (
                      <img
                        src={brandLogoUrl}
                        alt={brandName}
                        className="h-full w-full object-contain p-1"
                      />
                    ) : (
                      <span className="text-sm font-bold uppercase tracking-[0.14em] text-brand-active">{brandInitials}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-bold leading-tight tracking-[-0.02em] text-foreground">
                      {brandName}
                    </p>
                    <p className="truncate text-[9px] font-semibold uppercase leading-tight tracking-[0.14em] text-muted-foreground">
                      Workspace CRM
                    </p>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                className="mx-auto"
              >
                <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-[10px] border border-border bg-subtle">
                  {brandLogoUrl ? (
                    <img
                      src={brandLogoUrl}
                      alt={brandName}
                      className="h-full w-full object-contain p-1"
                    />
                  ) : (
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-brand-active">{brandInitials}</span>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className={cn("flex items-center gap-1", collapsed && "mx-auto")}>
            {!collapsed ? (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => openCalculator()}
                className="rounded-lg p-1.5 text-muted-foreground transition-all hover:bg-brand-hover hover:text-brand-active"
                title="Open calculator (Alt+C)"
                aria-label="Open calculator"
              >
                <Calculator size={17} />
              </motion.button>
            ) : null}
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                if (isMobile) {
                  closeMobileDrawer();
                  return;
                }
                setCollapsed(!collapsed);
              }}
              className={cn(
                "rounded-lg p-1.5 text-muted-foreground transition-all hover:bg-brand-hover hover:text-brand-active",
                collapsed && "mx-auto"
              )}
            >
              {collapsed ? <Menu size={17} /> : <X size={17} />}
            </motion.button>
          </div>
        </div>

        {/* Navigation */}
        <nav className="relative flex-1 overflow-y-auto p-3 space-y-1 custom-scrollbar">
          {visibleNavigationItems.map((item, index) => {
            // Header
            if (item.isHeader) {
              return !collapsed ? (
                <motion.div
                  key={index}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="pt-4 pb-1 first:pt-0"
                >
                  <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                    {item.title}
                  </p>
                </motion.div>
              ) : (
                <div key={index} className="my-2 mx-2 border-t border-border" />
              );
            }

            const Icon = item.icon;
            const totalBadge = getTotalBadge(item);

            // Submenu
            if (item.submenu) {
              const isOpen = openSubmenus[item.title];
              const hasActiveChild = isSubmenuActive(item.submenu);

              return (
                <div key={index}>
                  <motion.button
                    whileHover={{ x: collapsed ? 0 : 3 }}
                    onClick={() => !collapsed && toggleSubmenu(item.title)}
                    className={cn(
                      "flex min-h-10 w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 transition-all group relative",
                      hasActiveChild
                        ? "bg-brand-surface text-brand-active"
                        : "text-muted-foreground hover:bg-brand-hover hover:text-foreground",
                      collapsed && "justify-center px-3"
                    )}
                  >
                    {/* Left accent bar for active parent */}
                    {hasActiveChild && !collapsed && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full" />
                    )}
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        "transition-colors",
                        hasActiveChild ? "text-brand-active" : "text-muted-foreground group-hover:text-foreground"
                      )}>
                        {Icon && <Icon size={17} strokeWidth={1.8} />}
                      </div>
                      {!collapsed && (
                        <span className="font-medium text-[13px]">{item.title}</span>
                      )}
                    </div>
                    {!collapsed && (
                      <div className="flex items-center gap-2">
                        {item.isNew && <Tag type="new" />}
                        {item.isPro && <Tag type="pro" />}
                        {item.badge && (
                          <Badge color={item.badgeColor}>{item.badge}</Badge>
                        )}
                        <motion.div
                          animate={{ rotate: isOpen ? 90 : 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </motion.div>
                      </div>
                    )}

                    {/* Tooltip for collapsed state */}
                    {collapsed && (
                      <div className="absolute left-full ml-2 px-3 py-2 bg-popover border border-border rounded-[10px] text-popover-foreground text-sm font-medium opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all whitespace-nowrap z-50 shadow-pop">
                        <div className="flex items-center gap-2">
                          {item.title}
                          {totalBadge && <Badge color="red" size="xs">{totalBadge}</Badge>}
                        </div>
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1 w-2 h-2 bg-popover border-l border-b border-border rotate-45" />
                      </div>
                    )}
                  </motion.button>

                  <AnimatePresence>
                    {!collapsed && isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="pl-4 mt-1 space-y-0.5 border-l-2 border-border ml-6">
                          {item.submenu.map((subItem, subIndex) => (
                            <motion.div
                              key={subIndex}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: subIndex * 0.05 }}
                            >
                              {subItem.path.startsWith("javascript:") ? (
                                <span
                                  role="link"
                                  aria-disabled="true"
                                  className={cn(
                                    "flex min-h-8 items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[12.5px] transition-all group/sub cursor-not-allowed opacity-60",
                                    "text-muted-foreground hover:bg-brand-hover hover:text-foreground"
                                  )}
                                  title="Coming Soon"
                                >
                                  <div className="flex items-center gap-2">
                                    <Circle className="h-1.5 w-1.5 fill-muted-foreground" />
                                    <span>{subItem.title}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 text-[8px] font-bold bg-subtle text-muted-foreground rounded uppercase tracking-wider">Soon</span>
                                    {subItem.isNew && <Tag type="new" />}
                                  </div>
                                </span>
                              ) : (
                                <Link
                                  to={subItem.path}
                                  className={cn(
                                    "flex min-h-8 items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[12.5px] transition-all group/sub",
                                    isActive(subItem.path)
                                      ? "bg-brand-surface text-brand-active font-semibold"
                                      : "text-muted-foreground hover:bg-brand-hover hover:text-foreground"
                                  )}
                                >
                                  <div className="flex items-center gap-2">
                                    <Circle
                                      className={cn(
                                        "h-1.5 w-1.5 transition-all",
                                        isActive(subItem.path)
                                          ? "fill-brand-active scale-125"
                                          : "fill-muted-foreground group-hover/sub:fill-brand-active"
                                      )}
                                    />
                                    <span>{subItem.title}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    {subItem.isNew && <Tag type="new" />}
                                    {subItem.badge && (
                                      <Badge color={subItem.badgeColor} size="xs">
                                        {subItem.badge}
                                      </Badge>
                                    )}
                                  </div>
                                </Link>
                              )}
                            </motion.div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            }

            // Regular Link
            return (
              <motion.div key={index} whileHover={{ x: collapsed ? 0 : 3 }}>
                {(item.path || "").startsWith("javascript:") ? (
                  <span
                    role="link"
                    aria-disabled="true"
                    className={cn(
                      "flex min-h-10 items-center justify-between gap-3 px-2.5 py-2 rounded-[10px] transition-all group relative cursor-not-allowed opacity-60",
                      "text-muted-foreground hover:bg-brand-hover hover:text-foreground",
                      collapsed && "justify-center px-3"
                    )}
                    title="Coming Soon"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="text-muted-foreground group-hover:text-foreground transition-colors">
                        {Icon && <Icon size={17} strokeWidth={1.8} />}
                      </div>
                      {!collapsed && (
                        <span className="font-medium text-[13px]">{item.title}</span>
                      )}
                    </div>
                    {!collapsed && (
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 text-[8px] font-bold bg-subtle text-muted-foreground rounded uppercase tracking-wider">Soon</span>
                        {item.isNew && <Tag type="new" />}
                      </div>
                    )}
                    {collapsed && (
                      <div className="absolute left-full ml-2 px-3 py-2 bg-popover border border-border rounded-[10px] text-popover-foreground text-sm font-medium opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all whitespace-nowrap z-50 shadow-pop">
                        <div className="flex items-center gap-2">
                          {item.title}
                          <span className="px-1.5 py-0.5 text-[8px] font-bold bg-subtle text-muted-foreground rounded uppercase">Soon</span>
                        </div>
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1 w-2 h-2 bg-popover border-l border-b border-border rotate-45" />
                      </div>
                    )}
                  </span>
                ) : (
                  <Link
                    to={item.path || "#"}
                    className={cn(
                      "flex min-h-10 items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] transition-all group relative",
                      isActive(item.path!)
                        ? "bg-brand-surface text-brand-active"
                        : "text-muted-foreground hover:bg-brand-hover hover:text-foreground",
                      collapsed && "justify-center px-3"
                    )}
                  >
                    {/* Active Indicator */}
                    {isActive(item.path!) && (
                      <motion.div
                        layoutId="activeIndicator"
                        className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r-full"
                      />
                    )}

                    <div className="flex items-center gap-2.5">
                      <div className={cn(
                        "transition-colors",
                        isActive(item.path!) ? "text-brand-active" : "text-muted-foreground group-hover:text-foreground"
                      )}>
                        {Icon && <Icon size={17} strokeWidth={1.8} />}
                        {collapsed && item.badge && (
                          <span className="absolute -top-1 -right-1 w-2 h-2 bg-destructive rounded-full" />
                        )}
                      </div>
                      {!collapsed && (
                        <span className="font-medium text-[13px]">{item.title}</span>
                      )}
                    </div>

                    {!collapsed && (
                      <div className="flex items-center gap-1.5">
                        {item.isNew && <Tag type="new" />}
                        {item.isPro && <Tag type="pro" />}
                        {item.badge && (
                          <Badge color={item.badgeColor}>{item.badge}</Badge>
                        )}
                      </div>
                    )}

                    {/* Tooltip for collapsed state */}
                    {collapsed && (
                      <div className="absolute left-full ml-2 px-3 py-2 bg-popover border border-border rounded-[10px] text-popover-foreground text-sm font-medium opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all whitespace-nowrap z-50 shadow-pop">
                        <div className="flex items-center gap-2">
                          {item.title}
                          {item.badge && typeof item.badge === "number" && (
                            <Badge color={item.badgeColor} size="xs">{item.badge}</Badge>
                          )}
                          {item.isNew && <Tag type="new" />}
                        </div>
                        <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1 w-2 h-2 bg-popover border-l border-b border-border rotate-45" />
                      </div>
                    )}
                  </Link>
                )}
              </motion.div>
            );
          })}
        </nav>

        {/* Upgrade Banner - Only when expanded + plan-aware + dismissible */}
        {!collapsed && !upgradeDismissed && hasFeatureAccess("finance", enabledFeatureSet) && hasNavigationAccess({ permissionModule: "pricing_plans" }, userPermissions, isOwnerOrAdmin, enabledTenantModules) && (() => {
          // Read plan from localStorage
          let plan = 'free';
          try {
            const storedUser = localStorage.getItem('user');
            if (storedUser) {
              const parsed = JSON.parse(storedUser);
              plan = (parsed.subscriptionTier || parsed.planType || 'free').toLowerCase();
            }
          } catch {
            plan = 'free';
          }
          // Don't show for premium/pro users
          if (plan === 'premium' || plan === 'pro') return null;
          const upgradeTarget = plan === 'standard' ? 'Premium' : plan === 'basic' ? 'Standard or Premium' : 'Pro';
          return (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="mx-3 mb-3"
            >
              <div className="relative overflow-hidden rounded-[14px] border border-primary/15 bg-gradient-to-br from-brand-surface to-primary/10 p-3 dark:border-primary/25 dark:from-white/[0.04] dark:to-primary/[0.12]">
                <button
                  onClick={() => setUpgradeDismissed(true)}
                  aria-label="Dismiss upgrade offer"
                  className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-card/60 hover:text-foreground dark:hover:bg-white/10"
                >
                  <X size={14} />
                </button>
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Award size={14} />
                  </span>
                  <span className="text-[13px] font-semibold text-foreground">Upgrade to {upgradeTarget}</span>
                </div>
                <p className="mb-3 text-[11.5px] leading-relaxed text-muted-foreground">
                  Unlock advanced analytics, custom reports, and more.
                </p>
                <Link
                  to="/pricing-plans"
                  onClick={closeMobileDrawer}
                  className="block w-full rounded-[10px] bg-primary py-2 text-center text-[11.5px] font-semibold text-primary-foreground shadow-[0_6px_16px_-6px_hsl(var(--primary)/0.6)] transition-colors hover:bg-brand-active"
                >
                  Upgrade Now
                </Link>
              </div>
            </motion.div>
          );
        })()}

        {/* User Footer */}
        <div className="relative flex-shrink-0 border-t border-border p-3">
          <AnimatePresence>
            {!collapsed ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {/* User Menu Toggle */}
                <motion.button
                  whileHover={{ scale: 1.01 }}
                  onClick={() => setShowUserMenu(!showUserMenu)}
                  className="flex w-full items-center gap-2.5 rounded-[14px] border border-border bg-card p-2 transition-colors hover:bg-brand-hover group"
                >
                  <div className="relative">
                    {getAvatar() ? (
                      <img
                        src={getAvatar()}
                        alt={getFullName()}
                        className="h-8 w-8 rounded-[10px] object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand-surface text-[11px] font-bold text-brand-active">
                        {getInitials()}
                      </div>
                    )}
                    <motion.div
                      animate={{ scale: [1, 1.2, 1] }}
                      transition={{ repeat: Infinity, duration: 2, delay: 1 }}
                      className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-success"
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="truncate text-[12px] font-semibold text-foreground">
                      {getFullName()}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">{getEmail()}</p>
                  </div>
                  <motion.div
                    animate={{ rotate: showUserMenu ? 180 : 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <ChevronDown size={16} className="text-muted-foreground" />
                  </motion.div>
                </motion.button>

                {/* User Dropdown Menu */}
                <AnimatePresence>
                  {showUserMenu && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 10 }}
                      className="absolute bottom-full left-4 right-4 mb-2 overflow-hidden rounded-[14px] border border-border bg-popover shadow-pop"
                    >
                      <div className="border-b border-border p-3">
                        <p className="text-[11px] text-muted-foreground">Signed in as</p>
                        <p className="truncate text-[13px] font-medium text-foreground">
                          {getEmail()}
                        </p>
                      </div>
                      <Link
                        to="/profile"
                        className="flex items-center gap-3 px-4 py-2.5 text-muted-foreground transition-colors hover:bg-brand-hover hover:text-foreground"
                      >
                        <UserCog size={18} />
                        <span className="text-sm font-medium">My Profile</span>
                      </Link>
                      {hasNavigationAccess({ permissionModule: "settings" }, userPermissions, isOwnerOrAdmin, enabledTenantModules) && (
                        <Link
                          to="/settings"
                          className="flex items-center gap-3 px-4 py-2.5 text-muted-foreground transition-colors hover:bg-brand-hover hover:text-foreground"
                        >
                          <Settings size={18} />
                          <span className="text-sm font-medium">Settings</span>
                        </Link>
                      )}
                      {hasFeatureAccess("support", enabledFeatureSet) && hasNavigationAccess({ permissionModule: "support" }, userPermissions, isOwnerOrAdmin, enabledTenantModules) && (
                        <Link
                          to="/help"
                          className="flex items-center gap-3 px-4 py-2.5 text-muted-foreground transition-colors hover:bg-brand-hover hover:text-foreground"
                        >
                          <HelpCircle size={18} />
                          <span className="text-sm font-medium">Help & Support</span>
                        </Link>
                      )}
                      <div className="border-t border-border">
                        <button
                          onClick={async () => {
                            await logoutCurrentSession().catch(() => undefined);
                            window.location.href = "/login";
                          }}
                          className="flex w-full items-center gap-3 px-4 py-3 text-destructive transition-all hover:bg-destructive/10"
                        >
                          <LogOut size={18} />
                          <span className="text-sm font-medium">Logout</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex justify-center"
              >
                <motion.div
                  whileHover={{ scale: 1.1 }}
                  className="group relative cursor-pointer"
                  onClick={() => setCollapsed(false)}
                >
                  {getAvatar() ? (
                    <img
                      src={getAvatar()}
                      alt={getFullName()}
                      className="h-9 w-9 rounded-[10px] object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary text-sm font-bold text-primary-foreground">
                      {getInitials()}
                    </div>
                  )}
                  <div className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-success" />

                  {/* Tooltip */}
                  <div className="absolute left-full ml-2 px-3 py-2 bg-popover border border-border rounded-[10px] text-popover-foreground text-sm font-medium opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all whitespace-nowrap z-50 shadow-pop">
                    {getFullName()}
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-1 w-2 h-2 bg-popover border-l border-b border-border rotate-45" />
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Version Badge */}
        {!collapsed && (
          <div className="px-3 pb-3">
            <div className="rounded-[10px] border border-border bg-subtle px-3 py-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">Version</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-medium text-muted-foreground">v2.1.0</span>
                  <span className="h-1.5 w-1.5 rounded-full bg-success" />
                </div>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Spacer — hidden on mobile, matches sidebar width on desktop */}
      {!isMobile && (
        <div
          className={cn(
            "flex-shrink-0 transition-all duration-300 hide-mobile",
            collapsed ? "w-20" : "w-60"
          )}
        />
      )}

      {/* Custom Scrollbar Styles */}
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 3px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(148, 163, 184, 0.15);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(148, 163, 184, 0.3);
        }
      `}</style>
    </>
  );
}
