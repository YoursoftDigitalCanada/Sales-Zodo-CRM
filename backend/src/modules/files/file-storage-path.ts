import fs from 'fs';
import path from 'path';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { config } from '../../config';

const UPLOAD_ROOT = path.resolve(config.upload.uploadPath);

function canonicalizeExistingPath(filePath: string): string {
    return fs.existsSync(filePath) ? fs.realpathSync(filePath) : filePath;
}

function isContainedBy(root: string, candidate: string): boolean {
    const relative = path.relative(root, candidate);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

/**
 * Resolve a stored physical file path and prove it belongs to this tenant's
 * upload directory. Existing paths are resolved through symlinks as well.
 */
export function resolveTenantUploadPath(storedPath: string, tenantId: string): string {
    const tenantRoot = path.resolve(UPLOAD_ROOT, tenantId);
    const absolutePath = path.resolve(storedPath);

    if (!isContainedBy(UPLOAD_ROOT, tenantRoot)) {
        throw new ForbiddenError('Invalid tenant upload directory');
    }

    if (!isContainedBy(tenantRoot, absolutePath)) {
        throw new ForbiddenError('File path is outside the tenant upload directory');
    }

    const canonicalUploadRoot = canonicalizeExistingPath(UPLOAD_ROOT);
    const canonicalTenantRoot = canonicalizeExistingPath(tenantRoot);
    const canonicalPath = canonicalizeExistingPath(absolutePath);

    if (!isContainedBy(canonicalUploadRoot, canonicalTenantRoot)) {
        throw new ForbiddenError('Invalid tenant upload directory');
    }

    if (!isContainedBy(canonicalTenantRoot, canonicalPath)) {
        throw new ForbiddenError('File path is outside the tenant upload directory');
    }

    return canonicalPath;
}
