import type { JSONContent } from "@tiptap/core";
import type { ContractDesign, ContractDesignSection } from "../services/contracts-service";

function textNode(value: string): JSONContent[] {
  return value ? [{ type: "text", text: value }] : [];
}

function paragraph(value: string): JSONContent {
  return { type: "paragraph", content: textNode(value) };
}

function plainBlocks(value: string): JSONContent[] {
  return value.split("\n").map(paragraph);
}

function sectionBlocks(section: ContractDesignSection): JSONContent[] {
  if (section.type === "PAGE_BREAK") return [{ type: "horizontalRule" }];
  if (section.type === "HEADING") return [{ type: "heading", attrs: { level: 1 }, content: textNode(section.title || "") }];
  const blocks: JSONContent[] = [];
  if (section.title) blocks.push({ type: "heading", attrs: { level: 2 }, content: textNode(section.title) });
  if (section.type === "BULLETS") {
    if (section.items?.length) blocks.push({ type: "bulletList", content: section.items.map((item) => ({ type: "listItem", content: [paragraph(item)] })) });
  } else {
    blocks.push(...(section.richText?.content?.length ? section.richText.content : plainBlocks(section.body || "")));
  }
  return blocks;
}

export function designToEditorDocument(design: ContractDesign): JSONContent {
  const content = design.sections.flatMap(sectionBlocks);
  return { type: "doc", content: content.length ? content : [paragraph("")] };
}

function richTextPlainText(node: JSONContent): string {
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";
  const content = (node.content || []).map(richTextPlainText).join("");
  return ["paragraph", "heading", "listItem", "tableRow"].includes(node.type || "") ? `${content}\n` : content;
}

const MAX_SECTION_TEXT = 8_000;
const MAX_INLINE_CHILDREN = 180;
const MAX_SECTION_NODES = 1_800;

function nodeCount(node: JSONContent): number {
  return 1 + (node.content || []).reduce((count, child) => count + nodeCount(child), 0);
}

function splitInlineBlock(block: JSONContent): JSONContent[] {
  if (!['paragraph', 'heading'].includes(block.type || '') || !block.content?.length) return [block];
  const chunks: JSONContent[][] = [];
  let content: JSONContent[] = [];
  let length = 0;
  const flush = () => {
    if (!content.length) return;
    chunks.push(content);
    content = [];
    length = 0;
  };

  for (const child of block.content) {
    if (child.type === 'text' && child.text) {
      let offset = 0;
      while (offset < child.text.length) {
        if (content.length >= MAX_INLINE_CHILDREN || length >= MAX_SECTION_TEXT) flush();
        let end = Math.min(child.text.length, offset + MAX_SECTION_TEXT - length);
        if (end < child.text.length && /[\uD800-\uDBFF]/.test(child.text[end - 1])) end--;
        if (end === offset) { flush(); continue; }
        content.push({ ...child, text: child.text.slice(offset, end) });
        length += end - offset;
        offset = end;
      }
    } else {
      const size = richTextPlainText(child).length;
      if (content.length >= MAX_INLINE_CHILDREN || length + size > MAX_SECTION_TEXT) flush();
      content.push(child);
      length += size;
    }
  }
  flush();
  if (chunks.length <= 1) return [block];
  return chunks.map((part, index) => ({ ...block,
    type: block.type === 'heading' && index > 0 ? 'paragraph' : block.type,
    attrs: block.type === 'heading' && index > 0 ? { textAlign: block.attrs?.textAlign ?? null } : block.attrs,
    content: part,
  }));
}

export function editorDocumentToDesign(design: ContractDesign, document: JSONContent): ContractDesign {
  const sections: ContractDesignSection[] = [];
  let blocks: JSONContent[] = [];
  let textLength = 0;
  let nodes = 1;
  const flush = () => {
    if (!blocks.length) return;
    const richText = { type: "doc", content: blocks };
    sections.push({ id: `contract-document-${sections.length + 1}`, type: "PARAGRAPH", body: richTextPlainText(richText).trim(), richText });
    blocks = [];
    textLength = 0;
    nodes = 1;
  };
  for (const block of (document.content || []).flatMap(splitInlineBlock)) {
    const blockLength = richTextPlainText(block).length;
    const blockNodes = nodeCount(block);
    if (blocks.length && (blocks.length >= 180 || textLength + blockLength > MAX_SECTION_TEXT || nodes + blockNodes > MAX_SECTION_NODES)) flush();
    blocks.push(block);
    textLength += blockLength;
    nodes += blockNodes;
  }
  flush();
  if (!sections.length) sections.push({ id: "contract-document-1", type: "PARAGRAPH", body: "" });
  return { ...design, sections };
}

export function continuousDocumentSendError(design: ContractDesign): string | null {
  if (!design.sections.length || !design.sections.every((section) => /^contract-document-\d+$/.test(section.id))) return null;
  const hasBody = design.sections.some((section) => section.richText?.content?.some((block) =>
    block.type !== "heading" && richTextPlainText(block).trim()));
  return hasBody ? null : "Add agreement text before sending for signature.";
}
