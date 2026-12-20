import { describe, expect, it } from "vitest";
import { LOCAL_DEV_API_ORIGIN, resolveApiOrigin } from "./config";

describe("resolveApiOrigin", () => {
  it("never falls back to the live API in dev when VITE_API_URL is unset", () => {
    expect(resolveApiOrigin(undefined, true)).toBe(LOCAL_DEV_API_ORIGIN);
    expect(resolveApiOrigin("   ", true)).toBe(LOCAL_DEV_API_ORIGIN);
    expect(resolveApiOrigin(undefined, true)).not.toContain("zodo.ca");
  });

  it("uses VITE_API_URL when it is set", () => {
    expect(resolveApiOrigin("http://localhost:3011", true)).toBe("http://localhost:3011");
    expect(resolveApiOrigin("https://salesapi.zodo.ca", false)).toBe("https://salesapi.zodo.ca");
  });

  it("keeps the live API as the production-build default", () => {
    expect(resolveApiOrigin(undefined, false)).toBe("https://salesapi.zodo.ca");
  });
});
