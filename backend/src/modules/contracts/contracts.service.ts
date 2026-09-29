import { ContractStatus, Prisma } from '@prisma/client';
import { contractsRepository } from './contracts.repository';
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
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

const db = prisma as any;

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

    private async loadLogoEmailAttachment(logoUrl: string | null | undefined) {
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
            return {
                filename: `company-logo${extension}`,
                content: await fs.readFile(absolutePath),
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
    }) {
        const { contract, company, recipientName, logoCid } = params;
        const contractNumber = String(contract.contractNumber || contract.id);
        const value = this.formatCurrency(Number(contract.value || 0), contract.currency || 'CAD');
        const startDate = contract.startDate ? new Date(contract.startDate).toLocaleDateString() : '-';
        const endDate = contract.endDate ? new Date(contract.endDate).toLocaleDateString() : '-';
        const logoHtml = logoCid
            ? `<img src="cid:${logoCid}" alt="${this.escapeHtml(company.companyName || 'Company')} logo" style="display:block;margin:0 auto 14px;max-width:150px;max-height:64px;width:auto;height:auto;border:0;outline:none;text-decoration:none;" />`
            : '';
        const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:640px;margin:0 auto;padding:40px 20px;">
  <div style="background:linear-gradient(135deg,#0F766E,#115E59);border-radius:16px 16px 0 0;padding:32px;text-align:center;">
    ${logoHtml}
    <h1 style="margin:0;color:#fff;font-size:24px;font-weight:700;">${this.escapeHtml(company.companyName || 'ZODO CRM')}</h1>
    <p style="margin:8px 0 0;color:rgba(255,255,255,0.88);font-size:14px;">Contract Ready</p>
  </div>
  <div style="background:#fff;padding:32px;border-radius:0 0 16px 16px;box-shadow:0 4px 24px rgba(0,0,0,0.06);">
    <p style="margin:0 0 8px;font-size:16px;color:#0F172A;">Hi ${this.escapeHtml(recipientName)},</p>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.6;">
      Your contract is attached as a PDF. Please review it and contact us if you need any changes before signing.
    </p>
    <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:20px;margin-bottom:24px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr><td style="padding:4px 0;font-size:13px;color:#64748B;">Contract Number</td><td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(contractNumber)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#64748B;">Title</td><td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(contract.title || 'Sales Contract')}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#64748B;">Start Date</td><td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(startDate)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#64748B;">End Date</td><td style="padding:4px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;">${this.escapeHtml(endDate)}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#64748B;">Value</td><td style="padding:4px 0;font-size:18px;color:#0F766E;font-weight:700;text-align:right;">${this.escapeHtml(value)}</td></tr>
      </table>
    </div>
    <p style="margin:0;font-size:13px;color:#64748B;">Thank you,<br>${this.escapeHtml(company.companyName || 'ZODO CRM')}</p>
  </div>
</div>
</body>
</html>`;
        const text = [
            `Hi ${recipientName},`,
            '',
            `Your contract ${contractNumber} is attached as a PDF.`,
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
            DRAFT: ['SENT', 'ACTIVE', 'CANCELLED', 'EXPIRED'],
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

    private async validateContractLinks(tenantId: string, data: Pick<CreateContractDto, 'clientId' | 'contactId' | 'quoteId' | 'projectId'>, clientDb: Prisma.TransactionClient | typeof prisma = prisma) {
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
            const links = await this.validateContractLinks(tenantId, {
                clientId: data.clientId ?? existing.clientId,
                contactId: data.contactId === undefined ? existing.contactId : data.contactId,
                quoteId: data.quoteId === undefined ? existing.quoteId : data.quoteId,
                projectId: data.projectId === undefined ? existing.projectId || undefined : data.projectId,
            }, tx);
            const fields = data.projectId === undefined && !existing.projectId && links.projectId
                ? { ...data, projectId: links.projectId }
                : data;
            if (data.status === 'SENT' && existing.status !== 'SENT') {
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
        const transition = await this.transitionStatus(id, tenantId, status, eventOverrides);
        return transition.contract;
    }

    async send(id: string, tenantId: string, actorUserId?: string, recipientEmailOverride?: string) {
        const existing = await contractsRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (['SENT', 'ACTIVE', 'COMPLETED'].includes(existing.status)) return toContractResponseDto(existing);
        if (['CANCELLED', 'EXPIRED'].includes(existing.status)) {
            throw new BadRequestError('This contract can no longer be sent.', ErrorCodes.INVALID_INPUT);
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

                const recipientEmail = String(recipientEmailOverride || (current as any).contact?.email || (current as any).client?.primaryEmail || '').trim();
                if (!recipientEmail) {
                    throw new BadRequestError('A recipient email is required before sending the contract.', ErrorCodes.INVALID_INPUT);
                }

                const company = await this.getCompanyProfile(tenantId);
                const recipientName = (current as any).contact?.contactName || (current as any).client?.clientName || 'Customer';
                const { buffer, fileName } = await this.generatePdf(id, tenantId);
                const logoAttachment = await this.loadLogoEmailAttachment(company.logoUrl);
                const emailContent = this.buildContractEmailContent({ contract: current, company, recipientName, logoCid: logoAttachment?.cid || null });
                const attachments = [
                    { filename: fileName, content: buffer, contentType: 'application/pdf' },
                    ...(logoAttachment ? [logoAttachment] : []),
                ];
                const delivery = await tenantMailerService.sendTenantEmail({
                    tenantId,
                    useSystemSender: true,
                    preferredUserId: actorUserId,
                    to: recipientEmail,
                    subject: `Contract ${current.contractNumber} from ${company.companyName}`,
                    html: emailContent.html,
                    text: emailContent.text,
                    relatedEntityType: 'Contract',
                    relatedEntityId: id,
                    attachments,
                });
                if (!delivery.sent) {
                    const errorMessage = delivery.error || 'Check the configured SMTP credentials and try again.';
                    if (this.isAuthenticationError(errorMessage)) {
                        throw new BadRequestError(`Contract email delivery failed because the configured SMTP credentials were rejected. ${errorMessage}`, ErrorCodes.INVALID_INPUT);
                    }
                    throw new ServiceUnavailableError(`Contract email delivery failed. ${errorMessage}`);
                }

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
        const transition = await this.transitionStatus(id, tenantId, 'ACTIVE');
        if (transition.changed) {
            activityLogger.log({
                tenantId,
                entityType: 'Contract',
                entityId: id,
                action: 'STATUS_CHANGE',
                module: 'contracts',
                description: `Contract "${transition.contract.contractNumber}" signed`,
                userId: actorUserId,
            });
        }
        return transition.contract;
    }

    async decline(id: string, tenantId: string, actorUserId?: string, reason?: string) {
        const transition = await this.transitionStatus(id, tenantId, 'CANCELLED', { reason });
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

    async generatePdf(id: string, tenantId: string): Promise<{ buffer: Buffer; fileName: string }> {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new Error('Contract not found');

        const { jsPDF } = await import('jspdf');
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
        const margin = 18;
        const pageWidth = doc.internal.pageSize.getWidth();
        let y = 24;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(20);
        doc.text('Contract', margin, y);
        doc.setFontSize(11);
        doc.setFont('helvetica', 'normal');
        doc.text((contract as any).contractNumber || id, pageWidth - margin, y, { align: 'right' });
        y += 14;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.text((contract as any).title || 'Sales Contract', margin, y);
        y += 8;

        const rows = [
            ['Client', (contract as any).client?.clientName || ''],
            ['Status', String((contract as any).status || '')],
            ['Value', `${(contract as any).currency || 'CAD'} ${Number((contract as any).value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
            ['Start Date', new Date((contract as any).startDate).toLocaleDateString()],
            ['End Date', new Date((contract as any).endDate).toLocaleDateString()],
            ['Signed At', (contract as any).signedAt ? new Date((contract as any).signedAt).toLocaleString() : 'Not signed'],
        ];

        doc.setFontSize(10);
        rows.forEach(([label, value]) => {
            doc.setFont('helvetica', 'bold');
            doc.text(`${label}:`, margin, y);
            doc.setFont('helvetica', 'normal');
            doc.text(String(value || '-'), margin + 34, y);
            y += 7;
        });

        const addSection = (title: string, content?: string | null) => {
            if (!content) return;
            y += 4;
            if (y > 250) {
                doc.addPage();
                y = 24;
            }
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(12);
            doc.text(title, margin, y);
            y += 7;
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(10);
            const lines = doc.splitTextToSize(String(content), pageWidth - margin * 2);
            doc.text(lines, margin, y);
            y += lines.length * 5;
        };

        addSection('Description', (contract as any).description);
        addSection('Terms', (contract as any).terms);
        addSection('Notes', (contract as any).notes);

        const buffer = Buffer.from(doc.output('arraybuffer'));
        const contractNumber = String((contract as any).contractNumber || id).replace(/[^a-zA-Z0-9._-]/g, '_');
        return { buffer, fileName: `contract-${contractNumber}.pdf` };
    }

    async saveContractPdfToDocuments(
        tenantId: string,
        contractId: string,
        actorUserId?: string,
        variant: 'sent' | 'signed' = 'sent',
    ) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new Error('Contract not found');

        const description = variant === 'signed' ? 'Signed contract PDF' : 'Contract PDF';
        const existing = await db.file.findFirst({
            where: {
                tenantId,
                deletedAt: null,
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

        const { buffer, fileName } = await this.generatePdf(contractId, tenantId);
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
            description: `Saved ${variant === 'signed' ? 'signed ' : ''}contract PDF to Documents`,
            userId: actorUserId,
            metadata: { fileId: saved.id, variant },
        });
        return document;
    }

    async createInvoiceFromContract(contractId: string, tenantId: string, options?: { dueInDays?: number }) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);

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
        await contractsRepository.delete(id, tenantId);
    }
}

export const contractsService = new ContractsService();
