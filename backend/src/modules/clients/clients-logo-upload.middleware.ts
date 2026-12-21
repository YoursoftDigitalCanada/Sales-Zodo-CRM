import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { randomUUID as uuidv4 } from 'crypto';
import { Request } from 'express';
import { config } from '../../config';

/** Folder (under the tenant's upload directory) that holds organization logos. */
export const CLIENT_LOGO_FOLDER = 'client-logos';

const MAX_CLIENT_LOGO_SIZE = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const EXTENSIONS: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
};

const storage = multer.diskStorage({
    destination: (req: Request, _file, cb) => {
        const tenantId = (req as Request & { context?: { tenantId?: string } }).context?.tenantId || 'unknown';
        const uploadDir = path.resolve(config.upload.uploadPath, tenantId, CLIENT_LOGO_FOLDER);
        fs.mkdirSync(uploadDir, { recursive: true });
        cb(null, uploadDir);
    },
    // The extension comes from the checked MIME type, never from the client's file name.
    filename: (_req, file, cb) => cb(null, `${uuidv4()}${EXTENSIONS[file.mimetype] || '.png'}`),
});

export const uploadClientLogo = multer({
    storage,
    fileFilter: (_req, file, cb) => {
        if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
            cb(new Error('Only PNG, JPG or WEBP logos are allowed'));
            return;
        }
        cb(null, true);
    },
    limits: { fileSize: MAX_CLIENT_LOGO_SIZE },
}).single('logo');
