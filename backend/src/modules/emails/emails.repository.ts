import { Prisma, EmailFolder } from '@prisma/client';
import { SendEmailDto, SaveDraftDto, EmailQueryDto } from './emails.dto';
import { prisma } from '../../config/database';

const DEFAULT_EMAIL_LABELS = [
    { name: 'Work', color: '#3B82F6' },
    { name: 'Personal', color: '#8B5CF6' },
    { name: 'Clients', color: '#22D3EE' },
    { name: 'Finance', color: '#22C55E' },
    { name: 'Urgent', color: '#EF4444' },
    { name: 'Social', color: '#EC4899' },
] as const;

export const SCHEDULED_EMAIL_LEASE_MS = 15 * 60 * 1000;
const UNCERTAIN_DELIVERY_ERROR = 'Scheduled email worker stopped during delivery. Delivery outcome is uncertain; verify the mailbox before rescheduling.';

const emailInclude = {
    sentBy: { include: { user: { select: { firstName: true, lastName: true } } } },
    labels: { include: { label: true } },
    attachments: true,
};

export class EmailsRepository {
    private ownerWhere(tenantId: string, mailboxOwnerUserId: string) {
        return {
            tenantId,
            mailboxOwnerUserId,
        };
    }

    async ensureDefaultLabels(tenantId: string) {
        await prisma.emailLabel.createMany({
            data: DEFAULT_EMAIL_LABELS.map((label) => ({
                tenantId,
                name: label.name,
                color: label.color,
            })),
            skipDuplicates: true,
        });
    }

    async send(
        tenantId: string,
        data: SendEmailDto,
        options: { sentByEmployeeId?: string; mailboxOwnerUserId: string; mailAccountId: string; id?: string; openTrackingToken?: string },
    ) {
        const sentAt = new Date();

        return prisma.email.create({
            data: {
                id: options.id,
                tenantId,
                openTrackingToken: options.openTrackingToken,
                messageId: data.messageId || undefined,
                subject: data.subject,
                bodyText: data.bodyText,
                bodyHtml: data.bodyHtml,
                fromName: data.fromName || null,
                fromAddress: data.fromAddress || '',
                clientId: data.clientId || null,
                leadId: data.leadId || null,
                toAddresses: data.toAddresses as unknown as Prisma.InputJsonValue,
                ccAddresses: data.ccAddresses as unknown as Prisma.InputJsonValue,
                bccAddresses: data.bccAddresses as unknown as Prisma.InputJsonValue,
                folder: 'SENT',
                status: 'SENT',
                sentById: options.sentByEmployeeId,
                mailboxOwnerUserId: options.mailboxOwnerUserId,
                mailAccountId: options.mailAccountId,
                receivedAt: sentAt,
                sentAt,
                hasAttachments: (data.attachments?.length || 0) > 0,
                attachments: data.attachments && data.attachments.length > 0
                    ? {
                        create: data.attachments.map((attachment) => ({
                            filename: attachment.filename,
                            mimeType: attachment.mimeType,
                            size: BigInt(attachment.size),
                            path: attachment.path,
                        })),
                    }
                    : undefined,
            },
            include: emailInclude,
        });
    }

    async saveDraft(
        tenantId: string,
        data: SaveDraftDto,
        options: { sentByEmployeeId?: string; mailboxOwnerUserId: string; mailAccountId: string },
    ) {
        return prisma.email.create({
            data: {
                tenantId,
                subject: data.subject || '(Draft)',
                bodyText: data.bodyText,
                bodyHtml: data.bodyHtml,
                fromName: data.fromName || null,
                fromAddress: data.fromAddress || '',
                clientId: data.clientId || null,
                leadId: data.leadId || null,
                toAddresses: (data.toAddresses || []) as unknown as Prisma.InputJsonValue,
                ccAddresses: (data.ccAddresses || []) as unknown as Prisma.InputJsonValue,
                bccAddresses: (data.bccAddresses || []) as unknown as Prisma.InputJsonValue,
                folder: 'DRAFTS',
                status: 'DRAFT',
                sentById: options.sentByEmployeeId,
                mailboxOwnerUserId: options.mailboxOwnerUserId,
                mailAccountId: options.mailAccountId,
                scheduledFor: data.scheduledFor ? new Date(data.scheduledFor) : null,
                hasAttachments: (data.attachments?.length || 0) > 0,
                attachments: data.attachments && data.attachments.length > 0
                    ? {
                        create: data.attachments.map((attachment) => ({
                            filename: attachment.filename,
                            mimeType: attachment.mimeType,
                            size: BigInt(attachment.size),
                            path: attachment.path,
                        })),
                    }
                    : undefined,
            },
            include: emailInclude,
        });
    }

