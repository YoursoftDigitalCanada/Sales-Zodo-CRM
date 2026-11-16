import { describe, expect, it } from "vitest";
import { designSaveError, prepareDesignForSave } from "./contract-design";
import { designToEditorDocument, editorDocumentToDesign } from "./contract-continuous-design";

const emptyDesign = {
  version: 1 as const,
  theme: { accentColor: "hsl(var(--brand-active))", fontFamily: "helvetica" as const, pageSize: "A4" as const, showLogo: true },
  sections: [],
};

describe("continuous contract document", () => {
  it("splits a 22-page single paragraph without losing its text", () => {
    const text = Array.from({ length: 22 }, (_, index) => `Page ${index + 1}: ${"Agreement text ".repeat(180)}`).join(" ");
    const design = editorDocumentToDesign(emptyDesign, { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text }] },
    ] });

    expect(design.sections.length).toBeGreaterThan(1);
    expect(design.sections.length).toBeLessThanOrEqual(100);
    expect(design.sections.every((section) => (section.body || "").length <= 10_000)).toBe(true);
    expect(designSaveError(design)).toBeNull();
    const saved = prepareDesignForSave(design);
    expect(designToEditorDocument(saved).content?.flatMap((block) => block.content || [])
      .map((node) => node.text || "").join("")).toBe(text);
  });

  it("splits a heavily formatted paragraph before the server's child limit", () => {
    const design = editorDocumentToDesign(emptyDesign, { type: "doc", content: [
      { type: "paragraph", content: Array.from({ length: 450 }, (_, index) => ({
        type: "text", text: `Part ${index} `, marks: [{ type: "bold" }],
      })) },
    ] });

    expect(design.sections.every((section) => section.richText?.content?.every((block) => (block.content?.length || 0) <= 200))).toBe(true);
    expect(designToEditorDocument(design).content?.flatMap((block) => block.content || [])
      .map((node) => node.text || "").join("")).toBe(Array.from({ length: 450 }, (_, index) => `Part ${index} `).join(""));
  });

  it("does not split a Unicode character across section boundaries", () => {
    const text = `${"A".repeat(7_999)}😀${"B".repeat(9_000)}`;
    const design = editorDocumentToDesign(emptyDesign, { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text }] },
    ] });
    expect(designToEditorDocument(design).content?.flatMap((block) => block.content || [])
      .map((node) => node.text || "").join("")).toBe(text);
  });
});
