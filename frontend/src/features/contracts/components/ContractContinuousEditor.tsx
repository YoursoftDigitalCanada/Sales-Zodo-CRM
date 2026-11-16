import { useRef, useState } from "react";
import type { Editor, JSONContent } from "@tiptap/core";
import { Braces } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ContractDesign } from "../services/contracts-service";
import { fieldTokens } from "./contract-design";
import { designToEditorDocument, editorDocumentToDesign } from "./contract-continuous-design";
import { ContractRichTextEditor } from "./ContractRichTextEditor";

export function ContractContinuousEditor({ design, onChange }: {
  design: ContractDesign;
  onChange: (next: ContractDesign) => void;
}) {
  const editorRef = useRef<Editor | null>(null);
  const emittedRef = useRef<{ design: ContractDesign; document: JSONContent } | null>(null);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const document = emittedRef.current?.design === design ? emittedRef.current.document : designToEditorDocument(design);

  return <div className="space-y-3">
    <div className="flex items-center justify-end">
      <Popover open={fieldsOpen} onOpenChange={setFieldsOpen}>
        <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" aria-label="Insert field"><Braces className="mr-2 h-4 w-4" />Insert field</Button></PopoverTrigger>
        <PopoverContent align="end" className="w-56 p-1">
          {fieldTokens.map((field) => <button key={field.token} type="button" onClick={() => {
            editorRef.current?.chain().focus().insertContent(field.token).run();
            setFieldsOpen(false);
          }} className="flex w-full flex-col rounded px-2 py-1.5 text-left text-sm hover:bg-sunken focus:bg-sunken">
            <span>{field.label}</span><span className="text-xs text-muted-foreground">{field.token}</span>
          </button>)}
        </PopoverContent>
      </Popover>
    </div>
    <div className="[&_.contract-rich-editor]:max-h-none">
      <ContractRichTextEditor id="contract-document-editor" value={document} plainText="" onFocus={() => {}}
        onEditorReady={(editor) => {
          editorRef.current = editor;
          editor?.view.dom.setAttribute("aria-label", "Contract document");
        }}
        onChange={(_text, next) => {
          const updated = editorDocumentToDesign(design, next);
          emittedRef.current = { design: updated, document: next };
          onChange(updated);
        }} />
    </div>
  </div>;
}
