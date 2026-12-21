import api from "@/lib/axios";

export interface DocumentCategory {
  id: string;
  name: string;
  color?: string | null;
  isSystem: boolean;
}

export interface BusinessDocument {
  id: string;
  fileId: string;
  name: string;
  originalName: string;
  mimeType: string;
  type: string;
  size: number;
  extension?: string | null;
  folderId?: string | null;
  folder?: { id: string; name: string } | null;
  category?: DocumentCategory | null;
  categoryId?: string | null;
  description?: string | null;
  version: number;
  linkedEntityType?: string | null;
  linkedEntityId?: string | null;
  visibleToClient: boolean;
  requiresSignature: boolean;
  expiresAt?: string | null;
  tags: Array<{ id: string; name: string; color?: string | null }>;
  isStarred: boolean;
  isShared: boolean;
  shareLink?: string | null;
  shareExpiresAt?: string | null;
  uploadedById?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentsResponse {
  data: BusinessDocument[];
  meta: { page: number; limit: number; total: number; totalPages: number; hasNextPage?: boolean; hasPrevPage?: boolean };
}

export interface DocumentPreview {
  url: string;
  kind: "image" | "pdf";
}

const INLINE_IMAGE_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif",
  "image/apng", "image/bmp", "image/x-icon", "image/vnd.microsoft.icon",
]);

function hasPreviewSignature(mimeType: string, bytes: Uint8Array): boolean {
  const matches = (offset: number, signature: number[]) => signature.every((byte, index) => bytes[offset + index] === byte);
  const ascii = (offset: number, value: string) => matches(offset, [...value].map((character) => character.charCodeAt(0)));

  if (mimeType === "application/pdf") return ascii(0, "%PDF-");
  if (mimeType === "image/png" || mimeType === "image/apng") return matches(0, [137, 80, 78, 71, 13, 10, 26, 10]);
  if (mimeType === "image/jpeg") return matches(0, [255, 216, 255]);
  if (mimeType === "image/gif") return ascii(0, "GIF87a") || ascii(0, "GIF89a");
  if (mimeType === "image/webp") return ascii(0, "RIFF") && ascii(8, "WEBP");
  if (mimeType === "image/avif") return ascii(4, "ftyp") && (ascii(8, "avif") || ascii(8, "avis"));
  if (mimeType === "image/bmp") return ascii(0, "BM");
  if (mimeType === "image/x-icon" || mimeType === "image/vnd.microsoft.icon") return matches(0, [0, 0, 1, 0]);
  return false;
}

function readPreviewHeader(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob.slice(0, 16));
  });
}

function extract<T>(res: any): T {
  return res.data?.data ?? res.data ?? res;
}

export async function getDocuments(params?: Record<string, unknown>): Promise<DocumentsResponse> {
  const res = await api.get("/documents", { params });
  return { data: res.data?.data || [], meta: res.data?.meta || { page: 1, limit: 50, total: 0, totalPages: 0 } };
}

export interface DocumentStats {
  count: number;
  size: number;
  shared: number;
  starred: number;
}

/** Totals across every document that matches the filters (not just the loaded page). */
export async function getDocumentStats(params?: Record<string, unknown>): Promise<DocumentStats> {
  const res = await api.get("/documents/stats", { params });
  const stats = extract<Partial<DocumentStats>>(res) || {};
  return {
    count: Number(stats.count || 0),
    size: Number(stats.size || 0),
    shared: Number(stats.shared || 0),
    starred: Number(stats.starred || 0),
  };
}

export async function getDocument(id: string): Promise<BusinessDocument> {
  const res = await api.get(`/documents/${id}`);
  return extract<BusinessDocument>(res);
}

