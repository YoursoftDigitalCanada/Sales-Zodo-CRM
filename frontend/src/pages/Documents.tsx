import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  Copy, Download, Eye, File, FileArchive, FileImage, FileSpreadsheet, FileText, FileVideo,
  FolderOpen, Globe, Grid2X2, Link2, List, MoreVertical, Pencil, RefreshCw, Search,
  Share2, Star, StarOff, Trash2, Upload, X, FolderPlus,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/use-toast";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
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
  getDocuments,
  revokeDocumentShare,
  shareDocument,
  updateDocument,
  uploadDocument,
  type BusinessDocument,
  type DocumentPreview,
} from "@/features/documents";

const typeIcons: Record<string, LucideIcon> = {
  pdf: FileText,
  proposal_pdf: FileText,
  accepted_proposal_pdf: FileText,
  contract_pdf: FileText,
  signed_contract_pdf: FileText,
  invoice_pdf: FileText,
  payment_receipt: FileText,
  expense_receipt: FileText,
  general_attachment: File,
  document: FileText,
  spreadsheet: FileSpreadsheet,
  image: FileImage,
  video: FileVideo,
  archive: FileArchive,
  other: File,
};

const typeStyles: Record<string, string> = {
  pdf: "bg-destructive text-destructive",
  proposal_pdf: "bg-primary text-primary",
  accepted_proposal_pdf: "bg-primary text-primary",
  contract_pdf: "bg-info text-info",
  signed_contract_pdf: "bg-info text-info",
  invoice_pdf: "bg-success text-success",
  payment_receipt: "bg-success text-success",
  expense_receipt: "bg-success text-success",
  general_attachment: "bg-sunken text-body-text",
  document: "bg-info text-info",
  spreadsheet: "bg-success text-success",
  image: "bg-primary text-primary",
  video: "bg-warning text-warning",
  archive: "bg-warning text-warning",
  other: "bg-sunken text-body-text",
};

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
  const [uploadFileValue, setUploadFileValue] = useState<File | null>(null);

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

  const stats = useMemo(() => ({
    count: documents.length,
    size: documents.reduce((sum, doc) => sum + (doc.size || 0), 0),
    shared: documents.filter((doc) => doc.isShared).length,
    starred: documents.filter((doc) => doc.isStarred).length,
  }), [documents]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["documents"] });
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
      return uploadDocument(uploadFileValue, { ...uploadForm, ...fileRelation }, setUploadProgress);
    },
    onSuccess: () => {
      toast({ title: "Document uploaded" });
      setUploadOpen(false);
      setUploadFileValue(null);
      setUploadProgress(0);
      setUploadForm({ description: "", categoryId: "", documentType: "document", folderId: "", visibleToClient: false, requiresSignature: false, expiresAt: "", linkedEntityType: "", linkedEntityId: "" });
      invalidate();
    },
    onError: (error: any) => toast({ title: "Upload failed", description: error?.message || "Try again.", variant: "destructive" }),
  });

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
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocument,
    onSuccess: (_result, id) => {
      toast({ title: "Document moved to trash" });
      setCreatedShare((current) => current?.documentId === id ? null : current);
      setDeleteId(null);
      setSelected(new Set());
      invalidate();
    },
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

  const IconFor = (doc: BusinessDocument) => typeIcons[doc.type] || typeIcons.other;
  const styleFor = (doc: BusinessDocument) => typeStyles[doc.type] || typeStyles.other;

  // Top header "Upload Document" dispatches this event; the in-page buttons
  // stay as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:documents-create", () => {
    if (canCreate) openUploadDialog();
  });

  return (
    <div className="page-shell">
      <div className="space-y-6">
        <header className="crm-page-header flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <CrmPageHeaderMeta page="/documents" />
            {linkedFilterLabel ? (
              <div className="mt-2 inline-flex items-center gap-2 rounded-md border border-info bg-info px-2.5 py-1 text-xs font-medium text-info">
                Filtered to {linkedFilterLabel}
                <button className="text-info underline-offset-2 hover:underline" onClick={() => setSearchParams({})}>Clear</button>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => invalidate()}><RefreshCw size={16} className="mr-2" />Refresh</Button>
            {canCreate && <Button variant="outline" onClick={openFolderDialog}><FolderPlus size={16} className="mr-2" />New Folder</Button>}
            {canCreate && <Button className="bg-primary text-primary-foreground hover:bg-brand-active md:hidden" onClick={openUploadDialog}><Upload size={16} className="mr-2" />Upload Document</Button>}
          </div>
        </header>

        {createdShare ? (
          <section role="status" className="flex flex-col gap-3 border-l-4 border-info bg-info px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 sm:w-52">
              <p className="text-sm font-semibold text-foreground">Share link created</p>
              <p className="text-xs text-muted-foreground">Copy it now; it cannot be retrieved later.</p>
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Input aria-label="New share URL" readOnly value={createdShare.url} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 bg-card" />
              <Button variant="outline" onClick={() => void copyCreatedShare()}><Copy size={16} className="mr-2" />Copy</Button>
              <Button variant="ghost" size="icon" aria-label="Dismiss share link" title="Dismiss share link" onClick={() => setCreatedShare(null)}><X size={16} /></Button>
            </div>
          </section>
        ) : null}

        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[
            { label: "Documents", value: documentsQuery.isError ? "-" : stats.count, Icon: FileText, color: "bg-primary/10 text-primary" },
            { label: "Storage", value: documentsQuery.isError ? "-" : formatFileSize(stats.size), Icon: FolderOpen, color: "bg-info/10 text-info" },
            { label: "Shared", value: documentsQuery.isError ? "-" : stats.shared, Icon: Share2, color: "bg-success/10 text-success" },
            { label: "Starred", value: documentsQuery.isError ? "-" : stats.starred, Icon: Star, color: "bg-warning/10 text-warning" },
          ].map(({ label, value, Icon, color }) => (
            <div key={label} className="rounded-card border border-border bg-card p-4">
              <div className="flex items-center justify-between">
                <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold text-foreground">{String(value)}</p></div>
                <div className={cn("flex h-10 w-10 items-center justify-center rounded-md", color)}><Icon size={18} /></div>
              </div>
            </div>
          ))}
        </section>

        <section className="rounded-card border border-border bg-card p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:min-w-[240px] sm:flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search documents..." className="pl-10" />
              {search ? <button className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setSearch("")}><X size={14} /></button> : null}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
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
            <div className="col-span-2 ml-auto flex justify-end overflow-hidden rounded-md border sm:col-span-1">
              <button className={cn("p-2", viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground")} onClick={() => setViewMode("list")}><List size={16} /></button>
              <button className={cn("p-2", viewMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground")} onClick={() => setViewMode("grid")}><Grid2X2 size={16} /></button>
            </div>
            </div>
          </div>
          {canDelete && selected.size ? (
            <div className="mt-3 flex items-center gap-3 border-t pt-3 text-sm text-muted-foreground">
              <span>{selected.size} selected</span>
              <Button size="sm" variant="outline" onClick={() => selected.forEach((id) => deleteMutation.mutate(id))}><Trash2 size={14} className="mr-2" />Delete selected</Button>
              <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          ) : null}
        </section>

        {currentFolder ? (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-info/10 bg-brand-hover px-4 py-3">
            <div className="flex items-center gap-3 text-brand-active">
              <FolderOpen size={18} />
              <div>
                <p className="text-sm font-semibold">{currentFolder.name}</p>
                <p className="text-xs">Showing documents and subfolders inside this folder.</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => setFolderId(currentFolder.parentId || "root")}>Back to parent</Button>
          </section>
        ) : null}

        {documentsQuery.isLoading || foldersQuery.isLoading ? (
          <div className="rounded-md border bg-card p-12 text-center text-muted-foreground">Loading documents...</div>
        ) : documentsQuery.isError || foldersQuery.isError ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive p-8 text-center text-destructive">
            <p className="font-semibold">Documents unavailable</p>
            <p className="mt-1 text-sm">The document list could not be loaded. Your files have not been changed.</p>
            <Button variant="outline" className="mt-4" onClick={() => { void documentsQuery.refetch(); void foldersQuery.refetch(); }}>Retry</Button>
          </div>
        ) : !hasItems ? (
          <div className="rounded-md border border-dashed bg-card p-12 text-center">
            <FolderOpen size={42} className="mx-auto text-muted-foreground" />
            <h2 className="mt-4 text-lg font-semibold text-foreground">{currentFolder ? "This folder is empty" : "No documents found"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{currentFolder ? "Upload a document here or create a subfolder." : "Upload a contract, proposal, invoice, report, or client file."}</p>
            {canCreate && <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={openFolderDialog}><FolderPlus size={16} className="mr-2" />Create Folder</Button>
              <Button className="bg-primary text-primary-foreground hover:bg-brand-active md:hidden" onClick={openUploadDialog}><Upload size={16} className="mr-2" />Upload Document</Button>
            </div>}
          </div>
        ) : viewMode === "list" ? (
          <div className="overflow-x-auto rounded-card border border-border bg-card">
            <table className="w-full min-w-[840px]">
              <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  {canDelete && <th className="w-10 px-4 py-3"><Checkbox checked={selected.size === documents.length} onCheckedChange={(checked) => setSelected(checked ? new Set(documents.map((doc) => doc.id)) : new Set())} /></th>}
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Automation</th>
                  <th className="px-4 py-3">Folder</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleFolders.map((folder) => (
                  <tr key={`folder-${folder.id}`} className="border-t hover:bg-background">
                    {canDelete && <td className="px-4 py-3" />}
                    <td className="px-4 py-3">
                      <button className="flex max-w-[440px] items-center gap-3 text-left" onClick={() => setFolderId(folder.id)}>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-hover text-primary"><FolderOpen size={18} /></span>
                        <span className="min-w-0"><span className="block truncate font-medium text-foreground">{folder.name}</span><span className="text-xs text-muted-foreground">{folder.filesCount || 0} files · {folder.childrenCount || 0} folders</span></span>
                      </button>
                    </td>
                    <td className="px-4 py-3"><Badge variant="secondary">Folder</Badge></td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">Manual</td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">{folder.parent?.name || "Root"}</td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">-</td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">{formatDate(folder.updatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button variant="ghost" size="sm" onClick={() => setFolderId(folder.id)}>Open</Button>
                    </td>
                  </tr>
                ))}
                {documents.map((doc) => {
                  const Icon = IconFor(doc);
                  return (
                    <tr key={doc.id} className="border-t hover:bg-background">
                      {canDelete && <td className="px-4 py-3"><Checkbox checked={selected.has(doc.id)} onCheckedChange={(checked) => { const next = new Set(selected); if (checked) next.add(doc.id); else next.delete(doc.id); setSelected(next); }} /></td>}
                      <td className="px-4 py-3">
                        <button className="flex max-w-[440px] items-center gap-3 text-left" onClick={() => setPreviewDoc(doc)}>
                          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-md", styleFor(doc))}><Icon size={18} /></span>
                          <span className="min-w-0"><span className="block truncate font-medium text-foreground">{doc.name}</span><span className="text-xs text-muted-foreground">{doc.mimeType}</span></span>
                        </button>
                      </td>
                      <td className="px-4 py-3"><Badge variant="secondary">{doc.category?.name || "Other"}</Badge></td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {doc.linkedEntityType ? <Badge variant="outline">{doc.linkedEntityType}</Badge> : <Badge variant="secondary">Manual</Badge>}
                          {doc.isShared ? <Badge variant="outline" className="gap-1"><Globe size={11} />Shared</Badge> : null}
                          {doc.requiresSignature ? <Badge variant="outline">Signature</Badge> : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{doc.folder?.name || "Root"}</td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{formatFileSize(doc.size)}</td>
                      <td className="px-4 py-3 text-sm text-muted-foreground">{formatDate(doc.updatedAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <DocumentActions doc={doc} onPreview={setPreviewDoc} onEdit={startEdit} onDownload={openDownload} onShare={(item) => shareMutation.mutate(item)} onDelete={(id) => setDeleteId(id)} onStar={(item) => updateMutation.mutate({ id: item.id, data: { isStarred: !item.isStarred } })} onLink={setLinkDoc} canUpdate={canUpdate} canDelete={canDelete} canDownload={canDownload} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleFolders.map((folder) => (
              <button key={`folder-${folder.id}`} className="rounded-card border border-border bg-card p-4 text-left transition hover:border-primary/40 hover:shadow-md" onClick={() => setFolderId(folder.id)}>
                <div className="flex h-12 w-12 items-center justify-center rounded-md bg-brand-hover text-primary"><FolderOpen size={22} /></div>
                <p className="mt-4 truncate font-medium text-foreground">{folder.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">{folder.filesCount || 0} files · {folder.childrenCount || 0} folders</p>
                <div className="mt-3"><Badge variant="secondary">Folder</Badge></div>
              </button>
            ))}
            {documents.map((doc) => {
              const Icon = IconFor(doc);
              return (
                <div key={doc.id} className="rounded-card border border-border bg-card p-4 transition hover:border-primary/40 hover:shadow-md">
                  <div className="flex items-start justify-between">
                    <button className={cn("flex h-12 w-12 items-center justify-center rounded-md", styleFor(doc))} onClick={() => setPreviewDoc(doc)}><Icon size={22} /></button>
                    <DocumentActions doc={doc} onPreview={setPreviewDoc} onEdit={startEdit} onDownload={openDownload} onShare={(item) => shareMutation.mutate(item)} onDelete={(id) => setDeleteId(id)} onStar={(item) => updateMutation.mutate({ id: item.id, data: { isStarred: !item.isStarred } })} onLink={setLinkDoc} canUpdate={canUpdate} canDelete={canDelete} canDownload={canDownload} />
                  </div>
                  <button className="mt-4 block w-full text-left" onClick={() => setPreviewDoc(doc)}>
                    <p className="truncate font-medium text-foreground">{doc.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatFileSize(doc.size)} · {formatDate(doc.updatedAt)}</p>
                  </button>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge variant="secondary">{doc.category?.name || "Other"}</Badge>
                    {doc.linkedEntityType ? <Badge variant="outline">Generated / {doc.linkedEntityType}</Badge> : null}
                    {doc.isShared ? <Badge variant="outline" className="gap-1"><Globe size={11} />Shared</Badge> : null}
                    {doc.isStarred ? <Badge variant="outline" className="gap-1"><Star size={11} />Starred</Badge> : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {canCreate && <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Upload Document</DialogTitle><DialogDescription>Upload into the existing CRM file storage and add business metadata.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            {uploadForm.linkedEntityType && uploadForm.linkedEntityId ? <p className="rounded-md border border-info bg-info px-3 py-2 text-sm text-info">Link to {uploadForm.linkedEntityType}: {uploadForm.linkedEntityId}</p> : null}
            <Input
              type="file"
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                setUploadFileValue(file);
                setUploadForm((prev) => ({ ...prev, documentType: detectDocumentType(file) }));
              }}
            />
            {uploadFileValue ? (
              <div className="rounded-md border border-info/10 bg-brand-hover px-3 py-2 text-sm text-brand-active">
                Detected as <span className="font-semibold">{detectDocumentType(uploadFileValue)}</span> from {uploadFileValue.type || uploadFileValue.name.split(".").pop()?.toUpperCase() || "file"}.
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Category</Label><Select value={uploadForm.categoryId || "none"} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, categoryId: value === "none" ? "" : value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No category</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Type</Label><Select value={uploadForm.documentType} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, documentType: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{documentTypeOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
              <div className="sm:col-span-2"><Label>Folder</Label><Select value={uploadForm.folderId || "root"} onValueChange={(value) => setUploadForm((prev) => ({ ...prev, folderId: value === "root" ? "" : value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="root">Root</SelectItem>{folders.map((folder) => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Expires At</Label><Input type="date" value={uploadForm.expiresAt} onChange={(event) => setUploadForm((prev) => ({ ...prev, expiresAt: event.target.value }))} /></div>
              <div className="flex flex-col justify-end gap-2 rounded-md border p-3 text-sm">
                <label className="flex items-center gap-2"><Checkbox checked={uploadForm.visibleToClient} onCheckedChange={(checked) => setUploadForm((prev) => ({ ...prev, visibleToClient: Boolean(checked) }))} />Visible to client</label>
                <label className="flex items-center gap-2"><Checkbox checked={uploadForm.requiresSignature} onCheckedChange={(checked) => setUploadForm((prev) => ({ ...prev, requiresSignature: Boolean(checked) }))} />Requires signature</label>
              </div>
            </div>
            <div><Label>Description</Label><Textarea value={uploadForm.description} onChange={(event) => setUploadForm((prev) => ({ ...prev, description: event.target.value }))} placeholder="Add context for the sales or operations team..." /></div>
            {uploadProgress ? <div className="h-2 overflow-hidden rounded bg-sunken"><div className="h-full bg-primary" style={{ width: `${uploadProgress}%` }} /></div> : null}
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setUploadOpen(false)}>Cancel</Button><Button disabled={!uploadFileValue || uploadMutation.isPending} onClick={() => uploadMutation.mutate()} className="bg-primary text-primary-foreground hover:bg-brand-active">Upload</Button></DialogFooter>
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
              <Label>Folder Name</Label>
              <Input value={folderForm.name} onChange={(event) => setFolderForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Contracts, Onboarding, Reports..." />
            </div>
            <div>
              <Label>Parent Folder</Label>
              <Select value={folderForm.parentId || "root"} onValueChange={(value) => setFolderForm((prev) => ({ ...prev, parentId: value === "root" ? "" : value }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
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
            : <iframe title={previewDoc.name} src={preview.url} sandbox="" className="h-[70vh] w-full rounded-md border bg-card" />
            : null}
          {canDownload && <DialogFooter><Button variant="outline" onClick={() => previewDoc && openDownload(previewDoc)}><Download size={16} className="mr-2" />Download</Button></DialogFooter>}
        </DialogContent>
      </Dialog>

      {canUpdate && <Dialog open={Boolean(editDoc)} onOpenChange={(open) => !open && setEditDoc(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Edit Metadata</DialogTitle><DialogDescription>Update the document name, category, and business settings.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div><Label>Name</Label><Input value={editForm.name} onChange={(event) => setEditForm((prev) => ({ ...prev, name: event.target.value }))} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Category</Label><Select value={editForm.categoryId || "none"} onValueChange={(value) => setEditForm((prev) => ({ ...prev, categoryId: value === "none" ? "" : value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No category</SelectItem>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Type</Label><Select value={editForm.documentType} onValueChange={(value) => setEditForm((prev) => ({ ...prev, documentType: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{documentTypeOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Version</Label><Input type="number" min={1} value={editForm.version} onChange={(event) => setEditForm((prev) => ({ ...prev, version: Number(event.target.value || 1) }))} /></div>
              <div><Label>Expires At</Label><Input type="date" value={editForm.expiresAt} onChange={(event) => setEditForm((prev) => ({ ...prev, expiresAt: event.target.value }))} /></div>
            </div>
            <div><Label>Description</Label><Textarea value={editForm.description} onChange={(event) => setEditForm((prev) => ({ ...prev, description: event.target.value }))} /></div>
            <div className="flex flex-wrap gap-4 text-sm"><label className="flex items-center gap-2"><Checkbox checked={editForm.visibleToClient} onCheckedChange={(checked) => setEditForm((prev) => ({ ...prev, visibleToClient: Boolean(checked) }))} />Visible to client</label><label className="flex items-center gap-2"><Checkbox checked={editForm.requiresSignature} onCheckedChange={(checked) => setEditForm((prev) => ({ ...prev, requiresSignature: Boolean(checked) }))} />Requires signature</label></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setEditDoc(null)}>Cancel</Button><Button onClick={() => editDoc && updateMutation.mutate({ id: editDoc.id, data: editForm })} className="bg-primary text-primary-foreground hover:bg-brand-active">Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {canUpdate && <Dialog open={Boolean(linkDoc)} onOpenChange={(open) => !open && setLinkDoc(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Link Document</DialogTitle><DialogDescription>Attach this file to a CRM record by type and ID.</DialogDescription></DialogHeader>
          <div className="space-y-4">
            <div><Label>Entity Type</Label><Select value={linkForm.linkedEntityType} onValueChange={(value) => setLinkForm((prev) => ({ ...prev, linkedEntityType: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Client">Account / Company</SelectItem><SelectItem value="Contact">Contact</SelectItem><SelectItem value="Lead">Lead</SelectItem><SelectItem value="Deal">Deal</SelectItem><SelectItem value="Proposal">Proposal</SelectItem><SelectItem value="Quote">Quote</SelectItem><SelectItem value="Contract">Contract</SelectItem><SelectItem value="Invoice">Invoice</SelectItem><SelectItem value="Payment">Payment</SelectItem><SelectItem value="Expense">Expense</SelectItem><SelectItem value="BookkeepingTransaction">Bookkeeping Transaction</SelectItem></SelectContent></Select></div>
            <div><Label>Entity ID</Label><Input value={linkForm.linkedEntityId} onChange={(event) => setLinkForm((prev) => ({ ...prev, linkedEntityId: event.target.value }))} placeholder="Paste record ID" /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setLinkDoc(null)}>Cancel</Button><Button disabled={!linkForm.linkedEntityId} onClick={() => linkDoc && updateMutation.mutate({ id: linkDoc.id, data: linkForm })} className="bg-primary text-primary-foreground hover:bg-brand-active">Link</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {canDelete && <AlertDialog open={Boolean(deleteId)} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete document?</AlertDialogTitle><AlertDialogDescription>This moves the underlying file to trash.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive hover:bg-destructive" onClick={() => deleteId && deleteMutation.mutate(deleteId)}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </div>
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
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon"><MoreVertical size={16} /></Button></DropdownMenuTrigger>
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
