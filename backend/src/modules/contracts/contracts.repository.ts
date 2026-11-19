import { Prisma, ContractStatus } from '@prisma/client';
import { CreateContractDto, UpdateContractDto, ContractQueryDto } from './contracts.dto';
import { prisma } from '../../config/database';
import { mergeDocumentWhere } from '../../common/access/document-access';
import { ConflictError } from '../../common/errors/HttpErrors';
import { ContractDesign } from './contract-design.schema';
type ContractDb = Pick<Prisma.TransactionClient, 'contract'>;

function designData(design: ContractDesign | null | undefined) {
    return design === undefined ? {} : { design: design === null ? Prisma.DbNull : design as unknown as Prisma.InputJsonValue };
}
const contractInclude = {
    client: { select: { id: true, clientName: true, companyName: true, primaryEmail: true, primaryPhone: true } },
    contact: { select: { id: true, contactName: true, email: true, companyId: true } },
    quote: { select: { id: true, quoteNumber: true, clientId: true, subtotal: true, taxRate: true, taxAmount: true, discountAmount: true, total: true, currency: true, terms: true, notes: true, items: { orderBy: { sortOrder: 'asc' as const } } } },
    project: { select: { id: true, name: true, clientId: true, quoteId: true, stage: true } },
    createdBy: { select: { id: true, userId: true } },
};

async function generateContractNumber(tenantId: string, client: ContractDb): Promise<string> {
    const count = await client.contract.count({ where: { tenantId } });
    const num = (count + 1).toString().padStart(5, '0');
    return `CT-${num}`;
}

export class ContractsRepository {
    async create(tenantId: string, data: CreateContractDto, createdById?: string, client: ContractDb = prisma) {
        const contractNumber = data.contractNumber || await generateContractNumber(tenantId, client);

        return client.contract.create({
            data: {
                tenantId,
                contractNumber,
                title: data.title,
                description: data.description || null,
                kind: data.kind || 'SALES',
                clientId: data.clientId || null,
                contactId: data.contactId || null,
                quoteId: data.quoteId || null,
                projectId: data.projectId || null,
                value: data.showValue === false ? 0 : data.value!,
                showValue: data.showValue ?? true,
                currency: data.currency || 'CAD',
                startDate: new Date(data.startDate),
                endDate: new Date(data.endDate),
                terms: data.terms || null,
                notes: data.notes || null,
                ...designData(data.design),
                createdById: createdById || null,
                status: 'DRAFT',
            },
            include: contractInclude,
        });
    }

    async findById(id: string, tenantId: string, client: ContractDb = prisma) {
        return client.contract.findFirst({ where: { id, tenantId }, include: contractInclude });
    }

