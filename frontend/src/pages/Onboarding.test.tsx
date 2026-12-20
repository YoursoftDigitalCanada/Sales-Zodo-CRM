// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OnboardingPage from "./Onboarding";

const { getTenantOnboarding, logoutCurrentSession } = vi.hoisted(() => ({
  getTenantOnboarding: vi.fn(),
  logoutCurrentSession: vi.fn(),
}));
vi.mock("@/features/onboarding/services/onboarding-service", () => ({
  getTenantOnboarding,
  completeTenantOnboarding: vi.fn(),
}));
vi.mock("@/features/auth/services/auth-service", () => ({ logoutCurrentSession }));

const findButton = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.trim() === label);

describe("onboarding load failure", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.setItem("accessToken", "test-token");
    getTenantOnboarding.mockReset();
    logoutCurrentSession.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("shows the error with Try again and Log out instead of loading forever", async () => {
    getTenantOnboarding.mockRejectedValueOnce(new Error("Server unreachable"));
    await act(async () => root.render(<MemoryRouter><OnboardingPage /></MemoryRouter>));
    expect(container.textContent).toContain("Unable to load your workspace setup.");
    expect(container.textContent).toContain("Server unreachable");
    expect(findButton(container, "Log out")).toBeDefined();

    getTenantOnboarding.mockResolvedValueOnce({ data: {} });
    await act(async () => findButton(container, "Try again")!.click());
    expect(getTenantOnboarding).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Unable to load your workspace setup.");

    logoutCurrentSession.mockResolvedValueOnce(undefined);
    await act(async () => findButton(container, "Log out")!.click());
    expect(logoutCurrentSession).toHaveBeenCalledTimes(1);
  });
});
