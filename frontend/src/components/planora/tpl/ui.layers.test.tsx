// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drawer, Modal, SearchInput } from "./ui";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const escape = () => act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.getElementById("pl-tpl-portal")?.remove();
  vi.restoreAllMocks();
});

describe("layered dialogs", () => {

  it("returns focus to the opener after Escape, even when a field autofocuses", () => {
    const opener = document.createElement("button");
    opener.textContent = "New sequence";
    document.body.appendChild(opener);
    opener.focus();
    function Harness() {
      const [open, setOpen] = useState(true);
      return open ? (
        <Modal open onClose={() => setOpen(false)} title="New sequence">
          <input autoFocus aria-label="Name" />
        </Modal>
      ) : null;
    }
    act(() => root.render(<Harness />));
    expect((document.activeElement as HTMLElement | null)?.getAttribute("aria-label")).toBe("Name");
    escape();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
  it("Escape closes only the top dialog when a modal sits over a drawer", () => {
    const closeDrawer = vi.fn();
    const closeModal = vi.fn();
    act(() =>
      root.render(
        <>
          <Drawer open onClose={closeDrawer} title="Event">drawer</Drawer>
          <Modal open onClose={closeModal} title="Confirm">modal</Modal>
        </>,
      ),
    );
    escape();
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();
  });

  it("asks before discarding a dirty form, and stays open when the user says no", () => {
    const onClose = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    act(() => root.render(<Modal open dirty onClose={onClose} title="New task"><input /></Modal>));
    escape();
    expect(confirm).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes without asking when nothing was typed", () => {
    const onClose = vi.fn();
    const confirm = vi.spyOn(window, "confirm");
    act(() => root.render(<Modal open onClose={onClose} title="New task"><input /></Modal>));
    escape();
    expect(confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("caps a wide modal and drawer to the screen so Save stays reachable on phones (UX-134)", () => {
    act(() => root.render(<><Modal open onClose={() => {}} title="Edit my profile" width={640}><input /></Modal><Drawer open onClose={() => {}} title="Details" width={520}>x</Drawer></>));
    const modal = document.querySelector<HTMLElement>(".modal")!;
    const drawer = document.querySelector<HTMLElement>(".drawer")!;
    expect(modal.style.width).toBe("640px");
    expect(modal.style.maxWidth).toBe("calc(100vw - 24px)");
    expect(drawer.style.maxWidth).toBe("100vw");
  });
});

describe("SearchInput", () => {
  it("names its input for screen readers", () => {
    act(() => root.render(<SearchInput value="" onChange={() => {}} placeholder="Search leads…" />));
    expect(host.querySelector("input")?.getAttribute("aria-label")).toBe("Search leads");
  });
});
