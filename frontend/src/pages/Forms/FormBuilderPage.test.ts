import { describe, expect, it } from "vitest";
import type { FormBuilderField } from "@/features/forms/services/forms-service";
import { validateFormForSave } from "./FormBuilderPage";

const field = (patch: Partial<FormBuilderField>): FormBuilderField => ({
  id: crypto.randomUUID(),
  type: "text",
  label: "Field",
  internalName: "field",
  required: false,
  width: "FULL",
  order: 0,
  ...patch,
});

describe("validateFormForSave", () => {
  it("accepts a named form with unique internal names", () => {
    expect(validateFormForSave({
      name: "Contact",
      fields: [field({ internalName: "name" }), field({ internalName: "email" }), field({ type: "divider", internalName: "" })],
    })).toEqual([]);
  });

  it("flags a blank name, blank and duplicate internal names, and choice fields without options", () => {
    const problems = validateFormForSave({
      name: "  ",
      fields: [
        field({ label: "Name", internalName: "name" }),
        field({ label: "Full name", internalName: "Name" }),
        field({ label: "Notes", internalName: " " }),
        field({ label: "Industry", type: "dropdown", internalName: "industry", options: [] }),
      ],
    });
    expect(problems).toHaveLength(4);
    expect(problems.join(" ")).toContain("Give the form a name.");
    expect(problems.join(" ")).toContain('use the same internal name');
    expect(problems.join(" ")).toContain('"Notes" needs an internal name.');
    expect(problems.join(" ")).toContain('"Industry" needs at least one choice.');
  });
});
