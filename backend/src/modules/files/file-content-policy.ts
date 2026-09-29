import path from 'path';

const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.msi', '.dll', '.com', '.vbs',
  '.js', '.mjs', '.cjs', '.jar', '.scr', '.pif', '.hta', '.cpl', '.inf', '.reg',
  '.html', '.htm', '.xhtml', '.shtml', '.svg', '.svgz', '.xml', '.mhtml', '.mht',
  '.php', '.phtml', '.asp', '.aspx', '.jsp', '.cgi', '.py', '.rb', '.pl',
]);

const BLOCKED_MIME_TYPES = new Set([
  'text/html', 'image/svg+xml', 'application/xhtml+xml', 'application/xml',
  'text/xml', 'application/javascript', 'text/javascript', 'application/ecmascript',
  'text/ecmascript', 'application/x-shockwave-flash', 'application/postscript',
]);

const PREVIEW_MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8',
  '.json': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

export function isBlockedUploadType(fileName: string, declaredMime: string): boolean {
  const extension = path.extname(fileName).toLowerCase();
  const mime = declaredMime.split(';', 1)[0].trim().toLowerCase();
  return BLOCKED_EXTENSIONS.has(extension)
    || BLOCKED_MIME_TYPES.has(mime)
    || mime.endsWith('+xml');
}

export function safePreviewMime(fileName: string, declaredMime: string): string | null {
  if (isBlockedUploadType(fileName, declaredMime)) return null;
  return PREVIEW_MIME_BY_EXTENSION[path.extname(fileName).toLowerCase()] || null;
}

export function safeDownloadMime(fileName: string, declaredMime: string): string {
  return isBlockedUploadType(fileName, declaredMime) ? 'application/octet-stream' : declaredMime;
}
