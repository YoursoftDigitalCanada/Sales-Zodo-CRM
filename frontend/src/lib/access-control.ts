import {
  AUTH_ACCESS_UPDATED_EVENT,
  AUTH_STORAGE_KEYS,
  getStoredEmployee,
  getStoredTenant,
  isStoredEmployeeAdmin,
} from "@/features/auth/lib/auth-storage";
import { FeatureId, getEnabledFeatures } from "@/lib/enabled-features";
import { hasTenantModuleAccess } from "@/lib/tenant-module-access";

export type PermissionAction = "view" | "create" | "update" | "delete" | string;

const DASHBOARD_ROUTE_CANDIDATES: Array<{
  path: string;
  featureId?: FeatureId;
  permissionModule?: string;
  permissionCodes?: string[];
}> = [
  { path: "/dashboard", permissionModule: "dashboard" },
  { path: "/calendar", featureId: "calendar", permissionModule: "calendar" },
  { path: "/tasks", featureId: "tasks", permissionModule: "tasks" },
  { path: "/leads", featureId: "leads", permissionModule: "leads" },
  { path: "/leads/sources", featureId: "leads", permissionModule: "lead-sources" },
  { path: "/leads/sources/forms", featureId: "leads", permissionModule: "forms" },
  { path: "/organizations", featureId: "clients", permissionModule: "clients" },
  { path: "/contacts", featureId: "clients", permissionModule: "contacts" },
  { path: "/deals", featureId: "projects", permissionModule: "projects" },
  { path: "/notes", featureId: "projects", permissionModule: "projects" },
  { path: "/pipeline", featureId: "kanban", permissionModule: "task_pipeline" },
  { path: "/meetings", featureId: "calendar", permissionModule: "meetings" },
  { path: "/calls", featureId: "letterbox", permissionModule: "calls" },
  { path: "/time-tracking", featureId: "timeTracking", permissionModule: "time-tracking" },
  { path: "/sequences", featureId: "letterbox", permissionModule: "sequences" },
  { path: "/email-templates", featureId: "letterbox", permissionModule: "email_templates" },
  { path: "/proposals", featureId: "finance", permissionModule: "quotes" },
  { path: "/contracts", featureId: "finance", permissionModule: "contracts" },
  { path: "/invoice", featureId: "finance", permissionModule: "invoices" },
  { path: "/payments", featureId: "finance", permissionModule: "payments" },
  { path: "/bookkeeping", featureId: "finance", permissionModule: "bookkeeping" },
  { path: "/services", featureId: "finance", permissionModule: "services" },
  { path: "/subscriptions", featureId: "finance", permissionModule: "subscriptions" },
  { path: "/pricing-plans", featureId: "finance", permissionModule: "pricing_plans" },
  { path: "/mail", featureId: "letterbox", permissionCodes: ["emails.view", "emails.send"] },
  { path: "/chats", featureId: "chat", permissionModule: "chat" },
  { path: "/notifications", permissionModule: "notifications" },
  { path: "/documents", featureId: "files", permissionModule: "files" },
  { path: "/ai/sales-assistant", featureId: "aiAssistant", permissionModule: "sales_assistant" },
  { path: "/ai/sales-rep", featureId: "aiAssistant", permissionModule: "sales_assistant" },
  { path: "/booking-pages", featureId: "aiAssistant", permissionModule: "sales_assistant" },
  { path: "/ai/email-generator", featureId: "aiAssistant", permissionModule: "email_generator" },
  { path: "/ai/lead-scoring", featureId: "aiAssistant", permissionModule: "lead_scoring" },
  { path: "/ai/deal-insights", featureId: "aiAssistant", permissionModule: "deal_insights" },
  { path: "/users", featureId: "team", permissionModule: "users" },
  { path: "/roles", featureId: "team", permissionModule: "roles" },
  { path: "/employees", featureId: "team", permissionModule: "employees" },
  { path: "/reports", featureId: "reports", permissionModule: "reports" },
  { path: "/forecast", featureId: "analytics", permissionModule: "forecast" },
  { path: "/website-analytics", featureId: "analytics", permissionModule: "website_analytics" },
  { path: "/settings/general", permissionModule: "settings" },
  { path: "/integrations", permissionCodes: ["settings.view", "settings.manage-integrations"] },
  { path: "/automation", permissionModule: "automation" },
  { path: "/data-import", featureId: "leads", permissionCodes: ["leads.import"] },
  { path: "/help", featureId: "support", permissionModule: "support" },
  { path: "/roof-estimator", featureId: "roofEstimator", permissionModule: "roof-estimator" },
  { path: "/analytics", featureId: "analytics", permissionModule: "analytics" },
];

