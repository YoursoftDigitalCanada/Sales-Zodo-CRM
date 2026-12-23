// @vitest-environment jsdom
// NEW-069: after a plan downgrade reaches a signed-in session, modules the workspace lost are
// blocked in route checks and on a page that is already open.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { info: vi.fn() } }));

import { AccessGuard } from "./AccessGuard";
import { applyFreshTenantAccess } from "@/features/auth/lib/refresh-tenant-access";
import { canOpenRoute } from "@/lib/access-control";

const premium = {
  id: "t1",
  plan: "premium",
  onboardingCompleted: true,
  enabledModules: ["leads", "clients", "tasks", "calendar", "files", "documents", "time-tracking", "team"],
  availableFeatures: ["leads", "clients", "tasks", "calendar", "files", "timeTracking", "team"],
  enabledFeatures: ["leads", "clients", "tasks", "calendar", "files", "timeTracking", "team"],
};
const starter = {
  id: "t1",
  plan: "basic",
  onboardingCompleted: true,
  enabledModules: ["leads", "clients", "tasks", "calendar"],
  availableFeatures: ["leads", "clients", "tasks", "calendar"],
  enabledFeatures: ["leads", "clients", "tasks", "calendar"],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("employee", JSON.stringify({ id: "e1", role: { id: "r1", name: "Owner", isSystemRole: true } }));
  localStorage.setItem("permissions", JSON.stringify([]));
  localStorage.setItem("onboardingCompleted", "true");
  localStorage.setItem("tenant", JSON.stringify(premium));
  localStorage.setItem("availableFeatures", JSON.stringify(premium.availableFeatures));
  localStorage.setItem("enabledFeatures", JSON.stringify(premium.enabledFeatures));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("plan downgrade reaches a signed-in session (NEW-069)", () => {
  it("route checks drop time tracking once the Starter tenant is stored", () => {
    expect(canOpenRoute("/time-tracking")).toBe(true);
    expect(applyFreshTenantAccess(starter)).toBe(true);
    expect(canOpenRoute("/time-tracking")).toBe(false);
    expect(canOpenRoute("/leads")).toBe(true);
  });

  it("an open file manager page is blocked as soon as the downgrade is stored", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/filemanager"]}>
          <Routes>
            <Route path="/filemanager" element={<AccessGuard featureId="files" permissionModule="files"><p>Files page</p></AccessGuard>} />
            <Route path="*" element={<p>Somewhere else</p>} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(host.textContent).toContain("Files page");

    await act(async () => {
      applyFreshTenantAccess(starter);
    });
    expect(host.textContent).not.toContain("Files page");
    expect(host.textContent).toContain("Somewhere else");
  });
});
