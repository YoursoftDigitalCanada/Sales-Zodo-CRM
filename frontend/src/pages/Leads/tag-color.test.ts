import { describe, expect, it } from "vitest";
import { pickTagColor } from "./tag-color";

// Mirrors the backend createTagSchema colour rule (tags.validators.ts).
const hexColorRegex = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;

describe("pickTagColor", () => {
  it("always returns a hex colour the tags API accepts", () => {
    for (const name of ["vip", "Roofing", "storm-2026", "a", "Ünïcode tag", "x".repeat(50)]) {
      expect(pickTagColor(name)).toMatch(hexColorRegex);
    }
  });

  it("is stable for the same name", () => {
    expect(pickTagColor("vip")).toBe(pickTagColor("vip"));
  });
});
