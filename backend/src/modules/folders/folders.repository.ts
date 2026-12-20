import { Prisma } from '@prisma/client';
import { CreateFolderDto, UpdateFolderDto, FolderQueryDto } from './folders.dto';
import { prisma } from '../../config/database';
const folderInclude = {
    parent: { select: { id: true, name: true } },
    _count: { select: { files: true, children: true } },
};

export class FoldersRepository {
    async create(tenantId: string, data: CreateFolderDto) {
        return prisma.folder.create({
            data: {
                tenantId,
                name: data.name,
                parentId: data.parentId,
                isShared: data.isShared || false,
                sharedWith: data.sharedWith || undefined,
            },
            include: folderInclude,
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.folder.findFirst({ where: { id, tenantId, deletedAt: null }, include: folderInclude });
    }

    async findMany(tenantId: string, query: FolderQueryDto) {
        const { page = 1, limit = 20, parentId, search, sortBy = 'name', sortOrder = 'asc' } = query;
        const where: Prisma.FolderWhereInput = {
            tenantId,
            deletedAt: null,
            ...(parentId !== undefined && { parentId }),
            ...(search && { name: { contains: search, mode: 'insensitive' as const } }),
        };
        const [data, total] = await Promise.all([
            prisma.folder.findMany({ where, include: folderInclude, orderBy: { [sortBy]: sortOrder }, skip: (page - 1) * limit, take: limit }),
            prisma.folder.count({ where }),
        ]);
        return { data, total };
    }

    async findTrashed(tenantId: string) {
        return prisma.folder.findMany({
            where: { tenantId, deletedAt: { not: null } },
            include: folderInclude,
            orderBy: { updatedAt: 'desc' },
        });
    }

    async update(id: string, tenantId: string, data: UpdateFolderDto) {
        // Verify tenant ownership
        const existing = await prisma.folder.findFirst({ where: { id, tenantId, deletedAt: null } });
        if (!existing) throw new Error('Folder not found or access denied');

        const updateData: Prisma.FolderUpdateInput = {};
        if (data.name !== undefined) updateData.name = data.name;
        if (data.parentId !== undefined) {
            if (data.parentId) {
                const parent = await prisma.folder.findFirst({ where: { id: data.parentId, tenantId, deletedAt: null } });
                if (!parent) throw new Error('Parent folder not found or access denied');
            }
            updateData.parent = data.parentId ? { connect: { id: data.parentId } } : { disconnect: true };
        }
        if (data.isShared !== undefined) updateData.isShared = data.isShared;
        if (data.sharedWith !== undefined) updateData.sharedWith = data.sharedWith as Prisma.InputJsonValue;

        return prisma.folder.update({
            where: { id_tenantId: { id, tenantId } },
            data: updateData,
            include: folderInclude,
        });
    }

    async softDelete(id: string, tenantId: string) {
        const existing = await prisma.folder.findFirst({ where: { id, tenantId, deletedAt: null } });
        if (!existing) throw new Error('Folder not found or access denied');
        return prisma.folder.update({
            where: { id_tenantId: { id, tenantId } },
            data: { deletedAt: new Date() },
        });
    }

    async delete(id: string, tenantId: string) {
        const existing = await prisma.folder.findFirst({ where: { id, tenantId } });
        if (!existing) throw new Error('Folder not found or access denied');
        return prisma.folder.delete({ where: { id_tenantId: { id, tenantId } } });
    }

    async toggleStar(id: string, tenantId: string) {
        const existing = await prisma.folder.findFirst({ where: { id, tenantId, deletedAt: null } });
        if (!existing) throw new Error('Folder not found or access denied');
        return prisma.folder.update({
            where: { id_tenantId: { id, tenantId } },
            data: { isStarred: !existing.isStarred },
            include: folderInclude,
        });
    }

    async restore(id: string, tenantId: string) {
        const existing = await prisma.folder.findFirst({ where: { id, tenantId, deletedAt: { not: null } } });
        if (!existing) throw new Error('Folder not found in trash');
        return prisma.folder.update({
            where: { id_tenantId: { id, tenantId } },
            data: { deletedAt: null },
            include: folderInclude,
        });
    }

    async permanentDelete(id: string, tenantId: string) {
        const existing = await prisma.folder.findFirst({ where: { id, tenantId } });
        if (!existing) throw new Error('Folder not found or access denied');
        return prisma.folder.delete({ where: { id_tenantId: { id, tenantId } } });
    }

    async findParentId(id: string, tenantId: string): Promise<string | null> {
        const folder = await prisma.folder.findFirst({ where: { id, tenantId }, select: { parentId: true } });
        return folder?.parentId ?? null;
    }

    async getTree(tenantId: string) {
        return prisma.folder.findMany({
            where: { tenantId, deletedAt: null },
            include: {
                ...folderInclude,
                children: { where: { deletedAt: null }, include: folderInclude },
            },
            orderBy: { name: 'asc' },
        });
    }
}

export const foldersRepository = new FoldersRepository();
