import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, ChevronLeft, ChevronRight, FileUp, Loader2 } from "lucide-react";
import { LEAD_IMPORT_FIELDS, type LeadImportField } from "@contracts/lead-import";
import api from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { buildLeadImportPayload, mappedImportRow, type ImportMapping, type ImportOption } from "@/features/leads/lead-import-review";

type Preview = {
  format: string;
  headers: string[];
  rows: Record<string, string>[];
  mapping: ImportMapping;
  aiUsed: boolean;
  scannedPages: number;
  headerRowNumber?: number;
  warning?: string;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: ImportOption[];
  leadSources: ImportOption[];
  canAssignLeads: boolean;
  onImported: (result?: { imported: number; failed: number; duplicates: number }) => Promise<unknown>;
  resolveTagIdsByNames: (names: string[]) => Promise<unknown>;
};

const PAGE_SIZE = 20;
const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const errorMessage = (error: unknown, fallback: string) => {
  const response = (error as { response?: { data?: { message?: string } } })?.response;
  return response?.data?.message || (error instanceof Error ? error.message : fallback);
};

export function LeadImportDialog({ open, onOpenChange, employees, leadSources, canAssignLeads, onImported, resolveTagIdsByNames }: Props) {
  const { toast } = useToast();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [overrides, setOverrides] = useState<Record<number, Partial<Record<LeadImportField, string>>>>({});
  const [defaultSource, setDefaultSource] = useState("");
  const [defaultRep, setDefaultRep] = useState("");
  const [page, setPage] = useState(0);
  const [selectedRow, setSelectedRow] = useState<number | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [importResult, setImportResult] = useState<{ imported: number; failed: number; errors: string[] } | null>(null);
  const editPanelRef = useRef<HTMLDivElement | null>(null);

  /* The row editor sits below the paginated table; bring it into view when a row is picked. */
  useEffect(() => {
    if (selectedRow === null) return;
    editPanelRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    editPanelRef.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [selectedRow]);

  const reviews = useMemo(() => preview?.rows.map((row, index) => {
    const fields = { ...mappedImportRow(row, mapping), ...overrides[index] };
    return { fields, ...buildLeadImportPayload(fields, employees, leadSources, canAssignLeads, { leadSourceId: defaultSource || undefined, assignedToId: defaultRep || undefined }) };
  }) || [], [preview, mapping, overrides, employees, leadSources, canAssignLeads, defaultSource, defaultRep]);
  const invalidCount = reviews.filter((row) => row.errors.length).length;
  const companyOnlyCount = reviews.filter((row) => row.lead?.firstName === row.lead?.companyName && row.lead?.lastName === "").length;
  const pageCount = Math.ceil(reviews.length / PAGE_SIZE);
  const mappedFields = new Set(Object.values(mapping).filter(Boolean));
  const unmappedHeaders = preview?.headers.filter((header) => !mapping[header]) || [];

  const reset = () => {
    setPreview(null); setMapping({}); setOverrides({}); setPage(0); setSelectedRow(null);
    setDefaultRep(""); setDefaultSource("");
    setImportResult(null);
  };
  const changeOpen = async (next: boolean) => {
    if (busy) return;
    if (!next && preview && !importResult) {
      const discard = await confirmDialog("Close the import? The uploaded file, column mapping and any row edits will be discarded.", {
        title: "Discard this import?",
        confirmLabel: "Discard import",
        cancelLabel: "Keep reviewing",
      });
      if (!discard) return;
    }
    if (!next) reset();
    onOpenChange(next);
  };
  const upload = async (file?: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: "File too large", description: "Use a file smaller than 10 MB.", variant: "destructive" });
      return;
    }
    setBusy("preview"); reset();
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await api.post("/leads/import/preview", form);
      const result = response.data?.data as Preview;
      setPreview(result);
      setMapping(result.mapping);
    } catch (error) {
      toast({ title: "Could not preview file", description: errorMessage(error, "Import preview failed."), variant: "destructive" });
    } finally { setBusy(null); }
  };
  const setField = (index: number, field: LeadImportField, value: string) =>
    setOverrides((current) => ({ ...current, [index]: { ...current[index], [field]: value } }));
  const changeMapping = (header: string, field: string) => {
    setMapping((current) => {
      const next = { ...current };
      for (const [other, target] of Object.entries(next)) if (other !== header && target === field) next[other] = null;
      next[header] = field === "ignore" ? null : field as LeadImportField;
      return next;
    });
  };
  const save = async () => {
    if (!preview || !reviews.length || invalidCount || importResult) return;
    setBusy("save");
    /* Tags must exist before the import (leads reference them by id). Remember which ones this
       import creates so they can be removed again if the import itself fails. */
    let createdTagIds: string[] = [];
    try {
      const names = [...new Set(reviews.flatMap((row) => row.tagNames))];
      const readTags = async () => {
        const tagResponse = await api.get("/tags/all");
        return (tagResponse?.data?.data || tagResponse?.data || []) as ImportOption[];
      };
      const existingTagIds = names.length ? new Set((await readTags()).map((tag) => String(tag.id))) : new Set<string>();
      if (names.length) await resolveTagIdsByNames(names);
      const tags = names.length ? await readTags() : [];
      createdTagIds = tags.filter((tag) => !existingTagIds.has(String(tag.id))).map((tag) => String(tag.id));
      const tagMap = new Map(tags.map((tag) => [normalized(tag.name), tag.id]));
      const leads = reviews.map((row) => ({ ...row.lead, tagIds: row.tagNames.map((name) => tagMap.get(normalized(name))).filter(Boolean) }));
      const response = await api.post("/leads/import", { leads });
      const result = response.data?.data || {};
      createdTagIds = [];
      await onImported({ imported: result.imported ?? leads.length, failed: result.failed ?? 0, duplicates: result.duplicates ?? 0 });
      const failed = result.failed ?? 0;
      toast({ title: failed ? "Lead import partially completed" : "Lead import completed", description: `${result.imported ?? leads.length} imported, ${failed} failed, ${result.duplicates ?? 0} duplicates handled.${failed && result.errors?.[0] ? ` ${result.errors[0]}` : ""}`, variant: failed ? "destructive" : undefined });
      setBusy(null);
      if (failed) setImportResult({ imported: result.imported ?? 0, failed, errors: result.errors || [] });
      else { reset(); onOpenChange(false); }
    } catch (error) {
      if (createdTagIds.length) {
        await Promise.allSettled(createdTagIds.map((id) => api.delete(`/tags/${id}`)));
      }
      toast({ title: "Import failed", description: errorMessage(error, "The leads could not be imported."), variant: "destructive" });
      setBusy(null);
    }
  };

  return <Dialog open={open} onOpenChange={(next) => void changeOpen(next)}>
    <DialogContent className="max-w-[min(960px,96vw)] max-h-[92vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Import leads</DialogTitle>
        <DialogDescription>Review every record before it is added to your CRM.</DialogDescription>
      </DialogHeader>
      <div className="space-y-5">
        <div className="rounded border border-border p-4 space-y-3">
          <Label htmlFor="lead-import-file">CSV, JSON, Excel (.xlsx), or PDF</Label>
          <Input id="lead-import-file" type="file" accept=".csv,.json,.xlsx,.pdf" disabled={Boolean(busy)} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
          <p className="text-xs text-muted-foreground">Up to 10 MB and 1,000 spreadsheet rows; PDFs up to 10 pages and 100 leads. For AI mapping, column names are sent to OpenAI. For PDFs, page text or images are sent to OpenAI, including any personal data they contain. No leads are saved until you confirm the import.</p>
        </div>
        {busy === "preview" && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Reading and mapping file...</p>}
        {preview && <>
          {importResult && <div className="rounded border border-destructive/50 p-3 text-sm"><p className="font-medium">{importResult.imported} imported, {importResult.failed} failed. Choose a new file before trying again to avoid duplicate imports.</p>{importResult.errors.slice(0, 10).map((error, index) => <p key={index} className="mt-1 text-destructive">{error}</p>)}</div>}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">{preview.rows.length} records</span>
            <span>{preview.format.toUpperCase()}</span>
            {preview.headerRowNumber && <span>Header: row {preview.headerRowNumber}</span>}
            <span>{preview.aiUsed ? "AI-assisted" : "Rule-based mapping"}</span>
            {companyOnlyCount > 0 && <span>{companyOnlyCount} company-only</span>}
            {preview.scannedPages > 0 && <span>{preview.scannedPages} scanned page{preview.scannedPages === 1 ? "" : "s"}</span>}
            {invalidCount > 0 ? <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => { const index = reviews.findIndex((row) => row.errors.length); setPage(Math.floor(index / PAGE_SIZE)); setSelectedRow(index); }}><AlertCircle className="h-4 w-4 mr-1" />{invalidCount} need attention</Button> : <span className="text-success flex items-center gap-1"><Check className="h-4 w-4" />All rows valid</span>}
          </div>
          {preview.warning && <p className="text-sm text-warning">{preview.warning}</p>}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Column mapping</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {preview.headers.map((header, headerIndex) => <div key={header} className="min-w-0">
                <Label htmlFor={`lead-import-map-${headerIndex}`} className="block truncate mb-1" title={header}>{header}</Label>
                <Select value={mapping[header] || "ignore"} onValueChange={(value) => changeMapping(header, value)}>
                  <SelectTrigger id={`lead-import-map-${headerIndex}`}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="ignore">Ignore column</SelectItem>{LEAD_IMPORT_FIELDS.map(([key, label]) => <SelectItem key={key} value={key} disabled={mappedFields.has(key) && mapping[header] !== key}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>)}
            </div>
            {unmappedHeaders.length > 0 && <p className="text-xs text-muted-foreground">Unmapped columns will be ignored: {unmappedHeaders.join(", ")}.</p>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="lead-import-default-source">Default lead source</Label><Select value={defaultSource || "automatic"} onValueChange={(value) => setDefaultSource(value === "automatic" ? "" : value)}><SelectTrigger id="lead-import-default-source"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="automatic">Use file value / none</SelectItem>{leadSources.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
            {canAssignLeads && <div><Label htmlFor="lead-import-default-rep">Default assigned rep</Label><Select value={defaultRep || "automatic"} onValueChange={(value) => setDefaultRep(value === "automatic" ? "" : value)}><SelectTrigger id="lead-import-default-rep"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="automatic">Use file value / auto-assign</SelectItem>{employees.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>}
          </div>
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Review records</h3>
            <div className="overflow-x-auto border rounded">
              <table className="w-full text-sm"><thead className="bg-muted/50"><tr><th className="p-2 text-left">Row</th><th className="p-2 text-left">Name</th><th className="p-2 text-left">Email</th><th className="p-2 text-left">Company</th><th className="p-2 text-left">Status</th><th className="p-2 text-left">Action</th></tr></thead><tbody>
                {reviews.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((review, offset) => { const index = page * PAGE_SIZE + offset; return <tr key={index} className="border-t"><td className="p-2">{index + 1}</td><td className="p-2">{[review.fields.firstName, review.fields.lastName].filter(Boolean).join(" ") || review.fields.fullName || "-"}</td><td className="p-2">{review.fields.email || "-"}</td><td className="p-2">{review.fields.companyName || "-"}</td><td className="p-2">{review.errors.length ? <span className="text-destructive">{review.errors.length} issue{review.errors.length === 1 ? "" : "s"}</span> : "Ready"}</td><td className="p-2"><Button size="sm" variant="ghost" onClick={() => setSelectedRow(index)}>Edit</Button></td></tr>; })}
              </tbody></table>
            </div>
            {pageCount > 1 && <div className="flex items-center justify-end gap-2"><Button size="icon" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button><span className="text-sm">{page + 1} / {pageCount}</span><Button size="icon" variant="outline" disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button></div>}
          </div>
          {selectedRow !== null && reviews[selectedRow] && <div ref={editPanelRef} className="border rounded p-4 space-y-3">
            <div className="flex justify-between items-center"><h3 className="font-semibold text-sm">Edit row {selectedRow + 1}</h3><Button size="sm" variant="ghost" onClick={() => setSelectedRow(null)}>Done</Button></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{LEAD_IMPORT_FIELDS.filter(([field]) => field !== "fullName").map(([field, label]) => {
              const id = `import-${selectedRow}-${field}`;
              const issues = reviews[selectedRow].fieldErrors[field] || [];
              return <div key={field} className="min-w-0"><Label htmlFor={id}>{label}</Label><Input id={id} value={reviews[selectedRow].fields[field] || ""} onChange={(event) => setField(selectedRow, field, event.target.value)} aria-invalid={issues.length > 0 || undefined} aria-describedby={issues.length ? `${id}-issue` : undefined} className={issues.length ? "border-destructive" : undefined} />{issues.length > 0 && <p id={`${id}-issue`} className="mt-1 text-xs text-destructive">{issues.join(" ")}</p>}</div>;
            })}</div>
            {(() => {
              const row = reviews[selectedRow];
              const shown = new Set(Object.entries(row.fieldErrors).filter(([field]) => field !== "fullName").flatMap(([field, messages]) => (messages || []).flatMap((message) => [message, `${field}: ${message}`])));
              const other = row.errors.filter((error) => !shown.has(error));
              return other.length > 0 && <div className="text-sm text-destructive space-y-1">{other.map((error, index) => <p key={index}>{error}</p>)}</div>;
            })()}
          </div>}
        </>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => void changeOpen(false)} disabled={Boolean(busy)}>Cancel</Button>
        <Button onClick={() => void save()} disabled={!preview || !reviews.length || invalidCount > 0 || Boolean(busy) || Boolean(importResult)}>
          {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <FileUp className="h-4 w-4 mr-2" />}{reviews.length ? `Import ${reviews.length} ${reviews.length === 1 ? "lead" : "leads"}` : "Import leads"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
