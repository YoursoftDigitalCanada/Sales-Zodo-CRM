// src/pages/FileManager.tsx

import React, { useRef, useState, useCallback, useMemo, useEffect } from "react";
import "./file-manager-reference.css";
import { Icon, TplKpis, TplPage } from "@/pages/field/TplPage";
import { useNavigate, useSearchParams } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NotificationBell } from "@/components/NotificationBell";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import {
  Bell,
  Maximize2,
  Star,
  StarOff,
  Search,
  Upload,
  Folder,
  FolderPlus,
  FolderOpen,
  FileText,
  FileImage,
  FileVideo,
  FileAudio,
  FileSpreadsheet,
  FileCode,
  FileArchive,
  File,
  Clock,
  Share2,
  Trash2,
  MoreVertical,
  MoreHorizontal,
  LayoutGrid,
  List,
  HardDrive,
  Download,
  Eye,
  Pencil,
  Copy,
  Link2,
  Users,
  Lock,
  Globe,
  ChevronRight,
  ChevronDown,
  Plus,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Info,
  Filter,
  SortAsc,
  SortDesc,
  Calendar,
  Tag,
  Sparkles,
  Cloud,
  CloudUpload,
  RefreshCw,
  Settings,
  ExternalLink,
  Move,
  FolderInput,
  ArrowLeft,
  ArrowUpRight,
  RotateCcw,
  TrendingUp,
  BarChart3,
  PieChart,
  Zap,
  Shield,
  Activity,
  type LucideIcon,
} from "lucide-react";
import {
  uploadFile as apiUploadFile,
  getFiles,
  getFolders,
  getFolderTree,
  moveFile as apiMoveFile,
  moveFolder as apiMoveFolder,
  getRecentFiles,
  getStarredFiles,
  getTrashedFiles,
  getTrashedFolders,
  getStorageAnalytics,
  toggleFileStar,
  toggleFolderStar,
  deleteFile as apiDeleteFile,
  deleteFolder as apiDeleteFolder,
  downloadFile as apiDownloadFile,
  createFolder as apiCreateFolder,
  renameFile as apiRenameFile,
  renameFolder as apiRenameFolder,
  bulkDeleteFiles,
  restoreFile as apiRestoreFile,
  restoreFolder as apiRestoreFolder,
  permanentDeleteFile as apiPermanentDeleteFile,
  permanentDeleteFolder as apiPermanentDeleteFolder,
  createShareLink as apiCreateShareLink,
  revokeShareLink as apiRevokeShareLink,
  getFileShareUrl,
  getPreviewType,
  getPreviewUrl,
  fetchFileBlob,
  fetchTextContent,
  type FileResponse,
  type FolderResponse,
  type StorageAnalytics as StorageAnalyticsType,
} from "@/features/files/services/files-service";

// ============================================
// TYPES
// ============================================

interface FileItem {
  id: string;
  name: string;
  type: "folder" | "file";
  fileType?: string;
  extension?: string | null;
  mimeType?: string;
  size: number;
  sizeFormatted: string;
  modified: string;
  modifiedDate: Date;
  created: string;
  owner: string;
  shared: boolean;
  starred: boolean;
  tags: string[];
  path: string;
  shareUrl?: string;
  thumbnail?: string;
  color?: string;
  filesCount?: number;
}

interface UploadingFile {
  id: string;
  name: string;
  progress: number;
  size: string;
  status: "uploading" | "completed" | "error";
  error?: string;
}

// ============================================
// CONSTANTS & DATA
// ============================================

// Folder colours aren't offered: the Folder table has no colour column yet, so a
// picked colour could not be saved. Every folder uses the primary colour.
const DEFAULT_FOLDER_COLOR = "hsl(var(--primary))";

/** Card controls: always visible on touch screens; on mouse devices they show on hover or keyboard focus. */
const HOVER_REVEAL =
  "opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100";

type FileTypeFilter = "all" | "documents" | "images" | "videos" | "audio";

const FILE_TYPE_FILTERS: { id: FileTypeFilter; label: string }[] = [
  { id: "all", label: "All Files" },
  { id: "documents", label: "Documents" },
  { id: "images", label: "Images" },
  { id: "videos", label: "Videos" },
  { id: "audio", label: "Audio" },
];

const matchesTypeFilter = (file: FileItem, filter: FileTypeFilter): boolean => {
  if (filter === "all") return true;
  const kind = getPreviewType({ extension: file.extension || file.fileType, mimeType: file.mimeType, fileType: file.fileType });
  if (filter === "images") return kind === "image";
  if (filter === "videos") return kind === "video";
  if (filter === "audio") return kind === "audio";
  return kind === "pdf" || kind === "office" || kind === "text";
};

/** A see-through version of a colour. Works for hex and for hsl(var(--token)), unlike appending "20" to the string. */
const tint = (color: string | undefined, percent: number) =>
  `color-mix(in srgb, ${color || DEFAULT_FOLDER_COLOR} ${percent}%, transparent)`;

/** The server's reason for a failed request, or the fallback text. */
const errorMessage = (err: unknown, fallback: string): string => {
  const e = err as { response?: { data?: { message?: unknown; error?: { message?: unknown } } } } | null;
  const message = e?.response?.data?.message ?? e?.response?.data?.error?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
};

const isAbortError = (err: unknown): boolean => {
  const e = err as { name?: string; code?: string } | null;
  return e?.name === "CanceledError" || e?.name === "AbortError" || e?.code === "ERR_CANCELED";
};

/** The signed-in user's id, used to show "You" as the uploader of a file. */
const getMyUserId = (): string | null => {
  try {
    const raw = window.localStorage.getItem("user");
    const parsed = raw ? (JSON.parse(raw) as { id?: unknown }) : null;
    return typeof parsed?.id === "string" ? parsed.id : null;
  } catch {
    return null;
  }
};

// ============================================
// UTILITY FUNCTIONS
// ============================================

const getFileIcon = (fileType?: string): LucideIcon => {
  const type = String(fileType || '').toLowerCase();
  if (type === 'application/pdf') return FileText;
  if (type.startsWith('image/')) return FileImage;
  if (type.startsWith('video/')) return FileVideo;
  if (type.startsWith('audio/')) return FileAudio;
  if (type.includes('spreadsheet') || type.includes('excel')) return FileSpreadsheet;
  if (type.includes('word') || type.includes('document')) return FileText;

  switch (type) {
    case "pdf":
    case "document":
    case "doc":
      return FileText;
    case "image":
    case "jpg":
    case "jpeg":
    case "jfif":
    case "png":
    case "gif":
    case "webp":
    case "avif":
    case "svg":
    case "bmp":
    case "ico":
    case "heic":
    case "heif":
    case "tif":
    case "tiff":
      return FileImage;
    case "video":
    case "mp4":
    case "mov":
      return FileVideo;
    case "audio":
    case "mp3":
    case "wav":
      return FileAudio;
    case "spreadsheet":
    case "xlsx":
    case "csv":
      return FileSpreadsheet;
    case "code":
    case "js":
    case "ts":
    case "py":
      return FileCode;
    case "archive":
    case "zip":
    case "rar":
      return FileArchive;
    default:
      return File;
  }
};

const getFileTypeColor = (fileType?: string): string => {
  const type = String(fileType || '').toLowerCase();
  if (type === 'application/pdf') return "hsl(var(--destructive))";
  if (type.startsWith('image/')) return "hsl(var(--primary))";
  if (type.startsWith('video/')) return "#EC4899";
  if (type.startsWith('audio/')) return "hsl(var(--warning))";
  if (type.includes('spreadsheet') || type.includes('excel')) return "hsl(var(--success))";
  if (type.includes('word') || type.includes('document')) return "hsl(var(--info))";

  switch (type) {
    case "pdf":
      return "hsl(var(--destructive))";
    case "document":
    case "doc":
      return "hsl(var(--info))";
    case "image":
      return "hsl(var(--primary))";
    case "video":
      return "#EC4899";
    case "audio":
      return "hsl(var(--warning))";
    case "spreadsheet":
      return "hsl(var(--success))";
    case "figma":
      return "hsl(var(--primary))";
    case "presentation":
      return "hsl(var(--warning))";
    case "archive":
      return "hsl(var(--muted-foreground))";
    default:
      return "hsl(var(--primary))";
  }
};

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};

const getFileTypeLabel = (file: Pick<FileItem, "fileType" | "extension" | "mimeType">) => {
  const extension = String(file.extension || "").replace(".", "").trim();
  if (extension) return extension.toUpperCase();

  const mimeType = String(file.mimeType || file.fileType || "").toLowerCase();
  if (mimeType === "application/pdf") return "PDF";
  if (mimeType.startsWith("image/")) return mimeType.replace("image/", "").toUpperCase();
  if (mimeType.startsWith("video/")) return mimeType.replace("video/", "").toUpperCase();
  if (mimeType.startsWith("audio/")) return mimeType.replace("audio/", "").toUpperCase();
  if (mimeType.startsWith("text/")) return mimeType.replace("text/", "").toUpperCase();

  return String(file.fileType || "FILE").replace(".", "").toUpperCase();
};

const getRelativeTime = (date: Date): string => {
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return "Just now";
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} mins ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hours ago`;
  if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)} days ago`;
  return date.toLocaleDateString();
};

// ============================================
// FOLDER ARTWORK (portable inline SVG — reference design)
// ============================================

