// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

vi.mock("@/hooks/useIsMobile", () => ({ default: () => ({ isMobile: false, isTablet: false }) }));
vi.mock("@/features/settings/context/workspace-branding", () => ({ useWorkspaceBranding: () => ({ branding: null }) }));
vi.mock("@/features/calculator/calculator-store", () => ({
  useCalculatorStore: (select: (state: { openCalculator: () => void }) => unknown) => select({ openCalculator: () => {} }),
}));
vi.mock("@/lib/enabled-features", () => ({
  getEnabledFeatures: () => [
    "calendar", "tasks", "leads", "clients", "finance", "letterbox", "support", "chat",
    "projects", "kanban", "timeTracking", "files", "team", "analytics", "reports", "aiAssistant",
  ],
  subscribeEnabledFeatures: () => () => {},
}));

describe("sidebar tenant module visibility", () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, String(value)); },
      removeItem: (key: string) => { values.delete(key); },
      clear: () => values.clear(),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  function visiblePaths(enabledModules: string[], permissions: string[] = [], isOwner = true) {
    localStorage.setItem("employee", JSON.stringify({ role: { name: isOwner ? "Owner" : "Member", isSystemRole: isOwner } }));
    localStorage.setItem("permissions", JSON.stringify(permissions));
    localStorage.setItem("tenant", JSON.stringify({ id: "tenant-1", enabledModules }));
    const html = renderToStaticMarkup(<MemoryRouter><Sidebar /></MemoryRouter>);
    const document = new DOMParser().parseFromString(html, "text/html");
    return [...document.querySelectorAll("nav a[href]")].map((link) => link.getAttribute("href"));
  }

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
});
