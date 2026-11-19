import { quotesRepository } from './quotes.repository';
import { CreateQuoteDto, UpdateQuoteDto, QuoteQueryDto, toQuoteResponseDto } from './quotes.dto';
import { NotFoundError, BadRequestError, ConflictError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { config } from '../../config';
import { prisma } from '../../config/database';
import { createHash, randomUUID } from 'crypto';
import { notificationsService } from '../notifications/notifications.service';
import { generateQuoteContractPdfBuffer } from './quote-contract-pdf';
import { quoteSignatureReminderService } from './quote-signature-reminder.service';
import { buildQuoteSelect, stripUnsupportedQuoteSignatureFields } from './quote-schema-compat';
import { logger } from '../../common/utils/logger';
import { isLegacyRoofingAutomationEnabled } from '../automation/legacy-automation.guard';
import { automationIdempotencyService } from '../automation/automation-idempotency.service';
import { syncSalesProposal, validateSalesProposalLinks } from './sales-proposal-compat';
import fs from 'fs';
import path from 'path';
import {
    createPublicLinkToken,
    PublicLinkClaims,
    verifyPublicLinkToken,
} from '../../common/security/public-link-token';

type QuoteContractRecord = any;

interface CompanyProfile {
    companyName: string;
    email?: string;
    phone?: string;
    address?: string;
    logoUrl?: string | null;
}

interface RecipientProfile {
    name: string;
    email?: string;
    phone?: string;
    company?: string;
    address?: string;
}

export class QuotesService {
    private verifyQuotePublicToken(token: string): PublicLinkClaims {
        try {
            return verifyPublicLinkToken(token, 'quote');
        } catch {
            throw new NotFoundError('Proposal not found or link has expired');
        }
    }

    private buildPublicLink(token: string) {
        const frontendUrl = config.frontend.url.replace(/\/$/, '');
        return `${frontendUrl}/proposal/sign/${token}`;
    }

    private formatCurrency(value: number | string, currency = 'CAD') {
        const amount = typeof value === 'string' ? Number.parseFloat(value) : value;
        return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(Number.isFinite(amount) ? amount : 0);
    }

    private joinAddress(parts: Array<string | null | undefined>) {
        return parts.map((part) => String(part || '').trim()).filter(Boolean).join(', ');
    }

    private asNumberOrNull(value: unknown) {
        if (value === null || value === undefined || value === '') {
            return null;
        }
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    private hasDigitalSignature(quote: QuoteContractRecord) {
        return Boolean(
            quote?.signedAt
            || quote?.signedBy
            || quote?.signedPdfFileId
            || (typeof quote?.signatureData === 'string' && quote.signatureData.trim()),
        );
    }

    private isLegacyAcceptedAwaitingSignature(quote: QuoteContractRecord) {
        return quote?.status === 'ACCEPTED' && !this.hasDigitalSignature(quote);
    }

    private buildRoofEstimateSummary(roofEstimate: any) {
        if (!roofEstimate) {
            return null;
        }

        const latestTakeoff = Array.isArray(roofEstimate.takeoffs) ? roofEstimate.takeoffs[0] : null;

        return {
            id: roofEstimate.id,
            address: roofEstimate.address || null,
            satelliteImageUrl: roofEstimate.satelliteImageUrl || null,
            roofAreaSqft: this.asNumberOrNull(roofEstimate.roofAreaSqft),
            trueSurfaceAreaSqft: this.asNumberOrNull(roofEstimate.trueSurfaceAreaSqft),
            pitch: roofEstimate.pitch || null,
            roofType: roofEstimate.roofType || null,
            stories: this.asNumberOrNull(roofEstimate.stories),
            layers: this.asNumberOrNull(roofEstimate.layers),
            pricePerSqft: this.asNumberOrNull(roofEstimate.pricePerSqft),
            totalEstimate: this.asNumberOrNull(roofEstimate.totalEstimate),
            confidence: this.asNumberOrNull(roofEstimate.confidence),
            measurementSource: roofEstimate.measurementSource || null,
            notes: roofEstimate.notes || null,
            photoUrls: Array.isArray(roofEstimate.photoUrls) ? roofEstimate.photoUrls : [],
            takeoff: latestTakeoff ? {
                id: latestTakeoff.id,
                scenarioName: latestTakeoff.scenarioName || null,
                materialType: latestTakeoff.materialType || null,
                adjustedAreaSqft: this.asNumberOrNull(latestTakeoff.adjustedAreaSqft),
                wasteFactor: this.asNumberOrNull(latestTakeoff.wasteFactor),
                subtotal: this.asNumberOrNull(latestTakeoff.subtotal),
                laborCost: this.asNumberOrNull(latestTakeoff.laborCost),
                materialCost: this.asNumberOrNull(latestTakeoff.materialCost),
                accessoryCost: this.asNumberOrNull(latestTakeoff.accessoryCost),
                tearOffCost: this.asNumberOrNull(latestTakeoff.tearOffCost),
                totalPrice: this.asNumberOrNull(latestTakeoff.totalPrice),
                items: Array.isArray(latestTakeoff.items)
                    ? latestTakeoff.items.map((item: any) => ({
                        id: item.id,
                        description: item.description,
                        category: item.category || null,
                        quantity: this.asNumberOrNull(item.quantity),
                        unit: item.unit || null,
                        unitPrice: this.asNumberOrNull(item.unitPrice),
                        wasteFactor: this.asNumberOrNull(item.wasteFactor),
                        wasteQuantity: this.asNumberOrNull(item.wasteQuantity),
                        totalQuantity: this.asNumberOrNull(item.totalQuantity),
                        totalPrice: this.asNumberOrNull(item.totalPrice),
                    }))
                    : [],
            } : null,
        };
    }

    private async resolveUserId(userOrEmployeeId?: string | null): Promise<string | undefined> {
        const normalizedId = String(userOrEmployeeId || '').trim();
        if (!normalizedId) {
            return undefined;
        }

        const employee = await prisma.employee.findUnique({
            where: { id: normalizedId },
            select: { userId: true },
        });
        if (employee?.userId) {
            return employee.userId;
        }

        const user = await prisma.user.findUnique({
            where: { id: normalizedId },
            select: { id: true },
        });
        return user?.id;
    }

    private async getCompanyProfile(tenantId: string): Promise<CompanyProfile> {
        const settings = await prisma.tenantSettings.findUnique({
            where: { tenantId },
            include: { tenant: { select: { name: true, logo: true } } },
        });

        const integrations = settings?.integrations && typeof settings.integrations === 'object'
            ? (settings.integrations as Record<string, unknown>)
            : {};

        return {
            companyName: String(integrations.companyName ?? settings?.tenant?.name ?? 'ZODO'),
            email: String(integrations.companyEmail ?? '') || undefined,
            phone: String(integrations.companyPhone ?? '') || undefined,
            address: String(integrations.companyAddress ?? '') || undefined,
            logoUrl: settings?.tenant?.logo || null,
        };
    }

    private resolveRecipientProfile(quote: QuoteContractRecord): RecipientProfile {
        const client = quote.client;
        const lead = quote.lead;
        const linkedContact = quote.proposals?.[0]?.contact;
        const contact = linkedContact?.tenantId === quote.tenantId ? linkedContact : null;
        const leadName = [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim();

        return {
            name: contact?.contactName || client?.clientName || leadName || lead?.companyName || 'Client',
            email: contact?.email || client?.primaryEmail || lead?.email || undefined,
            phone: contact?.mobilePhone || contact?.officePhone || client?.primaryPhone || lead?.phone || undefined,
            company: client?.companyName || lead?.companyName || undefined,
            address: lead?.propertyAddress
                || this.joinAddress([
                    client?.streetAddress,
                    client?.city,
                    client?.province,
                    client?.postalCode,
                    client?.country,
                ])
                || undefined,
        };
    }

    private buildContractSnapshot(
        quote: QuoteContractRecord,
        company: CompanyProfile,
        recipient: RecipientProfile,
        contractVersion: number,
        includeLegacyRoofingContext = false,
    ) {
        const issueDate = new Date(quote.issueDate).toISOString();
        const validUntil = new Date(quote.validUntil).toISOString();
        const items = (quote.items || []).map((item: any) => ({
            description: item.description,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice),
            total: Number(item.total),
        }));

        return {
            contractVersion,
            quoteId: quote.id,
            quoteNumber: quote.quoteNumber,
            issueDate,
            validUntil,
            currency: quote.currency || 'CAD',
            company,
            client: {
                name: recipient.name,
                email: recipient.email || null,
                phone: recipient.phone || null,
                company: recipient.company || null,
                address: recipient.address || null,
            },
            project: {
                title: quote.quoteNumber,
                address: includeLegacyRoofingContext ? (quote.roofEstimate?.address || recipient.address || null) : (recipient.address || null),
                jobType: includeLegacyRoofingContext ? (quote.roofEstimate?.roofType || 'Professional Service') : 'Professional Service',
                recipientType: quote.leadId ? 'lead' : 'client',
            },
            scopeOfWork: quote.proposals?.[0]?.scopeOfWork || quote.notes || null,
            items,
            subtotal: Number(quote.subtotal),
            taxRate: quote.taxRate ? Number(quote.taxRate) : 0,
            taxAmount: Number(quote.taxAmount),
            discountAmount: Number(quote.discountAmount),
            total: Number(quote.total),
            notes: quote.proposals?.[0]?.customMessageToClient || quote.notes || null,
            terms: quote.proposals?.[0]?.termsAndConditions || quote.terms || null,
            roofEstimate: includeLegacyRoofingContext ? this.buildRoofEstimateSummary(quote.roofEstimate) : null,
        };
    }

    private buildPublicPayload(
        quote: QuoteContractRecord,
        company: CompanyProfile,
        recipient: RecipientProfile,
        includeLegacyRoofingContext = false,
    ) {
        const snapshot = quote.contractSnapshot && typeof quote.contractSnapshot === 'object'
            ? quote.contractSnapshot as Record<string, any>
            : null;

        const sourceCompany = snapshot?.company ?? company;
        const sourceClient = snapshot?.client ?? {
            name: recipient.name,
            email: recipient.email || null,
            phone: recipient.phone || null,
            company: recipient.company || null,
            address: recipient.address || null,
        };
        const sourceProject = snapshot?.project ?? {
            title: quote.quoteNumber,
            address: includeLegacyRoofingContext ? (quote.roofEstimate?.address || recipient.address || null) : (recipient.address || null),
            jobType: includeLegacyRoofingContext ? (quote.roofEstimate?.roofType || 'Professional Service') : 'Professional Service',
            recipientType: quote.leadId ? 'lead' : 'client',
        };
        const sourceRoofEstimate = includeLegacyRoofingContext
            ? (snapshot?.roofEstimate ?? this.buildRoofEstimateSummary(quote.roofEstimate))
            : null;
        const sourceItems = snapshot?.items ?? (quote.items || []).map((item: any) => ({
            description: item.description,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice),
            total: Number(item.total),
        }));
        const requiresDigitalSignature = this.isLegacyAcceptedAwaitingSignature(quote);
        const publicStatus = requiresDigitalSignature ? 'VIEWED' : quote.status;

        return {
            quoteNumber: snapshot?.quoteNumber || quote.quoteNumber,
            status: publicStatus,
            company: sourceCompany,
            client: sourceClient,
            project: sourceProject,
            issueDate: snapshot?.issueDate || quote.issueDate,
            validUntil: snapshot?.validUntil || quote.validUntil,
            currency: snapshot?.currency || quote.currency,
            subtotal: snapshot?.subtotal ?? Number(quote.subtotal),
            taxRate: snapshot?.taxRate ?? (quote.taxRate ? Number(quote.taxRate) : 0),
            taxAmount: snapshot?.taxAmount ?? Number(quote.taxAmount),
            discountAmount: snapshot?.discountAmount ?? Number(quote.discountAmount),
            total: snapshot?.total ?? Number(quote.total),
            scopeOfWork: snapshot?.scopeOfWork ?? quote.proposals?.[0]?.scopeOfWork ?? quote.notes ?? null,
            notes: snapshot?.notes ?? quote.proposals?.[0]?.customMessageToClient ?? quote.notes ?? null,
            terms: snapshot?.terms ?? quote.proposals?.[0]?.termsAndConditions ?? quote.terms ?? null,
            items: sourceItems,
            signedAt: this.hasDigitalSignature(quote) ? (quote.signedAt ?? null) : null,
            signedBy: quote.signedBy ?? null,
            signatureType: quote.signatureType ?? null,
            isContract: Boolean(quote.isContract),
            contractVersion: quote.contractVersion ?? snapshot?.contractVersion ?? 0,
            roofEstimate: sourceRoofEstimate,
            requiresDigitalSignature,
            canSign: ['SENT', 'VIEWED'].includes(quote.status) || requiresDigitalSignature,
            canReject: ['SENT', 'VIEWED'].includes(quote.status) || requiresDigitalSignature,
        };
    }

    private async loadQuoteContractRecord(
        where: Record<string, unknown>,
        database: Pick<typeof prisma, 'quote'> = prisma,
    ): Promise<QuoteContractRecord | null> {
        const select = await buildQuoteSelect({
            client: {
                select: {
                    id: true,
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
            items: { orderBy: { sortOrder: 'asc' } },
            roofEstimate: {
                select: {
                    id: true,
                    address: true,
                    satelliteImageUrl: true,
                    roofAreaSqft: true,
                    trueSurfaceAreaSqft: true,
                    pitch: true,
                    roofType: true,
                    stories: true,
                    layers: true,
                    pricePerSqft: true,
                    totalEstimate: true,
                    confidence: true,
                    measurementSource: true,
                    notes: true,
                    photoUrls: true,
                    takeoffs: {
                        orderBy: { createdAt: 'desc' },
                        take: 1,
                        include: {
                            items: {
                                orderBy: { sortOrder: 'asc' },
                            },
                        },
                    },
                },
            },
            projects: {
                select: { id: true },
                orderBy: { createdAt: 'desc' },
                take: 1,
            },
            proposals: {
                select: { id: true, projectId: true, scopeOfWork: true, customMessageToClient: true, termsAndConditions: true, contactId: true, publicToken: true, contact: { select: { tenantId: true, contactName: true, email: true, mobilePhone: true, officePhone: true } } },
                orderBy: { createdAt: 'asc' },
                take: 1,
            },
        });

        return database.quote.findFirst({
            where,
            select: select as any,
        });
    }

    private buildProposalPdfBuffer(
        quote: QuoteContractRecord,
        company: CompanyProfile,
        recipient: RecipientProfile,
        snapshot: Record<string, any>,
        signature?: { signedBy: string; signatureType?: string | null; signatureData?: string | null; signedAt: Date },
    ) {
        return generateQuoteContractPdfBuffer({
            companyName: String(snapshot.company?.companyName || company.companyName || 'ZODO'),
            companyEmail: snapshot.company?.email || company.email || undefined,
            companyPhone: snapshot.company?.phone || company.phone || undefined,
            companyAddress: snapshot.company?.address || company.address || undefined,
            quoteNumber: String(snapshot.quoteNumber || quote.quoteNumber),
            issueDate: new Date(snapshot.issueDate || quote.issueDate).toLocaleDateString('en-CA'),
            signedAt: signature?.signedAt?.toLocaleDateString('en-CA'),
            clientName: String(snapshot.client?.name || recipient.name || 'Client'),
            clientEmail: snapshot.client?.email || recipient.email || undefined,
            clientPhone: snapshot.client?.phone || recipient.phone || undefined,
            clientAddress: snapshot.client?.address || recipient.address || undefined,
            serviceAddress: snapshot.project?.address || undefined,
            serviceType: snapshot.project?.jobType || undefined,
            scopeOfWork: snapshot.scopeOfWork || undefined,
            currency: String(snapshot.currency || quote.currency || 'CAD'),
            items: Array.isArray(snapshot.items) ? snapshot.items : [],
            subtotal: Number(snapshot.subtotal || quote.subtotal || 0),
            taxRate: Number(snapshot.taxRate || quote.taxRate || 0) || undefined,
            taxAmount: Number(snapshot.taxAmount || quote.taxAmount || 0),
            discountAmount: Number(snapshot.discountAmount || quote.discountAmount || 0),
            total: Number(snapshot.total || quote.total || 0),
            notes: snapshot.notes || undefined,
            terms: snapshot.terms || undefined,
            signedBy: signature?.signedBy,
            signatureType: signature?.signatureType || undefined,
            signatureData: signature?.signatureData || undefined,
        });
    }

    private async createSignedPdfFile(
        quote: QuoteContractRecord,
        tenantId: string,
        snapshot: Record<string, any>,
        signature: { signedBy: string; signatureType?: string | null; signatureData?: string | null; signedAt: Date },
        database: any = prisma,
    ) {
        const company = await this.getCompanyProfile(tenantId);
        const recipient = this.resolveRecipientProfile(quote);
        const { buffer, fileName } = this.buildProposalPdfBuffer(quote, company, recipient, snapshot, signature);

        const uploadDir = path.resolve(config.upload.uploadPath, tenantId, 'quotes', 'contracts');
        fs.mkdirSync(uploadDir, { recursive: true });

        const storedName = `${randomUUID()}-${fileName}`;
        const filePath = path.join(uploadDir, storedName);
        fs.writeFileSync(filePath, buffer);

        try {
            const savedFile = await database.file.create({
                data: {
                    tenantId,
                    name: fileName,
                    originalName: fileName,
                    mimeType: 'application/pdf',
                    size: BigInt(buffer.length),
                    path: filePath,
                    extension: '.pdf',
                    quoteId: quote.id,
                    clientId: quote.clientId || null,
                    leadId: quote.leadId || null,
                    checksum: createHash('sha256').update(buffer).digest('hex'),
                },
                select: { id: true },
            });

            return { fileId: savedFile.id, filePath };
        } catch (error) {
            fs.rmSync(filePath, { force: true });
            throw error;
        }
    }

    async downloadPdf(id: string, tenantId: string): Promise<{ buffer: Buffer; fileName: string }> {
        const quote = await this.loadQuoteContractRecord({ id, tenantId });
        if (!quote) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const company = await this.getCompanyProfile(tenantId);
        const recipient = this.resolveRecipientProfile(quote);
        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        const snapshot = quote.contractSnapshot && typeof quote.contractSnapshot === 'object'
            ? quote.contractSnapshot as Record<string, any>
            : this.buildContractSnapshot(quote, company, recipient, Number(quote.contractVersion || 1), includeLegacyRoofingContext);

        return this.buildProposalPdfBuffer(quote, company, recipient, snapshot);
    }

    private async notifyQuoteSigner(quote: QuoteContractRecord, signerName: string) {
        if (!quote.createdById) return;
        const ownerUserId = await this.resolveUserId(quote.createdById);
        if (!ownerUserId) return;

        try {
            await notificationsService.create({
                title: 'Proposal Signed',
                message: `${signerName} signed ${quote.quoteNumber}. You can now convert it to a deal.`,
                type: 'SUCCESS',
                userId: ownerUserId,
                tenantId: quote.tenantId,
                actionUrl: `/proposals`,
                actionLabel: 'View Proposal',
            });
        } catch (error) {
            logger.error('[Quotes] Failed to create signed-estimate notification', {
                quoteId: quote.id,
                quoteNumber: quote.quoteNumber,
                tenantId: quote.tenantId,
                ownerUserId,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    private async enqueueLegacyQuoteStatus(
        tx: any, quote: any, oldStatus: string, newStatus: string, dedupeKey: string, createdById?: string,
    ) {
        await domainEventOutbox.enqueue(tx, 'quote.statusChanged', {
            tenantId: quote.tenantId,
            quoteId: quote.id,
            quoteNumber: quote.quoteNumber,
            oldStatus,
            newStatus,
            clientId: quote.clientId || undefined,
            leadId: quote.leadId || undefined,
            total: Number(quote.total),
            createdById,
            items: (quote.items || []).map((item: any) => ({
                description: item.description,
                quantity: Number(item.quantity),
                unitPrice: Number(item.unitPrice),
                total: Number(item.total),
            })),
        }, { entityType: 'Quote', entityId: quote.id, dedupeKey });
    }

    async create(tenantId: string, data: CreateQuoteDto, createdById?: string) {
        const salesProposal = !await isLegacyRoofingAutomationEnabled(tenantId);
        const quote = salesProposal
            ? await prisma.$transaction(async (tx) => {
                const links = await validateSalesProposalLinks(tenantId, data, undefined, tx);
                const created = await quotesRepository.create(tenantId, {
                    ...data,
                    clientId: links.clientId,
                    leadId: links.leadId,
                }, createdById, tx);
                const proposal = await syncSalesProposal(tx, {
                    tenantId,
                    quoteId: created.id,
                    quoteNumber: created.quoteNumber,
                    quoteStatus: created.status,
                    clientId: links.clientId,
                    leadId: links.leadId,
                    dealId: links.deal?.id || null,
                    contactId: links.contactId,
                    title: data.title,
                    description: data.description,
                    terms: data.terms,
                    createdById,
                });
                await domainEventOutbox.enqueue(tx, 'proposal.created', {
                    tenantId,
                    proposalId: proposal.id,
                    quoteId: created.id,
                    proposalNumber: proposal.proposalNumber,
                    dealId: links.deal?.id || undefined,
                    projectId: links.deal?.id || undefined,
                    clientId: links.clientId || undefined,
                    contactId: links.contactId || undefined,
                    leadId: links.leadId || undefined,
                    total: Number(created.total),
                }, {
                    entityType: 'Proposal', entityId: proposal.id,
                    dedupeKey: `proposal.created:${proposal.id}`,
                });
                return { ...created, proposals: [{ ...proposal, project: links.deal ? { name: links.deal.name } : null }] };
            })
            : await prisma.$transaction(async (tx) => {
                const created = await quotesRepository.create(tenantId, data, createdById, tx);
                await domainEventOutbox.enqueue(tx, 'quote.created', {
                    tenantId, quoteId: created.id, quoteNumber: created.quoteNumber,
                    clientId: created.clientId || undefined, leadId: created.leadId || undefined,
                    total: Number(created.total),
                }, { entityType: 'Quote', entityId: created.id, dedupeKey: `quote.created:${created.id}` });
                return created;
            });
        const dto = toQuoteResponseDto(quote);
        const actorUserId = await this.resolveUserId(createdById);

        activityLogger.log({
            tenantId, entityType: 'Quote', entityId: dto.id,
            action: 'CREATE', module: 'quotes',
            description: `Created proposal "${dto.quoteNumber}"`,
            userId: actorUserId,
            metadata: { quoteNumber: dto.quoteNumber, total: dto.total, clientId: dto.client?.id },
        });

        return dto;
    }

    async getById(id: string, tenantId: string) {
        const quote = await quotesRepository.findById(id, tenantId);
        if (!quote) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toQuoteResponseDto(quote);
    }

    async getMany(tenantId: string, query: QuoteQueryDto, accessWhere?: Record<string, unknown>) {
        const { data, total } = await quotesRepository.findMany(tenantId, query, accessWhere);
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(toQuoteResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async update(id: string, tenantId: string, data: UpdateQuoteDto) {
        const existing = await quotesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const existingStatus = String((existing as any).status || '');
        if (['SIGNED', 'ACCEPTED'].includes(existingStatus)) {
            throw new BadRequestError('Signed contracts cannot be edited');
        }
        const salesProposal = !await isLegacyRoofingAutomationEnabled(tenantId);
        if (salesProposal && data.status !== undefined) {
            throw new BadRequestError('Use the proposal send or signing workflow to change its status');
        }
        const quote = salesProposal
            ? await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
                const current = await tx.quote.findFirst({
                    where: { id, tenantId },
                    select: {
                        status: true, clientId: true, leadId: true, createdById: true,
                        projects: { select: { id: true }, orderBy: { createdAt: 'desc' }, take: 1 },
                        proposals: { select: { projectId: true, contactId: true }, orderBy: { createdAt: 'asc' }, take: 1 },
                    },
                });
                if (!current) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
                if (['SIGNED', 'ACCEPTED'].includes(current.status)) {
                    throw new BadRequestError('Signed contracts cannot be edited');
                }
                const currentDealId = current.proposals[0]?.projectId || current.projects[0]?.id || null;
                const links = await validateSalesProposalLinks(tenantId, {
                    dealId: data.dealId !== undefined ? data.dealId : currentDealId,
                    clientId: data.clientId,
                    leadId: data.leadId,
                    contactId: data.contactId,
                }, {
                    clientId: current.clientId,
                    leadId: current.leadId,
                    contactId: current.proposals[0]?.contactId || null,
                }, tx);
                const updated = await quotesRepository.update(id, tenantId, {
                    ...data,
                    clientId: links.clientId,
                    leadId: links.leadId,
                }, tx);
                const proposal = await syncSalesProposal(tx, {
                    tenantId,
                    quoteId: id,
                    quoteNumber: updated.quoteNumber,
                    quoteStatus: updated.status,
                    clientId: links.clientId,
                    leadId: links.leadId,
                    dealId: links.deal?.id || null,
                    contactId: links.contactId,
                    title: data.title,
                    description: data.description,
                    terms: data.terms,
                    createdById: current.createdById,
                });
                return { ...updated, proposals: [{ ...proposal, project: links.deal ? { name: links.deal.name } : null }] };
            })
            : await quotesRepository.update(id, tenantId, data);
        const dto = toQuoteResponseDto(quote);

        activityLogger.log({
            tenantId, entityType: 'Quote', entityId: dto.id,
            action: 'UPDATE', module: 'quotes',
            description: `Updated proposal "${dto.quoteNumber}"`,
            metadata: { updatedFields: Object.keys(data) },
        });

        return dto;
    }

    async delete(id: string, tenantId: string) {
        const existing = await quotesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);

        activityLogger.log({
            tenantId, entityType: 'Quote', entityId: id,
            action: 'DELETE', module: 'quotes',
            description: `Deleted proposal "${(existing as any).quoteNumber || id}"`,
        });

        await quotesRepository.delete(id, tenantId);
    }
    async updateStatus(id: string, tenantId: string, status: string, actorEmployeeId?: string) {
        const existing = await quotesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const actorUserId = await this.resolveUserId(actorEmployeeId);

        const oldStatus = (existing as any).status;
        if (['SIGNED', 'ACCEPTED'].includes(String(oldStatus)) && status !== oldStatus) {
            throw new BadRequestError('Signed contracts cannot change status');
        }
        const salesProposal = !await isLegacyRoofingAutomationEnabled(tenantId);
        if (salesProposal) {
            if (status === oldStatus) return toQuoteResponseDto(existing);
            throw new BadRequestError('Use the proposal send or public response workflow to change its status');
        }

        // Build update data with semantic timestamps
        const updateData: any = { status };
        if (status === 'SENT' && !(existing as any).sentAt) updateData.sentAt = new Date();
        if (status === 'ACCEPTED' && !(existing as any).acceptedAt) updateData.acceptedAt = new Date();
        if (status === 'SIGNED' && !(existing as any).signedAt) {
            updateData.signedAt = new Date();
            updateData.isContract = true;
        }
        if (status === 'REJECTED' && !(existing as any).rejectedAt) updateData.rejectedAt = new Date();

        const transition = await prisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<Array<{ id: string }>>`
                SELECT "id" FROM "Quote" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE
            `;
            if (!locked.length) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
            const current = await tx.quote.findFirst({ where: { id, tenantId }, select: { status: true } });
            if (!current) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
            if (current.status === status) return null;
            if (['SIGNED', 'ACCEPTED'].includes(current.status)) {
                throw new BadRequestError('Signed contracts cannot change status');
            }
            const updated = await quotesRepository.update(id, tenantId, updateData, tx);
            await this.enqueueLegacyQuoteStatus(
                tx, updated, current.status, status,
                `quote.statusChanged:${id}:${randomUUID()}`, actorEmployeeId,
            );
            return { quote: updated, oldStatus: current.status };
        });
        if (!transition) return toQuoteResponseDto(existing);
        const dto = toQuoteResponseDto(transition.quote);

        activityLogger.log({
            tenantId, entityType: 'Quote', entityId: dto.id,
            action: 'STATUS_CHANGE', module: 'quotes',
            description: `Proposal "${dto.quoteNumber}" status: ${transition.oldStatus} → ${status}`,
            userId: actorUserId,
            metadata: { oldStatus: transition.oldStatus, newStatus: status },
        });

        return dto;
    }

    // ── Send quote via email / signature link ───────────────────────────────
    async sendQuote(id: string, tenantId: string, actorEmployeeId?: string) {
        if (await isLegacyRoofingAutomationEnabled(tenantId)) {
            return this.sendQuoteOnce(id, tenantId, actorEmployeeId);
        }
        const current = await this.loadQuoteContractRecord({ id, tenantId });
        if (!current) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (['SENT', 'VIEWED'].includes(String(current.status))) return this.getById(id, tenantId);
        const nextVersion = Math.max(Number(current.contractVersion || 0) + 1, 1);
        const key = automationIdempotencyService.buildKey(tenantId, 'proposal.sent', 'Quote', id, `deliver:v${nextVersion}`);
        const outcome = await automationIdempotencyService.runOnce(
            tenantId,
            key,
            { eventName: 'proposal.sent', entityType: 'Quote', entityId: id, actionType: `deliver:v${nextVersion}` },
            () => this.sendQuoteOnce(id, tenantId, actorEmployeeId),
        );
        if (outcome.executed && outcome.result) return outcome.result;
        const latest = await this.loadQuoteContractRecord({ id, tenantId });
        if (latest && ['SENT', 'VIEWED'].includes(String(latest.status))) return this.getById(id, tenantId);
        throw new ConflictError('This proposal send is already being processed or requires an automation retry');
    }

    private async sendQuoteOnce(id: string, tenantId: string, actorEmployeeId?: string) {
        const quote = await this.loadQuoteContractRecord({ id, tenantId });
        if (!quote) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const actorUserId = await this.resolveUserId(actorEmployeeId);

        const q = quote as QuoteContractRecord;
        if (['SIGNED', 'ACCEPTED'].includes(String(q.status))) {
            throw new BadRequestError('This proposal has already been signed');
        }
        if (['SENT', 'VIEWED'].includes(String(q.status))) {
            return this.getById(id, tenantId);
        }

        const recipient = this.resolveRecipientProfile(q);
        if (!recipient.email) {
            throw new BadRequestError('No email address found for the recipient');
        }

        const company = await this.getCompanyProfile(tenantId);
        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(tenantId);
        const publicToken = includeLegacyRoofingContext
            ? createPublicLinkToken({ resourceType: 'quote', entityId: id, tenantId })
            : await prisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<Array<{ id: string }>>`
                SELECT "id" FROM "Quote" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE
            `;
            if (!locked.length) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
            const current = await tx.quote.findFirst({
                where: { id, tenantId },
                select: { status: true, publicToken: true },
            });
            if (!current || !['DRAFT', 'REJECTED', 'EXPIRED'].includes(current.status)) {
                throw new ConflictError('The proposal changed status before delivery began');
            }
            let token = current.publicToken || '';
            try {
                const claims = verifyPublicLinkToken(token, 'quote');
                if (claims.entityId !== id || claims.tenantId !== tenantId) token = '';
            } catch {
                token = '';
            }
            if (!token) {
                token = createPublicLinkToken({ resourceType: 'quote', entityId: id, tenantId });
                await tx.quote.update({
                    where: { id_tenantId: { id, tenantId } },
                    data: { publicToken: token },
                    select: { id: true },
                });
            }
            return token;
            });
        const contractVersion = Math.max(Number(q.contractVersion || 0) + 1, 1);
        const sentAt = new Date();
        const contractSnapshot = this.buildContractSnapshot(q, company, recipient, contractVersion, includeLegacyRoofingContext);

        const updateData: any = {
            status: 'SENT',
            sentAt,
            publicToken,
            isContract: false,
            contractVersion,
            contractSnapshot,
            viewCount: 0,
            firstViewedAt: null,
            lastViewedAt: null,
            signedAt: null,
            signedBy: null,
            signatureType: null,
            signatureData: null,
            signerIpAddress: null,
            signerUserAgent: null,
            auditTrail: {
                contractVersion,
                sentAt: sentAt.toISOString(),
            },
            signedPdfFileId: null,
            rejectedAt: null,
            acceptedAt: null,
        };
        const publicLink = this.buildPublicLink(publicToken);
        const validDate = new Date(q.validUntil).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });

        const itemsHtml = (q.items || []).map((item: any) =>
            `<tr>
                <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#334155;">${item.description}</td>
                <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#334155;text-align:center;">${item.quantity}</td>
                <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#334155;text-align:right;">${this.formatCurrency(Number(item.unitPrice), q.currency || 'CAD')}</td>
                <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:14px;color:#334155;text-align:right;">${this.formatCurrency(Number(item.total), q.currency || 'CAD')}</td>
            </tr>`
        ).join('');

        // ── Generate legacy estimate PDF attachment only for roofing-enabled tenants ────────────
        const emailAttachments: Array<{ filename: string; content: Buffer; contentType: string }> = [];

        if (includeLegacyRoofingContext && q.roofEstimateId) {
            try {
                const estimate = await prisma.roofEstimate.findFirst({
                    where: { id: q.roofEstimateId, tenantId },
                    include: { client: { select: { clientName: true, companyName: true } } },
                });

                if (estimate) {
                    // Get tenant company name from settings
                    const settings = await prisma.roofEstimateSettings.findUnique({
                        where: { tenantId },
                    });

                    const { generateRoofEstimatePdfBuffer } = await import('../roof-estimator/roof-estimate-pdf');
                    const { buffer, fileName } = generateRoofEstimatePdfBuffer({
                        companyName: settings?.companyName || 'Zodo Roofing',
                        recipientName: recipient.name,
                        recipientType: q.leadId ? 'lead' : 'client',
                        recipientCompany: recipient.company,
                        recipientEmail: recipient.email,
                        recipientPhone: recipient.phone,
                        address: estimate.address,
                        latitude: estimate.latitude,
                        longitude: estimate.longitude,
                        roofAreaSqft: estimate.roofAreaSqft,
                        pricePerSqft: estimate.pricePerSqft,
                        manualAdjustment: estimate.manualAdjustment,
                        totalEstimate: estimate.totalEstimate,
                        confidence: estimate.confidence,
                        aiModel: estimate.aiModel,
                        processingTimeSec: estimate.processingTimeSec,
                        snowMode: estimate.snowMode,
                        estimateId: estimate.id,
                        createdAt: estimate.createdAt.toISOString(),
                        notes: estimate.notes || undefined,
                    });

                    emailAttachments.push({
                        filename: fileName,
                        content: buffer,
                        contentType: 'application/pdf',
                    });
                }
            } catch (pdfErr: any) {
                // Log but don't fail the send — proposal email is more important.
                logger.warn('[Quotes] Failed to generate legacy estimate PDF attachment', { quoteId: q.id, error: pdfErr.message });
            }
        }

        // Send email
        const attachmentNote = emailAttachments.length > 0
            ? `<p style="margin:16px 0 0;font-size:13px;color:#475569;line-height:1.6;">
                <strong>Attached:</strong> Supporting estimate report (PDF).
              </p>`
            : '';

        const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:640px;margin:0 auto;padding:40px 20px;">
  <div style="background:linear-gradient(135deg,#0891B2,#0E7490);border-radius:16px 16px 0 0;padding:32px;text-align:center;">
    <h1 style="margin:0;color:#fff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">${company.companyName}</h1>
    <p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px;">Proposal Ready for Signature</p>
  </div>
  <div style="background:#fff;padding:32px;border-radius:0 0 16px 16px;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
    <p style="margin:0 0 8px;font-size:16px;color:#0F172A;">Hi ${recipient.name},</p>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.6;">
      Your proposal is ready. Review the scope, totals, and terms, then sign online to approve the work.
    </p>
    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:20px;margin-bottom:24px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Proposal Number</td>
          <td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${q.quoteNumber}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Valid Until</td>
          <td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${validDate}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Total Amount</td>
          <td style="padding:4px 0;font-size:18px;color:#0891B2;font-weight:700;text-align:right;">${this.formatCurrency(Number(q.total), q.currency || 'CAD')}</td>
        </tr>
      </table>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">
      <thead>
        <tr style="background:#F1F5F9;">
          <th style="padding:10px 16px;text-align:left;font-size:12px;color:#64748B;font-weight:600;text-transform:uppercase;">Description</th>
          <th style="padding:10px 16px;text-align:center;font-size:12px;color:#64748B;font-weight:600;text-transform:uppercase;">Qty</th>
          <th style="padding:10px 16px;text-align:right;font-size:12px;color:#64748B;font-weight:600;text-transform:uppercase;">Rate</th>
          <th style="padding:10px 16px;text-align:right;font-size:12px;color:#64748B;font-weight:600;text-transform:uppercase;">Amount</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </table>

    ${attachmentNote}
    <div style="text-align:center;margin:32px 0;">
      <a href="${publicLink}" style="display:inline-block;background:linear-gradient(135deg,#0891B2,#0E7490);color:#fff;text-decoration:none;padding:14px 40px;border-radius:10px;font-size:16px;font-weight:600;letter-spacing:0.3px;box-shadow:0 4px 14px rgba(8,145,178,0.4);">
        Review &amp; Sign Proposal
      </a>
    </div>
    <p style="margin:24px 0 0;font-size:12px;color:#94A3B8;text-align:center;line-height:1.5;">
      This proposal is valid until ${validDate}. If you have any questions, reply to this email and we will help right away.
    </p>
  </div>
  <div style="text-align:center;padding:24px;color:#94A3B8;font-size:12px;">
    <p style="margin:0;">© ${new Date().getFullYear()} ${company.companyName} · All rights reserved</p>
  </div>
</div>
</body>
</html>`;

        const deliverEmail = async () => {
            const delivery = await tenantMailerService.sendTenantEmail({
                tenantId,
                useSystemSender: true,
                preferredUserId: actorUserId,
                to: recipient.email!,
                subject: `Proposal ${q.quoteNumber} ready for signature`,
                html,
                text: `Hi ${recipient.name}, your proposal ${q.quoteNumber} for ${this.formatCurrency(Number(q.total), q.currency || 'CAD')} is ready to review and sign: ${publicLink}`,
                relatedEntityType: 'Proposal',
                relatedEntityId: q.id,
                attachments: emailAttachments.length > 0 ? emailAttachments : undefined,
            });
            if (!delivery.sent) {
                throw new BadRequestError(
                    delivery.error || 'Proposal email could not be sent. Configure your mailbox in Settings > Email and try again.',
                );
            }
            return delivery;
        };
        if (includeLegacyRoofingContext) {
            await deliverEmail();
        } else {
            const emailKey = automationIdempotencyService.buildKey(
                tenantId, 'proposal.sent', 'Quote', id, `email:v${contractVersion}:${recipient.email}`,
            );
            const emailOutcome = await automationIdempotencyService.runOnce(
                tenantId,
                emailKey,
                { eventName: 'proposal.sent', entityType: 'Quote', entityId: id, actionType: `email:v${contractVersion}:${recipient.email}` },
                deliverEmail,
            );
            if (!emailOutcome.executed && emailOutcome.skippedReason !== 'duplicate') {
                throw new ConflictError('Proposal email delivery is already being processed or requires an automation retry');
            }
        }

        // Delivery is the source of truth for SENT. A failed SMTP attempt must
        // leave the proposal in its previous state so it can be retried safely.
        const updated = includeLegacyRoofingContext
            ? await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
                const current = await tx.quote.findFirst({ where: { id, tenantId }, select: { status: true } });
                if (!current || !['DRAFT', 'REJECTED', 'EXPIRED'].includes(current.status)) {
                    throw new ConflictError('The proposal changed status before delivery could be recorded');
                }
                const saved = await quotesRepository.update(id, tenantId, updateData, tx);
                await this.enqueueLegacyQuoteStatus(
                    tx, saved, current.status, 'SENT',
                    `quote.statusChanged:${id}:sent:v${contractVersion}`, actorEmployeeId,
                );
                const savedDto = toQuoteResponseDto(saved);
                if (savedDto.proposalId) {
                    await domainEventOutbox.enqueue(tx, 'proposal.sent', {
                        tenantId,
                        proposalId: savedDto.proposalId,
                        quoteId: savedDto.id,
                        quoteNumber: savedDto.quoteNumber,
                        leadId: savedDto.leadId || '',
                        leadName: [q.lead?.firstName, q.lead?.lastName].filter(Boolean).join(' '),
                        dealId: savedDto.linkedProjectId || undefined,
                        projectId: savedDto.linkedProjectId || undefined,
                        clientId: savedDto.client?.id || undefined,
                        contactId: savedDto.contact?.id || undefined,
                        total: savedDto.total,
                        deliveryMethod: 'email', publicToken, proposalLink: publicLink,
                        salesRepId: actorEmployeeId || '', emailAlreadySent: true, ownerUserId: actorUserId,
                    }, {
                        entityType: 'Proposal', entityId: savedDto.proposalId,
                        dedupeKey: `proposal.sent.legacy:${savedDto.proposalId}:v${contractVersion}`,
                    });
                }
                return saved;
            })
            : await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id" FROM "Quote" WHERE "id" = ${id} AND "tenantId" = ${tenantId} FOR UPDATE
                `;
                if (!locked.length) throw new NotFoundError('Quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
                const current = await tx.quote.findFirst({ where: { id, tenantId }, select: { status: true, publicToken: true } });
                if (!current || !['DRAFT', 'REJECTED', 'EXPIRED'].includes(current.status) || current.publicToken !== publicToken) {
                    throw new ConflictError('The proposal changed status before delivery could be recorded');
                }
                const saved = await quotesRepository.update(id, tenantId, updateData, tx);
                const existingProposal = q.proposals?.[0];
                const proposal = await syncSalesProposal(tx, {
                    tenantId, quoteId: id, quoteNumber: saved.quoteNumber,
                    quoteStatus: saved.status,
                    clientId: saved.clientId || null,
                    leadId: saved.leadId || null,
                    dealId: existingProposal?.projectId || q.projects?.[0]?.id || null,
                    contactId: existingProposal?.contactId || null,
                    createdById: q.createdById,
                    sentAt,
                    terms: q.terms,
                });
                await domainEventOutbox.enqueue(tx, 'proposal.sent', {
                    tenantId,
                    proposalId: proposal.id,
                    quoteId: saved.id,
                    quoteNumber: saved.quoteNumber,
                    leadId: saved.leadId || '',
                    leadName: [q.lead?.firstName, q.lead?.lastName].filter(Boolean).join(' '),
                    dealId: existingProposal?.projectId || q.projects?.[0]?.id || undefined,
                    projectId: existingProposal?.projectId || q.projects?.[0]?.id || undefined,
                    clientId: saved.clientId || undefined,
                    contactId: existingProposal?.contactId || undefined,
                    total: Number(saved.total),
                    deliveryMethod: 'email',
                    publicToken,
                    proposalLink: publicLink,
                    salesRepId: actorEmployeeId || '',
                    emailAlreadySent: true,
                    ownerUserId: actorUserId,
                }, {
                    entityType: 'Proposal', entityId: proposal.id,
                    dedupeKey: `proposal.sent:${proposal.id}:v${contractVersion}`,
                });
                return { ...saved, proposals: [proposal] };
            });
        const dto = toQuoteResponseDto(updated);

        // Sales proposal follow-ups are scheduled by the durable proposal.sent consumer.
        // The legacy in-memory email scheduler is for explicitly enabled roofing tenants only.
        if (includeLegacyRoofingContext) {
            quoteSignatureReminderService.cancelReminder(dto.id);
            quoteSignatureReminderService.scheduleReminder({
                tenantId,
                quoteId: dto.id,
                senderUserId: actorUserId,
                recipientName: recipient.name,
                recipientEmail: recipient.email,
                publicLink,
                sentAt,
            });
        }

        // Log activity
        activityLogger.log({
            tenantId, entityType: 'Quote', entityId: dto.id,
            action: 'STATUS_CHANGE', module: 'quotes',
            description: `Proposal "${dto.quoteNumber}" sent for signature to ${recipient.email}${emailAttachments.length > 0 ? ' (with supporting estimate PDF)' : ''}`,
            userId: actorUserId,
            metadata: { recipientEmail: recipient.email, publicToken, publicLink, hasRoofEstimatePdf: emailAttachments.length > 0, contractVersion },
        });

        return dto;
    }

    // ── Public: get quote by token (tracks views) ───────────────────────────
    async getByPublicToken(token: string) {
        const claims = this.verifyQuotePublicToken(token);
        const identity = {
            id: claims.entityId,
            tenantId: claims.tenantId,
            publicToken: token,
        };
        const includeLegacyRoofingContext = await isLegacyRoofingAutomationEnabled(claims.tenantId);
        const { quote, effectiveQuote, firstView } = await prisma.$transaction(async (tx) => {
            const locked = await tx.$queryRaw<Array<{ id: string }>>`
                SELECT "id" FROM "Quote"
                WHERE "id" = ${identity.id}
                  AND "tenantId" = ${identity.tenantId}
                  AND "publicToken" = ${identity.publicToken}
                FOR UPDATE
            `;
            if (!locked.length) throw new NotFoundError('Proposal not found or link has expired');

            const quote = await this.loadQuoteContractRecord(identity, tx as any);
            if (!quote) throw new NotFoundError('Proposal not found or link has expired');

            const now = new Date();
            const nextStatus = quote.status === 'SENT' ? 'VIEWED' : quote.status;
            const viewUpdate = await stripUnsupportedQuoteSignatureFields({
                status: nextStatus,
                viewCount: { increment: 1 },
                firstViewedAt: quote.firstViewedAt || now,
                lastViewedAt: now,
            });
            await tx.quote.update({
                where: { id_tenantId: { id: quote.id, tenantId: quote.tenantId } },
                data: viewUpdate as any,
                select: { id: true },
            });

            if (!includeLegacyRoofingContext) {
                await tx.proposal.updateMany({
                    where: { tenantId: quote.tenantId, quoteId: quote.id },
                    data: { viewCount: { increment: 1 }, lastViewedAt: now },
                });
                if (nextStatus === 'VIEWED') {
                    await tx.proposal.updateMany({
                        where: { tenantId: quote.tenantId, quoteId: quote.id, status: 'SENT' },
                        data: { status: 'VIEWED' },
                    });
                }
                if (!quote.firstViewedAt && quote.status === 'SENT') {
                    const proposal = await tx.proposal.findFirst({
                        where: { tenantId: quote.tenantId, quoteId: quote.id },
                        orderBy: { createdAt: 'asc' },
                        select: { id: true, leadId: true, projectId: true, clientId: true, contactId: true, viewCount: true },
                    });
                    if (proposal) {
                        await domainEventOutbox.enqueue(tx, 'proposal.viewed', {
                            tenantId: quote.tenantId,
                            proposalId: proposal.id,
                            leadId: proposal.leadId || '',
                            leadName: [quote.lead?.firstName, quote.lead?.lastName].filter(Boolean).join(' ') || 'Direct deal proposal',
                            dealId: proposal.projectId || undefined,
                            projectId: proposal.projectId || undefined,
                            clientId: proposal.clientId || quote.clientId || undefined,
                            contactId: proposal.contactId || undefined,
                            viewCount: proposal.viewCount + 1,
                        }, {
                            entityType: 'Proposal', entityId: proposal.id,
                            dedupeKey: `proposal.viewed:${proposal.id}:first`,
                        });
                    }
                }
            }

            const effectiveQuote = await this.loadQuoteContractRecord(identity, tx as any);
            if (!effectiveQuote) throw new NotFoundError('Proposal not found or link has expired');
            return { quote, effectiveQuote, firstView: !quote.firstViewedAt };
        });

        if (firstView) {
            activityLogger.log({
                tenantId: quote.tenantId,
                entityType: 'Quote',
                entityId: quote.id,
                action: 'STATUS_CHANGE',
                module: 'quotes',
                description: `Proposal "${quote.quoteNumber}" viewed via public link`,
                metadata: { viewCount: Number(effectiveQuote.viewCount || 1), publicActorLabel: 'Public Visitor' },
            });
        }

        const company = await this.getCompanyProfile(quote.tenantId);
        const recipient = this.resolveRecipientProfile(quote);
        return this.buildPublicPayload(
            effectiveQuote,
            company,
            recipient,
            includeLegacyRoofingContext,
        );
    }

    // ── Public: sign or reject quote by token ───────────────────────────────
    async respondToQuote(
        token: string,
        action: 'sign' | 'reject',
        payload?: {
            signedByName?: string;
            signatureData?: string;
            signatureType?: string;
            agreeToTerms?: boolean;
            hasDrawnSignature?: boolean;
            ipAddress?: string;
            userAgent?: string;
        },
    ) {
        const claims = this.verifyQuotePublicToken(token);
        const identity = { id: claims.entityId, tenantId: claims.tenantId, publicToken: token };

        let signedByName = '';
        let normalizedSignatureType = '';
        let signatureData = '';
        if (action === 'sign') {
            signedByName = String(payload?.signedByName || '').trim();
            if (!signedByName) {
                throw new BadRequestError('Full name is required to sign the proposal');
            }
            if (payload?.agreeToTerms !== true) {
                throw new BadRequestError('Please agree to the proposal terms before signing');
            }

            const requestedSignatureType = String(payload?.signatureType || '').trim().toLowerCase();
            normalizedSignatureType = requestedSignatureType === 'draw' || requestedSignatureType === 'drawn'
                ? 'drawn'
                : requestedSignatureType === 'type' || requestedSignatureType === 'typed'
                    ? 'typed'
                    : '';
            if (!normalizedSignatureType) {
                throw new BadRequestError('Choose a signature type before signing');
            }

            signatureData = String(payload?.signatureData || '').trim();
            if (normalizedSignatureType === 'typed' && !signatureData) {
                throw new BadRequestError('Type your signature before signing');
            }
            if (normalizedSignatureType === 'drawn') {
                if (!payload?.hasDrawnSignature || !signatureData.startsWith('data:image')) {
                    throw new BadRequestError('Draw your signature before signing');
                }
            }
        }

        let pendingFilePath: string | null = null;
        let result: {
            quote: QuoteContractRecord;
            transitioned: boolean;
            status: 'SIGNED' | 'REJECTED';
            signedPdfFileId?: string | null;
            proposalId?: string | null;
        };

        try {
            result = await prisma.$transaction(async (tx) => {
                const locked = await tx.$queryRaw<Array<{ id: string }>>`
                    SELECT "id"
                    FROM "Quote"
                    WHERE "id" = ${claims.entityId}
                      AND "tenantId" = ${claims.tenantId}
                      AND "publicToken" = ${token}
                    FOR UPDATE
                `;
                if (locked.length === 0) {
                    throw new NotFoundError('Proposal not found or link has expired');
                }

                const quote = await this.loadQuoteContractRecord(identity, tx as any);
                if (!quote) throw new NotFoundError('Proposal not found or link has expired');

                if (action === 'reject' && quote.status === 'REJECTED') {
                    return { quote, transitioned: false, status: 'REJECTED' as const };
                }
                if (action === 'sign' && quote.status === 'SIGNED') {
                    return {
                        quote,
                        transitioned: false,
                        status: 'SIGNED' as const,
                        signedPdfFileId: quote.signedPdfFileId || null,
                    };
                }

                const awaitingLegacySignature = this.isLegacyAcceptedAwaitingSignature(quote);
                if (!['SENT', 'VIEWED'].includes(String(quote.status)) && !awaitingLegacySignature) {
                    throw new BadRequestError(`This proposal has already been ${quote.status.toLowerCase()}`);
                }

                if (action === 'reject') {
                    const rejectedAt = new Date();
                    const safeRejectUpdate = await stripUnsupportedQuoteSignatureFields({
                        status: 'REJECTED',
                        rejectedAt,
                        auditTrail: {
                            ...(quote.auditTrail && typeof quote.auditTrail === 'object'
                                ? quote.auditTrail as Record<string, unknown>
                                : {}),
                            rejectedAt: rejectedAt.toISOString(),
                        } as any,
                    });
                    await tx.quote.update({
                        where: { id_tenantId: { id: quote.id, tenantId: quote.tenantId } },
                        data: safeRejectUpdate as any,
                        select: { id: true },
                    });
                    const salesProposal = !await isLegacyRoofingAutomationEnabled(quote.tenantId);
                    const proposal = salesProposal ? await syncSalesProposal(tx, {
                        tenantId: quote.tenantId,
                        quoteId: quote.id,
                        quoteNumber: quote.quoteNumber,
                        quoteStatus: 'REJECTED',
                        clientId: quote.clientId || null,
                        leadId: quote.leadId || null,
                        dealId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || null,
                        contactId: quote.proposals?.[0]?.contactId || null,
                        createdById: quote.createdById,
                    }) : null;
                    if (proposal) {
                        await domainEventOutbox.enqueue(tx, 'proposal.declined', {
                            tenantId: quote.tenantId,
                            proposalId: proposal.id,
                            quoteId: quote.id,
                            quoteNumber: quote.quoteNumber,
                            leadId: quote.leadId || '',
                            dealId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || undefined,
                            projectId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || undefined,
                            clientId: quote.clientId || undefined,
                            contactId: quote.proposals?.[0]?.contactId || undefined,
                        }, {
                            entityType: 'Proposal', entityId: proposal.id,
                            dedupeKey: `proposal.declined:${proposal.id}`,
                        });
                    } else {
                        await this.enqueueLegacyQuoteStatus(
                            tx, quote, String(quote.status), 'REJECTED',
                            `quote.statusChanged:${quote.id}:rejected:${rejectedAt.toISOString()}`,
                        );
                    }
                    return { quote, transitioned: true, status: 'REJECTED' as const, proposalId: proposal?.id || null };
                }

                const signedAt = new Date();
                const company = await this.getCompanyProfile(quote.tenantId);
                const recipient = this.resolveRecipientProfile(quote);
                const contractVersion = Math.max(Number(quote.contractVersion || 0), 1);
                const contractSnapshot = this.buildContractSnapshot(
                    quote,
                    company,
                    recipient,
                    contractVersion,
                    await isLegacyRoofingAutomationEnabled(quote.tenantId),
                );
                const signedFile = await this.createSignedPdfFile(
                    quote,
                    quote.tenantId,
                    contractSnapshot,
                    {
                        signedBy: signedByName,
                        signatureType: normalizedSignatureType,
                        signatureData,
                        signedAt,
                    },
                    tx,
                );
                pendingFilePath = signedFile.filePath;

                const auditTrail = {
                    ...(quote.auditTrail && typeof quote.auditTrail === 'object'
                        ? quote.auditTrail as Record<string, unknown>
                        : {}),
                    contractVersion,
                    signedBy: signedByName,
                    signedAt: signedAt.toISOString(),
                    ipAddress: payload?.ipAddress || null,
                    userAgent: payload?.userAgent || null,
                    viewCount: quote.viewCount || 0,
                    firstViewedAt: quote.firstViewedAt ? quote.firstViewedAt.toISOString() : null,
                    lastViewedAt: quote.lastViewedAt ? quote.lastViewedAt.toISOString() : null,
                    signedPdfFileId: signedFile.fileId,
                };
                const safeSignedUpdate = await stripUnsupportedQuoteSignatureFields({
                    status: 'SIGNED',
                    isContract: true,
                    signedAt,
                    acceptedAt: signedAt,
                    signedBy: signedByName,
                    signatureType: normalizedSignatureType,
                    signatureData,
                    signerIpAddress: payload?.ipAddress || null,
                    signerUserAgent: payload?.userAgent || null,
                    contractSnapshot: contractSnapshot as any,
                    auditTrail: auditTrail as any,
                    signedPdfFileId: signedFile.fileId,
                });

                await tx.quote.update({
                    where: { id_tenantId: { id: quote.id, tenantId: quote.tenantId } },
                    data: safeSignedUpdate as any,
                    select: { id: true },
                });

                const salesProposal = !await isLegacyRoofingAutomationEnabled(quote.tenantId);
                const proposal = salesProposal ? await syncSalesProposal(tx, {
                    tenantId: quote.tenantId,
                    quoteId: quote.id,
                    quoteNumber: quote.quoteNumber,
                    quoteStatus: 'SIGNED',
                    clientId: quote.clientId || null,
                    leadId: quote.leadId || null,
                    dealId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || null,
                    contactId: quote.proposals?.[0]?.contactId || null,
                    createdById: quote.createdById,
                    signedAt,
                    signedByName,
                    signatureData,
                    signerIpAddress: payload?.ipAddress || null,
                }) : null;
                if (proposal) {
                    await domainEventOutbox.enqueue(tx, 'proposal.accepted', {
                        tenantId: quote.tenantId,
                        proposalId: proposal.id,
                        quoteId: quote.id,
                        quoteNumber: quote.quoteNumber,
                        leadId: quote.leadId || '',
                        leadName: [quote.lead?.firstName, quote.lead?.lastName].filter(Boolean).join(' '),
                        dealId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || undefined,
                        projectId: quote.proposals?.[0]?.projectId || quote.projects?.[0]?.id || undefined,
                        clientId: quote.clientId || undefined,
                        contactId: quote.proposals?.[0]?.contactId || undefined,
                        total: Number(quote.total),
                    }, {
                        entityType: 'Proposal', entityId: proposal.id,
                        dedupeKey: `proposal.accepted:${proposal.id}`,
                    });
                } else {
                    await this.enqueueLegacyQuoteStatus(
                        tx, quote, String(quote.status), 'SIGNED',
                        `quote.statusChanged:${quote.id}:signed:${signedAt.toISOString()}`,
                    );
                }

                return {
                    quote,
                    transitioned: true,
                    status: 'SIGNED' as const,
                    signedPdfFileId: signedFile.fileId,
                    proposalId: proposal?.id || null,
                };
            });
            pendingFilePath = null;
        } catch (error) {
            if (pendingFilePath) {
                fs.rmSync(pendingFilePath, { force: true });
            }
            throw error;
        }

        const quote = result.quote;
        quoteSignatureReminderService.cancelReminder(quote.id);
        if (!result.transitioned) {
            return {
                success: true,
                status: result.status,
                quoteNumber: quote.quoteNumber,
                ...(result.status === 'SIGNED' ? { signedPdfFileId: result.signedPdfFileId || null } : {}),
            };
        }

        activityLogger.log({
            tenantId: quote.tenantId,
            entityType: 'Quote',
            entityId: quote.id,
            action: 'STATUS_CHANGE',
            module: 'quotes',
            description: result.status === 'SIGNED'
                ? `Proposal "${quote.quoteNumber}" signed by ${signedByName}`
                : `Proposal "${quote.quoteNumber}" rejected via public link`,
            metadata: result.status === 'SIGNED'
                ? {
                    action: 'sign',
                    signedByName,
                    publicActorLabel: signedByName,
                    signatureType: normalizedSignatureType,
                    signedPdfFileId: result.signedPdfFileId,
                }
                : { action: 'reject', publicActorLabel: 'Public Visitor' },
        });

        if (result.status === 'SIGNED') {
            await this.notifyQuoteSigner(quote, signedByName);
        }

        return {
            success: true,
            status: result.status,
            quoteNumber: quote.quoteNumber,
            ...(result.status === 'SIGNED' ? { signedPdfFileId: result.signedPdfFileId } : {}),
        };
    }
}

