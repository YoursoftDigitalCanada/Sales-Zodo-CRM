// src/modules/ai-agent/outreach.service.ts
// Outreach safety for AI-sent mail: the do-not-email list (CASL), unsubscribe
// links, the personal-address rule for cold sequences, and follow-up sequences
// that stop on their own when the lead replies.
import { createHmac, timingSafeEqual } from 'crypto';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { agentConfig } from './agent-config';

/** Free-mail domains: people, not businesses. Cold sequences never go to these. */
const PERSONAL_DOMAINS = new Set([
    'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.ca', 'ymail.com', 'hotmail.com', 'hotmail.ca',
    'outlook.com', 'live.com', 'live.ca', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com',
    'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'shaw.ca', 'rogers.com', 'sympatico.ca',
    'telus.net', 'bell.net', 'videotron.ca', 'cogeco.ca', 'yandex.com', 'zoho.com',
]);

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export function isPersonalEmail(email: string): boolean {
    const domain = normalizeEmail(email).split('@')[1] || '';
    return PERSONAL_DOMAINS.has(domain);
}

function sign(payload: string): string {
    return createHmac('sha256', agentConfig.unsubscribeSecret).update(payload).digest('base64url');
}

export function unsubscribeToken(tenantId: string, email: string): string {
    const payload = Buffer.from(`${tenantId}|${normalizeEmail(email)}`).toString('base64url');
    return `${payload}.${sign(payload)}`;
}

export function readUnsubscribeToken(token: string): { tenantId: string; email: string } | null {
    const [payload, signature] = String(token || '').split('.');
    if (!payload || !signature || payload.length > 600) return null;
    const expected = Buffer.from(sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const [tenantId, email] = Buffer.from(payload, 'base64url').toString('utf8').split('|');
    return tenantId && email ? { tenantId, email } : null;
}

export function unsubscribeUrl(tenantId: string, email: string): string | null {
    const base = agentConfig.publicApiBase;
    if (!base) return null;
    return `${base}/api/v1/public/unsubscribe/${unsubscribeToken(tenantId, email)}`;
}

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text → simple HTML paragraphs, plus the CASL unsubscribe footer. */
export function buildOutreachBody(tenantId: string, recipient: string, text: string): { bodyText: string; bodyHtml: string } {
    const url = unsubscribeUrl(tenantId, recipient);
    const footerText = url
        ? `\n\n—\nDon't want these emails? Unsubscribe: ${url}`
        : `\n\n—\nDon't want these emails? Reply "unsubscribe" and we will stop.`;
    const paragraphs = text.trim().split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
    const footerHtml = url
        ? `<p style="color:#888;font-size:12px">Don't want these emails? <a href="${escapeHtml(url)}">Unsubscribe</a></p>`
        : `<p style="color:#888;font-size:12px">Don't want these emails? Reply "unsubscribe" and we will stop.</p>`;
    return { bodyText: `${text.trim()}${footerText}`, bodyHtml: `${paragraphs}${footerHtml}` };
}

export const outreachService = {
    async isSuppressed(tenantId: string, email: string): Promise<boolean> {
        const row = await prisma.emailSuppression.findUnique({
            where: { tenantId_email: { tenantId, email: normalizeEmail(email) } },
            select: { id: true },
        });
        return Boolean(row);
    },

    async suppressedAmong(tenantId: string, emails: string[]): Promise<Set<string>> {
        const list = [...new Set(emails.map(normalizeEmail))];
        if (!list.length) return new Set();
        const rows = await prisma.emailSuppression.findMany({ where: { tenantId, email: { in: list } }, select: { email: true } });
        return new Set(rows.map((row) => row.email));
    },

    async suppress(tenantId: string, email: string, reason: string, source?: string): Promise<void> {
        const normalized = normalizeEmail(email);
        await prisma.emailSuppression.upsert({
            where: { tenantId_email: { tenantId, email: normalized } },
            create: { tenantId, email: normalized, reason, source },
            update: {},
        });
        const active = await prisma.aiFollowUpSequence.findMany({
            where: { tenantId, recipientEmail: normalized, status: 'ACTIVE' },
            select: { id: true },
        });
        for (const sequence of active) await this.stopSequence(sequence.id, reason === 'UNSUBSCRIBED' ? 'Unsubscribed' : 'On do-not-email list');
    },

    /** Did this address write to us after `since`? */
    async hasReplied(tenantId: string, email: string, since: Date): Promise<boolean> {
        const row = await prisma.email.findFirst({
            where: {
                tenantId,
                deletedAt: null,
                status: 'RECEIVED',
                fromAddress: { equals: normalizeEmail(email), mode: 'insensitive' },
                OR: [{ receivedAt: { gte: since } }, { receivedAt: null, createdAt: { gte: since } }],
            },
            select: { id: true },
        });
        return Boolean(row);
    },

    async stopSequence(sequenceId: string, reason: string): Promise<void> {
        const sequence = await prisma.aiFollowUpSequence.update({
            where: { id: sequenceId },
            data: { status: 'STOPPED', stopReason: reason.slice(0, 200), stoppedAt: new Date() },
            include: { steps: { select: { emailId: true } } },
        });
        // Unschedule steps that have not gone out; they stay as drafts the user can still open.
        await prisma.email.updateMany({
            where: { id: { in: sequence.steps.map((step) => step.emailId) }, status: 'DRAFT' },
            data: { scheduledFor: null },
        });
    },

    /**
     * Called by the scheduled-mail sender right before it sends a draft.
     * Returns a reason to hold the email, or null to let it go.
     */
    async holdReasonForScheduledDraft(draft: { id: string; tenantId: string }): Promise<string | null> {
        const step = await prisma.aiFollowUpStep.findUnique({
            where: { emailId: draft.id },
            include: { sequence: true },
        });
        if (!step) return null;
        const { sequence } = step;
        if (sequence.status !== 'ACTIVE') return `Follow-up stopped: ${sequence.stopReason || sequence.status.toLowerCase()}`;
        if (await this.isSuppressed(sequence.tenantId, sequence.recipientEmail)) {
            await this.stopSequence(sequence.id, 'On do-not-email list');
            return 'Follow-up stopped: recipient is on the do-not-email list';
        }
        if (await this.hasReplied(sequence.tenantId, sequence.recipientEmail, sequence.startedAt)) {
            await this.stopSequence(sequence.id, 'Lead replied');
            return 'Follow-up stopped: the lead replied';
        }
        const remaining = await prisma.aiFollowUpStep.count({
            where: { sequenceId: sequence.id, scheduledFor: { gt: new Date() } },
        });
        if (remaining === 0) {
            await prisma.aiFollowUpSequence.update({ where: { id: sequence.id }, data: { status: 'COMPLETED' } }).catch((error) => {
                logger.warn('[AI agent] could not mark sequence complete', { sequenceId: sequence.id, error: (error as Error).message });
            });
        }
        return null;
    },
};
