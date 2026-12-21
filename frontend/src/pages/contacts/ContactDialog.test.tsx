// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContactDialog from "./ContactDialog";

const { confirmDialog } = vi.hoisted(() => ({ confirmDialog: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => ({ isMobile: false }) }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix checkbox measures itself; jsdom has no ResizeObserver.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const firstName = () => document.body.querySelector('input[placeholder="John"]') as HTMLInputElement;
const pressEscape = () => firstName().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

describe("Contact dialog close guard (UX-227)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    confirmDialog.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const renderDialog = async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(<ContactDialog isOpen onClose={onClose} onSubmit={vi.fn()} contact={null} clients={[]} deals={[]} employees={[]} />);
    });
    return onClose;
  };

  it("closes an untouched form on Escape without asking", async () => {
    const onClose = await renderDialog();
    await act(async () => pressEscape());
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(confirmDialog).not.toHaveBeenCalled();
  });

  it("asks before Escape discards typed text, and keeps it on Keep editing", async () => {
    confirmDialog.mockResolvedValue(false);
    const onClose = await renderDialog();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(firstName(), "Avery");
      firstName().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => pressEscape());
    await vi.waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(1));
    expect(confirmDialog.mock.calls[0][1]).toMatchObject({ title: "Discard unsaved changes?" });
    expect(onClose).not.toHaveBeenCalled();
    expect(firstName().value).toBe("Avery");

    confirmDialog.mockResolvedValue(true);
    await act(async () => pressEscape());
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
