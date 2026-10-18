import { ContractStatus, Prisma } from '@prisma/client';
import { contractsRepository } from './contracts.repository';
import { sendableContractDesignSchema, withoutEmptyImportedContractSections, type ContractRichTextNode } from './contract-design.schema';
import { renderContractRichTextPdf } from './contract-rich-text-pdf';
import { CreateContractDto, UpdateContractDto, ContractQueryDto, toContractResponseDto } from './contracts.dto';
import { prisma } from '../../config/database';
import { config } from '../../config';
import { documentsService } from '../documents/documents.service';
import { filesService } from '../files/files.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { automationIdempotencyService } from '../automation/automation-idempotency.service';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { BadRequestError, ConflictError, NotFoundError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { invoicesService } from '../invoices/invoices.service';
import { decryptSecret, encryptSecret } from '../../common/utils/secret-crypto';
import { resolveTenantUploadPath } from '../files/file-storage-path';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

const db = prisma as any;

type ContractDesignSection = {
    id: string;
    type: 'HEADING' | 'PARAGRAPH' | 'CLAUSE' | 'BULLETS' | 'PAGE_BREAK';
    title?: string;
    body?: string;
    richText?: ContractRichTextNode;
    items?: string[];
};

type ContractDesign = {
    version: 1;
    theme: {
        accentColor: string;
        fontFamily: 'helvetica' | 'times' | 'courier';
        pageSize: 'A4' | 'LETTER';
        showLogo: boolean;
    };
    sections: ContractDesignSection[];
};

export class ContractsService {
    private escapeHtml(value: string | null | undefined) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    private formatCurrency(value: number | string, currency = 'CAD') {
        const amount = typeof value === 'string' ? Number.parseFloat(value) : value;
        return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(Number.isFinite(amount) ? amount : 0);
    }

    private async getCompanyProfile(tenantId: string) {
        const settings = await prisma.tenantSettings.findUnique({
            where: { tenantId },
            include: { tenant: { select: { name: true, logo: true } } },
        });
        const integrations = settings?.integrations && typeof settings.integrations === 'object'
            ? settings.integrations as Record<string, unknown>
            : {};
        return {
            companyName: String(integrations.companyName ?? settings?.tenant?.name ?? 'ZODO CRM'),
            email: String(integrations.companyEmail ?? '') || undefined,
            phone: String(integrations.companyPhone ?? '') || undefined,
            logoUrl: settings?.tenant?.logo || null,
        };
    }

    private async loadLogoEmailAttachment(logoUrl: string | null | undefined, tenantId: string) {
        const value = String(logoUrl || '').trim();
        if (!value || value.startsWith('data:image/')) {
            return null;
        }

        try {
            const pathname = /^https?:\/\//i.test(value) ? new URL(value).pathname : value;
            if (!pathname.startsWith('/uploads/')) return null;
            const relativePath = pathname.replace(/^\/uploads\/?/, '');
            const absolutePath = resolveTenantUploadPath(path.resolve(config.upload.uploadPath, relativePath), tenantId);
            const extension = path.extname(absolutePath).toLowerCase();
            const contentType = extension === '.png' ? 'image/png'
                : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg'
                    : extension === '.webp' || extension === '.svg' ? 'image/png' : null;
            if (!contentType) return null;
            const source = await fs.readFile(absolutePath);
            const normalized = extension === '.webp' || extension === '.svg'
                ? await (await import('sharp')).default(source, { limitInputPixels: 16_000_000 })
                    .resize({ width: 720, height: 240, fit: 'inside', withoutEnlargement: true })
                    .png()
                    .toBuffer()
                : source;
            return {
                filename: `company-logo${contentType === 'image/png' ? '.png' : '.jpg'}`,
                content: normalized,
                contentType,
                cid: 'tenant-company-logo',
                contentDisposition: 'inline' as const,
            };
        } catch {
            return null;
        }
    }

    private isAuthenticationError(errorMessage: string) {
        const normalized = errorMessage.toLowerCase();
        return normalized.includes('invalid login')
            || normalized.includes('authentication failed')
            || normalized.includes('535')
            || normalized.includes('username')
            || normalized.includes('password');
    }

