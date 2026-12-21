// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "./Profile";

const users = vi.hoisted(() => ({
  getMyEmployeeProfile: vi.fn(),
  getMyLeaveRequests: vi.fn(),
  getMyAttendanceSummary: vi.fn(),
  getMyDepartments: vi.fn(),
  updateMyEmployeeProfile: vi.fn(),
}));
vi.mock("@/features/users", () => users);
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

describe("Profile", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    users.getMyEmployeeProfile.mockResolvedValue({
      id: "e1",
      employeeNumber: "EMP1",
      user: { id: "u1", firstName: "Alex", lastName: "Morgan", email: "alex@example.com" },
      position: "Account Executive",
      department: "Sales",
      salary: 50000,
    });
    users.getMyLeaveRequests.mockResolvedValue([]);
    users.getMyAttendanceSummary.mockRejectedValue(Object.assign(new Error("Forbidden"), { response: { status: 403 } }));
    users.getMyDepartments.mockResolvedValue([]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("still shows the profile when attendance cannot be loaded", async () => {
    await act(async () => root.render(<MemoryRouter><ProfilePage /></MemoryRouter>));
    await vi.waitFor(() => expect(container.textContent).toContain("Alex Morgan"));
    expect(container.textContent).not.toContain("Profile unavailable");
    expect(container.textContent).toContain("Attendance figures are unavailable right now.");
  });

  it("edit dialog shows admin-managed fields as read-only text", async () => {
    await act(async () => root.render(<MemoryRouter><ProfilePage /></MemoryRouter>));
    await vi.waitFor(() => expect(container.textContent).toContain("Alex Morgan"));
    const edit = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Edit Profile"))!;
    await act(async () => edit.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Managed by your administrator");
    const inputValues = [...dialog.querySelectorAll("input")].map((input) => (input as HTMLInputElement).value);
    expect(inputValues).toContain("Alex");
    expect(inputValues).not.toContain("alex@example.com");
    expect(inputValues).not.toContain("Account Executive");
  });
});
