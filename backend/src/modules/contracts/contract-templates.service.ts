import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { createContractTemplateSchema, contractTemplateQuerySchema, updateContractTemplateSchema } from './contracts.validators';

type CreateTemplate = z.infer<typeof createContractTemplateSchema>;
type UpdateTemplate = z.infer<typeof updateContractTemplateSchema>;
type TemplateQuery = z.infer<typeof contractTemplateQuerySchema>;

function rethrowTemplateWriteError(error: unknown): never {
    if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictError('A contract template with this name already exists.');
    }
    if ((error as { code?: string })?.code === 'P2025') {
        throw new NotFoundError('Contract template not found');
    }
    throw error;
}

export class ContractTemplatesService {
    async list(tenantId: string, query: TemplateQuery) {
        const { page, limit, search } = query;
        const where: Prisma.ContractTemplateWhereInput = {
            tenantId,
            ...(search && {
                OR: [
                    { name: { contains: search, mode: 'insensitive' as const } },
                    { description: { contains: search, mode: 'insensitive' as const } },
                ],
            }),
        };
        const [data, total] = await Promise.all([
            prisma.contractTemplate.findMany({
                where,
                orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.contractTemplate.count({ where }),
        ]);
        return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
    }

    async getById(id: string, tenantId: string) {
        const template = await prisma.contractTemplate.findFirst({ where: { id, tenantId } });
        if (!template) throw new NotFoundError('Contract template not found');
        return template;
    }

    async create(tenantId: string, data: CreateTemplate) {
        try {
            return await prisma.contractTemplate.create({
                data: {
                    tenantId,
                    name: data.name,
                    kind: data.kind ?? 'SALES',
                    description: data.description ?? null,
                    design: data.design as unknown as Prisma.InputJsonValue,
                },
            });
        } catch (error) {
            rethrowTemplateWriteError(error);
        }
    }

    async update(id: string, tenantId: string, data: UpdateTemplate) {
        await this.getById(id, tenantId);
        try {
            return await prisma.contractTemplate.update({
                where: { id_tenantId: { id, tenantId } },
                data: {
                    ...(data.name !== undefined && { name: data.name }),
                    ...(data.kind !== undefined && { kind: data.kind }),
                    ...(data.description !== undefined && { description: data.description }),
                    ...(data.design !== undefined && { design: data.design as unknown as Prisma.InputJsonValue }),
                },
            });
        } catch (error) {
            rethrowTemplateWriteError(error);
        }
    }

    async delete(id: string, tenantId: string) {
        await this.getById(id, tenantId);
        try {
            await prisma.contractTemplate.delete({ where: { id_tenantId: { id, tenantId } } });
        } catch (error) {
            rethrowTemplateWriteError(error);
        }
    }
}

export const contractTemplatesService = new ContractTemplatesService();