const TENANT_MODULES_BY_PERMISSION_MODULE: Record<string, readonly string[]> = {
  leads: ["leads"],
  "lead-sources": ["leads"],
  forms: ["leads"],
  clients: ["clients"],
  contacts: ["clients"],
  groups: ["clients"],
  projects: ["projects"],
  tasks: ["tasks"],
  task_pipeline: ["tasks"],
  calendar: ["calendar"],
  meetings: ["calendar"],
  calls: ["letterbox", "communication"],
  "time-tracking": ["team", "time-tracking"],
  sequences: ["letterbox", "communication"],
  email_templates: ["letterbox", "communication"],
  emails: ["letterbox", "communication"],
  quotes: ["finance", "quotes", "proposals"],
  contracts: ["finance"],
  invoices: ["invoices"],
  payments: ["payments"],
  bookkeeping: ["bookkeeping"],
  services: ["finance"],
  subscriptions: ["subscriptions"],
  pricing_plans: ["pricing-plans"],
  chat: ["chat", "communication"],
  files: ["files", "documents"],
  sales_assistant: ["ai-assistant"],
  email_generator: ["ai-assistant"],
  lead_scoring: ["ai-assistant"],
  deal_insights: ["ai-assistant"],
  users: ["team"],
  roles: ["team"],
  employees: ["team"],
  audit: ["team"],
  reports: ["reports"],
  analytics: ["analytics"],
  forecast: ["analytics"],
  website_analytics: ["analytics"],
  automation: ["automation"],
  support: ["support"],
  "roof-estimator": ["roof-estimator"],
};

const ROUTE_PERMISSION_CODES: Record<string, readonly string[]> = {
  "/settings": ["settings.view"],
  "/settings/general": ["settings.view"],
  "/settings/company": ["settings.view"],
  "/settings/billing": ["settings.view"],
  "/settings/security": ["settings.view"],
  "/settings/email": ["settings.view", "settings.manage-integrations", "emails.view", "emails.send"],
  "/settings/notifications": ["notifications.view"],
  "/settings/team": ["users.view"],
  "/settings/channels": ["settings.view"],
  "/integrations": ["settings.view", "settings.manage-integrations"],
};

export function getRoutePermissionCodes(pathname: string): readonly string[] | undefined {
  return ROUTE_PERMISSION_CODES[pathname];
}

export function hasTenantAccessForPermissionModule(
  permissionModule: string | undefined,
  enabledModules: unknown,
): boolean {
  return hasTenantModuleAccess(
    permissionModule ? TENANT_MODULES_BY_PERMISSION_MODULE[permissionModule] : undefined,
    enabledModules,
  );
}

export function hasTenantAccessForPermissionCode(permissionCode: string, enabledModules: unknown): boolean {
  return hasTenantAccessForPermissionModule(permissionCode.split(".")[0], enabledModules);
}

export function getStoredPermissions(): string[] | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEYS.permissions);
    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : null;
  } catch {
    return null;
  }
}

export function normalizePermissionAction(action: PermissionAction = "view"): string {
  const normalized = String(action || "view").trim().toLowerCase();

  if (normalized === "edit") {
    return "update";
  }

  return normalized || "view";
}

export function getPermissionCode(
  permissionModule: string | undefined,
  action: PermissionAction = "view",
): string | undefined {
  if (!permissionModule) {
    return undefined;
  }

  return `${permissionModule}.${normalizePermissionAction(action)}`;
}

export function hasPermissionCode(
  permissionCode: string | undefined,
  permissions: string[] | null,
  isOwnerOrAdmin: boolean,
): boolean {
  if (!permissionCode) {
    return true;
  }

  if (isOwnerOrAdmin) {
    return true;
  }

  if (!permissions) {
    return false;
  }

  return permissions.includes(permissionCode);
}

export function hasAnyPermissionCode(
  permissionCodes: Array<string | undefined>,
  permissions: string[] | null,
  isOwnerOrAdmin: boolean,
): boolean {
  const definedPermissionCodes = permissionCodes.filter(
    (permissionCode): permissionCode is string => Boolean(permissionCode),
  );

  if (definedPermissionCodes.length === 0) {
    return true;
  }

  return definedPermissionCodes.some((permissionCode) =>
    hasPermissionCode(permissionCode, permissions, isOwnerOrAdmin)
  );
}

