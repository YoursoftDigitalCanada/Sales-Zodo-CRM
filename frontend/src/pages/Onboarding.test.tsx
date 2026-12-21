// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OnboardingPage from "./Onboarding";
import { countryCodeFromValue, detectLocaleSettings, isValidTimezone } from "@/features/onboarding/onboarding-locale";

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

describe("onboarding helpers", () => {
  it("uses the tenant country for currency instead of USD", () => {
    expect(detectLocaleSettings("Canada")).toEqual(expect.objectContaining({ country: "Canada", currency: "CAD" }));
    expect(countryCodeFromValue("United Kingdom")).toBe("GB");
    expect(countryCodeFromValue("")).toBe("");
  });

  it("rejects timezones the browser does not know", () => {
    expect(isValidTimezone("America/Toronto")).toBe(true);
    expect(isValidTimezone("Mars/Olympus")).toBe(false);
    expect(isValidTimezone("")).toBe(false);
  });
});

describe("onboarding wizard steps", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.setItem("accessToken", "test-token");
    getTenantOnboarding.mockReset();
    getTenantOnboarding.mockResolvedValue({
      data: { tenant: { id: "t-1", name: "Acme", plan: "standard", country: "Canada", availableFeatures: [], onboardingCompleted: false } },
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  const clickContinue = async () => act(async () => findButton(container, "Continue")!.click());

  it("lists 8 steps, lets teammate rows be removed and blocks a blank invoice prefix or negative terms", async () => {
    await act(async () => root.render(<MemoryRouter><OnboardingPage /></MemoryRouter>));
    expect(container.querySelectorAll(".st-tab")).toHaveLength(8);
    expect(container.textContent).toContain("Step 1 of 8");

    await clickContinue(); // modules
    await clickContinue(); // pipeline
    await clickContinue(); // team
    expect(container.textContent).toContain("Team Setup");
    const removeButtons = () => container.querySelectorAll('button[title="Remove teammate"]');
    expect(removeButtons()).toHaveLength(1);
    await act(async () => (removeButtons()[0] as HTMLButtonElement).click());
    expect(removeButtons()).toHaveLength(0);

    await clickContinue(); // finance
    const inputs = () => Array.from(container.querySelectorAll<HTMLInputElement>(".wtp-form input"));
    const setValue = async (input: HTMLInputElement, value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await setValue(inputs()[0], "");
    await clickContinue();
    expect(container.textContent).toContain("Enter an invoice prefix");

    await setValue(inputs()[0], "INV-");
    await setValue(inputs()[1], "");
    expect(inputs()[1].value).toBe("");
    await setValue(inputs()[1], "-30");
    await clickContinue();
    expect(container.textContent).toContain("Payment terms must be a whole number of days from 0 to 365.");

    await setValue(inputs()[1], "30");
    await clickContinue();
    expect(container.textContent).toContain("Documents");
  });
});
