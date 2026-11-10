import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { MAX_LEAD_IMPORT_BYTES } from './lead-import-file.service';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LEAD_IMPORT_BYTES, files: 1, fields: 0 },
}).single('file');

export function uploadLeadImportPreview(req: Request, res: Response, next: NextFunction): void {
  upload(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return next(new BadRequestError('Lead import files must be 10 MB or smaller.', 'LEAD_IMPORT_FILE_TOO_LARGE'));
    }
    return next(new BadRequestError('Upload one CSV, JSON, XLSX, or PDF file using the file field.', 'INVALID_LEAD_IMPORT_UPLOAD'));
  });
}
