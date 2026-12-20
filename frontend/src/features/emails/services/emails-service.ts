import api from "@/lib/axios";

export interface SendEmailPayload {
    mailAccountId?: string;
    toAddresses: { email: string; name?: string }[];
    ccAddresses?: { email: string; name?: string }[];
    bccAddresses?: { email: string; name?: string }[];
    subject: string;
    bodyHtml?: string;
    bodyText?: string;
    clientId?: string;
    leadId?: string;
    scheduledFor?: string | null;
    attachments?: File[];
    /** Attachments already stored on another email in this mailbox, re-attached server-side (Forward). */
    forwardAttachments?: ForwardAttachmentRef[];
}

export interface ForwardAttachmentRef {
    messageId: string;
    attachmentId: string;
}

export interface EmailResponse {
    id: string;
    /** Plain-text start of the body; list rows fetched with view=summary carry this instead of the bodies. */
    preview?: string;
    bodyOmitted?: boolean;
    mailAccountId?: string | null;
    subject: string;
    bodyHtml?: string;
    bodyText?: string;
    fromAddress?: string;
    fromName?: string;
    toAddresses: { email: string; name?: string }[];
    ccAddresses?: { email: string; name?: string }[];
    bccAddresses?: { email: string; name?: string }[];
    status: string;
    isRead: boolean;
    firstOpenedAt?: string | null;
    isStarred?: boolean;
    isImportant?: boolean;
    folder?: string;
    hasAttachments?: boolean;
    snoozedUntil?: string | null;
    labels?: {
        id: string;
        name: string;
        color: string | null;
    }[];
    attachments?: {
        id: string;
        filename: string;
        mimeType: string;
        size: number;
    }[];
    createdAt: string;
    receivedAt?: string;
    sentAt?: string;
}

export interface EmailLabel {
    id: string;
    name: string;
    color: string | null;
}

export type EmailEncryption = "SSL/TLS" | "STARTTLS" | "NONE";

export interface MailboxSmtpSettings {
    host: string;
    port: number;
    username: string;
    passwordMasked: string;
    encryption: EmailEncryption;
    senderName: string;
    senderEmail: string;
    configured: boolean;
}

export interface MailboxImapSettings {
    host: string;
    port: number;
    username: string;
    passwordMasked: string;
    encryption: EmailEncryption;
    configured: boolean;
}

export interface MailboxSettings {
    smtp: MailboxSmtpSettings;
    imap: MailboxImapSettings;
    mailboxAddress: string | null;
}

export interface MailAccountSummary {
    id: string;
    address: string;
    displayName: string | null;
    isDefault: boolean;
    unreadCount: number;
    smtpConfigured: boolean;
    imapConfigured: boolean;
}

export interface UpdateMailboxSettingsPayload {
    smtp?: {
        host?: string;
        port?: number;
        username?: string;
        password?: string;
        encryption?: EmailEncryption;
        senderName?: string;
        senderEmail?: string;
    };
    imap?: {
        host?: string;
        port?: number;
        username?: string;
        password?: string;
        encryption?: EmailEncryption;
    };
}

export async function getEmails(params?: Record<string, unknown>): Promise<EmailResponse[]> {
    const response = await api.get("/emails", { params });
    const raw = response.data;
    return raw?.data || raw || [];
}

/** One page of the email list, with whether the server has more after it. */
export async function getEmailsPage(params: Record<string, unknown> & { page?: number; limit?: number }): Promise<{ data: EmailResponse[]; hasNextPage: boolean }> {
    const response = await api.get("/emails", { params });
    const raw = response.data;
    const data: EmailResponse[] = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
    const meta = Array.isArray(raw) ? undefined : raw?.meta;
    const hasNextPage = typeof meta?.hasNextPage === "boolean" ? meta.hasNextPage : data.length >= Number(params.limit || 20);
    return { data, hasNextPage };
}

export type BulkEmailAction = "read" | "unread" | "star" | "unstar" | "important" | "unimportant" | "move" | "delete";

/** One request for a whole selection (backend: POST /emails/bulk). */
export async function bulkEmailAction(
    ids: string[],
    action: BulkEmailAction,
    folder?: "INBOX" | "SENT" | "DRAFTS" | "TRASH" | "SPAM" | "ARCHIVE",
): Promise<{ updated: number }> {
    const response = await api.post("/emails/bulk", { ids, action, ...(folder ? { folder } : {}) });
    return response.data?.data || response.data;
}

export async function getEmailById(id: string): Promise<EmailResponse> {
    const response = await api.get(`/emails/${id}`);
    return response.data?.data || response.data;
}

export async function downloadEmailAttachment(emailId: string, attachmentId: string, fallbackFileName: string): Promise<void> {
    const response = await api.get(`/emails/${emailId}/attachments/${attachmentId}/download`, {
        responseType: "blob",
    });
    const disposition = String(response.headers?.["content-disposition"] || "");
    const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const fileName = encodedName
        ? decodeURIComponent(encodedName)
        : fallbackFileName || "attachment";
    const url = window.URL.createObjectURL(response.data instanceof Blob ? response.data : new Blob([response.data]));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}

export async function sendEmail(payload: SendEmailPayload): Promise<EmailResponse> {
    const hasAttachments = Array.isArray(payload.attachments) && payload.attachments.length > 0;

    const response = hasAttachments
        ? await api.post("/emails/send", buildEmailFormData(payload), {
            headers: {
                "Content-Type": "multipart/form-data",
            },
        })
        : await api.post("/emails/send", payload);

    return response.data?.data || response.data;
}

