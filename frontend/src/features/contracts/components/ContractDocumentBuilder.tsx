import { useRef, useState, type DragEvent } from "react";
import type { Editor } from "@tiptap/core";
import { ArrowDown, ArrowUp, GripVertical, Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ContractDesign, ContractDesignSection, ContractSectionType, ContractTemplateEntity } from "../services/contracts-service";
import { fieldTokens, starterPresets } from "./contract-design";
import { ContractRichTextEditor } from "./ContractRichTextEditor";

const sectionOptions: { type: ContractSectionType; label: string }[] = [
  { type: "HEADING", label: "Heading" }, { type: "PARAGRAPH", label: "Paragraph" },
  { type: "CLAUSE", label: "Clause" }, { type: "BULLETS", label: "Bullets" },
  { type: "PAGE_BREAK", label: "Page break" },
];
const accentColors = ["hsl(var(--brand-active))", "hsl(var(--info))", "hsl(var(--brand-active))", "hsl(var(--warning))", "hsl(var(--foreground))"];

function SectionEditor({ section, index, count, onChange, onMove, onRemove, onDropSection }: {
  section: ContractDesignSection; index: number; count: number;
  onChange: (next: ContractDesignSection) => void;
  onMove: (direction: -1 | 1) => void; onRemove: () => void; onDropSection: (sourceId: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const activeFieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const activeFieldKind = useRef<"title" | "items" | "body">("body");
  const richEditorRef = useRef<Editor | null>(null);
  const [fieldOpen, setFieldOpen] = useState(false);
  const option = sectionOptions.find((item) => item.type === section.type);
  const isHeading = section.type === "HEADING";
  const isBullets = section.type === "BULLETS";
  const isBreak = section.type === "PAGE_BREAK";

  const changeSectionType = (type: ContractSectionType) => {
    if (type === "PAGE_BREAK") return onChange({ id: section.id, type });
    if (type === "BULLETS") return onChange({ id: section.id, type, title: section.title || "", items: section.items || [""] });
    if (type === "HEADING") return onChange({ id: section.id, type, title: section.title || "" });
    onChange({ id: section.id, type, title: section.title || "", body: section.body || "",
      ...(section.richText ? { richText: section.richText } : {}) });
  };

  const insertField = (token: string) => {
    if (activeFieldKind.current === "body" && richEditorRef.current && !isHeading && !isBullets) {
      richEditorRef.current.chain().focus().insertContent(token).run();
      setFieldOpen(false);
      return;
    }
    const target = activeFieldRef.current && rootRef.current?.contains(activeFieldRef.current)
      ? activeFieldRef.current
      : rootRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(isHeading ? '[data-section-field="title"]' : isBullets ? '[data-section-field="items"]' : '[data-section-field="body"]');
    if (!target) return;
    const field = target.dataset.sectionField as "title" | "body" | "items";
    const value = field === "items" ? (section.items || []).join("\n") : section[field] || "";
    const start = target.selectionStart ?? value.length;
    const end = target.selectionEnd ?? start;
    const nextValue = `${value.slice(0, start)}${token}${value.slice(end)}`;
    onChange(field === "items" ? { ...section, items: nextValue.split("\n") } : { ...section, [field]: nextValue });
    setFieldOpen(false);
    window.setTimeout(() => {
      target.focus();
      target.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  };

  return <div ref={rootRef} data-section-id={section.id} className="border-b border-border py-4"
    onDragOver={(event) => event.preventDefault()}
    onDrop={(event: DragEvent<HTMLDivElement>) => { event.preventDefault(); onDropSection(event.dataTransfer.getData("text/plain")); }}>
    <div className="flex flex-wrap items-center gap-2">
      <span draggable aria-label={`Drag section ${index + 1}`} className="hidden cursor-grab sm:block" onDragStart={(event) => { event.dataTransfer.setData("text/plain", section.id); event.dataTransfer.effectAllowed = "move"; }}><GripVertical aria-hidden="true" className="h-4 w-4 text-muted-foreground" /></span>
      <span className="w-6 text-xs font-semibold tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
      <Select value={section.type} onValueChange={changeSectionType}>
        <SelectTrigger aria-label={`Section ${index + 1} type`} className="h-9 w-40 bg-card"><SelectValue /></SelectTrigger>
        <SelectContent>{sectionOptions.map((item) => <SelectItem key={item.type} value={item.type}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
      <span className="flex-1 text-xs text-muted-foreground">{isBreak ? "Starts a new page" : option?.label}</span>
      <Button type="button" variant="ghost" size="icon" title="Move up" aria-label={`Move section ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)} className="h-8 w-8"><ArrowUp /></Button>
      <Button type="button" variant="ghost" size="icon" title="Move down" aria-label={`Move section ${index + 1} down`} disabled={index === count - 1} onClick={() => onMove(1)} className="h-8 w-8"><ArrowDown /></Button>
      <Button type="button" variant="ghost" size="icon" title="Remove section" aria-label={`Remove section ${index + 1}`} onClick={onRemove} className="h-8 w-8 text-muted-foreground hover:text-destructive"><Trash2 /></Button>
    </div>
    {!isBreak && <div className="mt-3 space-y-3 sm:pl-10">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1 space-y-1.5"><Label htmlFor={`section-${section.id}-title`}>{isHeading ? "Heading" : "Title"}</Label>
          <Input id={`section-${section.id}-title`} data-section-field="title" value={section.title || ""} maxLength={200} placeholder={isHeading ? "Document heading" : "Optional section title"}
            onFocus={(event) => { activeFieldKind.current = "title"; activeFieldRef.current = event.currentTarget; }} onChange={(event) => onChange({ ...section, title: event.target.value })} />
        </div>
        <Popover open={fieldOpen} onOpenChange={setFieldOpen}>
          <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="mb-0.5" aria-label={`Insert field in section ${index + 1}`}><Plus />Insert field</Button></PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1">
            {fieldTokens.map((field) => <button key={field.token} type="button" onClick={() => insertField(field.token)} className="flex w-full flex-col rounded px-2 py-1.5 text-left text-sm hover:bg-sunken focus:bg-sunken">
              <span>{field.label}</span><span className="text-xs text-muted-foreground">{field.token}</span>
            </button>)}
          </PopoverContent>
        </Popover>
      </div>
      {!isHeading && (isBullets ? <div className="space-y-1.5"><Label htmlFor={`section-${section.id}-items`}>Bullet items</Label>
        <Textarea id={`section-${section.id}-items`} data-section-field="items" value={(section.items || []).join("\n")} rows={4} placeholder="One item per line" className="resize-y"
          onFocus={(event) => { activeFieldKind.current = "items"; activeFieldRef.current = event.currentTarget; }} onChange={(event) => onChange({ ...section, items: event.target.value.split("\n") })} /></div>
        : <div className="space-y-1.5"><Label htmlFor={`section-${section.id}-body`}>Text</Label>
          <ContractRichTextEditor id={`section-${section.id}-body`} value={section.richText} plainText={section.body || ""} onEditorReady={(editor) => { richEditorRef.current = editor; }}
            onFocus={() => { activeFieldKind.current = "body"; activeFieldRef.current = null; }}
            onChange={(body, richText) => onChange({ ...section, body, richText })} /></div>)}
    </div>}
  </div>;
}

export function ContractDocumentBuilder({ design, onChange, templates, templatesError, templateChoice, onApplyTemplate, canCreateTemplate, canUpdateTemplate, canDeleteTemplate, templateBusy, onSaveTemplate, onUpdateTemplate, onDeleteTemplate }: {
  design: ContractDesign; onChange: (next: ContractDesign) => void;
  templates: ContractTemplateEntity[]; templatesError: string | null; templateChoice: string;
  onApplyTemplate: (id: string) => void;
  canCreateTemplate: boolean; canUpdateTemplate: boolean; canDeleteTemplate: boolean; templateBusy: boolean;
  onSaveTemplate: (name: string) => Promise<boolean>; onUpdateTemplate: (id: string, name: string) => Promise<boolean>; onDeleteTemplate: (id: string) => Promise<boolean>;
}) {
  const [dialog, setDialog] = useState<"save" | "update" | "delete" | null>(null);
  const [templateName, setTemplateName] = useState("");
  const selectedTemplate = templates.find((item) => `tenant:${item.id}` === templateChoice);

  const updateSection = (id: string, next: ContractDesignSection) => onChange({ ...design, sections: design.sections.map((item) => item.id === id ? next : item) });
  const moveSection = (sourceId: string, targetIndex: number) => {
    const sourceIndex = design.sections.findIndex((item) => item.id === sourceId);
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= design.sections.length || sourceIndex === targetIndex) return;
    const sections = [...design.sections];
    const [moved] = sections.splice(sourceIndex, 1);
    sections.splice(targetIndex, 0, moved);
    onChange({ ...design, sections });
  };
  const addSection = (type: ContractSectionType) => onChange({ ...design, sections: [...design.sections, {
    id: crypto.randomUUID(), type,
    ...(type === "PAGE_BREAK" ? {} : { title: "" }),
    ...(type === "BULLETS" ? { items: [""] } : type === "HEADING" || type === "PAGE_BREAK" ? {} : { body: "" }),
  }] });
  const submitTemplateAction = async () => {
    if (dialog === "save" && await onSaveTemplate(templateName.trim())) setDialog(null);
    if (dialog === "update" && selectedTemplate && await onUpdateTemplate(selectedTemplate.id, templateName.trim())) setDialog(null);
    if (dialog === "delete" && selectedTemplate && await onDeleteTemplate(selectedTemplate.id)) setDialog(null);
  };

  return <div className="space-y-7">
    <section aria-labelledby="template-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 id="template-heading" className="text-sm font-semibold text-foreground">Templates</h3>
        {canCreateTemplate && <Button type="button" variant="outline" size="sm" onClick={() => { setTemplateName(""); setDialog("save"); }}><Save />Save as template</Button>}
      </div>
      <select aria-label="Document template" value={templateChoice} onChange={(event) => onApplyTemplate(event.target.value)}
        className="h-10 w-full rounded-card border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-success">
        <option value="">Choose a template or starter preset</option>
        <optgroup label="Starter presets">{starterPresets.map((preset) => <option key={preset.id} value={`preset:${preset.id}`}>{preset.name}</option>)}</optgroup>
        {templates.length > 0 && <optgroup label="Your templates">{templates.map((template) => <option key={template.id} value={`tenant:${template.id}`}>{template.name}</option>)}</optgroup>}
      </select>
      {templatesError && <p role="alert" className="text-xs text-warning">{templatesError}</p>}
      {selectedTemplate && <div className="flex flex-wrap items-center gap-2 text-xs text-body-text"><span className="mr-auto truncate">{selectedTemplate.name}</span>
        {canUpdateTemplate && <Button type="button" variant="ghost" size="sm" onClick={() => { setTemplateName(selectedTemplate.name); setDialog("update"); }}>Update template</Button>}
        {canDeleteTemplate && <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setDialog("delete")}>Delete template</Button>}
      </div>}
    </section>

    <section aria-labelledby="appearance-heading" className="border-t border-border pt-5">
      <h3 id="appearance-heading" className="mb-4 text-sm font-semibold text-foreground">Appearance</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="contract-accent">Accent color</Label><div className="flex items-center gap-2">
          {accentColors.map((color) => <button key={color} type="button" aria-label={`Accent ${color}`} aria-pressed={design.theme.accentColor.toLowerCase() === color} title={color}
            onClick={() => onChange({ ...design, theme: { ...design.theme, accentColor: color } })} style={{ backgroundColor: color }}
            className={`h-7 w-7 shrink-0 rounded-full border-2 ${design.theme.accentColor.toLowerCase() === color ? "ring-2 ring-muted-foreground ring-offset-2" : "border-card"}`} />)}
          <input id="contract-accent" type="color" aria-label="Custom accent color" value={design.theme.accentColor} onChange={(event) => onChange({ ...design, theme: { ...design.theme, accentColor: event.target.value } })} className="h-8 w-10 cursor-pointer rounded border border-border bg-card p-0.5" />
        </div></div>
        <div className="space-y-2"><Label>Font</Label><Select value={design.theme.fontFamily} onValueChange={(fontFamily: ContractDesign["theme"]["fontFamily"]) => onChange({ ...design, theme: { ...design.theme, fontFamily } })}>
          <SelectTrigger aria-label="Document font" className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="helvetica">Helvetica</SelectItem><SelectItem value="times">Times</SelectItem><SelectItem value="courier">Courier</SelectItem></SelectContent>
        </Select></div>
        <div className="space-y-2"><Label>Page size</Label><Select value={design.theme.pageSize} onValueChange={(pageSize: ContractDesign["theme"]["pageSize"]) => onChange({ ...design, theme: { ...design.theme, pageSize } })}>
          <SelectTrigger aria-label="Page size" className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="A4">A4</SelectItem><SelectItem value="LETTER">Letter</SelectItem></SelectContent>
        </Select></div>
        <div className="flex items-center justify-between gap-4 sm:pl-2"><Label htmlFor="contract-show-logo">Show company logo</Label><Switch id="contract-show-logo" checked={design.theme.showLogo} onCheckedChange={(showLogo) => onChange({ ...design, theme: { ...design.theme, showLogo } })} className="data-[state=checked]:bg-success" /></div>
      </div>
    </section>

    <section aria-labelledby="sections-heading" className="border-t border-border pt-5">
      <div className="flex items-center justify-between gap-3"><h3 id="sections-heading" className="text-sm font-semibold text-foreground">Document sections</h3>
        <div className="relative"><Plus aria-hidden="true" className="pointer-events-none absolute left-2 top-2.5 h-4 w-4" />
          <select aria-label="Add section" value="" onChange={(event) => addSection(event.target.value as ContractSectionType)} className="h-9 max-w-40 cursor-pointer rounded-card border border-border bg-card pl-8 pr-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-success">
            <option value="" disabled>Add section</option>{sectionOptions.map((item) => <option key={item.type} value={item.type}>{item.label}</option>)}
          </select>
        </div>
      </div>
      <div className="mt-3 border-t border-border">{design.sections.map((section, index) => <SectionEditor key={section.id} section={section} index={index} count={design.sections.length}
        onChange={(next) => updateSection(section.id, next)} onMove={(direction) => moveSection(section.id, index + direction)}
        onRemove={() => onChange({ ...design, sections: design.sections.filter((item) => item.id !== section.id) })}
        onDropSection={(sourceId) => moveSection(sourceId, index)} />)}</div>
      {design.sections.length === 0 && <p className="py-5 text-sm text-muted-foreground">No sections yet.</p>}
    </section>

    <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open && !templateBusy) setDialog(null); }}>
      <DialogContent className="max-w-md rounded-md"><DialogHeader><DialogTitle>{dialog === "save" ? "Save as template" : dialog === "update" ? "Update template" : "Delete template"}</DialogTitle>
        <DialogDescription>{dialog === "delete" ? `Delete ${selectedTemplate?.name || "this template"}? Existing contracts will keep their document design.` : "The current document sections and appearance will be saved for your workspace."}</DialogDescription></DialogHeader>
        {dialog !== "delete" && <div className="space-y-2"><Label htmlFor="contract-template-name">Template name</Label><Input id="contract-template-name" value={templateName} maxLength={120} onChange={(event) => setTemplateName(event.target.value)} /></div>}
        <DialogFooter><Button type="button" variant="outline" disabled={templateBusy} onClick={() => setDialog(null)}>Cancel</Button>
          <Button type="button" disabled={templateBusy || (dialog !== "delete" && !templateName.trim())} onClick={() => void submitTemplateAction()} className={dialog === "delete" ? "bg-destructive hover:bg-destructive" : "bg-success hover:bg-success"}>{dialog === "delete" ? "Delete template" : dialog === "update" ? "Update template" : "Save template"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