const FolderArtwork = ({ name }: { name: string }) => {
  // Each card needs its own gradient id; a shared id makes every card point at the first one.
  const gradientId = `zodo-folder-artwork-${React.useId().replace(/:/g, "")}`;
  const lowerName = name.toLowerCase();
  const isProjectFolder = lowerName.includes("project") || lowerName.includes("design") || lowerName.includes("marketing");

  return (
    <svg viewBox="0 0 160 112" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c4b5fd" />
          <stop offset="100%" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <path d="M18 36c0-9 7-16 16-16h28l12 12h60c9 0 16 7 16 16v34c0 15-12 27-27 27H45c-15 0-27-12-27-27V36Z" fill="#e9e3ff" />
      <path d="M18 42h128c10 0 18 8 18 18v28c0 14-11 25-25 25H38c-14 0-25-11-25-25V60c0-10 8-18 18-18Z" fill={`url(#${gradientId})`} opacity="0.95" />
      <rect x="48" y="56" width="58" height="32" rx="6" fill="rgba(255,255,255,0.92)" />
      <rect x="62" y="66" width="30" height="4" rx="2" fill="#ddd6fe" />
      <rect x="62" y="75" width="22" height="4" rx="2" fill="#e9d5ff" />
      {isProjectFolder && (
        <g transform="translate(102 54)">
          <circle cx="18" cy="18" r="12" fill="rgba(255,255,255,0.18)" />
          <path d="M12 20h12l-2 12H14l-2-12Z" fill="#f6c344" opacity="0.92" />
          <path d="M14 12l4-6 4 6" fill="none" stroke="#f6c344" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
};

// ============================================
// STAT CARD COMPONENT
// ============================================


// ============================================
// FOLDER CARD COMPONENT
// ============================================

const FolderCard = ({
  folder,
  isSelected,
  onSelect,
  onOpen,
  onStar,
  onRename,
  onMove,
  onRestore,
  onDelete,
  viewMode,
  inTrash = false,
  delay = 0,
}: {
  folder: FileItem;
  isSelected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onStar: () => void;
  onRename: () => void;
  onMove: () => void;
  onRestore?: () => void;
  onDelete: () => void;
  viewMode: "grid" | "list";
  inTrash?: boolean;
  delay?: number;
}) => {
  if (viewMode === "list") {
    return (
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay }}
        className={cn(
          "flex items-center gap-4 p-4 rounded-md border transition-all cursor-pointer group",
          isSelected
            ? "bg-primary/5 border-primary"
            : "bg-card border-border hover:border-primary hover:shadow-lg "
        )}
        onClick={inTrash ? undefined : onOpen}
      >
        <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            aria-label={`Select ${folder.name}`}
            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
          />
        </div>

        <div
          className="w-12 h-12 rounded-md flex items-center justify-center"
          style={{ backgroundColor: tint(folder.color, 12) }}
        >
          <Folder size={24} style={{ color: folder.color }} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-foreground truncate group-hover:text-primary transition-colors">
              {folder.name}
            </h3>
            {folder.starred && <Star size={14} className="text-warning fill-warning" />}
            {folder.shared && (
              <span className="px-2 py-0.5 rounded-md bg-info/10 text-primary text-xs">Shared</span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{folder.filesCount} files • {folder.sizeFormatted}</p>
        </div>

        <div className="text-sm text-muted-foreground">{folder.modified}</div>

        <div className={cn("flex items-center gap-1", HOVER_REVEAL)} onClick={(e) => e.stopPropagation()}>
          {!inTrash ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md"
              onClick={onStar}
              aria-label={`${folder.starred ? "Unstar" : "Star"} ${folder.name}`}
              aria-pressed={folder.starred}
            >
              {folder.starred ? (
                <Star size={16} className="text-warning fill-warning" />
              ) : (
                <StarOff size={16} className="text-muted-foreground" />
              )}
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`More actions for ${folder.name}`}>
                <MoreVertical size={16} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              {inTrash ? (
                <>
                  <DropdownMenuItem onClick={onRestore} className="rounded-md text-primary focus:text-primary">
                    <RotateCcw size={14} className="mr-2" /> Restore
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete Permanently
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuItem onClick={onOpen} className="rounded-md">
                    <FolderOpen size={14} className="mr-2" /> Open
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onRename} className="rounded-md">
                    <Pencil size={14} className="mr-2" /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onMove} className="rounded-md">
                    <Move size={14} className="mr-2" /> Move to
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className={cn(
        "relative bg-card rounded-md p-5 border transition-all cursor-pointer group",
        isSelected
          ? "border-primary ring-2 ring-primary/20"
          : "border-border hover:border-primary hover:shadow-lg "
      )}
      onClick={inTrash ? undefined : onOpen}
    >
      {/* Selection Checkbox */}
      <div
        className={cn("absolute top-3 left-3", HOVER_REVEAL, isSelected && "!opacity-100")}
        onClick={(e) => e.stopPropagation()}
      >
        <Checkbox
          checked={isSelected}
          onCheckedChange={onSelect}
          aria-label={`Select ${folder.name}`}
          className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
        />
      </div>

      {/* Actions Menu */}
      <div
        className={cn("absolute top-3 right-3", HOVER_REVEAL)}
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md bg-card backdrop-blur-sm" aria-label={`More actions for ${folder.name}`}>
              <MoreHorizontal size={16} className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-md">
            {inTrash ? (
              <>
                <DropdownMenuItem onClick={onRestore} className="rounded-md text-primary focus:text-primary">
                  <RotateCcw size={14} className="mr-2" /> Restore
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                  <Trash2 size={14} className="mr-2" /> Delete Permanently
                </DropdownMenuItem>
              </>
            ) : (
              <>
                <DropdownMenuItem onClick={onOpen} className="rounded-md">
                  <FolderOpen size={14} className="mr-2" /> Open
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onRename} className="rounded-md">
                  <Pencil size={14} className="mr-2" /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onMove} className="rounded-md">
                  <Move size={14} className="mr-2" /> Move to
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                  <Trash2 size={14} className="mr-2" /> Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Folder artwork */}
      <div className="file-manager-folder-artwork">
        <FolderArtwork name={folder.name} />
      </div>

      {/* Folder Info */}
      <div>
        <h3 className="font-semibold text-foreground truncate group-hover:text-primary transition-colors mb-1">
          {folder.name}
        </h3>
        <p className="text-sm text-muted-foreground">{folder.filesCount} files</p>
        <div className="flex items-center justify-between mt-3 pt-3 border-t border-border">
          <span className="text-xs text-muted-foreground">{folder.sizeFormatted}</span>
          <div className="flex items-center gap-1">
            {folder.shared && (
              <span className="p-1 rounded bg-info/10">
                <Users size={12} className="text-info" />
              </span>
            )}
            {!inTrash ? (
              <button
                onClick={(event) => {
                  event.stopPropagation();
                  onStar();
                }}
                className="p-1 rounded-md hover:bg-pl-soft transition-colors"
                aria-label={`${folder.starred ? "Unstar" : "Star"} ${folder.name}`}
              >
                <Star size={15} className={folder.starred ? "text-warning fill-warning" : "text-muted-foreground"} />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Tags */}
      {folder.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-3">
          {folder.tags.slice(0, 2).map((tagName) => (
            <span
              key={tagName}
              className="px-2 py-0.5 rounded-md text-xs font-medium bg-subtle text-muted-foreground"
            >
              {tagName}
            </span>
          ))}
        </div>
      )}
    </motion.div>
  );
};

// ============================================
// FILE CARD COMPONENT
// ============================================

const FileCard = ({
  file,
  isSelected,
  onSelect,
  onOpen,
  onStar,
  onShare,
  onDownload,
  onRename,
  onMove,
  onRestore,
  onDelete,
  viewMode,
  inTrash = false,
  delay = 0,
}: {
  file: FileItem;
  isSelected: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onStar: () => void;
  onShare: () => void;
  onDownload: () => void;
  onRename: () => void;
  onMove: () => void;
  onRestore?: () => void;
  onDelete: () => void;
  viewMode: "grid" | "list";
  inTrash?: boolean;
  delay?: number;
}) => {
  const Icon = getFileIcon(file.fileType);
  const iconColor = getFileTypeColor(file.fileType);

  if (viewMode === "list") {
    return (
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay }}
        className={cn(
          "flex items-center gap-4 p-4 rounded-md border transition-all cursor-pointer group",
          isSelected
            ? "bg-primary/5 border-primary"
            : "bg-card border-border hover:border-primary hover:shadow-lg "
        )}
        onClick={onOpen}
      >
        <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            aria-label={`Select ${file.name}`}
            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
          />
        </div>

        {file.thumbnail ? (
          <img
            src={file.thumbnail}
            alt={file.name}
            className="w-12 h-12 rounded-md object-cover"
          />
        ) : (
          <div
            className="w-12 h-12 rounded-md flex items-center justify-center"
            style={{ backgroundColor: tint(iconColor, 10) }}
          >
            <Icon size={24} style={{ color: iconColor }} />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-medium text-foreground truncate group-hover:text-primary transition-colors">
              {file.name}
            </h3>
            {file.starred && <Star size={14} className="text-warning fill-warning" />}
          </div>
          <p className="text-sm text-muted-foreground">{getFileTypeLabel(file)} • {file.sizeFormatted}</p>
        </div>

        <div className="hidden lg:block text-sm text-muted-foreground whitespace-nowrap">{file.modified}</div>
        <div className="hidden xl:block text-sm text-muted-foreground whitespace-nowrap" title="Uploaded by">{file.owner}</div>

        <div className={cn("flex items-center gap-1 flex-shrink-0", HOVER_REVEAL)} onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" className="hidden h-8 w-8 rounded-md lg:inline-flex" onClick={onDownload} aria-label={`Download ${file.name}`}>
            <Download size={16} className="text-muted-foreground" />
          </Button>
          {!inTrash ? (
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 rounded-md lg:inline-flex"
              onClick={onStar}
              aria-label={`${file.starred ? "Unstar" : "Star"} ${file.name}`}
              aria-pressed={file.starred}
            >
              {file.starred ? (
                <Star size={16} className="text-warning fill-warning" />
              ) : (
                <StarOff size={16} className="text-muted-foreground" />
              )}
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`More actions for ${file.name}`}>
                <MoreVertical size={16} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onOpen} className="rounded-md">
                <Eye size={14} className="mr-2" /> Preview
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDownload} className="rounded-md">
                <Download size={14} className="mr-2" /> Download
              </DropdownMenuItem>
              {inTrash ? (
                <>
                  <DropdownMenuItem onClick={onRestore} className="rounded-md text-primary focus:text-primary">
                    <RotateCcw size={14} className="mr-2" /> Restore
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete Permanently
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuItem onClick={onStar} className="rounded-md lg:hidden">
                    <Star size={14} className="mr-2" /> {file.starred ? "Unstar" : "Star"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onShare} className="rounded-md">
                    <Share2 size={14} className="mr-2" /> Share
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onRename} className="rounded-md">
                    <Pencil size={14} className="mr-2" /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onMove} className="rounded-md">
                    <Move size={14} className="mr-2" /> Move to
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className={cn(
        "relative bg-card rounded-md border overflow-hidden transition-all cursor-pointer group",
        isSelected
          ? "border-primary ring-2 ring-primary/20"
          : "border-border hover:border-primary hover:shadow-lg "
      )}
      onClick={onOpen}
    >
      {/* Thumbnail/Preview */}
      <div className="relative h-32 bg-background flex items-center justify-center">
        {file.thumbnail ? (
          <img
            src={file.thumbnail}
            alt={file.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <Icon size={48} style={{ color: iconColor }} className="opacity-50" />
        )}

        {/* Selection Checkbox */}
        <div
          className={cn("absolute top-3 left-3", HOVER_REVEAL, isSelected && "!opacity-100")}
          onClick={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={isSelected}
            onCheckedChange={onSelect}
            aria-label={`Select ${file.name}`}
            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary bg-card"
          />
        </div>

        {/* Quick Actions */}
        <div
          className={cn("absolute top-3 right-3 flex items-center gap-1", HOVER_REVEAL)}
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-md bg-card/90 backdrop-blur-sm hover:bg-card"
            onClick={onDownload}
            aria-label={`Download ${file.name}`}
          >
            <Download size={14} className="text-muted-foreground" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-md bg-card/90 backdrop-blur-sm hover:bg-card"
                aria-label={`More actions for ${file.name}`}
              >
                <MoreHorizontal size={14} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              <DropdownMenuItem onClick={onOpen} className="rounded-md">
                <Eye size={14} className="mr-2" /> Preview
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDownload} className="rounded-md">
                <Download size={14} className="mr-2" /> Download
              </DropdownMenuItem>
              {inTrash ? (
                <>
                  <DropdownMenuItem onClick={onRestore} className="rounded-md text-primary focus:text-primary">
                    <RotateCcw size={14} className="mr-2" /> Restore
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete Permanently
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuItem onClick={onShare} className="rounded-md">
                    <Share2 size={14} className="mr-2" /> Share
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onRename} className="rounded-md">
                    <Pencil size={14} className="mr-2" /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={onMove} className="rounded-md">
                    <Move size={14} className="mr-2" /> Move to
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onDelete} className="rounded-md text-[#af1d35] dark:text-destructive focus:text-[#af1d35] dark:focus:text-destructive">
                    <Trash2 size={14} className="mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* File Type Badge */}
        <div className="absolute bottom-3 left-3">
          <span
            className="px-2 py-1 rounded-md text-xs font-semibold text-foreground"
            style={{ backgroundColor: iconColor }}
          >
            {getFileTypeLabel(file)}
          </span>
        </div>
      </div>

      {/* File Info */}
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 font-medium text-foreground truncate group-hover:text-primary transition-colors flex-1" title={file.name}>
            {file.name}
          </h3>
          {!inTrash ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onStar();
              }}
              className="flex-shrink-0"
              aria-label={`${file.starred ? "Unstar" : "Star"} ${file.name}`}
              aria-pressed={file.starred}
            >
              {file.starred ? (
                <Star size={16} className="text-warning fill-warning" />
              ) : (
                <Star size={16} className="text-muted-foreground hover:text-muted-foreground" />
              )}
            </button>
          ) : null}
        </div>
        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-muted-foreground">{file.sizeFormatted}</span>
          <span className="text-xs text-muted-foreground">{file.modified}</span>
        </div>
      </div>
    </motion.div>
  );
};

// ============================================
// UPLOAD PROGRESS COMPONENT
// ============================================

const UploadProgress = ({
  files,
  onCancel,
  onClose,
}: {
  files: UploadingFile[];
  onCancel: (id: string) => void;
  onClose: () => void;
}) => {
  if (files.length === 0) return null;

  const allCompleted = files.every((f) => f.status === "completed");
  const anyUploading = files.some((f) => f.status === "uploading");
  const failedCount = files.filter((f) => f.status === "error").length;

  return (
    // From 640px up the panel sits above the floating assistant button (bottom-right, 24px),
    // which otherwise covered each row's Cancel X.
    <motion.div
      initial={{ opacity: 0, y: 100 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 100 }}
      className="fixed inset-x-4 bottom-4 z-[60] mx-auto w-auto max-w-md rounded-card border border-border bg-card shadow-card overflow-hidden sm:inset-x-auto sm:bottom-24 sm:right-6 sm:mx-0 sm:w-96"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border bg-success/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
            <CloudUpload size={20} className="text-primary" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground">
              {allCompleted ? "Upload Complete" : anyUploading ? "Uploading Files" : failedCount > 0 ? "Some uploads failed" : "Uploads"}
            </h3>
            <p className="text-xs text-muted-foreground">{files.length} file(s)</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-md"
          onClick={onClose}
          aria-label={anyUploading ? "Cancel uploads and close" : "Close upload panel"}
          title={anyUploading ? "Cancel uploads and close" : "Close"}
        >
          <X size={16} />
        </Button>
      </div>

      {/* Files List */}
      <div className="max-h-64 overflow-y-auto p-4 space-y-3">
        {files.map((file) => (
          <div key={file.id} className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
              <FileText size={18} className="text-muted-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground truncate">{file.name}</p>
              <div className="flex items-center gap-2 mt-1">
                {file.status === "uploading" && (
                  <>
                    <Progress value={file.progress} className="h-1.5 flex-1" />
                    <span className="text-xs text-muted-foreground">{file.progress}%</span>
                  </>
                )}
                {file.status === "completed" && (
                  <span className="flex items-center gap-1 text-xs text-success">
                    <CheckCircle2 size={12} />
                    Completed
                  </span>
                )}
                {file.status === "error" && (
                  <span className="flex items-start gap-1 text-xs text-[#af1d35] dark:text-destructive" title={file.error}>
                    <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                    <span className="break-words">Failed{file.error ? `: ${file.error}` : ""}</span>
                  </span>
                )}
              </div>
            </div>
            {file.status === "uploading" && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-md"
                onClick={() => onCancel(file.id)}
                aria-label={`Cancel upload of ${file.name}`}
              >
                <X size={14} />
              </Button>
            )}
          </div>
        ))}
      </div>
    </motion.div>
  );
};

