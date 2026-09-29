// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessGuard } from "./AccessGuard";

vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return {
    ...actual,
    Navigate: ({ to }: { to: string }) => <span data-redirect={to} />,
  };
});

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

function renderGuard(
  path: string,
  permissions: string[],
  enabledModules: string[],
  guard: { featureId?: "leads" | "letterbox"; permissionModule?: string; anyOf?: string[]; action?: string },
  isOwner = false,
) {
  localStorage.setItem("employee", JSON.stringify({ role: { name: isOwner ? "Owner" : "Member", isSystemRole: isOwner } }));
  localStorage.setItem("permissions", JSON.stringify(permissions));
  localStorage.setItem("tenant", JSON.stringify({ enabledModules }));
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={path} element={<AccessGuard {...guard}>Allowed</AccessGuard>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AccessGuard granular access", () => {
  it("denies a direct route when only an aliased module permission exists", () => {
    const html = renderGuard("/calls", ["tasks.view"], ["tasks", "letterbox"], {
      featureId: "letterbox", permissionModule: "calls",
    });
    expect(html).toContain('data-redirect="/tasks"');
    expect(html).not.toContain("Allowed");
  });

  it("allows the exact permission when its tenant module is enabled", () => {
    expect(renderGuard("/calls", ["calls.view"], ["letterbox"], {
      featureId: "letterbox", permissionModule: "calls",
    })).toContain("Allowed");
  });

  it("denies a disabled tenant module even for an owner", () => {
    const html = renderGuard("/calls", [], [], {
      featureId: "letterbox", permissionModule: "calls",
    }, true);
    expect(html).toContain('data-redirect="/dashboard"');
  });

  it("denies action routes without their granular action code", () => {
    const html = renderGuard("/leads/sources/forms/new", ["forms.view"], ["leads"], {
      featureId: "leads", permissionModule: "forms", action: "create",
    });
    expect(html).toContain('data-redirect="/leads/sources/forms"');
  });

  it("narrows broad settings guards to the page's actual permission", () => {
    const html = renderGuard("/settings/general", ["notifications.view"], [], {
      anyOf: ["settings.view", "notifications.view"],
    });
    expect(html).toContain('data-redirect="/notifications"');
  });

  it("does not allow unrelated settings codes into Integrations", () => {
    const html = renderGuard("/integrations", ["roles.view"], ["team"], {
      anyOf: ["settings.view", "roles.view"],
    });
    expect(html).toContain('data-redirect="/roles"');
  });

  it("accepts email send access for Mail but still requires the tenant module", () => {
    const guard = { featureId: "letterbox" as const, anyOf: ["emails.view", "emails.send"] };
    expect(renderGuard("/mail", ["emails.send"], ["letterbox"], guard)).toContain("Allowed");
    expect(renderGuard("/mail", ["emails.send"], [], guard)).toContain('data-redirect="/login"');
  });
});