export const quotesService = new QuotesService();

// ── Stage 3B: Create Quote from AI Estimate ─────────────────────────────

/**
 * Auto-populate a quote from an AI roof estimate.
 * Loads the estimate + takeoff data and populates line items.
 */
export async function createQuoteFromEstimate(
    tenantId: string,
    estimateId: string,
    overrides?: {
        leadId?: string;
        clientId?: string;
        taxRate?: number;
        paymentScheduleType?: string;
        warrantySelected?: string;
        validDays?: number;
        notes?: string;
    },
    createdById?: string,
) {
    if (!(await isLegacyRoofingAutomationEnabled(tenantId))) {
        throw new BadRequestError('Legacy estimate-based proposal creation is not enabled for this Sales CRM tenant.');
    }

    // 1. Load the AI estimate
    const estimate = await prisma.roofEstimate.findFirst({
        where: { id: estimateId, tenantId },
    });

    if (!estimate) {
        throw new BadRequestError('AI estimate not found. Cannot create quote without a completed estimate.');
    }

    if (estimate.roofAreaSqft <= 0) {
        throw new BadRequestError('AI estimate has no roof area. Please run the AI estimator first.');
    }

    // 2. Load material takeoffs (if available)
    const takeoffs = await prisma.roofTakeoff.findMany({
        where: { estimateId, tenantId },
        orderBy: { createdAt: 'desc' },
        take: 1,
    });

    const takeoffData = takeoffs.length > 0 ? (takeoffs[0] as any) : null;

    // 3. Build line items from takeoff or estimate data
    const items: Array<{ description: string; quantity: number; unitPrice: number; total: number; sortOrder: number }> = [];

    if (takeoffData?.items && Array.isArray(takeoffData.items)) {
        // Use detailed takeoff data
        (takeoffData.items as any[]).forEach((item: any, idx: number) => {
            items.push({
                description: item.description || 'Material',
                quantity: Number(item.totalQuantity || item.quantity || 1),
                unitPrice: Number(item.unitPrice || 0),
                total: Number(item.totalPrice || item.total || 0),
                sortOrder: idx,
            });
        });
    } else {
        // Fallback: create basic line items from estimate data
        const roofArea = estimate.roofAreaSqft;
        const pricePerSqft = estimate.pricePerSqft || 5.50;
        const materialCost = roofArea * pricePerSqft * 0.45; // ~45% materials
        const laborCost = roofArea * pricePerSqft * 0.40;    // ~40% labor
        const overheadCost = roofArea * pricePerSqft * 0.10; // ~10% overhead
        const permitCost = 350;                               // flat permit fee

        items.push(
            { description: 'Roofing Materials (Shingles, Underlayment, Flashing)', quantity: 1, unitPrice: Math.round(materialCost * 100) / 100, total: Math.round(materialCost * 100) / 100, sortOrder: 0 },
            { description: 'Labor — Roof Installation', quantity: 1, unitPrice: Math.round(laborCost * 100) / 100, total: Math.round(laborCost * 100) / 100, sortOrder: 1 },
            { description: 'Tear-off & Disposal', quantity: 1, unitPrice: Math.round(overheadCost * 100) / 100, total: Math.round(overheadCost * 100) / 100, sortOrder: 2 },
            { description: 'Permits & Inspection', quantity: 1, unitPrice: permitCost, total: permitCost, sortOrder: 3 },
        );
    }

    // 4. Calculate totals
    const subtotal = items.reduce((sum, item) => sum + item.total, 0);
    const taxRate = overrides?.taxRate ?? 13; // default 13% HST
    const taxAmount = Math.round(subtotal * (taxRate / 100) * 100) / 100;
    const total = subtotal + taxAmount;

    // 5. Calculate valid until date
    const validDays = overrides?.validDays ?? 30;
    const validUntil = new Date();
    validUntil.setDate(validUntil.getDate() + validDays);

    // 6. Create the quote
    return quotesService.create(
        tenantId,
        {
            leadId: overrides?.leadId || estimate.leadId || null,
            clientId: overrides?.clientId || estimate.clientId || null,
            validUntil: validUntil.toISOString(),
            taxRate,
            roofEstimateId: estimateId,
            paymentScheduleType: overrides?.paymentScheduleType || null,
            warrantySelected: overrides?.warrantySelected || null,
            validDays,
            notes: overrides?.notes || `Auto-generated from AI Estimate (${estimate.address}). Roof area: ${estimate.roofAreaSqft.toLocaleString()} sq ft.`,
            items,
        },
        createdById,
    );
}