    private buildContractEmailContent(params: {
        contract: any;
        company: { companyName: string; email?: string; phone?: string };
        recipientName: string;
        logoCid?: string | null;
        signingUrl: string;
    }) {
        const { contract, company, recipientName, logoCid, signingUrl } = params;
        const contractNumber = String(contract.contractNumber || contract.id);
        const value = this.formatCurrency(Number(contract.value || 0), contract.currency || 'CAD');
        const startDate = contract.startDate ? new Date(contract.startDate).toLocaleDateString() : '-';
        const endDate = contract.endDate ? new Date(contract.endDate).toLocaleDateString() : '-';
        const logoHtml = logoCid
            ? `<img src="cid:${logoCid}" alt="${this.escapeHtml(company.companyName || 'Company')} logo" style="display:block;max-width:180px;max-height:56px;width:auto;height:auto;border:0;outline:none;text-decoration:none;" />`
            : '';
        const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F1F6F9;font-family:Arial,Helvetica,sans-serif;color:#192A33;">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#F1F6F9;"><tr><td style="padding:32px 16px;">
  <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;margin:0 auto;background:#FFFFFF;border:1px solid #DAE3E8;">
    <tr><td style="padding:26px 30px 20px;border-bottom:1px solid #E7EDF0;">${logoHtml}<p style="margin:${logoCid ? '10px' : '0'} 0 0;font-size:15px;font-weight:700;color:#192A33;">${this.escapeHtml(company.companyName || 'Zodo')}</p></td></tr>
    <tr><td style="padding:0;"><table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;height:5px;"><tr><td width="25%" style="background:#50ABD7;line-height:5px;">&nbsp;</td><td width="25%" style="background:#7CB447;line-height:5px;">&nbsp;</td><td width="25%" style="background:#ED862F;line-height:5px;">&nbsp;</td><td width="25%" style="background:#F5C444;line-height:5px;">&nbsp;</td></tr></table></td></tr>
    <tr><td style="padding:32px 30px 28px;">
      <p style="margin:0 0 8px;color:#64737A;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Contract ${this.escapeHtml(contractNumber)}</p>
      <h1 style="margin:0 0 22px;color:#192A33;font-size:26px;line-height:1.25;">Ready for your signature</h1>
      <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Hi ${this.escapeHtml(recipientName)},</p>
      <p style="margin:0 0 24px;color:#43545D;font-size:15px;line-height:1.65;">Please review the attached contract and use the secure link below to sign it. If anything needs to change, contact us before signing.</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#F7FAFB;border:1px solid #E3EAEF;margin-bottom:26px;">
        <tr><td style="padding:18px 20px;">
          <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#192A33;">${this.escapeHtml(contract.title || 'Sales Contract')}</p>
          <p style="margin:0 0 6px;font-size:13px;color:#53646D;">Term: ${this.escapeHtml(startDate)} to ${this.escapeHtml(endDate)}</p>
          <p style="margin:0;font-size:16px;font-weight:700;color:#377FA8;">${this.escapeHtml(value)}</p>
        </td></tr>
      </table>
      <p style="margin:0 0 22px;"><a href="${this.escapeHtml(signingUrl)}" style="display:inline-block;background:#377FA8;color:#FFFFFF;text-decoration:none;padding:14px 22px;border-radius:4px;font-size:15px;font-weight:700;">Review and sign contract</a></p>
      <p style="margin:0;color:#62727A;font-size:12px;line-height:1.6;overflow-wrap:anywhere;">This private link expires in 14 days. If the button does not work, open:<br><a href="${this.escapeHtml(signingUrl)}" style="color:#377FA8;">${this.escapeHtml(signingUrl)}</a></p>
    </td></tr>
    <tr><td style="padding:20px 30px;border-top:1px solid #E7EDF0;color:#62727A;font-size:13px;line-height:1.5;">Sent by ${this.escapeHtml(company.companyName || 'Zodo')}${company.email ? `<br>Questions? Reply to ${this.escapeHtml(company.email)}` : ''}</td></tr>
  </table>
</td></tr></table>
</body>
</html>`;
        const text = [
            `Hi ${recipientName},`,
            '',
            `Your contract ${contractNumber} is attached as a PDF.`,
            `Review and sign: ${signingUrl}`,
            'This signing link expires in 14 days.',
            `Title: ${contract.title || 'Sales Contract'}`,
            `Start date: ${startDate}`,
            `End date: ${endDate}`,
            `Value: ${value}`,
            '',
            `Thank you,`,
            company.companyName || 'ZODO CRM',
        ].join('\n');
        return { html, text };
    }

    private assertStatusTransition(from: ContractStatus, to: ContractStatus) {
        const allowed: Record<ContractStatus, ContractStatus[]> = {
            DRAFT: ['SENT', 'CANCELLED', 'EXPIRED'],
            SENT: ['ACTIVE', 'CANCELLED', 'EXPIRED'],
            ACTIVE: ['COMPLETED'],
            COMPLETED: [],
            CANCELLED: [],
            EXPIRED: [],
        };
        if (!allowed[from].includes(to)) {
            throw new ConflictError(`Contract cannot move from ${from} to ${to}.`, ErrorCodes.INVALID_INPUT);
        }
    }

    private assertDesignReadyToSend(contract: any) {
        if (!contract.design) return;
        const validation = sendableContractDesignSchema.safeParse(contract.design);
        if (!validation.success) {
            throw new BadRequestError(validation.error.issues[0]?.message || 'Complete the contract design before sending.', ErrorCodes.INVALID_INPUT);
        }
    }

    private async enqueueStatusEvent(tx: Prisma.TransactionClient, contract: any, tenantId: string, status: ContractStatus, overrides: Record<string, unknown> = {}) {
        const base = {
            tenantId,
            contractId: contract.id,
            contractNumber: contract.contractNumber,
            clientId: contract.client?.id || contract.clientId || undefined,
            contactId: contract.contactId || undefined,
            projectId: contract.projectId || undefined,
            quoteId: contract.quoteId || undefined,
            ownerUserId: contract.createdBy?.userId || undefined,
        };
        if (status === 'SENT') {
            await domainEventOutbox.enqueue(tx, 'contract.sent', {
                ...base,
                recipientEmail: typeof overrides.recipientEmail === 'string' ? overrides.recipientEmail : contract.contact?.email || contract.client?.primaryEmail || undefined,
                ...(overrides.emailAlreadySent === true ? { emailAlreadySent: true } : {}),
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.sent:${contract.id}` });
        }
        if (status === 'ACTIVE') {
            await domainEventOutbox.enqueue(tx, 'contract.signed', {
                ...base,
                signedAt: contract.signedAt || undefined,
                recipientEmail: contract.contact?.email || contract.client?.primaryEmail || undefined,
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.signed:${contract.id}` });
        }
        if (status === 'CANCELLED') {
            await domainEventOutbox.enqueue(tx, 'contract.declined', {
                ...base,
                reason: typeof overrides.reason === 'string' ? overrides.reason : undefined,
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.declined:${contract.id}` });
        }
        if (status === 'EXPIRED') {
            await domainEventOutbox.enqueue(tx, 'contract.expired', {
                ...base,
                expiredAt: new Date(),
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.expired:${contract.id}` });
        }
    }

    private async validateContractLinks(tenantId: string, data: Pick<CreateContractDto, 'kind' | 'clientId' | 'contactId' | 'quoteId' | 'projectId'>, clientDb: Prisma.TransactionClient | typeof prisma = prisma) {
        const kind = data.kind || 'SALES';
        if (kind === 'CONTRACTOR') {
            if (data.clientId || data.quoteId || data.projectId) {
                throw new BadRequestError('Contractor agreements cannot be linked to a company, deal, or proposal.');
            }
            if (!data.contactId) throw new BadRequestError('Select a contractor contact.');
            const contractor = await clientDb.contact.findFirst({ where: { id: data.contactId, tenantId }, select: { id: true } });
            if (!contractor) throw new BadRequestError('Contractor contact does not exist for this tenant.');
            return { projectId: null };
        }
        if (!data.clientId) throw new BadRequestError('Select a company for a sales contract.');
        const client = await clientDb.client.findFirst({ where: { id: data.clientId, tenantId }, select: { id: true } });
        if (!client) throw new BadRequestError('Company does not exist for this tenant.');

        if (data.contactId) {
            const contact = await clientDb.contact.findFirst({ where: { id: data.contactId, tenantId }, select: { id: true, companyId: true } });
            if (!contact) throw new BadRequestError('Contact does not exist for this tenant.');
            if (contact.companyId !== data.clientId) throw new BadRequestError('Contact does not belong to the selected company.');
        }

        let mirroredDealId: string | null = null;
        let quoteClientId: string | null = null;
        if (data.quoteId) {
            const quote = await clientDb.quote.findFirst({ where: { id: data.quoteId, tenantId }, select: { id: true, clientId: true } });
            if (!quote) throw new BadRequestError('Proposal does not exist for this tenant.');
            quoteClientId = quote.clientId;
            if (quote.clientId && quote.clientId !== data.clientId) {
                throw new BadRequestError('Proposal does not belong to the selected company.');
            }
            const mirrors = await clientDb.proposal.findMany({
                where: { tenantId, quoteId: data.quoteId },
                select: { projectId: true, clientId: true },
                take: 2,
            });
            if (mirrors.length > 1) throw new ConflictError('This Proposal has ambiguous Deal links. Review its mirror records.');
            if (mirrors[0]?.clientId && mirrors[0].clientId !== data.clientId) {
                throw new BadRequestError('Proposal does not belong to the selected company.');
            }
            mirroredDealId = mirrors[0]?.projectId || null;
            if (mirroredDealId && data.projectId === null) {
                throw new BadRequestError('The linked Proposal Deal cannot be removed from this contract.');
            }
            if (mirroredDealId && data.projectId && mirroredDealId !== data.projectId) {
                throw new BadRequestError('Proposal does not belong to the selected deal.');
            }
        }

        const projectId = data.projectId === undefined ? mirroredDealId : data.projectId;
        let linkedDeal: { clientId: string | null; quoteId: string | null } | null = null;
        if (projectId) {
            const deal = await clientDb.project.findFirst({ where: { id: projectId, tenantId, deletedAt: null }, select: { id: true, clientId: true, quoteId: true } });
            if (!deal) throw new BadRequestError('Deal does not exist for this tenant.');
            if (deal.clientId !== data.clientId) throw new BadRequestError('Deal does not belong to the selected company.');
            linkedDeal = deal;
            if (data.quoteId && deal.quoteId && deal.quoteId !== data.quoteId) {
                throw new BadRequestError('Proposal does not belong to the selected deal.');
            }
        }

        if (data.quoteId && projectId && !mirroredDealId && linkedDeal?.quoteId !== data.quoteId) {
            throw new BadRequestError('Proposal must be linked to the selected deal.');
        }
        if (data.quoteId && !quoteClientId && !projectId) {
            throw new BadRequestError('Proposal must be linked to the selected company or deal.');
        }
        return { projectId: projectId || null };
    }

    async create(tenantId: string, data: CreateContractDto, createdById?: string) {
        const create = () => prisma.$transaction(async (tx) => {
            const links = await this.validateContractLinks(tenantId, data, tx);
            const contract = await contractsRepository.create(tenantId, { ...data, projectId: links.projectId }, createdById, tx);
            await domainEventOutbox.enqueue(tx, 'contract.created', {
                tenantId,
                contractId: contract.id,
                contractNumber: contract.contractNumber,
                clientId: contract.client?.id || contract.clientId || undefined,
                contactId: contract.contactId || undefined,
                projectId: contract.projectId || undefined,
                quoteId: contract.quoteId || undefined,
                value: contract.value ? Number(contract.value) : undefined,
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.created:${contract.id}` });
            return contract;
        });
        let contract: Awaited<ReturnType<typeof create>>;
        for (let attempt = 0; ; attempt += 1) {
            try {
                contract = await create();
                break;
            } catch (error) {
                const code = (error as { code?: string })?.code;
                if (data.contractNumber || attempt >= 2 || !['P2002', 'P2034'].includes(code || '')) throw error;
            }
        }
        return toContractResponseDto(contract);
    }

    async getById(id: string, tenantId: string) {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toContractResponseDto(contract);
    }

    async getMany(tenantId: string, query: ContractQueryDto) {
        const { data, total } = await contractsRepository.findMany(tenantId, query);
        const page = query.page || 1;
        const limit = query.limit || 20;
        return {
            data: data.map(toContractResponseDto),
            meta: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            },
        };
    }

    async update(id: string, tenantId: string, data: UpdateContractDto) {
        const contract = await prisma.$transaction(async (tx) => {
            const existing = await contractsRepository.findById(id, tenantId, tx);
            if (!existing) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
            if (existing.status !== 'DRAFT') {
                throw new ConflictError('Sent contracts cannot be edited. Create a new draft for revised terms.', ErrorCodes.INVALID_INPUT);
            }
            if (data.status === 'ACTIVE') {
                throw new BadRequestError('The recipient must sign through the secure signing link.', ErrorCodes.INVALID_INPUT);
            }
            const links = await this.validateContractLinks(tenantId, {
                kind: data.kind ?? existing.kind ?? 'SALES',
                clientId: data.clientId === undefined ? existing.clientId : data.clientId,
                contactId: data.contactId === undefined ? existing.contactId : data.contactId,
                quoteId: data.quoteId === undefined ? existing.quoteId : data.quoteId,
                projectId: data.projectId === undefined ? existing.projectId || undefined : data.projectId,
            }, tx);
            const fields = data.projectId === undefined && !existing.projectId && links.projectId
                ? { ...data, projectId: links.projectId }
                : data;
            if (data.status === 'SENT') {
                throw new BadRequestError('Use the contract send action to email this contract before marking it sent.', ErrorCodes.INVALID_INPUT);
            }
            if (!data.status || data.status === existing.status) {
                const changes = { ...fields };
                delete changes.status;
                return contractsRepository.update(id, tenantId, changes, tx);
            }
            this.assertStatusTransition(existing.status, data.status);
            const updated = await contractsRepository.updateIfStatus(id, tenantId, existing.status, fields, tx);
            if (!updated) throw new ConflictError('Contract status changed. Refresh and try again.', ErrorCodes.INVALID_INPUT);
            await this.enqueueStatusEvent(tx, updated, tenantId, data.status);
            return updated;
        });
        return toContractResponseDto(contract);
    }

    private async transitionStatus(id: string, tenantId: string, status: ContractStatus, eventOverrides: Record<string, unknown> = {}) {
        return prisma.$transaction(async (tx) => {
            const existing = await contractsRepository.findById(id, tenantId, tx);
            if (!existing) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
            if (existing.status === status) {
                return { contract: toContractResponseDto(existing), changed: false };
            }
            this.assertStatusTransition(existing.status, status);
            const contract = await contractsRepository.updateIfStatus(id, tenantId, existing.status, { status }, tx);
            if (!contract) {
                const latest = await contractsRepository.findById(id, tenantId, tx);
                if (latest?.status === status) return { contract: toContractResponseDto(latest), changed: false };
                throw new ConflictError('Contract status changed. Refresh and try again.', ErrorCodes.INVALID_INPUT);
            }
            await this.enqueueStatusEvent(tx, contract, tenantId, status, eventOverrides);
            return { contract: toContractResponseDto(contract), changed: true };
        });
    }

    async updateStatus(id: string, tenantId: string, status: ContractStatus, actorUserId?: string, eventOverrides: Record<string, unknown> = {}) {
        if (status === 'SENT') return this.send(id, tenantId, actorUserId);
        if (status === 'ACTIVE') throw new BadRequestError('The recipient must sign through the secure signing link.', ErrorCodes.INVALID_INPUT);
        const transition = await this.transitionStatus(id, tenantId, status, eventOverrides);
        if (['CANCELLED', 'EXPIRED'].includes(status)) {
            await db.contract.updateMany({ where: { id, tenantId }, data: { signingStatus: 'REVOKED', signingTokenHash: null, signingTokenEncrypted: null } });
        }
        return transition.contract;
    }

    private signingSnapshot(contract: any) {
        return {
            contractNumber: contract.contractNumber,
            title: contract.title,
            description: contract.description,
            kind: contract.kind || 'SALES',
            clientName: contract.client?.clientName || contract.contact?.contactName || '',
            value: Number(contract.value || 0),
            currency: contract.currency || 'CAD',
            startDate: contract.startDate,
            endDate: contract.endDate,
            terms: contract.terms,
            notes: contract.notes,
            design: contract.design || null,
        };
    }

    private signingUrl(token: string) {
        return `${config.frontend.url.replace(/\/$/, '')}/contract/sign/${encodeURIComponent(token)}`;
    }

    async getSigningUrlForTenant(tenantId: string, contractId: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId, status: 'SENT' }, select: { signingTokenEncrypted: true, signingExpiresAt: true, signingStatus: true } });
        const token = decryptSecret(contract?.signingTokenEncrypted);
        if (!token || contract?.signingStatus !== 'ISSUED' || !contract.signingExpiresAt || new Date(contract.signingExpiresAt).getTime() <= Date.now()) {
            throw new ConflictError('Contract signing link is unavailable or expired. Resend the contract before sending a reminder.');
        }
        return this.signingUrl(token);
    }

    private async prepareSigningLink(contract: any, tenantId: string, recipientEmail: string) {
        const existingToken = decryptSecret(contract.signingTokenEncrypted);
        if (existingToken && contract.signingTokenHash && contract.signingExpiresAt &&
            new Date(contract.signingExpiresAt).getTime() > Date.now() && contract.signingRecipientEmail === recipientEmail &&
            contract.signingStatus === 'ISSUED') {
            return { token: existingToken, snapshot: contract.signingSnapshot || this.signingSnapshot(contract) };
        }
        const token = crypto.randomBytes(32).toString('base64url');
        const company = await this.getCompanyProfile(tenantId);
        const snapshot = contract.signingSnapshot || { ...this.signingSnapshot(contract), companyName: company.companyName, logoUrl: company.logoUrl };
        const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
        const changed = await db.contract.updateMany({
            where: {
                id: contract.id,
                tenantId,
                status: contract.status,
                updatedAt: contract.updatedAt,
                signingStatus: contract.signingStatus || null,
                signingTokenHash: contract.signingTokenHash || null,
            },
            data: {
                signingTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
                signingTokenEncrypted: encryptSecret(token),
                signingRecipientEmail: recipientEmail,
                signingExpiresAt: expiresAt,
                signingStatus: 'ISSUED',
                signingProcessingAt: null,
                signingSnapshot: snapshot,
                signerName: null,
                signingConsentAt: null,
                signerIpHash: null,
                signerUserAgent: null,
            },
        });
        if (changed.count !== 1) throw new ConflictError('Contract changed while preparing the signing link. Refresh and retry.');
        return { token, snapshot };
    }

    private async deliverContractEmail(contract: any, tenantId: string, recipientEmail: string, actorUserId?: string) {
        const { token, snapshot } = await this.prepareSigningLink(contract, tenantId, recipientEmail);
        const company = await this.getCompanyProfile(tenantId);
        const recipientName = contract.contact?.contactName || contract.client?.clientName || 'Customer';
        const { buffer, fileName } = contract.sentFileId && contract.signingSnapshot
            ? await this.readStoredPdf(tenantId, contract.sentFileId)
            : await this.renderContractPdf(snapshot, undefined, tenantId);
        const sentFileId = contract.sentFileId && contract.signingSnapshot
            ? contract.sentFileId
            : (await this.saveContractPdfToDocuments(tenantId, contract.id, actorUserId, 'sent', { buffer, fileName })).id;
        const stored = await db.contract.updateMany({
            where: { id: contract.id, tenantId, status: contract.status, signingStatus: 'ISSUED', signingTokenHash: crypto.createHash('sha256').update(token).digest('hex') },
            data: { sentFileId },
        });
        if (stored.count !== 1) throw new ConflictError('Contract changed before delivery. Refresh and try again.');
        const logoAttachment = await this.loadLogoEmailAttachment(company.logoUrl, tenantId);
        const emailContent = this.buildContractEmailContent({ contract, company, recipientName, logoCid: logoAttachment?.cid || null, signingUrl: this.signingUrl(token) });
        const delivery = await tenantMailerService.sendTenantEmail({
            tenantId,
            useSystemSender: true,
            preferredUserId: actorUserId,
            to: recipientEmail,
            subject: `Contract ${contract.contractNumber} from ${company.companyName}`,
            html: emailContent.html,
            text: emailContent.text,
            relatedEntityType: 'Contract',
            relatedEntityId: contract.id,
            attachments: [
                { filename: fileName, content: buffer, contentType: 'application/pdf' },
                ...(logoAttachment ? [logoAttachment] : []),
            ],
        });
        if (!delivery.sent) {
            const errorMessage = delivery.error || 'Check the configured SMTP credentials and try again.';
            if (this.isAuthenticationError(errorMessage)) {
                throw new BadRequestError(`Contract email delivery failed because the configured SMTP credentials were rejected. ${errorMessage}`, ErrorCodes.INVALID_INPUT);
            }
            throw new ServiceUnavailableError(`Contract email delivery failed. ${errorMessage}`);
        }
        await db.contract.updateMany({ where: { id: contract.id, tenantId, signingTokenHash: crypto.createHash('sha256').update(token).digest('hex') }, data: { signingEmailSentAt: new Date() } });
        return { delivery, recipientEmail };
    }

    async send(id: string, tenantId: string, actorUserId?: string, recipientEmailOverride?: string, requestId?: string) {
        const existing = await contractsRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (['ACTIVE', 'COMPLETED'].includes(existing.status)) return toContractResponseDto(existing);
        if (['CANCELLED', 'EXPIRED'].includes(existing.status)) {
            throw new BadRequestError('This contract can no longer be sent.', ErrorCodes.INVALID_INPUT);
        }

        if (existing.status === 'SENT') {
            this.assertDesignReadyToSend(existing);
            const recipientEmail = String(recipientEmailOverride || existing.signingRecipientEmail || existing.contact?.email || existing.client?.primaryEmail || '').trim();
            if (!recipientEmail) throw new BadRequestError('A recipient email is required before sending the contract.', ErrorCodes.INVALID_INPUT);
            if (existing.signingRecipientEmail && recipientEmail.toLowerCase() !== existing.signingRecipientEmail.toLowerCase()) {
                throw new BadRequestError('A sent contract cannot be reassigned to another recipient. Create a new draft for that person.', ErrorCodes.INVALID_INPUT);
            }
            const uncertainDelivery = await db.automationIdempotencyKey.findFirst({
                where: {
                    tenantId, entityType: 'Contract', entityId: id,
                    eventName: { in: ['contract.send', 'contract.resend'] }, status: 'NEEDS_REVIEW',
                },
                select: { id: true },
            });
            if (uncertainDelivery) throw new ConflictError('A previous contract email delivery needs review before resending.');
            const bucket = Math.floor(Date.now() / 60_000);
            const key = automationIdempotencyService.buildKey(tenantId, 'contract.resend', 'Contract', id,
                requestId ? `email-request:${requestId}` : `legacy-email:${bucket}`);
            const attempt = await automationIdempotencyService.runOnce(tenantId, key,
                { eventName: 'contract.resend', entityType: 'Contract', entityId: id, actionType: 'email' },
                async () => {
                    await this.deliverContractEmail(existing, tenantId, recipientEmail, actorUserId);
                    return toContractResponseDto(existing);
                });
            if (!attempt.executed) {
                if (attempt.skippedReason === 'duplicate') {
                    const latest = await contractsRepository.findById(id, tenantId);
                    if (latest?.signingEmailSentAt) return toContractResponseDto(latest);
                }
                throw new ConflictError(attempt.skippedReason === 'max_retries'
                    ? 'Contract email retry limit reached. Review the failed delivery before resending.'
                    : 'Contract resend is already in progress or needs review.');
            }
            activityLogger.log({
                tenantId, entityType: 'Contract', entityId: id, action: 'UPDATE', module: 'contracts',
                description: `Contract "${existing.contractNumber}" resent to ${recipientEmail}`,
                userId: actorUserId,
                metadata: { recipientEmail },
            });
            const latest = await contractsRepository.findById(id, tenantId);
            return latest ? toContractResponseDto(latest) : attempt.result || toContractResponseDto(existing);
        }

        const key = automationIdempotencyService.buildKey(tenantId, 'contract.send', 'Contract', id, 'email');
        const deliveryAttempt = await automationIdempotencyService.runOnce(
            tenantId,
            key,
            { eventName: 'contract.send', entityType: 'Contract', entityId: id, actionType: 'email' },
            async () => {
                const current = await contractsRepository.findById(id, tenantId);
                if (!current) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
                if (['SENT', 'ACTIVE', 'COMPLETED'].includes(current.status)) return toContractResponseDto(current);
                if (['CANCELLED', 'EXPIRED'].includes(current.status)) {
                    throw new BadRequestError('This contract can no longer be sent.', ErrorCodes.INVALID_INPUT);
                }
                this.assertDesignReadyToSend(current);

                if (current.signingEmailSentAt && recipientEmailOverride &&
                    recipientEmailOverride.trim().toLowerCase() !== String(current.signingRecipientEmail || '').toLowerCase()) {
                    throw new ConflictError('The contract email was already accepted for another recipient. Finish that send before changing the recipient.');
                }
                const recipientEmail = String(current.signingEmailSentAt
                    ? current.signingRecipientEmail
                    : recipientEmailOverride || (current as any).contact?.email || (current as any).client?.primaryEmail || '').trim();
                if (!recipientEmail) {
                    throw new BadRequestError('A recipient email is required before sending the contract.', ErrorCodes.INVALID_INPUT);
                }

                if (current.signingEmailSentAt && (!current.signingTokenHash || !current.sentFileId)) {
                    throw new ConflictError('Contract delivery needs review: the signing link or PDF is missing.');
                }
                const delivery = current.signingEmailSentAt
                    ? { senderEmail: undefined }
                    : (await this.deliverContractEmail(current, tenantId, recipientEmail, actorUserId)).delivery;

                const transition = await this.transitionStatus(id, tenantId, 'SENT', {
                    emailAlreadySent: true,
                    recipientEmail,
                });
                const contract = transition.contract;
                activityLogger.log({
                    tenantId,
                    entityType: 'Contract',
                    entityId: id,
                    action: 'STATUS_CHANGE',
                    module: 'contracts',
                    description: `Contract "${contract.contractNumber}" emailed to ${recipientEmail}`,
                    userId: actorUserId,
                    metadata: { recipientEmail, senderEmail: delivery.senderEmail },
                });
                return contract;
            },
        );
        if (deliveryAttempt.executed && deliveryAttempt.result) return deliveryAttempt.result;
        const latest = await contractsRepository.findById(id, tenantId);
        if (latest && ['SENT', 'ACTIVE', 'COMPLETED'].includes(latest.status)) return toContractResponseDto(latest);
        throw new ConflictError('Contract delivery is already in progress or needs review before retrying.', ErrorCodes.INVALID_INPUT);
    }

    async sign(id: string, tenantId: string, actorUserId?: string) {
        void id; void tenantId; void actorUserId;
        throw new BadRequestError('The recipient must sign through the secure signing link.', ErrorCodes.INVALID_INPUT);
    }

    async decline(id: string, tenantId: string, actorUserId?: string, reason?: string) {
        const transition = await this.transitionStatus(id, tenantId, 'CANCELLED', { reason });
        await db.contract.updateMany({ where: { id, tenantId }, data: { signingStatus: 'REVOKED', signingTokenHash: null, signingTokenEncrypted: null } });
        if (transition.changed) {
            activityLogger.log({
                tenantId,
                entityType: 'Contract',
                entityId: id,
                action: 'STATUS_CHANGE',
                module: 'contracts',
                description: `Contract "${transition.contract.contractNumber}" declined${reason ? `: ${reason}` : ''}`,
                userId: actorUserId,
                metadata: reason ? { reason } : undefined,
            });
        }
        return transition.contract;
    }

    private async renderContractPdf(contract: any, signature?: { signerName: string; signedAt: Date; documentHash: string }, tenantId?: string): Promise<{ buffer: Buffer; fileName: string }> {
        const { jsPDF } = await import('jspdf');
        const candidate = contract.design as Partial<ContractDesign> | null | undefined;
        const design = candidate?.version === 1 && candidate.theme && Array.isArray(candidate.sections)
            ? candidate as ContractDesign : null;
        const fontFamily = ['helvetica', 'times', 'courier'].includes(design?.theme.fontFamily || '')
            ? design!.theme.fontFamily : 'helvetica';
        const pageSize = design?.theme.pageSize === 'A4' ? 'a4' : 'letter';
        const accent = /^#[0-9a-fA-F]{6}$/.test(design?.theme.accentColor || '')
            ? design!.theme.accentColor : '#377FA8';
        const accentRgb = [1, 3, 5].map((offset) => Number.parseInt(accent.slice(offset, offset + 2), 16));
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: pageSize });
        const margin = 18;
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageBottom = doc.internal.pageSize.getHeight() - margin;
        const accents: Array<[number, number, number]> = design
            ? [accentRgb as [number, number, number]]
            : [[80, 171, 215], [124, 180, 71], [237, 134, 47], [245, 196, 68]];
        accents.forEach(([red, green, blue], index) => {
            doc.setFillColor(red, green, blue);
            doc.rect((pageWidth / accents.length) * index, 0, pageWidth / accents.length + 0.1, 3, 'F');
        });
        let y = 28;
        const ensureSpace = (height: number) => {
            if (y + height <= pageBottom) return;
            doc.addPage();
            y = 24;
        };
        if (tenantId && contract.logoUrl && design?.theme.showLogo !== false) {
            const logo = await this.loadLogoEmailAttachment(contract.logoUrl, tenantId);
            if (logo && ['image/png', 'image/jpeg'].includes(logo.contentType)) {
                try {
                    const format = logo.contentType === 'image/png' ? 'PNG' : 'JPEG';
                    const properties = doc.getImageProperties(logo.content.toString('base64'));
                    const ratio = Math.min(50 / properties.width, 16 / properties.height);
                    const height = properties.height * ratio;
                    doc.addImage(logo.content.toString('base64'), format, margin, y - 11, properties.width * ratio, height);
                    y += Math.max(height - 5, 8);
                } catch {
                    // The company name remains visible when a stored logo cannot be embedded.
                }
            }
        }
        doc.setFont(fontFamily, 'normal');
        doc.setFontSize(10);
        doc.setTextColor(75, 90, 100);
        doc.text(String(contract.companyName || 'Zodo'), margin, y);
        doc.setTextColor(25, 42, 51);
        y += 11;

        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(20);
        doc.text('Contract', margin, y);
        doc.setFontSize(11);
        doc.setFont(fontFamily, 'normal');
        doc.text(contract.contractNumber || 'Contract', pageWidth - margin, y, { align: 'right' });
        y += 14;

        doc.setFont(fontFamily, 'bold');
        doc.setFontSize(14);
        const titleLines = doc.splitTextToSize(String(contract.title || 'Sales Contract'), pageWidth - margin * 2);
        for (const line of titleLines) {
            ensureSpace(7);
            doc.text(line, margin, y);
            y += 7;
        }
        y += 1;

        const rows = [
            [contract.kind === 'CONTRACTOR' ? 'Contractor' : 'Client', contract.clientName || contract.client?.clientName || contract.contact?.contactName || ''],
            ['Status', signature ? 'Signed' : 'For signature'],
            ['Value', `${contract.currency || 'CAD'} ${Number(contract.value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
            ['Start Date', new Date(contract.startDate).toLocaleDateString()],
            ['End Date', new Date(contract.endDate).toLocaleDateString()],
        ];

        doc.setFontSize(10);
        rows.forEach(([label, value]) => {
            const lines = doc.splitTextToSize(String(value || '-'), pageWidth - margin * 2 - 34);
            ensureSpace(lines.length * 5 + 2);
            doc.setFont(fontFamily, 'bold');
            doc.text(`${label}:`, margin, y);
            doc.setFont(fontFamily, 'normal');
            for (const [index, line] of lines.entries()) {
                doc.text(line, margin + 34, y + index * 5);
            }
            y += Math.max(7, lines.length * 5 + 2);
        });

        const addSection = (title: string, content?: string | null) => {
            if (!content) return;
            y += 4;
            ensureSpace(13);
            doc.setFont(fontFamily, 'bold');
            doc.setFontSize(12);
            doc.text(title, margin, y);
            y += 7;
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(10);
            const lines = doc.splitTextToSize(String(content), pageWidth - margin * 2);
            for (const line of lines) {
                ensureSpace(6);
                doc.text(line || ' ', margin, y);
                y += 5;
            }
        };

        if (design) {
            const replacements: Record<string, string> = {
                'contract.title': String(contract.title || ''),
                'contract.number': String(contract.contractNumber || ''),
                'contract.value': this.formatCurrency(Number(contract.value || 0), contract.currency || 'CAD'),
                'contract.startDate': new Date(contract.startDate).toLocaleDateString('en-CA'),
                'contract.endDate': new Date(contract.endDate).toLocaleDateString('en-CA'),
                'counterparty.name': String(contract.clientName || contract.client?.clientName || contract.contact?.contactName || ''),
                'company.name': String(contract.companyName || 'Zodo'),
            };
            const resolve = (value?: string) => String(value || '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (token, key: string) => replacements[key] ?? token);
            const writeBody = (value?: string, indent = 0) => {
                if (!value) return;
                doc.setFont(fontFamily, 'normal');
                doc.setFontSize(10);
                const lines = doc.splitTextToSize(resolve(value), pageWidth - margin * 2 - indent);
                for (const line of lines) {
                    ensureSpace(6);
                    doc.text(line || ' ', margin + indent, y);
                    y += 5;
                }
            };
            for (const section of withoutEmptyImportedContractSections(design).sections) {
                if (section.type === 'PAGE_BREAK') {
                    doc.addPage();
                    y = 24;
                    continue;
                }
                y += section.type === 'HEADING' ? 7 : 5;
                if (section.title) {
                    doc.setFont(fontFamily, 'bold');
                    doc.setFontSize(section.type === 'HEADING' ? 15 : 12);
                    const lines = doc.splitTextToSize(resolve(section.title), pageWidth - margin * 2);
                    for (const line of lines) {
                        ensureSpace(8);
                        doc.text(line, margin, y);
                        y += section.type === 'HEADING' ? 8 : 7;
                    }
                }
                if (section.richText && ['PARAGRAPH', 'CLAUSE'].includes(section.type)) {
                    y = renderContractRichTextPdf(doc, section.richText, {
                        y, margin, pageBottom, fontFamily, accent: accentRgb as [number, number, number], resolve,
                    });
                } else {
                    writeBody(section.body);
                }
                if (section.type === 'BULLETS') {
                    for (const item of section.items || []) {
                        if (!item.trim()) continue;
                        ensureSpace(6);
                        doc.setFillColor(...(accentRgb as [number, number, number]));
                        doc.circle(margin + 1.5, y - 1, 0.8, 'F');
                        writeBody(item, 6);
                    }
                }
            }
        } else {
            addSection('Description', contract.description);
            addSection('Terms', contract.terms);
            addSection('Notes', contract.notes);
        }

        if (signature) {
            ensureSpace(56);
            y += 10;
            doc.setFont(fontFamily, 'bold');
            doc.setFontSize(12);
            doc.text('Electronic signature', margin, y);
            y += 8;
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(10);
            doc.text(`Signed by: ${signature.signerName}`, margin, y);
            y += 6;
            doc.text(`Signed at: ${signature.signedAt.toISOString()}`, margin, y);
            y += 6;
            doc.text('The signer confirmed agreement to this contract electronically.', margin, y);
            y += 6;
            doc.setFontSize(8);
            doc.text(`Original document SHA-256: ${signature.documentHash}`, margin, y);
        }

        const buffer = Buffer.from(doc.output('arraybuffer'));
        const contractNumber = String(contract.contractNumber || 'contract').replace(/[^a-zA-Z0-9._-]/g, '_');
        return { buffer, fileName: `${signature ? 'signed-' : ''}contract-${contractNumber}.pdf` };
    }

    async generatePdf(id: string, tenantId: string): Promise<{ buffer: Buffer; fileName: string }> {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.signedFileId) {
            return this.readStoredPdf(tenantId, contract.signedFileId);
        }
        if (contract.status !== 'DRAFT') {
            if (contract.sentFileId) return this.readStoredPdf(tenantId, contract.sentFileId);
            throw new ServiceUnavailableError('The sent contract PDF is missing. Review its Documents before proceeding.');
        }
        const company = await this.getCompanyProfile(tenantId);
        return this.renderContractPdf(contract.signingSnapshot || {
            ...this.signingSnapshot(contract),
            companyName: company.companyName,
            logoUrl: company.logoUrl,
        }, undefined, tenantId);
    }

    private async readStoredPdf(tenantId: string, fileId: string) {
        const stored = await filesService.download(fileId, tenantId);
        const file = await db.file.findFirst({
            where: { id: fileId, tenantId, deletedAt: null },
            select: { checksum: true },
        });
        if (!file?.checksum) {
            throw new ServiceUnavailableError('The contract PDF cannot be verified. Ask the sender to review the stored document.');
        }
        const buffer = await fs.readFile(stored.filePath);
        if (crypto.createHash('sha256').update(buffer).digest('hex') !== file.checksum) {
            throw new ServiceUnavailableError('The stored contract PDF failed its integrity check. Ask the sender to review the document.');
        }
        return { buffer, fileName: stored.fileName };
    }

    private async findBySigningToken(token: string) {
        if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) throw new NotFoundError('Signing link not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const hash = crypto.createHash('sha256').update(token).digest('hex');
        const contract = await db.contract.findFirst({ where: { signingTokenHash: hash } });
        if (contract?.signingStatus === 'PROCESSING' && contract.signingProcessingAt &&
            new Date(contract.signingProcessingAt).getTime() < Date.now() - 10 * 60_000) {
            const recovered = await db.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: 'PROCESSING', signingProcessingAt: contract.signingProcessingAt },
                data: { signingStatus: 'ISSUED', signingProcessingAt: null },
            });
            if (recovered.count === 1) contract.signingStatus = 'ISSUED';
        }
        if (!contract || !contract.signingSnapshot || !['SENT', 'ACTIVE'].includes(contract.status) ||
            !contract.signingExpiresAt || new Date(contract.signingExpiresAt).getTime() <= Date.now() ||
            !['ISSUED', 'PROCESSING', 'SIGNED'].includes(contract.signingStatus)) {
            throw new NotFoundError('This signing link is invalid or has expired. Request a new link.', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        return { contract, hash };
    }

    async getPublicSigning(token: string) {
        const { contract } = await this.findBySigningToken(token);
        const snapshot = contract.signingSnapshot as Record<string, unknown>;
        return {
            contract: snapshot,
            company: { name: snapshot.companyName || 'Zodo', logoUrl: snapshot.logoUrl || null },
            recipientEmail: contract.signingRecipientEmail,
            expiresAt: contract.signingExpiresAt,
            signedAt: contract.signedAt,
            signerName: contract.signerName,
            canSign: contract.status === 'SENT' && contract.signingStatus === 'ISSUED',
        };
    }

    async getPublicSigningPdf(token: string) {
        const { contract } = await this.findBySigningToken(token);
        const fileId = contract.signedFileId || contract.sentFileId;
        if (!fileId) throw new ServiceUnavailableError('The contract PDF is not available. Please ask the sender to resend it.');
        return this.readStoredPdf(contract.tenantId, fileId);
    }

    private async appendSignaturePdf(original: Buffer, contract: any, signerName: string, signedAt: Date, documentHash: string) {
        const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
        const sharp = (await import('sharp')).default;
        const pdf = await PDFDocument.load(original);
        const page = pdf.addPage([612, 792]);
        const regular = await pdf.embedFont(StandardFonts.Helvetica);
        const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
        const ink = rgb(25 / 255, 42 / 255, 51 / 255);
        const muted = rgb(98 / 255, 114 / 255, 122 / 255);
        const accents: Array<[number, number, number]> = [[80, 171, 215], [124, 180, 71], [237, 134, 47], [245, 196, 68]];
        accents.forEach(([red, green, blue], index) => page.drawRectangle({ x: index * 153, y: 786, width: 153, height: 6, color: rgb(red / 255, green / 255, blue / 255) }));
        page.drawText(String(contract.companyName || 'Zodo'), { x: 54, y: 730, size: 14, font: bold, color: ink });
        page.drawText('Electronic signature certificate', { x: 54, y: 668, size: 22, font: bold, color: ink });
        page.drawText(`Contract ${String(contract.contractNumber || '')}`, { x: 54, y: 632, size: 12, font: regular, color: muted });
        page.drawText('The signer reviewed the contract and confirmed agreement electronically.', { x: 54, y: 592, size: 11, font: regular, color: ink });
        page.drawText('SIGNED BY', { x: 54, y: 538, size: 10, font: bold, color: muted });
        const fontSize = Math.max(18, Math.min(36, Math.floor(1500 / Math.max(signerName.length, 1))));
        const signatureSvg = `<svg width="1000" height="96" xmlns="http://www.w3.org/2000/svg"><text x="2" y="66" font-family="sans-serif" font-size="${fontSize}" fill="#192a33">${this.escapeHtml(signerName)}</text></svg>`;
        const signatureImage = await pdf.embedPng(await sharp(Buffer.from(signatureSvg)).png().toBuffer());
        page.drawImage(signatureImage, { x: 54, y: 466, width: 500, height: 48 });
        page.drawLine({ start: { x: 54, y: 462 }, end: { x: 558, y: 462 }, thickness: 1, color: rgb(218 / 255, 227 / 255, 232 / 255) });
        page.drawText(`Signed at ${signedAt.toISOString()}`, { x: 54, y: 431, size: 11, font: regular, color: ink });
        page.drawText('Original PDF SHA-256', { x: 54, y: 384, size: 10, font: bold, color: muted });
        page.drawText(documentHash, { x: 54, y: 365, size: 9, font: regular, color: ink });
        page.drawText('A copy of the signed document is stored in the sender\'s CRM Documents.', { x: 54, y: 91, size: 10, font: regular, color: muted });
        pdf.setCreationDate(signedAt);
        pdf.setModificationDate(signedAt);
        const safeNumber = String(contract.contractNumber || 'contract').replace(/[^a-zA-Z0-9._-]/g, '_');
        return { buffer: Buffer.from(await pdf.save()), fileName: `signed-contract-${safeNumber}.pdf` };
    }

    private async saveSignedPdf(contract: any, buffer: Buffer, fileName: string, evidence: Record<string, unknown>) {
        const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
        const existing = await db.file.findFirst({
            where: {
                tenantId: contract.tenantId,
                deletedAt: null,
                documentMetadata: { is: { linkedEntityType: 'Contract', linkedEntityId: contract.id, description: 'Electronically signed contract PDF', metadata: { path: ['signingTokenHash'], equals: contract.signingTokenHash } } },
            },
        });
        if (existing) return existing.id as string;

        const attachMetadata = async (fileId: string) => {
            const categories = await documentsService.categories(contract.tenantId);
            const category = categories.find((entry: any) => String(entry.name).toLowerCase() === 'contracts');
            await documentsService.update(fileId, contract.tenantId, {
                categoryId: category?.id,
                documentType: 'pdf',
                linkedEntityType: 'Contract',
                linkedEntityId: contract.id,
                description: 'Electronically signed contract PDF',
            });
            await db.documentMetadata.updateMany({
                where: { tenantId: contract.tenantId, fileId },
                data: { metadata: { variant: 'signed', ...evidence } },
            });
        };
        const partialFile = await db.file.findFirst({
            where: { tenantId: contract.tenantId, deletedAt: null, checksum, originalName: fileName, clientId: contract.clientId },
        });
        if (partialFile) {
            await attachMetadata(partialFile.id);
            return partialFile.id as string;
        }

        const uploadDir = path.join(config.upload.uploadPath, contract.tenantId);
        await fs.mkdir(uploadDir, { recursive: true });
        const storagePath = path.join(uploadDir, `${crypto.randomUUID()}-${fileName}`);
        await fs.writeFile(storagePath, buffer);
        let registered = false;
        try {
            const saved = await filesService.create(contract.tenantId, {
                name: fileName,
                originalName: fileName,
                mimeType: 'application/pdf',
                size: buffer.length,
                path: storagePath,
                extension: '.pdf',
                checksum,
                clientId: contract.clientId,
                projectId: contract.projectId || null,
                quoteId: contract.quoteId || null,
            });
            registered = true;
            await attachMetadata(saved.id);
            return saved.id;
        } catch (error) {
            if (!registered) await fs.unlink(storagePath).catch(() => undefined);
            throw error;
        }
    }

    async signPublicContract(token: string, signerName: string, ipAddress?: string, userAgent?: string) {
        const { contract, hash } = await this.findBySigningToken(token);
        if (contract.status === 'ACTIVE' && contract.signingStatus === 'SIGNED' && contract.signedFileId) {
            return { signedAt: contract.signedAt, fileId: contract.signedFileId };
        }
        if (contract.status !== 'SENT' || contract.signingStatus !== 'ISSUED') {
            throw new ConflictError('This contract is already being signed or is no longer available.');
        }
        const name = signerName.trim();
        if (contract.signerName && contract.signerName !== name) {
            throw new ConflictError('A different signer already started this request. Ask the sender for a new signing link.');
        }
        const startedAt = new Date();
        const consentAt = contract.signingConsentAt ? new Date(contract.signingConsentAt) : startedAt;
        const claim = await db.contract.updateMany({
            where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: 'ISSUED', signingTokenHash: hash, signingExpiresAt: { gt: startedAt } },
            data: { signingStatus: 'PROCESSING', signingProcessingAt: startedAt, signingConsentAt: consentAt, signerName: name },
        });
        if (claim.count !== 1) throw new ConflictError('This signing link is already in use or has expired.');
        try {
            if (!contract.sentFileId) throw new ServiceUnavailableError('The original contract PDF is missing. Ask the sender to resend the contract.');
            const original = await this.readStoredPdf(contract.tenantId, contract.sentFileId);
            const originalBuffer = original.buffer;
            const documentHash = crypto.createHash('sha256').update(originalBuffer).digest('hex');
            const sourceFile = await db.file.findFirst({
                where: { id: contract.sentFileId, tenantId: contract.tenantId, deletedAt: null },
                select: { checksum: true },
            });
            if (sourceFile?.checksum && sourceFile.checksum !== documentHash) {
                throw new ConflictError('The sent contract PDF failed its integrity check. Contact an administrator before signing.');
            }
            const signedAt = consentAt;
            const signed = await this.appendSignaturePdf(originalBuffer, contract.signingSnapshot, name, signedAt, documentHash);
            const ipHash = ipAddress ? crypto.createHmac('sha256', config.settings.encryptionKey).update(ipAddress).digest('hex') : null;
            const fileId = await this.saveSignedPdf(contract, signed.buffer, signed.fileName, {
                signerName: name,
                signedAt: signedAt.toISOString(),
                originalDocumentSha256: documentHash,
                signingTokenHash: hash,
                signerIpHash: ipHash,
                signerUserAgent: userAgent?.slice(0, 500) || null,
            });
            const signedChecksum = crypto.createHash('sha256').update(signed.buffer).digest('hex');
            await prisma.$transaction(async (tx) => {
                const changed = await tx.contract.updateMany({
                    where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: 'PROCESSING', signingTokenHash: hash },
                    data: {
                        status: 'ACTIVE', signedAt, signerName: name, signedFileId: fileId,
                        signedPdfChecksum: signedChecksum, signerIpHash: ipHash, signerUserAgent: userAgent?.slice(0, 500) || null,
                        signingStatus: 'SIGNED', signingProcessingAt: null,
                    },
                });
                if (changed.count !== 1) throw new ConflictError('Contract changed during signing. Please contact the sender.');
                const updated = await contractsRepository.findById(contract.id, contract.tenantId, tx);
                if (!updated) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
                await this.enqueueStatusEvent(tx, updated, contract.tenantId, 'ACTIVE');
            });
            activityLogger.log({ tenantId: contract.tenantId, entityType: 'Contract', entityId: contract.id, action: 'STATUS_CHANGE', module: 'contracts', description: `Contract signed electronically by ${name}`, metadata: { fileId, originalDocumentSha256: documentHash } });
            return { signedAt, fileId };
        } catch (error) {
            await db.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: 'PROCESSING', signingTokenHash: hash },
                data: { signingStatus: 'ISSUED', signingProcessingAt: null },
            }).catch(() => undefined);
            throw error;
        }
    }

    async saveContractPdfToDocuments(
        tenantId: string,
        contractId: string,
        actorUserId?: string,
        variant: 'sent' | 'signed' = 'sent',
        rendered?: { buffer: Buffer; fileName: string },
    ) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new Error('Contract not found');

        if (variant === 'signed') {
            if (!contract.signedFileId) throw new ConflictError('This contract has no signed document yet. Ask the recipient to use the signing link.');
            return documentsService.get(contract.signedFileId, tenantId);
        }

        const description = 'Contract PDF';
        const { buffer, fileName } = rendered || await this.generatePdf(contractId, tenantId);
        const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
        const existing = await db.file.findFirst({
            where: {
                tenantId,
                deletedAt: null,
                checksum,
                documentMetadata: {
                    is: {
                        linkedEntityType: 'Contract',
                        linkedEntityId: contractId,
                        documentType: 'pdf',
                        description,
                    },
                },
            },
        });
        if (existing) return documentsService.get(existing.id, tenantId);

        const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const uploadDir = path.join(config.upload.uploadPath, tenantId);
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
            checksum,
            clientId: (contract as any).client?.id || (contract as any).clientId || null,
            projectId: (contract as any).projectId || null,
            quoteId: (contract as any).quoteId || null,
        });
        const categories = await documentsService.categories(tenantId);
        const contractsCategory = categories.find((category: any) => String(category.name).toLowerCase() === 'contracts');
        const document = await documentsService.update(saved.id, tenantId, {
            categoryId: contractsCategory?.id,
            documentType: 'pdf',
            linkedEntityType: 'Contract',
            linkedEntityId: contractId,
            description,
        });
        await db.documentMetadata.updateMany({
            where: { tenantId, fileId: saved.id },
            data: {
                metadata: {
                    variant,
                    relatedEntities: {
                        contractId,
                        dealId: (contract as any).projectId || null,
                        projectId: (contract as any).projectId || null,
                        quoteId: (contract as any).quoteId || null,
                        clientId: (contract as any).client?.id || (contract as any).clientId || null,
                        contactId: (contract as any).contactId || null,
                    },
                },
            },
        }).catch(() => null);
        activityLogger.log({
            tenantId,
            entityType: 'Contract',
            entityId: contractId,
            action: 'UPDATE',
            module: 'documents',
            description: 'Saved contract PDF to Documents',
            userId: actorUserId,
            metadata: { fileId: saved.id, variant },
        });
        return document;
    }

    async createInvoiceFromContract(contractId: string, tenantId: string, options?: { dueInDays?: number }) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.kind === 'CONTRACTOR' || !contract.clientId) {
            throw new BadRequestError('Contractor agreements do not create customer invoices.', ErrorCodes.INVALID_INPUT);
        }

        const automationKey = `contract-invoice:${contractId}`;
        const include = { client: true, items: true, payments: true };
        const generated = await db.invoice.findFirst({ where: { tenantId, automationKey }, include });
        if (generated) {
            if (generated.contractId !== contractId) {
                throw new ConflictError('The generated invoice is linked to a different contract. Review the invoice before retrying.');
            }
            return generated;
        }

        const linked = await db.invoice.findMany({
            where: { tenantId, contractId }, orderBy: { createdAt: 'asc' }, take: 2, include,
        });
        // Older contract-signed automation omitted contractId. Claim only an exact, unambiguous draft.
        const legacy = await db.invoice.findMany({
            where: {
                tenantId,
                contractId: null,
                clientId: contract.clientId,
                ...(contract.quoteId && { quoteId: contract.quoteId }),
                ...(contract.projectId && { projectId: contract.projectId }),
                notes: `Draft invoice created from signed contract ${contract.contractNumber}.`,
            },
            take: 2,
            include,
        });
        if (linked.length > 1 || (linked.length > 0 && legacy.length > 0)) {
            throw new ConflictError('Multiple invoices match this contract. Review them before generating another invoice.');
        }
        if (linked.length === 1) return linked[0];
        if (legacy.length > 1) {
            throw new ConflictError('Multiple older draft invoices match this contract. Review them before generating another invoice.');
        }
        if (legacy.length === 1) {
            try {
                const claimed = await db.invoice.updateMany({
                    where: { id: legacy[0].id, tenantId, contractId: null, automationKey: null },
                    data: { contractId, automationKey },
                });
                if (claimed.count === 1) {
                    const adopted = await db.invoice.findFirst({ where: { id: legacy[0].id, tenantId }, include });
                    if (adopted) return adopted;
                    throw new ConflictError('The existing contract invoice changed during linking. Refresh and retry.');
                }
            } catch (error) {
                if ((error as { code?: string })?.code !== 'P2002') throw error;
            }
            const claimedByAnotherWorker = await db.invoice.findFirst({ where: { tenantId, automationKey }, include });
            if (claimedByAnotherWorker) return claimedByAnotherWorker;
            throw new ConflictError('The existing contract invoice changed during linking. Refresh and retry.');
        }

        const quoteItems = Array.isArray((contract as any).quote?.items) ? (contract as any).quote.items : [];
        const items = quoteItems.length > 0
            ? quoteItems.map((item: any, index: number) => ({
                description: item.description || `Contract item ${index + 1}`,
                quantity: Number(item.quantity || 1),
                unitPrice: Number(item.unitPrice || item.rate || 0),
                amount: Number(item.total || item.amount || (Number(item.quantity || 1) * Number(item.unitPrice || item.rate || 0))),
                sortOrder: index,
            }))
            : [{
                description: (contract as any).title || `Contract ${contract.contractNumber}`,
                quantity: 1,
                unitPrice: Number((contract as any).value || 0),
                amount: Number((contract as any).value || 0),
                sortOrder: 0,
            }];

        const dueInDays = options?.dueInDays ?? 30;
        if (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 365) {
            throw new BadRequestError('Invoice due period must be between 0 and 365 days.');
        }
        const dueDate = new Date();
        dueDate.setDate(dueDate.getDate() + dueInDays);
        const quote = (contract as any).quote;
        const discountAmount = Number(quote?.discountAmount || 0);
        const subtotal = quote?.subtotal != null
            ? Number(quote.subtotal)
            : items.reduce((sum: number, item: { amount: number }) => sum + item.amount, 0);
        const taxableSubtotal = Math.max(subtotal - discountAmount, 0);
        const taxRate = Number(quote?.taxRate || (taxableSubtotal > 0 ? (Number(quote?.taxAmount || 0) / taxableSubtotal) * 100 : 0));
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const invoiceNumber = await this.generateInvoiceNumber(tenantId);
            try {
                return await invoicesService.create(tenantId, {
                    invoiceNumber,
                    clientId: (contract as any).clientId,
                    contactId: (contract as any).contactId || undefined,
                    clientEmail: (contract as any).contact?.email || (contract as any).client?.primaryEmail || undefined,
                    clientPhone: (contract as any).client?.primaryPhone || undefined,
                    quoteId: (contract as any).quoteId || undefined,
                    projectId: (contract as any).projectId || undefined,
                    contractId,
                    issueDate: new Date().toISOString(),
                    dueDate: dueDate.toISOString(),
                    currency: (contract as any).currency || 'CAD',
                    taxRate,
                    discountAmount,
                    notes: `Contract: ${contract.contractNumber}`,
                    terms: (contract as any).terms || undefined,
                    items,
                } as any, { automationKey });
            } catch (error) {
                if ((error as { code?: string })?.code !== 'P2002') throw error;
                const winner = await db.invoice.findFirst({ where: { tenantId, automationKey }, include });
                if (winner) return winner;
                if (attempt === 2) throw error;
            }
        }
        throw new ServiceUnavailableError('Unable to create the contract invoice.');
    }

    private async generateInvoiceNumber(tenantId: string): Promise<string> {
        const count = await prisma.invoice.count({ where: { tenantId } });
        let next = count + 1;
        for (let attempt = 0; attempt < 10_000; attempt += 1) {
            const candidate = `INV-${String(next).padStart(5, '0')}`;
            const existing = await prisma.invoice.findFirst({ where: { tenantId, invoiceNumber: candidate }, select: { id: true } });
            if (!existing) return candidate;
            next += 1;
        }
        throw new ServiceUnavailableError('Unable to allocate a unique invoice number.');
    }

    async delete(id: string, tenantId: string) {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.status !== 'DRAFT') {
            throw new ConflictError('Only draft contracts can be deleted. Sent and signed contracts must be retained.');
        }
        await contractsRepository.delete(id, tenantId);
    }
}

export const contractsService = new ContractsService();
