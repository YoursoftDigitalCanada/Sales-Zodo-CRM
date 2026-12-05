import { describe, expect, it } from "vitest";
import type { FeatureId } from "@/lib/enabled-features";
import { findActiveNav, getVisibleNavGroups, NAV_GROUPS } from "./navigation";

// Same cases the old Sidebar test covered, run against the shared navigation
// rules that now drive both the rail and the top-bar tabs.
const ENABLED_FEATURES = new Set<FeatureId>([
  "calendar", "tasks", "leads", "clients", "finance", "letterbox", "support", "chat",
  "projects", "kanban", "timeTracking", "files", "team", "analytics", "reports", "aiAssistant",
] as FeatureId[]);

function visiblePaths(enabledModules: string[], permissions: string[] = [], isOwner = true) {
  return getVisibleNavGroups({
    enabledFeatures: ENABLED_FEATURES,
    enabledTenantModules: enabledModules,
    userPermissions: permissions,
    isOwnerOrAdmin: isOwner,
    isRoofing: false,
  }).flatMap((group) => group.items.map((item) => item.path));
}

describe("workspace navigation tenant module visibility", () => {
  it("does not let owner permissions bypass disabled tenant modules", () => {
    const paths = visiblePaths([]);
    expect(paths).not.toContain("/leads/sources/forms");
    expect(paths).not.toContain("/documents");
    expect(paths).not.toContain("/website-analytics");
  });

  it("shows the three routes when their matching modules are enabled", () => {
    const paths = visiblePaths(["leads", "files", "analytics"]);
    expect(paths).toContain("/leads/sources/forms");
    expect(paths).toContain("/documents");
    expect(paths).toContain("/website-analytics");
  });

  it("accepts the documents module alias without showing unrelated routes", () => {
    const paths = visiblePaths(["documents"]);
    expect(paths).toContain("/documents");
    expect(paths).not.toContain("/leads/sources/forms");
    expect(paths).not.toContain("/website-analytics");
  });

  it.each([
    { permission: "tasks.view", module: "tasks", path: "/tasks" },
    { permission: "forms.view", module: "leads", path: "/leads/sources/forms" },
    { permission: "roles.view", module: "team", path: "/roles" },
    { permission: "emails.send", module: "letterbox", path: "/mail" },
  ])("shows only the $permission navigation link", ({ permission, module, path }) => {
    expect(visiblePaths([module], [permission], false)).toEqual([path]);
  });

  it("does not expand legacy permission aliases into other modules", () => {
    const paths = visiblePaths(["tasks", "letterbox", "finance", "payments", "leads"], ["tasks.view"], false);
    expect(paths).toEqual(["/tasks"]);
  });

  it("hides a permitted module when the tenant disabled it", () => {
    expect(visiblePaths([], ["forms.view"], false)).toEqual([]);
    expect(visiblePaths([], ["roles.view"], false)).toEqual([]);
  });

  it("drops groups the user cannot open anything in", () => {
    const groups = getVisibleNavGroups({
      enabledFeatures: ENABLED_FEATURES,
      enabledTenantModules: ["tasks"],
      userPermissions: ["tasks.view"],
      isOwnerOrAdmin: false,
      isRoofing: false,
    });
    expect(groups.map((group) => group.id)).toEqual(["home"]);
  });

  it("hides roofing-only modules outside the roofing product", () => {
    const all = (isRoofing: boolean) =>
      getVisibleNavGroups({
        enabledFeatures: ENABLED_FEATURES,
        enabledTenantModules: ["leads"],
        userPermissions: [],
        isOwnerOrAdmin: true,
        isRoofing,
      }).flatMap((group) => group.items.map((item) => item.path));
    expect(all(false)).not.toContain("/inspections");
    expect(all(true)).toContain("/inspections");
  });
});

describe("findActiveNav", () => {
  it.each([
    ["/leads", "crm", "/leads"],
    ["/leads/42", "crm", "/leads"],
    ["/leads/sources", "crm", "/leads/sources"],
    ["/leads/sources/forms/new", "crm", "/leads/sources/forms"],
    ["/invoice/create", "finance", "/invoice"],
    ["/settings/billing", "settings", "/settings/general"],
    ["/employees/leave-requests", "team", "/employees"],
    ["/quotes/7", "finance", "/proposals"],
  ])("puts %s in the %s group on %s", (pathname, groupId, itemPath) => {
    const match = findActiveNav(pathname, NAV_GROUPS);
    expect(match?.group.id).toBe(groupId);
    expect(match?.item.path).toBe(itemPath);
  });

  it("returns nothing for routes outside every module", () => {
    expect(findActiveNav("/profile", NAV_GROUPS)).toBeNull();
    expect(findActiveNav("/leadsx", NAV_GROUPS)).toBeNull();
  });
});
