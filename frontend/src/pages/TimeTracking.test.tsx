// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeEntriesCalendar } from "./TimeTracking";
import type { TimeEntry } from "@/components/time-tracking";

describe("time entries calendar", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("opens a day's actual entries and edit command", async () => {
    const now = new Date();
    const day = now.getDate() === 1 ? 2 : 1;
    const startTime = new Date(now.getFullYear(), now.getMonth(), day, 9);
    const entry: TimeEntry = {
      id: "entry-1", projectId: "unassigned", description: "Client discovery", startTime,
      endTime: new Date(startTime.getTime() + 3_600_000), duration: 3600,
      isBillable: false, createdAt: startTime, updatedAt: startTime,
    };
    const onEdit = vi.fn();

    await act(async () => root.render(<TimeEntriesCalendar entries={[entry]} onEdit={onEdit} canEdit />));
    expect(container.textContent).not.toContain("Client discovery");

    const dayButton = container.querySelector<HTMLButtonElement>(`button[aria-label="${startTime.toLocaleDateString("en-CA", { dateStyle: "full" })}"]`);
    expect(dayButton).not.toBeNull();
    await act(async () => dayButton?.click());

    expect(container.textContent).toContain("Client discovery");
    expect(container.textContent).toContain("1:00:00");
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Edit Client discovery"]')?.click());
    expect(onEdit).toHaveBeenCalledWith(entry);
  });
});
