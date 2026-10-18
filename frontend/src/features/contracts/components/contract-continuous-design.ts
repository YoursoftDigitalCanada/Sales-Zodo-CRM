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

export function editorDocumentToDesign(design: ContractDesign, document: JSONContent): ContractDesign {
  const sections: ContractDesignSection[] = [];
  let blocks: JSONContent[] = [];
  const flush = () => {
    if (!blocks.length) return;
    const richText = { type: "doc", content: blocks };
    sections.push({ id: `contract-document-${sections.length + 1}`, type: "PARAGRAPH", body: richTextPlainText(richText).trim(), richText });
    blocks = [];
  };
  for (const block of document.content || []) {
    if (blocks.length && (blocks.length >= 200 || richTextPlainText({ type: "doc", content: [...blocks, block] }).trim().length > 10_000)) flush();
    blocks.push(block);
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