export async function uploadDocument(file: File, data: Record<string, unknown> = {}, onProgress?: (pct: number) => void, signal?: AbortSignal): Promise<BusinessDocument> {
  const formData = new FormData();
  formData.append("file", file);
  Object.entries(data).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") formData.append(key, String(value));
  });
  const res = await api.post("/documents/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    signal,
    onUploadProgress: (event) => {
      if (onProgress && event.total) onProgress(Math.round((event.loaded * 100) / event.total));
    },
  });
  return extract<BusinessDocument>(res);
}

export async function updateDocument(id: string, data: Record<string, unknown>): Promise<BusinessDocument> {
  const res = await api.put(`/documents/${id}`, data);
  return extract<BusinessDocument>(res);
}

export async function deleteDocument(id: string): Promise<void> {
  await api.delete(`/documents/${id}`);
}

export async function shareDocument(id: string, expiresInHours?: number): Promise<BusinessDocument> {
  const res = await api.post(`/documents/${id}/share`, { expiresInHours });
  return extract<BusinessDocument>(res);
}

export async function revokeDocumentShare(id: string): Promise<BusinessDocument> {
  const res = await api.delete(`/documents/${id}/share`);
  return extract<BusinessDocument>(res);
}

export async function linkDocument(id: string, linkedEntityType: string, linkedEntityId: string): Promise<BusinessDocument> {
  const res = await api.post(`/documents/${id}/link`, { linkedEntityType, linkedEntityId });
  return extract<BusinessDocument>(res);
}

export async function unlinkDocument(id: string): Promise<BusinessDocument> {
  const res = await api.delete(`/documents/${id}/link`);
  return extract<BusinessDocument>(res);
}

export async function getDocumentCategories(): Promise<DocumentCategory[]> {
  const res = await api.get("/documents/categories");
  const payload = extract<any>(res);
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.data) ? payload.data : [];
}

export async function createDocumentCategory(data: { name: string; color?: string }): Promise<DocumentCategory> {
  const res = await api.post("/documents/categories", data);
  return extract<DocumentCategory>(res);
}

export async function createDocumentFolder(data: { name: string; parentId?: string | null }) {
  const res = await api.post("/documents/folders", data);
  return extract<{ id: string; name: string; parentId?: string | null }>(res);
}

export async function getDocumentFolders(params?: Record<string, unknown>) {
  const res = await api.get("/documents/folders", { params });
  const payload = extract<any>(res);
  return Array.isArray(payload) ? payload : payload?.data || [];
}

export function getDocumentPreviewUrl(id: string): string {
  return `${api.defaults.baseURL}/documents/${id}/preview`;
}

export function getDocumentDownloadUrl(id: string): string {
  return `${api.defaults.baseURL}/documents/${id}/download`;
}

export async function fetchDocumentPreview(id: string): Promise<DocumentPreview | null> {
  const res = await api.get(`/documents/${id}/preview`, { responseType: "blob" });
  const contentType = res.headers["content-type"];
  const mimeType = typeof contentType === "string" ? contentType.split(";", 1)[0].trim().toLowerCase() : "";
  const kind = mimeType === "application/pdf" ? "pdf" : INLINE_IMAGE_TYPES.has(mimeType) ? "image" : null;
  if (!kind) return null;

  const blob = new Blob([res.data], { type: mimeType });
  if (!hasPreviewSignature(mimeType, await readPreviewHeader(blob))) return null;
  return { url: window.URL.createObjectURL(blob), kind };
}

export async function fetchDocumentPreviewBlob(id: string): Promise<string> {
  const preview = await fetchDocumentPreview(id);
  if (!preview) throw new Error("Preview is unavailable for this file type");
  return preview.url;
}

export async function downloadDocument(id: string, fileName: string): Promise<void> {
  const res = await api.get(`/documents/${id}/download`, { responseType: "blob" });
  const contentType = res.headers["content-type"];
  const blob = new Blob([res.data], { type: typeof contentType === "string" ? contentType : "application/octet-stream" });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export function getDocumentShareUrl(shareLink: string): string {
  return `${api.defaults.baseURL}/public/files/${shareLink}/download`;
}
