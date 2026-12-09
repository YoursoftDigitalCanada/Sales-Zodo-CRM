// Workspace navigation: every CRM module, the group it belongs to, and the
// feature / permission / tenant-module checks that decide whether a user sees it.
// The access rules were moved unchanged from the old components/Sidebar.tsx.
// Groups drive the Planora shell: one rail icon per group, the group's modules
// as tabs in the top bar.
import {
  Bot,
  Award,
  BadgeDollarSign,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  CalendarCheck,
  CheckSquare,
  ClipboardCheck,
  Contact,
  CreditCard,
  FileSignature,
  FileStack,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  HelpCircle,
  Import,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Phone,
  PieChart,
  Plug,
  Receipt,
  Settings,
  Shield,
  Sparkles,
  StickyNote,
  Target,
  Timer,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  hasModulePermission,
  hasPermissionCode,
  hasTenantAccessForPermissionCode,
  hasTenantAccessForPermissionModule,
} from "@/lib/access-control";
import type { FeatureId } from "@/lib/enabled-features";
import { isRoofingProductVariant } from "@/lib/public-product-config";
import { hasTenantModuleAccess } from "@/lib/tenant-module-access";

export type NavBadgeColor = "teal" | "gold" | "red" | "blue";

export interface NavItem {
  title: string;
  icon: LucideIcon;
  path: string;
  featureId?: FeatureId | FeatureId[];
  permissionModule?: string | string[];
  permissionCodes?: readonly string[];
  tenantModules?: readonly string[];
  permissionAction?: string;
  roofingOnly?: boolean;
  adminOnly?: boolean;
  badge?: string | number;
  badgeColor?: NavBadgeColor;
  isNew?: boolean;
}

export type NavGroupId =
  | "home"
  | "crm"
  | "sales"
  | "finance"
  | "communication"
  | "ai"
  | "team"
  | "analytics"
  | "settings";

export interface NavGroup {
  id: NavGroupId;
  title: string;
  icon: LucideIcon;
  items: NavItem[];
}

export interface NavRuntimeMetaEntry {
  badge?: string | number;
  badgeColor?: NavBadgeColor;
  isNew?: boolean;
}

export type NavRuntimeMeta = Record<string, NavRuntimeMetaEntry>;

/** Paths whose live counts are fetched by the navigation provider. */
export const NAV_META_KEYS = {
  tasks: "/tasks",
  pipeline: "/pipeline",
  letterbox: "/mail",
  chats: "/chats",
  tickets: "/support/tickets",
  notifications: "/notifications",
  leaveRequests: "/employees/leave-requests",
} as const;

