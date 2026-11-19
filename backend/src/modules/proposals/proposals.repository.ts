import { PrismaClient, Prisma } from '@prisma/client';
import { CreateProposalDto, UpdateProposalDto, ProposalQueryDto } from './proposals.dto';
import { mergeDocumentWhere } from '../../common/access/document-access';

const prisma = new PrismaClient();

// Standard include for Proposal queries (resolves lead, quote, createdBy)
const PROPOSAL_INCLUDE = {
    lead: { select: { id: true, firstName: true, lastName: true, propertyAddress: true } },
    quote: { select: { id: true, quoteNumber: true, total: true } },
    project: { select: { id: true, name: true } },
    createdBy: { select: { id: true, user: { select: { firstName: true, lastName: true } } } },
} satisfies Prisma.ProposalInclude;

class ProposalsRepository {
    async create(tenantId: string, data: CreateProposalDto & { proposalNumber: string }, createdById?: string, db: PrismaClient | Prisma.TransactionClient = prisma) {
        return db.proposal.create({
            data: {
                tenantId,
                proposalNumber: data.proposalNumber,
                leadId: data.leadId || null,
                quoteId: data.quoteId,
                clientId: data.clientId || null,
                contactId: data.contactId || null,
                projectId: data.projectId || null,
                roofEstimateId: data.roofEstimateId || null,
                customMessageToClient: data.customMessageToClient || null,
                scopeOfWork: data.scopeOfWork || null,
                termsAndConditions: data.termsAndConditions || null,
                createdById: createdById || null,
            },
            include: PROPOSAL_INCLUDE,
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.proposal.findFirst({
            where: { id, tenantId },
            include: PROPOSAL_INCLUDE,
        });
    }

    async findMany(tenantId: string, query: ProposalQueryDto, accessWhere?: Record<string, unknown>) {
        const page = query.page || 1;
        const limit = query.limit || 20;
        const skip = (page - 1) * limit;

        const where: Prisma.ProposalWhereInput = { tenantId };

        if (query.status) where.status = query.status;
        if (query.leadId) where.leadId = query.leadId;
        if (query.quoteId) where.quoteId = query.quoteId;
        if (query.search) {
            where.OR = [
                { proposalNumber: { contains: query.search, mode: 'insensitive' } },
                { lead: { firstName: { contains: query.search, mode: 'insensitive' } } },
                { lead: { lastName: { contains: query.search, mode: 'insensitive' } } },
            ];
        }

        const orderBy: Prisma.ProposalOrderByWithRelationInput = {
            [query.sortBy || 'createdAt']: query.sortOrder || 'desc',
        };

        const scopedWhere = accessWhere ? mergeDocumentWhere(where, accessWhere) : where;
        const [data, total] = await Promise.all([
            prisma.proposal.findMany({
                where: scopedWhere,
                include: PROPOSAL_INCLUDE,
                orderBy,
                skip,
                take: limit,
            }),
            prisma.proposal.count({ where: scopedWhere }),
        ]);

        return { data, total };
    }

    async update(id: string, tenantId: string, data: Partial<UpdateProposalDto> & Record<string, any>, db: PrismaClient | Prisma.TransactionClient = prisma) {
        return db.proposal.update({
            where: { id, tenantId },
            data: { ...data },
            include: PROPOSAL_INCLUDE,
        });
    }

    async delete(id: string, tenantId: string) {
        return prisma.proposal.deleteMany({
            where: { id, tenantId },
        });
    }

    async count(tenantId: string) {
        return prisma.proposal.count({ where: { tenantId } });
    }

    async findByPublicToken(token: string, tenantId: string, proposalId: string) {
        return prisma.proposal.findFirst({
            where: { id: proposalId, tenantId, publicToken: token },
            include: {
                lead: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        companyName: true,
                        email: true,
                        phone: true,
                        propertyAddress: true,
                    },
                },
                client: {
                    select: {
                        clientName: true,
                        companyName: true,
                        primaryEmail: true,
                        primaryPhone: true,
                        streetAddress: true,
                        city: true,
                        province: true,
                        postalCode: true,
                        country: true,
                    },
                },
                contact: {
                    select: {
                        contactName: true,
                        email: true,
                        officePhone: true,
                        mobilePhone: true,
                        company: { select: { companyName: true } },
                    },
                },
                quote: {
                    select: {
                        id: true,
                        quoteNumber: true,
                        issueDate: true,
                        validUntil: true,
                        total: true,
                        subtotal: true,
                        taxRate: true,
                        taxAmount: true,
                        discountAmount: true,
                        currency: true,
                        paymentScheduleType: true,
                        warrantySelected: true,
                        notes: true,
                        terms: true,
                        items: { orderBy: { sortOrder: 'asc' } },
                    },
                },
            },
        });
    }
}

export const proposalsRepository = new ProposalsRepository();
