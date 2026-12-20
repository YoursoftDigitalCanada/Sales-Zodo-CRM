// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.restoreAllMocks());

function renderDialog(dirty: boolean, onOpenChange: (open: boolean) => void) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent dirty={dirty} aria-describedby={undefined}>
          <DialogTitle>New task</DialogTitle>
          <input />
        </DialogContent>
      </Dialog>,
    ),
  );
  return () => act(() => root.unmount());
}

const pressEscape = () =>
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });

describe("DialogContent dirty guard", () => {
  it("keeps the dialog open when the user declines to discard", () => {
    const onOpenChange = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const unmount = renderDialog(true, onOpenChange);
    pressEscape();
    expect(confirm).toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    unmount();
  });

  it("closes without asking when nothing changed", () => {
    const onOpenChange = vi.fn();
    const confirm = vi.spyOn(window, "confirm");
    const unmount = renderDialog(false, onOpenChange);
    pressEscape();
    expect(confirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    unmount();
  });
});
