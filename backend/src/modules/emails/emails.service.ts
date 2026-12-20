import { emailsRepository, SCHEDULED_EMAIL_LEASE_MS } from './emails.repository';
import { EmailFolder } from '@prisma/client';
import {
    SendEmailDto,
    SaveDraftDto,
    ForwardAttachmentRefDto,
    EmailQueryDto,
    MailboxConfigStatusDto,
    MailboxSettingsResponseDto,
    UpdateMailboxSettingsDto,
    CreateEmailLabelDto,
    toEmailResponseDto,
    toEmailSummaryDto,
} from './emails.dto';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { mailerService } from '../../common/services/mailer.service';
import { imapPoller } from '../../common/services/imap-poller.service';
import { mailboxRepository } from './mailbox.repository';
import { mailAccountsRepository } from './mail-accounts.repository';
import { config } from '../../config';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { resolveTenantUploadPath } from '../files/file-storage-path';
import { randomUUID } from 'crypto';
import { appendOpenTrackingPixel, createOpenTrackingToken } from './email-open-tracking';
import { MAX_EMAIL_ATTACHMENTS, MAX_EMAIL_ATTACHMENT_BYTES, isBlockedEmailAttachmentName } from './emails-attachment-limits';

type LoadedForwardAttachment = { filename: string; mimeType: string; size: number; content: Buffer };

export class EmailsService {
    private escapeHtml(value: string) {
        return value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    private async buildMailboxSignature(tenantId: string, smtp: {
        signature?: string;
        signatureLogoUrl?: string;
        signatureImageUrl?: string;
    }) {
        const signatureText = String(smtp.signature || '').trim();
        const assetDefinitions = [
            { storedPath: String(smtp.signatureLogoUrl || ''), alt: 'Company logo', maxWidth: 180, maxHeight: 60 },
            { storedPath: String(smtp.signatureImageUrl || ''), alt: 'Email signature', maxWidth: 220, maxHeight: 78 },
        ].filter((asset) => asset.storedPath);

        const imageHtml: string[] = [];
        const publicApiOrigin = String(process.env.PUBLIC_API_URL || process.env.API_BASE_URL || (
            config.app.isProduction ? 'https://salesapi.zodo.ca' : `http://localhost:${config.app.port}`
        )).replace(/\/+$/, '');

        for (const asset of assetDefinitions) {
            if (!asset.storedPath.startsWith('/uploads/')) continue;
            let mailSafePath = asset.storedPath;
            if (path.extname(asset.storedPath).toLowerCase() !== '.png') {
                try {
                    const absoluteSourcePath = this.resolveAttachmentPath(asset.storedPath, tenantId);
                    const parsedSourcePath = path.parse(absoluteSourcePath);
                    const absolutePngPath = path.join(parsedSourcePath.dir, `${parsedSourcePath.name}-email.png`);
                    await fs.access(absolutePngPath).catch(async () => {
                        await sharp(absoluteSourcePath, { density: 192 })
                            .rotate()
                            .resize({
                                width: asset.maxWidth * 2,
                                height: asset.maxHeight * 2,
                                fit: 'inside',
                                withoutEnlargement: true,
                            })
                            .png({ compressionLevel: 9 })
                            .toFile(absolutePngPath);
                    });
                    mailSafePath = `${asset.storedPath.slice(0, asset.storedPath.lastIndexOf('/') + 1)}${path.basename(absolutePngPath)}`;
                } catch {
                    continue;
                }
            }

            const publicUrl = `${publicApiOrigin}${mailSafePath}`;
            imageHtml.push(
                `<tr><td style="padding:8px 0 0 0;text-align:left"><img src="${publicUrl}" alt="${asset.alt}" width="${asset.maxWidth}" style="display:block;border:0;outline:none;text-decoration:none;width:auto;max-width:${asset.maxWidth}px;height:auto;max-height:${asset.maxHeight}px;margin:0" /></td></tr>`,
            );
        }

        if (!signatureText && imageHtml.length === 0) {
            return { html: '', text: '' };
        }

        const textHtml = signatureText
            ? `<tr><td style="padding:0;text-align:left;font-family:Arial,sans-serif;font-size:14px;line-height:20px;color:#334155;white-space:pre-line">${this.escapeHtml(signatureText)}</td></tr>`
            : '';
        const plainText = signatureText ? `\n\n${signatureText}` : '';

        return {
            html: `<table data-zodo-mailbox-signature="true" role="presentation" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:420px;margin-top:24px;border-collapse:collapse;border-top:1px solid #e2e8f0"><tbody><tr><td style="height:16px;line-height:16px;font-size:0">&nbsp;</td></tr>${textHtml}${imageHtml.join('')}</tbody></table>`,
            text: plainText,
        };
    }

    async getEmailById(id: string, tenantId: string, mailboxOwnerUserId: string) {
        const email = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!email) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toEmailResponseDto(email);
    }

