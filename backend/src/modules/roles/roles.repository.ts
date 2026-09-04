import { Prisma } from '@prisma/client';
import { CreateRoleDto, UpdateRoleDto, RoleQueryDto } from './roles.dto';
import { prisma } from '../../config/database';
const roleInclude = {
    _count: { select: { employees: true } },
    permissions: { include: { permission: { select: { id: true, code: true, name: true } } } },
};

export class RolesRepository {
    async create(tenantId: string, data: CreateRoleDto) {
        return prisma.$transaction(async (tx) => {
            if (data.isDefault) {
                await tx.role.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
            }

            return tx.role.create({
                data: {
                    tenantId,
                    name: data.name,
                    description: data.description,
                    isDefault: data.isDefault || false,
                    ...(data.permissionIds?.length && {
                        permissions: {
                            create: data.permissionIds.map((permissionId) => ({ permissionId })),
                        },
                    }),
                },
                include: roleInclude,
            });
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.role.findFirst({ where: { id, tenantId }, include: roleInclude });
    }

    async findMany(tenantId: string, query: RoleQueryDto) {
        const { page = 1, limit = 20, search, sortBy = 'name', sortOrder = 'asc' } = query;
        const where: Prisma.RoleWhereInput = {
            tenantId,
            ...(search && { name: { contains: search, mode: 'insensitive' as const } }),
        };
        const [data, total] = await Promise.all([
            prisma.role.findMany({ where, include: roleInclude, orderBy: { [sortBy]: sortOrder }, skip: (page - 1) * limit, take: limit }),
            prisma.role.count({ where }),
        ]);
        return { data, total };
    }

    async update(id: string, tenantId: string, data: UpdateRoleDto) {
        return prisma.$transaction(async (tx) => {
            const existing = await tx.role.findFirst({ where: { id, tenantId } });
            if (!existing) throw new Error('Role not found or access denied');

            if (data.isDefault) {
                await tx.role.updateMany({
                    where: { tenantId, isDefault: true, id: { not: id } },
                    data: { isDefault: false },
                });
            }

            if (data.permissionIds !== undefined) {
                await tx.rolePermission.deleteMany({ where: { roleId: id } });
                if (data.permissionIds.length > 0) {
                    await tx.rolePermission.createMany({
                        data: data.permissionIds.map((permissionId) => ({ roleId: id, permissionId })),
                    });
                }
            }

            return tx.role.update({
                where: { id_tenantId: { id, tenantId } },
                data: {
                    ...(data.name !== undefined && { name: data.name }),
                    ...(data.description !== undefined && { description: data.description }),
                    ...(data.isDefault !== undefined && { isDefault: data.isDefault }),
                },
                include: roleInclude,
            });
        });
    }

    async delete(id: string, tenantId: string) {
        return prisma.role.delete({ where: { id_tenantId: { id, tenantId } } });
    }
}

export const rolesRepository = new RolesRepository();