// ============================================
// NAVIGATION CONFIGURATION
// ============================================

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "home",
    title: "Home",
    icon: LayoutGrid,
    items: [
      { title: "Dashboard", icon: LayoutDashboard, path: "/dashboard", permissionModule: "dashboard" },
      { title: "Calendar", icon: Calendar, path: "/calendar", featureId: "calendar", permissionModule: "calendar" },
      { title: "Tasks", icon: CheckSquare, path: "/tasks", featureId: "tasks", permissionModule: "tasks" },
    ],
  },
  {
    id: "crm",
    title: "CRM",
    icon: Users,
    items: [
      { title: "Leads", icon: Target, path: "/leads", featureId: "leads", permissionModule: "leads" },
      { title: "Lead Sources", icon: Megaphone, path: "/leads/sources", featureId: "leads", permissionModule: "lead-sources" },
      {
        title: "Forms",
        icon: FileText,
        path: "/leads/sources/forms",
        featureId: "leads",
        permissionModule: "forms",
        tenantModules: ["leads"],
      },
      { title: "Organizations", icon: Building2, path: "/organizations", featureId: "clients", permissionModule: "clients" },
      { title: "Contacts", icon: Contact, path: "/contacts", featureId: "clients", permissionModule: "contacts" },
      { title: "Deals", icon: Briefcase, path: "/deals", featureId: "projects", permissionModule: "projects" },
      { title: "Notes", icon: StickyNote, path: "/notes", featureId: "projects", permissionModule: "projects" },
    ],
  },
  {
    id: "sales",
    title: "Sales",
    icon: TrendingUp,
    items: [
      { title: "Task Pipeline", icon: FolderKanban, path: "/pipeline", featureId: "kanban", permissionModule: "task_pipeline" },
      { title: "Meetings", icon: CalendarCheck, path: "/meetings", featureId: "calendar", permissionModule: "meetings" },
      { title: "Calls", icon: Phone, path: "/calls", featureId: "letterbox", permissionModule: "calls" },
      {
        title: "Inspections",
        icon: ClipboardCheck,
        path: "/inspections",
        featureId: "leads",
        permissionModule: "leads",
        roofingOnly: true,
      },
      { title: "Time Tracking", icon: Timer, path: "/time-tracking", featureId: "timeTracking", permissionModule: "time-tracking" },
      { title: "Sequences", icon: GitBranch, path: "/sequences", featureId: "letterbox", permissionModule: "sequences" },
      { title: "Email Templates", icon: Mail, path: "/email-templates", featureId: "letterbox", permissionModule: "email_templates" },
    ],
  },
  {
    id: "finance",
    title: "Finance",
    icon: Wallet,
    items: [
      { title: "Proposals", icon: FileText, path: "/proposals", featureId: "finance", permissionModule: "quotes" },
      { title: "Contracts", icon: FileSignature, path: "/contracts", featureId: "finance", permissionModule: "contracts" },
      { title: "Invoices", icon: Receipt, path: "/invoice", featureId: "finance", permissionModule: "invoices" },
      { title: "Payments", icon: Wallet, path: "/payments", featureId: "finance", permissionModule: "payments" },
      { title: "Bookkeeping", icon: Landmark, path: "/bookkeeping", featureId: "finance", permissionModule: "bookkeeping" },
      { title: "Services", icon: Wrench, path: "/services", featureId: "finance", permissionModule: "services" },
      { title: "Subscriptions", icon: CreditCard, path: "/subscriptions", featureId: "finance", permissionModule: "subscriptions" },
      { title: "Pricing Plans", icon: BadgeDollarSign, path: "/pricing-plans", featureId: "finance", permissionModule: "pricing_plans" },
    ],
  },
  {
    id: "communication",
    title: "Communication",
    icon: MessageCircle,
    items: [
      { title: "Zodo Mail", icon: Mail, path: "/mail", featureId: "letterbox", permissionCodes: ["emails.view", "emails.send"] },
      { title: "Chats", icon: MessageSquare, path: "/chats", featureId: "chat", permissionModule: "chat" },
      { title: "Notifications", icon: Bell, path: "/notifications", permissionModule: "notifications" },
      {
        title: "Documents",
        icon: FileStack,
        path: "/documents",
        featureId: "files",
        permissionModule: "files",
        tenantModules: ["files", "documents"],
      },
    ],
  },
  {
    id: "ai",
    title: "AI",
    icon: Sparkles,
    items: [
      { title: "Sales Assistant", icon: Sparkles, path: "/ai/sales-assistant", featureId: "aiAssistant", permissionModule: "sales_assistant" },
      { title: "AI Sales Rep", icon: Bot, path: "/ai/sales-rep", featureId: "aiAssistant", permissionModule: "sales_assistant" },
      { title: "Meeting Booking", icon: CalendarCheck, path: "/booking-pages", featureId: "aiAssistant", permissionModule: "sales_assistant" },
      { title: "Email Generator", icon: Zap, path: "/ai/email-generator", featureId: "aiAssistant", permissionModule: "email_generator" },
      { title: "Lead Scoring", icon: Award, path: "/ai/lead-scoring", featureId: "aiAssistant", permissionModule: "lead_scoring" },
      { title: "Deal Insights", icon: PieChart, path: "/ai/deal-insights", featureId: "aiAssistant", permissionModule: "deal_insights" },
    ],
  },
  {
    id: "team",
    title: "Team",
    icon: UserCog,
    items: [
      { title: "Users", icon: Users, path: "/users", featureId: "team", permissionModule: "users" },
      { title: "Roles", icon: Shield, path: "/roles", featureId: "team", permissionModule: "roles" },
      { title: "Employees", icon: UserCog, path: "/employees", featureId: "team", permissionModule: "employees" },
    ],
  },
  {
    id: "analytics",
    title: "Analytics",
    icon: PieChart,
    items: [
      {
        title: "Reports",
        icon: BarChart3,
        path: "/reports",
        featureId: "reports",
        permissionModule: "reports",
        tenantModules: ["reports"],
      },
      { title: "Forecast", icon: TrendingUp, path: "/forecast", featureId: "analytics", permissionModule: "forecast" },
      {
        title: "Website Analytics",
        icon: Globe,
        path: "/website-analytics",
        featureId: "analytics",
        permissionModule: "website_analytics",
        tenantModules: ["analytics"],
        isNew: true,
      },
    ],
  },
  {
    id: "settings",
    title: "Settings",
    icon: Settings,
    items: [
      { title: "Settings", icon: Settings, path: "/settings/general", permissionModule: "settings" },
      { title: "Integrations", icon: Plug, path: "/integrations", permissionCodes: ["settings.view", "settings.manage-integrations"] },
      { title: "Automation", icon: Zap, path: "/automation", featureId: "aiAssistant", permissionModule: "automation" },
      {
        title: "Data Import",
        icon: Import,
        path: "/data-import",
        featureId: "leads",
        permissionModule: "leads",
        permissionAction: "import",
      },
      { title: "Help Center", icon: HelpCircle, path: "/help", featureId: "support", permissionModule: "support" },
    ],
  },
];

