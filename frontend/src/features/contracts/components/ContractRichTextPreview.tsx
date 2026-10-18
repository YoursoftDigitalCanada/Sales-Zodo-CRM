import type { ReactNode } from "react";
import type { JSONContent } from "@tiptap/core";
import { resolvePreviewText, type PreviewFields } from "./contract-design";

function safeHref(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    if (["https:", "http:", "mailto:"].includes(new URL(value).protocol)) return value;
  } catch { /* Invalid links render as text. */ }
  return undefined;
}

function renderNode(node: JSONContent, fields: PreviewFields, key: number | string): ReactNode {
  const children = node.content?.map((child, index) => renderNode(child, fields, index));
  if (node.type === "text") {
    let content: ReactNode = resolvePreviewText(node.text || "", fields);
    for (const [index, mark] of (node.marks || []).entries()) {
      if (mark.type === "bold") content = <strong key={index}>{content}</strong>;
      if (mark.type === "italic") content = <em key={index}>{content}</em>;
      if (mark.type === "underline") content = <u key={index}>{content}</u>;
      if (mark.type === "strike") content = <s key={index}>{content}</s>;
      if (mark.type === "textStyle") {
        const attrs = mark.attrs || {};
        const color = typeof attrs.color === "string" && /^#[0-9a-fA-F]{6}$/.test(attrs.color) ? attrs.color : undefined;
        const backgroundColor = typeof attrs.backgroundColor === "string" && /^#[0-9a-fA-F]{6}$/.test(attrs.backgroundColor) ? attrs.backgroundColor : undefined;
        const fontSize = typeof attrs.fontSize === "string" && /^(?:[8-9]|[1-3][0-9]|4[0-8])px$/.test(attrs.fontSize) ? attrs.fontSize : undefined;
        const fontFamily = ["Arial", "Times New Roman", "Courier New"].includes(String(attrs.fontFamily)) ? String(attrs.fontFamily) : undefined;
        content = <span key={index} style={{ color, backgroundColor, fontSize, fontFamily }}>{content}</span>;
      }
      if (mark.type === "link") {
        const href = safeHref(mark.attrs?.href);
        if (href) content = <a key={index} href={href} target="_blank" rel="noopener noreferrer" className="text-teal-700 underline">{content}</a>;
      }
    }
    return content;
  }
  const alignment = ["left", "center", "right", "justify"].includes(String(node.attrs?.textAlign))
    ? node.attrs?.textAlign as "left" | "center" | "right" | "justify" : undefined;
  switch (node.type) {
    case "doc": return <div key={key} className="space-y-2 text-sm leading-6">{children}</div>;
    case "paragraph": return <p key={key} className="min-h-4 whitespace-pre-wrap" style={{ textAlign: alignment }}>{children}</p>;
    case "heading": {
      const level = Number(node.attrs?.level);
      const className = level === 1 ? "text-xl font-semibold" : level === 2 ? "text-lg font-semibold" : "text-base font-semibold";
      return <p key={key} className={className} style={{ textAlign: alignment }}>{children}</p>;
    }
    case "hardBreak": return <br key={key} />;
    case "horizontalRule": return <hr key={key} className="border-slate-300" />;
    case "bulletList": return <ul key={key} className="list-disc pl-6">{children}</ul>;
    case "orderedList": return <ol key={key} start={Number(node.attrs?.start) || 1} className="list-decimal pl-6">{children}</ol>;
    case "listItem": return <li key={key}>{children}</li>;
    case "blockquote": return <blockquote key={key} className="border-l-2 border-teal-600 pl-3 text-slate-700">{children}</blockquote>;
    case "table": return <div key={key} className="overflow-x-auto"><table className="w-full border-collapse text-left">{children}</table></div>;
    case "tableRow": return <tr key={key}>{children}</tr>;
    case "tableCell": return <td key={key} className="border border-slate-300 p-2 align-top">{children}</td>;
    case "tableHeader": return <th key={key} className="border border-slate-300 bg-slate-100 p-2 text-left align-top">{children}</th>;
    default: return null;
  }
}

export function ContractRichTextPreview({ document, fields }: { document: JSONContent; fields: PreviewFields }) {
  return <div className="break-words">{renderNode(document, fields, "document")}</div>;
}
