// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UserSessionHistory } from "./UserSessionHistory";

const { getUserSessionHistory } = vi.hoisted(() => ({ getUserSessionHistory: vi.fn() }));
vi.mock("@/features/users/services/users-service", () => ({ getUserSessionHistory }));

describe("user session history", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    getUserSessionHistory.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("renders another user's sign-in date and captured city/country without crashing", async () => {
    getUserSessionHistory.mockResolvedValueOnce([{
      id: "login-1",
      action: "LOGIN",
      description: "Signed in",
      createdAt: "2026-11-20T10:00:00.000Z",
      ipAddress: null,
      newValues: { location: { latitude: 49.19, longitude: -122.85, accuracyMeters: 50, city: "Surrey", country: "Canada", source: "device", capturedAt: "2026-11-20T10:00:00.000Z" } },
    }]);

    await act(async () => root.render(<UserSessionHistory userId="other-user" />));
    await vi.waitFor(() => expect(container.textContent).toContain("Surrey, Canada"));
    expect(container.textContent).toContain("Nov 20, 2026");
    expect(getUserSessionHistory).toHaveBeenCalledWith("other-user");
  });
});