    async downloadAttachment(
        emailId: string,
        attachmentId: string,
        tenantId: string,
        mailboxOwnerUserId: string,
    ): Promise<{ filePath: string; fileName: string; mimeType: string }> {
        const email = await emailsRepository.findById(emailId, tenantId, mailboxOwnerUserId);
        if (!email) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const attachment = (email.attachments || []).find((item) => item.id === attachmentId);
        if (!attachment) throw new NotFoundError('Email attachment not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const filePath = this.resolveAttachmentPath(attachment.path, tenantId);
        try {
            await fs.access(filePath);
        } catch {
            throw new NotFoundError('Email attachment no longer exists on disk', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        return {
            filePath,
            fileName: attachment.filename,
            mimeType: attachment.mimeType || 'application/octet-stream',
        };
    }

    async getEmails(tenantId: string, mailboxOwnerUserId: string, query: EmailQueryDto) {
        const account = query.mailAccountId
            ? await mailAccountsRepository.get(mailboxOwnerUserId, query.mailAccountId)
            : await mailAccountsRepository.getDefault(mailboxOwnerUserId);
        if (!account) return { data: [], meta: { page: query.page || 1, limit: query.limit || 20, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } };
        if (account.tenantId !== tenantId) throw new NotFoundError('Mail account not found');
        const { data, total } = await emailsRepository.findMany(tenantId, mailboxOwnerUserId, { ...query, mailAccountId: account.id });
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(query.view === 'summary' ? toEmailSummaryDto : toEmailResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    private async buildUploadedAttachments(tenantId: string, files: Express.Multer.File[] = []) {
        return Promise.all(files.map(async (file) => {
            const filePath = resolveTenantUploadPath(file.path, tenantId);
            return {
                filename: file.originalname,
                mimeType: file.mimetype || 'application/octet-stream',
                size: file.size,
                path: path.posix.join('/uploads', tenantId, 'emails', file.filename),
                content: await fs.readFile(filePath),
            };
        }));
    }

    /**
     * Load attachments of existing emails for Forward. Each reference must point to an
     * email in this tenant AND this user's mailbox (same scope as the download route),
     * and the stored file must sit inside the tenant upload directory. Upload limits
     * (count, per-file size, blocked types) apply exactly as for uploaded files.
     */
    async loadForwardedAttachments(
        tenantId: string,
        mailboxOwnerUserId: string,
        refs: ForwardAttachmentRefDto[] = [],
        uploadedCount = 0,
    ): Promise<LoadedForwardAttachment[]> {
        if (!Array.isArray(refs) || refs.length === 0) return [];

        const seen = new Set<string>();
        const unique = refs.filter((ref) => {
            const key = `${ref.messageId}:${ref.attachmentId}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        if (uploadedCount + unique.length > MAX_EMAIL_ATTACHMENTS) {
            throw new BadRequestError(`An email can carry at most ${MAX_EMAIL_ATTACHMENTS} attachments`, ErrorCodes.INVALID_INPUT);
        }

        const emails = new Map<string, Awaited<ReturnType<typeof emailsRepository.findById>>>();
        const loaded: LoadedForwardAttachment[] = [];
        for (const ref of unique) {
            if (!emails.has(ref.messageId)) {
                emails.set(ref.messageId, await emailsRepository.findById(ref.messageId, tenantId, mailboxOwnerUserId));
            }
            const email = emails.get(ref.messageId);
            if (!email) throw new NotFoundError('Forwarded email not found', ErrorCodes.RESOURCE_NOT_FOUND);

            const attachment = (email.attachments || []).find((item) => item.id === ref.attachmentId);
            if (!attachment) throw new NotFoundError('Forwarded attachment not found', ErrorCodes.RESOURCE_NOT_FOUND);

            if (isBlockedEmailAttachmentName(attachment.filename)) {
                throw new BadRequestError(`"${attachment.filename}" cannot be attached for security reasons`, ErrorCodes.INVALID_INPUT);
            }

            const filePath = this.resolveAttachmentPath(attachment.path, tenantId);
            const stat = await fs.stat(filePath).catch(() => null);
            if (!stat || !stat.isFile()) {
                throw new NotFoundError(`Attachment "${attachment.filename}" no longer exists`, ErrorCodes.RESOURCE_NOT_FOUND);
            }
            if (stat.size > MAX_EMAIL_ATTACHMENT_BYTES) {
                throw new BadRequestError(
                    `"${attachment.filename}" is larger than the ${Math.floor(MAX_EMAIL_ATTACHMENT_BYTES / (1024 * 1024))} MB attachment limit`,
                    ErrorCodes.INVALID_INPUT,
                );
            }

            loaded.push({
                filename: attachment.filename,
                mimeType: attachment.mimeType || 'application/octet-stream',
                size: stat.size,
                content: await fs.readFile(filePath),
            });
        }
        return loaded;
    }

    /**
     * Give the new email its own copy of each forwarded file, so permanently deleting
     * either the original or the forward never removes the other's attachment.
     */
    private async storeForwardedAttachments(tenantId: string, attachments: LoadedForwardAttachment[]) {
        if (attachments.length === 0) return [];
        const uploadDir = path.resolve(config.upload.uploadPath, tenantId, 'emails');
        await fs.mkdir(uploadDir, { recursive: true });
        return Promise.all(attachments.map(async (attachment) => {
            const safeName = (attachment.filename || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_').substring(0, 100) || 'attachment';
            const storedName = `${randomUUID()}-${safeName}`;
            await fs.writeFile(path.join(uploadDir, storedName), attachment.content);
            return {
                filename: attachment.filename,
                mimeType: attachment.mimeType,
                size: attachment.size,
                path: path.posix.join('/uploads', tenantId, 'emails', storedName),
            };
        }));
    }

    private async cleanupUploadedFiles(files: Express.Multer.File[] = []) {
        await Promise.all(files.map(async (file) => {
            try {
                await fs.unlink(file.path);
            } catch {
                // Ignore cleanup failures for temporary upload files.
            }
        }));
    }

    private resolveAttachmentPath(storedPath: string, tenantId: string) {
        const candidatePath = storedPath.startsWith('/uploads/')
            ? path.resolve(config.upload.uploadPath, storedPath.replace(/^\/uploads\/?/, ''))
            : path.isAbsolute(storedPath)
                ? storedPath
                : path.resolve(config.upload.uploadPath, storedPath);
        return resolveTenantUploadPath(candidatePath, tenantId);
    }

    async getMailboxSettings(userId: string): Promise<MailboxSettingsResponseDto> {
        return mailboxRepository.getMailboxSettings(userId);
    }

    async updateMailboxSettings(userId: string, data: UpdateMailboxSettingsDto): Promise<MailboxSettingsResponseDto & { connectionTest?: { ok: boolean; error?: string }; syncResult?: { fetched: number; error: string | null } }> {
        const settings = await mailboxRepository.updateMailboxSettings(userId, data);
        const runtime = await mailboxRepository.getRuntimeConfig(userId);
        let connectionTest: { ok: boolean; error?: string } | undefined;
        let syncResult: { fetched: number; error: string | null } | undefined;
        if (data.smtp && runtime?.smtp.host && runtime.smtp.user && runtime.smtp.pass) {
            connectionTest = await mailerService.testSmtpConnection({
                host: runtime.smtp.host,
                port: runtime.smtp.port,
                user: runtime.smtp.user,
                pass: runtime.smtp.pass,
                encryption: runtime.smtp.encryption,
            });
        }
        if (data.imap && runtime?.imap.host && runtime.imap.user && runtime.imap.pass) {
            syncResult = await imapPoller.fetchForUser(userId);
        }
        return { ...settings, connectionTest, syncResult };
    }

    private async testAccountSmtp(userId: string, accountId: string) {
        const runtime = await mailAccountsRepository.runtime(userId, accountId);
        if (!runtime.smtp.host || !runtime.smtp.user || !runtime.smtp.pass) return undefined;
        return mailerService.testSmtpConnection({
            host: runtime.smtp.host,
            port: runtime.smtp.port,
            user: runtime.smtp.user,
            pass: runtime.smtp.pass,
            encryption: runtime.smtp.encryption,
        });
    }

    async createMailAccount(userId: string, tenantId: string, address: string, data: UpdateMailboxSettingsDto) {
        const account = await mailAccountsRepository.create(userId, tenantId, address, data);
        const connectionTest = await this.testAccountSmtp(userId, account.id);
        return { ...account, connectionTest };
    }

    async updateMailAccount(userId: string, accountId: string, data: UpdateMailboxSettingsDto) {
        const settings = await mailAccountsRepository.update(userId, accountId, data);
        const connectionTest = data.smtp ? await this.testAccountSmtp(userId, accountId) : undefined;
        return { ...settings, connectionTest };
    }

    async getMailboxConfigStatus(userId: string): Promise<MailboxConfigStatusDto> {
        return mailboxRepository.getConfigStatus(userId);
    }

    async getLabels(tenantId: string) {
        const labels = await emailsRepository.listLabels(tenantId);
        return labels.map((label) => ({
            id: label.id,
            name: label.name,
            color: label.color ?? null,
        }));
    }

    async createLabel(tenantId: string, data: CreateEmailLabelDto) {
        const name = data.name.trim();
        if (!name) {
            throw new BadRequestError('Label name is required', ErrorCodes.INVALID_INPUT);
        }

        const label = await emailsRepository.createLabel(tenantId, name, data.color ?? null);
        return {
            id: label.id,
            name: label.name,
            color: label.color ?? null,
        };
    }

    async sendEmail(
        tenantId: string,
        mailboxOwnerUserId: string,
        data: SendEmailDto,
        actor?: { employeeId?: string; userId?: string },
        files: Express.Multer.File[] = [],
    ) {
        const mailboxConfig = await mailAccountsRepository.runtime(mailboxOwnerUserId, data.mailAccountId).catch(async (error) => {
            await this.cleanupUploadedFiles(files);
            throw error;
        });
        if (mailboxConfig.tenantId !== tenantId) {
            await this.cleanupUploadedFiles(files);
            throw new BadRequestError('Mailbox does not belong to this workspace', ErrorCodes.INVALID_INPUT);
        }
        const smtpConfigured = Boolean(mailboxConfig.smtp.host && mailboxConfig.smtp.user && mailboxConfig.smtp.pass);

        if (!smtpConfigured) {
            await this.cleanupUploadedFiles(files);
            throw new BadRequestError(
                'Zodo Mail outgoing mail requires your personal SMTP settings. Open Settings > Email or Zodo Mail > My Mailbox to send from your own email.',
            );
        }

        const senderEmail = mailboxConfig.smtp.user;
        const replyTo = mailboxConfig.smtp.senderEmail && mailboxConfig.smtp.senderEmail !== mailboxConfig.smtp.user
            ? mailboxConfig.smtp.senderEmail
            : undefined;
        const senderName = mailboxConfig.smtp.senderName || 'ZODO CRM';

        const toAddresses = Array.isArray(data.toAddresses)
            ? data.toAddresses.map((a: any) => typeof a === 'string' ? a : a.email).filter(Boolean)
            : [];
        const ccAddresses = Array.isArray(data.ccAddresses)
            ? data.ccAddresses.map((a: any) => typeof a === 'string' ? a : a.email).filter(Boolean)
            : [];
        const bccAddresses = Array.isArray(data.bccAddresses)
            ? data.bccAddresses.map((a: any) => typeof a === 'string' ? a : a.email).filter(Boolean)
            : [];

        if (toAddresses.length === 0) {
            await this.cleanupUploadedFiles(files);
            throw new BadRequestError('At least one recipient email address is required');
        }

        const forwardedAttachments = await this.loadForwardedAttachments(
            tenantId, mailboxOwnerUserId, data.forwardAttachments, files.length,
        ).catch(async (error) => {
            await this.cleanupUploadedFiles(files);
            throw error;
        });
        const uploadedAttachments = await this.buildUploadedAttachments(tenantId, files);
        const mailboxSignature = await this.buildMailboxSignature(tenantId, mailboxConfig.smtp);
        const bodyHtml = `${data.bodyHtml || data.bodyText || ''}${mailboxSignature.html}`;
        const bodyText = `${data.bodyText || ''}${mailboxSignature.text}`;
        const emailId = randomUUID();
        const openTrackingToken = createOpenTrackingToken();

        const delivery = await mailerService.sendMailWithConfigDetailed(
            {
                host: mailboxConfig.smtp.host,
                port: mailboxConfig.smtp.port,
                user: mailboxConfig.smtp.user,
                pass: mailboxConfig.smtp.pass,
                encryption: mailboxConfig.smtp.encryption,
                senderName,
                senderEmail,
            },
            {
                to: toAddresses,
                cc: ccAddresses,
                bcc: bccAddresses,
                subject: data.subject,
                html: appendOpenTrackingPixel(bodyHtml, openTrackingToken),
                text: bodyText || undefined,
                replyTo,
                attachments: [...uploadedAttachments, ...forwardedAttachments].map((attachment) => ({
                    filename: attachment.filename,
                    content: attachment.content,
                    contentType: attachment.mimeType,
                })),
            },
        );

        if (!delivery.sent) {
            await this.cleanupUploadedFiles(files);
            const errorMessage = delivery.error || 'Check the configured SMTP username, password, host, and port.';
            const normalizedError = errorMessage.toLowerCase();

            if (
                normalizedError.includes('invalid login')
                || normalizedError.includes('authentication failed')
                || normalizedError.includes('535')
                || normalizedError.includes('username')
                || normalizedError.includes('password')
            ) {
                throw new BadRequestError(
                    `Your personal SMTP delivery failed because the configured mailbox credentials were rejected. Zodo Mail and quick-send both use the same mailbox configuration from Settings > Email / Zodo Mail > My Mailbox. ${errorMessage}`,
                );
            }

            throw new ServiceUnavailableError(
                `Your personal SMTP delivery failed. Zodo Mail and quick-send both use the same mailbox configuration from Settings > Email / Zodo Mail > My Mailbox. ${errorMessage}`,
            );
        }

        const storedForwardedAttachments = await this.storeForwardedAttachments(tenantId, forwardedAttachments);
        const email = await emailsRepository.send(tenantId, {
            ...data,
            bodyHtml,
            bodyText,
            messageId: delivery.messageId,
            fromName: senderName,
            fromAddress: senderEmail,
            attachments: [
                ...uploadedAttachments.map(({ filename, mimeType, size, path: attachmentPath }) => ({
                    filename,
                    mimeType,
                    size,
                    path: attachmentPath,
                })),
                ...storedForwardedAttachments,
            ],
        }, {
            sentByEmployeeId: actor?.employeeId,
            mailboxOwnerUserId,
            mailAccountId: mailboxConfig.accountId,
            id: emailId,
            openTrackingToken,
        });
        const dto = toEmailResponseDto(email);

        activityLogger.log({
            tenantId, entityType: 'Email', entityId: dto.id,
            action: 'CREATE', module: 'emails',
            description: `Sent email "${data.subject || ''}"`,
            userId: actor?.userId,
            metadata: { toAddresses: data.toAddresses, subject: data.subject },
        });

        return dto;
    }

    async saveDraft(
        tenantId: string,
        mailboxOwnerUserId: string,
        data: SaveDraftDto,
        actor?: { employeeId?: string; userId?: string },
        files: Express.Multer.File[] = [],
    ) {
        const account = await mailAccountsRepository.resolve(mailboxOwnerUserId, data.mailAccountId).catch(async (error) => {
            await this.cleanupUploadedFiles(files);
            throw error;
        });
        if (account.tenantId !== tenantId) {
            await this.cleanupUploadedFiles(files);
            throw new NotFoundError('Mail account not found');
        }
        const forwardedAttachments = await this.loadForwardedAttachments(
            tenantId, mailboxOwnerUserId, data.forwardAttachments, files.length,
        ).catch(async (error) => {
            await this.cleanupUploadedFiles(files);
            throw error;
        });
        const uploadedAttachments = await this.buildUploadedAttachments(tenantId, files);
        const storedForwardedAttachments = await this.storeForwardedAttachments(tenantId, forwardedAttachments);
        const draft = await emailsRepository.saveDraft(tenantId, {
            ...data,
            attachments: [
                ...uploadedAttachments.map(({ filename, mimeType, size, path: attachmentPath }) => ({
                    filename,
                    mimeType,
                    size,
                    path: attachmentPath,
                })),
                ...storedForwardedAttachments,
            ],
        }, {
            sentByEmployeeId: actor?.employeeId,
            mailboxOwnerUserId,
            mailAccountId: account.id,
        });

        return toEmailResponseDto(draft);
    }

    async markAsRead(id: string, tenantId: string, mailboxOwnerUserId: string, isRead: boolean = true) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const email = await emailsRepository.updateReadStatus(id, tenantId, mailboxOwnerUserId, isRead);
        return toEmailResponseDto(email);
    }

    async toggleStar(id: string, tenantId: string, mailboxOwnerUserId: string, isStarred: boolean) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const email = await emailsRepository.toggleStar(id, tenantId, mailboxOwnerUserId, isStarred);
        return toEmailResponseDto(email);
    }

    async toggleImportant(id: string, tenantId: string, mailboxOwnerUserId: string, isImportant: boolean) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const email = await emailsRepository.toggleImportant(id, tenantId, mailboxOwnerUserId, Boolean(isImportant));
        return toEmailResponseDto(email);
    }

    async setLabels(id: string, tenantId: string, mailboxOwnerUserId: string, labelIds: string[]) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const email = await emailsRepository.setLabels(id, tenantId, mailboxOwnerUserId, labelIds);
        return toEmailResponseDto(email);
    }

    async snooze(id: string, tenantId: string, mailboxOwnerUserId: string, snoozedUntil?: string | null) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);

        let snoozeAt: Date | null = null;
        if (typeof snoozedUntil === 'string' && snoozedUntil.trim()) {
            const parsed = new Date(snoozedUntil);
            if (Number.isNaN(parsed.getTime())) {
                throw new BadRequestError('Invalid snooze date', ErrorCodes.INVALID_INPUT);
            }
            snoozeAt = parsed;
        }

        const email = await emailsRepository.snooze(id, tenantId, mailboxOwnerUserId, snoozeAt);
        return toEmailResponseDto(email);
    }

    async moveToFolder(id: string, tenantId: string, mailboxOwnerUserId: string, folder: EmailFolder) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const email = await emailsRepository.moveToFolder(id, tenantId, mailboxOwnerUserId, folder);
        return toEmailResponseDto(email);
    }

    /** Bulk read/star/important/move/delete in one request and one UPDATE. */
    async bulkAction(
        tenantId: string,
        mailboxOwnerUserId: string,
        ids: string[],
        action: 'read' | 'unread' | 'star' | 'unstar' | 'important' | 'unimportant' | 'move' | 'delete',
        folder?: EmailFolder,
        actorUserId?: string,
    ): Promise<{ updated: number }> {
        const data = {
            read: { isRead: true },
            unread: { isRead: false },
            star: { isStarred: true },
            unstar: { isStarred: false },
            important: { isImportant: true },
            unimportant: { isImportant: false },
            move: { folder },
            delete: { deletedAt: new Date() },
        }[action];

        if (action === 'delete') {
            const emails = await emailsRepository.findSubjects(ids, tenantId, mailboxOwnerUserId);
            emails.forEach((email) => activityLogger.log({
                tenantId, entityType: 'Email', entityId: email.id,
                action: 'DELETE', module: 'emails',
                description: `Deleted email "${email.subject || email.id}"`,
                userId: actorUserId,
            }));
        }

        const updated = await emailsRepository.bulkUpdate(ids, tenantId, mailboxOwnerUserId, data);
        return { updated };
    }

    async deleteEmail(id: string, tenantId: string, mailboxOwnerUserId: string, actorUserId?: string) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);

        activityLogger.log({
            tenantId, entityType: 'Email', entityId: id,
            action: 'DELETE', module: 'emails',
            description: `Deleted email "${(existing as any).subject || id}"`,
            userId: actorUserId,
        });

        await emailsRepository.delete(id, tenantId, mailboxOwnerUserId);
    }

    async permanentlyDeleteEmail(id: string, tenantId: string, mailboxOwnerUserId: string, actorUserId?: string) {
        const existing = await emailsRepository.findById(id, tenantId, mailboxOwnerUserId);
        if (!existing) throw new NotFoundError('Email not found', ErrorCodes.RESOURCE_NOT_FOUND);
        if (existing.folder !== 'TRASH') {
            throw new BadRequestError('Move the email to Trash before deleting it permanently', ErrorCodes.INVALID_INPUT);
        }

        await Promise.allSettled((existing.attachments || []).map(async (attachment) => {
            try {
                await fs.unlink(this.resolveAttachmentPath(attachment.path, tenantId));
            } catch {
                // Best-effort cleanup: attachment may already be gone.
            }
        }));

        activityLogger.log({
            tenantId, entityType: 'Email', entityId: id,
            action: 'DELETE', module: 'emails',
            description: `Permanently deleted email "${(existing as any).subject || id}"`,
            userId: actorUserId,
            metadata: { permanent: true },
        });

        await emailsRepository.permanentlyDelete(id, tenantId, mailboxOwnerUserId);
    }

    async sendDueScheduledDrafts(workerId: string = `email-scheduler:${process.pid}`) {
        const drafts = await emailsRepository.claimScheduledDraftsDue(workerId);
        const heartbeats = new Map(drafts.map((draft) => {
            const heartbeat = setInterval(() => {
                void emailsRepository.renewScheduledDraftClaim(draft.id, workerId).catch((error) => {
                    console.error('[EmailScheduler] Failed to renew scheduled draft claim', draft.id, error);
                });
            }, Math.floor(SCHEDULED_EMAIL_LEASE_MS / 3));
            heartbeat.unref?.();
            return [draft.id, heartbeat] as const;
        }));

        for (const draft of drafts) {
            let smtpAccepted = false;
            try {
                const mailboxOwnerUserId = draft.mailboxOwnerUserId;
                if (!mailboxOwnerUserId) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, 'Scheduled email has no mailbox owner');
                    continue;
                }

                if (!draft.mailAccountId) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, 'Scheduled email has no mail account');
                    continue;
                }

                // AI follow-up steps stop when the lead replied or is on the do-not-email list.
                const { outreachService } = await import('../ai-agent/outreach.service');
                const holdReason = await outreachService.holdReasonForScheduledDraft(draft);
                if (holdReason) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, holdReason);
                    continue;
                }
                const mailboxConfig = await mailAccountsRepository.runtime(mailboxOwnerUserId, draft.mailAccountId);
                if (mailboxConfig.tenantId !== draft.tenantId) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, 'Mailbox does not belong to the scheduled email workspace');
                    continue;
                }
                const smtpConfigured = Boolean(mailboxConfig.smtp.host && mailboxConfig.smtp.user && mailboxConfig.smtp.pass);
                if (!smtpConfigured) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, 'Mailbox SMTP settings are incomplete');
                    continue;
                }

                const toAddresses = Array.isArray(draft.toAddresses)
                    ? draft.toAddresses.map((address: any) => typeof address === 'string' ? address : address.email).filter(Boolean)
                    : [];
                const ccAddresses = Array.isArray(draft.ccAddresses)
                    ? draft.ccAddresses.map((address: any) => typeof address === 'string' ? address : address.email).filter(Boolean)
                    : [];
                const bccAddresses = Array.isArray(draft.bccAddresses)
                    ? draft.bccAddresses.map((address: any) => typeof address === 'string' ? address : address.email).filter(Boolean)
                    : [];

                if (toAddresses.length === 0) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, 'Scheduled email has no recipient');
                    continue;
                }

                const attachments = await Promise.all((draft.attachments || []).map(async (attachment) => ({
                    filename: attachment.filename,
                    contentType: attachment.mimeType,
                    content: await fs.readFile(this.resolveAttachmentPath(attachment.path, draft.tenantId)),
                })));

                const senderEmail = mailboxConfig.smtp.user;
                const replyTo = mailboxConfig.smtp.senderEmail && mailboxConfig.smtp.senderEmail !== mailboxConfig.smtp.user
                    ? mailboxConfig.smtp.senderEmail
                    : undefined;
                const senderName = mailboxConfig.smtp.senderName || 'ZODO CRM';
                const mailboxSignature = await this.buildMailboxSignature(draft.tenantId, mailboxConfig.smtp);
                const bodyHtml = `${draft.bodyHtml || draft.bodyText || ''}${mailboxSignature.html}`;
                const bodyText = `${draft.bodyText || ''}${mailboxSignature.text}`;
                const openTrackingToken = createOpenTrackingToken();

                const delivery = await mailerService.sendMailWithConfigDetailed(
                    {
                        host: mailboxConfig.smtp.host,
                        port: mailboxConfig.smtp.port,
                        user: mailboxConfig.smtp.user,
                        pass: mailboxConfig.smtp.pass,
                        encryption: mailboxConfig.smtp.encryption,
                        senderName,
                        senderEmail,
                    },
                    {
                        to: toAddresses,
                        cc: ccAddresses,
                        bcc: bccAddresses,
                        subject: draft.subject,
                        html: appendOpenTrackingPixel(bodyHtml, openTrackingToken),
                        text: bodyText || undefined,
                        replyTo,
                        attachments,
                    },
                );

                if (!delivery.sent) {
                    await emailsRepository.markDraftFailed(draft.id, workerId, delivery.error || 'SMTP delivery failed');
                    continue;
                }

                smtpAccepted = true;
                await emailsRepository.markDraftSent(draft.id, workerId, {
                    fromName: senderName,
                    fromAddress: senderEmail,
                    sentAt: new Date(),
                    messageId: delivery.messageId,
                    openTrackingToken,
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (smtpAccepted) {
                    await emailsRepository.markDraftDeliveryUncertain(draft.id, workerId, message).catch((markError) => {
                        console.error('[EmailScheduler] Failed to persist uncertain scheduled draft delivery', draft.id, markError);
                    });
                } else {
                    await emailsRepository.markDraftFailed(draft.id, workerId, message).catch((markError) => {
                        console.error('[EmailScheduler] Failed to persist scheduled draft failure', draft.id, markError);
                    });
                }
                console.error('[EmailScheduler] Failed to send scheduled draft', draft.id, error);
            } finally {
                clearInterval(heartbeats.get(draft.id));
            }
        }
    }
}

export const emailsService = new EmailsService();
