import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const page = read("./AISalesAssistant.tsx");
const css = read("./ai-assistant.css");

describe("Sales AI dialogs opened from a menu (UX-598)", () => {
  it("remember the row's Actions button and focus it again when the dialog closes", () => {
    expect(page).toMatch(/data-conv-menu=\{c\.id\}/);
    expect(page).toMatch(/run: \(\) => \{ returnFocusRef\.current = rowMenuSelector\(c\.id\); setRenaming/);
    expect(page).toMatch(/run: \(\) => \{ returnFocusRef\.current = rowMenuSelector\(c\.id\); setDeleting/);
    expect(page).toMatch(/onClose=\{closeRenaming\}/);
    expect(page).toMatch(/onClose=\{closeDeleting\}/);
  });
});

describe("Sales AI layout on small screens (UX-600)", () => {
  it("uses the fitted height written by useFitToViewport", () => {
    expect(page).toMatch(/useFitToViewport\(layoutRef, narrow && showChat\)/);
    expect(css).toMatch(/height: var\(--agx-fit-h, /);
  });
});
