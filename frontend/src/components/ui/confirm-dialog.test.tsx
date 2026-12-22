// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { confirmDialog } from "./confirm-dialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label);

async function answer(click: () => void) {
  let result: boolean | undefined;
  let pending!: Promise<boolean>;
  await act(async () => {
    pending = confirmDialog("Delete this note?");
  });
  await flush();
  await act(async () => click());
  await act(async () => {
    result = await Promise.race([pending, new Promise<undefined>((r) => setTimeout(() => r(undefined), 1000))]);
  });
  return result;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("confirmDialog", () => {
  it("resolves true when Confirm is clicked", async () => {
    expect(await answer(() => button("Delete")!.click())).toBe(true);
  });

  it("resolves false when Cancel is clicked", async () => {
    expect(await answer(() => button("Cancel")!.click())).toBe(false);
  });

  it("resolves false on Escape", async () => {
    expect(
      await answer(() =>
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
      ),
    ).toBe(false);
  });

  it("returns focus to the field that had it when the prompt is cancelled", async () => {
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    expect(await answer(() => button("Cancel")!.click())).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it("falls back to the open dialog when the previous element is gone", async () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const field = document.createElement("input");
    dialog.appendChild(field);
    document.body.appendChild(dialog);
    field.focus();
    expect(await answer(() => { field.remove(); button("Cancel")!.click(); })).toBe(false);
    expect(document.activeElement).toBe(dialog);
  });
});
