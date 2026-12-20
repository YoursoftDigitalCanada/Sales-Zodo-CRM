import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { randomUUID as uuidv4 } from 'crypto';
import { Request } from 'express';
import { config } from '../../config';
import { MAX_EMAIL_ATTACHMENTS, MAX_EMAIL_ATTACHMENT_BYTES, isBlockedEmailAttachmentName } from './emails-attachment-limits';

const storage = multer.diskStorage({
    destination: (req: Request, _file, cb) => {
        const tenantId = (req as any).context?.tenantId || 'unknown';
        const uploadDir = path.resolve(config.upload.uploadPath, tenantId, 'emails');

        fs.mkdirSync(uploadDir, { recursive: true });
        cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
        const uniqueId = uuidv4();
        const ext = path.extname(file.originalname).toLowerCase();
        const safeName = (file.originalname || 'attachment')
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .substring(0, 100);
        cb(null, `${uniqueId}-${safeName || `attachment${ext}`}`);
    },
});

const fileFilter = (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (isBlockedEmailAttachmentName(file.originalname)) {
        cb(new Error(`File type ${ext} is not allowed for security reasons`));
        return;
    }

    cb(null, true);
};

export const uploadEmailAttachments = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: MAX_EMAIL_ATTACHMENT_BYTES,
        files: MAX_EMAIL_ATTACHMENTS,
    },
}).array('attachments', MAX_EMAIL_ATTACHMENTS);
