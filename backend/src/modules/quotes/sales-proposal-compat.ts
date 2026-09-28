import { Prisma, ProposalStatus, QuoteStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, ConflictError } from '../../common/errors/HttpErrors';

type Database = typeof prisma | Prisma.TransactionClient;

export type DealLink = {
    id: string;
    name: string;
    clientId: string | null;
    leadId: string | null;
    contactId: string | null;
};

export async function validateSalesProposalLinks(
    tenantId: string,
    input: { dealId?: string | null; clientId?: string | null; leadId?: string | null; contactId?: string | null },
    current?: { clientId?: string | null; leadId?: string | null; contactId?: string | null },
    db: Database = prisma,
): Promise<{ deal: DealLink | null; clientId: string | null; leadId: string | null; contactId: string | null }> {
    const deal = input.dealId
        ? await db.project.findFirst({
            where: { id: input.dealId, tenantId, deletedAt: null },
            select: { id: true, name: true, clientId: true, leadId: true, contactId: true },
        })
        : null;
    if (input.dealId && !deal) throw new BadRequestError('Deal not found for this workspace');

    const clientId = deal && !input.clientId ? deal.clientId : input.clientId !== undefined ? input.clientId : current?.clientId ?? null;
    const leadId = deal && !input.leadId ? deal.leadId : input.leadId !== undefined ? input.leadId : current?.leadId ?? null;
    const contactId = deal?.contactId || (input.contactId !== undefined ? input.contactId : current?.contactId ?? null);

    if (deal?.clientId && clientId && deal.clientId !== clientId) {
        throw new BadRequestError('The organization does not belong to the selected deal');
    }
    if (deal?.leadId && leadId && deal.leadId !== leadId) {
        throw new BadRequestError('The lead does not belong to the selected deal');
    }
    if (clientId && !await db.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } })) {
        throw new BadRequestError('Organization not found for this workspace');
    }
    if (leadId && !await db.lead.findFirst({ where: { id: leadId, tenantId }, select: { id: true } })) {
        throw new BadRequestError('Lead not found for this workspace');
    }
    if (deal?.contactId && input.contactId && deal.contactId !== input.contactId) {
        throw new BadRequestError('The contact does not belong to the selected deal');
    }
    if (contactId) {
        const contact = await db.contact.findFirst({
            where: { id: contactId, tenantId },
            select: { id: true, companyId: true },
        });
        if (!contact) throw new BadRequestError('Contact not found for this workspace');
        if (contact.companyId && clientId && contact.companyId !== clientId) {
            throw new BadRequestError('The contact does not belong to the selected organization');
        }
        if (deal && !deal.contactId && contact.companyId !== deal.clientId) {
            const linkedToDeal = await db.contactDeal.findFirst({
                where: { tenantId, dealId: deal.id, contactId },
                select: { id: true },
            });
            if (!linkedToDeal) throw new BadRequestError('The contact does not belong to the selected deal');
        }
    }
    return { deal, clientId: clientId || null, leadId: leadId || null, contactId: contactId || null };
}

const proposalStatusFromQuote = (status: QuoteStatus): ProposalStatus => {
    if (status === 'SIGNED' || status === 'ACCEPTED') return 'ACCEPTED';
    if (status === 'REJECTED') return 'DECLINED';
    return status;
};

export async function syncSalesProposal(
    db: Database,
    input: {
        tenantId: string;
        quoteId: string;
        quoteNumber: string;
        quoteStatus: QuoteStatus;
        clientId: string | null;
        leadId: string | null;
        createdById?: string | null;
        dealId?: string | null;
        contactId?: string | null;
        title?: string | null;
        description?: string | null;
        terms?: string | null;
        sentAt?: Date | null;
        signedAt?: Date | null;
        signedByName?: string | null;
        signatureData?: string | null;
        signerIpAddress?: string | null;
    },
) {
    const locked = await db.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Quote"
        WHERE "id" = ${input.quoteId} AND "tenantId" = ${input.tenantId}
        FOR UPDATE
    `;
    if (!locked.length) throw new BadRequestError('Proposal quote not found for this workspace');

    const mirrors = await db.proposal.findMany({
        where: { tenantId: input.tenantId, quoteId: input.quoteId },
        orderBy: { createdAt: 'asc' },
        take: 2,
    });
    if (mirrors.length > 1) {
        throw new ConflictError('Multiple Proposal mirrors match this Quote. Review historical records before continuing.');
    }
    const existing = mirrors[0];
    const status = proposalStatusFromQuote(input.quoteStatus);
    if (existing) {
        return db.proposal.update({
            where: { id: existing.id, tenantId: input.tenantId },
            data: {
                status,
                clientId: input.clientId,
                leadId: input.leadId,
                ...(input.dealId !== undefined && { projectId: input.dealId }),
                ...(input.contactId !== undefined && { contactId: input.contactId }),
                ...(input.title !== undefined && { scopeOfWork: input.title }),
                ...(input.description !== undefined && { customMessageToClient: input.description }),
                ...(input.terms !== undefined && { termsAndConditions: input.terms }),
                ...(input.sentAt !== undefined && { sentAt: input.sentAt }),
                ...(input.signedAt !== undefined && { signedAt: input.signedAt }),
                ...(input.signedByName !== undefined && { signedByName: input.signedByName }),
                ...(input.signatureData !== undefined && { signatureData: input.signatureData }),
                ...(input.signerIpAddress !== undefined && { signerIpAddress: input.signerIpAddress }),
            },
        });
    }

    return db.proposal.create({
        data: {
            tenantId: input.tenantId,
            proposalNumber: `PR-${input.quoteNumber}`,
            quoteId: input.quoteId,
            status,
            clientId: input.clientId,
            leadId: input.leadId,
            projectId: input.dealId || null,
            contactId: input.contactId || null,
            scopeOfWork: input.title || input.quoteNumber,
            customMessageToClient: input.description || null,
            termsAndConditions: input.terms || null,
            sentAt: input.sentAt || null,
            signedAt: input.signedAt || null,
            signedByName: input.signedByName || null,
            signatureData: input.signatureData || null,
            signerIpAddress: input.signerIpAddress || null,
            createdById: input.createdById || null,
        },
    });
}
