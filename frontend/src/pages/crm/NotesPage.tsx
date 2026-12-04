import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Loader2, MoreHorizontal, Pencil, Pin, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import {
  createProjectNote,
  deleteProjectNote,
  getProjectNotes,
  getProjects,
  updateProjectNote,
  type ProjectEntity,
  type ProjectNoteEntity,
} from "@/features/projects/services/projects-service";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";

function readError(error: unknown, fallback: string) {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string };
  return candidate.response?.data?.message || candidate.message || fallback;
}

export default function NotesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const requestedProjectId = searchParams.get("projectId") || searchParams.get("dealId") || "";
  const createRequested = searchParams.get("create") === "1";
  const [projects, setProjects] = useState<ProjectEntity[]>([]);
  const [notes, setNotes] = useState<ProjectNoteEntity[]>([]);
  const [projectId, setProjectId] = useState(requestedProjectId);
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectsError, setProjectsError] = useState(false);
  const [notesError, setNotesError] = useState("");
  const notesRequestRef = useRef(0);
  const [isSaving, setIsSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ProjectNoteEntity | null>(null);
  const [content, setContent] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const canUpdateNotes = useCanPerformAction("projects", "update");
  const canDeleteNotes = useCanPerformAction("projects", "delete");

  const loadProjects = useCallback(async () => {
    setProjectsLoading(true);
    setProjectsError(false);
    try {
      const records = await getProjects({ limit: 200 });
      setProjects(records);
      setProjectId((current) => current || records[0]?.id || "");
    } catch {
      setProjects([]);
      setProjectsError(true);
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);
  useEffect(() => { setProjectId(requestedProjectId); }, [requestedProjectId]);

  const loadNotes = useCallback(async () => {
    const requestId = ++notesRequestRef.current;
    setNotes([]);
    setNotesError("");
    if (!projectId) { setIsLoading(false); return; }
    setIsLoading(true);
    try {
      const records = await getProjectNotes(projectId);
      if (requestId === notesRequestRef.current) {
        setNotes(records.filter(Boolean).map((record) => {
          const raw = record as ProjectNoteEntity & { description?: string; event?: string };
          return {
            ...record,
            content: String(raw.content ?? raw.description ?? ""),
            noteType: String(raw.noteType ?? raw.event ?? "note"),
            updatedAt: raw.updatedAt ?? raw.createdAt ?? new Date(0).toISOString(),
          };
        }));
      }
    } catch (error) {
      if (requestId === notesRequestRef.current) {
        const status = (error as { response?: { status?: number } })?.response?.status;
        setNotesError(status === 403 || status === 404
          ? "This deal is unavailable or you do not have access to it."
          : "Notes could not be loaded. Please try again.");
      }
    } finally {
      if (requestId === notesRequestRef.current) setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => { void loadNotes(); }, [loadNotes]);

  useEffect(() => {
    if (!createRequested || !canUpdateNotes || !projectId || isLoading || projectsLoading || projectsError || notesError) return;
    setEditingNote(null);
    setContent("");
    setIsPinned(false);
    setEditorOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [canUpdateNotes, createRequested, isLoading, notesError, projectId, projectsError, projectsLoading, searchParams, setSearchParams]);

  const visibleNotes = useMemo(() => {
    const term = query.trim().toLowerCase();
    return notes
      .filter((note) => !term || note.content.toLowerCase().includes(term) || note.noteType.toLowerCase().includes(term))
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [notes, query]);

  const openEditor = (note?: ProjectNoteEntity) => {
    if (!canUpdateNotes) {
      toast({ title: "Permission required", description: "You cannot create or edit deal notes.", variant: "destructive" });
      return;
    }
    setEditingNote(note || null);
    setContent(note?.content || "");
    setIsPinned(note?.isPinned || false);
    setEditorOpen(true);
  };

  const saveNote = async () => {
    if (!canUpdateNotes) {
      toast({ title: "Permission required", description: "You cannot create or edit deal notes.", variant: "destructive" });
      return;
    }
    if (!projectId || notesError || !content.trim()) return;
    setIsSaving(true);
    try {
      const payload = { content: content.trim(), noteType: "GENERAL", isInternal: true, visibleToClient: false, isPinned };
      if (editingNote) await updateProjectNote(projectId, editingNote.id, payload);
      else await createProjectNote(projectId, payload);
      setEditorOpen(false);
      await loadNotes();
      toast({ title: editingNote ? "Note updated" : "Note added", description: "The note is saved on this deal." });
    } catch (error) {
      toast({ title: "Note not saved", description: readError(error, "Please try again."), variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  const removeNote = async (note: ProjectNoteEntity) => {
    if (!canDeleteNotes) {
      toast({ title: "Permission required", description: "You cannot delete deal notes.", variant: "destructive" });
      return;
    }
    if (!window.confirm("Delete this note? This cannot be undone.")) return;
    try {
      await deleteProjectNote(projectId, note.id);
      setNotes((records) => records.filter((record) => record.id !== note.id));
      toast({ title: "Note deleted" });
    } catch (error) {
      toast({ title: "Note not deleted", description: readError(error, "Please try again."), variant: "destructive" });
    }
  };

  const exportNotes = () => {
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [["Content", "Type", "Pinned", "Created", "Updated"], ...visibleNotes.map((note) => [note.content, note.noteType, note.isPinned ? "Yes" : "No", note.createdAt, note.updatedAt])].map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "zodo-deal-notes.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  // Top header "New Note" dispatches this event; the in-page button stays as
  // the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:notes-create", () => {
    if (canUpdateNotes && projectId && !isLoading && !projectsLoading && !notesError && !projectsError) openEditor();
  });

  return <div className="min-h-full">
    <header className="crm-page-header mx-4 mt-4 md:mx-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <CrmPageHeaderMeta page="/notes" />
        <div className="flex flex-wrap gap-2"><Button variant="outline" size="icon" onClick={() => { void loadProjects(); void loadNotes(); }} aria-label="Refresh notes"><RefreshCw size={16} /></Button><Button variant="outline" className="gap-2" onClick={exportNotes} disabled={!visibleNotes.length || isLoading || Boolean(notesError)}><Download size={16} />Export</Button>{canUpdateNotes && <Button className="gap-2 bg-primary hover:bg-brand-active md:hidden" onClick={() => openEditor()} disabled={!projectId || isLoading || projectsLoading || Boolean(notesError) || projectsError}><Plus size={16} />New Note</Button>}</div>
      </div>
    </header>
    <main className="page-shell">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(260px,360px)]"><div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes" /></div><Select value={projectId} onValueChange={(value) => { setProjectId(value); setSearchParams({ projectId: value }); }}><SelectTrigger><SelectValue placeholder="Select a deal" /></SelectTrigger><SelectContent>{projects.map((project) => <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>)}</SelectContent></Select></div>
      {projectsError ? <div role="alert" className="rounded-md border border-destructive bg-destructive p-8 text-center text-sm text-destructive">Deals could not be loaded. <Button variant="outline" size="sm" className="ml-2" onClick={() => void loadProjects()}>Retry</Button></div> : isLoading || projectsLoading ? <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 animate-spin" size={18} />Loading notes...</div> : notesError ? <div role="alert" className="rounded-md border border-destructive bg-destructive p-8 text-center text-sm text-destructive">{notesError} <Button variant="outline" size="sm" className="ml-2" onClick={() => void loadNotes()}>Retry</Button></div> : !projectId ? <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center"><p className="font-medium text-foreground">No deals available</p><p className="mt-1 text-sm text-muted-foreground">Create a deal first, then attach notes to it.</p></div> : !visibleNotes.length ? <div className="rounded-lg border border-dashed border-border bg-card p-10 text-center"><FileText className="mx-auto text-muted-foreground" /><p className="mt-3 font-medium text-foreground">No notes found</p><p className="mt-1 text-sm text-muted-foreground">{canUpdateNotes ? "Add the first internal note for this deal." : "No internal notes are available for this deal."}</p></div> : <div className="grid gap-3 md:grid-cols-2">{visibleNotes.map((note) => <article key={note.id} className="rounded-card border border-border bg-card p-4"><div className="flex items-start justify-between gap-3"><div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{note.noteType.toLowerCase()}</Badge>{note.isPinned && <Badge className="gap-1 bg-warning text-warning hover:bg-warning"><Pin size={11} />Pinned</Badge>}</div>{(canUpdateNotes || canDeleteNotes) && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Note actions"><MoreHorizontal size={17} /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">{canUpdateNotes && <DropdownMenuItem onClick={() => openEditor(note)}><Pencil className="mr-2" size={14} />Edit</DropdownMenuItem>}{canDeleteNotes && <DropdownMenuItem className="text-destructive" onClick={() => void removeNote(note)}><Trash2 className="mr-2" size={14} />Delete</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>}</div><p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{note.content}</p><p className="mt-4 text-xs text-muted-foreground">Updated {new Date(note.updatedAt).toLocaleString()}</p></article>)}</div>}
    </main>
    {canUpdateNotes && <Dialog open={editorOpen} onOpenChange={setEditorOpen}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>{editingNote ? "Edit note" : "New deal note"}</DialogTitle><DialogDescription>This is an internal CRM note and is not sent to the customer.</DialogDescription></DialogHeader><div className="space-y-4 py-2"><div className="space-y-2"><Label htmlFor="note-content">Note</Label><Textarea id="note-content" rows={7} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Add context, next steps, or a decision..." /></div><div className="flex items-center justify-between rounded-md border border-border p-3"><div><Label htmlFor="pin-note">Pin note</Label><p className="text-xs text-muted-foreground">Keep this note at the top.</p></div><Switch id="pin-note" checked={isPinned} onCheckedChange={setIsPinned} /></div></div><DialogFooter><Button variant="outline" onClick={() => setEditorOpen(false)}>Cancel</Button><Button onClick={() => void saveNote()} disabled={!content.trim() || isSaving} className="bg-primary hover:bg-brand-active">{isSaving && <Loader2 className="mr-2 animate-spin" size={16} />}{editingNote ? "Save changes" : "Add note"}</Button></DialogFooter></DialogContent></Dialog>}
  </div>;
}