    async findById(id: string, tenantId: string, mailboxOwnerUserId: string) {
        return prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
            include: emailInclude,
        });
    }

    async findMany(tenantId: string, mailboxOwnerUserId: string, query: EmailQueryDto) {
        const { page = 1, limit = 20, search, folder, clientId, leadId, labelId, sortBy = 'receivedAt', sortOrder = 'desc' } = query;
        const now = new Date();
        const andFilters: Prisma.EmailWhereInput[] = [];
        const effectiveSortBy = folder === 'SENT' && sortBy === 'receivedAt'
            ? 'sentAt'
            : sortBy;

        if (folder === 'INBOX') {
            andFilters.push({
                OR: [
                    { snoozedUntil: null },
                    { snoozedUntil: { lte: now } },
                ],
            });
        }

        if (search) {
            andFilters.push({
                OR: [
                    { subject: { contains: search, mode: 'insensitive' as const } },
                    { fromAddress: { contains: search, mode: 'insensitive' as const } },
                ],
            });
        }

        const where: Prisma.EmailWhereInput = {
            ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            ...(query.mailAccountId ? { mailAccountId: query.mailAccountId } : {}),
            deletedAt: null,
            ...(folder && { folder }),
            ...(clientId && { clientId }),
            ...(leadId && { leadId }),
            ...(labelId && { labels: { some: { labelId } } }),
            ...(andFilters.length > 0 ? { AND: andFilters } : {}),
        };
        const [data, total] = await Promise.all([
            prisma.email.findMany({
                where,
                include: emailInclude,
                orderBy: { [effectiveSortBy]: sortOrder } as Prisma.EmailOrderByWithRelationInput,
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.email.count({ where }),
        ]);
        return { data, total };
    }

    async markAsRead(id: string, tenantId: string, mailboxOwnerUserId: string) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { isRead: true }, include: emailInclude });
    }

    async updateReadStatus(id: string, tenantId: string, mailboxOwnerUserId: string, isRead: boolean) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { isRead }, include: emailInclude });
    }

    async toggleStar(id: string, tenantId: string, mailboxOwnerUserId: string, isStarred: boolean) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { isStarred }, include: emailInclude });
    }

    async toggleImportant(id: string, tenantId: string, mailboxOwnerUserId: string, isImportant: boolean) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { isImportant }, include: emailInclude });
    }

    async snooze(id: string, tenantId: string, mailboxOwnerUserId: string, snoozedUntil: Date | null) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { snoozedUntil }, include: emailInclude });
    }

    async moveToFolder(id: string, tenantId: string, mailboxOwnerUserId: string, folder: EmailFolder) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { folder }, include: emailInclude });
    }

    /** One UPDATE for a whole selection, scoped to the caller's own mailbox. */
    async bulkUpdate(ids: string[], tenantId: string, mailboxOwnerUserId: string, data: Prisma.EmailUpdateManyMutationInput) {
        const result = await prisma.email.updateMany({
            where: { id: { in: ids }, ...this.ownerWhere(tenantId, mailboxOwnerUserId) },
            data,
        });
        return result.count;
    }

    async findSubjects(ids: string[], tenantId: string, mailboxOwnerUserId: string) {
        return prisma.email.findMany({
            where: { id: { in: ids }, ...this.ownerWhere(tenantId, mailboxOwnerUserId) },
            select: { id: true, subject: true },
        });
    }

    async listLabels(tenantId: string) {
        await this.ensureDefaultLabels(tenantId);
        return prisma.emailLabel.findMany({
            where: { tenantId },
            orderBy: [{ createdAt: 'asc' }, { name: 'asc' }],
        });
    }

    async createLabel(tenantId: string, name: string, color?: string | null) {
        return prisma.emailLabel.upsert({
            where: {
                tenantId_name: {
                    tenantId,
                    name,
                },
            },
            create: {
                tenantId,
                name,
                color: color ?? null,
            },
            update: {
                color: color ?? undefined,
            },
        });
    }

    async setLabels(id: string, tenantId: string, mailboxOwnerUserId: string, labelIds: string[]) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');

        const uniqueLabelIds = Array.from(new Set(labelIds));

        if (uniqueLabelIds.length > 0) {
            const labelCount = await prisma.emailLabel.count({
                where: {
                    tenantId,
                    id: { in: uniqueLabelIds },
                },
            });
            if (labelCount !== uniqueLabelIds.length) {
                throw new Error('One or more labels do not belong to this workspace');
            }
        }

        return prisma.$transaction(async (tx) => {
            await tx.emailLabelAssignment.deleteMany({
                where: { emailId: id },
            });

            if (uniqueLabelIds.length > 0) {
                await tx.emailLabelAssignment.createMany({
                    data: uniqueLabelIds.map((labelId) => ({
                        emailId: id,
                        labelId,
                    })),
                    skipDuplicates: true,
                });
            }

            return tx.email.findUniqueOrThrow({
                where: { id },
                include: emailInclude,
            });
        });
    }

    async delete(id: string, tenantId: string, mailboxOwnerUserId: string) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.update({ where: { id }, data: { deletedAt: new Date() } });
    }

    async permanentlyDelete(id: string, tenantId: string, mailboxOwnerUserId: string) {
        const existing = await prisma.email.findFirst({
            where: {
                id,
                ...this.ownerWhere(tenantId, mailboxOwnerUserId),
            },
        });
        if (!existing) throw new Error('Email not found or access denied');
        return prisma.email.delete({ where: { id } });
    }

    async claimScheduledDraftsDue(
        workerId: string,
        limit: number = 25,
        stuckAfterMs: number = SCHEDULED_EMAIL_LEASE_MS,
    ) {
        const now = new Date();
        const staleBefore = new Date(now.getTime() - stuckAfterMs);
        await prisma.email.updateMany({
            where: {
                deletedAt: null,
                folder: 'DRAFTS',
                status: 'PROCESSING',
                processingStartedAt: { lte: staleBefore },
            },
            data: {
                status: 'FAILED',
                lastError: UNCERTAIN_DELIVERY_ERROR,
                claimedAt: null,
                claimedBy: null,
                processingStartedAt: null,
            },
        });
        const candidates = await prisma.email.findMany({
            where: {
                deletedAt: null,
                folder: 'DRAFTS',
                mailboxOwnerUserId: { not: null },
                scheduledFor: { lte: now },
                status: 'DRAFT',
            },
            orderBy: { scheduledFor: 'asc' },
            take: Math.max(limit * 2, limit),
            select: { id: true },
        });

        const claimed = [];
        for (const candidate of candidates) {
            if (claimed.length >= limit) break;

            const result = await prisma.email.updateMany({
                where: {
                    id: candidate.id,
                    deletedAt: null,
                    folder: 'DRAFTS',
                    scheduledFor: { lte: now },
                    status: 'DRAFT',
                },
                data: {
                    status: 'PROCESSING',
                    claimedAt: now,
                    claimedBy: workerId,
                    processingStartedAt: now,
                    lastError: null,
                    sendAttempts: { increment: 1 },
                },
            });
            if (result.count !== 1) continue;

            const email = await prisma.email.findFirst({
                where: { id: candidate.id, status: 'PROCESSING', claimedBy: workerId },
                include: emailInclude,
            });
            if (email) claimed.push(email);
        }

        return claimed;
    }

    async renewScheduledDraftClaim(id: string, workerId: string) {
        return prisma.email.updateMany({
            where: { id, status: 'PROCESSING', claimedBy: workerId },
            data: { processingStartedAt: new Date() },
        });
    }

    async markDraftDeliveryUncertain(id: string, workerId: string, error: string) {
        return prisma.email.updateMany({
            where: { id, status: 'PROCESSING', claimedBy: workerId },
            data: {
                status: 'FAILED',
                lastError: `SMTP accepted the email, but saving sent status failed. Verify the mailbox before rescheduling. ${error}`.slice(0, 4000),
                claimedAt: null,
                claimedBy: null,
                processingStartedAt: null,
            },
        });
    }

    async markDraftSent(
        id: string,
        workerId: string,
        data: {
            fromName: string;
            fromAddress: string;
            sentAt: Date;
            messageId?: string;
            openTrackingToken?: string;
        },
    ) {
        const updated = await prisma.email.updateMany({
            where: { id, status: 'PROCESSING', claimedBy: workerId },
            data: {
                folder: 'SENT',
                status: 'SENT',
                messageId: data.messageId || undefined,
                openTrackingToken: data.openTrackingToken,
                fromName: data.fromName,
                fromAddress: data.fromAddress,
                receivedAt: data.sentAt,
                sentAt: data.sentAt,
                scheduledFor: null,
                claimedAt: null,
                claimedBy: null,
                processingStartedAt: null,
                lastError: null,
            },
        });
        if (updated.count !== 1) throw new Error('Scheduled email claim was lost before marking sent');
        return updated.count;
    }

    async markDraftFailed(id: string, workerId: string, error: string) {
        return prisma.email.updateMany({
            where: { id, status: 'PROCESSING', claimedBy: workerId },
            data: {
                status: 'FAILED',
                lastError: error.slice(0, 4000),
                claimedAt: null,
                claimedBy: null,
                processingStartedAt: null,
            },
        });
    }
}

export const emailsRepository = new EmailsRepository();
