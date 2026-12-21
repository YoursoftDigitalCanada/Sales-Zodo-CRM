// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotesPage from "./NotesPage";

const { getProjects, getProjectNotes } = vi.hoisted(() => ({ getProjects: vi.fn(), getProjectNotes: vi.fn() }));
vi.mock("@/features/projects/services/projects-service", () => ({
  getProjects,
  getProjectNotes,
  createProjectNote: vi.fn(),
  updateProjectNote: vi.fn(),
  deleteProjectNote: vi.fn(),
}));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
const { confirmDialog } = vi.hoisted(() => ({ confirmDialog: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));

function typeInto(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function pressEscape(target: Element) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

describe("Deal Notes unavailable states", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    getProjects.mockReset();
    getProjectNotes.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("does not show an empty notes state or allow creation for an inaccessible deal", async () => {
    getProjects.mockResolvedValue([{ id: "deal-1", name: "Visible deal" }]);
    getProjectNotes.mockRejectedValue({ response: { status: 404 } });

    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/notes?dealId=foreign-deal"]}><NotesPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(container.textContent).toContain("This deal is unavailable"));

    expect(container.textContent).not.toContain("No notes found");
    const createButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("New Note"));
    expect(createButton?.disabled).toBe(true);
    expect(getProjectNotes).toHaveBeenCalledWith("foreign-deal");
  });

  it("does not misreport a failed deal list as no deals", async () => {
    getProjects.mockRejectedValue(new Error("network failure"));

    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/notes"]}><NotesPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(container.textContent).toContain("Deals could not be loaded"));

    expect(container.textContent).not.toContain("No deals available");
    expect(getProjectNotes).not.toHaveBeenCalled();
  });

  it("opens a new note from a Deal action only after the linked deal loads", async () => {
    getProjects.mockResolvedValue([{ id: "deal-1", name: "Visible deal" }]);
    getProjectNotes.mockResolvedValue([]);

    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/notes?dealId=deal-1&create=1"]}><NotesPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("New deal note"));

    expect(getProjectNotes).toHaveBeenCalledWith("deal-1");
  });

  it("pages through every deal and opens the first deal when the URL has none", async () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({ id: `deal-${i + 1}`, name: `Deal ${i + 1}` }));
    getProjects.mockImplementation(async ({ page }: { page: number }) => (page === 1 ? firstPage : [{ id: "deal-101", name: "Deal 101" }]));
    getProjectNotes.mockResolvedValue([]);

    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/notes"]}><NotesPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(getProjectNotes).toHaveBeenCalledWith("deal-1"));
    expect(getProjects).toHaveBeenCalledWith({ page: 2, limit: 100 });
    expect(container.textContent).not.toContain("No deals available");
  });

  it("asks before Escape discards a typed note, and closes an untouched editor without asking", async () => {
    getProjects.mockResolvedValue([{ id: "deal-1", name: "Visible deal" }]);
    getProjectNotes.mockResolvedValue([]);
    confirmDialog.mockReset();
    confirmDialog.mockResolvedValue(false);

    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/notes?dealId=deal-1&create=1"]}><NotesPage /></MemoryRouter>);
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("New deal note"));

    // Untouched: Escape closes at once.
    await act(async () => pressEscape(document.getElementById("note-content")!));
    await vi.waitFor(() => expect(document.body.textContent).not.toContain("New deal note"));
    expect(confirmDialog).not.toHaveBeenCalled();

    // Typed: Escape asks, and "Keep editing" keeps the text.
    const newNote = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("New Note"))!;
    await act(async () => newNote.click());
    await vi.waitFor(() => expect(document.getElementById("note-content")).toBeTruthy());
    await act(async () => typeInto(document.getElementById("note-content") as HTMLTextAreaElement, "Call back Friday"));
    await act(async () => pressEscape(document.getElementById("note-content")!));
    await vi.waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(1));
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ title: "Discard unsaved changes?" });
    expect((document.getElementById("note-content") as HTMLTextAreaElement).value).toBe("Call back Friday");

    // Confirming the discard closes it.
    confirmDialog.mockResolvedValue(true);
    await act(async () => pressEscape(document.getElementById("note-content")!));
    await vi.waitFor(() => expect(document.body.textContent).not.toContain("New deal note"));
  });
});
