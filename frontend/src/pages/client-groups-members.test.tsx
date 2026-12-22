// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => ({ isMobile: false, isTablet: false }) }));

import { ManageMembersDialog } from "./ClientGroups";

const client = {
  id: "c1", name: "Acme Roofing", email: "a@acme.test", phone: "", company: "Acme", status: "active" as const,
  totalRevenue: 0, projectsCount: 0, lastActivity: new Date(), joinedDate: new Date(),
};
const group = {
  id: "g1", name: "VIP", color: "#000", icon: "star", type: "custom" as const, members: [], memberCount: 0,
  totalRevenue: 0, avgRevenue: 0, isDefault: false, isAutomatic: false, createdBy: "me", createdAt: new Date(),
};

describe("Manage Members checkbox (NEW-006)", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); host.remove(); });

  it("selects a client with one click on its checkbox and saves it", () => {
    const onUpdateMembers = vi.fn();
    act(() => root.render(<ManageMembersDialog isOpen onClose={() => {}} group={group} allClients={[client]} onUpdateMembers={onUpdateMembers} />));
    const box = document.querySelector<HTMLButtonElement>('[aria-label="Select Acme Roofing"]');
    expect(box).not.toBeNull();
    act(() => box!.click());
    expect(box!.getAttribute("data-state")).toBe("checked");
    const save = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Save Changes"));
    act(() => save!.click());
    expect(onUpdateMembers).toHaveBeenCalledWith([expect.objectContaining({ id: "c1" })]);
  });
});
