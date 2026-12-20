import { invoicesRepository } from './invoices.repository';
import { toInvoiceResponseDto } from './invoices.dto';
import type { CreateInvoiceDto, UpdateInvoiceDto, InvoiceQueryDto, RecordInvoicePaymentDto } from '@contracts/invoice';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { CRMEventName, eventBus } from '../../common/events/event-bus';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { clientLifecycleService } from '../../common/services/client-lifecycle.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { logger } from '../../common/utils/logger';
import { prisma } from '../../config/database';
import { config } from '../../config';
import { communicationLogService } from '../communication-logs/communication-log.service';
import { bookkeepingService } from '../accounting-engine';
import { ledgerMoney } from '../accounting-engine/ledger/ledger-money';
import { filesService } from '../files/files.service';
import { documentsService } from '../documents/documents.service';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';

interface CompanyProfile {
    companyName: string;
    email?: string;
    phone?: string;
    address?: string;
    invoiceDefaultFooter?: string;
    logoUrl?: string | null;
}

interface InvoiceEmailAttachment {
    filename: string;
    content: Buffer;
    contentType?: string;
    cid?: string;
    contentDisposition?: 'attachment' | 'inline';
}

interface InvoiceRoofAttachmentCandidate {
    url: string;
    filenameHint: string;
    contentType?: string | null;
}

type CsvInvoiceRow = Record<string, string>;

interface CsvInvoiceGroup {
    rowNumbers: number[];
    rows: CsvInvoiceRow[];
    invoiceNumber: string;
}

interface AiCsvInvoice {
    invoiceNumber?: string | null;
    companyName?: string | null;
    clientEmail?: string | null;
    clientPhone?: string | null;
    clientAddress?: string | null;
    clientCity?: string | null;
    clientProvince?: string | null;
    clientPostalCode?: string | null;
    clientCountry?: string | null;
    website?: string | null;
    industry?: string | null;
    noOfEmployees?: string | null;
    territory?: string | null;
    issueDate?: string | null;
    dueDate?: string | null;
    currency?: string | null;
    status?: string | null;
    amountPaid?: number | null;
    taxRate?: number | null;
    discountAmount?: number | null;
    notes?: string | null;
    terms?: string | null;
    lineItems?: Array<{
        description?: string | null;
        quantity?: number | null;
        unitPrice?: number | null;
        amount?: number | null;
    }>;
}

export class InvoicesService {
    private static readonly MAX_ROOF_ATTACHMENTS = 6;
    private static readonly MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;
    private static readonly MAX_TOTAL_ROOF_ATTACHMENT_BYTES = 20 * 1024 * 1024;

    private joinAddress(parts: Array<string | null | undefined>) {
        const cleanParts = parts.map((part) => String(part || '').trim()).filter(Boolean);
        const firstPart = cleanParts[0]?.toLowerCase() || '';
        const dedupedParts = cleanParts.filter((part, index) => {
            if (index === 0) return true;
            return !firstPart.includes(part.toLowerCase());
        });
        return dedupedParts.join(', ');
    }

    private formatCurrency(value: number | string, currency = 'CAD') {
        const amount = typeof value === 'string' ? Number.parseFloat(value) : value;
        return new Intl.NumberFormat('en-CA', {
            style: 'currency',
            currency,
        }).format(Number.isFinite(amount) ? amount : 0);
    }

    private escapeHtml(value: string | null | undefined) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    private logBookkeepingSyncFailure(tenantId: string, sourceType: string, sourceId: string, error: unknown) {
        logger.warn('[Invoices] Bookkeeping sync failed', {
            tenantId,
            sourceType,
            sourceId,
            error: (error as Error)?.message || String(error),
        });
        activityLogger.log({
            tenantId,
            entityType: sourceType,
            entityId: sourceId,
            action: 'UPDATE',
            module: 'bookkeeping',
            description: `Bookkeeping sync failed for ${sourceType.toLowerCase()}`,
            metadata: { error: (error as Error)?.message || String(error) },
        });
    }

