// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DataImportPage from "./DataImportPage";

const { getEmployees, getLeadSources } = vi.hoisted(() => ({ getEmployees: vi.fn(), getLeadSources: vi.fn() }));
vi.mock("@/features/users", () => ({ getEmployees }));
vi.mock("@/features/leads/services/lead-sources-service", () => ({ getLeadSources }));
vi.mock("@/lib/axios", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/pages/Leads/LeadImportDialog", () => ({ LeadImportDialog: () => null }));

const tileText = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll("*")]
    .filter((el) => el.children.length > 0 && el.textContent?.includes(label))
    .map((el) => el.textContent || "")
    .sort((a, b) => a.length - b.length)
    .find((text) => text.length > label.length) || "";

describe("Data import lookup KPIs (UX-720)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    getEmployees.mockReset();
    getLeadSources.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("shows a dash, not 0, for a lookup that failed", async () => {
    getEmployees.mockRejectedValue(new Error("down"));
    getLeadSources.mockResolvedValue([{ id: "s1", name: "Website" }, { id: "s2", name: "Referral" }]);
    await act(async () => {
      root.render(<MemoryRouter><DataImportPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).toBeTruthy());

    const reps = tileText(container, "Assignable reps");
    expect(reps).toContain("—");
    expect(reps).toContain("couldn't be loaded");
    expect(reps).not.toMatch(/Assignable reps\s*0/);
    expect(tileText(container, "Lead sources")).toContain("available to map imported leads");
  });

  it("shows a dash for lead sources when that lookup failed", async () => {
    getEmployees.mockResolvedValue([{ id: "e1", user: { firstName: "Al", lastName: "Rep" } }]);
    getLeadSources.mockRejectedValue(new Error("down"));
    await act(async () => {
      root.render(<MemoryRouter><DataImportPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')).toBeTruthy());

    const sources = tileText(container, "Lead sources");
    expect(sources).toContain("—");
    expect(sources).not.toContain("available to map imported leads");
    expect(tileText(container, "Assignable reps")).toContain("can receive imported leads");
  });
});
