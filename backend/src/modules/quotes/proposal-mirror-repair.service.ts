import { Prisma, ProposalStatus, QuoteStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { prisma } from '../../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { syncSalesProposal, validateSalesProposalLinks } from './sales-proposal-compat';

type Database = typeof prisma | Prisma.TransactionClient;
type QuoteForRepair = Prisma.QuoteGetPayload<{
        select: {
        id: true; tenantId: true; quoteNumber: true; status: true; clientId: true; leadId: true;
        createdById: true; notes: true; terms: true; sentAt: true; signedAt: true; signedBy: true;
        signatureData: true; signerIpAddress: true;
    };
}>;

export type MirrorRepairFinding = {
    quoteId: string;
    quoteNumber: string;
    proposalIds: string[];
    disposition: 'CREATE' | 'ALIGNED' | 'REVIEW';
    reasons: string[];
    related: {
        dealIds: string[];
        contractIds: string[];
        invoiceIds: string[];
        documentIds: string[];
        reminderIds: string[];
        signedContractIds: string[];
    };
};

const emptyRelated = (): MirrorRepairFinding['related'] => ({
    dealIds: [], contractIds: [], invoiceIds: [], documentIds: [], reminderIds: [], signedContractIds: [],
});

const quoteSelect = {
    id: true, tenantId: true, quoteNumber: true, status: true, clientId: true, leadId: true,
    createdById: true, notes: true, terms: true, sentAt: true, signedAt: true, signedBy: true,
    signatureData: true, signerIpAddress: true,
} as const;

function proposalStatus(status: QuoteStatus): ProposalStatus {
    if (status === 'SIGNED' || status === 'ACCEPTED') return 'ACCEPTED';
    if (status === 'REJECTED') return 'DECLINED';
    return status;
}

export class ProposalMirrorRepairService {
    async inspect(tenantId: string, quote: QuoteForRepair, db: Database = prisma): Promise<MirrorRepairFinding> {
        const finding: MirrorRepairFinding = {
            quoteId: quote.id, quoteNumber: quote.quoteNumber, proposalIds: [], disposition: 'CREATE', reasons: [], related: emptyRelated(),
        };
        const addReason = (reason: string) => {
            if (!finding.reasons.includes(reason)) finding.reasons.push(reason);
        };
        if (quote.tenantId !== tenantId) throw new BadRequestError('Quote does not belong to this tenant');
        const [mirrors, reverseDeals, contracts, invoices] = await Promise.all([
            db.proposal.findMany({
                where: { tenantId, quoteId: quote.id },
                select: {
                    id: true, proposalNumber: true, status: true, clientId: true, leadId: true,
                    contactId: true, projectId: true, sentAt: true, signedAt: true,
                    signedByName: true, signatureData: true, signerIpAddress: true,
                },
                orderBy: { id: 'asc' },
            }),
            db.project.findMany({
                where: { tenantId, quoteId: quote.id },
                select: { id: true, quoteId: true, clientId: true, leadId: true, contactId: true, deletedAt: true },
                orderBy: { id: 'asc' },
            }),
            db.contract.findMany({
                where: { tenantId, quoteId: quote.id },
                select: { id: true, clientId: true, contactId: true, projectId: true },
                orderBy: { id: 'asc' },
            }),
            db.invoice.findMany({
                where: { tenantId, quoteId: quote.id },
                select: { id: true, clientId: true, contactId: true, projectId: true, contractId: true },
                orderBy: { id: 'asc' },
            }),
        ]);
        finding.proposalIds = mirrors.map((mirror) => mirror.id);
        const mirrorDealId = mirrors.length === 1 ? mirrors[0].projectId : null;
        const mirrorDeal = mirrorDealId && !reverseDeals.some((deal) => deal.id === mirrorDealId)
            ? await db.project.findFirst({
                where: { id: mirrorDealId, tenantId },
                select: { id: true, quoteId: true, clientId: true, leadId: true, contactId: true, deletedAt: true },
            })
            : null;
        const deals = mirrorDeal ? [...reverseDeals, mirrorDeal] : reverseDeals;
        finding.related.dealIds = deals.map((deal) => deal.id).sort();
        finding.related.contractIds = contracts.map((contract) => contract.id);
        finding.related.invoiceIds = invoices.map((invoice) => invoice.id);
        const proposalIds = mirrors.map((mirror) => mirror.id);
        const [documents, reminders, signedContracts] = await Promise.all([
            db.documentMetadata.findMany({
                where: {
                    tenantId,
                    OR: [
                        { linkedEntityType: 'Quote', linkedEntityId: quote.id },
                        { linkedEntityType: 'Proposal', linkedEntityId: { in: [quote.id, ...proposalIds] } },
                    ],
                },
                select: {
                    id: true, linkedEntityType: true, linkedEntityId: true,
                    file: { select: { tenantId: true, quoteId: true, projectId: true, clientId: true, deletedAt: true } },
                    category: { select: { tenantId: true } },
                },
                orderBy: { id: 'asc' },
            }),
            db.salesReminderSchedule.findMany({
                where: {
                    tenantId,
                    OR: [
                        { entityType: 'Quote', entityId: quote.id },
                        { entityType: 'Proposal', entityId: { in: [quote.id, ...proposalIds] } },
                    ],
                },
                select: { id: true, entityType: true, entityId: true, reminderType: true, channel: true, status: true, payload: true },
                orderBy: { id: 'asc' },
            }),
            db.signedContract.findMany({
                where: { tenantId, proposalId: { in: [quote.id, ...proposalIds] } },
                select: { id: true, proposalId: true, clientId: true, leadId: true },
                orderBy: { id: 'asc' },
            }),
        ]);
        finding.related.documentIds = documents.map((document) => document.id);
        finding.related.reminderIds = reminders.map((reminder) => reminder.id);
        finding.related.signedContractIds = signedContracts.map((signed) => signed.id);

        // Count-only checks catch broken non-composite foreign keys without exposing another tenant's row IDs.
        const foreignLinks = await Promise.all([
            db.proposal.count({ where: { quoteId: quote.id, tenantId: { not: tenantId } } }),
            db.project.count({ where: { quoteId: quote.id, tenantId: { not: tenantId } } }),
            db.contract.count({ where: { quoteId: quote.id, tenantId: { not: tenantId } } }),
            db.invoice.count({ where: { quoteId: quote.id, tenantId: { not: tenantId } } }),
            db.documentMetadata.count({ where: { linkedEntityType: 'Quote', linkedEntityId: quote.id, tenantId: { not: tenantId } } }),
        ]);
        if (foreignLinks.some(Boolean)) addReason('CROSS_TENANT_QUOTE_REFERENCE');
        if (quote.createdById && !await db.employee.findFirst({
            where: { id: quote.createdById, tenantId }, select: { id: true },
        })) addReason('CROSS_TENANT_QUOTE_CREATOR');

        if (mirrors.length > 1) addReason('DUPLICATE_MIRRORS');
        if (deals.length > 1) addReason('AMBIGUOUS_DEALS');
        if (mirrorDealId && !deals.some((deal) => deal.id === mirrorDealId)) addReason('MIRROR_DEAL_NOT_IN_TENANT');
        if (mirrorDeal?.quoteId && mirrorDeal.quoteId !== quote.id) addReason('MIRROR_DEAL_QUOTE_MISMATCH');
        if (deals.some((deal) => deal.deletedAt)) addReason('ARCHIVED_DEAL_LINK');
        if (deals[0] && deals[0].clientId !== quote.clientId) {
            addReason('DEAL_CLIENT_MISMATCH');
        }
        if (deals[0] && deals[0].leadId !== quote.leadId) {
            addReason('DEAL_LEAD_MISMATCH');
        }

        if (mirrors.length === 1) {
            const mirror = mirrors[0];
            if (mirror.status !== proposalStatus(quote.status)) addReason('STATUS_DRIFT');
            if (mirror.proposalNumber !== `PR-${quote.quoteNumber}`) addReason('PROPOSAL_NUMBER_DRIFT');
            if (mirror.clientId !== quote.clientId || mirror.leadId !== quote.leadId) addReason('OWNER_LINK_DRIFT');
            if (mirror.sentAt?.getTime() !== quote.sentAt?.getTime()) addReason('SENT_AT_DRIFT');
            if (mirror.signedAt?.getTime() !== quote.signedAt?.getTime()
                || mirror.signedByName !== quote.signedBy
                || mirror.signatureData !== quote.signatureData
                || mirror.signerIpAddress !== quote.signerIpAddress) addReason('SIGNATURE_DRIFT');
            if (deals.length === 1 && mirror.projectId !== deals[0].id) addReason('DEAL_LINK_DRIFT');
            if (deals.length === 1 && deals[0].contactId && mirror.contactId !== deals[0].contactId) addReason('CONTACT_LINK_DRIFT');
        } else if (mirrors.length === 0) {
            const numberInUse = await db.proposal.findFirst({
                where: { tenantId, proposalNumber: `PR-${quote.quoteNumber}` }, select: { id: true },
            });
            if (numberInUse) addReason('PROPOSAL_NUMBER_COLLISION');
        }

        for (const contract of contracts) {
            if (quote.clientId && contract.clientId !== quote.clientId) addReason('CONTRACT_CLIENT_MISMATCH');
            if (deals.length === 1 && contract.projectId && contract.projectId !== deals[0].id) addReason('CONTRACT_DEAL_MISMATCH');
            if (!deals.length && contract.projectId) addReason('CONTRACT_DEAL_WITHOUT_QUOTE_DEAL');
            if (mirrors.length === 1 && contract.contactId && mirrors[0].contactId && contract.contactId !== mirrors[0].contactId) {
                addReason('CONTRACT_CONTACT_MISMATCH');
            }
        }
        for (const invoice of invoices) {
            if (quote.clientId && invoice.clientId !== quote.clientId) addReason('INVOICE_CLIENT_MISMATCH');
            if (deals.length === 1 && invoice.projectId && invoice.projectId !== deals[0].id) addReason('INVOICE_DEAL_MISMATCH');
            if (!deals.length && invoice.projectId) addReason('INVOICE_DEAL_WITHOUT_QUOTE_DEAL');
            if (invoice.contractId && !contracts.some((contract) => contract.id === invoice.contractId)) addReason('INVOICE_CONTRACT_MISMATCH');
            if (mirrors.length === 1 && invoice.contactId && mirrors[0].contactId && invoice.contactId !== mirrors[0].contactId) {
                addReason('INVOICE_CONTACT_MISMATCH');
            }
        }
        for (const document of documents) {
            if (document.linkedEntityType === 'Proposal' && document.linkedEntityId === quote.id) addReason('MISLINKED_PROPOSAL_DOCUMENT');
            if (document.file.tenantId !== tenantId) addReason('CROSS_TENANT_DOCUMENT_FILE');
            if (document.category?.tenantId && document.category.tenantId !== tenantId) addReason('CROSS_TENANT_DOCUMENT_CATEGORY');
            if (document.file.quoteId && document.file.quoteId !== quote.id) addReason('DOCUMENT_QUOTE_MISMATCH');
            if (document.file.clientId && quote.clientId && document.file.clientId !== quote.clientId) addReason('DOCUMENT_CLIENT_MISMATCH');
            if (deals.length === 1 && document.file.projectId && document.file.projectId !== deals[0].id) {
                addReason('DOCUMENT_DEAL_MISMATCH');
            }
        }
        for (const reminder of reminders) {
            if (reminder.entityType === 'Proposal' && reminder.entityId === quote.id) addReason('MISLINKED_PROPOSAL_REMINDER');
            const payload = reminder.payload && typeof reminder.payload === 'object' && !Array.isArray(reminder.payload)
                ? reminder.payload as Record<string, unknown> : {};
            if (payload.quoteId && payload.quoteId !== quote.id) addReason('REMINDER_QUOTE_PAYLOAD_MISMATCH');
            if (payload.proposalId && !proposalIds.includes(String(payload.proposalId))) addReason('REMINDER_PROPOSAL_PAYLOAD_MISMATCH');
            if (reminder.entityType === 'Quote' && ['SCHEDULED', 'PROCESSING'].includes(reminder.status)) {
                addReason('ACTIVE_LEGACY_QUOTE_REMINDER');
            }
        }
        for (const signed of signedContracts) {
            if (signed.proposalId === quote.id) addReason('MISLINKED_SIGNED_CONTRACT');
            if (signed.clientId && quote.clientId && signed.clientId !== quote.clientId) addReason('SIGNED_CONTRACT_CLIENT_MISMATCH');
            if (signed.leadId && quote.leadId && signed.leadId !== quote.leadId) addReason('SIGNED_CONTRACT_LEAD_MISMATCH');
        }

        if (finding.reasons.length === 0) {
            try {
                const links = await validateSalesProposalLinks(tenantId, {
                    dealId: deals[0]?.id || null,
                    clientId: quote.clientId,
                    leadId: quote.leadId,
                    contactId: mirrors[0]?.contactId || deals[0]?.contactId || null,
                }, undefined, db);
                if (links.clientId !== quote.clientId || links.leadId !== quote.leadId) {
                    addReason('DEAL_OWNER_LINK_DRIFT');
                }
            } catch {
                addReason('INVALID_OR_CROSS_TENANT_LINK');
            }
        }
        finding.disposition = finding.reasons.length ? 'REVIEW' : mirrors.length ? 'ALIGNED' : 'CREATE';
        return finding;
    }

    async scan(tenantId: string): Promise<MirrorRepairFinding[]> {
        if (!tenantId) throw new BadRequestError('A tenant ID is required');
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, settings: true } });
        if (!tenant) {
            throw new NotFoundError('Tenant not found');
        }
        const settings = tenant.settings && typeof tenant.settings === 'object'
            ? tenant.settings as Record<string, unknown> : {};
        const enabledModules = Array.isArray(settings.enabledModules) ? settings.enabledModules : [];
        if (settings.legacyRoofingAutomationEnabled === true
            || enabledModules.includes('roofing-automation')
            || enabledModules.includes('roof-estimator')) {
            throw new BadRequestError('Proposal mirror repair is for Sales CRM tenants only');
        }
        const findings: MirrorRepairFinding[] = [];
        const tenantQuoteIds = new Set<string>();
        let cursor: string | undefined;
        for (;;) {
            const quotes = await prisma.quote.findMany({
                where: { tenantId }, select: quoteSelect,
                orderBy: { id: 'asc' }, take: 100,
                ...(cursor && { cursor: { id: cursor }, skip: 1 }),
            });
            if (!quotes.length) break;
            for (const quote of quotes) {
                tenantQuoteIds.add(quote.id);
                findings.push(await this.inspect(tenantId, quote));
            }
            cursor = quotes[quotes.length - 1].id;
        }
        let proposalCursor: string | undefined;
        for (;;) {
            const mirrors = await prisma.proposal.findMany({
                where: { tenantId },
                select: { id: true, quoteId: true, proposalNumber: true },
                orderBy: { id: 'asc' }, take: 100,
                ...(proposalCursor && { cursor: { id: proposalCursor }, skip: 1 }),
            });
            if (!mirrors.length) break;
            for (const mirror of mirrors) {
                if (tenantQuoteIds.has(mirror.quoteId)) continue;
                findings.push({
                    quoteId: mirror.quoteId,
                    quoteNumber: mirror.proposalNumber,
                    proposalIds: [mirror.id],
                    disposition: 'REVIEW',
                    reasons: ['ORPHANED_OR_CROSS_TENANT_PROPOSAL'],
                    related: emptyRelated(),
                });
            }
            proposalCursor = mirrors[mirrors.length - 1].id;
        }
        return findings;
    }

    reportHash(tenantId: string, findings: MirrorRepairFinding[]): string {
        return createHash('sha256').update(JSON.stringify({ version: 2, tenantId, findings })).digest('hex');
    }

    async apply(
        tenantId: string,
        reviewedReportHash: string,
        operatorUserId: string,
    ): Promise<{ created: number; findings: MirrorRepairFinding[] }> {
        if (!operatorUserId || !await prisma.employee.findFirst({
            where: {
                tenantId, userId: operatorUserId, isActive: true,
                user: { status: 'ACTIVE' },
                role: { tenantId, name: { in: ['Owner', 'Admin'] } },
            },
            select: { id: true },
        })) {
            throw new BadRequestError('An active tenant admin operator is required for reviewed apply');
        }
        const findings = await this.scan(tenantId);
        if (!/^[a-f0-9]{64}$/.test(reviewedReportHash) || reviewedReportHash !== this.reportHash(tenantId, findings)) {
            throw new ConflictError('The dry-run report changed or was not reviewed. Generate a fresh report before applying.');
        }
        if (findings.some((finding) => finding.disposition === 'REVIEW')) {
            throw new ConflictError('Proposal mirror backfill stopped: review duplicate, drifted, or invalid links in the dry-run report first');
        }
        let created = 0;
        for (const planned of findings.filter((finding) => finding.disposition === 'CREATE')) {
            const applied = await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${planned.quoteId} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new ConflictError('A Quote changed during backfill; rerun the dry-run report');
                const quote = await tx.quote.findFirst({ where: { id: planned.quoteId, tenantId }, select: quoteSelect });
                if (!quote) throw new ConflictError('A Quote changed during backfill; rerun the dry-run report');
                const current = await this.inspect(tenantId, quote, tx);
                if (current.disposition === 'ALIGNED') return false;
                if (current.disposition !== 'CREATE') throw new ConflictError('Proposal mirror changed during backfill; rerun the dry-run report');
                const deal = await tx.project.findFirst({
                    where: { tenantId, quoteId: quote.id, deletedAt: null }, select: { id: true, contactId: true },
                });
                const proposal = await syncSalesProposal(tx, {
                    tenantId, quoteId: quote.id, quoteNumber: quote.quoteNumber,
                    quoteStatus: quote.status, clientId: quote.clientId, leadId: quote.leadId,
                    dealId: deal?.id || null, contactId: deal?.contactId || null,
                    createdById: quote.createdById, title: quote.quoteNumber,
                    description: quote.notes, terms: quote.terms, sentAt: quote.sentAt,
                    signedAt: quote.signedAt, signedByName: quote.signedBy,
                    signatureData: quote.signatureData, signerIpAddress: quote.signerIpAddress,
                });
                await tx.auditLog.create({
                    data: {
                        tenantId, userId: operatorUserId, action: 'IMPORT', module: 'proposals',
                        description: `Backfilled Proposal mirror for Quote ${quote.quoteNumber}`,
                        entityType: 'Proposal', entityId: proposal.id,
                        newValues: { quoteId: quote.id, proposalId: proposal.id, repair: 'missing-mirror', reviewedReportHash },
                    },
                });
                return true;
            });
            if (applied) created += 1;
        }
        return { created, findings };
    }
}

export const proposalMirrorRepairService = new ProposalMirrorRepairService();
