import path from 'path';
import { config } from '../../config';

/** Most attachments one outgoing email (uploaded + forwarded) may carry. */
export const MAX_EMAIL_ATTACHMENTS = 10;

/** Per-file size cap shared by uploaded and forwarded email attachments. */
export const MAX_EMAIL_ATTACHMENT_BYTES = Math.max(Number(config.upload?.maxFileSize) || 0, 50 * 1024 * 1024);

const BLOCKED_EXTENSIONS = new Set([
    '.exe', '.bat', '.cmd', '.sh', '.ps1', '.msi', '.dll', '.com', '.vbs',
    '.js', '.jar', '.scr', '.pif', '.hta', '.cpl', '.inf', '.reg',
]);

export function isBlockedEmailAttachmentName(fileName: string): boolean {
    return BLOCKED_EXTENSIONS.has(path.extname(fileName || '').toLowerCase());
}
