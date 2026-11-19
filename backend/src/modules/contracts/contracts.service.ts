import { ContractStatus, Prisma } from '@prisma/client';
import { contractsRepository } from './contracts.repository';
import { sendableContractDesignSchema, uploadedContractPdfSchema, withoutEmptyImportedContractSections, type ContractRichTextNode, type UploadedContractPdf } from './contract-design.schema';
import { renderContractRichTextPdf } from './contract-rich-text-pdf';
import type { PublicVisualSignature } from './contract-signature.schema';
import { CreateContractDto, UpdateContractDto, ContractQueryDto, toContractResponseDto } from './contracts.dto';
import { prisma } from '../../config/database';
import { config } from '../../config';
import { documentsService } from '../documents/documents.service';
import { filesService } from '../files/files.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { AutomationSideEffectUncertainError, automationIdempotencyService } from '../automation/automation-idempotency.service';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { eventBus } from '../../common/events/event-bus';
import { BadRequestError, ConflictError, NotFoundError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { invoicesService } from '../invoices/invoices.service';
import { decryptSecret, encryptSecret } from '../../common/utils/secret-crypto';
import { resolveTenantUploadPath } from '../files/file-storage-path';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { z } from 'zod';
import { addRecipientInitials, recipientInitials } from './recipient-initials';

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
    private signingHandlersInitialized = false;

    initializeSigningHandlers() {
        if (this.signingHandlersInitialized) return;
        this.signingHandlersInitialized = true;
        eventBus.on('contract.customerSigned', (event) => this.emailOwnerForSignature(event.tenantId, event.contractId), 'contracts.email-owner-for-signature');
        eventBus.on('contract.signed', (event) => this.emailFinalSignedCopies(event.tenantId, event.contractId), 'contracts.email-final-signed-copies');
        eventBus.on('contract.declined', (event) => this.emailDeclineNotice(event.tenantId, event.contractId), 'contracts.email-decline-notice');
    }

    private async sendSigningEmail(tenantId: string, contract: any, recipient: string, subject: string, message: string, fileId: string, signingLink?: string) {
        const company = await this.getCompanyProfile(tenantId);
        const { buffer, fileName } = await this.readStoredPdf(tenantId, fileId);
        const logo = await this.loadLogoEmailAttachment(company.logoUrl, tenantId);
        const html = `<div style="font-family:Arial,sans-serif;background:#f1f6f9;padding:24px;color:#192a33"><div style="max-width:620px;margin:auto;background:#fff;border:1px solid #dae3e8"><div style="padding:22px">${logo ? `<img alt="${this.escapeHtml(company.companyName)}" src="cid:${logo.cid}" style="display:block;max-width:180px;max-height:56px;margin-bottom:12px"/>` : ''}<strong>${this.escapeHtml(company.companyName)}</strong></div><div style="height:5px;background:linear-gradient(to right,#50abd7 25%,#7cb447 25%,#7cb447 50%,#ed862f 50%,#ed862f 75%,#f5c444 75%)"></div><div style="padding:28px"><h1 style="font-size:22px">${this.escapeHtml(subject)}</h1><p style="line-height:1.6">${this.escapeHtml(message)}</p>${signingLink ? `<p><a href="${this.escapeHtml(signingLink)}" style="display:inline-block;background:#377fa8;color:#fff;padding:12px 18px;text-decoration:none">Review and sign contract</a></p><p style="overflow-wrap:anywhere;font-size:12px">${this.escapeHtml(signingLink)}</p>` : ''}<p style="font-size:12px;color:#62727a">Contract ${this.escapeHtml(contract.contractNumber)} is attached as a PDF.</p></div></div></div>`;
        const delivery = await tenantMailerService.sendTenantEmail({
            tenantId, useSystemSender: true, preferredUserId: contract.ownerSignerUserId || undefined,
            to: recipient, subject, html,
            text: `${company.companyName}\n\n${message}\n${signingLink ? `Review and sign: ${signingLink}\n` : ''}\nContract ${contract.contractNumber} is attached.`,
            relatedEntityType: 'Contract', relatedEntityId: contract.id,
            attachments: [{ filename: fileName, content: buffer, contentType: 'application/pdf' }, ...(logo ? [logo] : [])],
        });
        if (!delivery.sent) throw new ServiceUnavailableError(`Contract email delivery failed. ${delivery.error || 'Check the tenant mail settings.'}`);
    }

    private async recordAcceptedEmail(tenantId: string, contractId: string, where: Record<string, unknown>, field: string) {
        try {
            const recorded = await db.contract.updateMany({
                where: { id: contractId, tenantId, ...where }, data: { [field]: new Date() },
            });
            if (recorded.count !== 1) throw new Error('Contract changed before the email receipt was recorded');
        } catch {
            throw new AutomationSideEffectUncertainError(
                `Contract email was accepted by SMTP, but ${field} could not be recorded. Verify delivery before retrying.`,
            );
        }
    }

    async emailOwnerForSignature(tenantId: string, contractId: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId, status: 'SENT' } });
        if (!contract?.customerSignedAt || !contract.customerSignedFileId || !contract.ownerSignerEmail || !contract.ownerSigningTokenEncrypted) {
            throw new ConflictError('Customer signature or company signer is missing. Review this contract before emailing the owner.');
        }
        if (contract.ownerSigningEmailSentAt) return;
        await this.resolveOwnerSigner(tenantId, contract.signingRecipientEmail || '', contract.ownerSignerEmail);
        const token = decryptSecret(contract.ownerSigningTokenEncrypted);
        if (!token) throw new ServiceUnavailableError('The company signing link is unavailable. Review the contract.');
        const key = automationIdempotencyService.buildKey(tenantId, 'contract.customerSigned', 'Contract', contractId, 'owner-signature-email');
        const attempt = await automationIdempotencyService.runOnce(tenantId, key,
            { eventName: 'contract.customerSigned', entityType: 'Contract', entityId: contractId, actionType: 'email' },
            async () => {
                await this.sendSigningEmail(tenantId, contract, contract.ownerSignerEmail,
                    `Company signature requested for ${contract.contractNumber}`,
                    'The customer has signed this contract. Review the attached customer-signed copy, then add your company signature using the private link.',
                    contract.customerSignedFileId, this.signingUrl(token));
                await this.recordAcceptedEmail(tenantId, contractId, { ownerSigningTokenHash: contract.ownerSigningTokenHash }, 'ownerSigningEmailSentAt');
            });
        if (!attempt.executed && attempt.skippedReason !== 'duplicate') throw new ConflictError('Company signing email is still processing or needs review.');
    }

    async resendOwnerSigningLink(contractId: string, tenantId: string, requestId?: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId } });
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.status !== 'SENT' || !contract.customerSignedAt || !contract.customerSignedFileId || contract.ownerSignedAt) {
            throw new ConflictError('Only customer-signed contracts awaiting the company signature can be resent.');
        }
        if (!contract.ownerSigningEmailSentAt) {
            throw new ConflictError('The first company signing invitation is still processing or needs review. Wait for delivery before resending.');
        }
        const uncertainDelivery = await db.automationIdempotencyKey.findFirst({
            where: { tenantId, entityType: 'Contract', entityId: contractId, eventName: 'contract.customerSigned', status: 'NEEDS_REVIEW' },
            select: { id: true },
        });
        if (uncertainDelivery) throw new ConflictError('The company signing invitation needs review before it can be resent.');
        await this.resolveOwnerSigner(tenantId, contract.signingRecipientEmail || '', contract.ownerSignerEmail);
        const bucket = Math.floor(Date.now() / 60_000);
        const key = automationIdempotencyService.buildKey(tenantId, 'contract.ownerResend', 'Contract', contractId,
            `email-request:${requestId || bucket}`);
        const attempt = await automationIdempotencyService.runOnce(tenantId, key,
            { eventName: 'contract.ownerResend', entityType: 'Contract', entityId: contractId, actionType: 'email' },
            async () => {
                let token = decryptSecret(contract.ownerSigningTokenEncrypted);
                if (!token || !contract.ownerSigningExpiresAt || new Date(contract.ownerSigningExpiresAt).getTime() <= Date.now()) {
                    token = crypto.randomBytes(32).toString('base64url');
                    const changed = await db.contract.updateMany({
                        where: { id: contractId, tenantId, status: 'SENT', customerSignedAt: contract.customerSignedAt,
                            signingStatus: { in: ['OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'] },
                            ownerSigningTokenHash: contract.ownerSigningTokenHash },
                        data: { ownerSigningTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
                            ownerSigningTokenEncrypted: encryptSecret(token),
                            ownerSigningExpiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
                            signingStatus: 'OWNER_ISSUED' },
                    });
                    if (changed.count !== 1) throw new ConflictError('Company signing request changed. Refresh and retry.');
                }
                await this.sendSigningEmail(tenantId, contract, contract.ownerSignerEmail,
                    `Company signature requested for ${contract.contractNumber}`,
                    'The customer has signed this contract. Review the attached customer-signed copy and sign using the private link.',
                    contract.customerSignedFileId, this.signingUrl(token));
                await this.recordAcceptedEmail(tenantId, contractId,
                    { status: 'SENT', ownerSigningTokenHash: crypto.createHash('sha256').update(token).digest('hex') },
                    'ownerSigningEmailSentAt');
            });
        if (!attempt.executed && attempt.skippedReason !== 'duplicate') throw new ConflictError('Company signing email is still processing or needs review.');
        return this.getById(contractId, tenantId);
    }

    async emailFinalSignedCopies(tenantId: string, contractId: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId, status: 'ACTIVE', signingStatus: 'SIGNED' } });
        if (!contract?.ownerSignedAt || !contract.signedFileId) return;
        for (const [recipient, field, role] of [
            [contract.signingRecipientEmail, 'finalCustomerEmailSentAt', 'customer'],
            [contract.ownerSignerEmail, 'finalOwnerEmailSentAt', 'owner'],
        ] as const) {
            if (!recipient || contract[field]) continue;
            const key = automationIdempotencyService.buildKey(tenantId, 'contract.signed', 'Contract', contractId, `final-pdf-email:${role}`);
            const attempt = await automationIdempotencyService.runOnce(tenantId, key,
                { eventName: 'contract.signed', entityType: 'Contract', entityId: contractId, actionType: 'email' },
                async () => {
                    await this.sendSigningEmail(tenantId, contract, recipient,
                        `Fully signed contract ${contract.contractNumber}`,
                        'Both parties have signed the contract. The final signed PDF is attached for your records.', contract.signedFileId);
                    await this.recordAcceptedEmail(tenantId, contractId, { signedFileId: contract.signedFileId }, field);
                });
            if (!attempt.executed && attempt.skippedReason !== 'duplicate') throw new ConflictError(`Final contract email for ${role} is still processing or needs review.`);
        }
    }

    async emailDeclineNotice(tenantId: string, contractId: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId, status: 'CANCELLED', signingStatus: 'DECLINED' } });
        if (!contract?.declinedAt) return;
        const recipient = contract.declinedByRole === 'CUSTOMER' ? contract.ownerSignerEmail : contract.signingRecipientEmail;
        if (!recipient) return;
        const key = automationIdempotencyService.buildKey(tenantId, 'contract.declined', 'Contract', contractId, `email:${recipient.toLowerCase()}`);
        const attempt = await automationIdempotencyService.runOnce(tenantId, key,
            { eventName: 'contract.declined', entityType: 'Contract', entityId: contractId, actionType: 'email' },
            async () => {
                const company = await this.getCompanyProfile(tenantId);
                const reason = contract.declineReason ? ` Reason: ${contract.declineReason}` : '';
                const message = `Contract ${contract.contractNumber} was declined on ${new Date(contract.declinedAt).toISOString()}.${reason} No further signatures can be added.`;
                const delivery = await tenantMailerService.sendTenantEmail({
                    tenantId, useSystemSender: true, preferredUserId: contract.ownerSignerUserId || undefined,
                    to: recipient, subject: `Contract ${contract.contractNumber} declined`,
                    html: `<p>${this.escapeHtml(company.companyName)}: ${this.escapeHtml(message)}</p>`,
                    text: `${company.companyName}\n\n${message}`,
                    relatedEntityType: 'Contract', relatedEntityId: contractId,
                });
                if (!delivery.sent) throw new ServiceUnavailableError(`Contract decline email failed. ${delivery.error || 'Check mail settings.'}`);
            });
        if (!attempt.executed && attempt.skippedReason !== 'duplicate') throw new ConflictError('Contract decline email needs review.');
    }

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
        const value = contract.showValue === false ? null : this.formatCurrency(Number(contract.value || 0), contract.currency || 'CAD');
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
          ${value ? `<p style="margin:0;font-size:16px;font-weight:700;color:#377FA8;">${this.escapeHtml(value)}</p>` : ''}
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
            ...(value ? [`Value: ${value}`] : []),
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
        const uploaded = uploadedContractPdfSchema.safeParse(contract.design);
        if (uploaded.success) {
            if (!uploaded.data.recipient) throw new BadRequestError('Add recipient initials and preview the PDF before sending.', ErrorCodes.INVALID_INPUT);
            return;
        }
        if (contract.showValue === false && JSON.stringify(contract.design).includes('{{contract.value}}')) {
            throw new BadRequestError('Remove the contract value field from the document or enable a structured contract value.', ErrorCodes.INVALID_INPUT);
        }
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
                declinedByRole: typeof overrides.declinedByRole === 'string' ? overrides.declinedByRole : undefined,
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
                value: contract.showValue && contract.value ? Number(contract.value) : undefined,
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

    async getMany(tenantId: string, query: ContractQueryDto, accessWhere?: Record<string, unknown>) {
        const { data, total } = await contractsRepository.findMany(tenantId, query, accessWhere);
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
            if (data.status === 'CANCELLED') {
                throw new BadRequestError('Use the decline action to record who declined the contract.', ErrorCodes.INVALID_INPUT);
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

    async uploadReadyPdf(id: string, tenantId: string, file?: Express.Multer.File, actorUserId?: string) {
        if (!file?.buffer?.length || file.buffer.length > 10 * 1024 * 1024 || !file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
            throw new BadRequestError('Upload a valid PDF contract of 10 MB or less.', ErrorCodes.INVALID_INPUT);
        }
        try {
            const { PDFDocument } = await import('pdf-lib');
            const pdf = await PDFDocument.load(file.buffer);
            if (pdf.getPageCount() < 1) throw new Error('PDF has no pages');
        } catch {
            throw new BadRequestError('The PDF cannot be opened. Upload an unencrypted, valid PDF.', ErrorCodes.INVALID_INPUT);
        }
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.status !== 'DRAFT' || contract.signingStatus || contract.signingTokenHash) {
            throw new ConflictError('Only an unsigned draft can receive a replacement PDF.');
        }
        const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');
        const currentPdf = uploadedContractPdfSchema.safeParse(contract.design);
        if (currentPdf.success && currentPdf.data.checksum === checksum) {
            try {
                await this.readUploadedContractPdf(tenantId, id, currentPdf.data);
                return toContractResponseDto(contract);
            } catch (error) {
                if (!(error instanceof ServiceUnavailableError)) throw error;
            }
        }
        const safeName = path.basename(file.originalname || 'contract.pdf').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 251);
        const fileName = safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName || 'contract'}.pdf`;
        const document = await this.saveContractPdfToDocuments(tenantId, id, actorUserId, 'uploaded', { buffer: file.buffer, fileName });
        const design: UploadedContractPdf = { version: 2, sourceFileId: document.id, fileName, checksum };
        const changed = await db.contract.updateMany({
            where: { id, tenantId, status: 'DRAFT', updatedAt: contract.updatedAt, signingStatus: null, signingTokenHash: null },
            data: { design },
        });
        if (changed.count !== 1) throw new ConflictError('Contract changed while uploading. Refresh and try again.');
        return this.getById(id, tenantId);
    }

    async prepareReadyPdf(id: string, tenantId: string, input: { recipientName: string; recipientEmail: string; side: 'left' | 'right' }, actorUserId?: string) {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.status !== 'DRAFT' || contract.signingStatus || contract.signingTokenHash) throw new ConflictError('Only an unsigned draft can be prepared.');
        const uploaded = uploadedContractPdfSchema.safeParse(contract.design);
        if (!uploaded.success) throw new BadRequestError('Upload a ready-made PDF first.', ErrorCodes.INVALID_INPUT);
        const name = input.recipientName.trim().replace(/\s+/g, ' ');
        const email = input.recipientEmail.trim().toLowerCase();
        if (name.length < 2 || name.length > 200 || !z.string().email().safeParse(email).success || !['left', 'right'].includes(input.side)) {
            throw new BadRequestError('Enter a valid recipient name, email, and footer side.', ErrorCodes.INVALID_INPUT);
        }
        const source = await this.readUploadedContractPdf(tenantId, id, uploaded.data);
        const initials = recipientInitials(name);
        const prepared = await addRecipientInitials(source.buffer, name, input.side).catch(() => {
            throw new BadRequestError('This PDF cannot fit recipient initials. Use another PDF or footer side.', ErrorCodes.INVALID_INPUT);
        });
        const checksum = crypto.createHash('sha256').update(prepared).digest('hex');
        const current = uploaded.data.recipient;
        if (current?.name === name && current.email === email && current.side === input.side && current.preparedChecksum === checksum) {
            await this.readStoredPdf(tenantId, current.preparedFileId);
            return toContractResponseDto(contract);
        }
        const fileName = `initialed-${source.fileName.slice(0, 180)}`;
        const document = await this.saveContractPdfToDocuments(tenantId, id, actorUserId, 'sent', { buffer: prepared, fileName });
        const design: UploadedContractPdf = { ...uploaded.data, recipient: { name, email, initials, side: input.side, preparedFileId: document.id, preparedChecksum: checksum } };
        const changed = await db.contract.updateMany({
            where: { id, tenantId, status: 'DRAFT', updatedAt: contract.updatedAt, signingStatus: null, signingTokenHash: null },
            data: { design },
        });
        if (changed.count !== 1) throw new ConflictError('Contract changed while preparing the PDF. Refresh and try again.');
        return this.getById(id, tenantId);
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
        if (status === 'CANCELLED') return this.decline(id, tenantId, actorUserId, typeof eventOverrides.reason === 'string' ? eventOverrides.reason : undefined);
        const transition = await this.transitionStatus(id, tenantId, status, eventOverrides);
        if (status === 'EXPIRED') {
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
            showValue: contract.showValue !== false,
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

    private async resolveOwnerSigner(tenantId: string, recipientEmail: string, requestedOwnerEmail?: string) {
        const requested = requestedOwnerEmail?.trim();
        const fallback = requested ? null : await prisma.employee.findFirst({
            where: { tenantId, isActive: true, role: { tenantId, name: 'Owner', isSystemRole: true }, user: { status: 'ACTIVE' } },
            orderBy: { createdAt: 'asc' },
            select: { userId: true, user: { select: { email: true } } },
        });
        const email = requested || fallback?.user.email?.trim();
        if (!email || !z.string().email().safeParse(email).success) {
            throw new BadRequestError('Enter a valid company signer email before sending contracts.');
        }
        if (email.toLowerCase() === recipientEmail.toLowerCase()) {
            throw new BadRequestError('The customer signer and company Owner must use different email addresses.');
        }
        return { userId: requested ? null : fallback?.userId || null, email };
    }

    async getSigningUrlForTenant(tenantId: string, contractId: string) {
        const contract = await db.contract.findFirst({ where: { id: contractId, tenantId, status: 'SENT' }, select: { signingTokenEncrypted: true, signingExpiresAt: true, signingStatus: true } });
        const token = decryptSecret(contract?.signingTokenEncrypted);
        if (!token || !['ISSUED', 'OPENED', 'VIEWED'].includes(String(contract?.signingStatus)) || !contract.signingExpiresAt || new Date(contract.signingExpiresAt).getTime() <= Date.now()) {
            throw new ConflictError('Contract signing link is unavailable or expired. Resend the contract before sending a reminder.');
        }
        return this.signingUrl(token);
    }

    private async prepareSigningLink(contract: any, tenantId: string, recipientEmail: string, owner: { userId: string | null; email: string }) {
        const existingToken = decryptSecret(contract.signingTokenEncrypted);
        if (existingToken && contract.signingTokenHash && contract.signingExpiresAt &&
            new Date(contract.signingExpiresAt).getTime() > Date.now() && contract.signingRecipientEmail === recipientEmail &&
            contract.ownerSignerEmail?.toLowerCase() === owner.email.toLowerCase() &&
            ['ISSUED', 'OPENED', 'VIEWED'].includes(contract.signingStatus)) {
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
                ownerSignerUserId: owner.userId,
                ownerSignerEmail: owner.email,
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

    private async deliverContractEmail(contract: any, tenantId: string, recipientEmail: string, actorUserId?: string, ownerEmail?: string) {
        if (contract.customerSignedAt) throw new ConflictError('The customer has already signed. The contract is awaiting the company signature.');
        const owner = await this.resolveOwnerSigner(tenantId, recipientEmail, ownerEmail);
        if (contract.signingEmailSentAt && contract.ownerSignerEmail && contract.ownerSignerEmail.toLowerCase() !== owner.email.toLowerCase()) {
            throw new ConflictError('A sent contract cannot be reassigned to another company Owner. Create a new draft.');
        }
        const { token, snapshot } = await this.prepareSigningLink(contract, tenantId, recipientEmail, owner);
        const company = await this.getCompanyProfile(tenantId);
        const recipientName = contract.contact?.contactName || contract.client?.clientName || 'Customer';
        const uploaded = uploadedContractPdfSchema.safeParse(snapshot.design);
        const { buffer, fileName } = contract.sentFileId && contract.signingSnapshot
            ? await this.readStoredPdf(tenantId, contract.sentFileId)
            : uploaded.success
                ? await this.readPreparedContractPdf(tenantId, contract.id, uploaded.data)
                : await this.renderContractPdf(snapshot, undefined, tenantId);
        const sentFileId = contract.sentFileId && contract.signingSnapshot
            ? contract.sentFileId
            : uploaded.success
                ? uploaded.data.recipient!.preparedFileId
            : (await this.saveContractPdfToDocuments(tenantId, contract.id, actorUserId, 'sent', { buffer, fileName })).id;
        const stored = await db.contract.updateMany({
            where: { id: contract.id, tenantId, status: contract.status, signingStatus: { in: ['ISSUED', 'OPENED', 'VIEWED'] }, signingTokenHash: crypto.createHash('sha256').update(token).digest('hex') },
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
        await this.recordAcceptedEmail(tenantId, contract.id,
            { signingTokenHash: crypto.createHash('sha256').update(token).digest('hex') }, 'signingEmailSentAt');
        return { delivery, recipientEmail };
    }

    private async validateDraftSend(contract: any, tenantId: string, recipientEmailOverride?: string, ownerEmailOverride?: string) {
        this.assertDesignReadyToSend(contract);
        const uploaded = uploadedContractPdfSchema.safeParse(contract.design);
        const recipientEmail = String(contract.signingEmailSentAt
            ? contract.signingRecipientEmail
            : recipientEmailOverride || contract.contact?.email || contract.client?.primaryEmail || '').trim();
        if (!recipientEmail) throw new BadRequestError('A recipient email is required before sending the contract.', ErrorCodes.INVALID_INPUT);
        if (uploaded.success && uploaded.data.recipient?.email !== recipientEmail.toLowerCase()) {
            throw new ConflictError('Recipient changed. Preview a new initialed PDF before sending.');
        }
        if (contract.signingEmailSentAt) {
            if (recipientEmailOverride && recipientEmailOverride.trim().toLowerCase() !== recipientEmail.toLowerCase()) {
                throw new ConflictError('The contract email was already accepted for another recipient. Finish that send before changing the recipient.');
            }
            if (ownerEmailOverride && ownerEmailOverride.trim().toLowerCase() !== String(contract.ownerSignerEmail || '').toLowerCase()) {
                throw new ConflictError('The contract email was already accepted for another company Owner. Finish that send before changing the signer.');
            }
            if (!contract.signingTokenHash || !contract.sentFileId) {
                throw new ConflictError('Contract delivery needs review: the signing link or PDF is missing.');
            }
        } else {
            await this.resolveOwnerSigner(tenantId, recipientEmail, ownerEmailOverride);
        }
        return recipientEmail;
    }

    private async releaseExhaustedSafeSendFailure(tenantId: string, id: string, key: string) {
        const failed = await db.automationIdempotencyKey.findFirst({
            where: { tenantId, key, status: 'FAILED' },
            select: { id: true, retryCount: true, error: true },
        });
        const message = String(failed?.error || '');
        const knownPreDeliveryFailure = [
            'A recipient email is required before sending the contract.',
            'Company signer email must belong to an active Owner in this workspace.',
            'Assign an active tenant Owner with an email before sending contracts.',
            'Enter a valid company signer email before sending contracts.',
            'The customer signer and company Owner must use different email addresses.',
            'Remove the contract value field from the document or enable a structured contract value.',
        ].includes(message) || message.startsWith('Contract email delivery failed because the configured SMTP credentials were rejected.');
        if (!failed) return false;

        const current = await contractsRepository.findById(id, tenantId);
        if (!current || current.status !== 'DRAFT') return false;
        const acceptedEmailCanFinishWithoutResending = Boolean(current.signingEmailSentAt && current.signingTokenHash && current.sentFileId);
        if (!acceptedEmailCanFinishWithoutResending && !knownPreDeliveryFailure) return false;
        const reset = await db.automationIdempotencyKey.updateMany({
            where: { id: failed.id, tenantId, key, status: 'FAILED', retryCount: failed.retryCount, error: failed.error },
            data: { retryCount: 0 },
        });
        if (reset.count !== 1) return false;
        activityLogger.log({
            tenantId, entityType: 'Contract', entityId: id, action: 'UPDATE', module: 'contracts',
            description: acceptedEmailCanFinishWithoutResending
                ? 'Recovered a failed contract status update without resending the accepted email.'
                : 'Recovered a failed pre-delivery contract send after the request was corrected.',
            metadata: { idempotencyKey: key, previousRetryCount: failed.retryCount, emailAlreadyAccepted: acceptedEmailCanFinishWithoutResending },
        });
        return true;
    }

    async send(id: string, tenantId: string, actorUserId?: string, recipientEmailOverride?: string, requestId?: string, ownerEmailOverride?: string) {
        const existing = await contractsRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (['ACTIVE', 'COMPLETED'].includes(existing.status)) return toContractResponseDto(existing);
        if (['CANCELLED', 'EXPIRED'].includes(existing.status)) {
            throw new BadRequestError('This contract can no longer be sent.', ErrorCodes.INVALID_INPUT);
        }

        if (existing.status === 'SENT') {
            if (existing.customerSignedAt) throw new ConflictError('The customer has signed; the company signature is now required.');
            this.assertDesignReadyToSend(existing);
            const recipientEmail = String(recipientEmailOverride || existing.signingRecipientEmail || existing.contact?.email || existing.client?.primaryEmail || '').trim();
            if (!recipientEmail) throw new BadRequestError('A recipient email is required before sending the contract.', ErrorCodes.INVALID_INPUT);
            if (existing.signingRecipientEmail && recipientEmail.toLowerCase() !== existing.signingRecipientEmail.toLowerCase()) {
                throw new BadRequestError('A sent contract cannot be reassigned to another recipient. Create a new draft for that person.', ErrorCodes.INVALID_INPUT);
            }
            if (ownerEmailOverride && existing.ownerSignerEmail && ownerEmailOverride.trim().toLowerCase() !== existing.ownerSignerEmail.toLowerCase()) {
                throw new BadRequestError('A sent contract cannot be reassigned to another company Owner. Create a new draft.', ErrorCodes.INVALID_INPUT);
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
                    await this.deliverContractEmail(existing, tenantId, recipientEmail, actorUserId, ownerEmailOverride || existing.ownerSignerEmail || undefined);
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

        await this.validateDraftSend(existing, tenantId, recipientEmailOverride, ownerEmailOverride);
        const key = automationIdempotencyService.buildKey(tenantId, 'contract.send', 'Contract', id, 'email');
        const runDelivery = () => automationIdempotencyService.runOnce(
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
                const recipientEmail = await this.validateDraftSend(current, tenantId, recipientEmailOverride, ownerEmailOverride);
                const delivery = current.signingEmailSentAt
                    ? { senderEmail: undefined }
                    : (await this.deliverContractEmail(current, tenantId, recipientEmail, actorUserId, ownerEmailOverride)).delivery;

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
        let deliveryAttempt = await runDelivery();
        if (!deliveryAttempt.executed && deliveryAttempt.skippedReason === 'max_retries') {
            if (!await this.releaseExhaustedSafeSendFailure(tenantId, id, key)) {
                throw new ConflictError('Contract delivery retry limit reached. Review the failed send before trying again.');
            }
            deliveryAttempt = await runDelivery();
        }
        if (deliveryAttempt.executed && deliveryAttempt.result) return deliveryAttempt.result;
        const latest = await contractsRepository.findById(id, tenantId);
        if (latest && ['SENT', 'ACTIVE', 'COMPLETED'].includes(latest.status)) return toContractResponseDto(latest);
        throw new ConflictError(deliveryAttempt.skippedReason === 'in_progress'
            ? 'Contract delivery is already in progress. Wait a moment and refresh.'
            : 'Contract delivery needs review before retrying.', ErrorCodes.INVALID_INPUT);
    }

    async sign(id: string, tenantId: string, actorUserId?: string) {
        void id; void tenantId; void actorUserId;
        throw new BadRequestError('The recipient must sign through the secure signing link.', ErrorCodes.INVALID_INPUT);
    }

    private async declineRecord(contract: any, role: 'CUSTOMER' | 'OWNER' | 'TEAM', reason?: string, actorUserId?: string, tokenHash?: string) {
        if (!['DRAFT', 'SENT'].includes(contract.status) || (contract.status === 'DRAFT' && role !== 'TEAM')) {
            throw new ConflictError('This contract can no longer be declined.');
        }
        const ready = ['ISSUED', 'OPENED', 'VIEWED', 'OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'];
        if (contract.status === 'SENT' && !ready.includes(contract.signingStatus)) {
            throw new ConflictError('Signing is in progress. Refresh and try again.');
        }
        const normalizedReason = reason?.trim() || null;
        if (normalizedReason && normalizedReason.length > 1000) throw new BadRequestError('Decline reason must be 1000 characters or fewer.');
        const declinedAt = new Date();
        const result = await prisma.$transaction(async (tx) => {
            const changed = await tx.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: contract.status,
                    signingStatus: contract.status === 'DRAFT' ? (contract.signingStatus || null) : { in: ready },
                    ...(tokenHash ? { [role === 'OWNER' ? 'ownerSigningTokenHash' : 'signingTokenHash']: tokenHash } : {}),
                },
                data: { status: 'CANCELLED', signingStatus: 'DECLINED', declinedAt, declinedByRole: role,
                    declinedByEmail: role === 'CUSTOMER' ? contract.signingRecipientEmail : role === 'OWNER' ? contract.ownerSignerEmail : null,
                    declinedByUserId: actorUserId || null, declineReason: normalizedReason,
                    signingTokenEncrypted: null, ownerSigningTokenEncrypted: null, signingProcessingAt: null },
            });
            if (changed.count !== 1) throw new ConflictError('Contract changed while declining. Refresh and try again.');
            const updated = await contractsRepository.findById(contract.id, contract.tenantId, tx);
            if (!updated) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
            await tx.salesReminderSchedule.updateMany({
                where: { tenantId: contract.tenantId, entityType: 'Contract', entityId: contract.id, status: 'SCHEDULED' },
                data: { status: 'CANCELLED', cancelledAt: declinedAt },
            });
            await this.enqueueStatusEvent(tx, updated, contract.tenantId, 'CANCELLED', { reason: normalizedReason, declinedByRole: role });
            return toContractResponseDto(updated);
        });
        activityLogger.log({ tenantId: contract.tenantId, entityType: 'Contract', entityId: contract.id,
            action: 'STATUS_CHANGE', module: 'contracts',
            description: `Contract "${contract.contractNumber}" declined by ${role.toLowerCase()}${normalizedReason ? `: ${normalizedReason}` : ''}`,
            userId: actorUserId, metadata: { declinedAt, declinedByRole: role,
                declinedByEmail: role === 'CUSTOMER' ? contract.signingRecipientEmail : role === 'OWNER' ? contract.ownerSignerEmail : null,
                reason: normalizedReason } });
        return result;
    }

    async decline(id: string, tenantId: string, actorUserId?: string, reason?: string) {
        const contract = await contractsRepository.findById(id, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.status === 'CANCELLED') return toContractResponseDto(contract);
        return this.declineRecord(contract, 'TEAM', reason, actorUserId);
    }

    async declinePublicContract(token: string, reason?: string) {
        const { contract, hash, role } = await this.findBySigningToken(token);
        if (contract.status === 'CANCELLED' && contract.signingStatus === 'DECLINED') {
            return { declinedAt: contract.declinedAt, declinedByRole: contract.declinedByRole, declineReason: contract.declineReason };
        }
        const updated = await this.declineRecord(contract, role === 'owner' ? 'OWNER' : 'CUSTOMER', reason, undefined, hash);
        return { declinedAt: updated.declinedAt, declinedByRole: updated.declinedByRole, declineReason: updated.declineReason };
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
            ...(contract.showValue === false ? [] : [['Value', `${contract.currency || 'CAD'} ${Number(contract.value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`]]),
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
                'contract.value': contract.showValue === false ? '' : this.formatCurrency(Number(contract.value || 0), contract.currency || 'CAD'),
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
        if (contract.status === 'CANCELLED' && contract.customerSignedFileId) {
            return this.readStoredPdf(tenantId, contract.customerSignedFileId);
        }
        if (contract.status !== 'DRAFT') {
            if (contract.sentFileId) return this.readStoredPdf(tenantId, contract.sentFileId);
            throw new ServiceUnavailableError('The sent contract PDF is missing. Review its Documents before proceeding.');
        }
        const uploaded = uploadedContractPdfSchema.safeParse(contract.design);
        if (uploaded.success) return uploaded.data.recipient
            ? this.readPreparedContractPdf(tenantId, id, uploaded.data)
            : this.readUploadedContractPdf(tenantId, id, uploaded.data);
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

    private async readUploadedContractPdf(tenantId: string, contractId: string, design: UploadedContractPdf) {
        const source = await db.file.findFirst({
            where: { id: design.sourceFileId, tenantId, deletedAt: null, mimeType: 'application/pdf',
                documentMetadata: { is: { tenantId, linkedEntityType: 'Contract', linkedEntityId: contractId } } },
            select: { checksum: true },
        });
        if (!source || source.checksum !== design.checksum) {
            throw new ServiceUnavailableError('The uploaded contract PDF is missing or no longer matches this contract.');
        }
        const stored = await this.readStoredPdf(tenantId, design.sourceFileId);
        return { buffer: stored.buffer, fileName: design.fileName };
    }

    private async readPreparedContractPdf(tenantId: string, contractId: string, design: UploadedContractPdf) {
        const recipient = design.recipient;
        if (!recipient) throw new ConflictError('Add recipient initials and preview the PDF before sending.');
        await this.readUploadedContractPdf(tenantId, contractId, design);
        const file = await db.file.findFirst({
            where: { id: recipient.preparedFileId, tenantId, deletedAt: null, mimeType: 'application/pdf',
                documentMetadata: { is: { tenantId, linkedEntityType: 'Contract', linkedEntityId: contractId } } },
            select: { checksum: true },
        });
        if (file?.checksum !== recipient.preparedChecksum) throw new ServiceUnavailableError('The previewed PDF no longer matches the contract. Prepare it again.');
        return this.readStoredPdf(tenantId, recipient.preparedFileId);
    }

    private async findBySigningToken(token: string) {
        if (!/^[A-Za-z0-9_-]{40,100}$/.test(token)) throw new NotFoundError('Signing link not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const hash = crypto.createHash('sha256').update(token).digest('hex');
        const contract = await db.contract.findFirst({ where: { OR: [{ signingTokenHash: hash }, { ownerSigningTokenHash: hash }] } });
        const role: 'customer' | 'owner' = contract?.ownerSigningTokenHash === hash ? 'owner' : 'customer';
        const processingStatus = role === 'owner' ? 'OWNER_PROCESSING' : 'PROCESSING';
        const readyStatus = role === 'owner' ? 'OWNER_ISSUED' : 'ISSUED';
        if (contract?.signingStatus === processingStatus && contract.signingProcessingAt &&
            new Date(contract.signingProcessingAt).getTime() < Date.now() - 10 * 60_000) {
            const recovered = await db.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: processingStatus, signingProcessingAt: contract.signingProcessingAt },
                data: { signingStatus: readyStatus, signingProcessingAt: null },
            });
            if (recovered.count === 1) contract.signingStatus = readyStatus;
        }
        const expiresAt = role === 'owner' ? contract?.ownerSigningExpiresAt : contract?.signingExpiresAt;
        const allowed = role === 'owner'
            ? ['OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED', 'OWNER_PROCESSING', 'SIGNED']
            : ['ISSUED', 'OPENED', 'VIEWED', 'PROCESSING', 'CUSTOMER_SIGNED', 'OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED', 'OWNER_PROCESSING', 'SIGNED'];
        const declined = contract?.status === 'CANCELLED' && contract.signingStatus === 'DECLINED';
        if (!contract || !contract.signingSnapshot || (!declined && !['SENT', 'ACTIVE'].includes(contract.status)) ||
            (!declined && (!expiresAt || new Date(expiresAt).getTime() <= Date.now() || !allowed.includes(contract.signingStatus)))) {
            throw new NotFoundError('This signing link is invalid or has expired. Request a new link.', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        return { contract, hash, role, expiresAt };
    }

    private async recordPublicView(contract: any, role: 'customer' | 'owner', phase: 'open' | 'view') {
        if (contract.status !== 'SENT') return;
        if (role === 'owner') {
            await db.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT',
                    signingStatus: { in: phase === 'open' ? ['OWNER_ISSUED'] : ['OWNER_ISSUED', 'OWNER_OPENED'] },
                    [phase === 'open' ? 'ownerOpenedAt' : 'ownerViewedAt']: null },
                data: phase === 'open'
                    ? { ownerOpenedAt: new Date(), signingStatus: 'OWNER_OPENED' }
                    : { ownerViewedAt: new Date(), signingStatus: 'OWNER_VIEWED' },
            });
            return;
        }
        await prisma.$transaction(async (tx) => {
            const changed = await tx.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT',
                    signingStatus: { in: phase === 'open' ? ['ISSUED'] : ['ISSUED', 'OPENED'] },
                    [phase === 'open' ? 'customerOpenedAt' : 'customerViewedAt']: null },
                data: phase === 'open'
                    ? { customerOpenedAt: new Date(), signingStatus: 'OPENED' }
                    : { customerViewedAt: new Date(), signingStatus: 'VIEWED' },
            });
            if (changed.count !== 1 || phase === 'open') return;
            await domainEventOutbox.enqueue(tx, 'contract.viewed', {
                tenantId: contract.tenantId, contractId: contract.id, contractNumber: contract.contractNumber,
                clientId: contract.clientId || undefined, contactId: contract.contactId || undefined,
                projectId: contract.projectId || undefined, quoteId: contract.quoteId || undefined,
                ownerUserId: contract.ownerSignerUserId || undefined, viewCount: 1,
            }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.viewed:${contract.id}:customer` });
        });
    }

    async getPublicSigning(token: string) {
        const { contract, role, expiresAt } = await this.findBySigningToken(token);
        await this.recordPublicView(contract, role, 'open');
        const snapshot = contract.signingSnapshot as Record<string, unknown>;
        return {
            contract: snapshot,
            company: { name: snapshot.companyName || 'Zodo', logoUrl: snapshot.logoUrl || null },
            role,
            recipientEmail: role === 'owner' ? contract.ownerSignerEmail : contract.signingRecipientEmail,
            expiresAt,
            serverNow: new Date().toISOString(),
            signedAt: contract.signedAt,
            signerName: role === 'owner' ? contract.ownerSignerName : contract.signerName,
            customerSignedAt: contract.customerSignedAt,
            declinedAt: contract.declinedAt,
            declinedByRole: contract.declinedByRole,
            declineReason: contract.declineReason,
            canSign: contract.status === 'SENT' && (role === 'owner'
                ? ['OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'].includes(contract.signingStatus)
                : ['ISSUED', 'OPENED', 'VIEWED'].includes(contract.signingStatus)),
            canDecline: contract.status === 'SENT' && ['ISSUED', 'OPENED', 'VIEWED', 'OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'].includes(contract.signingStatus),
        };
    }

    async getPublicSigningPdf(token: string) {
        const { contract, role } = await this.findBySigningToken(token);
        if (contract.status === 'CANCELLED') throw new ConflictError('This contract was declined and is no longer available for signing.');
        await this.recordPublicView(contract, role, 'view');
        const fileId = contract.signedFileId || contract.customerSignedFileId || contract.sentFileId;
        if (!fileId) throw new ServiceUnavailableError('The contract PDF is not available. Please ask the sender to resend it.');
        return this.readStoredPdf(contract.tenantId, fileId);
    }

    private async appendSignaturePdf(original: Buffer, contract: any, signerName: string, signedAt: Date, documentHash: string, visual?: PublicVisualSignature) {
        const { PDFDocument, StandardFonts, degrees, rgb } = await import('pdf-lib');
        const sharp = (await import('sharp')).default;
        const pdf = await PDFDocument.load(original);
        if (visual) {
            const drawPlacedImage = async (png: Buffer, placement: PublicVisualSignature['placement']) => {
                const { page: pageNumber, x, y } = placement;
                const boxWidth = placement.width ?? 0.32;
                const boxHeight = placement.height ?? 0.08;
                if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.getPageCount() ||
                    !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 ||
                    !Number.isFinite(boxWidth) || !Number.isFinite(boxHeight) ||
                    boxWidth < 0.12 || boxWidth > 0.8 || boxHeight < 0.04 || boxHeight > 0.4 ||
                    x + boxWidth > 1 + 1e-9 || y + boxHeight > 1 + 1e-9) {
                    throw new BadRequestError('Choose a valid location on the contract PDF.', ErrorCodes.INVALID_INPUT);
                }
                const signingPage = pdf.getPage(pageNumber - 1);
                const { width, height } = signingPage.getSize();
                const rotation = ((signingPage.getRotation().angle % 360) + 360) % 360;
                if (![0, 90, 180, 270].includes(rotation)) {
                    throw new BadRequestError('This PDF page has an unsupported rotation. Ask the sender for a new copy.', ErrorCodes.INVALID_INPUT);
                }
                const displayWidth = rotation === 90 || rotation === 270 ? height : width;
                const displayHeight = rotation === 90 || rotation === 270 ? width : height;
                const image = await pdf.embedPng(png);
                const fitted = image.scaleToFit(displayWidth * boxWidth, displayHeight * boxHeight);
                const left = x * displayWidth + (displayWidth * boxWidth - fitted.width) / 2;
                const top = y * displayHeight + (displayHeight * boxHeight - fitted.height) / 2;
                const bottom = top + fitted.height;
                const origin = rotation === 90 ? { x: bottom, y: left }
                    : rotation === 180 ? { x: width - left, y: bottom }
                        : rotation === 270 ? { x: width - bottom, y: height - left }
                            : { x: left, y: height - bottom };
                signingPage.drawImage(image, { ...origin, width: fitted.width, height: fitted.height, rotate: degrees(rotation) });
            };
            let signaturePng: Buffer;
            if (visual.kind === 'DRAWN') {
                if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(visual.dataUrl) || visual.dataUrl.length > 350_000) {
                    throw new BadRequestError('Draw a valid signature and try again.', ErrorCodes.INVALID_INPUT);
                }
                const bytes = Buffer.from(visual.dataUrl.slice('data:image/png;base64,'.length), 'base64');
                const image = sharp(bytes, { limitInputPixels: 500_000 });
                const metadata = await image.metadata().catch(() => null);
                if (metadata?.format !== 'png' || !metadata.width || !metadata.height || metadata.width > 1000 || metadata.height > 500) {
                    throw new BadRequestError('Signature image must be a small PNG.', ErrorCodes.INVALID_INPUT);
                }
                let data: Buffer;
                try {
                    ({ data } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
                } catch {
                    throw new BadRequestError('Draw a valid signature and try again.', ErrorCodes.INVALID_INPUT);
                }
                let inkPixels = 0;
                for (let index = 0; index < data.length; index += 4) {
                    if (data[index + 3] > 32 && data[index] + data[index + 1] + data[index + 2] < 700 && ++inkPixels >= 12) break;
                }
                if (inkPixels < 12) throw new BadRequestError('Draw your signature before placing it.', ErrorCodes.INVALID_INPUT);
                signaturePng = await sharp(bytes, { limitInputPixels: 500_000 }).png().toBuffer();
            } else {
                const size = Math.max(35, Math.min(78, Math.floor(1450 / Math.max(signerName.length, 1))));
                const svg = `<svg width="1000" height="220" xmlns="http://www.w3.org/2000/svg"><text x="12" y="142" font-family="serif" font-style="italic" font-size="${size}" fill="#192a33">${this.escapeHtml(signerName)}</text></svg>`;
                signaturePng = await sharp(Buffer.from(svg)).png().toBuffer();
            }
            await drawPlacedImage(signaturePng, visual.placement);
            if (visual.dateStamp) {
                const { includeTime, timeZone, placement } = visual.dateStamp;
                let stamp: string;
                try {
                    stamp = new Intl.DateTimeFormat('en-CA', {
                        timeZone, year: 'numeric', month: 'long', day: 'numeric',
                        ...(includeTime ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}),
                    }).format(signedAt);
                } catch {
                    throw new BadRequestError('Choose a valid time zone.', ErrorCodes.INVALID_INPUT);
                }
                const fontSize = Math.max(32, Math.min(70, Math.floor(1500 / stamp.length)));
                const svg = `<svg width="1200" height="120" xmlns="http://www.w3.org/2000/svg"><text x="8" y="78" font-family="sans-serif" font-size="${fontSize}" fill="#192a33">${this.escapeHtml(stamp)}</text></svg>`;
                await drawPlacedImage(await sharp(Buffer.from(svg)).png().toBuffer(), placement);
            }
        }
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
        if (visual) page.drawText(`Signature placed on document page ${visual.placement.page}`, { x: 54, y: 410, size: 10, font: regular, color: muted });
        page.drawText('Original PDF SHA-256', { x: 54, y: 384, size: 10, font: bold, color: muted });
        page.drawText(documentHash, { x: 54, y: 365, size: 9, font: regular, color: ink });
        page.drawText('A copy of the signed document is stored in the sender\'s CRM Documents.', { x: 54, y: 91, size: 10, font: regular, color: muted });
        pdf.setCreationDate(signedAt);
        pdf.setModificationDate(signedAt);
        const safeNumber = String(contract.contractNumber || 'contract').replace(/[^a-zA-Z0-9._-]/g, '_');
        return { buffer: Buffer.from(await pdf.save()), fileName: `signed-contract-${safeNumber}.pdf` };
    }

    private async saveSignedPdf(contract: any, buffer: Buffer, fileName: string, evidence: Record<string, unknown>, variant: 'customer-signed' | 'signed' = 'signed') {
        const description = variant === 'customer-signed' ? 'Customer-signed contract PDF awaiting company signature' : 'Electronically signed contract PDF';
        const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
        const existing = await db.file.findFirst({
            where: {
                tenantId: contract.tenantId,
                deletedAt: null,
                documentMetadata: { is: { linkedEntityType: 'Contract', linkedEntityId: contract.id, description, metadata: { path: ['signingTokenHash'], equals: contract.signingTokenHash } } },
            },
            include: { documentMetadata: true },
        });
        if (existing) {
            const previousHash = (existing.documentMetadata?.metadata as Record<string, unknown> | null)?.signatureRequestHash;
            if (previousHash && evidence.signatureRequestHash && previousHash !== evidence.signatureRequestHash) {
                throw new ConflictError('This signing request already contains a different signature. Contact the sender.');
            }
            return existing.id as string;
        }

        const attachMetadata = async (fileId: string) => {
            const categories = await documentsService.categories(contract.tenantId);
            const category = categories.find((entry: any) => String(entry.name).toLowerCase() === 'contracts');
            await documentsService.update(fileId, contract.tenantId, {
                categoryId: category?.id,
                documentType: 'pdf',
                linkedEntityType: 'Contract',
                linkedEntityId: contract.id,
                description,
            });
            await db.documentMetadata.updateMany({
                where: { tenantId: contract.tenantId, fileId },
                data: { metadata: { variant, ...evidence } },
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

    async signPublicContract(token: string, signerName: string, ipAddress?: string, userAgent?: string, visual?: PublicVisualSignature) {
        const { contract, hash, role } = await this.findBySigningToken(token);
        if (contract.status === 'ACTIVE' && contract.signingStatus === 'SIGNED' && contract.signedFileId) {
            return { signedAt: contract.signedAt, fileId: contract.signedFileId };
        }
        if (role === 'customer' && contract.customerSignedAt) {
            return { customerSignedAt: contract.customerSignedAt, awaitingOwner: true };
        }
        const allowedStatus = role === 'owner' ? ['OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'] : ['ISSUED', 'OPENED', 'VIEWED'];
        if (contract.status !== 'SENT' || !allowedStatus.includes(contract.signingStatus)) {
            throw new ConflictError('This contract is already being signed or is no longer available.');
        }
        const name = signerName.trim();
        if (role === 'customer' && contract.signerName && contract.signerName !== name) {
            throw new ConflictError('A different signer already started this request. Ask the sender for a new signing link.');
        }
        if (role === 'owner' && contract.ownerSignerName && contract.ownerSignerName !== name) {
            throw new ConflictError('A different company signer already started this request. Ask the sender to review the contract.');
        }
        if (role === 'owner' && !contract.customerSignedFileId) {
            throw new ConflictError('The customer signature must be completed before the company can sign.');
        }
        const owner = role === 'customer' && !contract.ownerSignerEmail
            ? await this.resolveOwnerSigner(contract.tenantId, contract.signingRecipientEmail || '') : null;
        const startedAt = new Date();
        const consentAt = contract.signingConsentAt ? new Date(contract.signingConsentAt) : startedAt;
        const tokenField = role === 'owner' ? 'ownerSigningTokenHash' : 'signingTokenHash';
        const expiresField = role === 'owner' ? 'ownerSigningExpiresAt' : 'signingExpiresAt';
        const processingStatus = role === 'owner' ? 'OWNER_PROCESSING' : 'PROCESSING';
        const claim = await db.contract.updateMany({
            where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: { in: allowedStatus }, [tokenField]: hash, [expiresField]: { gt: startedAt } },
            data: { signingStatus: processingStatus, signingProcessingAt: startedAt,
                ...(role === 'customer' ? { signingConsentAt: consentAt, signerName: name } : { ownerSignerName: name, ownerSigningConsentAt: contract.ownerSigningConsentAt || startedAt }) },
        });
        if (claim.count !== 1) throw new ConflictError('This signing link is already in use or has expired.');
        try {
            const sourceId = role === 'owner' ? contract.customerSignedFileId : contract.sentFileId;
            if (!sourceId) throw new ServiceUnavailableError('The contract PDF is missing. Ask the sender to review the contract.');
            const original = await this.readStoredPdf(contract.tenantId, sourceId);
            const originalBuffer = original.buffer;
            const documentHash = crypto.createHash('sha256').update(originalBuffer).digest('hex');
            const sourceFile = await db.file.findFirst({
                where: { id: sourceId, tenantId: contract.tenantId, deletedAt: null },
                select: { checksum: true },
            });
            if (sourceFile?.checksum && sourceFile.checksum !== documentHash) {
                throw new ConflictError('The sent contract PDF failed its integrity check. Contact an administrator before signing.');
            }
            const signedAt = role === 'customer' ? consentAt : contract.ownerSigningConsentAt || startedAt;
            const signed = visual
                ? await this.appendSignaturePdf(originalBuffer, contract.signingSnapshot, name, signedAt, documentHash, visual)
                : await this.appendSignaturePdf(originalBuffer, contract.signingSnapshot, name, signedAt, documentHash);
            const ipHash = ipAddress ? crypto.createHmac('sha256', config.settings.encryptionKey).update(ipAddress).digest('hex') : null;
            const signatureRequestHash = visual ? crypto.createHash('sha256').update(JSON.stringify({ name, visual })).digest('hex') : null;
            const fileId = await this.saveSignedPdf({ ...contract, signingTokenHash: hash }, signed.buffer, signed.fileName, {
                signerName: name,
                signedAt: signedAt.toISOString(),
                originalDocumentSha256: documentHash,
                signingTokenHash: hash,
                signerIpHash: ipHash,
                signerUserAgent: userAgent?.slice(0, 500) || null,
                ...(visual ? { signatureMethod: visual.kind, signaturePlacement: visual.placement, dateStamp: visual.dateStamp || null, signatureRequestHash } : {}),
            }, role === 'owner' ? 'signed' : 'customer-signed');
            const signedChecksum = crypto.createHash('sha256').update(signed.buffer).digest('hex');
            await prisma.$transaction(async (tx) => {
                const ownerToken = role === 'customer' ? crypto.randomBytes(32).toString('base64url') : null;
                const changed = await tx.contract.updateMany({
                    where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: processingStatus, [tokenField]: hash },
                    data: role === 'customer' ? {
                        customerSignedAt: signedAt, customerSignedFileId: fileId,
                        ownerSignerUserId: contract.ownerSignerUserId || owner?.userId,
                        ownerSignerEmail: contract.ownerSignerEmail || owner?.email,
                        ownerSigningTokenHash: crypto.createHash('sha256').update(ownerToken!).digest('hex'),
                        ownerSigningTokenEncrypted: encryptSecret(ownerToken!),
                        ownerSigningExpiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
                        signerIpHash: ipHash, signerUserAgent: userAgent?.slice(0, 500) || null,
                        signingStatus: 'OWNER_ISSUED', signingProcessingAt: null,
                    } : {
                        status: 'ACTIVE', signedAt, ownerSignedAt: signedAt, ownerSignerName: name,
                        signedFileId: fileId, signedPdfChecksum: signedChecksum,
                        signingStatus: 'SIGNED', signingProcessingAt: null,
                    },
                });
                if (changed.count !== 1) throw new ConflictError('Contract changed during signing. Please contact the sender.');
                const updated = await contractsRepository.findById(contract.id, contract.tenantId, tx);
                if (!updated) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
                if (role === 'owner') {
                    await this.enqueueStatusEvent(tx, updated, contract.tenantId, 'ACTIVE');
                } else {
                    await tx.salesReminderSchedule.updateMany({
                        where: { tenantId: contract.tenantId, entityType: 'Contract', entityId: contract.id, status: 'SCHEDULED' },
                        data: { status: 'CANCELLED', cancelledAt: new Date() },
                    });
                    await domainEventOutbox.enqueue(tx, 'contract.customerSigned', {
                        tenantId: contract.tenantId, contractId: contract.id, contractNumber: contract.contractNumber,
                        clientId: contract.clientId || undefined, contactId: contract.contactId || undefined,
                        ownerUserId: updated.ownerSignerUserId || undefined, signedAt,
                    }, { entityType: 'Contract', entityId: contract.id, dedupeKey: `contract.customerSigned:${contract.id}` });
                }
            });
            activityLogger.log({ tenantId: contract.tenantId, entityType: 'Contract', entityId: contract.id, action: 'STATUS_CHANGE', module: 'contracts', description: `${role === 'owner' ? 'Company owner' : 'Customer'} signed contract electronically`, metadata: { fileId, originalDocumentSha256: documentHash } });
            return role === 'owner' ? { signedAt, fileId } : { customerSignedAt: signedAt, awaitingOwner: true };
        } catch (error) {
            await db.contract.updateMany({
                where: { id: contract.id, tenantId: contract.tenantId, status: 'SENT', signingStatus: processingStatus, [tokenField]: hash },
                data: { signingStatus: role === 'owner' ? 'OWNER_ISSUED' : 'ISSUED', signingProcessingAt: null },
            }).catch(() => undefined);
            throw error;
        }
    }

    async saveContractPdfToDocuments(
        tenantId: string,
        contractId: string,
        actorUserId?: string,
        variant: 'sent' | 'signed' | 'uploaded' = 'sent',
        rendered?: { buffer: Buffer; fileName: string },
    ) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new Error('Contract not found');

        if (variant === 'signed') {
            if (!contract.signedFileId) throw new ConflictError('This contract has no signed document yet. Ask the recipient to use the signing link.');
            return documentsService.get(contract.signedFileId, tenantId);
        }

        const description = variant === 'uploaded' ? 'Uploaded contract PDF' : 'Contract PDF';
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

    async createInvoiceFromContract(contractId: string, tenantId: string, options?: { dueInDays?: number; actorEmployeeId?: string }) {
        const contract = await contractsRepository.findById(contractId, tenantId);
        if (!contract) throw new NotFoundError('Contract not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (contract.kind === 'CONTRACTOR' || !contract.clientId) {
            throw new BadRequestError('Contractor agreements do not create customer invoices.', ErrorCodes.INVALID_INPUT);
        }
        if (!contract.showValue) {
            throw new BadRequestError('This contract has no structured value. Add the invoice amount separately before creating an invoice.', ErrorCodes.INVALID_INPUT);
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
                } as any, { automationKey, actorEmployeeId: options?.actorEmployeeId });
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
