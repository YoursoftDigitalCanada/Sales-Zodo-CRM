// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { applyFreshTenantAccess } from "./refresh-tenant-access";
import { getStoredTenant } from "./auth-storage";
import { APP_FEATURE_IDS } from "@/lib/enabled-features";

const [f1, f2, f3] = APP_FEATURE_IDS;

describe("applyFreshTenantAccess (NEW-069)", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      "tenant",
      JSON.stringify({ id: "t1", name: "Acme", logo: "/logo.png", plan: "basic", enabledModules: ["leads"], availableFeatures: [f1], enabledFeatures: [f1] }),
    );
    localStorage.setItem("availableFeatures", JSON.stringify([f1]));
    localStorage.setItem("enabledFeatures", JSON.stringify([f1]));
  });

  it("stores modules unlocked after sign-in and rebuilds the feature lists, keeping other tenant fields", () => {
    const changed = applyFreshTenantAccess({
      id: "t1",
      plan: "standard",
      enabledModules: ["leads", "time-tracking", "files"],
      availableFeatures: [f1, f2, f3],
      enabledFeatures: [f1, f2, f3],
    });

    expect(changed).toBe(true);
    const tenant = getStoredTenant() as Record<string, unknown>;
    expect(tenant).toMatchObject({ plan: "standard", enabledModules: ["leads", "time-tracking", "files"], name: "Acme", logo: "/logo.png" });
    expect(JSON.parse(localStorage.getItem("availableFeatures")!)).toEqual(expect.arrayContaining([f1, f2, f3]));
    expect(JSON.parse(localStorage.getItem("enabledFeatures")!)).toEqual(expect.arrayContaining([f1, f2, f3]));
  });

  it("does nothing for a missing tenant (older server) and leaves feature lists alone when access is unchanged", () => {
    expect(applyFreshTenantAccess(undefined)).toBe(false);
    expect(applyFreshTenantAccess(null)).toBe(false);
    localStorage.setItem("enabledFeatures", JSON.stringify([f1, f2]));
    expect(applyFreshTenantAccess({ id: "t1", plan: "basic", enabledModules: ["leads"], availableFeatures: [f1], enabledFeatures: [f1] })).toBe(false);
    expect(JSON.parse(localStorage.getItem("enabledFeatures")!)).toEqual([f1, f2]);
  });
});