export async function saveDraft(payload: SendEmailPayload): Promise<EmailResponse> {
    const hasAttachments = Array.isArray(payload.attachments) && payload.attachments.length > 0;

    const response = hasAttachments
        ? await api.post("/emails/drafts", buildEmailFormData(payload), {
            headers: {
                "Content-Type": "multipart/form-data",
            },
        })
        : await api.post("/emails/drafts", payload);

    return response.data?.data || response.data;
}

export async function markAsRead(id: string): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/read`, { isRead: true });
    return response.data?.data || response.data;
}

export async function updateReadStatus(id: string, isRead: boolean): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/read`, { isRead });
    return response.data?.data || response.data;
}

export async function deleteEmail(id: string): Promise<void> {
    await api.delete(`/emails/${id}`);
}

export async function permanentlyDeleteEmail(id: string): Promise<void> {
    await api.delete(`/emails/${id}/permanent`);
}

export async function toggleStar(id: string, isStarred: boolean): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/star`, { isStarred });
    return response.data?.data || response.data;
}

export async function toggleImportant(id: string, isImportant: boolean): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/important`, { isImportant });
    return response.data?.data || response.data;
}

export async function setEmailLabels(id: string, labelIds: string[]): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/labels`, { labelIds });
    return response.data?.data || response.data;
}

export async function snoozeEmail(id: string, snoozedUntil: string | null): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/snooze`, { snoozedUntil });
    return response.data?.data || response.data;
}

export async function moveToFolder(id: string, folder: string): Promise<EmailResponse> {
    const response = await api.patch(`/emails/${id}/folder`, { folder });
    return response.data?.data || response.data;
}

export async function getEmailConfigStatus(): Promise<{ smtpConfigured: boolean; imapConfigured: boolean; mailboxAddress: string | null }> {
    const response = await api.get("/emails/config-status");
    return response.data?.data || response.data;
}

export async function fetchEmailsNow(mailAccountId?: string): Promise<{ fetched: number; error: string | null }> {
    const response = await api.post("/emails/fetch-now", { mailAccountId });
    return response.data?.data || response.data;
}

export async function getEmailLabels(): Promise<EmailLabel[]> {
    const response = await api.get("/emails/labels");
    return response.data?.data || response.data || [];
}

export async function createEmailLabel(payload: { name: string; color?: string | null }): Promise<EmailLabel> {
    const response = await api.post("/emails/labels", payload);
    return response.data?.data || response.data;
}

export async function getMailboxSettings(): Promise<MailboxSettings> {
    const response = await api.get("/emails/mailbox/settings");
    return response.data?.data || response.data;
}

export async function getMailAccounts(): Promise<MailAccountSummary[]> {
    const response = await api.get('/emails/accounts');
    return response.data?.data || response.data || [];
}

export async function getMailAccountSettings(id: string): Promise<MailboxSettings> {
    const response = await api.get(`/emails/accounts/${id}`);
    return response.data?.data || response.data;
}

export async function createMailAccount(address: string, settings: UpdateMailboxSettingsPayload): Promise<{ id: string } & MailboxSettings> {
    const response = await api.post('/emails/accounts', { address, ...settings });
    return response.data?.data || response.data;
}

export async function updateMailAccount(id: string, settings: UpdateMailboxSettingsPayload): Promise<MailboxSettings> {
    const response = await api.patch(`/emails/accounts/${id}`, settings);
    return response.data?.data || response.data;
}

export async function setDefaultMailAccount(id: string): Promise<void> {
    await api.post(`/emails/accounts/${id}/default`);
}

export async function disconnectMailAccount(id: string): Promise<void> {
    await api.delete(`/emails/accounts/${id}`);
}

export async function updateMailboxSettings(payload: UpdateMailboxSettingsPayload): Promise<MailboxSettings> {
    const response = await api.put("/emails/mailbox/settings", payload);
    return response.data?.data || response.data;
}

function buildEmailFormData(payload: SendEmailPayload): FormData {
    const formData = new FormData();
    if (payload.mailAccountId) formData.append("mailAccountId", payload.mailAccountId);
    formData.append("toAddresses", JSON.stringify(payload.toAddresses || []));
    formData.append("ccAddresses", JSON.stringify(payload.ccAddresses || []));
    formData.append("bccAddresses", JSON.stringify(payload.bccAddresses || []));
    formData.append("subject", payload.subject || "");

    if (typeof payload.bodyHtml === "string") {
        formData.append("bodyHtml", payload.bodyHtml);
    }

    if (typeof payload.bodyText === "string") {
        formData.append("bodyText", payload.bodyText);
    }

    if (typeof payload.clientId === "string") {
        formData.append("clientId", payload.clientId);
    }

    if (typeof payload.leadId === "string") {
        formData.append("leadId", payload.leadId);
    }

    if (typeof payload.scheduledFor === "string") {
        formData.append("scheduledFor", payload.scheduledFor);
    }

    for (const file of payload.attachments || []) {
        formData.append("attachments", file);
    }

    if (payload.forwardAttachments?.length) {
        formData.append("forwardAttachments", JSON.stringify(payload.forwardAttachments));
    }

    return formData;
}

export interface MatchedContact {
    id: string;
    companyId: string | null;
}

/**
 * The CRM contact whose email is exactly `email` (case-insensitive), or null.
 * Used to start a deal from an email with its sender already filled in.
 */
export async function findContactByEmail(email: string): Promise<MatchedContact | null> {
    const wanted = email.trim().toLowerCase();
    if (!wanted) return null;
    const response = await api.get("/contacts", { params: { search: wanted, page: 1, limit: 20 } });
    const raw = response.data?.data ?? response.data;
    const rows: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
    const match = rows.find((row) => String(row?.email || "").trim().toLowerCase() === wanted);
    if (!match?.id) return null;
    return { id: String(match.id), companyId: match.company?.id ? String(match.company.id) : match.companyId ? String(match.companyId) : null };
}