export function hasModulePermission(
  permissionModule: string | string[] | undefined,
  permissions: string[] | null,
  isOwnerOrAdmin: boolean,
  action: PermissionAction = "view",
): boolean {
  if (!permissionModule) {
    return true;
  }

  if (Array.isArray(permissionModule)) {
    return permissionModule.some((moduleId) =>
      hasModulePermission(moduleId, permissions, isOwnerOrAdmin, action)
    );
  }

  return hasPermissionCode(
    getPermissionCode(permissionModule, action),
    permissions,
    isOwnerOrAdmin,
  );
}

export function hasFeatureAccess(featureId: FeatureId | undefined, enabledFeatures: FeatureId[]): boolean {
  if (!featureId) {
    return true;
  }

  return enabledFeatures.includes(featureId);
}

export function canAccessModule(permissionModule?: string): boolean {
  return canPerformAction(permissionModule, "view");
}

export function canPerformAction(permissionModule: string | undefined, action: PermissionAction): boolean {
  const employee = getStoredEmployee();
  const isAdmin = isStoredEmployeeAdmin(employee);
  const permissions = getStoredPermissions();
  return hasModulePermission(permissionModule, permissions, isAdmin, action);
}

export function canAccessPermission(permissionCode?: string): boolean {
  const employee = getStoredEmployee();
  const isAdmin = isStoredEmployeeAdmin(employee);
  const permissions = getStoredPermissions();
  return hasPermissionCode(permissionCode, permissions, isAdmin);
}

export function canAccessAnyPermission(permissionCodes: Array<string | undefined>): boolean {
  const employee = getStoredEmployee();
  const isAdmin = isStoredEmployeeAdmin(employee);
  const permissions = getStoredPermissions();
  return hasAnyPermissionCode(permissionCodes, permissions, isAdmin);
}

export function subscribeToPermissionChanges(listener: () => void): () => void {
  const handleChange = () => listener();
  window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, handleChange);
  window.addEventListener("storage", handleChange);
  return () => {
    window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

export function canAccessFeature(featureId?: FeatureId): boolean {
  return hasFeatureAccess(featureId, getEnabledFeatures());
}

export function getDefaultAuthorizedRoute(): string {
  const employee = getStoredEmployee();
  const isAdmin = isStoredEmployeeAdmin(employee);
  const permissions = getStoredPermissions();
  const features = getEnabledFeatures();
  const enabledModules = getStoredTenant()?.enabledModules;

  const firstAllowed = DASHBOARD_ROUTE_CANDIDATES.find((route) => isCandidateAllowed(route, { isAdmin, permissions, features, enabledModules }));

  return firstAllowed?.path || "/login";
}

type RouteCandidate = (typeof DASHBOARD_ROUTE_CANDIDATES)[number];

function isCandidateAllowed(
  route: RouteCandidate,
  ctx: { isAdmin: boolean; permissions: string[] | null; features: FeatureId[]; enabledModules: unknown },
): boolean {
  return hasFeatureAccess(route.featureId, ctx.features)
    && (route.permissionCodes
      ? route.permissionCodes.some((code) =>
          hasPermissionCode(code, ctx.permissions, ctx.isAdmin)
          && hasTenantAccessForPermissionCode(code, ctx.enabledModules)
        )
      : hasModulePermission(route.permissionModule, ctx.permissions, ctx.isAdmin, "view")
        && hasTenantAccessForPermissionModule(route.permissionModule, ctx.enabledModules));
}

/**
 * Whether the signed-in user can open a top-level route, by the same rules the
 * default-route picker uses. Routes this list doesn't know about return true;
 * their own guard still applies. Used to hide links that would only bounce.
 */
export function canOpenRoute(path: string): boolean {
  const route = DASHBOARD_ROUTE_CANDIDATES.find((candidate) => candidate.path === path);
  if (!route) return true;
  const employee = getStoredEmployee();
  return isCandidateAllowed(route, {
    isAdmin: isStoredEmployeeAdmin(employee),
    permissions: getStoredPermissions(),
    features: getEnabledFeatures(),
    enabledModules: getStoredTenant()?.enabledModules,
  });
}
