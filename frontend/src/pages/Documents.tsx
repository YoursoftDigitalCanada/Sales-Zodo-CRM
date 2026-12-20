import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  Download, Eye, Link2, MoreVertical, Pencil,
  Share2, Star, StarOff, Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import { Card, Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplEmpty, TplKpis, TplLoading, TplPage } from "@/pages/field/TplPage";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { cn } from "@/lib/utils";
import type { FolderResponse } from "@/features/files/services/files-service";
import {
  createDocumentFolder,
  deleteDocument,
  downloadDocument,
  fetchDocumentPreview,
  getDocumentCategories,
  getDocumentFolders,
  getDocumentShareUrl,
  getDocumentStats,
  getDocuments,
  linkDocument,
  revokeDocumentShare,
  shareDocument,
  updateDocument,
  uploadDocument,
  type BusinessDocument,
  type DocumentPreview,
} from "@/features/documents";
import { LinkRecordSearch } from "@/features/documents/components/LinkRecordSearch";
import { SEARCHABLE_LINK_TYPES } from "@/features/documents/components/link-record-options";


// Template tone and glyph per document type (template Icon names).
const typeTone = (type: string) =>
  /invoice|payment|expense|spreadsheet/.test(type) ? "var(--green)"
    : /contract|document/.test(type) ? "var(--blue)"
    : /proposal|image/.test(type) ? "var(--accent)"
    : type === "pdf" ? "var(--red)"
    : "var(--muted)";
const typeGlyph = (type: string) =>
  /image/.test(type) ? "image"
    : /invoice|payment|expense/.test(type) ? "receipt"
    : /spreadsheet/.test(type) ? "grid"
    : "file";


const documentTypeOptions = [
  { value: "proposal_pdf", label: "Proposal PDF" },
  { value: "accepted_proposal_pdf", label: "Accepted Proposal PDF" },
  { value: "contract_pdf", label: "Contract PDF" },
  { value: "signed_contract_pdf", label: "Signed Contract PDF" },
  { value: "invoice_pdf", label: "Invoice PDF" },
  { value: "payment_receipt", label: "Payment Receipt" },
  { value: "expense_receipt", label: "Expense Receipt" },
  { value: "general_attachment", label: "General Attachment" },
  { value: "pdf", label: "PDF" },
  { value: "document", label: "Document" },
  { value: "spreadsheet", label: "Spreadsheet" },
  { value: "image", label: "Image" },
  { value: "video", label: "Video" },
  { value: "archive", label: "Archive" },
  { value: "other", label: "Other" },
];

const EMPTY_DOCUMENTS: BusinessDocument[] = [];
const EMPTY_FOLDERS: FolderResponse[] = [];

function getFolderScope(folderId: string) {
  if (folderId === "all") return "all";
  if (folderId === "root") return "root";
  return folderId;
}

function formatFileSize(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

function formatDate(value?: string | null) {
  if (!value) return "-";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function detectDocumentType(file: File | null) {
  if (!file) return "document";
  const name = file.name.toLowerCase();
  const mime = file.type.toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() || "" : "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"].includes(ext)) return "image";
  if (mime.startsWith("video/") || ["mp4", "webm", "mov", "avi", "mkv"].includes(ext)) return "video";
  if (["xls", "xlsx", "csv"].includes(ext) || mime.includes("spreadsheet") || mime.includes("excel") || mime.includes("csv")) return "spreadsheet";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext) || mime.includes("zip") || mime.includes("compressed")) return "archive";
  if (["doc", "docx", "txt", "rtf", "odt"].includes(ext) || mime.includes("word") || mime.startsWith("text/")) return "document";
  return "other";
}

