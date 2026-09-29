import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomUUID as uuidv4 } from 'crypto';
import { Request } from 'express';
import { config } from '../../config';
import { isBlockedUploadType } from '../../modules/files/file-content-policy';

const MAX_FILE_SIZE = config.upload.maxFileSize;

// Tenant-scoped disk storage
const storage = multer.diskStorage({
    destination: (req: Request, _file, cb) => {
        const tenantId = (req as any).context?.tenantId;
        if (typeof tenantId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(tenantId)) {
            cb(new Error('Authenticated tenant context is required for file uploads'), '');
            return;
        }
        const uploadDir = path.resolve(config.upload.uploadPath, tenantId);
        
        // Create directory if it doesn't exist
        fs.mkdirSync(uploadDir, { recursive: true });
        cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
        const uniqueId = uuidv4();
        const ext = path.extname(file.originalname).toLowerCase();
        const safeName = file.originalname
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .substring(0, 100);
        cb(null, `${uniqueId}-${safeName}`);
    },
});

// Reject active content before it reaches tenant storage.
const fileFilter = (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (isBlockedUploadType(file.originalname, file.mimetype)) {
        cb(new Error('Active or executable file types are not allowed'));
        return;
    }
    cb(null, true);
};

// Single file upload middleware
export const uploadSingle = multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_FILE_SIZE },
}).single('file');

// Multiple file upload middleware (max 10 at once)
export const uploadMultiple = multer({
    storage,
    fileFilter,
    limits: { fileSize: MAX_FILE_SIZE },
}).array('files', 10);
