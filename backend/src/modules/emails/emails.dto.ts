import { Email, EmailFolder, EmailStatus } from '@prisma/client';

export type EmailEncryption = 'SSL/TLS' | 'STARTTLS' | 'NONE';

// ============================================================================
// EMAILS DTOs - Matching Prisma Schema
// Email model fields: fromAddress, fromName, toAddresses(Json), ccAddresses(Json),
// bccAddresses(Json), subject, bodyText, bodyHtml, status(EmailStatus),
// folder(EmailFolder), isRead, isStarred, sentById, receivedAt, sentAt
// ============================================================================

export interface ForwardAttachmentRefDto {
    messageId: string;
    attachmentId: string;
}

export interface SendEmailDto {
    mailAccountId?: string;
    toAddresses: { email: string; name?: string }[];
    ccAddresses?: { email: string; name?: string }[];
    bccAddresses?: { email: string; name?: string }[];
    subject: string;
    bodyText?: string;
    bodyHtml?: string;
    fromName?: string;
    fromAddress?: string;
    clientId?: string;
    leadId?: string;
    messageId?: string;
    attachments?: {
        filename: string;
        mimeType: string;
        size: number;
        path: string;
    }[];
    /** Attachments of other emails in the same mailbox to re-attach (Forward). */
    forwardAttachments?: ForwardAttachmentRefDto[];
}

export interface SaveDraftDto {
    mailAccountId?: string;
    toAddresses?: { email: string; name?: string }[];
    ccAddresses?: { email: string; name?: string }[];
    bccAddresses?: { email: string; name?: string }[];
    subject?: string;
    bodyText?: string;
    bodyHtml?: string;
    fromName?: string;
    fromAddress?: string;
    clientId?: string;
    leadId?: string;
    scheduledFor?: string | null;
    attachments?: {
        filename: string;
        mimeType: string;
        size: number;
        path: string;
    }[];
    /** Attachments of other emails in the same mailbox to re-attach (Forward). */
    forwardAttachments?: ForwardAttachmentRefDto[];
}

export interface EmailQueryDto {
    mailAccountId?: string;
    page?: number;
    limit?: number;
    search?: string;
    folder?: EmailFolder;
    clientId?: string;
    leadId?: string;
    labelId?: string;
    sortBy?: 'receivedAt' | 'subject';
    sortOrder?: 'asc' | 'desc';
    view?: 'full' | 'summary';
}

export interface EmailLabelResponseDto {
    id: string;
    name: string;
    color: string | null;
}

export interface EmailResponseDto {
    id: string;
    /** First ~160 characters of the body as plain text (list rows). */
    preview?: string;
    /** True when bodyText/bodyHtml were left out of a list response. */
    bodyOmitted?: boolean;
    mailAccountId: string | null;
    subject: string;
    bodyText: string | null;
    bodyHtml: string | null;
    fromAddress: string;
    fromName: string | null;
    toAddresses: unknown;
    ccAddresses: unknown;
    bccAddresses: unknown;
    folder: EmailFolder;
    status: EmailStatus;
    isRead: boolean;
    firstOpenedAt: Date | null;
    isStarred: boolean;
    isImportant: boolean;
    hasAttachments: boolean;
    snoozedUntil: Date | null;
    scheduledFor: Date | null;
    labels: EmailLabelResponseDto[];
    attachments: {
        id: string;
        filename: string;
        mimeType: string;
        size: number;
    }[];
    receivedAt: Date | null;
    sentAt: Date | null;
    createdAt: Date;
}

export interface MailboxSmtpSettingsDto {
    host: string;
    port: number;
    username: string;
    passwordMasked: string;
    encryption: EmailEncryption;
    senderName: string;
    senderEmail: string;
    signature: string;
    signatureLogoUrl: string;
    signatureImageUrl: string;
    configured: boolean;
}

export interface MailboxImapSettingsDto {
    host: string;
    port: number;
    username: string;
    passwordMasked: string;
    encryption: EmailEncryption;
    configured: boolean;
}

export interface MailboxSettingsResponseDto {
    smtp: MailboxSmtpSettingsDto;
    imap: MailboxImapSettingsDto;
    mailboxAddress: string | null;
}

export interface MailboxConfigStatusDto {
    smtpConfigured: boolean;
    imapConfigured: boolean;
    mailboxAddress: string | null;
}

export interface UpdateMailboxSmtpDto {
    host?: string;
    port?: number;
    username?: string;
    password?: string;
    encryption?: EmailEncryption;
    senderName?: string;
    senderEmail?: string;
    signature?: string;
    signatureLogoUrl?: string;
    signatureImageUrl?: string;
}

export interface UpdateMailboxImapDto {
    host?: string;
    port?: number;
    username?: string;
    password?: string;
    encryption?: EmailEncryption;
}

export interface UpdateMailboxSettingsDto {
    smtp?: UpdateMailboxSmtpDto;
    imap?: UpdateMailboxImapDto;
}

export interface UpdateEmailReadDto {
    isRead?: boolean;
}

export interface UpdateEmailImportantDto {
    isImportant: boolean;
}

export interface UpdateEmailLabelsDto {
    labelIds: string[];
}

export interface SnoozeEmailDto {
    snoozedUntil?: string | null;
}

export interface CreateEmailLabelDto {
    name: string;
    color?: string | null;
}

type EmailWithRelations = Email & {
    sentBy?: { id: string; user: { firstName: string; lastName: string } } | null;
    labels?: { id: string; label: { id: string; name: string; color: string | null } }[];
    attachments?: { id: string; filename: string; mimeType: string; size: bigint; path: string }[];
};

const PREVIEW_LENGTH = 160;

function plainPreview(e: Pick<Email, 'bodyText' | 'bodyHtml'>): string {
    const text = e.bodyText && e.bodyText.trim()
        ? e.bodyText
        : String(e.bodyHtml || '')
            .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'");
    return text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_LENGTH);
}

/** List row: everything but the bodies, plus a short plain-text preview. */
export function toEmailSummaryDto(e: EmailWithRelations): EmailResponseDto {
    return {
        ...toEmailResponseDto(e),
        bodyText: null,
        bodyHtml: null,
        preview: plainPreview(e),
        bodyOmitted: true,
    };
}

export function toEmailResponseDto(e: EmailWithRelations): EmailResponseDto {
    return {
        id: e.id,
        mailAccountId: e.mailAccountId,
        subject: e.subject,
        bodyText: e.bodyText,
        bodyHtml: e.bodyHtml,
        fromAddress: e.fromAddress,
        fromName: e.fromName,
        toAddresses: e.toAddresses,
        ccAddresses: e.ccAddresses,
        bccAddresses: e.bccAddresses,
        folder: e.folder,
        status: e.status,
        isRead: e.isRead,
        firstOpenedAt: e.firstOpenedAt,
        isStarred: e.isStarred,
        isImportant: e.isImportant,
        hasAttachments: e.hasAttachments,
        snoozedUntil: e.snoozedUntil,
        scheduledFor: e.scheduledFor,
        labels: (e.labels || []).map((assignment) => ({
            id: assignment.label.id,
            name: assignment.label.name,
            color: assignment.label.color ?? null,
        })),
        attachments: (e.attachments || []).map((attachment) => ({
            id: attachment.id,
            filename: attachment.filename,
            mimeType: attachment.mimeType,
            size: Number(attachment.size || 0),
        })),
        receivedAt: e.receivedAt,
        sentAt: e.sentAt,
        createdAt: e.createdAt,
    };
}
