// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  clearAuthSession,
  getAccessToken,
  getRefreshToken,
  isAuthSessionPersistent,
  setAuthSession,
} from "./auth-storage";

describe("auth session persistence (Remember me)", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("keeps tokens in localStorage when remembered", () => {
    setAuthSession({ accessToken: "a1", refreshToken: "r1", persist: true });
    expect(localStorage.getItem("accessToken")).toBe("a1");
    expect(sessionStorage.getItem("accessToken")).toBeNull();
    expect(getAccessToken()).toBe("a1");
    expect(getRefreshToken()).toBe("r1");
    expect(isAuthSessionPersistent()).toBe(true);
  });

  it("keeps tokens only for the browser session when not remembered", () => {
    setAuthSession({ accessToken: "a2", refreshToken: "r2", persist: false });
    expect(localStorage.getItem("accessToken")).toBeNull();
    expect(localStorage.getItem("refreshToken")).toBeNull();
    expect(sessionStorage.getItem("accessToken")).toBe("a2");
    expect(getAccessToken()).toBe("a2");
    expect(getRefreshToken()).toBe("r2");
    expect(isAuthSessionPersistent()).toBe(false);
  });

  it("keeps the earlier choice when a later update does not say", () => {
    setAuthSession({ accessToken: "a3", refreshToken: "r3", persist: false });
    setAuthSession({ accessToken: "a4" });
    expect(sessionStorage.getItem("accessToken")).toBe("a4");
    expect(localStorage.getItem("accessToken")).toBeNull();
    expect(getRefreshToken()).toBe("r3");
  });

  it("clears tokens from both stores on sign-out", () => {
    setAuthSession({ accessToken: "a5", persist: false });
    clearAuthSession();
    expect(getAccessToken()).toBeNull();
  });
});
