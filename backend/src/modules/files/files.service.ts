import { filesRepository } from './files.repository';
import { UploadFileDto, UpdateFileDto, FileQueryDto, toFileResponseDto, StorageAnalyticsDto } from './files.dto';
import { NotFoundError, ForbiddenError, BadRequestError, ConflictError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { prisma } from '../../config/database';
import { activityLogger } from '../../common/services/activity-logger.service';
import { eventBus } from '../../common/events/event-bus';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { resolveTenantUploadPath } from './file-storage-path';
import { isBlockedUploadType, safeDownloadMime, safePreviewMime } from './file-content-policy';

// No per-tenant storage quota is configured or enforced yet; 0 tells the app "no limit set"
// instead of showing usage against an invented 10 GB.
const NO_STORAGE_LIMIT = 0;

export class FilesService {
    private async ensureNotContractEvidence(tenantId: string, fileIds: string[]) {
        if (fileIds.length === 0) return;
        const contract = await prisma.contract.findFirst({
            where: {
                tenantId,
                OR: [
                    { sentFileId: { in: fileIds } },
                    { signedFileId: { in: fileIds } },
                ],
            },
            select: { id: true },
        });
        if (contract) throw new ConflictError('This file is part of a sent or signed contract and cannot be deleted.');
    }

    private async validateUploadLinks(
        tenantId: string,
        opts?: {
            folderId?: string | null;
            projectId?: string | null;
            clientId?: string | null;
            leadId?: string | null;
            quoteId?: string | null;
        },
    ) {
        if (opts?.folderId) {
            const folder = await prisma.folder.findFirst({ where: { id: opts.folderId, tenantId, deletedAt: null }, select: { id: true } });
            if (!folder) throw new ForbiddenError('Folder does not belong to this tenant');
        }

        if (opts?.projectId) {
            const deal = await prisma.project.findFirst({ where: { id: opts.projectId, tenantId }, select: { id: true } });
            if (!deal) throw new ForbiddenError('Deal does not belong to this tenant');
        }

        if (opts?.clientId) {
            const client = await prisma.client.findFirst({ where: { id: opts.clientId, tenantId }, select: { id: true } });
            if (!client) throw new ForbiddenError('Company does not belong to this tenant');
        }

        if (opts?.leadId) {
            const lead = await prisma.lead.findFirst({ where: { id: opts.leadId, tenantId }, select: { id: true } });
            if (!lead) throw new ForbiddenError('Lead does not belong to this tenant');
        }

        if (opts?.quoteId) {
            const quote = await prisma.quote.findFirst({ where: { id: opts.quoteId, tenantId }, select: { id: true } });
            if (!quote) throw new ForbiddenError('Proposal does not belong to this tenant');
        }
    }

    // ── UPLOAD ──
    async upload(
        tenantId: string,
        file: Express.Multer.File,
        opts?: { folderId?: string; projectId?: string; clientId?: string; leadId?: string; quoteId?: string; uploadedById?: string | null },
    ) {
        let registered = false;
        try {
            if (isBlockedUploadType(file.originalname, file.mimetype)) {
                throw new BadRequestError('Active or executable file types are not allowed');
            }
            await this.validateUploadLinks(tenantId, opts);

            const storagePath = resolveTenantUploadPath(file.path, tenantId);
            const fileBuffer = fs.readFileSync(storagePath);
            const checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

            const data: UploadFileDto = {
                name: file.originalname,
                originalName: file.originalname,
                mimeType: file.mimetype,
                size: file.size,
                path: storagePath,
                extension: path.extname(file.originalname).toLowerCase() || null,
                folderId: opts?.folderId || null,
                projectId: opts?.projectId || null,
                clientId: opts?.clientId || null,
                leadId: opts?.leadId || null,
                quoteId: opts?.quoteId || null,
                uploadedById: opts?.uploadedById || null,
                checksum,
            };

            const saved = await filesRepository.create(tenantId, data);
            registered = true;
            const dto = toFileResponseDto(saved);

            activityLogger.log({
                tenantId, entityType: 'File', entityId: dto.id,
                action: 'CREATE', module: 'files',
                description: `Uploaded file "${dto.name}" (${formatBytes(dto.size)})`,
                metadata: { fileName: dto.name, mimeType: dto.mimeType, size: dto.size, checksum },
            });

            eventBus.emit('file.uploaded', { tenantId, fileId: dto.id, fileName: dto.name, mimeType: dto.mimeType });
            return dto;
        } catch (error) {
            if (!registered) {
                try {
                    const failedUploadPath = resolveTenantUploadPath(file.path, tenantId);
                    if (fs.existsSync(failedUploadPath)) fs.unlinkSync(failedUploadPath);
                } catch {
                    // Never touch paths that fail tenant containment checks.
                }
            }
            throw error;
        }
    }

    // Internal-only registration for files written by trusted server flows.
    async create(tenantId: string, data: UploadFileDto) {
        await this.validateUploadLinks(tenantId, data);
        const isVirtualDirectory = data.mimeType === 'application/x-directory';
        const storagePath = isVirtualDirectory ? data.path : resolveTenantUploadPath(data.path, tenantId);

        if (!isVirtualDirectory && !fs.existsSync(storagePath)) {
            throw new NotFoundError('Generated file no longer exists on disk', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        const file = await filesRepository.create(tenantId, { ...data, path: storagePath });
        return toFileResponseDto(file);
    }

    // ── READ ──
    async getById(id: string, tenantId: string) {
        const file = await filesRepository.findById(id, tenantId);
        if (!file) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toFileResponseDto(file);
    }

    async getMany(tenantId: string, query: FileQueryDto) {
        const { data, total } = await filesRepository.findMany(tenantId, query);
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(toFileResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async getRecent(tenantId: string) {
        const files = await filesRepository.findRecent(tenantId, 30);
        return files.map(toFileResponseDto);
    }

    async getStarred(tenantId: string) {
        const files = await filesRepository.findStarred(tenantId);
        return files.map(toFileResponseDto);
    }

    async getTrash(tenantId: string) {
        const files = await filesRepository.findTrashed(tenantId);
        return files.map(toFileResponseDto);
    }

    // ── DOWNLOAD ──
    private async resolveDownload(id: string, tenantId: string): Promise<{ filePath: string; fileName: string; mimeType: string }> {
        const file = await filesRepository.findById(id, tenantId);
        if (!file) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const filePath = resolveTenantUploadPath(file.path, tenantId);

        // Validate file exists on disk
        if (!fs.existsSync(filePath)) {
            throw new NotFoundError('File no longer exists on disk', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'UPDATE', module: 'files',
            description: `Downloaded file "${file.name}"`,
        });

        return { filePath, fileName: file.originalName, mimeType: file.mimeType };
    }

    async download(id: string, tenantId: string): Promise<{ filePath: string; fileName: string; mimeType: string }> {
        const file = await this.resolveDownload(id, tenantId);
        return { ...file, mimeType: safeDownloadMime(file.fileName, file.mimeType) };
    }

    async preview(id: string, tenantId: string): Promise<{ filePath: string; fileName: string; mimeType: string }> {
        const file = await this.resolveDownload(id, tenantId);
        const mimeType = safePreviewMime(file.fileName, file.mimeType);
        if (!mimeType) throw new BadRequestError('File type cannot be previewed safely');
        return { ...file, mimeType };
    }

    // ── DOWNLOAD BY SHARE LINK ──
    async downloadByShareLink(shareLink: string): Promise<{ filePath: string; fileName: string; mimeType: string }> {
        const file = await filesRepository.findByShareLink(shareLink);
        if (!file) throw new NotFoundError('Shared file not found or link expired', ErrorCodes.RESOURCE_NOT_FOUND);

        if (!file.isShared) {
            throw new ForbiddenError('Share link is disabled');
        }

        // Check expiry
        if (file.shareExpiresAt && new Date() > file.shareExpiresAt) {
            throw new ForbiddenError('Share link has expired');
        }

        const filePath = resolveTenantUploadPath(file.path, file.tenantId);
        if (!fs.existsSync(filePath)) {
            throw new NotFoundError('File no longer exists', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        return { filePath, fileName: file.originalName, mimeType: safeDownloadMime(file.originalName, file.mimeType) };
    }

    // ── UPDATE ──
    async update(id: string, tenantId: string, data: UpdateFileDto) {
        const existing = await filesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const file = await filesRepository.update(id, tenantId, data);
        const dto = toFileResponseDto(file);

        activityLogger.log({
            tenantId, entityType: 'File', entityId: dto.id,
            action: 'UPDATE', module: 'files',
            description: `Updated file "${dto.name}"`,
            metadata: { updatedFields: Object.keys(data) },
        });
        return dto;
    }

    // ── STAR ──
    async toggleStar(id: string, tenantId: string) {
        const file = await filesRepository.toggleStar(id, tenantId);
        return toFileResponseDto(file);
    }

    // ── MOVE ──
    async move(id: string, tenantId: string, folderId: string | null) {
        const file = await filesRepository.moveToFolder(id, tenantId, folderId);
        const dto = toFileResponseDto(file);

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'UPDATE', module: 'files',
            description: `Moved file "${dto.name}" to ${folderId ? `folder` : 'root'}`,
            metadata: { folderId },
        });
        return dto;
    }

    // ── COPY ──
    async copy(id: string, tenantId: string, opts?: { folderId?: string | null; name?: string }) {
        const existing = await filesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);

        await this.validateUploadLinks(tenantId, { folderId: opts?.folderId });

        const sourcePath = resolveTenantUploadPath(existing.path, tenantId);
        if (!fs.existsSync(sourcePath)) {
            throw new NotFoundError('File no longer exists on disk', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        // Copy file on disk
        const ext = path.extname(sourcePath);
        const newDir = path.dirname(sourcePath);
        const newPath = resolveTenantUploadPath(path.join(newDir, `${crypto.randomUUID()}${ext}`), tenantId);
        fs.copyFileSync(sourcePath, newPath);

        const copyData: UploadFileDto = {
            name: opts?.name || `Copy of ${existing.name}`,
            originalName: existing.originalName,
            mimeType: existing.mimeType,
            size: Number(existing.size),
            path: newPath,
            extension: existing.extension,
            folderId: opts?.folderId !== undefined ? opts.folderId : existing.folderId,
            checksum: existing.checksum,
        };

        const copied = await filesRepository.create(tenantId, copyData);
        return toFileResponseDto(copied);
    }

    // ── SHARE ──
    async createShareLink(id: string, tenantId: string, expiresInHours?: number) {
        const file = await filesRepository.createShareLink(id, tenantId, expiresInHours);
        const dto = toFileResponseDto(file);
        dto.shareLink = (file as any).shareToken || null;

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'UPDATE', module: 'files',
            description: `Created share link for "${dto.name}"`,
            metadata: { expiresAt: dto.shareExpiresAt, expiresInHours },
        });
        return dto;
    }

    async revokeShareLink(id: string, tenantId: string) {
        const file = await filesRepository.removeShareLink(id, tenantId);
        return toFileResponseDto(file);
    }

    // ── DELETE / RESTORE ──
    async delete(id: string, tenantId: string) {
        const existing = await filesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);
        await this.ensureNotContractEvidence(tenantId, [id]);

        try {
            await filesRepository.softDelete(id, tenantId);
        } catch (error) {
            await this.ensureNotContractEvidence(tenantId, [id]);
            throw error;
        }

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'DELETE', module: 'files',
            description: `Moved file "${existing.name}" to trash`,
        });
    }

    async restore(id: string, tenantId: string) {
        const file = await filesRepository.restore(id, tenantId);
        const dto = toFileResponseDto(file);

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'UPDATE', module: 'files',
            description: `Restored file "${dto.name}" from trash`,
        });
        return dto;
    }

    async permanentDelete(id: string, tenantId: string) {
        const existing = await filesRepository.findByIdIncludingDeleted(id, tenantId);
        if (!existing) throw new NotFoundError('File not found', ErrorCodes.RESOURCE_NOT_FOUND);
        await this.ensureNotContractEvidence(tenantId, [id]);

        const filePath = existing.mimeType !== 'application/x-directory'
            ? resolveTenantUploadPath(existing.path, tenantId)
            : null;

        // Database evidence guards must succeed before removing the file bytes.
        try {
            await filesRepository.permanentDelete(id, tenantId);
        } catch (error) {
            await this.ensureNotContractEvidence(tenantId, [id]);
            throw error;
        }

        if (filePath) {
            try {
                if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            } catch (e) {
                console.warn(`Could not delete file from disk: ${filePath}`, e);
            }
        }

        activityLogger.log({
            tenantId, entityType: 'File', entityId: id,
            action: 'DELETE', module: 'files',
            description: `Permanently deleted file "${existing.name}"`,
        });
    }

    // ── BULK ──
    async bulkDelete(tenantId: string, fileIds: string[]) {
        await this.ensureNotContractEvidence(tenantId, fileIds);
        let result: { count: number };
        try {
            result = await filesRepository.bulkSoftDelete(fileIds, tenantId);
        } catch (error) {
            await this.ensureNotContractEvidence(tenantId, fileIds);
            throw error;
        }

        activityLogger.log({
            tenantId, entityType: 'File', entityId: fileIds[0],
            action: 'DELETE', module: 'files',
            description: `Bulk deleted ${result.count} files`,
            metadata: { fileIds },
        });
        return { count: result.count };
    }

    async bulkMove(tenantId: string, fileIds: string[], folderId: string | null) {
        const result = await filesRepository.bulkMove(fileIds, tenantId, folderId);
        return { count: result.count };
    }

    // ── STORAGE ANALYTICS ──
    async getStorageAnalytics(tenantId: string): Promise<StorageAnalyticsDto> {
        const stats = await filesRepository.getStorageStats(tenantId);
        return {
            totalUsed: stats.totalUsed,
            totalLimit: NO_STORAGE_LIMIT,
            fileCount: stats.fileCount,
            breakdown: stats.breakdown as StorageAnalyticsDto['breakdown'],
        };
    }
}

function formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export const filesService = new FilesService();
