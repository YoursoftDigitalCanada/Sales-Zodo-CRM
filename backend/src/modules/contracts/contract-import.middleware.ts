import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { BadRequestError } from '../../common/errors/HttpErrors';

export const MAX_CONTRACT_IMPORT_BYTES = 10 * 1024 * 1024;

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_CONTRACT_IMPORT_BYTES, files: 1, fields: 0 },
}).single('file');

export function uploadContractDraft(req: Request, res: Response, next: NextFunction): void {
    upload(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return next(new BadRequestError('Contract files must be 10 MB or smaller.', 'CONTRACT_FILE_TOO_LARGE'));
        }
        return next(new BadRequestError('Upload one PDF, DOCX, or UTF-8 TXT file using the file field.', 'INVALID_CONTRACT_UPLOAD'));
    });
}
