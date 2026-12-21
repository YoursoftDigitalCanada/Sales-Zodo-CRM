import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Icon, TplCard, TplEmpty, TplError, TplKpis, TplLoading, TplPage } from "@/pages/field/TplPage";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
import { confirmDialog } from "@/components/ui/confirm-dialog";

const DEAL_PAGE_SIZE = 100;
const DEAL_LOAD_CAP = 2000;

/** Page through every deal (the API caps a page at 100) so later deals can still be picked. */
async function loadAllProjects(): Promise<ProjectEntity[]> {
  const all: ProjectEntity[] = [];
  for (let page = 1; all.length < DEAL_LOAD_CAP; page += 1) {
    const batch = await getProjects({ page, limit: DEAL_PAGE_SIZE });
    all.push(...batch);
    if (batch.length < DEAL_PAGE_SIZE) break;
  }
  return all;
}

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
      const records = await loadAllProjects();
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
  // A URL deal wins; with no deal in the URL (e.g. opened from the sidebar) keep the current deal, or fall back to the first one.
  useEffect(() => {
    setProjectId((current) => requestedProjectId || (current && projects.some((project) => project.id === current) ? current : projects[0]?.id || ""));
  }, [requestedProjectId, projects]);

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

  /* The top bar's "New Note" action: same guards as the page's own New Note button. */
  useEffect(() => {
    const onCreate = () => {
      if (!canUpdateNotes) {
        toast({ title: "Access denied", description: "You do not have permission to create deal notes.", variant: "destructive" });
        return;
      }
      if (projectsLoading || isLoading) {
        toast({ title: "Still loading", description: "Notes are loading. Try again in a moment." });
        return;
      }
      if (projectsError || notesError || !projectId) {
        toast({ title: "Pick a deal first", description: "Notes are attached to a deal. Select an available deal, then add the note.", variant: "destructive" });
        return;
      }
      setEditingNote(null);
      setContent("");
      setIsPinned(false);
      setEditorOpen(true);
    };
    window.addEventListener("zodo:notes-create", onCreate);
    return () => window.removeEventListener("zodo:notes-create", onCreate);
  }, [canUpdateNotes, isLoading, notesError, projectId, projectsError, projectsLoading, toast]);

  const saveNote = async () => {
    if (!canUpdateNotes) {
      toast({ title: "Permission required", description: "You cannot create or edit deal notes.", variant: "destructive" });
      return;
    }
    if (!projectId || notesError || !content.trim()) return;
    setIsSaving(true);
    try {
      // Editing keeps the note's existing type and visibility; only the text and pin change.
      if (editingNote) await updateProjectNote(projectId, editingNote.id, { content: content.trim(), isPinned });
      else await createProjectNote(projectId, { content: content.trim(), noteType: "GENERAL", isInternal: true, visibleToClient: false, isPinned });
      setEditorOpen(false);
      await loadNotes();
      toast({ title: editingNote ? "Note updated" : "Note added", description: "The note is saved on this deal." });
    } catch (error) {
      toast({ title: "Note not saved", description: readError(error, "Please try again."), variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  /* Escape, an outside click, the X and Cancel all come through here: typed text is never dropped silently (UX-227). */
  const requestCloseEditor = async () => {
    if (isSaving) return;
    const dirty = content !== (editingNote?.content || "") || isPinned !== Boolean(editingNote?.isPinned);
    if (dirty) {
      const discard = await confirmDialog(
        editingNote ? "Close without saving? Your changes to this note will be lost." : "Close without saving? The note you typed will be lost.",
        { title: "Discard unsaved changes?", confirmLabel: "Discard changes", cancelLabel: "Keep editing" },
      );
      if (!discard) return;
    }
    setEditorOpen(false);
  };

  const removeNote = async (note: ProjectNoteEntity) => {
    if (!canDeleteNotes) {
      toast({ title: "Permission required", description: "You cannot delete deal notes.", variant: "destructive" });
      return;
    }
    if (!await confirmDialog("Delete this note? This cannot be undone.")) return;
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

  const pinnedCount = notes.filter((note) => note.isPinned).length;
  const selectedProject = projects.find((project) => project.id === projectId);
  const latest = notes.reduce<string | null>((acc, note) => (!acc || new Date(note.updatedAt) > new Date(acc) ? note.updatedAt : acc), null);

  return <>
    <TplPage
      page="/notes"
      actions={<>
        <button type="button" className="btn outline" onClick={() => { void loadProjects(); void loadNotes(); }} aria-label="Refresh notes"><Icon name="refresh" size={17} /></button>
        <button type="button" className="btn outline" onClick={exportNotes} disabled={!visibleNotes.length || isLoading || Boolean(notesError)}><Icon name="download" size={17} />Export</button>
        {canUpdateNotes && <button type="button" className="btn accent" onClick={() => openEditor()} disabled={!projectId || isLoading || projectsLoading || Boolean(notesError) || projectsError}><Icon name="plus" size={17} />New Note</button>}
      </>}
    >
      <TplKpis tiles={[
        { id: "notes", label: "Notes on this deal", value: notes.length, icon: "note", note: selectedProject?.name || "Pick a deal" },
        { id: "pinned", label: "Pinned", value: pinnedCount, icon: "pin", tone: "var(--amber)", note: "kept at the top" },
        { id: "deals", label: "Deals", value: projects.length, icon: "briefcase", tone: "var(--green)", note: "you can attach notes to" },
        { id: "updated", label: "Last updated", value: latest ? new Date(latest).toLocaleDateString() : "—", icon: "clock", tone: "var(--blue)", note: latest ? new Date(latest).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "no notes yet" },
      ]} />
      <TplCard className="ct-table-card">
        <div className="toolbar">
          <label className="search-input"><Icon name="search" size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes" aria-label="Search notes" /></label>
          <span className="grow" />
          <div style={{ flex: "1 1 220px", maxWidth: 320, minWidth: 0 }}><Select value={projectId} onValueChange={(value) => { setProjectId(value); const next = new URLSearchParams(searchParams); next.delete("dealId"); next.set("projectId", value); setSearchParams(next); }}><SelectTrigger aria-label="Deal"><SelectValue placeholder="Select a deal" /></SelectTrigger><SelectContent>{projects.map((project) => <SelectItem key={project.id} value={project.id}>{project.name}</SelectItem>)}</SelectContent></Select></div>
        </div>
        {projectsError ? <TplError onRetry={() => void loadProjects()}>Deals could not be loaded.</TplError>
          : isLoading || projectsLoading ? <TplLoading label="Loading notes..." />
          : notesError ? <TplError onRetry={() => void loadNotes()}>{notesError}</TplError>
          : !projectId ? <TplEmpty icon="briefcase" title="No deals available" body="Create a deal first, then attach notes to it." />
          : !visibleNotes.length ? <TplEmpty icon="note" title="No notes found" body={canUpdateNotes ? "Add the first internal note for this deal." : "No internal notes are available for this deal."} />
          : <div className="co-grid">{visibleNotes.map((note, i) => (
            <article key={note.id} className="card co-card" style={{ "--i": i, "--lc": note.isPinned ? "var(--amber)" : "var(--accent)" } as CSSProperties}>
              <span className="co-band" aria-hidden="true" />
              <div className="co-top">
                <div className="co-name" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <span className="chip sm">{note.noteType.toLowerCase()}</span>
                  {note.isPinned && <span className="chip sm amber"><Icon name="pin" size={11} />Pinned</span>}
                </div>
                {(canUpdateNotes || canDeleteNotes) && <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="btn ghost sm" aria-label="Note actions"><Icon name="dotsH" size={17} /></button></DropdownMenuTrigger><DropdownMenuContent align="end">{canUpdateNotes && <DropdownMenuItem onClick={() => openEditor(note)}><Pencil className="mr-2" size={14} />Edit</DropdownMenuItem>}{canDeleteNotes && <DropdownMenuItem className="text-destructive" onClick={() => void removeNote(note)}><Trash2 className="mr-2" size={14} />Delete</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>}
              </div>
              <p className="fw-text">{note.content}</p>
              <div className="co-foot"><span className="fw-meta">Updated {new Date(note.updatedAt).toLocaleString()}</span></div>
            </article>
          ))}</div>}
      </TplCard>
    </TplPage>
    {canUpdateNotes && <Dialog open={editorOpen} onOpenChange={(open) => { if (open) setEditorOpen(true); else void requestCloseEditor(); }}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>{editingNote ? "Edit note" : "New deal note"}</DialogTitle><DialogDescription>This is an internal CRM note and is not sent to the customer.</DialogDescription></DialogHeader><div className="space-y-4 py-2"><div className="space-y-2"><Label htmlFor="note-content">Note</Label><Textarea id="note-content" rows={7} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Add context, next steps, or a decision..." /></div><div className="flex items-center justify-between rounded-md border border-border p-3"><div><Label htmlFor="pin-note">Pin note</Label><p className="text-xs text-muted-foreground">Keep this note at the top.</p></div><Switch id="pin-note" checked={isPinned} onCheckedChange={setIsPinned} /></div></div><DialogFooter><Button variant="outline" onClick={() => void requestCloseEditor()}>Cancel</Button><Button onClick={() => void saveNote()} disabled={!content.trim() || isSaving} className="bg-primary hover:bg-brand-active">{isSaving && <Loader2 className="mr-2 animate-spin" size={16} />}{editingNote ? "Save changes" : "Add note"}</Button></DialogFooter></DialogContent></Dialog>}
  </>;
}
