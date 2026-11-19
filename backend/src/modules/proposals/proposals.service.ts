import { proposalsRepository } from './proposals.repository';
import { toProposalResponseDto } from './proposals.dto';
import type { CreateProposalDto, UpdateProposalDto, ProposalQueryDto } from './proposals.dto';
import { NotFoundError, BadRequestError, ConflictError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { eventBus } from '../../common/events/event-bus';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { buildGenericProposalScope, generateProposalPdfBuffer } from './proposal-pdf';
import { documentsService } from '../documents/documents.service';
import { filesService } from '../files/files.service';
import { PrismaClient } from '@prisma/client';
import crypto, { randomUUID } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { logger } from '../../common/utils/logger';
import { config } from '../../config';
import { isLegacyRoofingAutomationEnabled } from '../automation/legacy-automation.guard';
import { automationIdempotencyService } from '../automation/automation-idempotency.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { smsService } from '../../common/services/sms.service';
import { syncSalesProposal, validateSalesProposalLinks } from '../quotes/sales-proposal-compat';
import { stripUnsupportedQuoteSignatureFields } from '../quotes/quote-schema-compat';
import {
    createPublicLinkToken,
    PublicLinkClaims,
    verifyPublicLinkToken,
} from '../../common/security/public-link-token';

const prisma = new PrismaClient();

// ============================================================================
// PROPOSALS SERVICE — Stage 3C
//
// Orchestrates proposal creation from a quote + AI estimate.
// Enforces the validation chain: estimate → quote → proposal.
// ============================================================================

export class ProposalsService {

    private escapeHtml(value: string | null | undefined): string {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    private verifyProposalPublicToken(token: string): PublicLinkClaims {
        try {
            return verifyPublicLinkToken(token, 'proposal');
        } catch {
            throw new NotFoundError('Proposal not found or link has expired');
        }
    }

    private joinAddress(parts: Array<string | null | undefined>): string | null {
        const value = parts.map((part) => String(part || '').trim()).filter(Boolean).join(', ');
        return value || null;
    }

    private async getPublicCompanyProfile(tenantId: string) {
        const settings = await (prisma as any).tenantSettings.findUnique({
            where: { tenantId },
            include: { tenant: { select: { name: true, logo: true } } },
        });
        const integrations = settings?.integrations && typeof settings.integrations === 'object'
            ? settings.integrations as Record<string, unknown>
            : {};

        return {
            companyName: String(integrations.companyName ?? settings?.tenant?.name ?? 'ZODO'),
            email: String(integrations.companyEmail ?? '') || null,
            phone: String(integrations.companyPhone ?? '') || null,
            address: String(integrations.companyAddress ?? '') || null,
            logoUrl: settings?.tenant?.logo || null,
        };
    }

    private async buildPublicProposalPayload(proposal: any) {
        const company = await this.getPublicCompanyProfile(proposal.tenantId);
        const leadName = [proposal.lead?.firstName, proposal.lead?.lastName].filter(Boolean).join(' ').trim();
        const clientName = proposal.contact?.contactName
            || proposal.client?.clientName
            || leadName
            || proposal.lead?.companyName
            || 'Client';
        const clientAddress = this.joinAddress([
            proposal.client?.streetAddress,
            proposal.client?.city,
            proposal.client?.province,
            proposal.client?.postalCode,
            proposal.client?.country,
        ]) || proposal.lead?.propertyAddress || null;
        const status = String(proposal.status);

        return {
            quoteNumber: proposal.proposalNumber,
            status,
            company,
            client: {
                name: clientName,
                email: proposal.contact?.email || proposal.client?.primaryEmail || proposal.lead?.email || null,
                phone: proposal.contact?.mobilePhone
                    || proposal.contact?.officePhone
                    || proposal.client?.primaryPhone
                    || proposal.lead?.phone
                    || null,
                company: proposal.contact?.company?.companyName
                    || proposal.client?.companyName
                    || proposal.lead?.companyName
                    || null,
                address: clientAddress,
            },
            project: {
                title: proposal.proposalNumber,
                address: clientAddress,
                jobType: 'Professional Service',
                recipientType: proposal.clientId ? 'client' : 'lead',
            },
            issueDate: proposal.quote?.issueDate || proposal.createdAt,
            validUntil: proposal.quote?.validUntil,
            currency: proposal.quote?.currency || 'CAD',
            subtotal: Number(proposal.quote?.subtotal || 0),
            taxRate: Number(proposal.quote?.taxRate || 0),
            taxAmount: Number(proposal.quote?.taxAmount || 0),
            discountAmount: Number(proposal.quote?.discountAmount || 0),
            total: Number(proposal.quote?.total || 0),
            scopeOfWork: proposal.scopeOfWork || null,
            notes: proposal.customMessageToClient || proposal.quote?.notes || null,
            terms: proposal.termsAndConditions || proposal.quote?.terms || null,
            items: (proposal.quote?.items || []).map((item: any) => ({
                description: item.description,
                quantity: Number(item.quantity),
                unitPrice: Number(item.unitPrice),
                total: Number(item.total),
            })),
            signedAt: proposal.signedAt || null,
            signedBy: proposal.signedByName || null,
            signatureType: proposal.signatureData
                ? (proposal.signatureData.startsWith('data:image') ? 'drawn' : 'typed')
                : null,
            requiresDigitalSignature: false,
            canSign: ['SENT', 'GENERATED', 'VIEWED'].includes(status),
            canReject: ['SENT', 'GENERATED', 'VIEWED'].includes(status),
        };
    }

    // ── Create Proposal from Quote ──────────────────────────────────────

    async create(tenantId: string, data: CreateProposalDto, createdById?: string) {
        // 1. Validate: quote must exist and belong to this tenant
        const quote = await prisma.quote.findFirst({
            where: { id: data.quoteId, tenantId },
            include: {
                items: { orderBy: { sortOrder: 'asc' } },
                lead: { select: { id: true, firstName: true, lastName: true, propertyAddress: true } },
            },
        });
        if (!quote) {
            throw new BadRequestError('Quote not found. A proposal cannot be created without a quote.');
        }

        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        if (!includeLegacyRoofingContext) {
            const { record, created } = await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${quote.id} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new BadRequestError('Quote not found for this workspace');
                const currentQuote = await tx.quote.findFirst({
                    where: { id: quote.id, tenantId },
                    select: { id: true, quoteNumber: true, status: true, clientId: true, leadId: true, terms: true, total: true },
                });
                if (!currentQuote) throw new BadRequestError('Quote not found for this workspace');
                const existing = await tx.proposal.findFirst({
                    where: { tenantId, quoteId: quote.id },
                    orderBy: { createdAt: 'asc' },
                });
                if (data.projectId && existing?.projectId && existing.projectId !== data.projectId) {
                    throw new ConflictError('This quote is already linked to a different deal');
                }
                if (data.contactId && existing?.contactId && existing.contactId !== data.contactId) {
                    throw new ConflictError('This quote is already linked to a different contact');
                }
                if (data.leadId && data.leadId !== currentQuote.leadId) {
                    throw new BadRequestError('The lead does not match the selected quote');
                }
                if (data.clientId && currentQuote.clientId && data.clientId !== currentQuote.clientId) {
                    throw new BadRequestError('The organization does not match the selected quote');
                }
                const links = await validateSalesProposalLinks(tenantId, {
                    dealId: data.projectId || existing?.projectId || null,
                    clientId: data.clientId ?? currentQuote.clientId,
                    leadId: data.leadId ?? currentQuote.leadId,
                    contactId: data.contactId || existing?.contactId || null,
                }, undefined, tx);
                if (links.clientId !== currentQuote.clientId || links.leadId !== currentQuote.leadId) {
                    await tx.quote.update({
                        where: { id_tenantId: { id: quote.id, tenantId } },
                        data: { clientId: links.clientId, leadId: links.leadId },
                    });
                }
                const record = await syncSalesProposal(tx, {
                    tenantId,
                    quoteId: quote.id,
                    quoteNumber: currentQuote.quoteNumber,
                    quoteStatus: currentQuote.status,
                    clientId: links.clientId,
                    leadId: links.leadId,
                    dealId: links.deal?.id || null,
                    contactId: links.contactId,
                    createdById,
                    title: existing ? undefined : data.scopeOfWork || currentQuote.quoteNumber,
                    description: existing ? undefined : data.customMessageToClient,
                    terms: existing ? undefined : data.termsAndConditions || currentQuote.terms,
                });
                if (!existing) {
                    await domainEventOutbox.enqueue(tx, 'proposal.created', {
                        tenantId, proposalId: record.id, proposalNumber: record.proposalNumber,
                        quoteId: quote.id, leadId: record.leadId || undefined,
                        dealId: record.projectId || undefined, projectId: record.projectId || undefined,
                        clientId: record.clientId || undefined, contactId: record.contactId || undefined,
                        total: Number(currentQuote.total),
                    }, {
                        entityType: 'Proposal', entityId: record.id,
                        dedupeKey: `proposal.created:${record.id}`,
                    });
                }
                return { record, created: !existing };
            });
            const proposal = await proposalsRepository.findById(record.id, tenantId);
            if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);
            const dto = toProposalResponseDto(proposal);
            if (created) {
                activityLogger.log({
                    tenantId, entityType: 'Proposal', entityId: dto.id,
                    action: 'CREATE', module: 'proposals',
                    description: `Created proposal "${dto.proposalNumber}"`,
                    userId: createdById,
                    metadata: { quoteId: quote.id, dealId: dto.projectId },
                });
            }
            return dto;
        }

        // 2. Validate: quote must be linked to a lead
        if (!quote.leadId || quote.leadId !== data.leadId) {
            throw new BadRequestError('Lead ID mismatch. The quote must be linked to the same lead.');
        }

        const roofEstimateId = includeLegacyRoofingContext
            ? data.roofEstimateId || quote.roofEstimateId || null
            : null;

        // 4. Generate proposal number: PR-YYYY-NNNN
        const year = new Date().getFullYear();
        const count = await proposalsRepository.count(tenantId);
        const proposalNumber = `PR-${year}-${String(count + 1).padStart(4, '0')}`;

        // 5. Generate default scope of work
        const leadName = quote.lead
            ? `${quote.lead.firstName} ${quote.lead.lastName}`.trim()
            : 'the client';
        const defaultScope = buildGenericProposalScope(leadName);

        // 6. Create the proposal
        const proposal = await proposalsRepository.create(
            tenantId,
            {
                ...data,
                roofEstimateId,
                proposalNumber,
                scopeOfWork: data.scopeOfWork || defaultScope,
            },
            createdById,
        );
        const dto = toProposalResponseDto(proposal);

        activityLogger.log({
            tenantId,
            entityType: 'Proposal',
            entityId: dto.id,
            action: 'CREATE',
            module: 'proposals',
            description: `Created proposal "${proposalNumber}" for lead "${dto.leadName}"`,
            userId: createdById,
            metadata: { proposalNumber, quoteId: data.quoteId, leadId: data.leadId },
        });

        const linkedDeal = await (prisma as any).project.findFirst({
            where: { tenantId, OR: [{ quoteId: data.quoteId }, { leadId: data.leadId }] },
            orderBy: { updatedAt: 'desc' },
            select: { id: true, clientId: true, contactId: true, dealOwnerId: true, salesRepId: true },
        });
        eventBus.emit('proposal.created', {
            tenantId,
            proposalId: dto.id,
            proposalNumber,
            leadId: data.leadId,
            quoteId: data.quoteId,
            dealId: linkedDeal?.id,
            projectId: linkedDeal?.id,
            clientId: linkedDeal?.clientId || (quote as any).clientId || undefined,
            contactId: linkedDeal?.contactId || undefined,
            total: Number((quote as any).total || 0),
            ownerId: linkedDeal?.dealOwnerId || linkedDeal?.salesRepId || undefined,
        });

        return dto;
    }

    // ── Get by ID ───────────────────────────────────────────────────────

    async getById(id: string, tenantId: string) {
        const proposal = await proposalsRepository.findById(id, tenantId);
        if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toProposalResponseDto(proposal);
    }

    // ── Get many ────────────────────────────────────────────────────────

    async getMany(tenantId: string, query: ProposalQueryDto, accessWhere?: Record<string, unknown>) {
        const { data, total } = await proposalsRepository.findMany(tenantId, query, accessWhere);
        const page = query.page || 1;
        const limit = query.limit || 20;
        return {
            data: data.map(toProposalResponseDto),
            meta: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
                hasNextPage: page < Math.ceil(total / limit),
                hasPrevPage: page > 1,
            },
        };
    }

    // ── Update ──────────────────────────────────────────────────────────

    async update(id: string, tenantId: string, data: UpdateProposalDto) {
        const existing = await proposalsRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        let proposal;
        if (includeLegacyRoofingContext) {
            proposal = await proposalsRepository.update(id, tenantId, data);
        } else {
            if (data.status !== undefined || data.signedAt !== undefined || data.signedByName !== undefined || data.signatureData !== undefined) {
                throw new BadRequestError('Use the proposal send or signing workflow to change its status');
            }
            proposal = await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${existing.quoteId} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new NotFoundError('Linked proposal quote not found');
                const current = await tx.proposal.findFirst({ where: { id, tenantId } });
                if (!current) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);
                if (current.status === 'ACCEPTED') throw new BadRequestError('Signed proposals cannot be edited');
                const links = await validateSalesProposalLinks(tenantId, {
                    dealId: data.projectId !== undefined ? data.projectId : current.projectId,
                    clientId: data.clientId !== undefined ? data.clientId : current.clientId,
                    leadId: current.leadId,
                    contactId: data.contactId !== undefined ? data.contactId : current.contactId,
                }, undefined, tx);
                const saved = await proposalsRepository.update(id, tenantId, {
                    ...data,
                    projectId: links.deal?.id || null,
                    clientId: links.clientId,
                    leadId: links.leadId,
                    contactId: links.contactId,
                }, tx);
                await tx.quote.update({
                    where: { id_tenantId: { id: existing.quoteId, tenantId } },
                    data: {
                        clientId: links.clientId,
                        leadId: links.leadId,
                        ...(data.termsAndConditions !== undefined && { terms: data.termsAndConditions }),
                    },
                });
                return saved;
            });
        }
        const dto = toProposalResponseDto(proposal);

        activityLogger.log({
            tenantId,
            entityType: 'Proposal',
            entityId: dto.id,
            action: 'UPDATE',
            module: 'proposals',
            description: `Updated proposal "${dto.proposalNumber}"`,
            metadata: { updatedFields: Object.keys(data) },
        });

        return dto;
    }

    // ── Delete ──────────────────────────────────────────────────────────

    async delete(id: string, tenantId: string) {
        const existing = await proposalsRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (!await isLegacyRoofingAutomationEnabled(tenantId)) {
            throw new ConflictError('Delete this proposal from the Proposals workspace so its linked quote is removed too');
        }

        activityLogger.log({
            tenantId,
            entityType: 'Proposal',
            entityId: id,
            action: 'DELETE',
            module: 'proposals',
            description: `Deleted proposal "${(existing as any).proposalNumber || id}"`,
        });

        await proposalsRepository.delete(id, tenantId);
    }

    // ── Generate Proposal PDF ───────────────────────────────────────────

    async generatePdf(id: string, tenantId: string): Promise<{ buffer: Buffer; fileName: string }> {
        const proposal = await proposalsRepository.findById(id, tenantId);
        if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);

        // Load full quote data with items
        const quote = await prisma.quote.findFirst({
            where: { id: proposal.quoteId, tenantId },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
        });
        if (!quote) throw new BadRequestError('Linked quote not found');

        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);

        // Load legacy estimate data only for tenants that explicitly enable the roofing module.
        let estimate: any = null;
        if (includeLegacyRoofingContext && proposal.roofEstimateId) {
            estimate = await prisma.roofEstimate.findFirst({
                where: { id: proposal.roofEstimateId, tenantId },
            });
        }

        const settings = includeLegacyRoofingContext
            ? await prisma.roofEstimateSettings.findUnique({ where: { tenantId } })
            : null;

        // Load lead info
        const lead = proposal.leadId
            ? await prisma.lead.findFirst({
                where: { id: proposal.leadId, tenantId },
                select: { firstName: true, lastName: true, propertyAddress: true },
            })
            : null;

        const leadName = lead
            ? `${lead.firstName} ${lead.lastName}`.trim()
            : 'Direct deal proposal';

        // Generate PDF
        const { buffer, fileName } = generateProposalPdfBuffer({
            companyName: settings?.companyName || 'Zodo Sales CRM',
            companyPhone: settings?.companyPhone || undefined,
            companyEmail: settings?.companyEmail || undefined,
            companyAddress: settings?.companyAddress || undefined,
            proposalNumber: (proposal as any).proposalNumber,
            createdAt: proposal.createdAt.toISOString(),
            leadName,
            propertyAddress: includeLegacyRoofingContext ? lead?.propertyAddress || '' : '',
            customMessage: proposal.customMessageToClient || undefined,
            scopeOfWork: proposal.scopeOfWork || undefined,
            quoteNumber: quote.quoteNumber,
            currency: quote.currency || 'CAD',
            items: (quote.items || []).map((item: any) => ({
                description: item.description,
                quantity: Number(item.quantity),
                unitPrice: Number(item.unitPrice),
                total: Number(item.total),
            })),
            subtotal: Number(quote.subtotal),
            taxAmount: Number(quote.taxAmount),
            discountAmount: Number(quote.discountAmount),
            total: Number(quote.total),
            paymentScheduleType: (quote as any).paymentScheduleType || undefined,
            warrantySelected: (quote as any).warrantySelected || undefined,
            quoteNotes: quote.notes || undefined,
            roofAreaSqft: estimate?.roofAreaSqft || undefined,
            roofPitch: estimate?.pitch || undefined,
            roofType: estimate?.roofType || undefined,
            stories: estimate?.stories || undefined,
            ridgeLengthFt: estimate?.ridgeLengthFt || undefined,
            valleyLengthFt: estimate?.valleyLengthFt || undefined,
            eaveLengthFt: estimate?.eaveLengthFt || undefined,
            totalEstimate: estimate?.totalEstimate || undefined,
            termsAndConditions: proposal.termsAndConditions || undefined,
        });

        // Update proposal with PDF metadata
        await proposalsRepository.update(id, tenantId, {
            ...(((proposal as any).status === 'DRAFT') ? { status: 'GENERATED' } : {}),
            pdfGeneratedAt: new Date(),
        });

        activityLogger.log({
            tenantId,
            entityType: 'Proposal',
            entityId: id,
            action: 'UPDATE',
            module: 'proposals',
            description: `Generated PDF for proposal "${(proposal as any).proposalNumber}"`,
            metadata: { fileName },
        });

        return { buffer, fileName };
    }

    async saveProposalPdfToDocuments(
        tenantId: string,
        proposalId: string,
        actorUserId?: string,
        variant: 'sent' | 'accepted' = 'sent',
    ) {
        const proposal = await proposalsRepository.findById(proposalId, tenantId);
        if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const description = variant === 'accepted' ? 'Accepted proposal PDF' : 'Proposal PDF';
        const existing = await (prisma as any).file.findFirst({
            where: {
                tenantId,
                deletedAt: null,
                documentMetadata: {
                    is: {
                        linkedEntityType: 'Proposal',
                        linkedEntityId: proposalId,
                        documentType: 'pdf',
                        description,
                    },
                },
            },
        });
        if (existing) return documentsService.get(existing.id, tenantId);

        const { buffer, fileName } = await this.generatePdf(proposalId, tenantId);
        const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const uploadDir = path.resolve(config.upload.uploadPath, tenantId);
        await fs.mkdir(uploadDir, { recursive: true });
        const storagePath = path.join(uploadDir, `${randomUUID()}-${safeFileName}`);
        await fs.writeFile(storagePath, buffer);

        const saved = await filesService.create(tenantId, {
            name: fileName,
            originalName: fileName,
            mimeType: 'application/pdf',
            size: buffer.length,
            path: storagePath,
            extension: '.pdf',
            checksum: crypto.createHash('sha256').update(buffer).digest('hex'),
            clientId: (proposal as any).clientId || null,
            projectId: (proposal as any).projectId || null,
            quoteId: proposal.quoteId || null,
            leadId: proposal.leadId || null,
        });
        const categories = await documentsService.categories(tenantId);
        const proposalsCategory = categories.find((category: any) => String(category.name).toLowerCase() === 'proposals');
        const relatedDeal = (proposal as any).projectId
            ? { id: (proposal as any).projectId, clientId: (proposal as any).clientId || null, contactId: (proposal as any).contactId || null }
            : await (prisma as any).project.findFirst({
                where: { tenantId, OR: [{ quoteId: proposal.quoteId }, ...(proposal.leadId ? [{ leadId: proposal.leadId }] : [])] },
                select: { id: true, clientId: true, contactId: true },
                orderBy: { updatedAt: 'desc' },
            });
        const document = await documentsService.update(saved.id, tenantId, {
            categoryId: proposalsCategory?.id,
            documentType: 'pdf',
            linkedEntityType: 'Proposal',
            linkedEntityId: proposalId,
            description,
        });
        await (prisma as any).documentMetadata.updateMany({
            where: { tenantId, fileId: saved.id },
            data: {
                metadata: {
                    variant,
                    relatedEntities: {
                        proposalId,
                        quoteId: proposal.quoteId,
                        leadId: proposal.leadId || null,
                        dealId: relatedDeal?.id || null,
                        projectId: relatedDeal?.id || null,
                        clientId: relatedDeal?.clientId || (proposal as any).clientId || null,
                        contactId: relatedDeal?.contactId || (proposal as any).contactId || null,
                    },
                },
            },
        }).catch((error: any) => logger.warn('[ProposalsService] Failed to enrich proposal document metadata', {
            tenantId,
            proposalId,
            fileId: saved.id,
            error: error?.message || String(error),
        }));
        activityLogger.log({
            tenantId,
            entityType: 'Proposal',
            entityId: proposalId,
            action: 'UPDATE',
            module: 'documents',
            description: `Saved ${variant === 'accepted' ? 'accepted ' : ''}proposal PDF to Documents`,
            userId: actorUserId,
            metadata: { fileId: saved.id, variant },
        });
        return document;
    }

    // ── Generate + Emit Event (used after create) ───────────────────────

    async generateAndEmit(id: string, tenantId: string): Promise<void> {
        await this.generatePdf(id, tenantId);
        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        if (!includeLegacyRoofingContext) return;

        const proposal = await proposalsRepository.findById(id, tenantId);
        if (!proposal) return;

        const p = proposal as any;

        // Load lead for name resolution
        const lead = proposal.leadId
            ? await prisma.lead.findUnique({
                where: { id: proposal.leadId },
                select: {
                    firstName: true,
                    lastName: true,
                    assignedToId: true,
                    assignedTo: { select: { userId: true } },
                },
            })
            : null;

        const leadName = lead
            ? `${lead.firstName} ${lead.lastName}`.trim()
            : 'Direct deal proposal';
        // Emit proposal.generated event for downstream automations
        eventBus.emit('proposal.generated', {
            tenantId,
            leadId: proposal.leadId || '',
            leadName,
            proposalId: proposal.id,
            quoteId: proposal.quoteId,
            quoteNumber: p.quote?.quoteNumber || '',
            estimateId: includeLegacyRoofingContext ? proposal.roofEstimateId || '' : '',
            total: p.quote ? Number(p.quote.total) : 0,
            pdfUrl: p.pdfUrl || undefined,
            ownerId: lead?.assignedToId || undefined,
            ownerUserId: lead?.assignedTo?.userId || undefined,
        });

        logger.info('[ProposalsService] proposal.generated event emitted', {
            proposalId: proposal.id,
            tenantId,
            leadName,
        });
    }

    // ── Stage 4: Send Proposal ──────────────────────────────────────────

    async sendProposal(
        id: string,
        tenantId: string,
        deliveryMethod: 'email' | 'sms' | 'email_sms',
        salesRepId: string,
    ) {
        const proposal = await proposalsRepository.findById(id, tenantId);
        if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const p = proposal as any;
        if (p.status === 'SENT' && p.deliveryMethod === deliveryMethod && p.publicToken) {
            try {
                const claims = verifyPublicLinkToken(p.publicToken, 'proposal');
                if (claims.entityId === id && claims.tenantId === tenantId) {
                    return {
                        success: true,
                        status: 'SENT',
                        proposalLink: `/proposal/sign/${p.publicToken}`,
                        deliveryMethod,
                        proposalNumber: p.proposalNumber,
                        alreadySent: true,
                    };
                }
            } catch {
                // An expired or invalid token must not make a resend look successful.
            }
        }
        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        if (!includeLegacyRoofingContext && p.status === 'SENT' && !p.publicToken) {
            const quote = await prisma.quote.findFirst({
                where: { id: proposal.quoteId, tenantId, status: 'SENT' },
                select: { publicToken: true },
            });
            if (quote?.publicToken) {
                return {
                    success: true,
                    status: 'SENT',
                    proposalLink: `/proposal/sign/${quote.publicToken}`,
                    deliveryMethod,
                    proposalNumber: p.proposalNumber,
                    alreadySent: true,
                };
            }
        }
        if (!['DRAFT', 'GENERATED'].includes(p.status)) {
            throw new BadRequestError(`Cannot send proposal in "${p.status}" status. Must be DRAFT or GENERATED.`);
        }

        // A sales proposal may originate from a Deal with a Contact or Organization, without a Lead.
        const lead = proposal.leadId
            ? await prisma.lead.findFirst({
                where: { id: proposal.leadId, tenantId },
                select: {
                    firstName: true,
                    lastName: true,
                    email: true,
                    phone: true,
                    propertyAddress: true,
                    assignedToId: true,
                    assignedTo: { select: { userId: true } },
                },
            })
            : null;
        const contact = !lead && p.contactId
            ? await prisma.contact.findFirst({
                where: { id: p.contactId, tenantId },
                select: { contactName: true, email: true, mobilePhone: true, officePhone: true },
            })
            : null;
        const client = !lead && p.clientId
            ? await prisma.client.findFirst({
                where: { id: p.clientId, tenantId },
                select: { clientName: true, companyName: true, primaryEmail: true, primaryPhone: true },
            })
            : null;
        if (!lead && !includeLegacyRoofingContext && !contact && !client) {
            throw new BadRequestError('Add a Lead, Contact, or Organization recipient before sending this proposal');
        }
        if (!lead && includeLegacyRoofingContext) throw new BadRequestError('Lead not found for this proposal');

        const leadName = lead ? `${lead.firstName} ${lead.lastName}`.trim() : contact?.contactName || client?.clientName || client?.companyName || 'Customer';
        const leadEmail = lead?.email || contact?.email || client?.primaryEmail || undefined;
        const leadPhone = lead?.phone || contact?.mobilePhone || contact?.officePhone || client?.primaryPhone || undefined;

        // Validate delivery method vs available contact info
        if ((deliveryMethod === 'email' || deliveryMethod === 'email_sms') && !leadEmail) {
                throw new BadRequestError('Recipient has no email address. Cannot send via email.');
        }
        if ((deliveryMethod === 'sms' || deliveryMethod === 'email_sms') && !leadPhone) {
                throw new BadRequestError('Recipient has no phone number. Cannot send via SMS.');
        }

        // Load legacy estimate report URL only for tenants that explicitly enable the roofing module.
        let aiReportUrl: string | undefined;
        if (includeLegacyRoofingContext && proposal.roofEstimateId) {
            const estimate = await prisma.roofEstimate.findFirst({
                where: { id: proposal.roofEstimateId, tenantId },
                select: { pdfUrl: true },
            });
            aiReportUrl = estimate?.pdfUrl || undefined;
        }

        const sendOnce = async () => {
            let emailAlreadySent = false;
            let smsAlreadySent = false;
            let publicToken = String(p.publicToken || '').trim();

            if (publicToken) {
                try {
                    const claims = verifyPublicLinkToken(publicToken, 'proposal');
                    if (claims.entityId !== id || claims.tenantId !== tenantId) publicToken = '';
                } catch {
                    publicToken = '';
                }
            }

            if (!publicToken) {
                publicToken = createPublicLinkToken({
                    resourceType: 'proposal',
                    entityId: proposal.id,
                    tenantId,
                });
                // Persist the link before any channel is attempted. If one channel
                // succeeds and another fails, retries reuse the link already sent.
                // The proposal remains DRAFT/GENERATED until every requested
                // channel succeeds.
                await proposalsRepository.update(id, tenantId, { publicToken } as any);
            }

            const proposalLink = `/proposal/sign/${publicToken}`;

            // Roofing deployments retain their separately gated legacy delivery
            // workflow. Sales CRM delivery is synchronous so the endpoint never
            // reports SENT before the configured tenant channel succeeds.
            if (!includeLegacyRoofingContext) {
                const absoluteProposalLink = `${config.frontend.url.replace(/\/$/, '')}${proposalLink}`;
                const proposalNumber = p.proposalNumber || p.quote?.quoteNumber || proposal.id;
                const company = await this.getPublicCompanyProfile(tenantId);

                if (deliveryMethod === 'email' || deliveryMethod === 'email_sms') {
                    const emailKey = automationIdempotencyService.buildKey(tenantId, 'proposal.sent', 'Proposal', id, `email:${leadEmail}`);
                    const emailOutcome = await automationIdempotencyService.runOnce(
                        tenantId,
                        emailKey,
                        { eventName: 'proposal.sent', entityType: 'Proposal', entityId: id, actionType: `email:${leadEmail}` },
                        async () => {
                            const { buffer, fileName } = await this.generatePdf(id, tenantId);
                            const safeCompanyName = this.escapeHtml(company.companyName || 'Your sales team');
                            const safeLeadName = this.escapeHtml(leadName || 'Customer');
                            const safeProposalNumber = this.escapeHtml(proposalNumber);
                            const safeLink = this.escapeHtml(absoluteProposalLink);
                            const delivery = await tenantMailerService.sendTenantEmail({
                                tenantId,
                                useSystemSender: true,
                                preferredUserId: lead?.assignedTo?.userId || undefined,
                                to: leadEmail!,
                                subject: `Proposal ${proposalNumber} from ${company.companyName || 'your sales team'}`,
                                html: `<p>Hi ${safeLeadName},</p><p>Your proposal <strong>${safeProposalNumber}</strong> from ${safeCompanyName} is ready.</p><p><a href="${safeLink}">Review and respond to your proposal</a></p><p>A PDF copy is attached for your records.</p>`,
                                text: `Hi ${leadName},\n\nYour proposal ${proposalNumber} from ${company.companyName || 'your sales team'} is ready: ${absoluteProposalLink}\n\nA PDF copy is attached for your records.`,
                                relatedEntityType: 'Proposal',
                                relatedEntityId: id,
                                attachments: [{ filename: fileName, content: buffer, contentType: 'application/pdf' }],
                            });
                            if (!delivery.sent) {
                                throw new ServiceUnavailableError(`Proposal email delivery failed. ${delivery.error || 'Check the tenant mail settings and try again.'}`);
                            }
                            return delivery;
                        },
                    );
                    if (!emailOutcome.executed && emailOutcome.skippedReason !== 'duplicate') {
                        throw new ConflictError('Proposal email delivery is already being processed.');
                    }
                    emailAlreadySent = true;
                }

                if (deliveryMethod === 'sms' || deliveryMethod === 'email_sms') {
                    const smsKey = automationIdempotencyService.buildKey(tenantId, 'proposal.sent', 'Proposal', id, `sms:${leadPhone}`);
                    const smsOutcome = await automationIdempotencyService.runOnce(
                        tenantId,
                        smsKey,
                        { eventName: 'proposal.sent', entityType: 'Proposal', entityId: id, actionType: `sms:${leadPhone}` },
                        async () => {
                            const delivery = await smsService.sendSmsDetailed({
                                tenantId,
                                to: leadPhone!,
                                message: `${company.companyName || 'Your sales team'} sent proposal ${proposalNumber}: ${absoluteProposalLink}`,
                            });
                            if (!delivery.sent) {
                                throw new ServiceUnavailableError(`Proposal SMS delivery failed. ${delivery.error || 'Check the SMS settings and try again.'}`);
                            }
                            return delivery;
                        },
                    );
                    if (!smsOutcome.executed && smsOutcome.skippedReason !== 'duplicate') {
                        throw new ConflictError('Proposal SMS delivery is already being processed.');
                    }
                    smsAlreadySent = true;
                }
            }

            const sentAt = new Date();
            const sentUpdate = { status: 'SENT' as const, sentAt, publicToken, deliveryMethod };
            const sentEvent = {
                tenantId,
                proposalId: proposal.id,
                leadId: proposal.leadId || '',
                leadName,
                dealId: p.projectId || undefined,
                projectId: p.projectId || undefined,
                clientId: p.clientId || p.quote?.clientId || undefined,
                contactId: p.contactId || undefined,
                leadEmail,
                leadPhone,
                quoteId: proposal.quoteId,
                quoteNumber: p.quote?.quoteNumber || '',
                proposalPdfUrl: p.pdfUrl || undefined,
                aiReportUrl,
                deliveryMethod,
                publicToken,
                proposalLink,
                total: p.quote ? Number(p.quote.total) : 0,
                salesRepId,
                ownerUserId: lead?.assignedTo?.userId || undefined,
                recipientEmail: leadEmail,
                emailAlreadySent,
                smsAlreadySent,
            };
            if (includeLegacyRoofingContext) {
                await proposalsRepository.update(id, tenantId, sentUpdate as any);
            } else {
                await prisma.$transaction(async (tx) => {
                    const quoteLock = await tx.$queryRaw<Array<{ id: string }>>`
                        SELECT "id" FROM "Quote" WHERE "id" = ${proposal.quoteId} AND "tenantId" = ${tenantId} FOR UPDATE
                    `;
                    if (!quoteLock.length) throw new NotFoundError('Linked proposal quote not found');
                    const proposalLock = await tx.$queryRaw<Array<{ id: string }>>`
                        SELECT "id" FROM "Proposal"
                        WHERE "id" = ${id} AND "tenantId" = ${tenantId} AND "publicToken" = ${publicToken}
                        FOR UPDATE
                    `;
                    if (!proposalLock.length) throw new ConflictError('The proposal link changed before delivery could be recorded');
                    const current = await tx.proposal.findFirst({
                        where: { id, tenantId, publicToken },
                        select: { status: true },
                    });
                    if (!current || !['DRAFT', 'GENERATED'].includes(current.status)) {
                        throw new ConflictError('The proposal changed status before delivery could be recorded');
                    }
                    await proposalsRepository.update(id, tenantId, sentUpdate as any, tx);
                    const quoteUpdate = await tx.quote.updateMany({
                        where: { id: proposal.quoteId, tenantId, status: { in: ['DRAFT', 'SENT', 'VIEWED'] } },
                        data: { status: 'SENT', sentAt },
                    });
                    if (quoteUpdate.count !== 1) {
                        throw new ConflictError('The linked quote changed status before delivery could be recorded');
                    }
                    await domainEventOutbox.enqueue(tx, 'proposal.sent', sentEvent, {
                        entityType: 'Proposal', entityId: proposal.id,
                        dedupeKey: `proposal.sent:${proposal.id}`,
                    });
                });
            }

            if (includeLegacyRoofingContext) eventBus.emit('proposal.sent', sentEvent);

            activityLogger.log({
                tenantId,
                entityType: 'Proposal',
                entityId: id,
                action: 'STATUS_CHANGE',
                module: 'proposals',
                description: `Proposal "${p.proposalNumber}" sent to ${leadName} via ${deliveryMethod}`,
                userId: salesRepId,
                metadata: { deliveryMethod, proposalLink, leadEmail, leadPhone, emailAlreadySent, smsAlreadySent },
            });

            logger.info('[ProposalsService] Proposal sent', {
                proposalId: id,
                deliveryMethod,
                leadName,
                emailAlreadySent,
                smsAlreadySent,
            });

            return {
                success: true,
                status: 'SENT',
                proposalLink,
                deliveryMethod,
                proposalNumber: p.proposalNumber,
            };
        };

        if (includeLegacyRoofingContext) return sendOnce();

        const key = automationIdempotencyService.buildKey(tenantId, 'proposal.sent', 'Proposal', id, `deliver:${deliveryMethod}`);
        const outcome = await automationIdempotencyService.runOnce(
            tenantId,
            key,
            { eventName: 'proposal.sent', entityType: 'Proposal', entityId: id, actionType: `deliver:${deliveryMethod}` },
            sendOnce,
        );
        if (!outcome.executed || !outcome.result) {
            throw new ConflictError('This proposal send is already complete or currently being processed.');
        }
        return outcome.result;
    }

    // ── Stage 4: Track Proposal View ────────────────────────────────────

    async trackView(token: string): Promise<void> {
        let claims: PublicLinkClaims;
        try {
            claims = verifyPublicLinkToken(token, 'proposal');
        } catch {
            return;
        }

        if (!await isLegacyRoofingAutomationEnabled(claims.tenantId)) {
            const identity = await prisma.proposal.findFirst({
                where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
                select: { quoteId: true },
            });
            if (!identity) return;
            await prisma.$transaction(async (tx) => {
                const quoteLock = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${identity.quoteId} AND "tenantId" = ${claims.tenantId} FOR UPDATE
                `;
                if (!quoteLock.length) return;
                const proposalLock = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Proposal"
                    WHERE "id" = ${claims.entityId} AND "tenantId" = ${claims.tenantId} AND "publicToken" = ${token}
                    FOR UPDATE
                `;
                if (!proposalLock.length) return;
                const proposal = await tx.proposal.findFirst({
                    where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
                    select: { id: true, status: true, viewCount: true, leadId: true, projectId: true, clientId: true, contactId: true },
                });
                const quote = await tx.quote.findFirst({
                    where: { id: identity.quoteId, tenantId: claims.tenantId },
                    select: { status: true, firstViewedAt: true, clientId: true },
                });
                if (!proposal || !quote) return;

                const now = new Date();
                const firstView = proposal.status === 'SENT';
                await tx.proposal.update({
                    where: { id: proposal.id, tenantId: claims.tenantId },
                    data: {
                        ...(firstView && { status: 'VIEWED' }),
                        viewCount: { increment: 1 },
                        lastViewedAt: now,
                    },
                });
                const quoteView = await stripUnsupportedQuoteSignatureFields({
                    ...(quote.status === 'SENT' && { status: 'VIEWED' }),
                    viewCount: { increment: 1 },
                    firstViewedAt: quote.firstViewedAt || now,
                    lastViewedAt: now,
                });
                await tx.quote.update({
                    where: { id_tenantId: { id: identity.quoteId, tenantId: claims.tenantId } },
                    data: quoteView as any,
                    select: { id: true },
                });
                if (!firstView) return;

                const lead = proposal.leadId
                    ? await tx.lead.findFirst({
                        where: { id: proposal.leadId, tenantId: claims.tenantId },
                        select: { firstName: true, lastName: true, assignedTo: { select: { userId: true } } },
                    })
                    : null;
                await domainEventOutbox.enqueue(tx, 'proposal.viewed', {
                    tenantId: claims.tenantId,
                    proposalId: proposal.id,
                    leadId: proposal.leadId || '',
                    leadName: lead ? `${lead.firstName} ${lead.lastName}`.trim() : 'Direct deal proposal',
                    dealId: proposal.projectId || undefined,
                    projectId: proposal.projectId || undefined,
                    clientId: proposal.clientId || quote.clientId || undefined,
                    contactId: proposal.contactId || undefined,
                    ownerUserId: lead?.assignedTo?.userId || undefined,
                    viewCount: proposal.viewCount + 1,
                }, {
                    entityType: 'Proposal', entityId: proposal.id,
                    dedupeKey: `proposal.viewed:${proposal.id}:first`,
                });
            });
            return;
        }

        const now = new Date();
        const firstView = await (prisma as any).proposal.updateMany({
            where: {
                id: claims.entityId,
                tenantId: claims.tenantId,
                publicToken: token,
                status: 'SENT',
            },
            data: {
                status: 'VIEWED',
                viewCount: { increment: 1 },
                lastViewedAt: now,
            },
        });

        if (firstView.count === 0) {
            await (prisma as any).proposal.updateMany({
                where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
                data: { viewCount: { increment: 1 }, lastViewedAt: now },
            });
            return;
        }

        const proposal = await (prisma as any).proposal.findFirst({
            where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
            select: {
                id: true,
                tenantId: true,
                leadId: true,
                projectId: true,
                clientId: true,
                contactId: true,
                viewCount: true,
                quote: { select: { clientId: true } },
            },
        });
        if (!proposal) return;

        const lead = proposal.leadId
            ? await prisma.lead.findUnique({
                where: { id_tenantId: { id: proposal.leadId, tenantId: proposal.tenantId } },
                select: {
                    firstName: true,
                    lastName: true,
                    assignedTo: { select: { userId: true } },
                },
            })
            : null;

        const leadName = lead
            ? `${lead.firstName} ${lead.lastName}`.trim()
            : 'Direct deal proposal';

        eventBus.emit('proposal.viewed', {
            tenantId: proposal.tenantId,
            proposalId: proposal.id,
            leadId: proposal.leadId || '',
            leadName,
            dealId: proposal.projectId || undefined,
            projectId: proposal.projectId || undefined,
            clientId: proposal.clientId || proposal.quote?.clientId || undefined,
            contactId: proposal.contactId || undefined,
            ownerUserId: lead?.assignedTo?.userId || undefined,
            viewCount: proposal.viewCount,
        });

        logger.info('[ProposalsService] First proposal view tracked', {
            proposalId: proposal.id,
            leadName,
        });
    }

    // ── Public: get proposal by token (for e-signature) ─────────────────

    async getByPublicToken(token: string) {
        const claims = this.verifyProposalPublicToken(token);
        const proposal = await proposalsRepository.findByPublicToken(
            token,
            claims.tenantId,
            claims.entityId,
        );
        if (!proposal) throw new NotFoundError('Proposal not found or link has expired');
        return this.buildPublicProposalPayload(proposal);
    }

    // ── Public: sign proposal ───────────────────────────────────────────

    async signProposal(token: string, data: {
        signedByName: string;
        signatureData?: string;
        initials?: string;
        ipAddress?: string;
    }) {
        const claims = this.verifyProposalPublicToken(token);
        const identity = await prisma.proposal.findFirst({
            where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
            select: { quoteId: true },
        });
        if (!identity) throw new NotFoundError('Proposal not found or link has expired');
        const isLegacy = await isLegacyRoofingAutomationEnabled(claims.tenantId);
        const now = new Date();
        const result = await (prisma as any).$transaction(async (tx: any) => {
            if (!isLegacy) {
                const quoteLock = await tx.$queryRaw`SELECT "id" FROM "Quote" WHERE "id" = ${identity.quoteId} AND "tenantId" = ${claims.tenantId} FOR UPDATE` as Array<{ id: string }>;
                if (!quoteLock.length) throw new NotFoundError('Linked proposal quote not found');
            }
            const locked = await tx.$queryRaw`
                SELECT "id"
                FROM "Proposal"
                WHERE "id" = ${claims.entityId}
                  AND "tenantId" = ${claims.tenantId}
                  AND "publicToken" = ${token}
                FOR UPDATE
            ` as Array<{ id: string }>;
            if (locked.length === 0) {
                throw new NotFoundError('Proposal not found or link has expired');
            }

            const proposal = await tx.proposal.findFirst({
                where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
                include: {
                    quote: { select: { quoteNumber: true, total: true, clientId: true } },
                },
            });
            if (!proposal) throw new NotFoundError('Proposal not found or link has expired');

            if (proposal.status === 'ACCEPTED') {
                return { proposal, transitioned: false };
            }
            if (!['SENT', 'GENERATED', 'VIEWED'].includes(proposal.status)) {
                throw new BadRequestError(`This proposal has already been ${proposal.status.toLowerCase()}`);
            }

            await tx.proposal.update({
                where: { id: proposal.id },
                data: {
                    status: 'ACCEPTED',
                    signedAt: now,
                    signedByName: data.signedByName,
                    signatureData: data.signatureData || null,
                    initials: data.initials || null,
                    signerIpAddress: data.ipAddress || null,
                },
            });

            if (!isLegacy) {
                const signatureData = String(data.signatureData || '').trim();
                const quoteSignedUpdate = await stripUnsupportedQuoteSignatureFields({
                    status: 'SIGNED',
                    isContract: true,
                    acceptedAt: now,
                    signedAt: now,
                    signedBy: data.signedByName,
                    signatureType: signatureData.startsWith('data:image') ? 'drawn' : signatureData ? 'typed' : null,
                    signatureData: signatureData || null,
                    signerIpAddress: data.ipAddress || null,
                });
                const quoteUpdate = await tx.quote.updateMany({
                    where: { id: proposal.quoteId, tenantId: claims.tenantId, status: { in: ['DRAFT', 'SENT', 'VIEWED'] } },
                    data: quoteSignedUpdate as any,
                });
                if (quoteUpdate.count !== 1) {
                    throw new ConflictError('The linked quote changed status before signing could be recorded');
                }
            }

            const existingSignedContract = await tx.signedContract.findFirst({
                where: { tenantId: proposal.tenantId, proposalId: proposal.id },
                select: { id: true },
            });
            if (!existingSignedContract) {
                await tx.signedContract.create({
                    data: {
                        proposalId: proposal.id,
                        leadId: proposal.leadId,
                        clientId: proposal.clientId,
                        fullLegalName: data.signedByName,
                        signatureImage: data.signatureData || '',
                        initials: data.initials || '',
                        dateSigned: now,
                        ipAddress: data.ipAddress || 'unknown',
                        tenantId: proposal.tenantId,
                    },
                });
            }

            const lead = proposal.leadId
                ? await tx.lead.findFirst({
                    where: { id: proposal.leadId, tenantId: proposal.tenantId },
                    select: {
                        firstName: true,
                        lastName: true,
                        email: true,
                        phone: true,
                        assignedTo: { select: { userId: true } },
                        assignedToId: true,
                    },
                })
                : null;
            if (!isLegacy) {
                await domainEventOutbox.enqueue(tx, 'proposal.accepted', {
                    tenantId: proposal.tenantId,
                    proposalId: proposal.id,
                    leadId: proposal.leadId || '',
                    leadName: lead ? `${lead.firstName} ${lead.lastName}` : '',
                    dealId: proposal.projectId || undefined,
                    projectId: proposal.projectId || undefined,
                    clientId: proposal.clientId || proposal.quote?.clientId || undefined,
                    contactId: proposal.contactId || undefined,
                    quoteId: proposal.quoteId,
                    quoteNumber: proposal.quote?.quoteNumber || '',
                    total: proposal.quote ? Number(proposal.quote.total) : 0,
                    clientEmail: lead?.email || undefined,
                    clientPhone: lead?.phone || undefined,
                    salesRepId: lead?.assignedToId || undefined,
                    ownerUserId: lead?.assignedTo?.userId,
                }, {
                    entityType: 'Proposal', entityId: proposal.id,
                    dedupeKey: `proposal.accepted:${proposal.id}`,
                });
            }

            return {
                proposal: { ...proposal, status: 'ACCEPTED', signedAt: now, signedByName: data.signedByName },
                transitioned: true,
                lead,
            };
        });

        const proposal = result.proposal;

        if (!result.transitioned) {
            return { success: true, status: 'ACCEPTED', proposalNumber: proposal.proposalNumber };
        }

        if (isLegacy) {
            const lead = result.lead;
            eventBus.emit('proposal.accepted', {
                tenantId: proposal.tenantId,
                proposalId: proposal.id,
                leadId: proposal.leadId || '',
                leadName: lead ? `${lead.firstName} ${lead.lastName}` : '',
                dealId: (proposal as any).projectId || undefined,
                projectId: (proposal as any).projectId || undefined,
                clientId: (proposal as any).clientId || (proposal as any).quote?.clientId || undefined,
                contactId: (proposal as any).contactId || undefined,
                quoteId: proposal.quoteId,
                quoteNumber: (proposal as any).quote?.quoteNumber || '',
                total: (proposal as any).quote ? Number((proposal as any).quote.total) : 0,
                clientEmail: lead?.email || undefined,
                clientPhone: lead?.phone || undefined,
                salesRepId: lead?.assignedToId || undefined,
                ownerUserId: lead?.assignedTo?.userId,
            });
        }

        activityLogger.log({
            tenantId: proposal.tenantId,
            entityType: 'Proposal',
            entityId: proposal.id,
            action: 'STATUS_CHANGE',
            module: 'proposals',
            description: `Proposal "${(proposal as any).proposalNumber}" accepted and signed by ${data.signedByName}`,
            metadata: { action: 'accept', signedByName: data.signedByName, initials: data.initials },
        });

        return { success: true, status: 'ACCEPTED', proposalNumber: (proposal as any).proposalNumber };
    }

    // ── Public: decline proposal ────────────────────────────────────────

    async declineProposal(token: string) {
        const claims = this.verifyProposalPublicToken(token);
        const identity = await prisma.proposal.findFirst({
            where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
            select: { quoteId: true },
        });
        if (!identity) throw new NotFoundError('Proposal not found or link has expired');
        const isLegacy = await isLegacyRoofingAutomationEnabled(claims.tenantId);
        const result = await (prisma as any).$transaction(async (tx: any) => {
            if (!isLegacy) {
                const quoteLock = await tx.$queryRaw`SELECT "id" FROM "Quote" WHERE "id" = ${identity.quoteId} AND "tenantId" = ${claims.tenantId} FOR UPDATE` as Array<{ id: string }>;
                if (!quoteLock.length) throw new NotFoundError('Linked proposal quote not found');
            }
            const locked = await tx.$queryRaw`
                SELECT "id"
                FROM "Proposal"
                WHERE "id" = ${claims.entityId}
                  AND "tenantId" = ${claims.tenantId}
                  AND "publicToken" = ${token}
                FOR UPDATE
            ` as Array<{ id: string }>;
            if (locked.length === 0) {
                throw new NotFoundError('Proposal not found or link has expired');
            }

            const proposal = await tx.proposal.findFirst({
                where: { id: claims.entityId, tenantId: claims.tenantId, publicToken: token },
                include: { quote: { select: { quoteNumber: true, total: true, clientId: true } } },
            });
            if (!proposal) throw new NotFoundError('Proposal not found or link has expired');
            if (proposal.status === 'DECLINED') {
                return { proposal, transitioned: false };
            }
            if (!['SENT', 'GENERATED', 'VIEWED'].includes(proposal.status)) {
                throw new BadRequestError(`This proposal has already been ${proposal.status.toLowerCase()}`);
            }

            await tx.proposal.update({
                where: { id: proposal.id },
                data: { status: 'DECLINED' },
            });
            if (!isLegacy) {
                const quoteUpdate = await tx.quote.updateMany({
                    where: { id: proposal.quoteId, tenantId: claims.tenantId, status: { in: ['DRAFT', 'SENT', 'VIEWED'] } },
                    data: { status: 'REJECTED', rejectedAt: new Date() },
                });
                if (quoteUpdate.count !== 1) {
                    throw new ConflictError('The linked quote changed status before declining could be recorded');
                }
                await domainEventOutbox.enqueue(tx, 'proposal.declined', {
                    tenantId: proposal.tenantId,
                    proposalId: proposal.id,
                    leadId: proposal.leadId || '',
                    dealId: proposal.projectId || undefined,
                    projectId: proposal.projectId || undefined,
                    clientId: proposal.clientId || proposal.quote?.clientId || undefined,
                    contactId: proposal.contactId || undefined,
                    quoteId: proposal.quoteId,
                    quoteNumber: proposal.quote?.quoteNumber || '',
                    ownerUserId: undefined,
                }, {
                    entityType: 'Proposal', entityId: proposal.id,
                    dedupeKey: `proposal.declined:${proposal.id}`,
                });
            }
            return { proposal: { ...proposal, status: 'DECLINED' }, transitioned: true };
        });

        const proposal = result.proposal;
        if (!result.transitioned) {
            return { success: true, status: 'DECLINED', proposalNumber: proposal.proposalNumber };
        }

        if (isLegacy) {
            eventBus.emit('proposal.declined', {
                tenantId: proposal.tenantId,
                proposalId: proposal.id,
                leadId: proposal.leadId || '',
                dealId: (proposal as any).projectId || undefined,
                projectId: (proposal as any).projectId || undefined,
                clientId: (proposal as any).clientId || (proposal as any).quote?.clientId || undefined,
                contactId: (proposal as any).contactId || undefined,
                quoteId: proposal.quoteId,
                quoteNumber: (proposal as any).quote?.quoteNumber || '',
                ownerUserId: undefined,
            });
        }

        activityLogger.log({
            tenantId: proposal.tenantId,
            entityType: 'Proposal',
            entityId: proposal.id,
            action: 'STATUS_CHANGE',
            module: 'proposals',
            description: `Proposal "${(proposal as any).proposalNumber}" declined via public link`,
            metadata: { action: 'decline' },
        });

        return { success: true, status: 'DECLINED', proposalNumber: (proposal as any).proposalNumber };
    }
}

export const proposalsService = new ProposalsService();