    private async runPaymentTransaction<T>(work: (client: any) => Promise<T>): Promise<T> {
        const transaction = (prisma as any).$transaction;
        if (typeof transaction !== 'function') return work(prisma as any);

        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                return await transaction.call(prisma, work, {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                });
            } catch (error) {
                const retryable = Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
                if (!retryable || attempt === maxAttempts) throw error;
            }
        }
        throw new Error('Unable to complete invoice payment transaction');
    }

    private paymentContribution(payment: Record<string, any>): Prisma.Decimal {
        const status = String(payment.status || '').toUpperCase();
        if (status === 'SUCCESSFUL') return ledgerMoney(payment.amount);
        if (status === 'PARTIALLY_REFUNDED') {
            return Prisma.Decimal.max(ledgerMoney(payment.amount).minus(ledgerMoney(payment.refundAmount ?? 0)), 0);
        }
        return new Prisma.Decimal(0);
    }

    private async adjustClientRevenue(
        client: any,
        tenantId: string,
        clientId: string | null | undefined,
        delta: Prisma.Decimal,
    ): Promise<void> {
        if (!clientId || delta.isZero()) return;
        const updated = await client.client.updateMany({
            where: { id: clientId, tenantId },
            data: { totalRevenue: { increment: delta.toFixed(2) } },
        });
        if (updated.count !== 1) {
            throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
    }

    private async normalizeAndValidateInvoiceLinks(
        tenantId: string,
        data: Record<string, any>,
        existing?: Record<string, any> | null,
    ) {
        const next = { ...data };
        const contractId = next.contractId !== undefined ? next.contractId : existing?.contractId;
        const contract = contractId
            ? await prisma.contract.findFirst({
                where: { id: contractId, tenantId },
                select: { id: true, clientId: true, contactId: true, quoteId: true, projectId: true },
            })
            : null;
        if (contractId && !contract) throw new BadRequestError('Contract does not belong to this tenant', ErrorCodes.INVALID_INPUT);
        if (next.contractId && contract) {
            if (next.contactId === undefined && !existing?.contactId && contract.contactId) next.contactId = contract.contactId;
            if (next.quoteId === undefined && !existing?.quoteId && contract.quoteId) next.quoteId = contract.quoteId;
            if (next.projectId === undefined && !existing?.projectId && contract.projectId) next.projectId = contract.projectId;
        }

        const projectId = next.projectId !== undefined ? next.projectId : existing?.projectId;
        const deal = projectId
            ? await prisma.project.findFirst({
                where: { id: projectId, tenantId, deletedAt: null },
                select: { id: true, clientId: true, contactId: true, quoteId: true },
            })
            : null;
        if (projectId && !deal) throw new BadRequestError('Deal does not belong to this tenant', ErrorCodes.INVALID_INPUT);
        if (next.projectId && deal && next.contactId === undefined && !existing?.contactId && deal.contactId) {
            next.contactId = deal.contactId;
        }

        const quoteId = next.quoteId !== undefined ? next.quoteId : existing?.quoteId;
        const quote = quoteId
            ? await prisma.quote.findFirst({
                where: { id: quoteId, tenantId },
                select: { id: true, clientId: true },
            })
            : null;
        if (quoteId && !quote) throw new BadRequestError('Proposal does not belong to this tenant', ErrorCodes.INVALID_INPUT);

        const requestedClientId = next.clientId === undefined ? existing?.clientId : next.clientId;
        const clientId = requestedClientId || contract?.clientId || deal?.clientId || quote?.clientId;
        if (!clientId) throw new BadRequestError('Company is required for invoice billing', ErrorCodes.INVALID_INPUT);
        const client = await prisma.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } });
        if (!client) throw new BadRequestError('Company does not belong to this tenant', ErrorCodes.INVALID_INPUT);
        if (contract && contract.clientId !== clientId) {
            throw new BadRequestError('Contract does not belong to the selected company', ErrorCodes.INVALID_INPUT);
        }
        if (deal && deal.clientId !== clientId && !(deal.clientId === null && contract?.projectId === deal.id)) {
            throw new BadRequestError('Deal does not belong to the selected company', ErrorCodes.INVALID_INPUT);
        }
        if (quote && quote.clientId !== clientId && !(quote.clientId === null && (
            (deal?.clientId === clientId && deal?.quoteId === quote.id)
            || (contract?.clientId === clientId && contract?.quoteId === quote.id)
        ))) {
            throw new BadRequestError('Proposal does not belong to the selected company', ErrorCodes.INVALID_INPUT);
        }
        if (next.clientId !== undefined || !existing) next.clientId = clientId;

        const contactId = next.contactId !== undefined ? next.contactId : existing?.contactId;
        if (contactId) {
            const contact = await prisma.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true, companyId: true } });
            if (!contact) throw new BadRequestError('Contact does not belong to this tenant', ErrorCodes.INVALID_INPUT);
            if (contact.companyId && contact.companyId !== clientId) {
                throw new BadRequestError('Contact does not belong to the selected company', ErrorCodes.INVALID_INPUT);
            }
        }

        return next;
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
            companyName: String(integrations.companyName ?? settings?.tenant?.name ?? 'ZODO CRM'),
            email: String(integrations.companyEmail ?? '') || undefined,
            phone: String(integrations.companyPhone ?? '') || undefined,
            address: String(integrations.companyAddress ?? '') || undefined,
            invoiceDefaultFooter: String(integrations.invoiceDefaultFooter ?? '') || undefined,
            logoUrl: settings?.tenant?.logo || null,
        };
    }

    private async loadLogoDataUrl(logoUrl: string | null | undefined): Promise<string | null> {
        const value = String(logoUrl || '').trim();
        if (!value || /^https?:\/\//i.test(value) || value.startsWith('data:image/')) {
            return null;
        }

        const relativePath = value.startsWith('/uploads/')
            ? value.replace(/^\/uploads\/?/, '')
            : value.replace(/^\/+/, '');
        const absolutePath = path.resolve(config.upload.uploadPath, relativePath);
        const extension = path.extname(absolutePath).toLowerCase();
        const mimeType = extension === '.png'
            ? 'image/png'
            : extension === '.jpg' || extension === '.jpeg'
                ? 'image/jpeg'
                : extension === '.webp'
                    ? 'image/webp'
                    : null;

        if (!mimeType) {
            return null;
        }

        try {
            const file = await fs.readFile(absolutePath);
            return `data:${mimeType};base64,${file.toString('base64')}`;
        } catch {
            return null;
        }
    }

    private async loadLogoEmailAttachment(logoUrl: string | null | undefined): Promise<InvoiceEmailAttachment | null> {
        const value = String(logoUrl || '').trim();
        if (!value || /^https?:\/\//i.test(value) || value.startsWith('data:image/')) {
            return null;
        }

        const relativePath = value.startsWith('/uploads/')
            ? value.replace(/^\/uploads\/?/, '')
            : value.replace(/^\/+/, '');
        const absolutePath = path.resolve(config.upload.uploadPath, relativePath);
        const extension = path.extname(absolutePath).toLowerCase();
        const contentType = extension === '.png'
            ? 'image/png'
            : extension === '.jpg' || extension === '.jpeg'
                ? 'image/jpeg'
                : extension === '.webp'
                    ? 'image/webp'
                    : null;
        if (!contentType) return null;

        try {
            const content = await fs.readFile(absolutePath);
            return {
                filename: `company-logo${extension}`,
                content,
                contentType,
                cid: 'tenant-company-logo',
                contentDisposition: 'inline',
            };
        } catch {
            return null;
        }
    }

    private getPdfImageFormat(dataUrl: string | null): 'PNG' | 'JPEG' | 'WEBP' | null {
        if (!dataUrl) return null;
        if (dataUrl.startsWith('data:image/png')) return 'PNG';
        if (dataUrl.startsWith('data:image/jpeg')) return 'JPEG';
        if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
        return null;
    }

    private sanitizeAttachmentFileName(value: string, fallbackBase: string) {
        const trimmed = String(value || '').trim();
        const safe = trimmed
            .replace(/[/\\?%*:|"<>]/g, '-')
            .replace(/\s+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
        return safe || fallbackBase;
    }

    private inferImageContentType(fileName: string, fallback?: string | null): string | null {
        if (fallback && /^image\//i.test(fallback)) {
            return fallback;
        }

        const extension = path.extname(fileName).toLowerCase();
        if (extension === '.png') return 'image/png';
        if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
        if (extension === '.webp') return 'image/webp';
        if (extension === '.gif') return 'image/gif';
        if (extension === '.bmp') return 'image/bmp';
        if (extension === '.svg') return 'image/svg+xml';
        return null;
    }

    private ensureAttachmentExtension(fileName: string, contentType?: string | null) {
        if (path.extname(fileName)) {
            return fileName;
        }

        const extension = contentType === 'image/png'
            ? '.png'
            : contentType === 'image/webp'
                ? '.webp'
                : contentType === 'image/gif'
                    ? '.gif'
                    : '.jpg';

        return `${fileName}${extension}`;
    }

    private resolveStoredAttachmentPath(storedPath: string) {
        const relativePath = storedPath.startsWith('/uploads/')
            ? storedPath.replace(/^\/uploads\/?/, '')
            : storedPath.replace(/^\/+/, '');
        return path.resolve(config.upload.uploadPath, relativePath);
    }

    private normalizeRoofPhotoCandidates(photos: unknown): InvoiceRoofAttachmentCandidate[] {
        return (Array.isArray(photos) ? photos : [])
            .map((photo, index) => {
                if (typeof photo === 'string') {
                    const url = photo.trim();
                    if (!url) return null;
                    return {
                        url,
                        filenameHint: `roof-view-${index + 1}`,
                    } satisfies InvoiceRoofAttachmentCandidate;
                }

                if (!photo || typeof photo !== 'object') return null;
                const record = photo as Record<string, unknown>;
                const url = String(record.url || '').trim();
                if (!url) return null;

                const label = String(record.label || '').trim();
                return {
                    url,
                    filenameHint: label || `roof-view-${index + 1}`,
                    contentType: typeof record.mimeType === 'string' ? record.mimeType : null,
                } satisfies InvoiceRoofAttachmentCandidate;
            })
            .filter((candidate): candidate is InvoiceRoofAttachmentCandidate => Boolean(candidate));
    }

    private isAuthenticationError(errorMessage: string) {
        const normalized = errorMessage.toLowerCase();
        return normalized.includes('invalid login')
            || normalized.includes('authentication failed')
            || normalized.includes('535')
            || normalized.includes('username')
            || normalized.includes('password');
    }

    private async readImageAttachment(
        sourceUrl: string,
        fileNameHint: string,
        contentType?: string | null,
    ): Promise<InvoiceEmailAttachment | null> {
        const trimmedUrl = String(sourceUrl || '').trim();
        if (!trimmedUrl) {
            return null;
        }

        if (trimmedUrl.startsWith('data:image/')) {
            const match = trimmedUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
            if (!match) return null;

            const buffer = Buffer.from(match[2], 'base64');
            if (buffer.length > InvoicesService.MAX_ATTACHMENT_BYTES) {
                return null;
            }

            const safeName = this.ensureAttachmentExtension(
                this.sanitizeAttachmentFileName(fileNameHint, 'roof-image'),
                match[1],
            );

            return {
                filename: safeName,
                content: buffer,
                contentType: match[1],
            };
        }

        if (/^https?:\/\//i.test(trimmedUrl)) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 12000);
                const response = await fetch(trimmedUrl, { signal: controller.signal });
                clearTimeout(timeout);

                if (!response.ok) {
                    return null;
                }

                const arrayBuffer = await response.arrayBuffer();
                const buffer = Buffer.from(arrayBuffer);
                if (buffer.length === 0 || buffer.length > InvoicesService.MAX_ATTACHMENT_BYTES) {
                    return null;
                }

                const urlPath = (() => {
                    try {
                        return new URL(trimmedUrl).pathname;
                    } catch {
                        return '';
                    }
                })();
                const responseContentType = response.headers.get('content-type');
                const imageContentType = this.inferImageContentType(urlPath || fileNameHint, responseContentType || contentType);
                if (!imageContentType) {
                    return null;
                }

                const remoteFileName = this.ensureAttachmentExtension(
                    this.sanitizeAttachmentFileName(
                        path.basename(urlPath || '') || fileNameHint,
                        this.sanitizeAttachmentFileName(fileNameHint, 'roof-image'),
                    ),
                    imageContentType,
                );

                return {
                    filename: remoteFileName,
                    content: buffer,
                    contentType: imageContentType,
                };
            } catch {
                return null;
            }
        }

        try {
            const filePath = this.resolveStoredAttachmentPath(trimmedUrl);
            const stat = await fs.stat(filePath);
            if (!stat.isFile() || stat.size === 0 || stat.size > InvoicesService.MAX_ATTACHMENT_BYTES) {
                return null;
            }

            const fileName = this.ensureAttachmentExtension(
                this.sanitizeAttachmentFileName(path.basename(filePath) || fileNameHint, 'roof-image'),
                contentType,
            );
            const imageContentType = this.inferImageContentType(fileName, contentType);
            if (!imageContentType) {
                return null;
            }

            const content = await fs.readFile(filePath);
            return {
                filename: fileName,
                content,
                contentType: imageContentType,
            };
        } catch {
            return null;
        }
    }

    private async collectRoofImageAttachments(invoiceRecord: any): Promise<InvoiceEmailAttachment[]> {
        const candidates: InvoiceRoofAttachmentCandidate[] = [];
        const projectPhotos = Array.isArray(invoiceRecord?.project?.projectPhotos)
            ? invoiceRecord.project.projectPhotos
            : [];
        const imageProjectPhotos = projectPhotos.filter((photo: any) => {
            const mimeType = String(photo?.mimeType || '').trim();
            return /^image\//i.test(mimeType) && String(photo?.url || '').trim();
        });
        const preferredProjectPhotos = imageProjectPhotos.filter((photo: any) => Boolean(photo?.visibleToClient));
        const selectedProjectPhotos = (preferredProjectPhotos.length > 0 ? preferredProjectPhotos : imageProjectPhotos)
            .slice(0, InvoicesService.MAX_ROOF_ATTACHMENTS);

        selectedProjectPhotos.forEach((photo: any, index: number) => {
            candidates.push({
                url: String(photo.url),
                filenameHint: photo.filename || `project-roof-photo-${index + 1}`,
                contentType: photo.mimeType || null,
            });
        });

        const roofEstimate = invoiceRecord?.quote?.roofEstimate;
        if (roofEstimate?.satelliteImageUrl) {
            candidates.push({
                url: String(roofEstimate.satelliteImageUrl),
                filenameHint: 'roof-overview',
                contentType: 'image/jpeg',
            });
        }
        candidates.push(...this.normalizeRoofPhotoCandidates(roofEstimate?.photoUrls));

        const attachments: InvoiceEmailAttachment[] = [];
        const seenUrls = new Set<string>();
        let totalBytes = 0;

        for (const candidate of candidates) {
            const normalizedUrl = candidate.url.trim();
            if (!normalizedUrl || seenUrls.has(normalizedUrl)) {
                continue;
            }
            seenUrls.add(normalizedUrl);

            const attachment = await this.readImageAttachment(
                normalizedUrl,
                candidate.filenameHint,
                candidate.contentType,
            );
            if (!attachment) {
                continue;
            }

            if (totalBytes + attachment.content.length > InvoicesService.MAX_TOTAL_ROOF_ATTACHMENT_BYTES) {
                break;
            }

            attachments.push(attachment);
            totalBytes += attachment.content.length;

            if (attachments.length >= InvoicesService.MAX_ROOF_ATTACHMENTS) {
                break;
            }
        }

        return attachments;
    }

    private async resolveInvoiceSender(
        tenantId: string,
        actorUserId?: string,
    ): Promise<{
        senderName: string;
        senderEmail: string;
        send: (options: {
            to: string | string[];
            subject: string;
            html: string;
            text?: string;
            replyTo?: string;
            relatedEntityId?: string;
            attachments?: InvoiceEmailAttachment[];
        }) => Promise<{ sent: boolean; error?: string }>;
    }> {
        const sender = await tenantMailerService.getTenantSender(tenantId, actorUserId, true);

        return {
            senderName: sender.senderName,
            senderEmail: sender.senderEmail,
            send: async (options) => {
                const delivery = await tenantMailerService.sendTenantEmail({
                    tenantId,
                    preferredUserId: actorUserId,
                    useSystemSender: true,
                    relatedEntityType: 'Invoice',
                    ...options,
                });
                return { sent: delivery.sent, error: delivery.error };
            },
        };
    }

    private async resolvePrivilegedInvoiceSender(
        tenantId: string,
        actorUserId?: string,
    ): Promise<{
        senderName: string;
        senderEmail: string;
        send: (options: {
            to: string | string[];
            subject: string;
            html: string;
            text?: string;
            replyTo?: string;
            relatedEntityId?: string;
            attachments?: InvoiceEmailAttachment[];
        }) => Promise<{ sent: boolean; error?: string }>;
    }> {
        const sender = await tenantMailerService.getPrivilegedTenantSender(tenantId, actorUserId, ['Owner', 'Admin', 'Manager'], true);

        return {
            senderName: sender.senderName,
            senderEmail: sender.senderEmail,
            send: async (options) => {
                const delivery = await tenantMailerService.sendPrivilegedTenantEmail({
                    tenantId,
                    preferredUserId: actorUserId,
                    useSystemSender: true,
                    roleNames: ['Owner', 'Admin', 'Manager'],
                    relatedEntityType: 'Invoice',
                    ...options,
                });
                return { sent: delivery.sent, error: delivery.error };
            },
        };
    }

    private buildInvoiceEmailContent(params: {
        invoice: any;
        company: CompanyProfile;
        recipientName: string;
        supportingAttachmentCount: number;
        logoCid?: string | null;
        personalMessage?: string | null;
    }) {
        const { invoice, company, recipientName, supportingAttachmentCount, logoCid } = params;
        const personalMessage = String(params.personalMessage || '').trim();
        const invoiceNumber = String(invoice.invoiceNumber || invoice.id);
        const issueDate = new Date(invoice.issueDate).toLocaleDateString();
        const dueDate = new Date(invoice.dueDate).toLocaleDateString();
        const currency = String(invoice.currency || 'CAD');
        const amountDue = this.formatCurrency(Number(invoice.amountDue || 0), currency);
        const total = this.formatCurrency(Number(invoice.total || 0), currency);
        const itemsHtml = Array.isArray(invoice.items)
            ? invoice.items.map((item: any) => `
                <tr>
                  <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;">
                    <div style="font-weight:600;">${this.escapeHtml(item.itemName || item.description || 'Item')}</div>
                    ${item.details ? `<div style="margin-top:4px;color:#64748B;font-size:12px;line-height:1.5;">${this.escapeHtml(item.details)}</div>` : ''}
                  </td>
                  <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;text-align:center;">${Number(item.quantity || 0).toFixed(2)}</td>
                  <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;text-align:right;">${this.formatCurrency(Number(item.unitPrice || 0), currency)}</td>
                  <td style="padding:10px 16px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.formatCurrency(Number(item.amount || 0), currency)}</td>
                </tr>
              `).join('')
            : '';
        const attachmentNote = supportingAttachmentCount > 0
            ? `<p style="margin:0 0 20px;font-size:13px;color:#0F766E;background:#ECFEFF;border:1px solid #A5F3FC;padding:12px 14px;border-radius:10px;">
                ${supportingAttachmentCount} supporting attachment${supportingAttachmentCount === 1 ? '' : 's'} ${supportingAttachmentCount === 1 ? 'is' : 'are'} included with this invoice for reference.
              </p>`
            : '';
        const logoHtml = logoCid
            ? `<img src="cid:${logoCid}" alt="${this.escapeHtml(company.companyName || 'Company')} logo" style="display:block;margin:0 auto 14px;max-width:150px;max-height:64px;width:auto;height:auto;border:0;outline:none;text-decoration:none;" />`
            : '';
        const personalMessageHtml = personalMessage
            ? `<div style="margin:0 0 24px;background:#F8FAFC;border-left:4px solid #0F766E;border-radius:10px;padding:14px 16px;">
                <p style="margin:0 0 6px;font-size:12px;color:#64748B;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">Message</p>
                <p style="margin:0;font-size:14px;color:#0F172A;line-height:1.6;white-space:pre-line;">${this.escapeHtml(personalMessage)}</p>
              </div>`
            : '';

        const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:640px;margin:0 auto;padding:40px 20px;">
  <div style="background:linear-gradient(135deg,#0F766E,#115E59);border-radius:16px 16px 0 0;padding:32px;text-align:center;">
    ${logoHtml}
    <h1 style="margin:0;color:#fff;font-size:24px;font-weight:700;letter-spacing:-0.5px;">${this.escapeHtml(company.companyName || 'ZODO CRM')}</h1>
    <p style="margin:8px 0 0;color:rgba(255,255,255,0.88);font-size:14px;">Invoice Ready</p>
  </div>
  <div style="background:#fff;padding:32px;border-radius:0 0 16px 16px;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
    <p style="margin:0 0 8px;font-size:16px;color:#0F172A;">Hi ${this.escapeHtml(recipientName)},</p>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.6;">
      Your invoice is attached as a PDF. Please review the summary below and contact us if you need anything clarified.
    </p>
    ${personalMessageHtml}
    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:20px;margin-bottom:24px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Invoice Number</td>
          <td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(invoiceNumber)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Invoice Date</td>
          <td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(issueDate)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Due Date</td>
          <td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(dueDate)}</td>
        </tr>
        <tr>
          <td style="padding:4px 0;font-size:13px;color:#64748B;">Amount Due</td>
          <td style="padding:4px 0;font-size:18px;color:#0F766E;font-weight:700;text-align:right;">${this.escapeHtml(amountDue)}</td>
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
    <div style="border-top:1px solid #E2E8F0;padding-top:18px;">
      <p style="margin:0 0 8px;font-size:13px;color:#64748B;">Total Invoice</p>
      <p style="margin:0;font-size:22px;color:#0F172A;font-weight:700;">${this.escapeHtml(total)}</p>
    </div>
  </div>
  <div style="text-align:center;padding:24px;color:#94A3B8;font-size:12px;">
    <p style="margin:0;">© ${new Date().getFullYear()} ${this.escapeHtml(company.companyName || 'ZODO CRM')}</p>
  </div>
</div>
</body>
</html>`;

        const text = [
            `Hi ${recipientName},`,
            '',
            `Your invoice ${invoiceNumber} is attached as a PDF.`,
            personalMessage ? `Message: ${personalMessage}` : '',
            `Invoice date: ${issueDate}`,
            `Due date: ${dueDate}`,
            `Amount due: ${amountDue}`,
            supportingAttachmentCount > 0 ? `${supportingAttachmentCount} supporting attachment${supportingAttachmentCount === 1 ? '' : 's'} included for reference.` : '',
            '',
            `Total invoice: ${total}`,
        ].filter(Boolean).join('\n');

        return { html, text };
    }

    async create(tenantId: string, data: CreateInvoiceDto, options?: { automationKey?: string }) {
        const normalizedData = await this.normalizeAndValidateInvoiceLinks(tenantId, data as any);
        const invoice = await invoicesRepository.create(tenantId, normalizedData as any, async (tx, created) => {
            await domainEventOutbox.enqueue(tx, 'invoice.created', {
                tenantId,
                invoiceId: created.id,
                invoiceNumber: created.invoiceNumber || '',
                clientId: created.clientId || undefined,
                contactId: created.contactId || undefined,
                projectId: created.projectId || undefined,
                proposalId: created.quoteId || undefined,
                contractId: created.contractId || undefined,
                amount: created.totalAmount || created.total,
            }, {
                entityType: 'Invoice', entityId: created.id, dedupeKey: `invoice.created:${created.id}`,
            });
        }, options?.automationKey);
        const dto = toInvoiceResponseDto(invoice);

        activityLogger.log({
            tenantId, entityType: 'Invoice', entityId: dto.id,
            action: 'CREATE', module: 'invoices',
            description: `Created invoice "${(invoice as any).invoiceNumber || dto.id}"`,
            metadata: { invoiceNumber: (invoice as any).invoiceNumber, clientId: (invoice as any).clientId },
        });

        return dto;
    }

    async getById(id: string, tenantId: string) {
        const invoice = await invoicesRepository.findById(id, tenantId);
        if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const dto = toInvoiceResponseDto(invoice);
        const company = await this.getCompanyProfile(tenantId);
        return {
            ...dto,
            businessName: company.companyName,
            businessEmail: company.email || null,
            businessPhone: company.phone || null,
            businessAddress: company.address ? { address: company.address } : null,
        };
    }

    async generatePdf(id: string, tenantId: string): Promise<{ buffer: Buffer; fileName: string }> {
        const invoice = await invoicesRepository.findById(id, tenantId);
        if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const { jsPDF } = await import('jspdf');
        const autoTable = (await import('jspdf-autotable')).default as any;
        const doc = new jsPDF();
        const pageWidth = doc.internal.pageSize.getWidth();
        const margin = 14;

        const issueDate = new Date((invoice as any).issueDate).toLocaleDateString();
        const dueDate = new Date((invoice as any).dueDate).toLocaleDateString();
        const invoiceNumber = (invoice as any).invoiceNumber || id;
        const client = (invoice as any).client;
        const clientName = client?.clientName || 'Client';
        const currency = (invoice as any).currency || 'CAD';
        const company = await this.getCompanyProfile(tenantId);
        const paymentInstructions = String((invoice as any).terms || company.invoiceDefaultFooter || '').trim();
        const logoDataUrl = await this.loadLogoDataUrl(company.logoUrl);
        const logoFormat = this.getPdfImageFormat(logoDataUrl);
        const companyTextX = logoDataUrl && logoFormat ? pageWidth - margin - 26 : pageWidth - margin;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(24);
        doc.setTextColor(15, 23, 42);
        doc.text('INVOICE', margin, 18);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(100, 116, 139);
        doc.text(invoiceNumber, margin, 25);

        if (logoDataUrl && logoFormat) {
            try {
                doc.addImage(logoDataUrl, logoFormat, pageWidth - margin - 22, 10, 22, 22);
            } catch {
                // Ignore logo draw failures so invoice download still succeeds.
            }
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(71, 85, 105);
        const companyLines = [company.email, company.phone, company.address].filter(Boolean) as string[];
        companyLines.slice(0, 3).forEach((line, index) => {
            doc.text(line, companyTextX, 16 + (index * 4.5), { align: 'right' });
        });

        doc.setDrawColor(226, 232, 240);
        doc.line(margin, 38, pageWidth - margin, 38);

        doc.setFillColor(248, 250, 252);
        doc.roundedRect(margin, 44, pageWidth - (margin * 2), 20, 2, 2, 'F');

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Invoice Date', margin + 4, 49);
        doc.text('Due Date', margin + 68, 49);
        doc.text('Amount Due', margin + 126, 49);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(15, 23, 42);
        doc.text(issueDate, margin + 4, 57);
        doc.text(dueDate, margin + 68, 57);
        doc.text(`${currency} ${Number((invoice as any).amountDue || 0).toFixed(2)}`, margin + 126, 57);

        const fromLines = [
            company.companyName || 'ZODO CRM',
            company.address,
            company.phone,
            company.email,
        ].filter(Boolean) as string[];
        const billToLines = [
            clientName,
            client?.companyName && client?.companyName !== clientName ? client.companyName : null,
            this.joinAddress([client?.streetAddress, client?.city, client?.province, client?.postalCode, client?.country]),
            client?.primaryPhone || null,
            client?.primaryEmail || null,
        ].filter(Boolean) as string[];

        const addressTitleY = 74;
        const leftColumnX = margin;
        const rightColumnX = 110;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text('From', leftColumnX, addressTitleY);
        doc.text('Bill To', rightColumnX, addressTitleY);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(71, 85, 105);
        fromLines.forEach((line, index) => {
            doc.text(line, leftColumnX, addressTitleY + 6 + (index * 5));
        });
        billToLines.forEach((line, index) => {
            doc.text(line, rightColumnX, addressTitleY + 6 + (index * 5));
        });

        const addressBlockHeight = Math.max(fromLines.length, billToLines.length) * 5;

        const items = ((invoice as any).items || []).map((item: any) => [
            item.itemName || item.description || 'Item',
            item.details || '',
            Number(item.quantity || 0).toFixed(2),
            Number(item.unitPrice || 0).toFixed(2),
            Number(item.amount || 0).toFixed(2),
        ]);

        autoTable(doc, {
            startY: addressTitleY + 12 + addressBlockHeight + 10,
            head: [['Item', 'Description', 'Qty', 'Rate', 'Amount']],
            body: items,
            theme: 'striped',
            headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255], fontStyle: 'bold' },
            styles: { fontSize: 9, cellPadding: 3.5, textColor: [51, 65, 85] },
            columnStyles: {
                0: { fontStyle: 'bold', cellWidth: 42 },
                1: { cellWidth: 'auto' },
                2: { halign: 'right', cellWidth: 18 },
                3: { halign: 'right', cellWidth: 24 },
                4: { halign: 'right', cellWidth: 26 },
            },
            margin: { left: margin, right: margin },
        });

        const subtotal = Number((invoice as any).subtotal || 0).toFixed(2);
        const taxAmount = Number((invoice as any).taxAmount || 0).toFixed(2);
        const amountPaid = Number((invoice as any).amountPaid || 0).toFixed(2);
        const amountDue = Number((invoice as any).amountDue || 0).toFixed(2);
        const finalY = (doc as any).lastAutoTable?.finalY || 120;

        const totalsLabelX = pageWidth - 72;
        const totalsValueX = pageWidth - margin;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text('Subtotal', totalsLabelX, finalY + 12);
        doc.text(`${currency} ${subtotal}`, totalsValueX, finalY + 12, { align: 'right' });
        doc.text(`Tax${(invoice as any).taxRate ? ` (${Number((invoice as any).taxRate).toFixed(2)}%)` : ''}`, totalsLabelX, finalY + 19);
        doc.text(`${currency} ${taxAmount}`, totalsValueX, finalY + 19, { align: 'right' });
        doc.text('Paid', totalsLabelX, finalY + 26);
        doc.text(`${currency} ${amountPaid}`, totalsValueX, finalY + 26, { align: 'right' });

        doc.setDrawColor(226, 232, 240);
        doc.line(totalsLabelX, finalY + 30, totalsValueX, finalY + 30);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text('Amount Due', totalsLabelX, finalY + 37);
        doc.text(`${currency} ${amountDue}`, totalsValueX, finalY + 37, { align: 'right' });

        let notesY = finalY + 52;
        if ((invoice as any).notes) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.text('Notes', margin, notesY);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            const noteLines = doc.splitTextToSize(String((invoice as any).notes), pageWidth - (margin * 2));
            doc.text(noteLines, margin, notesY + 6);
            notesY += 12 + (noteLines.length * 4);
        }

        if (paymentInstructions) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(15, 23, 42);
            doc.text('Payment Instructions / Terms', margin, notesY);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            const termsLines = doc.splitTextToSize(paymentInstructions, pageWidth - (margin * 2) - 10);
            const boxHeight = Math.max(24, 12 + (termsLines.length * 4.5));
            doc.setFillColor(248, 250, 252);
            doc.roundedRect(margin, notesY + 4, pageWidth - (margin * 2), boxHeight, 2, 2, 'F');
            doc.text(termsLines, margin + 5, notesY + 13);
            notesY += boxHeight + 12;
        }

        doc.setDrawColor(226, 232, 240);
        doc.line(margin, Math.max(notesY + 2, finalY + 50), pageWidth - margin, Math.max(notesY + 2, finalY + 50));
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(100, 116, 139);
        doc.text('Thank you for your business!', pageWidth / 2, Math.max(notesY + 10, finalY + 58), { align: 'center' });

        const arrayBuffer = doc.output('arraybuffer');
        const buffer = Buffer.from(arrayBuffer);
        const fileName = `invoice-${invoiceNumber}.pdf`;
        return { buffer, fileName };
    }

    async saveInvoicePdfToDocuments(tenantId: string, invoiceId: string, actorUserId?: string) {
        const invoice = await invoicesRepository.findById(invoiceId, tenantId);
        if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const existing = await (prisma as any).file.findFirst({
            where: {
                tenantId,
                deletedAt: null,
                documentMetadata: {
                    is: {
                        linkedEntityType: 'Invoice',
                        linkedEntityId: invoiceId,
                        documentType: 'pdf',
                    },
                },
            },
        });
        if (existing) return documentsService.get(existing.id, tenantId);

        const { buffer, fileName } = await this.generatePdf(invoiceId, tenantId);
        const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const uploadDir = path.join(process.cwd(), 'uploads', tenantId);
        await fs.mkdir(uploadDir, { recursive: true });
        const storagePath = path.join(uploadDir, `${crypto.randomUUID()}-${safeFileName}`);
        await fs.writeFile(storagePath, buffer);

        const saved = await filesService.create(tenantId, {
            name: fileName,
            originalName: fileName,
            mimeType: 'application/pdf',
            size: buffer.length,
            path: storagePath,
            extension: '.pdf',
            checksum: crypto.createHash('sha256').update(buffer).digest('hex'),
            clientId: (invoice as any).clientId || (invoice as any).client?.id || null,
            projectId: (invoice as any).projectId || null,
            quoteId: (invoice as any).quoteId || null,
        });
        const categories = await documentsService.categories(tenantId);
        const invoicesCategory = categories.find((category: any) => String(category.name).toLowerCase() === 'invoices');
        const document = await documentsService.update(saved.id, tenantId, {
            categoryId: invoicesCategory?.id,
            documentType: 'pdf',
            linkedEntityType: 'Invoice',
            linkedEntityId: invoiceId,
            description: 'Invoice PDF',
            metadata: {
                relatedEntities: {
                    clientId: (invoice as any).clientId || null,
                    contactId: (invoice as any).contactId || null,
                    dealId: (invoice as any).projectId || null,
                    proposalId: (invoice as any).quoteId || null,
                    contractId: (invoice as any).contractId || null,
                },
            },
        });
        activityLogger.log({
            tenantId,
            entityType: 'Invoice',
            entityId: invoiceId,
            action: 'UPDATE',
            module: 'documents',
            description: 'Saved invoice PDF to Documents',
            userId: actorUserId,
            metadata: { fileId: saved.id },
        });
        return document;
    }

    private csvEscape(value: unknown) {
        const raw = value === null || value === undefined ? '' : String(value);
        if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
        return raw;
    }

    private detectCsvDelimiter(content: string) {
        const sample = content.split(/\r?\n/).find((line) => line.trim().length > 0) || '';
        const delimiters = [',', ';', '\t'];
        return delimiters
            .map((delimiter) => ({ delimiter, count: sample.split(delimiter).length - 1 }))
            .sort((a, b) => b.count - a.count)[0]?.delimiter || ',';
    }

    private parseCsv(content: string): string[][] {
        const rows: string[][] = [];
        let row: string[] = [];
        let cell = '';
        let quoted = false;
        const delimiter = this.detectCsvDelimiter(content);
        const normalized = content.replace(/^\uFEFF/, '');

        for (let index = 0; index < normalized.length; index += 1) {
            const char = normalized[index];
            const next = normalized[index + 1];
            if (char === '"' && quoted && next === '"') {
                cell += '"';
                index += 1;
                continue;
            }
            if (char === '"') {
                quoted = !quoted;
                continue;
            }
            if (char === delimiter && !quoted) {
                row.push(cell.trim());
                cell = '';
                continue;
            }
            if ((char === '\n' || char === '\r') && !quoted) {
                if (char === '\r' && next === '\n') index += 1;
                row.push(cell.trim());
                if (row.some((value) => value.length > 0)) rows.push(row);
                row = [];
                cell = '';
                continue;
            }
            cell += char;
        }

        row.push(cell.trim());
        if (row.some((value) => value.length > 0)) rows.push(row);
        return rows;
    }

    private csvRowToObject(headers: string[], values: string[]) {
        return headers.reduce<Record<string, string>>((acc, header, index) => {
            const key = header.toLowerCase().replace(/[^a-z0-9]/g, '');
            acc[key] = values[index] || '';
            return acc;
        }, {});
    }

    private csvNumber(value: unknown, fallback = 0) {
        const raw = String(value ?? '').trim();
        if (!raw) return fallback;
        const negative = /^\(.+\)$/.test(raw) || /^-/.test(raw);
        const parsed = Number(raw.replace(/[^\d.-]/g, ''));
        const amount = Number.isFinite(parsed) ? Math.abs(parsed) * (negative ? -1 : 1) : fallback;
        return Number.isFinite(amount) ? amount : fallback;
    }

    private csvText(row: CsvInvoiceRow, aliases: string[], fallback = '') {
        for (const alias of aliases) {
            const key = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
            const value = row[key];
            if (value !== undefined && String(value).trim() !== '') return String(value).trim();
        }
        return fallback;
    }

    private csvValidEmail(value: string) {
        const email = value.trim().toLowerCase();
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
    }

    private csvCurrency(value: string) {
        const currency = String(value || '').trim().toUpperCase();
        const aliases: Record<string, string> = {
            '$': 'CAD',
            C$: 'CAD',
            CAD$: 'CAD',
            US$: 'USD',
            '€': 'EUR',
            '£': 'GBP',
            '₹': 'INR',
        };
        const normalized = aliases[currency] || currency.replace(/[^A-Z]/g, '');
        return ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CNY'].includes(normalized) ? normalized : 'CAD';
    }

    private csvClientAddress(row: CsvInvoiceRow) {
        const address = this.csvText(row, ['clientAddress', 'companyAddress', 'customerAddress', 'billingAddress', 'billToAddress', 'address', 'streetAddress']);
        const city = this.csvText(row, ['clientCity', 'companyCity', 'customerCity', 'billingCity', 'city']);
        const province = this.csvText(row, ['clientProvince', 'clientState', 'companyProvince', 'companyState', 'billingProvince', 'billingState', 'province', 'state']);
        const postalCode = this.csvText(row, ['clientPostalCode', 'clientZip', 'companyPostalCode', 'companyZip', 'billingPostalCode', 'billingZip', 'postalCode', 'zip']);
        const country = this.csvText(row, ['clientCountry', 'companyCountry', 'billingCountry', 'country']);
        return { address, city, province, postalCode, country };
    }

    private csvInvoiceStatus(value: string) {
        const normalized = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
        const aliases: Record<string, string> = {
            PARTIAL: 'PARTIALLY_PAID',
            PARTIALLYPAID: 'PARTIALLY_PAID',
            PARTIALLY_PAID: 'PARTIALLY_PAID',
            CANCELED: 'CANCELLED',
            CANCELLED: 'CANCELLED',
            DRAFT: 'DRAFT',
            SENT: 'SENT',
            VIEWED: 'VIEWED',
            PAID: 'PAID',
            OVERDUE: 'OVERDUE',
            REFUNDED: 'REFUNDED',
        };
        return aliases[normalized] || aliases[normalized.replace(/_/g, '')] || '';
    }

    private sanitizeImportedInvoiceNumber(value: string, rowNumber: number) {
        const cleaned = String(value || '')
            .trim()
            .replace(/\s+/g, '-')
            .replace(/[^a-zA-Z0-9._-]/g, '')
            .slice(0, 42);
        return cleaned || `IMP-${Date.now()}-${rowNumber}`;
    }

    private async uniqueImportedInvoiceNumber(tenantId: string, requested: string) {
        const base = String(requested || `IMP-${Date.now()}`).slice(0, 42);
        let candidate = base;
        let suffix = 2;

        while (await prisma.invoice.findFirst({ where: { tenantId, invoiceNumber: candidate }, select: { id: true } })) {
            const suffixText = `-${suffix}`;
            candidate = `${base.slice(0, 50 - suffixText.length)}${suffixText}`;
            suffix += 1;
        }

        return candidate;
    }

    private csvDate(value: unknown, fallback: Date) {
        const raw = String(value || '').trim();
        let date = raw ? new Date(raw) : fallback;
        const slashDate = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
        if (slashDate && Number.isNaN(date.getTime())) {
            const [, first, second, yearRaw] = slashDate;
            const year = Number(yearRaw.length === 2 ? `20${yearRaw}` : yearRaw);
            const firstNumber = Number(first);
            const secondNumber = Number(second);
            const month = firstNumber > 12 ? secondNumber : firstNumber;
            const day = firstNumber > 12 ? firstNumber : secondNumber;
            date = new Date(Date.UTC(year, month - 1, day));
        }
        return Number.isNaN(date.getTime()) ? fallback : date;
    }

    private async findOrCreateImportClient(tenantId: string, row: CsvInvoiceRow, rows: CsvInvoiceRow[] = [row]) {
        const clientId = this.csvText(row, ['clientId', 'companyId', 'organizationId', 'customerId']);
        const profile = this.buildClientProfileFromCsv(row, rows);
        if (clientId) {
            const client = await prisma.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } });
            if (!client) throw new BadRequestError('CSV clientId does not belong to this tenant', ErrorCodes.INVALID_INPUT);
            await this.applyImportedClientProfile(tenantId, client.id, profile);
            return client.id;
        }

        const email = this.csvValidEmail(this.csvText(row, ['clientEmail', 'companyEmail', 'customerEmail', 'billToEmail', 'email']));
        const companyName = this.csvText(row, ['client', 'company', 'organization', 'customer', 'clientBusinessName', 'billTo', 'billToName'], 'Imported Invoice Customer');
        const clientUpdateData = {
            ...(profile.address.address ? { streetAddress: profile.address.address, organizationAddress: profile.address.address } : {}),
            ...(profile.address.city ? { city: profile.address.city } : {}),
            ...(profile.address.province ? { province: profile.address.province } : {}),
            ...(profile.address.postalCode ? { postalCode: profile.address.postalCode } : {}),
            ...(profile.address.country ? { country: profile.address.country } : {}),
            ...(profile.taxId ? { gstHstNumber: profile.taxId } : {}),
            ...(profile.website ? { website: profile.website } : {}),
            ...(profile.industry ? { industry: profile.industry } : {}),
            ...(profile.noOfEmployees ? { noOfEmployees: profile.noOfEmployees } : {}),
            ...(profile.territory ? { territory: profile.territory } : {}),
        };

        if (email) {
            const existing = await prisma.client.findFirst({
                where: { tenantId, primaryEmail: email },
                select: { id: true },
            });
            if (existing) {
                await this.applyImportedClientProfile(tenantId, existing.id, profile);
                return existing.id;
            }
        }

        const existingByName = await prisma.client.findFirst({
            where: { tenantId, companyName: { equals: companyName, mode: 'insensitive' } },
            select: { id: true },
        });
        if (existingByName) {
            await this.applyImportedClientProfile(tenantId, existingByName.id, profile);
            return existingByName.id;
        }

        const created = await prisma.client.create({
            data: {
                tenantId,
                clientName: companyName,
                companyName,
                primaryEmail: email || `invoice-import-${crypto.randomUUID()}@import.local`,
                primaryPhone: this.csvText(row, ['clientPhone', 'companyPhone', 'customerPhone', 'phone'], 'N/A'),
                currency: this.csvCurrency(this.csvText(row, ['currency'])),
                leadSource: 'Invoice Import',
                ...clientUpdateData,
            },
            select: { id: true },
        });
        return created.id;
    }

    private csvBuildGroups(headers: string[], bodyRows: string[][]): CsvInvoiceGroup[] {
        const groups = new Map<string, CsvInvoiceGroup>();

        bodyRows.forEach((values, index) => {
            const rowNumber = index + 2;
            const row = this.csvRowToObject(headers, values);
            const invoiceNumber = this.sanitizeImportedInvoiceNumber(
                this.csvText(row, ['invoiceNumber', 'invoiceNo', 'invoice', 'number', 'invoiceId'], `IMP-${Date.now()}-${rowNumber}`),
                rowNumber,
            );
            const existing = groups.get(invoiceNumber);
            if (existing) {
                existing.rowNumbers.push(rowNumber);
                existing.rows.push(row);
                return;
            }
            groups.set(invoiceNumber, { rowNumbers: [rowNumber], rows: [row], invoiceNumber });
        });

        return [...groups.values()];
    }

    private csvBuildItems(rows: CsvInvoiceRow[]) {
        return rows.map((row, index) => {
            const quantity = this.csvNumber(this.csvText(row, ['quantity', 'qty', 'hours', 'units']), 1) || 1;
            const rate = this.csvNumber(this.csvText(row, ['unitPrice', 'unit price', 'rate', 'price']), Number.NaN);
            const lineTotal = this.csvNumber(this.csvText(row, ['lineTotal', 'line total', 'lineAmount', 'line amount', 'itemTotal', 'item total', 'amount']), Number.NaN);
            const invoiceTotal = this.csvNumber(this.csvText(row, ['total', 'invoiceTotal', 'grandTotal', 'amountDue', 'balanceDue']), Number.NaN);
            const discount = this.csvNumber(this.csvText(row, ['discountAmount', 'discount']), 0);
            const taxAmount = this.csvNumber(this.csvText(row, ['taxAmount', 'tax']), 0);
            const taxRate = this.csvNumber(this.csvText(row, ['taxRate', 'taxPercent', 'taxPercentage']), 0);
            const inferredSubtotal = Number.isFinite(invoiceTotal)
                ? Math.max(invoiceTotal + discount - taxAmount, 0) / (taxRate > 0 && !taxAmount ? 1 + (taxRate / 100) : 1)
                : Number.NaN;
            const amount = Number.isFinite(lineTotal)
                ? lineTotal
                : Number.isFinite(rate)
                    ? quantity * rate
                    : Number.isFinite(inferredSubtotal)
                        ? inferredSubtotal
                        : 0;
            const unitPrice = Number.isFinite(rate) ? rate : quantity > 0 ? amount / quantity : amount;

            return {
                description: this.csvText(row, ['itemDescription', 'item description', 'description', 'item', 'service', 'product'], `Invoice line ${index + 1} - description needs review`),
                quantity,
                unitPrice,
                amount,
            };
        }).filter((item) => item.description || item.amount > 0);
    }

    private async extractCsvInvoicesWithAi(content: string): Promise<AiCsvInvoice[] | null> {
        if (!config.ai.openaiApiKey) return null;
        const sample = content.slice(0, 60000);
        if (!sample.trim()) return null;

        try {
            const OpenAI = (await import('openai')).default;
            const client = new OpenAI({ apiKey: config.ai.openaiApiKey });
            const response = await (client.responses as any).create({
                model: config.ai.openaiModel || 'gpt-4o-mini',
                input: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'input_text',
                                text: [
                                    'Extract invoice records from this CSV text for a Sales CRM import.',
                                    'Return JSON only, no markdown.',
                                    'Schema:',
                                    '{ "invoices": [',
                                    '  {',
                                    '    "invoiceNumber": string|null,',
                                    '    "companyName": string|null,',
                                    '    "clientEmail": string|null,',
                                    '    "clientPhone": string|null,',
                                    '    "clientAddress": string|null,',
                                    '    "clientCity": string|null,',
                                    '    "clientProvince": string|null,',
                                    '    "clientPostalCode": string|null,',
                                    '    "clientCountry": string|null,',
                                    '    "website": string|null,',
                                    '    "industry": string|null,',
                                    '    "noOfEmployees": string|null,',
                                    '    "territory": string|null,',
                                    '    "issueDate": "YYYY-MM-DD"|null,',
                                    '    "dueDate": "YYYY-MM-DD"|null,',
                                    '    "currency": "CAD"|"USD"|"EUR"|"GBP"|"AUD"|"INR"|"JPY"|"CNY"|null,',
                                    '    "status": "DRAFT"|"SENT"|"PAID"|"PARTIALLY_PAID"|"OVERDUE"|"CANCELLED"|null,',
                                    '    "amountPaid": number|null,',
                                    '    "taxRate": number|null,',
                                    '    "discountAmount": number|null,',
                                    '    "notes": string|null,',
                                    '    "terms": string|null,',
                                    '    "lineItems": [{"description": string, "quantity": number, "unitPrice": number, "amount": number}]',
                                    '  }',
                                    '] }',
                                    'Rules:',
                                    '- Group rows with the same invoice number into one invoice with multiple line items.',
                                    '- If line item details are unclear, create one line item using the invoice total.',
                                    '- Use the bill-to/customer/company as companyName.',
                                    '- Extract website, industry, employee range, and territory only if present or strongly inferable from company name, domain, address, or invoice line items.',
                                    '- If an email is missing, leave clientEmail null.',
                                    '- Do not invent tax unless the CSV clearly contains it.',
                                    '',
                                    sample,
                                ].join('\n'),
                            },
                        ],
                    },
                ],
            });
            const output = String(response.output_text || '').trim();
            const jsonText = output.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
            const parsed = JSON.parse(jsonText);
            return Array.isArray(parsed?.invoices) ? parsed.invoices : null;
        } catch (error) {
            logger.warn('[Invoices] AI CSV extraction failed', { error: (error as Error)?.message || String(error) });
            return null;
        }
    }

    private async createInvoiceFromAiCsv(tenantId: string, invoiceData: AiCsvInvoice, fallbackIndex: number) {
        const row: CsvInvoiceRow = {
            client: this.cleanAiString(invoiceData.companyName, 255) || 'Imported Invoice Customer',
            clientemail: this.cleanAiString(invoiceData.clientEmail, 255) || '',
            clientphone: this.cleanAiString(invoiceData.clientPhone, 30) || 'N/A',
            clientaddress: this.cleanAiString(invoiceData.clientAddress, 255) || '',
            clientcity: this.cleanAiString(invoiceData.clientCity, 100) || '',
            clientprovince: this.cleanAiString(invoiceData.clientProvince, 100) || '',
            clientpostalcode: this.cleanAiString(invoiceData.clientPostalCode, 20) || '',
            clientcountry: this.cleanAiString(invoiceData.clientCountry, 100) || '',
            website: this.cleanAiString(invoiceData.website, 255) || '',
            industry: this.cleanAiString(invoiceData.industry, 100) || '',
            noofemployees: this.cleanAiString(invoiceData.noOfEmployees, 50) || '',
            territory: this.cleanAiString(invoiceData.territory, 100) || '',
            currency: this.cleanAiString(invoiceData.currency, 10) || 'CAD',
        };
        const clientId = await this.findOrCreateImportClient(tenantId, row);
        const issueDate = this.csvDate(invoiceData.issueDate, new Date());
        const dueDate = this.csvDate(invoiceData.dueDate, new Date(issueDate.getTime() + 30 * 86400000));
        const requestedNumber = this.sanitizeImportedInvoiceNumber(invoiceData.invoiceNumber || `AI-IMP-${Date.now()}-${fallbackIndex}`, fallbackIndex + 2);
        const invoiceNumber = await this.uniqueImportedInvoiceNumber(tenantId, requestedNumber);
        const items = Array.isArray(invoiceData.lineItems) && invoiceData.lineItems.length
            ? invoiceData.lineItems.map((item, index) => {
                const quantity = Number(item.quantity || 1) || 1;
                const amount = Number(item.amount || 0);
                const unitPrice = Number(item.unitPrice || (quantity > 0 ? amount / quantity : amount) || 0);
                return {
                    description: this.cleanAiString(item.description, 500) || `Invoice line ${index + 1} - description needs review`,
                    quantity,
                    unitPrice,
                    amount: Number.isFinite(amount) ? amount : quantity * unitPrice,
                };
            })
            : [{ description: 'Invoice line - description needs review', quantity: 1, unitPrice: 0, amount: 0 }];

        let invoice = await this.create(tenantId, {
            invoiceNumber,
            issueDate: issueDate.toISOString(),
            invoiceDate: issueDate.toISOString(),
            dueDate: dueDate.toISOString(),
            currency: this.csvCurrency(invoiceData.currency || '') as any,
            clientId,
            taxRate: Number.isFinite(Number(invoiceData.taxRate)) ? Number(invoiceData.taxRate) : undefined,
            discountAmount: Number.isFinite(Number(invoiceData.discountAmount)) ? Number(invoiceData.discountAmount) : undefined,
            notes: invoiceData.notes || 'Created by AI-assisted CSV import. Review before sending.',
            terms: invoiceData.terms || null,
            items,
        } as CreateInvoiceDto);
        await this.updateClientAnnualRevenue(tenantId, clientId);

        const amountPaid = Number(invoiceData.amountPaid || 0);
        if (Number.isFinite(amountPaid) && amountPaid > 0) {
            const payableAmount = Math.min(amountPaid, Number((invoice as any).amountDue || (invoice as any).total || 0));
            if (payableAmount > 0) {
                invoice = await this.recordPayment(invoice.id, tenantId, {
                    amount: payableAmount,
                    paymentMethod: 'OTHER',
                    paymentDate: issueDate.toISOString(),
                    reference: `AI CSV import ${invoiceNumber}`,
                    notes: 'Imported from invoice CSV',
                });
            }
        } else {
            const status = this.csvInvoiceStatus(invoiceData.status || '');
            if (status && status !== 'DRAFT') {
                invoice = await this.update(invoice.id, tenantId, { status: status as any });
            }
        }

        return invoice;
    }

    async exportCsv(tenantId: string, query: InvoiceQueryDto) {
        const { data } = await invoicesRepository.findMany(tenantId, {
            ...query,
            page: 1,
            limit: 5000,
        } as InvoiceQueryDto);
        const headers = [
            'invoiceNumber',
            'status',
            'company',
            'clientEmail',
            'issueDate',
            'dueDate',
            'currency',
            'subtotal',
            'taxRate',
            'taxAmount',
            'discountAmount',
            'total',
            'amountPaid',
            'amountDue',
            'notes',
            'terms',
        ];
        const rows = data.map((invoice: any) => [
            invoice.invoiceNumber,
            invoice.status,
            invoice.client?.clientName || invoice.client?.companyName || '',
            invoice.client?.primaryEmail || '',
            invoice.issueDate ? new Date(invoice.issueDate).toISOString().slice(0, 10) : '',
            invoice.dueDate ? new Date(invoice.dueDate).toISOString().slice(0, 10) : '',
            invoice.currency,
            invoice.subtotal,
            invoice.taxRate || '',
            invoice.taxAmount,
            invoice.discountAmount,
            invoice.total,
            invoice.amountPaid,
            invoice.amountDue,
            invoice.notes || '',
            invoice.terms || '',
        ]);
        const csv = [headers, ...rows].map((row) => row.map((value) => this.csvEscape(value)).join(',')).join('\n');
        return { csv, fileName: `invoices-${new Date().toISOString().slice(0, 10)}.csv` };
    }

    async importCsv(tenantId: string, file: Express.Multer.File | undefined, actorUserId?: string) {
        if (!file) throw new BadRequestError('CSV file is required', ErrorCodes.VALIDATION_FAILED);
        const extension = path.extname(file.originalname || '').toLowerCase();
        if (extension !== '.csv' && !String(file.mimetype || '').includes('csv')) {
            await fs.unlink(file.path).catch(() => undefined);
            throw new BadRequestError('Only CSV invoice imports are supported here', ErrorCodes.VALIDATION_FAILED);
        }

        const content = await fs.readFile(file.path, 'utf8');
        await fs.unlink(file.path).catch(() => undefined);
        const rows = this.parseCsv(content);
        if (rows.length < 2) throw new BadRequestError('CSV must include a header row and at least one invoice row', ErrorCodes.VALIDATION_FAILED);

        const headers = rows[0];
        const imported: any[] = [];
        const skipped: Array<{ row?: number; rows?: number[]; reason: string }> = [];
        const groups = this.csvBuildGroups(headers, rows.slice(1));

        for (const group of groups) {
            try {
                const row = group.rows[0];
                const invoiceNumber = await this.uniqueImportedInvoiceNumber(tenantId, group.invoiceNumber);

                const clientId = await this.findOrCreateImportClient(tenantId, row, group.rows);
                const issueDate = this.csvDate(this.csvText(row, ['issueDate', 'invoiceDate', 'date', 'createdDate']), new Date());
                const dueDate = this.csvDate(this.csvText(row, ['dueDate', 'paymentDue', 'due']), new Date(issueDate.getTime() + 30 * 86400000));
                const taxRate = this.csvNumber(this.csvText(row, ['taxRate', 'taxPercent', 'taxPercentage']), Number.NaN);
                const discountAmount = this.csvNumber(this.csvText(row, ['discountAmount', 'discount']), 0);
                const items = this.csvBuildItems(group.rows);
                if (items.length === 0) {
                    skipped.push({ rows: group.rowNumbers, reason: `Invoice ${invoiceNumber} has no usable line item amount` });
                    continue;
                }

                let invoice = await this.create(tenantId, {
                    invoiceNumber,
                    issueDate: issueDate.toISOString(),
                    invoiceDate: issueDate.toISOString(),
                    dueDate: dueDate.toISOString(),
                    currency: this.csvCurrency(this.csvText(row, ['currency'])) as any,
                    clientId,
                    taxRate: Number.isFinite(taxRate) ? taxRate : undefined,
                    discountAmount: discountAmount > 0 ? discountAmount : undefined,
                    notes: this.csvText(row, ['notes', 'memo', 'message']) || null,
                    terms: this.csvText(row, ['terms', 'paymentTerms']) || null,
                    items,
                } as CreateInvoiceDto);
                await this.updateClientAnnualRevenue(tenantId, clientId);

                const status = this.csvInvoiceStatus(this.csvText(row, ['status', 'invoiceStatus']));
                const explicitPaid = this.csvNumber(this.csvText(row, ['amountPaid', 'paid', 'paidAmount', 'paymentAmount']), Number.NaN);
                const amountPaid = Number.isFinite(explicitPaid)
                    ? explicitPaid
                    : status === 'PAID'
                        ? Number((invoice as any).total || 0)
                        : 0;

                if (amountPaid > 0) {
                    const payableAmount = Math.min(amountPaid, Number((invoice as any).amountDue || (invoice as any).total || 0));
                    if (payableAmount > 0) {
                        invoice = await this.recordPayment(invoice.id, tenantId, {
                            amount: payableAmount,
                            paymentMethod: 'OTHER',
                            paymentDate: issueDate.toISOString(),
                            reference: this.csvText(row, ['paymentReference', 'reference', 'transactionId']) || `CSV import ${invoiceNumber}`,
                            notes: 'Imported from invoice CSV',
                        });
                    }
                } else if (status && status !== 'DRAFT') {
                    invoice = await this.update(invoice.id, tenantId, { status: status as any });
                }

                imported.push(invoice);
            } catch (error) {
                skipped.push({ rows: group.rowNumbers, reason: (error as Error)?.message || 'Import failed' });
            }
        }

        let aiImportedCount = 0;
        if (imported.length === 0 && skipped.length > 0) {
            const aiInvoices = await this.extractCsvInvoicesWithAi(content);
            if (aiInvoices?.length) {
                const previousSkipped = skipped.splice(0, skipped.length);
                for (const [index, invoiceData] of aiInvoices.entries()) {
                    try {
                        const invoice = await this.createInvoiceFromAiCsv(tenantId, invoiceData, index);
                        imported.push(invoice);
                        aiImportedCount += 1;
                    } catch (error) {
                        skipped.push({ row: index + 1, reason: (error as Error)?.message || 'AI-assisted import failed' });
                    }
                }
                if (imported.length === 0) skipped.push(...previousSkipped);
            }
        }

        activityLogger.log({
            tenantId,
            entityType: 'Invoice',
            entityId: tenantId,
            action: 'CREATE',
            module: 'invoices',
            description: `Imported ${imported.length} invoices from CSV`,
            userId: actorUserId,
            metadata: { imported: imported.length, skipped: skipped.length, aiImported: aiImportedCount },
        });

        return { importedCount: imported.length, skippedCount: skipped.length, aiImportedCount, imported, skipped };
    }

    private normalizePdfText(text: string) {
        return String(text || '')
            .replace(/\u00a0/g, ' ')
            .replace(/[ \t]+/g, ' ')
            .replace(/\r/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    private firstMatch(text: string, patterns: RegExp[]) {
        for (const pattern of patterns) {
            const match = text.match(pattern);
            if (match?.[1]) return match[1].trim();
        }
        return null;
    }

    private parsePdfMoney(value: string | null | undefined) {
        if (!value) return null;
        const normalized = value.replace(/[^\d.,-]/g, '').replace(/,/g, '');
        const parsed = Number(normalized);
        return Number.isFinite(parsed) ? Math.abs(parsed) : null;
    }

    private parsePdfDate(value: string | null | undefined) {
        if (!value) return null;
        const cleaned = value.replace(/(\d+)(st|nd|rd|th)/gi, '$1').trim();
        const parsed = new Date(cleaned);
        if (!Number.isNaN(parsed.getTime())) return parsed;

        const numeric = cleaned.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
        if (!numeric) return null;
        const first = Number(numeric[1]);
        const second = Number(numeric[2]);
        const year = Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]);
        const month = first > 12 ? second - 1 : first - 1;
        const day = first > 12 ? first : second;
        const date = new Date(year, month, day);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    private isImportedPlaceholderDescription(value: string | null | undefined) {
        return !value || /^imported invoice (?:item|total)(?:\s+\d+)?(?:\s+-\s+review required)?$/i.test(value.trim());
    }

    private extractLineItemsFromPdfText(text: string, invoiceTotal: number | null) {
        const lines = text
            .split('\n')
            .map((line) => line.replace(/\s+/g, ' ').trim())
            .filter(Boolean);
        const headerIndex = lines.findIndex((line) =>
            /\b(description|item|service|product)\b/i.test(line)
            && /\b(qty|quantity|hours|units)\b/i.test(line)
            && /\b(amount|total|rate|price)\b/i.test(line)
        );
        if (headerIndex < 0) return [];

        const items: Array<{ description: string; quantity: number; unitPrice: number; amount: number }> = [];
        const stopPattern = /\b(subtotal|tax|hst|gst|pst|paid|amount due|balance due|grand total|invoice total|terms|notes)\b/i;
        const money = '(?:CAD|USD|C\\$|\\$)?\\s*([0-9][0-9,]*(?:\\.\\d{2})?)';

        for (const line of lines.slice(headerIndex + 1, headerIndex + 25)) {
            if (stopPattern.test(line)) break;
            if (/^(description|item|service|product)\b/i.test(line)) continue;

            const match = line.match(new RegExp(`^(?:\\d+\\s+)?(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+${money}\\s+${money}$`, 'i'));
            if (!match) continue;

            const description = match[1]
                .replace(/\s+/g, ' ')
                .replace(/^[-#:.\s]+|[-#:.\s]+$/g, '')
                .trim()
                .slice(0, 255);
            const quantity = Number(match[2]) || 1;
            const unitPrice = this.parsePdfMoney(match[3]) || 0;
            const amount = this.parsePdfMoney(match[4]) || quantity * unitPrice;

            if (
                description
                && !this.isImportedPlaceholderDescription(description)
                && !/\b(invoice|date|due|subtotal|tax|total|amount|rate|qty|quantity)\b/i.test(description)
                && amount > 0
                && (!invoiceTotal || Math.abs(amount - invoiceTotal) <= Math.max(invoiceTotal, 1) * 2)
            ) {
                items.push({ description, quantity, unitPrice, amount });
            }
        }

        return items;
    }

    private extractCompanyNameFromPdf(text: string) {
        const lines = text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(0, 80);
        const billToIndex = lines.findIndex((line) => /^(bill\s*to|customer|client|sold\s*to|invoice\s*to)\b/i.test(line));
        if (billToIndex >= 0) {
            const candidate = lines.slice(billToIndex + 1, billToIndex + 5).find((line) =>
                !/@/.test(line)
                && !/\b(phone|email|address|invoice|date|due|total|subtotal|tax)\b/i.test(line)
                && line.length > 1
            );
            if (candidate) return candidate.slice(0, 180);
        }
        const fallback = lines.find((line) =>
            !/\b(invoice|date|due|total|subtotal|tax|amount|balance|qty|quantity|description)\b/i.test(line)
            && !/@/.test(line)
            && /[a-z]/i.test(line)
        );
        return (fallback || 'Imported Invoice Customer').slice(0, 180);
    }

    private extractClientAddressFromPdf(text: string) {
        const lines = text
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(0, 120);
        const billToIndex = lines.findIndex((line) => /^(bill\s*to|customer|client|sold\s*to|invoice\s*to)\b/i.test(line));
        const block = billToIndex >= 0 ? lines.slice(billToIndex + 1, billToIndex + 8) : [];
        const addressLine = block.find((line) =>
            /\d/.test(line)
            && !/@/.test(line)
            && !/\b(invoice|date|due|total|subtotal|tax|phone|tel|email)\b/i.test(line)
        ) || null;
        const cityProvincePostal = block.find((line) =>
            /\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b/i.test(line)
            || /\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/.test(line)
        ) || '';
        const canadianPostal = cityProvincePostal.match(/\b([A-Z]\d[A-Z][ -]?\d[A-Z]\d)\b/i)?.[1] || null;
        const usPostal = cityProvincePostal.match(/\b(\d{5}(?:-\d{4})?)\b/)?.[1] || null;
        const beforePostal = cityProvincePostal
            .replace(canadianPostal || usPostal || '', '')
            .replace(/[,]+/g, ' ')
            .trim();
        const pieces = beforePostal.split(/\s+/).filter(Boolean);
        const province = pieces.length > 1 ? pieces[pieces.length - 1] : null;
        const city = pieces.length > 1 ? pieces.slice(0, -1).join(' ') : beforePostal || null;

        return {
            address: addressLine,
            city,
            province,
            postalCode: canadianPostal || usPostal,
            country: /canada/i.test(block.join(' ')) ? 'Canada' : null,
        };
    }

    private extractWebsiteFromPdf(text: string) {
        const normalized = this.normalizePdfText(text);
        const explicit = this.firstMatch(normalized, [
            /\b(?:website|web|site)\s*[:#-]?\s*((?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)/i,
            /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.(?:ca|com|net|org|io|co)(?:\/[^\s]*)?)\b/i,
        ]);
        const emailDomain = this.firstMatch(normalized, [
            /@([a-z0-9.-]+\.(?:ca|com|net|org|io|co))\b/i,
        ]);
        return this.normalizeWebsite(explicit || (emailDomain ? emailDomain.replace(/^@/, '') : ''));
    }

    private normalizeWebsite(value: unknown) {
        const raw = String(value || '').trim();
        if (!raw) return '';
        const withoutProtocol = raw
            .replace(/^https?:\/\//i, '')
            .replace(/^www\./i, '')
            .replace(/[),.;]+$/g, '')
            .trim();
        return withoutProtocol && withoutProtocol.includes('.') ? withoutProtocol.slice(0, 255) : '';
    }

    private inferIndustryFromText(...values: Array<unknown>) {
        const text = values.map((value) => String(value || '')).join(' ').toLowerCase();
        if (!text.trim()) return '';
        const rules: Array<[RegExp, string]> = [
            [/\b(software|saas|cloud|automation|app|platform|it services?|technology|tech|digital)\b/, 'Technology'],
            [/\b(marketing|advertising|media|creative|seo|branding|agency)\b/, 'Advertising'],
            [/\b(accounting|bookkeeping|finance|financial|insurance|wealth|bank)\b/, 'Financial Services'],
            [/\b(health|medical|clinic|dental|pharma|wellness)\b/, 'Healthcare'],
            [/\b(manufacturing|factory|industrial|machining|fabrication|production)\b/, 'Manufacturing'],
            [/\b(retail|store|shop|ecommerce|commerce|wholesale|consumer)\b/, 'Retail'],
            [/\b(consulting|consultant|advisory|professional services)\b/, 'Consulting'],
            [/\b(construction|builder|contractor|renovation|installation|trades?)\b/, 'Construction'],
            [/\b(telecom|telecommunication|wireless|internet provider|isp)\b/, 'Telecommunications'],
        ];
        return rules.find(([pattern]) => pattern.test(text))?.[1] || 'Other';
    }

    private territoryFromAddress(address: ReturnType<InvoicesService['csvClientAddress']>) {
        const country = String(address.country || '').trim();
        if (/canada|ca\b/i.test(country)) return 'Canada';
        if (/united states|usa|us\b/i.test(country)) return 'United States';
        return country || '';
    }

    private invoiceTextSummary(rows: CsvInvoiceRow[]) {
        return rows.map((row) => [
            this.csvText(row, ['description', 'itemDescription', 'item', 'service', 'product']),
            this.csvText(row, ['notes', 'memo', 'message']),
            this.csvText(row, ['terms', 'paymentTerms']),
        ].filter(Boolean).join(' ')).join(' ');
    }

    private buildClientProfileFromCsv(row: CsvInvoiceRow, rows: CsvInvoiceRow[] = [row]) {
        const address = this.csvClientAddress(row);
        const website = this.normalizeWebsite(this.csvText(row, [
            'website',
            'clientWebsite',
            'companyWebsite',
            'customerWebsite',
            'domain',
            'url',
        ]));
        const explicitIndustry = this.csvText(row, ['industry', 'clientIndustry', 'companyIndustry', 'customerIndustry']);
        const industry = explicitIndustry || this.inferIndustryFromText(
            this.csvText(row, ['client', 'company', 'organization', 'customer', 'clientBusinessName', 'billTo', 'billToName']),
            website,
            this.invoiceTextSummary(rows),
        );
        return {
            address,
            website,
            industry,
            noOfEmployees: this.csvText(row, ['noOfEmployees', 'employees', 'employeeCount', 'companySize', 'clientSize']),
            territory: this.csvText(row, ['territory', 'region', 'market']) || this.territoryFromAddress(address),
            taxId: this.csvText(row, ['taxId', 'gstHstNumber', 'businessTaxId']),
        };
    }

    private async updateClientAnnualRevenue(tenantId: string, clientId: string) {
        const result = await prisma.invoice.aggregate({
            where: {
                tenantId,
                clientId,
                status: { not: 'CANCELLED' as any },
            },
            _sum: { total: true },
        });
        await prisma.client.update({
            where: { id: clientId },
            data: { annualRevenue: result._sum.total || 0 },
        });
    }

    private async applyImportedClientProfile(tenantId: string, clientId: string, profile: ReturnType<InvoicesService['buildClientProfileFromCsv']>) {
        const existing = await prisma.client.findFirst({
            where: { id: clientId, tenantId },
            select: {
                website: true,
                industry: true,
                noOfEmployees: true,
                territory: true,
                streetAddress: true,
                organizationAddress: true,
                city: true,
                province: true,
                postalCode: true,
                country: true,
                gstHstNumber: true,
            },
        });
        if (!existing) return;

        const data = {
            ...(profile.address.address && !existing.streetAddress ? { streetAddress: profile.address.address } : {}),
            ...(profile.address.address && !existing.organizationAddress ? { organizationAddress: profile.address.address } : {}),
            ...(profile.address.city && !existing.city ? { city: profile.address.city } : {}),
            ...(profile.address.province && !existing.province ? { province: profile.address.province } : {}),
            ...(profile.address.postalCode && !existing.postalCode ? { postalCode: profile.address.postalCode } : {}),
            ...(profile.address.country && !existing.country ? { country: profile.address.country } : {}),
            ...(profile.taxId && !existing.gstHstNumber ? { gstHstNumber: profile.taxId } : {}),
            ...(profile.website && !existing.website ? { website: profile.website } : {}),
            ...(profile.industry && !existing.industry ? { industry: profile.industry } : {}),
            ...(profile.noOfEmployees && !existing.noOfEmployees ? { noOfEmployees: profile.noOfEmployees } : {}),
            ...(profile.territory && !existing.territory ? { territory: profile.territory } : {}),
        };
        if (Object.keys(data).length) {
            await prisma.client.update({ where: { id: clientId }, data });
        }
    }

    private extractInvoiceFieldsFromPdf(fileName: string, text: string) {
        const normalized = this.normalizePdfText(text);
        const compactFileName = path.basename(fileName, path.extname(fileName)).trim();
        const invoiceNumber = this.firstMatch(normalized, [
            /\binvoice\s*(?:number|no\.?|#)\s*[:#-]?\s*([A-Z0-9][A-Z0-9._/-]{1,50})/i,
            /\binv(?:oice)?\s*[:#-]\s*([A-Z0-9][A-Z0-9._/-]{1,50})/i,
        ]) || compactFileName || `PDF-${Date.now()}`;

        const issueDate = this.parsePdfDate(this.firstMatch(normalized, [
            /\b(?:invoice\s*date|date\s*issued|issued\s*date|date)\s*[:#-]?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})/i,
        ])) || new Date();
        const dueDate = this.parsePdfDate(this.firstMatch(normalized, [
            /\b(?:due\s*date|payment\s*due)\s*[:#-]?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})/i,
        ])) || new Date(issueDate.getTime() + 30 * 86400000);

        const total = this.parsePdfMoney(this.firstMatch(normalized, [
            /\b(?:amount\s*due|balance\s*due|total\s*due|grand\s*total|invoice\s*total|total)\s*[:#-]?\s*(?:CAD|USD|C\$|\$)?\s*([0-9][0-9,]*(?:\.\d{2})?)/i,
        ]));
        const subtotal = this.parsePdfMoney(this.firstMatch(normalized, [
            /\bsubtotal\s*[:#-]?\s*(?:CAD|USD|C\$|\$)?\s*([0-9][0-9,]*(?:\.\d{2})?)/i,
        ]));
        const taxAmount = this.parsePdfMoney(this.firstMatch(normalized, [
            /\b(?:tax|hst|gst|pst)\s*[:#-]?\s*(?:CAD|USD|C\$|\$)?\s*([0-9][0-9,]*(?:\.\d{2})?)/i,
        ]));
        const taxRate = this.parsePdfMoney(this.firstMatch(normalized, [
            /\b(?:tax|hst|gst|pst)\s*\(?\s*([0-9]+(?:\.\d+)?)\s*%\s*\)?/i,
        ]));
        const currency = /\bUSD\b|US\$/i.test(normalized) ? 'USD' : 'CAD';
        const clientEmail = this.firstMatch(normalized, [
            /\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i,
        ]);
        const clientPhone = this.firstMatch(normalized, [
            /\b(?:phone|tel|mobile)?\s*[:#-]?\s*(\+?\d[\d\s().-]{7,}\d)\b/i,
        ]);
        const companyName = this.extractCompanyNameFromPdf(normalized);
        const clientAddress = this.extractClientAddressFromPdf(normalized);
        const website = this.extractWebsiteFromPdf(normalized);

        const amount = total || subtotal || 0;
        const lineItems = this.extractLineItemsFromPdfText(normalized, amount || null);
        const itemSummary = lineItems.map((item) => item.description).join(' ');
        return {
            invoiceNumber: invoiceNumber.replace(/[^\w./-]/g, '-').slice(0, 50),
            issueDate,
            dueDate,
            currency,
            clientEmail,
            clientPhone,
            clientAddress: clientAddress.address,
            clientCity: clientAddress.city,
            clientProvince: clientAddress.province,
            clientPostalCode: clientAddress.postalCode,
            clientCountry: clientAddress.country,
            website: website || '',
            industry: this.inferIndustryFromText(companyName, website, itemSummary, normalized.slice(0, 1000)),
            noOfEmployees: '',
            territory: this.territoryFromAddress({
                address: clientAddress.address || '',
                city: clientAddress.city || '',
                province: clientAddress.province || '',
                postalCode: clientAddress.postalCode || '',
                country: clientAddress.country || '',
            }),
            companyName,
            subtotal,
            taxAmount,
            taxRate,
            total: amount,
            lineItems,
            confidence: {
                invoiceNumber: Boolean(invoiceNumber),
                dates: Boolean(issueDate && dueDate),
                total: amount > 0,
                client: Boolean(companyName),
            },
            rawTextPreview: normalized.slice(0, 2000),
        };
    }

    private async parsePdfText(file: Express.Multer.File) {
        const buffer = await fs.readFile(file.path);
        const pdfParseModule = await import('pdf-parse');
        const pdfParse = (pdfParseModule as any).default || pdfParseModule;
        const result = await pdfParse(buffer);
        return this.normalizePdfText(result?.text || '');
    }

    private cleanAiString(value: unknown, max = 255) {
        if (typeof value !== 'string') return null;
        const trimmed = value.trim();
        return trimmed ? trimmed.slice(0, max) : null;
    }

    private async extractInvoiceFieldsWithAi(file: Express.Multer.File, localText: string) {
        if (!config.ai.openaiApiKey) return null;
        if (file.size > 50 * 1024 * 1024) return null;

        try {
            const OpenAI = (await import('openai')).default;
            const client = new OpenAI({ apiKey: config.ai.openaiApiKey });
            const buffer = await fs.readFile(file.path);
            const response = await (client.responses as any).create({
                model: config.ai.openaiModel || 'gpt-4o-mini',
                input: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'input_file',
                                filename: file.originalname || 'invoice.pdf',
                                file_data: `data:application/pdf;base64,${buffer.toString('base64')}`,
                            },
                            {
                                type: 'input_text',
                                text: [
                                    'Extract invoice data from this PDF for a Sales CRM import.',
                                    'Return JSON only, no markdown.',
                                    'Schema:',
                                    '{',
                                    '  "invoiceNumber": string|null,',
                                    '  "issueDate": "YYYY-MM-DD"|null,',
                                    '  "dueDate": "YYYY-MM-DD"|null,',
                                    '  "currency": "CAD"|"USD"|null,',
                                    '  "companyName": string|null,',
                                    '  "clientEmail": string|null,',
                                    '  "clientPhone": string|null,',
                                    '  "clientAddress": string|null,',
                                    '  "clientCity": string|null,',
                                    '  "clientProvince": string|null,',
                                    '  "clientPostalCode": string|null,',
                                    '  "clientCountry": string|null,',
                                    '  "website": string|null,',
                                    '  "industry": string|null,',
                                    '  "noOfEmployees": string|null,',
                                    '  "territory": string|null,',
                                    '  "subtotal": number|null,',
                                    '  "taxRate": number|null,',
                                    '  "taxAmount": number|null,',
                                    '  "total": number|null,',
                                    '  "lineItems": [{"description": string, "quantity": number, "unitPrice": number, "amount": number}],',
                                    '  "confidence": number',
                                    '}',
                                    'Rules: use the customer/bill-to company as companyName, not the sender. Use amount due/grand total/invoice total as total. If exact line items are unclear, return one line item using the total. Extract or strongly infer website, industry, employee range, and territory for the customer organization when possible.',
                                    localText ? `Local extracted text preview:\n${localText.slice(0, 4000)}` : '',
                                ].join('\n'),
                            },
                        ],
                    },
                ],
            });

            const output = String(response.output_text || '').trim();
            const jsonText = output.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
            const parsed = JSON.parse(jsonText);
            const issueDate = this.parsePdfDate(this.cleanAiString(parsed.issueDate, 40));
            const dueDate = this.parsePdfDate(this.cleanAiString(parsed.dueDate, 40));
            const total = this.parsePdfMoney(parsed.total == null ? null : String(parsed.total));
            const subtotal = this.parsePdfMoney(parsed.subtotal == null ? null : String(parsed.subtotal));
            const taxAmount = this.parsePdfMoney(parsed.taxAmount == null ? null : String(parsed.taxAmount));
            const taxRate = this.parsePdfMoney(parsed.taxRate == null ? null : String(parsed.taxRate));
            const lineItems = Array.isArray(parsed.lineItems)
                ? parsed.lineItems
                    .map((item: any) => {
                        const amount = this.parsePdfMoney(item?.amount == null ? null : String(item.amount));
                        const quantity = Number(item?.quantity || 1);
                        const unitPrice = this.parsePdfMoney(item?.unitPrice == null ? null : String(item.unitPrice));
                        const description = this.cleanAiString(item?.description, 255);
                        return {
                            description: this.isImportedPlaceholderDescription(description) ? '' : description,
                            quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 1,
                            unitPrice: unitPrice ?? amount ?? total ?? 0,
                            amount: amount ?? ((Number.isFinite(quantity) && quantity > 0 ? quantity : 1) * (unitPrice ?? total ?? 0)),
                        };
                    })
                    .filter((item: any) => item.amount > 0 || item.unitPrice > 0)
                : [];

            return {
                invoiceNumber: this.cleanAiString(parsed.invoiceNumber, 50),
                issueDate,
                dueDate,
                currency: this.cleanAiString(parsed.currency, 3)?.toUpperCase(),
                clientEmail: this.cleanAiString(parsed.clientEmail, 255),
                clientPhone: this.cleanAiString(parsed.clientPhone, 40),
                clientAddress: this.cleanAiString(parsed.clientAddress, 255),
                clientCity: this.cleanAiString(parsed.clientCity, 100),
                clientProvince: this.cleanAiString(parsed.clientProvince, 100),
                clientPostalCode: this.cleanAiString(parsed.clientPostalCode, 20),
                clientCountry: this.cleanAiString(parsed.clientCountry, 100),
                website: this.normalizeWebsite(parsed.website),
                industry: this.cleanAiString(parsed.industry, 100),
                noOfEmployees: this.cleanAiString(parsed.noOfEmployees, 50),
                territory: this.cleanAiString(parsed.territory, 100),
                companyName: this.cleanAiString(parsed.companyName, 180),
                subtotal,
                taxAmount,
                taxRate,
                total,
                lineItems,
                confidence: Number(parsed.confidence || 0),
            };
        } catch (error) {
            logger.warn('[Invoices] AI PDF invoice extraction failed', {
                fileName: file.originalname,
                error: (error as Error)?.message || String(error),
            });
            return null;
        }
    }

    private mergeAiInvoiceFields(
        current: ReturnType<InvoicesService['extractInvoiceFieldsFromPdf']>,
        ai: Awaited<ReturnType<InvoicesService['extractInvoiceFieldsWithAi']>>,
        fileName: string,
    ) {
        if (!ai) return current;
        const fallback = this.fallbackInvoiceFieldsFromPdfFile(fileName, 'AI extraction fallback');
        const issueDate = ai.issueDate || current.issueDate || fallback.issueDate;
        const dueDate = ai.dueDate || current.dueDate || new Date(issueDate.getTime() + 30 * 86400000);
        const total = ai.total || current.total || 0;
        const invoiceNumber = (ai.invoiceNumber || current.invoiceNumber || fallback.invoiceNumber)
            .replace(/[^\w./-]/g, '-')
            .slice(0, 50);
        const currentLineItems = Array.isArray((current as any).lineItems) ? (current as any).lineItems : [];
        const aiLineItems = Array.isArray(ai.lineItems) ? ai.lineItems : [];
        const usableAiLineItems = aiLineItems.filter((item) => !this.isImportedPlaceholderDescription(item.description));
        const lineItems = usableAiLineItems.length
            ? usableAiLineItems
            : currentLineItems.length
                ? currentLineItems
                : aiLineItems.length
                    ? aiLineItems.map((item, index) => ({
                        ...item,
                        description: item.description || `Invoice line ${index + 1} - description needs review`,
                    }))
                    : undefined;

        return {
            ...current,
            invoiceNumber,
            issueDate,
            dueDate,
            currency: ai.currency || current.currency || 'CAD',
            clientEmail: ai.clientEmail || current.clientEmail,
            clientPhone: ai.clientPhone || current.clientPhone,
            clientAddress: ai.clientAddress || (current as any).clientAddress,
            clientCity: ai.clientCity || (current as any).clientCity,
            clientProvince: ai.clientProvince || (current as any).clientProvince,
            clientPostalCode: ai.clientPostalCode || (current as any).clientPostalCode,
            clientCountry: ai.clientCountry || (current as any).clientCountry,
            website: ai.website || (current as any).website,
            industry: ai.industry || (current as any).industry,
            noOfEmployees: ai.noOfEmployees || (current as any).noOfEmployees,
            territory: ai.territory || (current as any).territory,
            companyName: ai.companyName || current.companyName || fallback.companyName,
            subtotal: ai.subtotal ?? current.subtotal,
            taxAmount: ai.taxAmount ?? current.taxAmount,
            taxRate: ai.taxRate ?? current.taxRate,
            total,
            aiExtracted: true,
            aiConfidence: ai.confidence,
            lineItems,
            confidence: {
                invoiceNumber: Boolean(invoiceNumber),
                dates: Boolean(issueDate && dueDate),
                total: total > 0,
                client: Boolean(ai.companyName || current.companyName),
            },
        };
    }

    private fallbackInvoiceFieldsFromPdfFile(fileName: string, reason: string) {
        const compactFileName = path.basename(fileName, path.extname(fileName)).trim();
        const invoiceNumber = (compactFileName || `PDF-${Date.now()}`).replace(/[^\w./-]/g, '-').slice(0, 50);
        const issueDate = new Date();
        return {
            invoiceNumber,
            issueDate,
            dueDate: new Date(issueDate.getTime() + 30 * 86400000),
            currency: 'CAD',
            clientEmail: null,
            clientPhone: null,
            clientAddress: null,
            clientCity: null,
            clientProvince: null,
            clientPostalCode: null,
            clientCountry: null,
            website: '',
            industry: '',
            noOfEmployees: '',
            territory: '',
            companyName: 'Imported Invoice Customer',
            subtotal: null,
            taxAmount: null,
            taxRate: null,
            total: 0,
            lineItems: [],
            confidence: {
                invoiceNumber: Boolean(invoiceNumber),
                dates: false,
                total: false,
                client: false,
            },
            rawTextPreview: '',
            reviewRequired: true,
            reviewReason: reason,
        };
    }

    private async findOrCreatePdfImportClient(
        tenantId: string,
        fields: ReturnType<InvoicesService['extractInvoiceFieldsFromPdf']>,
    ) {
        const email = fields.clientEmail || `invoice-import-${crypto.randomUUID()}@import.local`;
        const profile = {
            address: {
                address: (fields as any).clientAddress || '',
                city: (fields as any).clientCity || '',
                province: (fields as any).clientProvince || '',
                postalCode: (fields as any).clientPostalCode || '',
                country: (fields as any).clientCountry || '',
            },
            website: this.normalizeWebsite((fields as any).website),
            industry: (fields as any).industry || this.inferIndustryFromText(fields.companyName, (fields as any).website, (fields as any).rawTextPreview),
            noOfEmployees: (fields as any).noOfEmployees || '',
            territory: (fields as any).territory || this.territoryFromAddress({
                address: (fields as any).clientAddress || '',
                city: (fields as any).clientCity || '',
                province: (fields as any).clientProvince || '',
                postalCode: (fields as any).clientPostalCode || '',
                country: (fields as any).clientCountry || '',
            }),
            taxId: '',
        };
        const clientUpdateData = {
            ...(profile.address.address ? { streetAddress: profile.address.address, organizationAddress: profile.address.address } : {}),
            ...(profile.address.city ? { city: profile.address.city } : {}),
            ...(profile.address.province ? { province: profile.address.province } : {}),
            ...(profile.address.postalCode ? { postalCode: profile.address.postalCode } : {}),
            ...(profile.address.country ? { country: profile.address.country } : {}),
            ...(profile.website ? { website: profile.website } : {}),
            ...(profile.industry ? { industry: profile.industry } : {}),
            ...(profile.noOfEmployees ? { noOfEmployees: profile.noOfEmployees } : {}),
            ...(profile.territory ? { territory: profile.territory } : {}),
        };
        const existing = await prisma.client.findFirst({
            where: { tenantId, primaryEmail: email },
            select: { id: true },
        });
        if (existing) {
            await this.applyImportedClientProfile(tenantId, existing.id, profile);
            return existing.id;
        }

        const created = await prisma.client.create({
            data: {
                tenantId,
                clientName: fields.companyName || 'Imported Invoice Customer',
                companyName: fields.companyName || 'Imported Invoice Customer',
                primaryEmail: email,
                primaryPhone: fields.clientPhone || 'N/A',
                currency: fields.currency,
                leadSource: 'Invoice PDF Import',
                internalNotes: fields.clientEmail
                    ? 'Created from imported invoice PDF.'
                    : 'Created from imported invoice PDF. Email was not detected; replace placeholder import.local email after review.',
                ...clientUpdateData,
            },
            select: { id: true },
        });
        return created.id;
    }

    private async storeImportedInvoicePdf(
        tenantId: string,
        file: Express.Multer.File,
        actorUserId: string | undefined,
        categoryId: string | undefined,
        invoice: { id: string; clientId?: string | null; projectId?: string | null; quoteId?: string | null } | null,
        metadata: Record<string, unknown>,
    ) {
        const saved = await filesService.upload(tenantId, file, {
            uploadedById: actorUserId || null,
            clientId: invoice?.clientId || undefined,
            projectId: invoice?.projectId || undefined,
            quoteId: invoice?.quoteId || undefined,
        });
        return documentsService.update(saved.id, tenantId, {
            categoryId,
            documentType: invoice ? 'imported_invoice_source_pdf' : 'imported_invoice_pdf_needs_review',
            linkedEntityType: invoice ? 'Invoice' : null,
            linkedEntityId: invoice?.id || null,
            description: invoice
                ? 'Original imported invoice PDF used to create CRM invoice'
                : 'Imported invoice PDF could not be converted automatically and needs review.',
            metadata,
        });
    }

    async importPdfs(tenantId: string, files: Express.Multer.File[], actorUserId?: string) {
        if (!files.length) throw new BadRequestError('At least one PDF file is required', ErrorCodes.VALIDATION_FAILED);
        const categories = await documentsService.categories(tenantId);
        const invoicesCategory = categories.find((category: any) => String(category.name).toLowerCase() === 'invoices');
        const imported: any[] = [];
        const reviewNeeded: any[] = [];
        const skipped: Array<{ fileName: string; reason: string }> = [];

        for (const file of files) {
            const extension = path.extname(file.originalname || '').toLowerCase();
            const isPdf = extension === '.pdf' || file.mimetype === 'application/pdf';
            if (!isPdf) {
                await fs.unlink(file.path).catch(() => undefined);
                skipped.push({ fileName: file.originalname, reason: 'Only PDF files are supported' });
                continue;
            }

            try {
                let text = '';
                let parseError: string | null = null;
                try {
                    text = await this.parsePdfText(file);
                } catch (error) {
                    parseError = (error as Error)?.message || 'PDF text extraction failed';
                }

                const reviewReasons: string[] = [];
                if (parseError) reviewReasons.push(parseError);
                if (!parseError && text.length < 40) reviewReasons.push('No readable text was found. This PDF may be scanned and needs OCR.');

                const extracted = text.length >= 40
                    ? this.extractInvoiceFieldsFromPdf(file.originalname, text)
                    : this.fallbackInvoiceFieldsFromPdfFile(file.originalname, reviewReasons[0] || 'PDF needs review');
                if (!extracted.total || extracted.total <= 0) reviewReasons.push('Could not detect invoice total.');
                if (!(extracted as any).confidence?.dates) reviewReasons.push('Could not confidently detect invoice date.');

                const shouldUseAi = Boolean(
                    config.ai.openaiApiKey
                    && (
                        !extracted.total
                        || extracted.total <= 0
                        || !extracted.clientEmail
                        || !(extracted as any).clientAddress
                        || !(extracted as any).website
                        || !(extracted as any).industry
                        || !(extracted as any).confidence?.dates
                        || extracted.companyName === 'Imported Invoice Customer'
                    ),
                );
                const aiFields = shouldUseAi ? await this.extractInvoiceFieldsWithAi(file, text) : null;
                const finalExtracted = this.mergeAiInvoiceFields(extracted, aiFields, file.originalname);
                if (aiFields?.total && aiFields.total > 0) {
                    const index = reviewReasons.indexOf('Could not detect invoice total.');
                    if (index >= 0) reviewReasons.splice(index, 1);
                }
                if (aiFields?.issueDate) {
                    const index = reviewReasons.indexOf('Could not confidently detect invoice date.');
                    if (index >= 0) reviewReasons.splice(index, 1);
                }
                if (aiFields) {
                    const index = reviewReasons.findIndex((reason) => reason.includes('No readable text was found') || reason.includes('PDF text extraction failed'));
                    if (index >= 0 && finalExtracted.total > 0) reviewReasons.splice(index, 1);
                }

                let invoice = await prisma.invoice.findFirst({
                    where: { tenantId, invoiceNumber: finalExtracted.invoiceNumber },
                    select: { id: true, clientId: true, projectId: true, quoteId: true },
                });
                let createdInvoice: any = null;
                if (!invoice) {
                    const clientId = await this.findOrCreatePdfImportClient(tenantId, finalExtracted);
                    const lineItems = Array.isArray((finalExtracted as any).lineItems) && (finalExtracted as any).lineItems.length
                        ? (finalExtracted as any).lineItems
                        : [{
                            description: reviewReasons.length ? 'Imported invoice total - review required' : 'Imported invoice total',
                            quantity: 1,
                            unitPrice: finalExtracted.total || 0,
                            amount: finalExtracted.total || 0,
                        }];
                    createdInvoice = await this.create(tenantId, {
                        invoiceNumber: finalExtracted.invoiceNumber,
                        issueDate: finalExtracted.issueDate.toISOString(),
                        invoiceDate: finalExtracted.issueDate.toISOString(),
                        dueDate: finalExtracted.dueDate.toISOString(),
                        currency: finalExtracted.currency as any,
                        clientId,
                        taxRate: finalExtracted.taxRate || undefined,
                        notes: reviewReasons.length
                            ? `Created from imported invoice PDF. Review required: ${reviewReasons.join(' ')}`
                            : (finalExtracted as any).aiExtracted
                                ? 'Created by AI extraction from an imported invoice PDF. Review before sending.'
                                : 'Created by parsing an imported invoice PDF. Review extracted fields before sending.',
                        terms: null,
                        items: lineItems,
                    } as CreateInvoiceDto);
                    invoice = {
                        id: createdInvoice.id,
                        clientId,
                        projectId: null,
                        quoteId: null,
                    };
                    await this.updateClientAnnualRevenue(tenantId, clientId);
                } else if (invoice.clientId) {
                    await this.updateClientAnnualRevenue(tenantId, invoice.clientId);
                }

                const sourceDocument = await this.storeImportedInvoicePdf(tenantId, file, actorUserId, invoicesCategory?.id, invoice, {
                    importSource: 'bulk_invoice_pdf',
                    originalFileName: file.originalname,
                    status: reviewReasons.length
                        ? 'converted_needs_review'
                        : createdInvoice ? 'converted' : 'matched_existing_invoice',
                    reviewRequired: reviewReasons.length > 0,
                    reviewReasons,
                    extracted: finalExtracted,
                });
                const generatedDocument = await this.saveInvoicePdfToDocuments(tenantId, invoice.id, actorUserId);
                imported.push({
                    fileName: file.originalname,
                    invoice: createdInvoice || await this.getById(invoice.id, tenantId),
                    sourceDocument,
                    generatedDocument,
                    linkedInvoiceId: invoice.id,
                    metadata: {
                        convertedToCrmTemplate: true,
                        reviewRequired: reviewReasons.length > 0,
                        reviewReasons,
                        extracted: finalExtracted,
                    },
                });
                if (reviewReasons.length) {
                    reviewNeeded.push({
                        fileName: file.originalname,
                        linkedInvoiceId: invoice.id,
                        reason: reviewReasons.join(' '),
                    });
                }
            } catch (error) {
                await fs.unlink(file.path).catch(() => undefined);
                skipped.push({ fileName: file.originalname, reason: (error as Error)?.message || 'PDF import failed' });
            }
        }

        activityLogger.log({
            tenantId,
            entityType: 'Invoice',
            entityId: tenantId,
            action: 'CREATE',
            module: 'documents',
            description: `Converted ${imported.length} invoice PDFs`,
            userId: actorUserId,
            metadata: { imported: imported.length, reviewNeeded: reviewNeeded.length, skipped: skipped.length },
        });

        return {
            importedCount: imported.length,
            convertedCount: imported.length,
            reviewNeededCount: reviewNeeded.length,
            skippedCount: skipped.length,
            imported,
            reviewNeeded,
            skipped,
            note: 'Every valid PDF is converted into a visible CRM invoice draft and regenerated with the CRM invoice template. Low-confidence or scanned PDFs are marked for review.',
        };
    }

    async getCreationDefaults(tenantId: string) {
        const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId },
            include: { tenantSettings: true },
        });
        if (!tenant) throw new NotFoundError('Tenant not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const financePreferences = ((tenant.settings as Record<string, any> | null)?.financePreferences || {}) as Record<string, unknown>;
        const configuredDays = Number(financePreferences.paymentTermsDays);
        const paymentTermsDays = financePreferences.paymentTermsDays !== undefined
            && Number.isInteger(configuredDays) && configuredDays >= 0 && configuredDays <= 365
            ? configuredDays : 14;
        const invoicePrefix = tenant.tenantSettings?.invoicePrefix || 'INV-';
        return {
            invoicePrefix,
            nextInvoiceNumber: await this.nextFreeInvoiceNumber(tenantId, invoicePrefix),
            paymentTermsDays,
            terms: tenant.tenantSettings?.invoiceTerms || null,
            currency: tenant.tenantSettings?.currency || 'CAD',
        };
    }

    /**
     * Suggests the next unused invoice number (`<prefix>00001` style, as recurring invoices use) so a
     * new invoice form does not start from a random, possibly duplicate number. Returns null when no
     * free number is found quickly; the client then keeps its own fallback.
     */
    private async nextFreeInvoiceNumber(tenantId: string, prefix: string): Promise<string | null> {
        const count = await prisma.invoice.count({ where: { tenantId } });
        for (let next = count + 1; next <= count + 50; next += 1) {
            const candidate = `${prefix}${String(next).padStart(5, '0')}`;
            const taken = await prisma.invoice.findFirst({ where: { tenantId, invoiceNumber: candidate }, select: { id: true } });
            if (!taken) return candidate;
        }
        return null;
    }

    async getMany(tenantId: string, query: InvoiceQueryDto) {
        const { data, total } = await invoicesRepository.findMany(tenantId, query);
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(toInvoiceResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async update(id: string, tenantId: string, data: UpdateInvoiceDto) {
        const existing = await invoicesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (data.status && ['PAID', 'PARTIALLY_PAID', 'REFUNDED'].includes(data.status)) {
            throw new BadRequestError('Payment status is managed through invoice payments', ErrorCodes.INVALID_INPUT);
        }
        if (data.status === 'DRAFT' && (existing.status !== 'DRAFT' || existing.sentAt || existing.viewedAt)) {
            throw new BadRequestError('Issued invoices cannot return to draft', ErrorCodes.INVALID_INPUT);
        }
        const normalizedData = await this.normalizeAndValidateInvoiceLinks(tenantId, data as any, existing as any);
        const invoice = await invoicesRepository.update(id, tenantId, normalizedData as any);
        const dto = toInvoiceResponseDto(invoice);

        if (data.sendReminder !== undefined && data.sendReminder !== ((existing as any).sendReminder ?? true)) {
            await this.syncReminderSchedule(tenantId, id, data.sendReminder);
        }

        eventBus.emit('invoice.updated', {
            tenantId,
            invoiceId: dto.id,
            invoiceNumber: (invoice as any).invoiceNumber || '',
            clientId: (invoice as any).clientId,
            updatedFields: Object.keys(data),
        });

        activityLogger.log({
            tenantId, entityType: 'Invoice', entityId: dto.id,
            action: 'UPDATE', module: 'invoices',
            description: `Updated invoice "${(invoice as any).invoiceNumber || dto.id}"`,
            metadata: { updatedFields: Object.keys(data) },
        });

        return dto;
    }

    /**
     * Applies a changed "Payment reminders" switch to reminders that are already scheduled:
     * off cancels them, on schedules them again (the scheduler skips invoices that are not issued and unpaid).
     * Loaded lazily because the sales automation module imports this service.
     */
    private async syncReminderSchedule(tenantId: string, invoiceId: string, sendReminder: boolean) {
        try {
            const { salesAutomationService } = await import('../automation/sales-automation.service');
            if (sendReminder) {
                await salesAutomationService.scheduleInvoiceReminders(tenantId, invoiceId, 'invoice.reminders.enabled');
            } else {
                await salesAutomationService.cancelEntityReminders(tenantId, 'Invoice', invoiceId);
            }
        } catch (error) {
            logger.warn('[Invoices] Could not update scheduled payment reminders', {
                tenantId, invoiceId, sendReminder, error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    async delete(id: string, tenantId: string) {
        const existing = await invoicesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (existing.status !== 'DRAFT' || existing.sentAt || existing.viewedAt || existing.paidAt || existing.payments.length > 0) {
            throw new BadRequestError('Only draft invoices without payments can be deleted', ErrorCodes.INVALID_INPUT);
        }

        await invoicesRepository.delete(id, tenantId);

        activityLogger.log({
            tenantId, entityType: 'Invoice', entityId: id,
            action: 'DELETE', module: 'invoices',
            description: `Deleted invoice "${(existing as any).invoiceNumber || id}"`,
        });
    }

    async sendInvoice(id: string, tenantId: string, recipientEmail?: string, personalMessage?: string, actorUserId?: string) {
        const existing = await invoicesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (existing.payments.length > 0 || Number(existing.amountPaid || 0) > 0 || ['PAID', 'PARTIALLY_PAID', 'CANCELLED', 'REFUNDED'].includes(existing.status)) {
            throw new BadRequestError('Invoices with payments or a closed status cannot be sent', ErrorCodes.INVALID_INPUT);
        }
        const invoiceForSend = await prisma.invoice.findFirst({
            where: { id, tenantId },
            select: {
                id: true,
                tenantId: true,
                invoiceNumber: true,
                issueDate: true,
                dueDate: true,
                currency: true,
                total: true,
                amountDue: true,
                notes: true,
                terms: true,
                clientId: true,
                client: {
                    select: {
                        id: true,
                        clientName: true,
                        companyName: true,
                        primaryEmail: true,
                        primaryPhone: true,
                    },
                },
                items: {
                    select: {
                        description: true,
                        quantity: true,
                        unitPrice: true,
                        amount: true,
                    },
                    orderBy: { sortOrder: 'asc' },
                },
                project: {
                    select: {
                        id: true,
                        name: true,
                        projectNumber: true,
                    },
                },
                quote: {
                    select: {
                        id: true,
                        quoteNumber: true,
                    },
                },
                contract: { select: { id: true, contractNumber: true, title: true } },
                contact: { select: { id: true, contactName: true, email: true } },
            },
        });
        if (!invoiceForSend) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const targetEmail = String(recipientEmail || invoiceForSend.contact?.email || invoiceForSend.client?.primaryEmail || '').trim();
        if (!targetEmail) {
            throw new BadRequestError('A recipient email is required before sending the invoice', ErrorCodes.INVALID_INPUT);
        }
        const sanitizedPersonalMessage = String(personalMessage || '').trim().slice(0, 5000);

        const company = await this.getCompanyProfile(tenantId);
        const recipientName = invoiceForSend.client?.clientName
            || invoiceForSend.client?.companyName
            || 'Customer';
        const sender = await this.resolveInvoiceSender(tenantId, actorUserId);
        const { buffer, fileName } = await this.generatePdf(id, tenantId);
        const logoAttachment = await this.loadLogoEmailAttachment(company.logoUrl);
        const emailAttachments: InvoiceEmailAttachment[] = [
            {
                filename: fileName,
                content: buffer,
                contentType: 'application/pdf',
            },
        ];
        if (logoAttachment) {
            emailAttachments.push(logoAttachment);
        }
        const emailContent = this.buildInvoiceEmailContent({
            invoice: invoiceForSend,
            company,
            recipientName,
            supportingAttachmentCount: 0,
            logoCid: logoAttachment?.cid || null,
            personalMessage: sanitizedPersonalMessage,
        });
        const delivery = await sender.send({
            to: targetEmail,
            subject: `Invoice ${invoiceForSend.invoiceNumber} from ${company.companyName}`,
            html: emailContent.html,
            text: emailContent.text,
            relatedEntityId: id,
            attachments: emailAttachments,
        });
        if (!delivery.sent) {
            const errorMessage = delivery.error || 'Check the configured SMTP credentials and try again.';
            if (this.isAuthenticationError(errorMessage)) {
                throw new BadRequestError(
                    `Invoice email delivery failed because the configured SMTP credentials were rejected. ${errorMessage}`,
                    ErrorCodes.INVALID_INPUT,
                );
            }

            throw new ServiceUnavailableError(`Invoice email delivery failed. ${errorMessage}`);
        }

        const invoice = await invoicesRepository.update(id, tenantId, { status: 'SENT', sentAt: new Date() } as any, async (tx, updated, previous) => {
            if (previous.status === 'SENT') return;
            await domainEventOutbox.enqueue(tx, 'invoice.sent', {
                tenantId,
                invoiceId: id,
                invoiceNumber: updated.invoiceNumber || '',
                clientId: updated.clientId || undefined,
                contactId: updated.contactId || undefined,
                projectId: updated.projectId || undefined,
                proposalId: updated.quoteId || undefined,
                contractId: updated.contractId || undefined,
                recipientEmail: targetEmail,
            }, {
                entityType: 'Invoice', entityId: id, dedupeKey: `invoice.sent:${id}`,
            });
        });
        const dto = toInvoiceResponseDto(invoice);

        activityLogger.log({
            tenantId, entityType: 'Invoice', entityId: id,
            action: 'STATUS_CHANGE', module: 'invoices',
            description: `Invoice "${(existing as any).invoiceNumber || id}" emailed to ${targetEmail}`,
            userId: actorUserId,
            metadata: {
                newStatus: 'SENT',
                recipientEmail: targetEmail,
                senderEmail: sender.senderEmail,
                attachmentCount: emailAttachments.length,
            },
        });

        return dto;
    }

    async recordPayment(id: string, tenantId: string, data: RecordInvoicePaymentDto, actorUserId?: string, idempotencyKey?: string) {
        const existing = await invoicesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (existing.status === 'CANCELLED') {
            throw new BadRequestError('Cancelled invoices cannot accept payments', ErrorCodes.INVALID_INPUT);
        }

        const amount = ledgerMoney(data.amount, true);

        const supportsTransactionalBookkeeping = typeof (bookkeepingService as any).setupIfEmpty === 'function';
        if (supportsTransactionalBookkeeping) await bookkeepingService.setupIfEmpty(tenantId);
        const invoice = await invoicesRepository.recordPayment(
            id,
            tenantId,
            data,
            async (client, payment, updatedInvoice, previousInvoice) => {
                await this.adjustClientRevenue(client, tenantId, previousInvoice.clientId, amount);
                if (supportsTransactionalBookkeeping) {
                    await bookkeepingService.syncInvoicePayment(tenantId, payment.id, client);
                }
                const eventBase = {
                    tenantId,
                    invoiceId: id,
                    invoiceNumber: previousInvoice.invoiceNumber || '',
                    clientId: previousInvoice.clientId || undefined,
                    contactId: previousInvoice.contactId || undefined,
                    projectId: previousInvoice.projectId || undefined,
                    proposalId: previousInvoice.quoteId || undefined,
                    contractId: previousInvoice.contractId || undefined,
                };
                if (previousInvoice.status !== updatedInvoice.status) {
                    await domainEventOutbox.enqueue(client, 'invoice.statusChanged', {
                        ...eventBase,
                        oldStatus: previousInvoice.status || 'DRAFT',
                        newStatus: updatedInvoice.status,
                        ownerUserId: actorUserId,
                    }, {
                        entityType: 'Invoice', entityId: id,
                        dedupeKey: `invoice.statusChanged:payment:${payment.id}`,
                    });
                }
                await domainEventOutbox.enqueue(client, 'payment.received', {
                    ...eventBase,
                    paymentId: payment.id,
                    amount: amount.toNumber(),
                    status: updatedInvoice.status,
                    paidByUserId: actorUserId,
                }, {
                    entityType: 'InvoicePayment', entityId: payment.id,
                    dedupeKey: `payment.received:${payment.id}`,
                });
            },
            idempotencyKey,
        );
        const dto = toInvoiceResponseDto(invoice);
        if ((invoice as any).paymentWasCreated === false) return dto;
        const latestPayment = (invoice as any).recordedPayment
            || (Array.isArray((invoice as any).payments) ? (invoice as any).payments[0] : null);
        const clientId = (existing as any).clientId || (existing as any).client?.id;
        const newStatus = String((invoice as any).status || 'PARTIALLY_PAID');

        if (latestPayment?.id && !supportsTransactionalBookkeeping) {
            try {
                await bookkeepingService.syncInvoicePayment(tenantId, latestPayment.id);
            } catch (error) {
                this.logBookkeepingSyncFailure(tenantId, 'InvoicePayment', latestPayment.id, error);
            }
        }

        if (clientId) {
            await clientLifecycleService.progressTo(clientId, tenantId, 'ACTIVE');
            await clientLifecycleService.reinforceEngagement(clientId, tenantId);
        }

        if (newStatus === 'PAID') {
            try {
                const subscription = await prisma.customerSubscription.findFirst({
                    where: { tenantId, invoiceId: id },
                });

                if (subscription) {
                    await prisma.customerSubscription.updateMany({
                        where: { id: subscription.id, tenantId },
                        data: {
                            status: 'ACTIVE',
                            activatedAt: subscription.activatedAt || new Date(),
                        },
                    });

                    activityLogger.log({
                        tenantId,
                        entityType: 'CustomerSubscription',
                        entityId: subscription.id,
                        action: 'STATUS_CHANGE',
                        module: 'payments',
                        description: `Subscription activated after payment for invoice "${(existing as any).invoiceNumber || id}"`,
                        userId: actorUserId,
                        metadata: {
                            invoiceId: id,
                            invoiceNumber: (existing as any).invoiceNumber || '',
                            amount: amount.toNumber(),
                            newStatus: 'ACTIVE',
                        },
                    });
                }
            } catch (err) {
                logger.warn('[InvoicesService] Failed to activate customer subscription after payment', {
                    tenantId,
                    invoiceId: id,
                    err,
                });
            }
        }

        activityLogger.log({
            tenantId,
            entityType: 'Invoice',
            entityId: id,
            action: 'STATUS_CHANGE',
            module: 'invoices',
            description: `Recorded payment of ${amount.toFixed(2)} for invoice "${(existing as any).invoiceNumber || id}"`,
            userId: actorUserId,
            metadata: {
                paymentAmount: amount.toNumber(),
                paymentMethod: data.paymentMethod,
                newStatus,
                clientId,
            },
        });

        const clientEmail = String((existing as any).client?.primaryEmail || '').trim();
        if (clientEmail) {
            try {
                const sender = await this.resolvePrivilegedInvoiceSender(tenantId, actorUserId);
                const clientName = String((existing as any).client?.clientName || 'Customer').trim() || 'Customer';
                const invoiceNumber = String((existing as any).invoiceNumber || id);
                const paidAmount = this.formatCurrency(amount.toNumber(), String((existing as any).currency || 'CAD'));
                const remainingBalanceValue = Number((invoice as any).amountDue || 0);
                const remainingBalance = this.formatCurrency(
                    remainingBalanceValue,
                    String((existing as any).currency || 'CAD'),
                );
                const balanceMessage = remainingBalanceValue > 0
                    ? `Your remaining balance is ${remainingBalance}.`
                    : 'Your invoice is now fully paid.';

                const subject = `Thank you for your payment for invoice ${invoiceNumber}`;
                const html = `
<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0F172A;line-height:1.6;">
  <h2 style="margin:0 0 12px;">Hi ${this.escapeHtml(clientName)},</h2>
  <p style="margin:0 0 12px;">
    Thank you for your payment of <strong>${this.escapeHtml(paidAmount)}</strong> for invoice
    <strong>${this.escapeHtml(invoiceNumber)}</strong>.
  </p>
  <p style="margin:0 0 12px;">${this.escapeHtml(balanceMessage)}</p>
  <p style="margin:0;">We appreciate your business.</p>
</body>
</html>`;
                const text = [
                    `Hi ${clientName},`,
                    '',
                    `Thank you for your payment of ${paidAmount} for invoice ${invoiceNumber}.`,
                    balanceMessage,
                    '',
                    'We appreciate your business.',
                ].join('\n');

                const delivery = await sender.send({
                    to: clientEmail,
                    subject,
                    html,
                    text,
                });

                if (delivery.sent) {
                    await communicationLogService.createSafe({
                        tenantId,
                        leadId: null,
                        type: 'EMAIL',
                        direction: 'OUTBOUND',
                        subject,
                        content: `payment-thank-you:${id}:${amount.toFixed(2)} Thank-you email sent for invoice ${invoiceNumber}.`,
                        to: clientEmail,
                    });
                } else {
                    logger.warn('[InvoicePayment] Thank-you email delivery failed', {
                        invoiceId: id,
                        clientEmail,
                        error: delivery.error,
                    });
                }
            } catch (error) {
                logger.warn('[InvoicePayment] Thank-you email skipped', {
                    invoiceId: id,
                    clientEmail,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }

        return dto;
    }

    async updatePaymentStatus(invoiceId: string, paymentId: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
        const status = String(data.status || '').toUpperCase();
        const normalizedStatus = status === 'VOID' ? 'VOIDED' : status === 'CANCELLED' || status === 'CANCELED' ? 'VOIDED' : status;
        if (!['SUCCESSFUL', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED', 'VOIDED'].includes(normalizedStatus)) {
            throw new BadRequestError('Invalid payment status', ErrorCodes.INVALID_INPUT);
        }
        const supportsTransactions = typeof (prisma as any).$transaction === 'function';
        if (supportsTransactions && typeof (bookkeepingService as any).setupIfEmpty === 'function') {
            await bookkeepingService.setupIfEmpty(tenantId);
        }
        const transition = await this.runPaymentTransaction(async (client) => {
            const payment = await client.invoicePayment.findFirst({
                where: { id: paymentId, invoiceId, tenantId },
                include: { invoice: true },
            });
            if (!payment) throw new NotFoundError('Invoice payment not found', ErrorCodes.RESOURCE_NOT_FOUND);

            const currentStatus = String(payment.status || '').toUpperCase();
            const paymentAmount = ledgerMoney(payment.amount, true);
            const refundAmount = normalizedStatus === 'PARTIALLY_REFUNDED'
                ? ledgerMoney(data.refundAmount)
                : normalizedStatus === 'REFUNDED'
                    ? paymentAmount
                    : new Prisma.Decimal(0);

            if (normalizedStatus === 'PARTIALLY_REFUNDED' && (!refundAmount.greaterThan(0) || !refundAmount.lessThan(paymentAmount))) {
                throw new BadRequestError('Partial refund amount must be greater than zero and less than the payment amount', ErrorCodes.INVALID_INPUT);
            }
            if (data.refundAmount !== undefined && normalizedStatus !== 'PARTIALLY_REFUNDED') {
                throw new BadRequestError('Refund amount is only accepted for partial refunds', ErrorCodes.INVALID_INPUT);
            }
            if (['REFUNDED', 'FAILED', 'VOIDED', 'VOID', 'CANCELLED', 'CANCELED'].includes(currentStatus)
                && normalizedStatus !== (['VOID', 'CANCELLED', 'CANCELED'].includes(currentStatus) ? 'VOIDED' : currentStatus)) {
                throw new BadRequestError('Finalized payments cannot change financial status', ErrorCodes.INVALID_INPUT);
            }
            if (currentStatus === 'PARTIALLY_REFUNDED') {
                if (!['PARTIALLY_REFUNDED', 'REFUNDED'].includes(normalizedStatus)
                    || refundAmount.lessThan(ledgerMoney(payment.refundAmount ?? 0))) {
                    throw new BadRequestError('A refund cannot be reduced or restored after posting', ErrorCodes.INVALID_INPUT);
                }
            }

            const notes = data.notes ?? payment.notes;
            const financialChanged = currentStatus !== normalizedStatus
                || !ledgerMoney(payment.refundAmount ?? 0).equals(refundAmount);
            const notesChanged = notes !== payment.notes;
            if (!financialChanged && !notesChanged) {
                return { payment, refundAmount, financialChanged, changed: false };
            }

            const now = new Date();
            const updatedPayment = await client.invoicePayment.update({
                where: { id: payment.id },
                data: {
                    status: normalizedStatus,
                    refundAmount: refundAmount.toFixed(2),
                    refundedAt: ['REFUNDED', 'PARTIALLY_REFUNDED'].includes(normalizedStatus)
                        ? (payment.refundedAt || now)
                        : null,
                    voidedAt: normalizedStatus === 'VOIDED' ? (payment.voidedAt || now) : null,
                    notes,
                } as any,
                include: { invoice: true },
            });

            if (financialChanged) {
                const revenueDelta = this.paymentContribution(updatedPayment as any)
                    .minus(this.paymentContribution(payment as any));
                await this.adjustClientRevenue(client, tenantId, payment.clientId, revenueDelta);
                const updatedInvoice = await this.recalculateInvoicePaymentTotals(invoiceId, tenantId, client);
                await this.applyPaymentBookkeepingLifecycle(
                    tenantId,
                    updatedPayment as any,
                    actorUserId,
                    supportsTransactions ? client : undefined,
                );
                if ((payment.invoice as any)?.status !== updatedInvoice.status) {
                    await domainEventOutbox.enqueue(client, 'invoice.statusChanged', {
                        tenantId,
                        invoiceId,
                        invoiceNumber: (payment.invoice as any)?.invoiceNumber || '',
                        clientId: payment.clientId,
                        contactId: (payment.invoice as any)?.contactId || undefined,
                        projectId: (payment.invoice as any)?.projectId || undefined,
                        proposalId: (payment.invoice as any)?.quoteId || undefined,
                        contractId: (payment.invoice as any)?.contractId || undefined,
                        oldStatus: (payment.invoice as any)?.status || 'DRAFT',
                        newStatus: updatedInvoice.status,
                        ownerUserId: actorUserId,
                    }, {
                        entityType: 'Invoice', entityId: invoiceId,
                        dedupeKey: `invoice.statusChanged:payment:${paymentId}:${updatedPayment.updatedAt.toISOString()}`,
                    });
                }
                const eventName = this.paymentEventName(normalizedStatus);
                await domainEventOutbox.enqueue(client, eventName, {
                    tenantId,
                    paymentId,
                    invoiceId,
                    invoiceNumber: (payment.invoice as any)?.invoiceNumber || '',
                    clientId: payment.clientId,
                    contactId: (payment.invoice as any)?.contactId || undefined,
                    projectId: (payment.invoice as any)?.projectId || undefined,
                    proposalId: (payment.invoice as any)?.quoteId || undefined,
                    contractId: (payment.invoice as any)?.contractId || undefined,
                    amount: payment.amount,
                    refundAmount: refundAmount.toNumber(),
                    status: normalizedStatus,
                    paidByUserId: actorUserId,
                }, {
                    entityType: 'InvoicePayment', entityId: paymentId,
                    dedupeKey: `payment.transition:${paymentId}:${updatedPayment.updatedAt.toISOString()}:${normalizedStatus}`,
                });
            }
            return { payment, refundAmount: refundAmount.toNumber(), financialChanged, changed: true };
        });

        if (!transition.changed) return this.getById(invoiceId, tenantId);

        const { payment, refundAmount } = transition;
        activityLogger.log({
            tenantId,
            entityType: 'InvoicePayment',
            entityId: paymentId,
            action: 'STATUS_CHANGE',
            module: 'payments',
            description: `Payment status changed to ${normalizedStatus}`,
            userId: actorUserId,
            metadata: { invoiceId, oldStatus: payment.status, newStatus: normalizedStatus, refundAmount },
        });

        return this.getById(invoiceId, tenantId);
    }

    private async recalculateInvoicePaymentTotals(invoiceId: string, tenantId: string, client: any = prisma) {
        const invoice = await client.invoice.findFirst({ where: { id: invoiceId, tenantId } });
        if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const payments = await client.invoicePayment.findMany({ where: { invoiceId, tenantId } });
        const amountPaid = payments.reduce(
            (sum: Prisma.Decimal, payment: any) => sum.plus(this.paymentContribution(payment)),
            new Prisma.Decimal(0),
        );
        const total = ledgerMoney((invoice as any).total);
        const amountDue = Prisma.Decimal.max(total.minus(amountPaid), 0);
        return client.invoice.update({
            where: { id_tenantId: { id: invoiceId, tenantId } },
            data: {
                amountPaid: amountPaid.toFixed(2),
                amountDue: amountDue.toFixed(2),
                paidAt: amountDue.isZero() ? ((invoice as any).paidAt || new Date()) : null,
                status: amountDue.isZero() ? 'PAID' as any : amountPaid.greaterThan(0) ? 'PARTIALLY_PAID' as any : 'SENT' as any,
            },
        });
    }

    private async applyPaymentBookkeepingLifecycle(tenantId: string, payment: Record<string, any>, actorUserId?: string, client?: Prisma.TransactionClient) {
        const status = String(payment.status || '').toUpperCase();
        if (status === 'SUCCESSFUL') {
            return client
                ? bookkeepingService.syncInvoicePayment(tenantId, payment.id, client)
                : bookkeepingService.syncInvoicePayment(tenantId, payment.id);
        }
        if (status === 'REFUNDED') {
            return client
                ? bookkeepingService.createInvoicePaymentReversal(tenantId, payment.id, Number(payment.amount || 0), 'REFUNDED', actorUserId, client)
                : bookkeepingService.createInvoicePaymentReversal(tenantId, payment.id, Number(payment.amount || 0), 'REFUNDED', actorUserId);
        }
        if (status === 'PARTIALLY_REFUNDED') {
            return client
                ? bookkeepingService.createInvoicePaymentReversal(tenantId, payment.id, Number(payment.refundAmount || 0), 'PARTIALLY_REFUNDED', actorUserId, client)
                : bookkeepingService.createInvoicePaymentReversal(tenantId, payment.id, Number(payment.refundAmount || 0), 'PARTIALLY_REFUNDED', actorUserId);
        }
        if (['FAILED', 'VOIDED', 'VOID', 'CANCELLED', 'CANCELED'].includes(status)) {
            return client
                ? bookkeepingService.syncInvoicePayment(tenantId, payment.id, client)
                : bookkeepingService.syncInvoicePayment(tenantId, payment.id);
        }
        return null;
    }

    private paymentEventName(status: string): CRMEventName {
        if (status === 'FAILED') return 'payment.failed';
        if (status === 'REFUNDED') return 'payment.refunded';
        if (status === 'PARTIALLY_REFUNDED') return 'payment.partiallyRefunded';
        if (['VOIDED', 'VOID', 'CANCELLED', 'CANCELED'].includes(status)) return 'payment.voided';
        return 'payment.received';
    }

    async markAsPaid(id: string, tenantId: string, actorUserId?: string) {
        const existing = await invoicesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const outstandingAmount = Number((existing as any).amountDue || 0);
        if (outstandingAmount <= 0) {
            return toInvoiceResponseDto(existing as any);
        }

        return this.recordPayment(
            id,
            tenantId,
            {
                amount: outstandingAmount,
                paymentMethod: 'OTHER',
            },
            actorUserId,
        );
    }
}

export const invoicesService = new InvoicesService();
