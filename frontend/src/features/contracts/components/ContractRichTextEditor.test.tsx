// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractRichTextEditor } from "./ContractRichTextEditor";
import { ContractRichTextPreview } from "./ContractRichTextPreview";

describe("contract rich text", () => {
  let root: Root;
  let container: HTMLDivElement;
  let editor: Editor | null;
  const onChange = vi.fn();
  const rangeClientRects = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
  const rangeBoundingClientRect = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    // JSDOM does not measure text ranges; Tiptap queries them when focusing a selection.
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => {
        const rect = document.createElement("span").getBoundingClientRect();
        return { 0: rect, length: 1, item: () => rect };
      },
    });
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: () => document.createElement("span").getBoundingClientRect(),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    editor = null;
    onChange.mockReset();
    await act(async () => root.render(<ContractRichTextEditor id="terms" plainText="Initial terms" onChange={onChange}
      onFocus={() => {}} onEditorReady={(value) => { editor = value; }} />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    if (rangeClientRects) Object.defineProperty(Range.prototype, "getClientRects", rangeClientRects);
    else delete (Range.prototype as Range & { getClientRects?: () => DOMRectList }).getClientRects;
    if (rangeBoundingClientRect) Object.defineProperty(Range.prototype, "getBoundingClientRect", rangeBoundingClientRect);
    else delete (Range.prototype as Range & { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect;
    vi.unstubAllGlobals();
  });

  it("edits and persists bold, italic, headings, and lists", async () => {
    expect(editor).not.toBeNull();
    await act(async () => {
      editor!.chain().focus().selectAll().toggleBold().toggleItalic().run();
      editor!.chain().focus().setHeading({ level: 2 }).run();
      editor!.chain().focus().insertContentAt(editor!.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "First milestone" }] }).run();
      editor!.chain().focus().setTextSelection(editor!.state.doc.content.size - 2).toggleBulletList().run();
    });
    const doc = editor!.getJSON();
    expect(doc.content?.[0].type).toBe("heading");
    expect(doc.content?.[0].content?.[0].marks?.map((mark) => mark.type)).toEqual(expect.arrayContaining(["bold", "italic"]));
    expect(JSON.stringify(doc)).toContain('"bulletList"');
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining("Initial terms"), expect.objectContaining({ type: "doc" }));
  });

  it("persists font, size, color, highlight, and tables", async () => {
    await act(async () => {
      editor!.chain().focus().selectAll().setFontFamily("Times New Roman").setFontSize("18px")
        .setColor("#1d4ed8").setBackgroundColor("#fef08a").run();
    });
    const style = editor!.getJSON().content?.[0].content?.[0].marks?.find((mark) => mark.type === "textStyle");
    expect(style?.attrs).toEqual(expect.objectContaining({ fontFamily: "Times New Roman", fontSize: "18px", color: "#1d4ed8", backgroundColor: "#fef08a" }));
    await act(async () => editor!.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run());
    expect(JSON.stringify(editor!.getJSON())).toContain('"table"');
  });

  it("renders saved formatting while treating unsafe links as plain text", () => {
    const document: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "Hello {{counterparty.name}}", marks: [{ type: "bold" }] },
      { type: "text", text: " unsafe", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
    ] }] };
    const html = renderToStaticMarkup(<ContractRichTextPreview document={document} fields={{ "{{counterparty.name}}": "Acme" }} />);
    expect(html).toContain("<strong>Hello Acme</strong>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("unsafe");
  });

  it("previews approved text styling but ignores unsafe CSS values", () => {
    const document: JSONContent = { type: "doc", content: [{ type: "paragraph", content: [
      { type: "text", text: "Approved", marks: [{ type: "textStyle", attrs: { color: "#1d4ed8", fontSize: "18px" } }] },
      { type: "text", text: " Unsafe", marks: [{ type: "textStyle", attrs: { color: "url(evil)", fontSize: "999px" } }] },
    ] }] };
    const html = renderToStaticMarkup(<ContractRichTextPreview document={document} fields={{}} />);
    expect(html).toContain("color:#1d4ed8");
    expect(html).toContain("font-size:18px");
    expect(html).not.toContain("url(evil)");
    expect(html).not.toContain("999px");
  });
});