    async findMany(tenantId: string, query: ContractQueryDto, accessWhere?: Record<string, unknown>) {
        const { page = 1, limit = 20, search, status, kind, clientId, sortBy = 'createdAt', sortOrder = 'desc' } = query;
        const where: Prisma.ContractWhereInput = {
            tenantId,
            ...(status && { status }),
            ...(kind && { kind }),
            ...(clientId && { clientId }),
            ...(search && {
                OR: [
                    { contractNumber: { contains: search, mode: 'insensitive' as const } },
                    { title: { contains: search, mode: 'insensitive' as const } },
                    { description: { contains: search, mode: 'insensitive' as const } },
                ],
            }),
        };
        const scopedWhere = accessWhere ? mergeDocumentWhere(where, accessWhere) : where;
        const [data, total] = await Promise.all([
            prisma.contract.findMany({
                where: scopedWhere,
                include: contractInclude,
                orderBy: { [sortBy]: sortOrder },
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.contract.count({ where: scopedWhere }),
        ]);
        return { data, total };
    }

    async update(id: string, tenantId: string, data: UpdateContractDto, client: ContractDb = prisma) {
        const existing = await client.contract.findFirst({ where: { id, tenantId } });
        if (!existing) throw new Error('Contract not found or access denied');

        const changed = await client.contract.updateMany({
            where: { id, tenantId, updatedAt: existing.updatedAt, status: 'DRAFT', signingStatus: null, signingTokenHash: null, signingTokenEncrypted: null },
            data: {
                ...(data.contractNumber !== undefined && { contractNumber: data.contractNumber }),
                ...(data.title !== undefined && { title: data.title }),
                ...(data.description !== undefined && { description: data.description }),
                ...(data.kind !== undefined && { kind: data.kind }),
                ...(data.clientId !== undefined && { clientId: data.clientId }),
                ...(data.contactId !== undefined && { contactId: data.contactId }),
                ...(data.quoteId !== undefined && { quoteId: data.quoteId }),
                ...(data.projectId !== undefined && { projectId: data.projectId }),
                ...(data.showValue === false ? { value: 0 } : data.value !== undefined ? { value: data.value } : {}),
                ...(data.showValue !== undefined && { showValue: data.showValue }),
                ...(data.currency !== undefined && { currency: data.currency }),
                ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
                ...(data.endDate !== undefined && { endDate: new Date(data.endDate) }),
                ...(data.status !== undefined && { status: data.status }),
                ...(data.status === 'ACTIVE' && !existing.signedAt && { signedAt: new Date() }),
                ...(data.terms !== undefined && { terms: data.terms }),
                ...(data.notes !== undefined && { notes: data.notes }),
                ...designData(data.design),
            },
        });
        if (changed.count !== 1) throw new ConflictError('Contract changed or signing has started. Refresh and try again.');
        const updated = await client.contract.findFirst({ where: { id, tenantId }, include: contractInclude });
        if (!updated) throw new ConflictError('Contract changed while being updated. Refresh and try again.');
        return updated;
    }

    async updateIfStatus(
        id: string,
        tenantId: string,
        expectedStatus: ContractStatus,
        data: UpdateContractDto,
        client: ContractDb = prisma,
    ) {
        const changed = await client.contract.updateMany({
            where: { id, tenantId, status: expectedStatus },
            data: {
                ...(data.contractNumber !== undefined && { contractNumber: data.contractNumber }),
                ...(data.title !== undefined && { title: data.title }),
                ...(data.description !== undefined && { description: data.description }),
                ...(data.kind !== undefined && { kind: data.kind }),
                ...(data.clientId !== undefined && { clientId: data.clientId }),
                ...(data.contactId !== undefined && { contactId: data.contactId }),
                ...(data.quoteId !== undefined && { quoteId: data.quoteId }),
                ...(data.projectId !== undefined && { projectId: data.projectId }),
                ...(data.showValue === false ? { value: 0 } : data.value !== undefined ? { value: data.value } : {}),
                ...(data.showValue !== undefined && { showValue: data.showValue }),
                ...(data.currency !== undefined && { currency: data.currency }),
                ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
                ...(data.endDate !== undefined && { endDate: new Date(data.endDate) }),
                ...(data.status !== undefined && { status: data.status }),
                ...(data.status === 'ACTIVE' && expectedStatus !== 'ACTIVE' && { signedAt: new Date() }),
                ...(data.terms !== undefined && { terms: data.terms }),
                ...(data.notes !== undefined && { notes: data.notes }),
                ...designData(data.design),
            },
        });
        if (changed.count !== 1) return null;
        return client.contract.findFirst({ where: { id, tenantId }, include: contractInclude });
    }

    async updateStatus(id: string, tenantId: string, status: ContractStatus, client: ContractDb = prisma) {
        const existing = await this.findById(id, tenantId, client);
        if (!existing) throw new Error('Contract not found or access denied');
        const updated = await this.updateIfStatus(id, tenantId, existing.status, { status }, client);
        if (!updated) throw new Error('Contract status changed concurrently');
        return updated;
    }

    async delete(id: string, tenantId: string) {
        const existing = await prisma.contract.findFirst({ where: { id, tenantId } });
        if (!existing) throw new Error('Contract not found or access denied');

        return prisma.contract.delete({ where: { id_tenantId: { id, tenantId } } });
    }
}

export const contractsRepository = new ContractsRepository();