export default function DocumentsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreate = useCanPerformAction("files", "create");
  const canUpdate = useCanPerformAction("files", "update");
  const canDelete = useCanPerformAction("files", "delete");
  const canDownload = useHasPermission("files.download");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [documentType, setDocumentType] = useState("all");
  const [folderId, setFolderId] = useState("root");
  const [statusFilter, setStatusFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploadOpen, setUploadOpen] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<BusinessDocument | null>(null);
  const previewDocId = previewDoc?.id;
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [createdShare, setCreatedShare] = useState<{ documentId: string; url: string } | null>(null);
  const [editDoc, setEditDoc] = useState<BusinessDocument | null>(null);
  const [linkDoc, setLinkDoc] = useState<BusinessDocument | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [uploadFileValue, setUploadFileValue] = useState<File | null>(null);
  const [revokeDoc, setRevokeDoc] = useState<BusinessDocument | null>(null);
  const [linkedRecordLabel, setLinkedRecordLabel] = useState("");
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!previewDocId) {
      setPreview(null);
      setPreviewError(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setPreviewLoading(true);
    setPreviewError(null);
    setPreview(null);

    fetchDocumentPreview(previewDocId)
      .then((result) => {
        objectUrl = result?.url || null;
        if (cancelled) {
          if (objectUrl) window.URL.revokeObjectURL(objectUrl);
          return;
        }
        if (result) setPreview(result);
        else setPreviewError("Preview is unavailable for this file type.");
      })
      .catch(() => {
        if (!cancelled) setPreviewError("Could not load this document preview. Download the file to open it locally.");
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) window.URL.revokeObjectURL(objectUrl);
    };
  }, [previewDocId]);

  const openDownload = async (doc: BusinessDocument) => {
    try {
      await downloadDocument(doc.id, doc.originalName || doc.name);
    } catch {
      toast({
        title: "Download failed",
        description: "Could not download this document. Please try again.",
        variant: "destructive",
      });
    }
  };
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadForm, setUploadForm] = useState({ description: "", categoryId: "", documentType: "document", folderId: "", visibleToClient: false, requiresSignature: false, expiresAt: "", linkedEntityType: "", linkedEntityId: "" });
  const [folderForm, setFolderForm] = useState({ name: "", parentId: "" });
  const [editForm, setEditForm] = useState({ name: "", description: "", categoryId: "", documentType: "document", version: 1, visibleToClient: false, requiresSignature: false, expiresAt: "" });
  const [linkForm, setLinkForm] = useState({ linkedEntityType: "Client", linkedEntityId: "" });
  const linkedEntityType = searchParams.get("linkedEntityType") || undefined;
  const linkedEntityId = searchParams.get("linkedEntityId") || undefined;
  const documentId = searchParams.get("documentId") || undefined;

  const filters = useMemo(() => ({
    search: search || undefined,
    categoryId: categoryId !== "all" ? categoryId : undefined,
    documentType: documentType !== "all" ? documentType : undefined,
    folderId: folderId !== "all" ? folderId : undefined,
    starred: statusFilter === "starred" ? true : undefined,
    shared: statusFilter === "shared" ? true : undefined,
    linkedEntityType,
    linkedEntityId,
    documentId,
    limit: 100,
  }), [search, categoryId, documentType, folderId, statusFilter, linkedEntityType, linkedEntityId, documentId]);

  const documentsQuery = useQuery({ queryKey: ["documents", filters], queryFn: () => getDocuments(filters) });
  const statsFilters = useMemo(() => {
    const { limit: _limit, documentId: _documentId, ...rest } = filters;
    return rest;
  }, [filters]);
  const statsQuery = useQuery({ queryKey: ["documents", "stats", statsFilters], queryFn: () => getDocumentStats(statsFilters) });
  const categoriesQuery = useQuery({ queryKey: ["documents", "categories"], queryFn: getDocumentCategories });
  const foldersQuery = useQuery({ queryKey: ["documents", "folders"], queryFn: () => getDocumentFolders({ limit: 100 }) });

  const documents = documentsQuery.data?.data || EMPTY_DOCUMENTS;
  const categories = Array.isArray(categoriesQuery.data) ? categoriesQuery.data : [];
  const folders = foldersQuery.data || EMPTY_FOLDERS;

  useEffect(() => {
    if (!documentId || documentsQuery.isLoading || documentsQuery.isError || previewDocId === documentId) return;
    const document = documents.find((item) => String(item.id) === documentId);
    if (document) {
      setPreviewDoc(document);
      return;
    }

    toast({
      title: "Document not found",
      description: "The linked document is unavailable or you do not have access.",
      variant: "destructive",
    });
    const next = new URLSearchParams(searchParams);
    next.delete("documentId");
    setSearchParams(next, { replace: true });
  }, [documentId, documents, documentsQuery.isError, documentsQuery.isLoading, previewDocId, searchParams, setSearchParams, toast]);
  const folderScope = getFolderScope(folderId);
  const currentFolder = folderScope !== "all" && folderScope !== "root" ? folders.find((folder) => folder.id === folderScope) : null;
  const foldersVisibleWithFilters = categoryId === "all" && documentType === "all" && statusFilter === "all";
  const visibleFolders = useMemo(() => {
    if (!foldersVisibleWithFilters) return [];
    const normalizedSearch = search.trim().toLowerCase();
    return folders.filter((folder) => {
      const matchesSearch = !normalizedSearch || folder.name.toLowerCase().includes(normalizedSearch);
      if (!matchesSearch) return false;
      if (folderScope === "all") return !folder.parentId;
      if (folderScope === "root") return !folder.parentId;
      return folder.parentId === folderScope;
    });
  }, [folderScope, folders, foldersVisibleWithFilters, search]);
  const hasItems = documents.length > 0 || visibleFolders.length > 0;
  const linkedFilterLabel = linkedEntityType
    ? `${linkedEntityType}${linkedEntityId ? ` ${linkedEntityId}` : ""}`
    : documentId
      ? `Document ${documentId}`
      : null;

  // Totals come from the server so they cover every matching document, not only the first page.
  // If the totals request fails, the loaded page is only used when it holds the whole result.
  const totalDocuments = documentsQuery.data?.meta?.total ?? documents.length;
  const pageIsComplete = totalDocuments <= documents.length;
  const stats = useMemo(() => {
    if (statsQuery.data) return statsQuery.data;
    if (!pageIsComplete) return null;
    return {
      count: documents.length,
      size: documents.reduce((sum, doc) => sum + (doc.size || 0), 0),
      shared: documents.filter((doc) => doc.isShared).length,
      starred: documents.filter((doc) => doc.isStarred).length,
    };
  }, [documents, pageIsComplete, statsQuery.data]);
  const statsUnavailable = documentsQuery.isError || (!stats && !statsQuery.isLoading);
  const statValue = (pick: (value: NonNullable<typeof stats>) => string | number) =>
    statsUnavailable ? "-" : stats ? pick(stats) : "…";

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["documents"] });
  };

  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ["documents"] }, { throwOnError: true });
      toast({ title: "Documents refreshed" });
    } catch {
      toast({ title: "Refresh failed", description: "The document list could not be reloaded. Try again.", variant: "destructive" });
    } finally {
      setRefreshing(false);
    }
  };

  const currentFolderId = () => {
    const scope = getFolderScope(folderId);
    return scope !== "all" && scope !== "root" ? scope : "";
  };

  const openUploadDialog = () => {
    if (Boolean(linkedEntityType) !== Boolean(linkedEntityId)) {
      toast({ title: "Document link incomplete", description: "Choose a record before uploading a linked document.", variant: "destructive" });
      return;
    }
    setUploadForm((prev) => ({ ...prev, folderId: currentFolderId(), linkedEntityType: linkedEntityType || "", linkedEntityId: linkedEntityId || "" }));
    setUploadOpen(true);
  };

  useEffect(() => {
    if (searchParams.get("upload") !== "1" || !canCreate) return;
    const next = new URLSearchParams(searchParams);
    next.delete("upload");
    setSearchParams(next, { replace: true });
    if (!linkedEntityType || !linkedEntityId) {
      toast({ title: "Document link incomplete", description: "Choose a record before uploading a linked document.", variant: "destructive" });
      return;
    }
    const scope = getFolderScope(folderId);
    setUploadForm((prev) => ({ ...prev, folderId: scope !== "all" && scope !== "root" ? scope : "", linkedEntityType, linkedEntityId }));
    setUploadOpen(true);
  }, [canCreate, folderId, linkedEntityId, linkedEntityType, searchParams, setSearchParams, toast]);

  const openFolderDialog = () => {
    setFolderForm((prev) => ({ ...prev, parentId: currentFolderId() }));
    setFolderOpen(true);
  };

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!uploadFileValue) throw new Error("Choose a file first");
      const fileRelation = uploadForm.linkedEntityType === "Client"
        ? { clientId: uploadForm.linkedEntityId }
        : uploadForm.linkedEntityType === "Deal"
          ? { projectId: uploadForm.linkedEntityId }
          : uploadForm.linkedEntityType === "Lead"
            ? { leadId: uploadForm.linkedEntityId }
            : {};
      const controller = new AbortController();
      uploadAbortRef.current = controller;
      try {
        return await uploadDocument(uploadFileValue, { ...uploadForm, ...fileRelation }, setUploadProgress, controller.signal);
      } finally {
        if (uploadAbortRef.current === controller) uploadAbortRef.current = null;
      }
    },
    onSuccess: () => {
      toast({ title: "Document uploaded" });
      setUploadOpen(false);
      setUploadFileValue(null);
      setUploadProgress(0);
      setUploadForm({ description: "", categoryId: "", documentType: "document", folderId: "", visibleToClient: false, requiresSignature: false, expiresAt: "", linkedEntityType: "", linkedEntityId: "" });
      invalidate();
    },
    onError: (error: any) => {
      setUploadProgress(0);
      if (error?.code === "ERR_CANCELED" || error?.name === "CanceledError" || error?.name === "AbortError") {
        toast({ title: "Upload cancelled", description: "The file was not uploaded." });
        return;
      }
      toast({ title: "Upload failed", description: error?.response?.data?.message || error?.message || "Try again.", variant: "destructive" });
    },
  });

  /* Closing the upload dialog stops any running upload and forgets the chosen file,
     so reopening it never shows (or uploads) a file the picker no longer displays. */
  const closeUploadDialog = () => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setUploadOpen(false);
    setUploadFileValue(null);
    setUploadProgress(0);
  };

  const createFolderMutation = useMutation({
    mutationFn: () => createDocumentFolder({ name: folderForm.name, parentId: folderForm.parentId || null }),
    onSuccess: (folder) => {
      toast({ title: "Folder created", description: folder.name });
      setFolderOpen(false);
      setFolderForm({ name: "", parentId: "" });
      void queryClient.invalidateQueries({ queryKey: ["documents", "folders"] });
      setFolderId(folder.id);
    },
    onError: (error: any) => toast({ title: "Folder creation failed", description: error?.message || "Try again.", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => updateDocument(id, data),
    onSuccess: () => { toast({ title: "Document updated" }); setEditDoc(null); invalidate(); },
    onError: (error: any) => toast({ title: "Document not updated", description: error?.response?.data?.message || error?.message || "Try again.", variant: "destructive" }),
  });

  const starMutation = useMutation({
    mutationFn: (doc: BusinessDocument) => updateDocument(doc.id, { isStarred: !doc.isStarred }),
    onSuccess: (_result, doc) => { toast({ title: doc.isStarred ? "Removed from starred" : "Starred", description: doc.name }); invalidate(); },
    onError: (error: any, doc) => toast({ title: doc.isStarred ? "Could not unstar document" : "Could not star document", description: error?.response?.data?.message || error?.message || "Try again.", variant: "destructive" }),
  });

  const linkMutation = useMutation({
    mutationFn: ({ id, linkedEntityType, linkedEntityId }: { id: string; linkedEntityType: string; linkedEntityId: string }) => linkDocument(id, linkedEntityType, linkedEntityId.trim()),
    onSuccess: () => { toast({ title: "Document linked" }); setLinkDoc(null); invalidate(); },
    onError: (error: any) => toast({ title: "Document not linked", description: error?.response?.data?.message || error?.message || "Check the record ID and try again.", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: (_result, id) => {
      toast({ title: "Document moved to trash" });
      setCreatedShare((current) => current?.documentId === id ? null : current);
      setDeleteId(null);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      invalidate();
    },
    onError: (error: any) => toast({ title: "Document not deleted", description: error?.response?.data?.message || error?.message || "Try again.", variant: "destructive" }),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const results = await Promise.allSettled(ids.map((id) => deleteDocument(id)));
      return { deleted: ids.filter((_, index) => results[index].status === "fulfilled"), failed: ids.filter((_, index) => results[index].status === "rejected") };
    },
    onSuccess: ({ deleted, failed }) => {
      setBulkDeleteOpen(false);
      setSelected(new Set(failed));
      setCreatedShare((current) => current && deleted.includes(current.documentId) ? null : current);
      if (deleted.length) invalidate();
      if (failed.length) {
        toast({ title: "Some documents were not deleted", description: `${deleted.length} moved to trash; ${failed.length} could not be deleted.`, variant: "destructive" });
        return;
      }
      toast({ title: `${deleted.length} document${deleted.length === 1 ? "" : "s"} moved to trash` });
    },
  });

  /* The top bar's "Upload Document" action. */
  useEffect(() => {
    const handleUploadRequest = () => {
      if (!canCreate) {
        toast({ title: "Access denied", description: "You do not have permission to upload documents.", variant: "destructive" });
        return;
      }
      openUploadDialog();
    };
    window.addEventListener("zodo:documents-upload", handleUploadRequest);
    return () => window.removeEventListener("zodo:documents-upload", handleUploadRequest);
  });

  const shareMutation = useMutation({
    mutationFn: async (doc: BusinessDocument) => doc.isShared ? revokeDocumentShare(doc.id) : shareDocument(doc.id),
    onSuccess: (result, doc) => {
      if (doc.isShared) {
        setCreatedShare((current) => current?.documentId === doc.id ? null : current);
        toast({ title: "Share link revoked" });
      } else if (result?.isShared && result.shareLink) {
        setCreatedShare({ documentId: doc.id, url: getDocumentShareUrl(result.shareLink) });
        toast({ title: "Share link created", description: "Copy the new link before leaving this page." });
      } else {
        setCreatedShare(null);
        toast({ title: "Share URL unavailable", description: "Revoke the share and create a new link to get a copyable URL.", variant: "destructive" });
      }
      invalidate();
    },
    onError: () => toast({ title: "Sharing failed", description: "The share setting was not changed. Please try again.", variant: "destructive" }),
  });

  /* Creating a link is harmless; revoking breaks a link people outside may be using, so confirm first. */
  const requestShareChange = (doc: BusinessDocument) => {
    if (doc.isShared) setRevokeDoc(doc);
    else shareMutation.mutate(doc);
  };

  const copyCreatedShare = async () => {
    if (!createdShare) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(createdShare.url);
      toast({ title: "Share link copied" });
    } catch {
      toast({ title: "Could not copy link", description: "Select the URL and copy it manually.", variant: "destructive" });
    }
  };

  const startEdit = (doc: BusinessDocument) => {
    setEditDoc(doc);
    setEditForm({
      name: doc.name,
      description: doc.description || "",
      categoryId: doc.categoryId || "",
      documentType: doc.type || "document",
      version: doc.version || 1,
      visibleToClient: doc.visibleToClient,
      requiresSignature: doc.requiresSignature,
      expiresAt: doc.expiresAt ? doc.expiresAt.slice(0, 10) : "",
    });
  };

  /* Start each Link dialog from the document's own current link, never the previous document's value. */
  const openLinkDialog = (doc: BusinessDocument) => {
    setLinkForm({ linkedEntityType: doc.linkedEntityType || "Client", linkedEntityId: doc.linkedEntityId || "" });
    setLinkedRecordLabel("");
    setLinkDoc(doc);
  };

  const toneFor = (doc: BusinessDocument) => typeTone(String(doc.type || ""));
  const glyphFor = (doc: BusinessDocument) => typeGlyph(String(doc.type || ""));

  return (
    <>
      <TplPage
        page="/documents"
        actions={<>
          <button type="button" className="btn outline" disabled={refreshing} aria-busy={refreshing} onClick={() => void refresh()}><Icon name="refresh" size={17} className={refreshing ? "tpl-spin" : undefined} />{refreshing ? "Refreshing..." : "Refresh"}</button>
          {canCreate && <button type="button" className="btn outline" onClick={openFolderDialog}><Icon name="plus" size={17} />New Folder</button>}
          {canCreate && <button type="button" className="btn accent" onClick={openUploadDialog}><Icon name="upload" size={17} />Upload Document</button>}
        </>}
      >
        {linkedFilterLabel ? (
          <div className="ct-tabs">
            <button type="button" className="filter-chip" onClick={() => setSearchParams({})}>
              <Icon name="filter" size={14} />
              Filtered to {linkedFilterLabel}
              <Icon name="close" size={13} stroke={2.4} />
            </button>
          </div>
        ) : null}

        {createdShare ? (
          <section role="status" className="fw-notice blue">
            <Icon name="link" size={18} />
            <div style={{ minWidth: 180 }}>
              <strong style={{ display: "block" }}>Share link created</strong>
              <span className="fw-meta">Copy it now; it cannot be retrieved later.</span>
            </div>
            <input className="input grow" aria-label="New share URL" readOnly value={createdShare.url} onFocus={(event) => event.currentTarget.select()} />
            <button type="button" className="btn outline sm" onClick={() => void copyCreatedShare()}><Icon name="copy" size={15} />Copy</button>
            <button type="button" className="btn ghost sm" aria-label="Dismiss share link" title="Dismiss share link" onClick={() => setCreatedShare(null)}><Icon name="close" size={15} /></button>
          </section>
        ) : null}

        <TplKpis tiles={[
          { id: "docs", label: "Documents", value: statValue((value) => value.count), icon: "file", note: "matching these filters" },
          { id: "storage", label: "Storage", value: statValue((value) => formatFileSize(value.size)), icon: "layers", tone: "var(--blue)", note: "used by these files" },
          { id: "shared", label: "Shared", value: statValue((value) => value.shared), icon: "share", tone: "var(--green)", note: "with a public link" },
          { id: "starred", label: "Starred", value: statValue((value) => value.starred), icon: "star", tone: "var(--amber)", note: "marked important" },
        ]} />

        <Card className="ct-table-card" d={460}>
          <div className="toolbar">
            <label className="search-input">
              <Icon name="search" size={17} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search documents..." aria-label="Search documents" />
              {search ? <button type="button" aria-label="Clear search" onClick={() => setSearch("")}><Icon name="close" size={14} /></button> : null}
            </label>
            <span className="grow" />
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger className="w-full sm:w-[170px]"><SelectValue placeholder="Category" /></SelectTrigger>
                <SelectContent><SelectItem value="all">All Categories</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={documentType} onValueChange={setDocumentType}>
                <SelectTrigger className="w-full sm:w-[150px]"><SelectValue placeholder="Type" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {documentTypeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={folderId} onValueChange={setFolderId}>
                <SelectTrigger className="w-full sm:w-[170px]"><SelectValue placeholder="Folder" /></SelectTrigger>
                <SelectContent><SelectItem value="all">All Folders</SelectItem><SelectItem value="root">Root</SelectItem>{folders.map((folder: FolderResponse) => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full sm:w-[150px]"><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent><SelectItem value="all">All</SelectItem><SelectItem value="starred">Starred</SelectItem><SelectItem value="shared">Shared</SelectItem></SelectContent>
              </Select>
            </div>
            <Segmented
              iconOnly
              size="sm"
              items={[{ value: "list", label: "List view", icon: "list" }, { value: "grid", label: "Grid view", icon: "grid" }]}
              value={viewMode}
              onChange={(value: string) => {
                // Grid cards have no checkboxes, so a list selection must not stay active there.
                if (value === "grid") setSelected(new Set());
                setViewMode(value as typeof viewMode);
              }}
              label="Document layout"
            />
          </div>

          {canDelete && viewMode === "list" && selected.size ? (
            <div className="bulkbar">
              <span>{selected.size} selected</span>
              <span className="grow" />
              <button type="button" className="btn sm outline" disabled={bulkDeleteMutation.isPending} onClick={() => setBulkDeleteOpen(true)}><Icon name="trash" size={14} />Delete selected</button>
              <button type="button" className="btn sm ghost" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          ) : null}

          {currentFolder ? (
            <div className="fw-notice blue" style={{ marginBottom: 16 }}>
              <Icon name="layers" size={18} />
              <div className="grow">
                <strong style={{ display: "block" }}>{currentFolder.name}</strong>
                <span className="fw-meta">Showing documents and subfolders inside this folder.</span>
              </div>
              <button type="button" className="btn outline sm" onClick={() => setFolderId(currentFolder.parentId || "root")}>Back to parent</button>
            </div>
          ) : null}

          {documentsQuery.isLoading || foldersQuery.isLoading ? (
            <TplLoading label="Loading documents..." />
          ) : documentsQuery.isError || foldersQuery.isError ? (
            <div className="empty" role="alert">
              <span className="empty-ic" style={{ background: "var(--red-bg)", color: "var(--red)" }}><Icon name="info" size={22} /></span>
              <strong>Documents unavailable</strong>
              <p>The document list could not be loaded. Your files have not been changed.</p>
              <button type="button" className="btn outline" onClick={() => { void documentsQuery.refetch(); void foldersQuery.refetch(); }}>Retry</button>
            </div>
          ) : !hasItems ? (
            <TplEmpty
              icon="layers"
              title={currentFolder ? "This folder is empty" : "No documents found"}
              body={currentFolder ? "Upload a document here or create a subfolder." : "Upload a contract, proposal, invoice, report, or client file."}
              action={canCreate ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                <button type="button" className="btn outline" onClick={openFolderDialog}><Icon name="plus" size={16} />Create Folder</button>
                <button type="button" className="btn accent" onClick={openUploadDialog}><Icon name="upload" size={16} />Upload Document</button>
              </div> : undefined}
            />
          ) : viewMode === "list" ? (
            <div className="table-wrap">
              <table className="table ct-table">
                <thead>
                  <tr>
                    {canDelete && <th style={{ width: 40 }}><Checkbox aria-label="Select all documents" checked={documents.length > 0 && documents.every((doc) => selected.has(doc.id))} disabled={documents.length === 0} onCheckedChange={(checked) => setSelected(checked ? new Set(documents.map((doc) => doc.id)) : new Set())} /></th>}
                    <th>Name</th>
                    <th>Category</th>
                    <th>Automation</th>
                    <th>Folder</th>
                    <th>Size</th>
                    <th>Updated</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFolders.map((folder, i) => (
                    <tr key={`folder-${folder.id}`} style={{ "--i": i } as CSSProperties}>
                      {canDelete && <td />}
                      <td>
                        <button type="button" className="person" style={{ maxWidth: 440, textAlign: "left" }} onClick={() => setFolderId(folder.id)}>
                          <span className="ct-kpi-ic" style={{ width: 38, height: 38, borderRadius: 12, "--kc": "var(--accent)" } as CSSProperties}><Icon name="layers" size={17} /></span>
                          <span style={{ minWidth: 0 }}><strong>{folder.name}</strong><small>{folder.filesCount || 0} files · {folder.childrenCount || 0} folders</small></span>
                        </button>
                      </td>
                      <td><span className="chip sm">Folder</span></td>
                      <td className="muted">Manual</td>
                      <td className="muted">{folder.parent?.name || "Root"}</td>
                      <td className="muted">-</td>
                      <td className="muted">{formatDate(folder.updatedAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        <button type="button" className="btn ghost sm" onClick={() => setFolderId(folder.id)}>Open</button>
                      </td>
                    </tr>
                  ))}
                  {documents.map((doc, i) => (
                    <tr key={doc.id} className={cn(selected.has(doc.id) && "sel")} style={{ "--i": visibleFolders.length + i } as CSSProperties}>
                      {canDelete && <td><Checkbox aria-label={`Select ${doc.name}`} checked={selected.has(doc.id)} onCheckedChange={(checked) => { const next = new Set(selected); if (checked) next.add(doc.id); else next.delete(doc.id); setSelected(next); }} /></td>}
                      <td>
                        <button type="button" className="person" style={{ maxWidth: 440, textAlign: "left" }} onClick={() => setPreviewDoc(doc)}>
                          <span className="ct-kpi-ic" style={{ width: 38, height: 38, borderRadius: 12, "--kc": toneFor(doc) } as CSSProperties}><Icon name={glyphFor(doc)} size={17} /></span>
                          <span style={{ minWidth: 0 }}><strong>{doc.name}</strong><small>{doc.mimeType}</small></span>
                        </button>
                      </td>
                      <td><span className="chip sm">{doc.category?.name || "Other"}</span></td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {doc.linkedEntityType ? <span className="chip sm accent">{doc.linkedEntityType}</span> : <span className="chip sm">Manual</span>}
                          {doc.isShared ? <span className="chip sm green"><Icon name="globe" size={11} />Shared</span> : null}
                          {doc.requiresSignature ? <span className="chip sm amber">Signature</span> : null}
                        </div>
                      </td>
                      <td className="muted">{doc.folder?.name || "Root"}</td>
                      <td className="muted">{formatFileSize(doc.size)}</td>
                      <td className="muted">{formatDate(doc.updatedAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        <DocumentActions doc={doc} onPreview={setPreviewDoc} onEdit={startEdit} onDownload={openDownload} onShare={requestShareChange} onDelete={(id) => setDeleteId(id)} onStar={(item) => starMutation.mutate(item)} onLink={openLinkDialog} canUpdate={canUpdate} canDelete={canDelete} canDownload={canDownload} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="co-grid">
              {visibleFolders.map((folder, i) => (
                <button type="button" key={`folder-${folder.id}`} className="card co-card" style={{ "--i": i, "--lc": "var(--accent)" } as CSSProperties} onClick={() => setFolderId(folder.id)}>
                  <span className="co-band" aria-hidden="true" />
                  <div className="co-top">
                    <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)" } as CSSProperties}><Icon name="layers" size={20} /></span>
                    <div className="co-name"><h4>{folder.name}</h4><small>{folder.filesCount || 0} files · {folder.childrenCount || 0} folders</small></div>
                  </div>
                  <div className="co-foot"><span className="chip sm">Folder</span><span className="co-go">Open <Icon name="arrowRight" size={14} /></span></div>
                </button>
              ))}
              {documents.map((doc, i) => (
                <div key={doc.id} className="card co-card" style={{ "--i": visibleFolders.length + i, "--lc": toneFor(doc) } as CSSProperties}>
                  <span className="co-band" aria-hidden="true" />
                  <div className="co-top">
                    <button type="button" className="ct-kpi-ic" style={{ "--kc": toneFor(doc) } as CSSProperties} onClick={() => setPreviewDoc(doc)} aria-label={`Preview ${doc.name}`}><Icon name={glyphFor(doc)} size={20} /></button>
                    <button type="button" className="co-name" style={{ textAlign: "left" }} onClick={() => setPreviewDoc(doc)}>
                      <h4>{doc.name}</h4>
                      <small>{formatFileSize(doc.size)} · {formatDate(doc.updatedAt)}</small>
                    </button>
                    <DocumentActions doc={doc} onPreview={setPreviewDoc} onEdit={startEdit} onDownload={openDownload} onShare={requestShareChange} onDelete={(id) => setDeleteId(id)} onStar={(item) => starMutation.mutate(item)} onLink={openLinkDialog} canUpdate={canUpdate} canDelete={canDelete} canDownload={canDownload} />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <span className="chip sm">{doc.category?.name || "Other"}</span>
                    {doc.linkedEntityType ? <span className="chip sm accent">Generated / {doc.linkedEntityType}</span> : null}
                    {doc.isShared ? <span className="chip sm green"><Icon name="globe" size={11} />Shared</span> : null}
                    {doc.isStarred ? <span className="chip sm amber"><Icon name="star" size={11} />Starred</span> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </TplPage>

      {canCreate && <Dialog open={uploadOpen} onOpenChange={(open) => { if (open) setUploadOpen(true); else closeUploadDialog(); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Upload Document</DialogTitle><DialogDescription>Upload into the existing CRM file storage and add business metadata.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            {uploadForm.linkedEntityType && uploadForm.linkedEntityId ? <p className="rounded-md border border-info/30 bg-info/10 px-3 py-2 text-sm text-info">Link to {uploadForm.linkedEntityType}: {uploadForm.linkedEntityId}</p> : null}
            <div>
            <Label htmlFor="document-upload-file">File</Label>
            <Input
              id="document-upload-file"
              type="file"
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                setUploadFileValue(file);
                setUploadForm((prev) => ({ ...prev, documentType: detectDocumentType(file) }));
              }}
            />
            </div>
            {uploadFileValue ? (
              <div className="rounded-md border border-info/10 bg-brand-hover px-3 py-2 text-sm text-brand-active">
                Detected as <span className="font-semibold">{detectDocumentType(uploadFileValue)}</span> from {uploadFileValue.type || uploadFileValue.name.split(".").pop()?.toUpperCase() || "file"}.
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="document-upload-category">Category</Label><Select value={uploadForm.categoryId || "none"} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, categoryId: value === "none" ? "" : value }))}><SelectTrigger id="document-upload-category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No category</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label htmlFor="document-upload-type">Type</Label><Select value={uploadForm.documentType} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, documentType: value }))}><SelectTrigger id="document-upload-type"><SelectValue /></SelectTrigger><SelectContent>{documentTypeOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
              <div className="sm:col-span-2"><Label htmlFor="document-upload-folder">Folder</Label><Select value={uploadForm.folderId || "root"} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, folderId: value === "root" ? "" : value }))}><SelectTrigger id="document-upload-folder"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="root">Root</SelectItem>{folders.map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label htmlFor="document-upload-expires">Expires At</Label><Input id="document-upload-expires" type="date" value={uploadForm.expiresAt} onChange={(event) => setUploadForm((prev) => ({ ...prev, expiresAt: event.target.value }))} /></div>
              <div className="flex flex-col justify-end gap-2 rounded-md border p-3 text-sm">
                <label className="flex items-center gap-2"><Checkbox checked={uploadForm.visibleToClient} onCheckedChange={(checked) => setUploadForm((prev) => ({ ...prev, visibleToClient: Boolean(checked) }))} />Visible to client</label>
                <label className="flex items-center gap-2"><Checkbox checked={uploadForm.requiresSignature} onCheckedChange={(checked) => setUploadForm((prev) => ({ ...prev, requiresSignature: Boolean(checked) }))} />Requires signature</label>
              </div>
            </div>
            <div><Label htmlFor="document-upload-description">Description</Label><Textarea id="document-upload-description" value={uploadForm.description} onChange={(event) => setUploadForm((prev) => ({ ...prev, description: event.target.value }))} placeholder="Add context for the sales or operations team..." /></div>
            {uploadMutation.isPending && uploadProgress ? <div className="h-2 overflow-hidden rounded bg-sunken" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress}><div className="h-full bg-primary" style={{ width: `${uploadProgress}%` }} /></div> : null}
          </div>
          <DialogFooter><Button variant="outline" onClick={closeUploadDialog}>{uploadMutation.isPending ? "Cancel upload" : "Cancel"}</Button><Button disabled={!uploadFileValue || uploadMutation.isPending} onClick={() => uploadMutation.mutate()} className="bg-primary text-primary-foreground hover:bg-brand-active">{uploadMutation.isPending ? "Uploading..." : "Upload"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {canCreate && <Dialog open={folderOpen} onOpenChange={setFolderOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Folder</DialogTitle>
            <DialogDescription>Organize documents using the existing CRM folder system.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="document-folder-name">Folder Name</Label>
              <Input id="document-folder-name" value={folderForm.name} onChange={(event) => setFolderForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Contracts, Onboarding, Reports..." />
            </div>
            <div>
              <Label htmlFor="document-folder-parent">Parent Folder</Label>
              <Select value={folderForm.parentId || "root"} onValueChange={(value) => setFolderForm((prev) => ({ ...prev, parentId: value === "root" ? "" : value }))}>
                <SelectTrigger id="document-folder-parent"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="root">Root</SelectItem>{folders.map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderOpen(false)}>Cancel</Button>
            <Button disabled={!folderForm.name.trim() || createFolderMutation.isPending} onClick={() => createFolderMutation.mutate()} className="bg-primary text-primary-foreground hover:bg-brand-active">Create Folder</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}

      <Dialog open={Boolean(previewDoc)} onOpenChange={(open) => {
        if (open) return;
        setPreviewDoc(null);
        if (searchParams.has("documentId")) {
          const next = new URLSearchParams(searchParams);
          next.delete("documentId");
          setSearchParams(next, { replace: true });
        }
      }}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader><DialogTitle>{previewDoc?.name}</DialogTitle><DialogDescription>{previewDoc?.category?.name || "Document"} · {previewDoc ? formatFileSize(previewDoc.size) : ""}{previewDoc?.expiresAt ? ` · Expires ${formatDate(previewDoc.expiresAt)}` : ""}</DialogDescription></DialogHeader>
          {previewLoading ? <div className="flex h-[70vh] items-center justify-center text-sm text-muted-foreground">Loading preview...</div> : null}
          {previewError ? <div className="flex h-[70vh] items-center justify-center px-8 text-center text-sm text-muted-foreground">{previewError}</div> : null}
          {previewDoc && preview && !previewLoading && !previewError ? preview.kind === "image"
            ? <img alt={previewDoc.name} src={preview.url} className="h-[70vh] w-full rounded-md border bg-card object-contain" />
            : (
              // Chrome refuses to run its PDF viewer inside a fully sandboxed iframe, so PDFs use <object>.
              // The blob is typed application/pdf and its %PDF- signature was checked before this renders.
              <object aria-label={previewDoc.name} data={preview.url} type="application/pdf" className="h-[70vh] w-full rounded-md border bg-card">
                <div className="flex h-full items-center justify-center px-8 text-center text-sm text-muted-foreground">This browser cannot show PDFs inline. Download the file to open it.</div>
              </object>
            )
            : null}
          {canDownload && <DialogFooter><Button variant="outline" onClick={() => previewDoc && openDownload(previewDoc)}><Download size={16} className="mr-2" />Download</Button></DialogFooter>}
        </DialogContent>
      </Dialog>

      {canUpdate && <Dialog open={Boolean(editDoc)} onOpenChange={(open) => !open && setEditDoc(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Edit Metadata</DialogTitle><DialogDescription>Update the document name, category, and business settings.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div><Label htmlFor="document-edit-name">Name</Label><Input id="document-edit-name" value={editForm.name} onChange={(event) => setEditForm((prev) => ({ ...prev, name: event.target.value }))} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label htmlFor="document-edit-category">Category</Label><Select value={editForm.categoryId || "none"} onValueChange={(value) => setEditForm((prev) => ({ ...prev, categoryId: value === "none" ? "" : value }))}><SelectTrigger id="document-edit-category"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No category</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label htmlFor="document-edit-type">Type</Label><Select value={editForm.documentType} onValueChange={(value) => setEditForm((prev) => ({ ...prev, documentType: value }))}><SelectTrigger id="document-edit-type"><SelectValue /></SelectTrigger><SelectContent>{documentTypeOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
              <div><Label htmlFor="document-edit-version">Version</Label><Input id="document-edit-version" type="number" min={1} value={editForm.version} onChange={(event) => setEditForm((prev) => ({ ...prev, version: Number(event.target.value || 1) }))} /></div>
              <div><Label htmlFor="document-edit-expires">Expires At</Label><Input id="document-edit-expires" type="date" value={editForm.expiresAt} onChange={(event) => setEditForm((prev) => ({ ...prev, expiresAt: event.target.value }))} /></div>
            </div>
            <div><Label htmlFor="document-edit-description">Description</Label><Textarea id="document-edit-description" value={editForm.description} onChange={(event) => setEditForm((prev) => ({ ...prev, description: event.target.value }))} /></div>
            <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><Checkbox checked={editForm.visibleToClient} onCheckedChange={(checked) => setEditForm((prev) => ({ ...prev, visibleToClient: Boolean(checked) }))} />Visible to client</label><label className="flex items-center gap-2"><Checkbox checked={editForm.requiresSignature} onCheckedChange={(checked) => setEditForm((prev) => ({ ...prev, requiresSignature: Boolean(checked) }))} />Requires signature</label></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setEditDoc(null)}>Cancel</Button><Button disabled={!editForm.name.trim() || updateMutation.isPending} onClick={() => editDoc && updateMutation.mutate({ id: editDoc.id, data: editForm })} className="bg-primary text-primary-foreground hover:bg-brand-active">Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {canUpdate && <Dialog open={Boolean(linkDoc)} onOpenChange={(open) => !open && setLinkDoc(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Link Document</DialogTitle><DialogDescription>Attach this file to a CRM record. Search by name, or paste the record ID.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div><Label htmlFor="document-link-type">Record type</Label><Select value={linkForm.linkedEntityType} onValueChange={(value) => { setLinkForm({ linkedEntityType: value, linkedEntityId: "" }); setLinkedRecordLabel(""); }}><SelectTrigger id="document-link-type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Client">Account / Company</SelectItem><SelectItem value="Contact">Contact</SelectItem><SelectItem value="Lead">Lead</SelectItem><SelectItem value="Deal">Deal</SelectItem><SelectItem value="Proposal">Proposal</SelectItem><SelectItem value="Quote">Quote</SelectItem><SelectItem value="Contract">Contract</SelectItem><SelectItem value="Invoice">Invoice</SelectItem><SelectItem value="Payment">Payment</SelectItem><SelectItem value="Expense">Expense</SelectItem><SelectItem value="BookkeepingTransaction">Bookkeeping Transaction</SelectItem></SelectContent></Select></div>
            {SEARCHABLE_LINK_TYPES.has(linkForm.linkedEntityType) ? (
              <div>
                <Label htmlFor="document-link-search">Find record</Label>
                <LinkRecordSearch type={linkForm.linkedEntityType} selectedId={linkForm.linkedEntityId} onSelect={(option) => { setLinkForm((prev) => ({ ...prev, linkedEntityId: option.id })); setLinkedRecordLabel(option.label); }} />
              </div>
            ) : null}
            <div>
              <Label htmlFor="document-link-id">Record ID</Label>
              <Input id="document-link-id" value={linkForm.linkedEntityId} onChange={(event) => { setLinkForm((prev) => ({ ...prev, linkedEntityId: event.target.value })); setLinkedRecordLabel(""); }} placeholder="Paste record ID" />
              {linkedRecordLabel ? <p className="mt-1 text-xs text-muted-foreground">Selected: {linkedRecordLabel}</p> : null}
            </div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setLinkDoc(null)}>Cancel</Button><Button disabled={!linkForm.linkedEntityId.trim() || linkMutation.isPending} onClick={() => linkDoc && linkMutation.mutate({ id: linkDoc.id, ...linkForm })} className="bg-primary text-primary-foreground hover:bg-brand-active">Link</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {canUpdate && <AlertDialog open={Boolean(revokeDoc)} onOpenChange={(open) => !open && setRevokeDoc(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke share link?</AlertDialogTitle>
            <AlertDialogDescription>Anyone using the public link to "{revokeDoc?.name}" will lose access straight away. You can create a new link later, but the old one will not work again.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive" disabled={shareMutation.isPending} onClick={() => { if (revokeDoc) shareMutation.mutate(revokeDoc); setRevokeDoc(null); }}>Revoke link</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}

      {canDelete && <AlertDialog open={Boolean(deleteId)} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete document?</AlertDialogTitle><AlertDialogDescription>This moves the underlying file to trash.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive hover:bg-destructive" onClick={() => deleteId && deleteMutation.mutate(deleteId)}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}

      {canDelete && <AlertDialog open={bulkDeleteOpen} onOpenChange={(open) => !open && setBulkDeleteOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete {selected.size} document{selected.size === 1 ? "" : "s"}?</AlertDialogTitle><AlertDialogDescription>This moves the selected files to trash.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive hover:bg-destructive" disabled={bulkDeleteMutation.isPending} onClick={() => bulkDeleteMutation.mutate(Array.from(selected))}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </>
  );
}

function DocumentActions({ doc, onPreview, onEdit, onDownload, onShare, onDelete, onStar, onLink, canUpdate, canDelete, canDownload }: {
  doc: BusinessDocument;
  onPreview: (doc: BusinessDocument) => void;
  onEdit: (doc: BusinessDocument) => void;
  onDownload: (doc: BusinessDocument) => void;
  onShare: (doc: BusinessDocument) => void;
  onDelete: (id: string) => void;
  onStar: (doc: BusinessDocument) => void;
  onLink: (doc: BusinessDocument) => void;
  canUpdate: boolean;
  canDelete: boolean;
  canDownload: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" className="btn ghost sm" aria-label={`Actions for ${doc.name}`}><MoreVertical size={16} /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onClick={() => onPreview(doc)}><Eye size={14} className="mr-2" />Preview</DropdownMenuItem>
        {canDownload && <DropdownMenuItem onClick={() => onDownload(doc)}><Download size={14} className="mr-2" />Download</DropdownMenuItem>}
        {canUpdate && <DropdownMenuItem onClick={() => onEdit(doc)}><Pencil size={14} className="mr-2" />Edit metadata</DropdownMenuItem>}
        {canUpdate && <DropdownMenuItem onClick={() => onStar(doc)}>{doc.isStarred ? <StarOff size={14} className="mr-2" /> : <Star size={14} className="mr-2" />}{doc.isStarred ? "Unstar" : "Star"}</DropdownMenuItem>}
        {canUpdate && <DropdownMenuItem onClick={() => onShare(doc)}><Share2 size={14} className="mr-2" />{doc.isShared ? "Revoke share" : "Create share link"}</DropdownMenuItem>}
        {canUpdate && <DropdownMenuItem onClick={() => onLink(doc)}><Link2 size={14} className="mr-2" />Link to record</DropdownMenuItem>}
        {canDelete && <DropdownMenuSeparator />}
        {canDelete && <DropdownMenuItem className="text-destructive" onClick={() => onDelete(doc.id)}><Trash2 size={14} className="mr-2" />Delete</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