// ============================================
// ACCESS FILTERING (unchanged rules from the old Sidebar)
// ============================================

export const hasFeatureAccess = (
  required: FeatureId | FeatureId[] | undefined,
  enabled: Set<FeatureId>,
): boolean => {
  if (!required) return true;
  const list = Array.isArray(required) ? required : [required];
  return list.some((feature) => enabled.has(feature));
};

export const hasNavigationAccess = (
  item: Pick<NavItem, "permissionModule" | "permissionCodes" | "permissionAction">,
  userPermissions: string[] | null,
  isOwnerOrAdmin: boolean,
  enabledTenantModules: unknown,
): boolean => {
  if (item.permissionCodes?.length) {
    return item.permissionCodes.some((code) =>
      hasPermissionCode(code, userPermissions, isOwnerOrAdmin)
      && hasTenantAccessForPermissionCode(code, enabledTenantModules),
    );
  }

  const modules = item.permissionModule
    ? (Array.isArray(item.permissionModule) ? item.permissionModule : [item.permissionModule])
    : [];
  return modules.length === 0 || modules.some((module) =>
    hasModulePermission(module, userPermissions, isOwnerOrAdmin, item.permissionAction)
    && hasTenantAccessForPermissionModule(module, enabledTenantModules),
  );
};

export interface NavAccessContext {
  enabledFeatures: Set<FeatureId>;
  enabledTenantModules: unknown;
  userPermissions: string[] | null;
  isOwnerOrAdmin: boolean;
  /** Defaults to the build's product variant; tests can override it. */
  isRoofing?: boolean;
}

export const canSeeNavItem = (item: NavItem, access: NavAccessContext): boolean => {
  const isRoofing = access.isRoofing ?? isRoofingProductVariant;
  if (item.roofingOnly && !isRoofing) return false;
  if (!hasFeatureAccess(item.featureId, access.enabledFeatures)) return false;
  if (!hasTenantModuleAccess(item.tenantModules, access.enabledTenantModules)) return false;
  if (!access.isOwnerOrAdmin && item.adminOnly) return false;
  return hasNavigationAccess(item, access.userPermissions, access.isOwnerOrAdmin, access.enabledTenantModules);
};

const applyRuntimeMeta = (item: NavItem, runtimeMeta: NavRuntimeMeta): NavItem => {
  const meta = runtimeMeta[item.path];
  return meta ? { ...item, ...meta } : item;
};

/** Groups and modules the user may open, with live badges applied. Empty groups are dropped. */
export function getVisibleNavGroups(
  access: NavAccessContext,
  runtimeMeta: NavRuntimeMeta = {},
  groups: NavGroup[] = NAV_GROUPS,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => canSeeNavItem(item, access))
        .map((item) => applyRuntimeMeta(item, runtimeMeta)),
    }))
    .filter((group) => group.items.length > 0);
}

// ============================================
// ROUTE MATCHING
// ============================================

const matchesPath = (pathname: string, path: string) =>
  pathname === path || pathname.startsWith(`${path}/`);

/** Routes that live outside a module's own path but belong to its group. */
const ROUTE_ALIASES: Array<{ prefix: string; path: string }> = [
  { prefix: "/employees/all", path: "/employees" },
  { prefix: "/settings", path: "/settings/general" },
  { prefix: "/quotes", path: "/proposals" },
  { prefix: "/kanban", path: "/pipeline" },
  { prefix: "/projects", path: "/deals" },
];

/**
 * The module (and its group) a pathname belongs to, by the longest matching
 * module path. `/leads/sources/forms/new` → Forms, `/leads/42` → Leads.
 */
export function findActiveNav(
  pathname: string,
  groups: NavGroup[],
): { group: NavGroup; item: NavItem } | null {
  const entries = groups.flatMap((group) => group.items.map((item) => ({ group, item })));

  const longest = (candidates: Array<{ path: string; length: number }>) => {
    const winner = candidates.sort((a, b) => b.length - a.length)[0];
    return winner ? entries.find((entry) => entry.item.path === winner.path) ?? null : null;
  };

  const direct = longest(
    entries
      .filter(({ item }) => matchesPath(pathname, item.path))
      .map(({ item }) => ({ path: item.path, length: item.path.length })),
  );
  if (direct) return direct;

  return longest(
    ROUTE_ALIASES
      .filter((alias) => matchesPath(pathname, alias.prefix))
      .map((alias) => ({ path: alias.path, length: alias.prefix.length })),
  );
}
