import { describe, expect, it } from "vitest";
import { formatKanbanAssignee } from "./kanban-assignee";

describe("pipeline assignee label", () => {
  it("uses the employee name when available", () => {
    expect(formatKanbanAssignee({ user: { firstName: "Ava", lastName: "Chen", email: "ava@example.com" } })).toBe("Ava Chen");
  });

  it("shows email when the employee has no name", () => {
    expect(formatKanbanAssignee({ user: { firstName: "", lastName: "", email: "rep@example.com" } })).toBe("rep@example.com");
  });

  it("keeps an unassigned task blank for the card's Unassigned state", () => {
    expect(formatKanbanAssignee(null)).toBe("");
  });
});
