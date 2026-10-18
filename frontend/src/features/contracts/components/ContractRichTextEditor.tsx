import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextAlign } from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Eraser, Highlighter, IndentDecrease, IndentIncrease, Italic, Link2, List, ListOrdered, Maximize2, Minimize2, Minus, Quote, Redo2, Strikethrough, Table2, Underline, Undo2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

function plainDocument(value: string): JSONContent {
  return { type: "doc", content: value.split("\n").map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) };
}

function contractRichTextPlainText(node: JSONContent): string {
  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";
  const content = (node.content || []).map(contractRichTextPlainText).join("");
  return ["paragraph", "heading", "listItem", "tableRow"].includes(node.type || "") ? `${content}\n` : content;
}

function ToolbarButton({ label, active = false, disabled = false, onClick, children }: {
  label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode;
}) {
  return <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
    onMouseDown={(event) => event.preventDefault()} onClick={onClick}
    className={`h-8 w-8 shrink-0 rounded ${active ? "bg-teal-100 text-teal-800" : "text-slate-600"}`}>{children}</Button>;
}

export function ContractRichTextEditor({ id, value, plainText, onChange, onFocus, onEditorReady }: {
  id: string;
  value?: JSONContent;
  plainText: string;
  onChange: (text: string, doc: JSONContent) => void;
  onFocus: () => void;
  onEditorReady: (editor: Editor | null) => void;
}) {
  const changeRef = useRef(onChange);
  const focusRef = useRef(onFocus);
  const readyRef = useRef(onEditorReady);
  changeRef.current = onChange;
  focusRef.current = onFocus;
  readyRef.current = onEditorReady;
  const [expanded, setExpanded] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkError, setLinkError] = useState("");
  const linkSelection = useRef<{ from: number; to: number } | null>(null);
  const [, setSelectionVersion] = useState(0);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ code: false, codeBlock: false, heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: false } }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TableKit.configure({ table: { resizable: false } }),
      TextStyleKit.configure({ lineHeight: false }),
    ],
    editorProps: { attributes: { id, role: "textbox", "aria-label": "Contract section text", "aria-multiline": "true" } },
    content: value || plainDocument(plainText),
    immediatelyRender: false,
    onUpdate: ({ editor: current }) => {
      const doc = current.getJSON();
      changeRef.current(contractRichTextPlainText(doc).trim(), doc);
    },
    onFocus: () => focusRef.current(),
    onSelectionUpdate: () => setSelectionVersion((current) => current + 1),
  });

  useEffect(() => {
    readyRef.current(editor);
    return () => readyRef.current(null);
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const next = value || plainDocument(plainText);
    if (JSON.stringify(next) !== JSON.stringify(editor.getJSON())) editor.commands.setContent(next, { emitUpdate: false });
  }, [editor, value, plainText]);

  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);

  const setLink = () => {
    if (!editor) return;
    let parsed: URL;
    try { parsed = new URL(linkUrl.trim()); } catch { setLinkError("Enter a full https://, http://, or mailto: URL."); return; }
    if (!["https:", "http:", "mailto:"].includes(parsed.protocol)) { setLinkError("Only web and email links are allowed."); return; }
    if (linkSelection.current) editor.commands.setTextSelection(linkSelection.current);
    if (editor.state.selection.empty) {
      editor.chain().focus().insertContent({ type: "text", text: linkUrl.trim(), marks: [{ type: "link", attrs: { href: linkUrl.trim() } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href: linkUrl.trim() }).run();
    }
    setLinkOpen(false);
    setLinkError("");
  };

  return <div className={expanded ? "fixed inset-3 z-50 flex flex-col overflow-hidden rounded-md border border-slate-300 bg-white shadow-2xl sm:inset-8" : "overflow-hidden rounded-md border border-slate-200 bg-white"}>
    <div role="toolbar" aria-label="Contract text formatting" className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 p-1.5">
      <select aria-label="Paragraph style" value={editor?.isActive("heading", { level: 1 }) ? "h1" : editor?.isActive("heading", { level: 2 }) ? "h2" : editor?.isActive("heading", { level: 3 }) ? "h3" : "paragraph"}
        onChange={(event) => { const level = Number(event.target.value.slice(1)); if (event.target.value === "paragraph") editor?.chain().focus().setParagraph().run(); else editor?.chain().focus().setHeading({ level: level as 1 | 2 | 3 }).run(); }}
        className="h-8 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700">
        <option value="paragraph">Paragraph</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option>
      </select>
      <select aria-label="Font family" value={String(editor?.getAttributes("textStyle").fontFamily || "default")}
        onChange={(event) => event.target.value === "default" ? editor?.chain().focus().unsetFontFamily().run() : editor?.chain().focus().setFontFamily(event.target.value).run()}
        className="h-8 max-w-32 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700">
        <option value="default">Document font</option><option value="Arial">Arial</option><option value="Times New Roman">Times New Roman</option><option value="Courier New">Courier New</option>
      </select>
      <select aria-label="Font size" value={String(editor?.getAttributes("textStyle").fontSize || "default")}
        onChange={(event) => event.target.value === "default" ? editor?.chain().focus().unsetFontSize().run() : editor?.chain().focus().setFontSize(event.target.value).run()}
        className="h-8 rounded border border-slate-200 bg-white px-2 text-xs text-slate-700">
        <option value="default">Size</option>{[12, 14, 16, 18, 22, 28].map((size) => <option key={size} value={`${size}px`}>{size}</option>)}
      </select>
      <span className="mx-1 h-5 border-l border-slate-200" />
      <ToolbarButton label="Bold" active={editor?.isActive("bold")} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Italic" active={editor?.isActive("italic")} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Underline" active={editor?.isActive("underline")} onClick={() => editor?.chain().focus().toggleUnderline().run()}><Underline className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Strikethrough" active={editor?.isActive("strike")} onClick={() => editor?.chain().focus().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></ToolbarButton>
      <label title="Text color" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center" aria-label="Text color"><span className="sr-only">Text color</span><input type="color" aria-label="Text color" value={/^#[0-9a-fA-F]{6}$/.test(String(editor?.getAttributes("textStyle").color)) ? String(editor?.getAttributes("textStyle").color) : "#111827"} onChange={(event) => editor?.chain().focus().setColor(event.target.value).run()} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0" /></label>
      <label title="Highlight color" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center" aria-label="Highlight color"><Highlighter className="h-3 w-3 text-slate-600" /><input type="color" aria-label="Highlight color" value={/^#[0-9a-fA-F]{6}$/.test(String(editor?.getAttributes("textStyle").backgroundColor)) ? String(editor?.getAttributes("textStyle").backgroundColor) : "#fef08a"} onChange={(event) => editor?.chain().focus().setBackgroundColor(event.target.value).run()} className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0" /></label>
      <span className="mx-1 h-5 border-l border-slate-200" />
      <ToolbarButton label="Align left" active={editor?.isActive({ textAlign: "left" })} onClick={() => editor?.chain().focus().setTextAlign("left").run()}><AlignLeft className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Align center" active={editor?.isActive({ textAlign: "center" })} onClick={() => editor?.chain().focus().setTextAlign("center").run()}><AlignCenter className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Align right" active={editor?.isActive({ textAlign: "right" })} onClick={() => editor?.chain().focus().setTextAlign("right").run()}><AlignRight className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Justify" active={editor?.isActive({ textAlign: "justify" })} onClick={() => editor?.chain().focus().setTextAlign("justify").run()}><AlignJustify className="h-4 w-4" /></ToolbarButton>
      <span className="mx-1 h-5 border-l border-slate-200" />
      <ToolbarButton label="Bulleted list" active={editor?.isActive("bulletList")} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Numbered list" active={editor?.isActive("orderedList")} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Quote block" active={editor?.isActive("blockquote")} onClick={() => editor?.chain().focus().toggleBlockquote().run()}><Quote className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Indent list item" disabled={!editor?.can().sinkListItem("listItem")} onClick={() => editor?.chain().focus().sinkListItem("listItem").run()}><IndentIncrease className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Outdent list item" disabled={!editor?.can().liftListItem("listItem")} onClick={() => editor?.chain().focus().liftListItem("listItem").run()}><IndentDecrease className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Insert horizontal line" onClick={() => editor?.chain().focus().setHorizontalRule().run()}><Minus className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Clear formatting" onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}><Eraser className="h-4 w-4" /></ToolbarButton>
      <Popover open={linkOpen} onOpenChange={(open) => { setLinkOpen(open); if (open) { linkSelection.current = editor ? { from: editor.state.selection.from, to: editor.state.selection.to } : null; setLinkUrl(String(editor?.getAttributes("link").href || "")); setLinkError(""); } }}>
        <PopoverTrigger asChild><Button type="button" variant="ghost" size="icon" title="Add link" aria-label="Add link" className="h-8 w-8 text-slate-600"><Link2 className="h-4 w-4" /></Button></PopoverTrigger>
        <PopoverContent align="start" className="w-72 space-y-2 p-3"><label htmlFor="contract-link-url" className="text-xs font-medium">Link URL</label><Input id="contract-link-url" type="url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} placeholder="https://example.com" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); setLink(); } }} />{linkError && <p role="alert" className="text-xs text-red-700">{linkError}</p>}<Button type="button" size="sm" onClick={setLink}>Apply link</Button></PopoverContent>
      </Popover>
      <ToolbarButton label="Remove link" disabled={!editor?.isActive("link")} onClick={() => editor?.chain().focus().unsetLink().run()}><Unlink className="h-4 w-4" /></ToolbarButton>
      <span className="mx-1 h-5 border-l border-slate-200" />
      <ToolbarButton label="Insert table" onClick={() => editor?.chain().focus().insertTable({ rows: 2, cols: 3, withHeaderRow: true }).run()}><Table2 className="h-4 w-4" /></ToolbarButton>
      {editor?.isActive("table") && <><Button type="button" variant="ghost" size="sm" title="Add table row" onClick={() => editor.chain().focus().addRowAfter().run()}>+ Row</Button><Button type="button" variant="ghost" size="sm" title="Add table column" onClick={() => editor.chain().focus().addColumnAfter().run()}>+ Column</Button><Button type="button" variant="ghost" size="sm" title="Remove table" onClick={() => editor.chain().focus().deleteTable().run()}>Remove table</Button></>}
      <span className="mx-1 h-5 border-l border-slate-200" />
      <ToolbarButton label="Undo" disabled={!editor?.can().undo()} onClick={() => editor?.chain().focus().undo().run()}><Undo2 className="h-4 w-4" /></ToolbarButton>
      <ToolbarButton label="Redo" disabled={!editor?.can().redo()} onClick={() => editor?.chain().focus().redo().run()}><Redo2 className="h-4 w-4" /></ToolbarButton>
      <div className="ml-auto"><ToolbarButton label={expanded ? "Exit focus mode" : "Focus mode"} onClick={() => setExpanded((current) => !current)}>{expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</ToolbarButton></div>
    </div>
    <EditorContent editor={editor} className={`contract-rich-editor overflow-auto px-4 py-3 text-sm leading-6 text-slate-800 focus-within:outline-none [&_.ProseMirror]:min-h-32 [&_.ProseMirror]:outline-none [&_.ProseMirror_h1]:my-3 [&_.ProseMirror_h1]:text-xl [&_.ProseMirror_h1]:font-semibold [&_.ProseMirror_h2]:my-3 [&_.ProseMirror_h2]:text-lg [&_.ProseMirror_h2]:font-semibold [&_.ProseMirror_h3]:my-2 [&_.ProseMirror_h3]:font-semibold [&_.ProseMirror_p]:my-2 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ul]:pl-6 [&_.ProseMirror_ol]:pl-6 [&_.ProseMirror_blockquote]:border-l-2 [&_.ProseMirror_blockquote]:border-teal-600 [&_.ProseMirror_blockquote]:pl-3 [&_.ProseMirror_a]:text-teal-700 [&_.ProseMirror_a]:underline [&_.ProseMirror_table]:w-full [&_.ProseMirror_table]:border-collapse [&_.ProseMirror_td]:border [&_.ProseMirror_td]:border-slate-300 [&_.ProseMirror_td]:p-2 [&_.ProseMirror_th]:border [&_.ProseMirror_th]:border-slate-300 [&_.ProseMirror_th]:bg-slate-100 [&_.ProseMirror_th]:p-2 ${expanded ? "flex-1" : "max-h-80"}`} />
  </div>;
}