// ============================================
// CREATE FOLDER DIALOG
// ============================================

const CreateFolderDialog = ({
  isOpen,
  onClose,
  onCreate,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** Resolves true when the folder was created; the dialog stays open (keeping the name) when it fails. */
  onCreate: (name: string) => Promise<boolean>;
}) => {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    const ok = await onCreate(name.trim());
    setSaving(false);
    if (ok) {
      setName("");
      onClose();
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-[425px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">Create New Folder</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Add a new folder to organize your files
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="fm-new-folder-name" className="text-sm font-medium text-muted-foreground">Folder Name</Label>
            <div className="relative">
              <Folder size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: DEFAULT_FOLDER_COLOR }} />
              <Input
                id="fm-new-folder-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter folder name..."
                className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                autoFocus
              />
            </div>
          </div>

          <DialogFooter className="pt-4 gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || saving}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              <FolderPlus size={16} className="mr-2" />
              {saving ? "Creating..." : "Create Folder"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// SHARE DIALOG
// ============================================

const RenameDialog = ({
  item,
  onClose,
  onRename,
}: {
  item: FileItem | null;
  onClose: () => void;
  onRename: (item: FileItem, name: string) => Promise<boolean>;
}) => {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(item?.name || "");
    setSaving(false);
  }, [item]);

  const trimmed = name.trim();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !trimmed || trimmed === item.name) return;
    setSaving(true);
    const ok = await onRename(item, trimmed);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-[425px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">Rename {item?.type}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Enter a new name for "{item?.name}"
            </DialogDescription>
          </DialogHeader>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="fm-rename-input" className="text-sm font-medium text-muted-foreground">Name</Label>
            <Input
              id="fm-rename-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
          <DialogFooter className="gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !trimmed || trimmed === item?.name}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              <Pencil size={16} className="mr-2" />
              {saving ? "Renaming..." : "Rename"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const ShareDialog = ({
  isOpen,
  onClose,
  item,
  onRevoke,
}: {
  isOpen: boolean;
  onClose: () => void;
  item: FileItem | null;
  /** Turns the public link off (server revoke). Resolves true when it succeeded. */
  onRevoke: (item: FileItem) => Promise<boolean>;
}) => {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  // Share links are view-only and public; per-person sharing and comment/edit access have no API yet.
  const accessType = "view";
  const [privacy, setPrivacy] = useState<"link" | "private">("link");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) setPrivacy("link");
  }, [isOpen, item?.id]);

  const handleApply = async () => {
    if (!item) return;
    if (privacy === "private") {
      setSaving(true);
      const ok = await onRevoke(item);
      setSaving(false);
      if (ok) onClose();
      return;
    }
    if (await handleCopy()) onClose();
  };

  /** Resolves true when the link reached the clipboard. */
  const handleCopy = async (): Promise<boolean> => {
    if (!item?.shareUrl) return false;

    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard is not available");
      await navigator.clipboard.writeText(item.shareUrl);
    } catch (err) {
      console.error("Failed to copy share link", err);
      toast({
        title: "Couldn't copy the link",
        description: "Your browser blocked clipboard access. Select the link above and copy it manually.",
        variant: "destructive",
      });
      return false;
    }
    setCopied(true);
    toast({
      title: "Link Copied!",
      description: "The sharing link has been copied to your clipboard.",
    });
    setTimeout(() => setCopied(false), 2000);
    return true;
  };

  if (!item) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">Share "{item.name}"</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Share this {item.type} with others
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-6 space-y-5">
          {/* Share Link */}
          <div className="space-y-2">
            <Label htmlFor="fm-share-link" className="text-sm font-medium text-muted-foreground">Share Link</Label>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Link2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="fm-share-link"
                  value={item.shareUrl || ""}
                  readOnly
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-11 pl-10 rounded-md border-border bg-background"
                />
              </div>
              <Button
                onClick={() => void handleCopy()}
                disabled={!item.shareUrl}
                aria-label={copied ? "Link copied" : "Copy share link"}
                className={cn(
                  "rounded-md h-11 px-4",
                  copied
                    ? "bg-success hover:bg-success"
                    : "bg-primary hover:bg-brand-active"
                )}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </Button>
            </div>
          </div>

          {/* Access Type */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Access Type</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { id: "view", icon: Eye, label: "View Only", available: true },
                { id: "comment", icon: FileText, label: "Can Comment", available: false },
                { id: "edit", icon: Pencil, label: "Can Edit", available: false },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  disabled={!option.available}
                  title={option.available ? "Anyone with the link can view and download" : "Coming soon"}
                  className={cn(
                    "flex flex-col items-center gap-2 p-4 rounded-md border-2 transition-all disabled:cursor-not-allowed disabled:opacity-50",
                    accessType === option.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-border"
                  )}
                >
                  <option.icon size={20} className={accessType === option.id ? "text-primary" : "text-muted-foreground"} />
                  <span className={cn("text-xs font-medium", accessType === option.id ? "text-primary" : "text-muted-foreground")}>
                    {option.label}
                  </span>
                  {!option.available && <span className="text-[10px] text-muted-foreground">Coming soon</span>}
                </button>
              ))}
            </div>
          </div>

          {/* Share with People */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Share with People</Label>
            <div className="relative">
              <Users size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                disabled
                placeholder="Sharing with specific people is coming soon"
                className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Privacy Settings */}
          <div className="p-4 rounded-md bg-background space-y-3">
            <h4 className="text-sm font-medium text-foreground">Privacy Settings</h4>
            <div className="space-y-2">
              {([
                { id: "link", icon: Globe, label: "Anyone with the link", desc: "Public access", available: true },
                { id: "people", icon: Users, label: "Only people added", desc: "Restricted access · coming soon", available: false },
                { id: "private", icon: Lock, label: "Only you", desc: "Private · turns the share link off", available: true },
              ] as const).map((option) => (
                <label
                  key={option.id}
                  className={cn(
                    "flex items-center gap-3 p-3 rounded-md transition-colors",
                    option.available ? "hover:bg-card cursor-pointer" : "cursor-not-allowed opacity-50"
                  )}
                >
                  <input
                    type="radio"
                    name="privacy"
                    className="text-primary"
                    disabled={!option.available}
                    checked={privacy === option.id}
                    onChange={() => {
                      if (option.id === "link" || option.id === "private") setPrivacy(option.id);
                    }}
                  />
                  <option.icon size={18} className="text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium text-foreground">{option.label}</p>
                    <p className="text-xs text-muted-foreground">{option.desc}</p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3">
          <Button variant="outline" onClick={onClose} className="rounded-md">
            Cancel
          </Button>
          <Button
            onClick={() => void handleApply()}
            disabled={saving || (privacy === "link" && !item.shareUrl)}
            className={cn(
              "rounded-md",
              privacy === "private"
                ? "bg-[#af1d35] hover:bg-[#961a2e] text-white"
                : "bg-primary hover:bg-brand-active text-primary-foreground"
            )}
          >
            {privacy === "private" ? <Lock size={16} className="mr-2" /> : <Share2 size={16} className="mr-2" />}
            {privacy === "private" ? (saving ? "Turning off..." : "Turn off link") : "Copy link & close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MOVE DIALOG
// ============================================

const MOVE_ROOT = "__root__";

const MoveDialog = ({
  item,
  onClose,
  onMove,
}: {
  item: FileItem | null;
  onClose: () => void;
  /** Resolves true when the move succeeded. */
  onMove: (item: FileItem, targetFolderId: string | null) => Promise<boolean>;
}) => {
  const [options, setOptions] = useState<{ id: string; label: string }[]>([]);
  const [target, setTarget] = useState<string>(MOVE_ROOT);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!item) return;
    let cancelled = false;
    setTarget(MOVE_ROOT);
    setSaving(false);
    setLoadError(null);
    setLoadingFolders(true);
    getFolderTree()
      .then((all) => {
        if (cancelled) return;
        const byId = new Map(all.map((folder) => [folder.id, folder]));
        const pathOf = (folder: FolderResponse) => {
          const names: string[] = [];
          const seen = new Set<string>();
          let cursor: FolderResponse | undefined = folder;
          while (cursor && !seen.has(cursor.id)) {
            seen.add(cursor.id);
            names.unshift(cursor.name);
            cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
          }
          return { names, ids: seen };
        };
        const next = all
          .map((folder) => ({ folder, path: pathOf(folder) }))
          // A folder can't go inside itself or one of its own sub-folders.
          .filter(({ path }) => !(item.type === "folder" && path.ids.has(item.id)))
          .map(({ folder, path }) => ({ id: folder.id, label: path.names.join(" / ") }))
          .sort((a, b) => a.label.localeCompare(b.label));
        setOptions(next);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err, "Folders could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoadingFolders(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || saving) return;
    setSaving(true);
    const ok = await onMove(item, target === MOVE_ROOT ? null : target);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-[425px] p-0 rounded-md overflow-hidden">
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">Move {item?.type}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Choose where to move "{item?.name}"
            </DialogDescription>
          </DialogHeader>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="space-y-2">
            <Label htmlFor="fm-move-target" className="text-sm font-medium text-muted-foreground">Destination</Label>
            <Select value={target} onValueChange={setTarget} disabled={loadingFolders || saving}>
              <SelectTrigger id="fm-move-target" className="h-11 rounded-md">
                <SelectValue placeholder={loadingFolders ? "Loading folders..." : "Choose a folder"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={MOVE_ROOT}>My Files (top level)</SelectItem>
                {options.map((option) => (
                  <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {loadError ? <p className="text-xs text-[#af1d35] dark:text-destructive" role="alert">{loadError}</p> : null}
          </div>
          <DialogFooter className="gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || loadingFolders}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              <Move size={16} className="mr-2" />
              {saving ? "Moving..." : "Move"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// FILE PREVIEW DIALOG
// ============================================

const FilePreviewDialog = ({
  isOpen,
  onClose,
  file,
  onDownload,
}: {
  isOpen: boolean;
  onClose: () => void;
  file: FileItem | null;
  onDownload: () => void;
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  // The current blob URL, so cleanup revokes the real one (state captured in an effect is stale).
  const blobUrlRef = useRef<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [imagePreviewError, setImagePreviewError] = useState(false);

  const previewType = file ? getPreviewType({ extension: file.extension || file.fileType, mimeType: file.mimeType, fileType: file.fileType }) : 'unknown';

  const openBlobInNewTab = () => {
    if (!blobUrl) return;
    window.open(blobUrl, "_blank", "noopener,noreferrer");
  };

  useEffect(() => {
    if (!file || !isOpen) return;

    let cancelled = false;
    let createdUrl: string | null = null;
    setPreviewLoading(true);
    setPreviewError(null);
    setImagePreviewError(false);
    setBlobUrl(null);
    setTextContent(null);

    const load = async () => {
      try {
        if (previewType === 'text') {
          const content = await fetchTextContent(file.id);
          if (!cancelled) setTextContent(content);
        } else {
          const url = await fetchFileBlob(file.id);
          if (cancelled) {
            window.URL.revokeObjectURL(url);
          } else {
            createdUrl = url;
            blobUrlRef.current = url;
            setBlobUrl(url);
          }
        }
      } catch (err) {
        if (!cancelled) setPreviewError('Failed to load preview. The file may not exist on the server.');
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
      if (createdUrl) {
        window.URL.revokeObjectURL(createdUrl);
        if (blobUrlRef.current === createdUrl) blobUrlRef.current = null;
      }
    };
  }, [file?.id, isOpen]);

  // Cleanup blob on close
  useEffect(() => {
    if (!isOpen) {
      if (blobUrlRef.current) window.URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
      setBlobUrl(null);
      setTextContent(null);
    }
  }, [isOpen]);

  if (!file) return null;

  const renderPreview = () => {
    if (previewLoading) {
      return (
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-muted-foreground text-sm">Loading preview...</p>
        </div>
      );
    }

    if (previewError) {
      return (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
          <AlertCircle size={48} className="text-[#af1d35] dark:text-destructive" />
          <p className="text-muted-foreground">{previewError}</p>
          <Button onClick={onDownload} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md">
            <Download size={16} className="mr-2" /> Download Instead
          </Button>
        </div>
      );
    }

    switch (previewType) {
      case 'image':
        return blobUrl && !imagePreviewError ? (
          <div className="flex items-center justify-center bg-foreground/5 rounded-lg p-4 min-h-[400px]">
            <img
              src={blobUrl}
              alt={file.name}
              onError={() => setImagePreviewError(true)}
              className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-lg"
            />
          </div>
        ) : blobUrl ? (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <FileImage size={64} className="text-muted-foreground" />
            <p className="text-muted-foreground text-center">This image format is not supported by your browser preview.</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={openBlobInNewTab} variant="outline" className="rounded-md">
                <ExternalLink size={16} className="mr-2" /> Open Image
              </Button>
              <Button onClick={onDownload} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md">
                <Download size={16} className="mr-2" /> Download Image
              </Button>
            </div>
          </div>
        ) : null;
      case 'video':
        return blobUrl ? (
          <div className="bg-black rounded-lg overflow-hidden">
            <video
              src={blobUrl}
              controls
              className="w-full max-h-[70vh]"
            >
              Your browser does not support video playback.
            </video>
          </div>
        ) : null;
      case 'audio':
        return blobUrl ? (
          <div className="flex flex-col items-center justify-center py-12 gap-6">
            <div className="w-24 h-24 rounded-full bg-gradient-to-br from-primary to-primary flex items-center justify-center shadow-pop">
              <Activity size={40} className="text-primary-foreground" />
            </div>
            <audio src={blobUrl} controls className="w-full max-w-md">
              Your browser does not support audio playback.
            </audio>
          </div>
        ) : null;
      case 'pdf':
        return blobUrl ? (
          <iframe
            src={blobUrl}
            className="w-full rounded-lg border border-border"
            style={{ height: '75vh' }}
            title={file.name}
          />
        ) : null;
      case 'office':
        return (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <FileText size={64} className="text-muted-foreground" />
            <p className="text-muted-foreground text-center">Office file preview is not available in the browser.</p>
            <p className="text-muted-foreground text-sm">Open it in a new tab or download it to view with your desktop app.</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={openBlobInNewTab} disabled={!blobUrl} variant="outline" className="rounded-md">
                <ExternalLink size={16} className="mr-2" /> Open File
              </Button>
              <Button onClick={onDownload} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md">
                <Download size={16} className="mr-2" /> Download File
              </Button>
            </div>
          </div>
        );
      case 'text':
        return textContent !== null ? (
          <div className="rounded-lg border border-border bg-muted text-foreground overflow-auto" style={{ maxHeight: '75vh' }}>
            <pre className="p-4 text-sm font-mono whitespace-pre-wrap break-words">{textContent}</pre>
          </div>
        ) : null;
      default:
        return (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <FileText size={64} className="text-muted-foreground" />
            <p className="text-muted-foreground">This file type cannot be previewed directly in the CRM.</p>
            <p className="text-muted-foreground text-sm">You can still open it in a new browser tab or download it.</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button onClick={openBlobInNewTab} disabled={!blobUrl} variant="outline" className="rounded-md">
                <ExternalLink size={16} className="mr-2" /> Open File
              </Button>
              <Button onClick={onDownload} className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md">
                <Download size={16} className="mr-2" /> Download File
              </Button>
            </div>
          </div>
        );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl w-[95vw] p-0 rounded-xl overflow-hidden max-h-[95vh]">
        <DialogHeader className="sr-only">
          <DialogTitle>{file.name}</DialogTitle>
          <DialogDescription>Preview of {file.name}</DialogDescription>
        </DialogHeader>
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border bg-background">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
              <FileText size={20} className="text-primary" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-foreground truncate">{file.name}</h3>
              <p className="text-xs text-muted-foreground">{getFileTypeLabel(file)} • {file.sizeFormatted} • {file.modified}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={openBlobInNewTab}
              disabled={!blobUrl || previewLoading}
              className="rounded-md border-border hover:border-primary"
            >
              <ExternalLink size={14} className="mr-1" /> Open
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onDownload}
              className="rounded-md border-border hover:border-primary"
            >
              <Download size={14} className="mr-1" /> Download
            </Button>
          </div>
        </div>

        {/* Preview Content */}
        <div className="p-4 overflow-auto" style={{ maxHeight: 'calc(95vh - 80px)' }}>
          {renderPreview()}
        </div>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN FILE MANAGER COMPONENT
// ============================================

const FileManagerPage = () => {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchParams] = useSearchParams();
  const leadFilterId = searchParams.get("leadId") || undefined;
  const clientFilterId = searchParams.get("clientId") || undefined;
  const projectFilterId = searchParams.get("projectId") || undefined;

  const linkedRecordFilters = useMemo(() => ({
    leadId: leadFilterId,
    clientId: clientFilterId,
    projectId: projectFilterId,
  }), [clientFilterId, leadFilterId, projectFilterId]);
  const hasLinkedRecordFilters = Boolean(
    linkedRecordFilters.leadId || linkedRecordFilters.clientId || linkedRecordFilters.projectId,
  );
  const linkedRecordLabel = linkedRecordFilters.projectId
    ? "Job Files"
    : linkedRecordFilters.clientId
      ? "Client Files"
      : linkedRecordFilters.leadId
        ? "Lead Files"
        : "My Files";
  const linkedRecordSubtitle = linkedRecordFilters.projectId
    ? "Showing files linked to this job."
    : linkedRecordFilters.clientId
      ? "Showing files linked to this client."
      : linkedRecordFilters.leadId
        ? "Showing files linked to this lead."
        : null;

  // State
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [sortBy, setSortBy] = useState("modified");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [folders, setFolders] = useState<FileItem[]>([]);
  const [files, setFiles] = useState<FileItem[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string }[]>([{ id: null, name: linkedRecordLabel }]);
  const [storage, setStorage] = useState<StorageAnalyticsType | null>(null);
  const [previewFile, setPreviewFile] = useState<FileItem | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // Dialogs
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [shareItem, setShareItem] = useState<FileItem | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteItem, setDeleteItem] = useState<FileItem | null>(null);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [renameItem, setRenameItem] = useState<FileItem | null>(null);
  const [moveItem, setMoveItem] = useState<FileItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<FileTypeFilter>("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [availableTags, setAvailableTags] = useState<{ name: string; color: string | null }[]>([]);
  const loadSeq = useRef(0);
  const uploadControllers = useRef(new Map<string, AbortController>());
  const cancelledUploads = useRef(new Set<string>());
  const myUserId = useMemo(() => getMyUserId(), []);
  const navigate = useNavigate();
  // Folders have no client / lead / job link, so a folder made here could never show in this view.
  const folderCreateBlockedReason = hasLinkedRecordFilters
    ? "Folders can't be linked to a client, lead or job yet. Open My Files to create folders."
    : null;
  const isTrashView = activeTab === "trash";
  const canNavigateBack = activeTab === "all" && breadcrumbs.length > 1;

  useEffect(() => {
    setCurrentFolderId(null);
    setBreadcrumbs([{ id: null, name: linkedRecordLabel }]);
    setSelectedItems([]);
  }, [linkedRecordLabel]);

  // Search the server only after typing pauses, not on every keystroke.
  useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => window.clearTimeout(timeoutId);
  }, [searchTerm]);
  // Recent / Starred / Trash come from endpoints without search; those lists are filtered on screen instead.
  const serverSearch = activeTab === "all" || activeTab === "shared" ? debouncedSearch : "";

  useEffect(() => {
    if (uploadingFiles.length === 0) {
      return;
    }

    const allCompleted = uploadingFiles.every((file) => file.status === "completed");
    if (!allCompleted) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setUploadingFiles([]);
    }, 3000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [uploadingFiles]);

  // ── Helper: Convert API response to FileItem ──
  const fileToItem = (f: FileResponse): FileItem => ({
    id: f.id,
    name: f.name,
    type: "file",
    fileType: f.extension?.replace('.', '') || f.mimeType || 'file',
    extension: f.extension,
    mimeType: f.mimeType,
    size: f.size,
    sizeFormatted: formatBytes(f.size),
    modified: getRelativeTime(new Date(f.updatedAt)),
    modifiedDate: new Date(f.updatedAt),
    created: new Date(f.createdAt).toLocaleDateString(),
    owner: f.uploadedById ? (f.uploadedById === myUserId ? "You" : "Teammate") : "—",
    shared: f.isShared,
    starred: f.isStarred,
    tags: f.tags?.map(t => t.name) || [],
    path: `/${f.name}`,
    shareUrl: f.shareLink ? getFileShareUrl(f.shareLink) : undefined,
  });

  const folderToItem = (f: FolderResponse): FileItem => ({
    id: f.id,
    name: f.name,
    type: "folder",
    size: 0,
    sizeFormatted: "—",
    modified: getRelativeTime(new Date(f.updatedAt)),
    modifiedDate: new Date(f.updatedAt),
    created: new Date(f.createdAt).toLocaleDateString(),
    // Folders don't record who created them.
    owner: "—",
    shared: f.isShared,
    starred: f.isStarred,
    tags: [],
    path: `/${f.name}`,
    color: DEFAULT_FOLDER_COLOR,
    filesCount: f.filesCount,
  });

  // ── Load data from API ──
  const loadData = useCallback(async () => {
    // Only the newest request may update the screen; an older, slower one is ignored.
    const seq = ++loadSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      let apiFiles: FileResponse[] = [];
      let apiFolders: FolderResponse[] = [];

      if (activeTab === "recent") {
        apiFiles = await getRecentFiles();
      } else if (activeTab === "starred") {
        apiFiles = await getStarredFiles();
      } else if (activeTab === "trash") {
        const [trashedFiles, trashedFolders] = await Promise.all([
          getTrashedFiles(),
          getTrashedFolders(),
        ]);
        apiFiles = trashedFiles;
        apiFolders = trashedFolders;
      } else if (activeTab === "shared") {
        // Files with a public share link. The client-side check also covers an older API that ignores `shared`.
        const sharedFiles = await getFiles({
          shared: true,
          search: serverSearch || undefined,
          limit: 100,
          ...linkedRecordFilters,
        });
        apiFiles = sharedFiles.filter((file) => file.isShared);
      } else if (hasLinkedRecordFilters) {
        apiFiles = await getFiles({
          folderId: currentFolderId || undefined,
          search: serverSearch || undefined,
          limit: 100,
          ...linkedRecordFilters,
        });
        apiFolders = [];
      } else {
        const [filesRes, foldersRes] = await Promise.all([
          getFiles({ folderId: currentFolderId || undefined, search: serverSearch || undefined, limit: 100 }),
          getFolders({ parentId: currentFolderId || undefined, search: serverSearch || undefined, limit: 100 }),
        ]);
        apiFiles = filesRes;
        apiFolders = foldersRes;
      }

      if (seq !== loadSeq.current) return;
      const tagColors = new Map<string, string | null>();
      apiFiles.forEach((file) => file.tags?.forEach((tag) => {
        if (!tagColors.has(tag.name)) tagColors.set(tag.name, tag.color);
      }));
      setAvailableTags(Array.from(tagColors, ([name, color]) => ({ name, color })).sort((a, b) => a.name.localeCompare(b.name)));
      setFiles(apiFiles.map(fileToItem));
      setFolders(apiFolders.map(folderToItem));
    } catch (err) {
      if (seq !== loadSeq.current) return;
      console.error("Failed to load files", err);
      // Keep whatever was on screen, but say the list couldn't be refreshed.
      setLoadError(errorMessage(err, "Files could not be loaded. Check your connection and try again."));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [activeTab, currentFolderId, hasLinkedRecordFilters, linkedRecordFilters, serverSearch]);

  // Load storage analytics
  const loadStorage = useCallback(async () => {
    try {
      const analytics = await getStorageAnalytics();
      setStorage(analytics);
      setStorageError(false);
    } catch (err) {
      console.error("Failed to load storage analytics", err);
      setStorageError(true);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    loadStorage();
  }, [loadStorage]);

  // Filtered and sorted items (client-side filtering on top of server-side)
  const searchNeedle = searchTerm.trim().toLowerCase();
  const filteredFolders = useMemo(() => {
    // Type and tag filters apply to files; folders are hidden while one is active.
    if (typeFilter !== "all" || tagFilter) return [];
    const result = folders.filter((folder) => !searchNeedle || folder.name.toLowerCase().includes(searchNeedle));
    return result.sort((a, b) => {
      const modifier = sortOrder === "asc" ? 1 : -1;
      if (sortBy === "name") return a.name.localeCompare(b.name) * modifier;
      if (sortBy === "size") return (a.size - b.size) * modifier;
      return (a.modifiedDate.getTime() - b.modifiedDate.getTime()) * modifier;
    });
  }, [folders, sortBy, sortOrder, searchNeedle, typeFilter, tagFilter]);

  const filteredFiles = useMemo(() => {
    const result = files.filter((file) =>
      (!searchNeedle || file.name.toLowerCase().includes(searchNeedle))
      && matchesTypeFilter(file, typeFilter)
      && (!tagFilter || file.tags.includes(tagFilter)));
    return result.sort((a, b) => {
      const modifier = sortOrder === "asc" ? 1 : -1;
      if (sortBy === "name") return a.name.localeCompare(b.name) * modifier;
      if (sortBy === "size") return (a.size - b.size) * modifier;
      return (a.modifiedDate.getTime() - b.modifiedDate.getTime()) * modifier;
    });
  }, [files, sortBy, sortOrder, searchNeedle, typeFilter, tagFilter]);

  // Stats
  const stats = useMemo(() => ({
    // Company-wide file count from storage analytics; falls back to what is on screen.
    totalFiles: storage?.fileCount ?? files.length + folders.length,
    totalSize: storage ? formatBytes(storage.totalUsed) : "—",
    sharedItems: folders.filter((f) => f.shared).length + files.filter((f) => f.shared).length,
    starredItems: folders.filter((f) => f.starred).length + files.filter((f) => f.starred).length,
  }), [folders, files, storage]);

  // Handlers
  const handleUploadClick = () => fileInputRef.current?.click();

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = event.target.files;
    if (selectedFiles) {
      handleUpload(Array.from(selectedFiles));
    }
    event.target.value = "";
  };

  const cancelUpload = (id: string) => {
    cancelledUploads.current.add(id);
    uploadControllers.current.get(id)?.abort();
    setUploadingFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const closeUploadPanel = () => {
    const inProgress = uploadingFiles.filter((f) => f.status === "uploading");
    inProgress.forEach((f) => {
      cancelledUploads.current.add(f.id);
      uploadControllers.current.get(f.id)?.abort();
    });
    if (inProgress.length > 0) {
      toast({ title: "Uploads cancelled", description: `${inProgress.length} unfinished upload(s) were stopped.` });
    }
    setUploadingFiles([]);
  };

  const handleUpload = async (filesToUpload: File[]) => {
    const newUploadingFiles: UploadingFile[] = filesToUpload.map((file) => ({
      id: Math.random().toString(36).substr(2, 9),
      name: file.name,
      progress: 0,
      size: formatBytes(file.size),
      status: "uploading" as const,
    }));

    setUploadingFiles((prev) => [...prev.filter((file) => file.status === "uploading"), ...newUploadingFiles]);

    toast({
      title: "Upload Started",
      description: `Uploading ${filesToUpload.length} file(s)...`,
    });

    // Upload each file via API
    for (let i = 0; i < filesToUpload.length; i++) {
      const file = filesToUpload[i];
      const uploadId = newUploadingFiles[i].id;
      // Cancelled while waiting for the earlier files.
      if (cancelledUploads.current.has(uploadId)) {
        cancelledUploads.current.delete(uploadId);
        continue;
      }
      const controller = new AbortController();
      uploadControllers.current.set(uploadId, controller);
      try {
        await apiUploadFile(
          file,
          // In a client / lead / job Files view, attach the upload to that
          // record so it shows up in the filtered list after reload.
          { folderId: currentFolderId || undefined, ...linkedRecordFilters },
          (pct) => {
            setUploadingFiles((prev) =>
              prev.map((f) => f.id === uploadId ? { ...f, progress: pct } : f)
            );
          },
          controller.signal,
        );
        setUploadingFiles((prev) =>
          prev.map((f) => f.id === uploadId ? { ...f, progress: 100, status: "completed" as const } : f)
        );
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) {
          // The user cancelled it; the row is already gone.
        } else {
          console.error("Upload failed", err);
          const reason = errorMessage(err, "The upload could not be completed.");
          setUploadingFiles((prev) =>
            prev.map((f) => f.id === uploadId ? { ...f, status: "error" as const, error: reason } : f)
          );
          toast({ title: `Couldn't upload "${file.name}"`, description: reason, variant: "destructive" });
        }
      } finally {
        uploadControllers.current.delete(uploadId);
        cancelledUploads.current.delete(uploadId);
      }
    }

    // Reload file list
    loadData();
    loadStorage();
  };

  // Plain function (not memoised) so a drop always uses the current folder
  // and linked client / lead / job, not values captured on an earlier render.
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const droppedFiles = Array.from(e.dataTransfer.files);
    if (droppedFiles.length > 0) {
      handleUpload(droppedFiles);
    }
  };

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (Array.from(e.dataTransfer.types || []).includes("Files")) setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    // Moving onto a child (including the overlay) also fires dragleave; only hide when the pointer leaves the area.
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    setIsDragging(false);
  }, []);

  const handleCreateFolder = async (name: string): Promise<boolean> => {
    try {
      await apiCreateFolder(name, currentFolderId);
      toast({
        title: "Folder Created",
        description: `"${name}" has been created successfully.`,
      });
      loadData();
      return true;
    } catch (err) {
      toast({ title: "Couldn't create the folder", description: errorMessage(err, "Please try again."), variant: "destructive" });
      return false;
    }
  };

  const handleMove = async (item: FileItem, targetFolderId: string | null): Promise<boolean> => {
    try {
      if (item.type === "folder") {
        await apiMoveFolder(item.id, targetFolderId);
      } else {
        await apiMoveFile(item.id, targetFolderId);
      }
      toast({ title: "Moved", description: `"${item.name}" was moved.` });
      setSelectedItems((prev) => prev.filter((id) => id !== item.id));
      loadData();
      return true;
    } catch (err) {
      toast({ title: `Couldn't move the ${item.type}`, description: errorMessage(err, "Please try again."), variant: "destructive" });
      return false;
    }
  };

  const handleToggleStar = async (item: FileItem) => {
    try {
      if (item.type === "folder") {
        await toggleFolderStar(item.id);
        setFolders((prev) =>
          prev.map((f) => (f.id === item.id ? { ...f, starred: !f.starred } : f))
        );
      } else {
        await toggleFileStar(item.id);
        setFiles((prev) =>
          prev.map((f) => (f.id === item.id ? { ...f, starred: !f.starred } : f))
        );
      }
      toast({
        title: item.starred ? "Removed from Starred" : "Added to Starred",
        description: `"${item.name}" has been ${item.starred ? "removed from" : "added to"} starred items.`,
      });
    } catch (err) {
      toast({ title: "Error", description: "Failed to toggle star.", variant: "destructive" });
    }
  };

  const handleShare = async (item: FileItem) => {
    if (item.type !== "file") {
      return;
    }

    if (item.shareUrl) {
      setShareItem(item);
      setShowShareDialog(true);
      return;
    }

    try {
      const sharedFile = await apiCreateShareLink(item.id);
      if (!sharedFile.shareLink) {
        throw new Error("Share link missing from API response");
      }

      const sharedItem = fileToItem(sharedFile);
      setFiles((current) => current.map((file) => file.id === sharedItem.id ? sharedItem : file));
      setShareItem(sharedItem);
      setShowShareDialog(true);
    } catch (err) {
      console.error("Failed to create file share link", err);
      toast({
        title: "Unable to share file",
        description: "The share link could not be created. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleRevokeShare = async (item: FileItem): Promise<boolean> => {
    try {
      const updated = fileToItem(await apiRevokeShareLink(item.id));
      setFiles((current) => current.map((file) => file.id === updated.id ? updated : file));
      toast({ title: "Link turned off", description: `"${item.name}" is private again. The old link no longer works.` });
      return true;
    } catch (err) {
      console.error("Failed to revoke file share link", err);
      toast({ title: "Error", description: "The share link could not be turned off.", variant: "destructive" });
      return false;
    }
  };

  const handleRename = async (item: FileItem, name: string): Promise<boolean> => {
    try {
      if (item.type === "folder") {
        await apiRenameFolder(item.id, name);
        setFolders((prev) => prev.map((f) => (f.id === item.id ? { ...f, name, path: `/${name}` } : f)));
        setBreadcrumbs((prev) => prev.map((crumb) => (crumb.id === item.id ? { ...crumb, name } : crumb)));
      } else {
        const updated = fileToItem(await apiRenameFile(item.id, name));
        setFiles((prev) => prev.map((f) => (f.id === item.id ? updated : f)));
      }
      toast({ title: "Renamed", description: `"${item.name}" was renamed to "${name}".` });
      return true;
    } catch (err) {
      toast({ title: "Error", description: `Failed to rename ${item.type}.`, variant: "destructive" });
      return false;
    }
  };

  const handleDeleteConfirm = (item: FileItem) => {
    setDeleteItem(item);
    setShowDeleteConfirm(true);
  };

  const handleRestore = async (item: FileItem) => {
    try {
      if (item.type === "folder") {
        await apiRestoreFolder(item.id);
        setFolders((prev) => prev.filter((folder) => folder.id !== item.id));
      } else {
        await apiRestoreFile(item.id);
        setFiles((prev) => prev.filter((file) => file.id !== item.id));
      }

      setSelectedItems((prev) => prev.filter((selectedId) => selectedId !== item.id));
      toast({
        title: "Restored",
        description: `"${item.name}" is back in your files.`,
      });
      loadStorage();
    } catch (err) {
      toast({
        title: "Error",
        description: "Failed to restore the selected item.",
        variant: "destructive",
      });
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;
    try {
      if (isTrashView) {
        if (deleteItem.type === "folder") {
          await apiPermanentDeleteFolder(deleteItem.id);
          setFolders((prev) => prev.filter((f) => f.id !== deleteItem.id));
        } else {
          await apiPermanentDeleteFile(deleteItem.id);
          setFiles((prev) => prev.filter((f) => f.id !== deleteItem.id));
        }
      } else {
        if (deleteItem.type === "folder") {
          await apiDeleteFolder(deleteItem.id);
          setFolders((prev) => prev.filter((f) => f.id !== deleteItem.id));
        } else {
          await apiDeleteFile(deleteItem.id);
          setFiles((prev) => prev.filter((f) => f.id !== deleteItem.id));
        }
      }
      toast({
        title: isTrashView ? "Deleted permanently" : "Deleted",
        description: isTrashView
          ? `"${deleteItem.name}" has been permanently deleted.`
          : `"${deleteItem.name}" has been moved to trash.`,
      });
      setSelectedItems((prev) => prev.filter((selectedId) => selectedId !== deleteItem.id));
      loadStorage();
    } catch (err) {
      toast({
        title: "Error",
        description: isTrashView ? "Failed to permanently delete the item." : "Failed to delete.",
        variant: "destructive",
      });
    }
    setShowDeleteConfirm(false);
    setDeleteItem(null);
  };

  const handleSelectItem = (id: string) => {
    setSelectedItems((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    const allIds = [...folders, ...files].map((item) => item.id);
    if (selectedItems.length === allIds.length) {
      setSelectedItems([]);
    } else {
      setSelectedItems(allIds);
    }
  };

  const handleBulkDelete = async () => {
    try {
      const fileIds = selectedItems.filter(id => files.some(f => f.id === id));
      const folderIds = selectedItems.filter(id => folders.some(f => f.id === id));

      if (isTrashView) {
        if (fileIds.length > 0) {
          await Promise.all(fileIds.map((fileId) => apiPermanentDeleteFile(fileId)));
        }
        if (folderIds.length > 0) {
          await Promise.all(folderIds.map((folderId) => apiPermanentDeleteFolder(folderId)));
        }
      } else {
        if (fileIds.length > 0) {
          await bulkDeleteFiles(fileIds);
        }
        for (const folderId of folderIds) {
          await apiDeleteFolder(folderId);
        }
      }

      setFolders((prev) => prev.filter((f) => !selectedItems.includes(f.id)));
      setFiles((prev) => prev.filter((f) => !selectedItems.includes(f.id)));

      toast({
        title: isTrashView ? "Items deleted permanently" : "Items Deleted",
        description: isTrashView
          ? `${selectedItems.length} item(s) were permanently deleted.`
          : `${selectedItems.length} item(s) have been moved to trash.`,
      });
      setSelectedItems([]);
      loadStorage();
    } catch (err) {
      toast({
        title: "Error",
        description: isTrashView ? "Failed to permanently delete selected items." : "Failed to delete items.",
        variant: "destructive",
      });
    }
  };

  const handleBulkRestore = async () => {
    try {
      const fileIds = selectedItems.filter(id => files.some(f => f.id === id));
      const folderIds = selectedItems.filter(id => folders.some(f => f.id === id));

      if (fileIds.length > 0) {
        await Promise.all(fileIds.map((fileId) => apiRestoreFile(fileId)));
      }
      if (folderIds.length > 0) {
        await Promise.all(folderIds.map((folderId) => apiRestoreFolder(folderId)));
      }

      setFolders((prev) => prev.filter((folder) => !selectedItems.includes(folder.id)));
      setFiles((prev) => prev.filter((file) => !selectedItems.includes(file.id)));
      toast({
        title: "Items restored",
        description: `${selectedItems.length} item(s) were restored.`,
      });
      setSelectedItems([]);
      loadStorage();
    } catch (err) {
      toast({
        title: "Error",
        description: "Failed to restore selected items.",
        variant: "destructive",
      });
    }
  };

  const selectedFiles = files.filter((file) => selectedItems.includes(file.id));

  const handleBulkDownload = async () => {
    if (selectedFiles.length === 0) return;
    const skippedFolders = selectedItems.length - selectedFiles.length;
    toast({
      title: "Download Started",
      description: `Downloading ${selectedFiles.length} file(s)${skippedFolders > 0 ? `; ${skippedFolders} folder(s) skipped (folders can't be downloaded)` : ""}.`,
    });
    let failed = 0;
    for (const file of selectedFiles) {
      try {
        await apiDownloadFile(file.id, file.name);
      } catch {
        failed += 1;
      }
    }
    if (failed > 0) {
      toast({ title: "Some downloads failed", description: `${failed} of ${selectedFiles.length} file(s) could not be downloaded.`, variant: "destructive" });
    }
  };

  const handleDownload = async (file: FileItem) => {
    try {
      toast({
        title: "Download Started",
        description: `Downloading "${file.name}"...`,
      });
      await apiDownloadFile(file.id, file.name);
    } catch (err) {
      toast({ title: "Error", description: "Download failed.", variant: "destructive" });
    }
  };

  const handleOpenFolder = (folder: FileItem) => {
    setCurrentFolderId(folder.id);
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    setSelectedItems([]);
  };

  const handleGoBack = () => {
    if (!canNavigateBack) {
      return;
    }

    handleNavigateBreadcrumb(breadcrumbs.length - 2);
  };

  const handleNavigateBreadcrumb = (index: number) => {
    const crumb = breadcrumbs[index];
    setCurrentFolderId(crumb.id);
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
    setSelectedItems([]);
  };

  const handleTabChange = (nextTab: string) => {
    if (nextTab !== activeTab) {
      // Don't leave the old tab's rows on screen while the new tab loads.
      setFiles([]);
      setFolders([]);
      setLoading(true);
    }
    setActiveTab(nextTab);
    setSelectedItems([]);

    if (nextTab !== "all") {
      setCurrentFolderId(null);
      setBreadcrumbs([{ id: null, name: linkedRecordLabel }]);
    } else {
      setBreadcrumbs([{ id: null, name: linkedRecordLabel }]);
    }
  };

  const handleOpenFile = (file: FileItem) => {
    setPreviewFile(file);
    setShowPreview(true);
  };

  const storageUsed = storage?.totalUsed || 0;
  // No made-up limit: without one from the server, no percentage is shown.
  const storageTotal = storage?.totalLimit && storage.totalLimit > 0 ? storage.totalLimit : null;
  const storagePercentage = storageTotal ? Math.min(100, Math.round((storageUsed / storageTotal) * 100)) : 0;
  const storageNote = storageError
    ? "Storage info unavailable"
    : !storage
      ? "Loading..."
      : storageTotal
        ? `${storagePercentage}% of ${formatBytes(storageTotal)}`
        : "No storage limit set";
  const activeTabLabel = activeTab === "all"
    ? breadcrumbs.length > 1
      ? breadcrumbs[breadcrumbs.length - 1].name
      : hasLinkedRecordFilters
        ? linkedRecordLabel
        : "File Manager"
    : activeTab === "recent"
      ? "Recent Files"
      : activeTab === "starred"
        ? "Starred Files"
        : activeTab === "shared"
          ? "Shared Files"
          : "Trash";

  return (
    <>
    <TplPage
      page="/filemanager"
      eyebrow="Files"
      title={activeTabLabel}
      sub={
        <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {breadcrumbs.map((crumb, index) => (
            <React.Fragment key={crumb.id ?? 'root'}>
              {index > 0 && <Icon name="chevRight" size={13} />}
              <button
                type="button"
                onClick={() => handleNavigateBreadcrumb(index)}
                style={{ fontWeight: index === breadcrumbs.length - 1 ? 700 : 500, color: index === breadcrumbs.length - 1 ? "var(--accent)" : undefined }}
              >
                {crumb.name}
              </button>
            </React.Fragment>
          ))}
          {activeTab === "all" && linkedRecordSubtitle ? <span>· {linkedRecordSubtitle}</span> : null}
        </span>
      }
      actions={<>
        {canNavigateBack ? (
          <button type="button" className="btn outline" onClick={handleGoBack} aria-label="Back to parent folder"><Icon name="arrowLeft" size={17} /></button>
        ) : null}
        <button type="button" className="btn outline" onClick={() => { loadData(); loadStorage(); }} disabled={loading} aria-busy={loading}><Icon name="refresh" size={17} /><span className="hidden sm:inline">{loading ? "Syncing..." : "Sync"}</span></button>
        <button type="button" className="btn outline" onClick={() => setShowCreateFolder(true)} disabled={Boolean(folderCreateBlockedReason)} title={folderCreateBlockedReason ?? undefined}><Icon name="plus" size={17} />New Folder</button>
        <button type="button" className="btn accent" onClick={handleUploadClick}><Icon name="upload" size={17} />Upload Files</button>
      </>}
    >
      <TplKpis tiles={[
        { id: "files", label: "Total Files", value: stats.totalFiles, icon: "layers", note: storage ? "Across all folders" : "In this view" },
        { id: "storage", label: "Storage Used", value: stats.totalSize, icon: "upload", tone: "var(--amber)", ring: storageTotal ? storagePercentage / 100 : undefined, note: storageNote },
        { id: "shared", label: "Shared Links", value: stats.sharedItems, icon: "users", tone: "var(--blue)", note: "Public links in this view" },
        { id: "starred", label: "Starred Items", value: stats.starredItems, icon: "star", tone: "var(--accent)", note: "Quick access" },
      ]} />

      <main
        className={cn(
          "flex-1 transition-all duration-300"
        )}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
      >
        {/* Drag Overlay */}
        <AnimatePresence>
          {isDragging && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-primary/10 backdrop-blur-sm flex items-center justify-center"
            >
              <motion.div
                initial={{ scale: 0.9 }}
                animate={{ scale: 1 }}
                className="bg-card rounded-card p-12 shadow-card border-2 border-dashed border-primary text-center"
              >
                <div className="w-20 h-20 mx-auto mb-6 rounded-md bg-primary/10 flex items-center justify-center">
                  <CloudUpload size={40} className="text-primary" />
                </div>
                <h2 className="text-lg font-bold text-foreground mb-2">Drop files here</h2>
                <p className="text-muted-foreground">Release to upload your files</p>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>



        <div className="file-manager-body fw-legacy fw-fm">
          {/* Left side panel from 1024px; below that the compact nav row above the list takes its place, so file names keep their room at 768 (UX-591) */}
          <aside className="file-manager-control-panel card hidden lg:flex flex-col">
            {/* Upload Button */}
            <Button
              onClick={handleUploadClick}
              className="w-full h-12 bg-primary hover:bg-brand-active text-primary-foreground rounded-md mb-6"
            >
              <Upload size={18} className="mr-2" />
              Upload Files
            </Button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              className="hidden"
              multiple
            />

            {/* Quick Actions */}
            <Button
              variant="outline"
              onClick={() => setShowCreateFolder(true)}
              disabled={Boolean(folderCreateBlockedReason)}
              title={folderCreateBlockedReason ?? undefined}
              className="w-full h-10 rounded-md border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary hover:bg-primary/5 mb-6"
            >
              <FolderPlus size={16} className="mr-2" />
              New Folder
            </Button>

            {/* Navigation */}
            <nav className="flex-1 space-y-1">
              {[
                { id: "all", icon: HardDrive, label: "My Storage", count: stats.totalFiles },
                { id: "recent", icon: Clock, label: "Recent", count: null },
                { id: "starred", icon: Star, label: "Starred", count: stats.starredItems },
                { id: "shared", icon: Share2, label: "Shared", count: stats.sharedItems },
                { id: "trash", icon: Trash2, label: "Trash", count: null },
              ].map((item) => (
                <motion.button
                  key={item.id}
                  whileHover={{ x: 4 }}
                  onClick={() => handleTabChange(item.id)}
                  className={cn(
                    "w-full flex items-center justify-between px-4 py-3 rounded-md transition-all",
                    activeTab === item.id
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-background"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <item.icon size={18} className={activeTab === item.id ? "text-primary" : "text-muted-foreground"} />
                    <span className="font-medium">{item.label}</span>
                  </div>
                  {item.count !== null && (
                    <span className={cn(
                      "px-2 py-0.5 rounded-md text-xs font-semibold",
                      activeTab === item.id
                        ? "bg-primary/20 text-primary"
                        : "bg-subtle text-muted-foreground"
                    )}>
                      {item.count}
                    </span>
                  )}
                </motion.button>
              ))}
            </nav>

            {/* Tags Section */}
            <div className="py-4 border-t border-border">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Tags</h3>
                {/* Tagging files has no API yet, so the add button is honest about it. */}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 rounded-md"
                  disabled
                  title="Adding tags to files is coming soon"
                  aria-label="Add tag (coming soon)"
                >
                  <Plus size={14} className="text-muted-foreground" />
                </Button>
              </div>
              <div className="space-y-1">
                {availableTags.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">No tagged files in this view.</p>
                ) : availableTags.map((tag) => (
                  <button
                    key={tag.name}
                    type="button"
                    onClick={() => setTagFilter((current) => (current === tag.name ? null : tag.name))}
                    aria-pressed={tagFilter === tag.name}
                    title={tagFilter === tag.name ? "Show all files" : `Show only files tagged ${tag.name}`}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2 rounded-md transition-colors",
                      tagFilter === tag.name ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-background",
                    )}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: tag.color || "hsl(var(--muted-foreground))" }}
                    />
                    <span className="text-sm truncate">{tag.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Storage Info */}
            <div className="pt-4 border-t border-border">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Storage</h3>
                {storageTotal ? <span className="text-xs text-primary font-semibold">{storagePercentage}%</span> : null}
              </div>
              {storageTotal ? <Progress value={storagePercentage} className="h-2 mb-3" aria-label="Storage used" /> : null}
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{storageError ? "Storage info unavailable" : `${formatBytes(storageUsed)} used`}</span>
                {storageTotal ? <span className="text-muted-foreground">of {formatBytes(storageTotal)}</span> : null}
              </div>

              {/* Storage Breakdown */}
              {/* One row per type, so names like "Documents" never truncate in the narrow panel. */}
              <div className="mt-4 grid grid-cols-1 gap-1.5">
                {[
                  { label: "Documents", value: storage?.breakdown?.documents || 0, color: "hsl(var(--info))" },
                  { label: "Images", value: storage?.breakdown?.images || 0, color: "hsl(var(--primary))" },
                  { label: "Videos", value: storage?.breakdown?.videos || 0, color: "#EC4899" },
                  { label: "Other", value: storage?.breakdown?.other || 0, color: "hsl(var(--muted-foreground))" },
                ].map((item) => (
                  // The API gives bytes per category; show the size, and its share of what is used (NEW-038/039).
                  <div key={item.label} className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground" title={`${item.label}: ${formatBytes(item.value)}`}>
                    <span className="w-2 h-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="truncate">{item.label}</span>
                    <span className="ml-auto shrink-0 font-medium">{storageUsed > 0 ? `${Math.round((item.value / storageUsed) * 100)}%` : "0%"}</span>
                  </div>
                ))}
              </div>

              <Button
                variant="outline"
                onClick={() => navigate("/settings/billing")}
                className="w-full mt-4 rounded-md border-warning/30 text-warning hover:bg-warning/10 hover:border-warning"
              >
                <Zap size={14} className="mr-2" />
                Upgrade Storage
              </Button>
            </div>
          </aside>

          {/* Main Content */}
          <div className="file-manager-main card flex-1 flex flex-col overflow-hidden">
            {/* Mobile-only nav tabs + upload */}
            <div className="flex lg:hidden items-center gap-2 px-3 py-2 bg-card border-b border-border overflow-x-auto">
              <Button
                onClick={handleUploadClick}
                size="sm"
                className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md flex-shrink-0"
              >
                <Upload size={14} className="mr-1" />
                Upload
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCreateFolder(true)}
                disabled={Boolean(folderCreateBlockedReason)}
                title={folderCreateBlockedReason ?? undefined}
                className="rounded-md border-dashed flex-shrink-0"
              >
                <FolderPlus size={14} className="mr-1" />
                Folder
              </Button>
              <div className="h-5 w-px bg-border flex-shrink-0" />
              {[
                { id: "all", icon: HardDrive, label: "All" },
                { id: "recent", icon: Clock, label: "Recent" },
                { id: "starred", icon: Star, label: "Starred" },
                { id: "shared", icon: Share2, label: "Shared" },
                { id: "trash", icon: Trash2, label: "Trash" },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleTabChange(item.id)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap flex-shrink-0 transition-colors",
                    activeTab === item.id
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-background"
                  )}
                >
                  <item.icon size={14} />
                  {item.label}
                </button>
              ))}
            </div>

            {/* Toolbar */}
            <div className="file-manager-toolbar px-3 py-2 sm:px-6 sm:py-4 bg-card border-b border-border">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4">
                {/* Search */}
                <div className="relative flex-1 sm:max-w-md">
                  <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search files and folders..."
                    aria-label="Search files and folders"
                    className="h-11 pl-11 pr-4 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-white/10"
                      aria-label="Clear search"
                    >
                      <X size={14} className="text-muted-foreground" />
                    </button>
                  )}
                </div>

                {/* Bulk Actions */}
                <AnimatePresence>
                  {selectedItems.length > 0 && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="flex items-center gap-2 px-4 py-2 bg-primary/10 rounded-md"
                    >
                      <span className="text-sm font-medium text-primary">
                        {selectedItems.length} selected
                      </span>
                      <div className="h-4 w-px bg-primary/30" />
                      {!isTrashView ? (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-md text-primary"
                            onClick={() => void handleBulkDownload()}
                            disabled={selectedFiles.length === 0}
                            title={selectedFiles.length === 0 ? "Folders can't be downloaded; select files" : undefined}
                          >
                            <Download size={14} className="mr-1" />
                            Download
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-md text-primary"
                            onClick={() => { if (selectedFiles.length === 1) void handleShare(selectedFiles[0]); }}
                            disabled={selectedFiles.length !== 1 || selectedItems.length !== 1}
                            title={selectedFiles.length === 1 && selectedItems.length === 1 ? undefined : "Select one file to share its link"}
                          >
                            <Share2 size={14} className="mr-1" />
                            Share
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 rounded-md text-primary"
                          onClick={handleBulkRestore}
                        >
                          <RotateCcw size={14} className="mr-1" />
                          Restore
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 rounded-md text-[#af1d35] hover:text-[#961a2e] hover:bg-destructive/15 dark:text-destructive dark:hover:text-destructive"
                        onClick={() => setShowBulkDeleteConfirm(true)}
                      >
                        <Trash2 size={14} className="mr-1" />
                        {isTrashView ? "Delete Permanently" : "Delete"}
                      </Button>
                      <button
                        type="button"
                        onClick={() => setSelectedItems([])}
                        className="p-1 rounded-md hover:bg-primary/20"
                        aria-label="Clear selection"
                      >
                        <X size={14} className="text-primary" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* View & Sort Controls */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* Filter */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn("h-9 sm:h-10 rounded-md border-border", typeFilter !== "all" && "border-primary text-primary")}
                        aria-label={`Filter by file type: ${FILE_TYPE_FILTERS.find((f) => f.id === typeFilter)?.label}`}
                      >
                        <Filter size={16} className="sm:mr-2" />
                        <span className="hidden sm:inline">{typeFilter === "all" ? "Filter" : FILE_TYPE_FILTERS.find((f) => f.id === typeFilter)?.label}</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56 rounded-md">
                      <div className="p-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">File Type</p>
                        {FILE_TYPE_FILTERS.map((type) => (
                          <DropdownMenuItem key={type.id} onClick={() => setTypeFilter(type.id)} className="rounded-md justify-between">
                            {type.label}
                            {typeFilter === type.id && <Check size={14} className="text-primary" />}
                          </DropdownMenuItem>
                        ))}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Sort */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="h-9 sm:h-10 rounded-md border-border">
                        {sortOrder === "asc" ? <SortAsc size={16} /> : <SortDesc size={16} />}
                        <span className="ml-2 capitalize hidden sm:inline">{sortBy}</span>
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48 rounded-md">
                      {[
                        { id: "modified", label: "Date Modified" },
                        { id: "name", label: "Name" },
                        { id: "size", label: "Size" },
                      ].map((option) => (
                        <DropdownMenuItem
                          key={option.id}
                          onClick={() => {
                            if (sortBy === option.id) {
                              setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                            } else {
                              setSortBy(option.id);
                              setSortOrder("desc");
                            }
                          }}
                          className="rounded-md justify-between"
                        >
                          {option.label}
                          {sortBy === option.id && (
                            <Check size={14} className="text-primary" />
                          )}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* View Toggle */}
                  <div className="flex items-center p-1 bg-subtle rounded-md">
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      aria-label="Grid view"
                      aria-pressed={viewMode === "grid"}
                      className={cn(
                        "p-2 rounded-md transition-all",
                        viewMode === "grid"
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <LayoutGrid size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      aria-label="List view"
                      aria-pressed={viewMode === "list"}
                      className={cn(
                        "p-2 rounded-md transition-all",
                        viewMode === "list"
                          ? "bg-card text-primary shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <List size={18} />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* File Content Area */}
            <div className="file-manager-content flex-1 overflow-y-auto p-3 sm:p-6" aria-busy={loading}>
              {loadError ? (
                <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4">
                  <AlertCircle size={18} className="text-[#af1d35] dark:text-destructive flex-shrink-0" />
                  <p className="flex-1 min-w-0 text-sm text-foreground">{loadError}</p>
                  <Button variant="outline" size="sm" className="rounded-md" onClick={() => void loadData()} disabled={loading}>
                    <RefreshCw size={14} className={cn("mr-2", loading && "animate-spin")} />
                    Retry
                  </Button>
                </div>
              ) : null}

              {(tagFilter || typeFilter !== "all") ? (
                <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span>
                    Showing {typeFilter !== "all" ? FILE_TYPE_FILTERS.find((f) => f.id === typeFilter)?.label.toLowerCase() : "files"}
                    {tagFilter ? ` tagged "${tagFilter}"` : ""}
                  </span>
                  <Button variant="ghost" size="sm" className="h-7 rounded-md" onClick={() => { setTypeFilter("all"); setTagFilter(null); }}>
                    <X size={12} className="mr-1" /> Clear filters
                  </Button>
                </div>
              ) : null}

              {loading && folders.length === 0 && files.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4" role="status">
                  <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-muted-foreground text-sm">Loading files...</p>
                </div>
              ) : null}

              {/* Folders Section */}
              {filteredFolders.length > 0 && (
                <div className="mb-8">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold text-foreground">Folders</h2>
                    <span className="text-sm text-muted-foreground">{filteredFolders.length} folders</span>
                  </div>

                  {viewMode === "grid" ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-4">
                      {filteredFolders.map((folder, index) => (
                        <FolderCard
                          key={folder.id}
                          folder={folder}
                          isSelected={selectedItems.includes(folder.id)}
                          onSelect={() => handleSelectItem(folder.id)}
                          onOpen={() => handleOpenFolder(folder)}
                          onStar={() => handleToggleStar(folder)}
                          onRename={() => setRenameItem(folder)}
                          onMove={() => setMoveItem(folder)}
                          onRestore={() => handleRestore(folder)}
                          onDelete={() => handleDeleteConfirm(folder)}
                          viewMode={viewMode}
                          inTrash={isTrashView}
                          delay={index * 0.05}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredFolders.map((folder, index) => (
                        <FolderCard
                          key={folder.id}
                          folder={folder}
                          isSelected={selectedItems.includes(folder.id)}
                          onSelect={() => handleSelectItem(folder.id)}
                          onOpen={() => handleOpenFolder(folder)}
                          onStar={() => handleToggleStar(folder)}
                          onRename={() => setRenameItem(folder)}
                          onMove={() => setMoveItem(folder)}
                          onRestore={() => handleRestore(folder)}
                          onDelete={() => handleDeleteConfirm(folder)}
                          viewMode={viewMode}
                          inTrash={isTrashView}
                          delay={index * 0.03}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Files Section */}
              {filteredFiles.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold text-foreground">Files</h2>
                    <span className="text-sm text-muted-foreground">{filteredFiles.length} files</span>
                  </div>

                  {viewMode === "grid" ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,200px),1fr))] gap-4">
                      {filteredFiles.map((file, index) => (
                        <FileCard
                          key={file.id}
                          file={file}
                          isSelected={selectedItems.includes(file.id)}
                          onSelect={() => handleSelectItem(file.id)}
                          onOpen={() => handleOpenFile(file)}
                          onStar={() => handleToggleStar(file)}
                          onShare={() => handleShare(file)}
                          onDownload={() => handleDownload(file)}
                          onRename={() => setRenameItem(file)}
                          onMove={() => setMoveItem(file)}
                          onRestore={() => handleRestore(file)}
                          onDelete={() => handleDeleteConfirm(file)}
                          viewMode={viewMode}
                          inTrash={isTrashView}
                          delay={index * 0.05}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredFiles.map((file, index) => (
                        <FileCard
                          key={file.id}
                          file={file}
                          isSelected={selectedItems.includes(file.id)}
                          onSelect={() => handleSelectItem(file.id)}
                          onOpen={() => handleOpenFile(file)}
                          onStar={() => handleToggleStar(file)}
                          onShare={() => handleShare(file)}
                          onDownload={() => handleDownload(file)}
                          onRename={() => setRenameItem(file)}
                          onMove={() => setMoveItem(file)}
                          onRestore={() => handleRestore(file)}
                          onDelete={() => handleDeleteConfirm(file)}
                          viewMode={viewMode}
                          inTrash={isTrashView}
                          delay={index * 0.03}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Empty State */}
              {!loading && !(loadError && folders.length === 0 && files.length === 0) && filteredFolders.length === 0 && filteredFiles.length === 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center py-20"
                >
                  <div className="w-24 h-24 rounded-card bg-subtle flex items-center justify-center mb-6">
                    <Folder size={48} className="text-muted-foreground" />
                  </div>
                  <h3 className="text-xl font-semibold text-foreground mb-2">No files found</h3>
                  <p className="text-muted-foreground text-center max-w-md mb-6">
                    {isTrashView
                      ? "Trash is empty. Permanently deleted items disappear from here."
                      : searchTerm
                      ? `No files match "${searchTerm}". Try a different search term.`
                      : tagFilter || typeFilter !== "all"
                      ? "No files match the current filters."
                      : activeTab === "shared"
                      ? "No files have a share link yet. Use Share on a file to create one."
                      : activeTab === "starred"
                      ? "Nothing is starred yet."
                      : activeTab === "recent"
                      ? "No recent files yet."
                      : "This folder is empty. Upload files or create a new folder to get started."}
                  </p>
                  {!isTrashView ? (
                    <div className="flex gap-3">
                      <Button
                        onClick={handleUploadClick}
                        className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
                      >
                        <Upload size={16} className="mr-2" />
                        Upload Files
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setShowCreateFolder(true)}
                        disabled={Boolean(folderCreateBlockedReason)}
                        title={folderCreateBlockedReason ?? undefined}
                        className="rounded-md"
                      >
                        <FolderPlus size={16} className="mr-2" />
                        New Folder
                      </Button>
                    </div>
                  ) : null}
                </motion.div>
              )}
            </div>
          </div>
        </div>
      </main>
    </TplPage>

      {/* Upload Progress */}
      <AnimatePresence>
        {uploadingFiles.length > 0 && (
          <UploadProgress
            files={uploadingFiles}
            onCancel={cancelUpload}
            onClose={closeUploadPanel}
          />
        )}
      </AnimatePresence>

      {/* Create Folder Dialog */}
      <CreateFolderDialog
        isOpen={showCreateFolder}
        onClose={() => setShowCreateFolder(false)}
        onCreate={handleCreateFolder}
      />

      {/* Share Dialog */}
      <ShareDialog
        isOpen={showShareDialog}
        onClose={() => {
          setShowShareDialog(false);
          setShareItem(null);
        }}
        item={shareItem}
        onRevoke={handleRevokeShare}
      />

      {/* Rename Dialog */}
      <RenameDialog item={renameItem} onClose={() => setRenameItem(null)} onRename={handleRename} />

      {/* Move Dialog */}
      <MoveDialog item={moveItem} onClose={() => setMoveItem(null)} onMove={handleMove} />

      {/* File Preview Dialog */}
      <FilePreviewDialog
        isOpen={showPreview}
        onClose={() => {
          setShowPreview(false);
          setPreviewFile(null);
        }}
        file={previewFile}
        onDownload={() => {
          if (previewFile) handleDownload(previewFile);
        }}
      />

      {/* Bulk Delete Confirmation */}
      <AlertDialog open={showBulkDeleteConfirm} onOpenChange={setShowBulkDeleteConfirm}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">
              {isTrashView
                ? `Permanently delete ${selectedItems.length} item(s)?`
                : `Delete ${selectedItems.length} item(s)?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isTrashView
                ? `The ${selectedItems.length} selected item(s) will be permanently deleted. This action cannot be undone.`
                : `The ${selectedItems.length} selected item(s) will be moved to trash. You can restore them from the trash.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setShowBulkDeleteConfirm(false);
                void handleBulkDelete();
              }}
              className="bg-[#af1d35] hover:bg-[#961a2e] text-white rounded-md"
            >
              <Trash2 size={16} className="mr-2" />
              {isTrashView ? "Delete Permanently" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">
              {isTrashView ? `Delete ${deleteItem?.type} permanently?` : `Delete ${deleteItem?.type}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isTrashView
                ? `Are you sure you want to permanently delete "${deleteItem?.name}"? This action cannot be undone.`
                : `Are you sure you want to delete "${deleteItem?.name}"? This action can be undone from the trash.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-[#af1d35] hover:bg-[#961a2e] text-white rounded-md"
            >
              <Trash2 size={16} className="mr-2" />
              {isTrashView ? "Delete Permanently" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default FileManagerPage;
