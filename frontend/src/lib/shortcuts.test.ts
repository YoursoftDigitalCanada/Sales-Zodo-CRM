import { describe, expect, it } from "vitest";
import { formatShortcut } from "./shortcuts";

describe("formatShortcut", () => {
  it("keeps Mac symbols on a Mac", () => {
    expect(formatShortcut("⌘⇧E", true)).toBe("⌘⇧E");
    expect(formatShortcut("Alt+C", true)).toBe("⌥C");
  });
  it("spells out Ctrl, Shift and Alt elsewhere", () => {
    expect(formatShortcut("⌘⇧E", false)).toBe("Ctrl+Shift+E");
    expect(formatShortcut("⌘K", false)).toBe("Ctrl+K");
    expect(formatShortcut("⌘/", false)).toBe("Ctrl+/");
    expect(formatShortcut("Alt+C", false)).toBe("Alt+C");
  });
});
