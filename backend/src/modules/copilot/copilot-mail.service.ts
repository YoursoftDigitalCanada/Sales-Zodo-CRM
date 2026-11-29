import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { BadRequestError, ConflictError } from '../../common/errors/HttpErrors';
import { mailAccountsRepository } from '../emails/mail-accounts.repository';
import { emailsService } from '../emails/emails.service';
import { automationIdempotencyService, AutomationSideEffectUncertainError } from '../automation/automation-idempotency.service';
import { CopilotAccess } from './copilot-permission.guard';
import { copilotSessionService } from './copilot-session.service';

const address = z.string().trim().email().max(255);
export const mailPreviewSchema = z.object({
    mailAccountId: z.string().uuid(),
    to: z.array(address).min(1).max(10),
    cc: z.array(address).max(10).default([]),
    bcc: z.array(address).max(10).default([]),
    subject: z.string().trim().min(1).max(255),
    bodyText: z.string().trim().min(1).max(20000),
    attachments: z.array(z.never()).max(0).default([]),
}).strict();

type MailInput = z.infer<typeof mailPreviewSchema>;
type PendingMail = { kind: 'mail_send'; nonce: string; createdAt: number; input: MailInput; from: string };

class CopilotMailService {
    async preview(req: Request, access: CopilotAccess, body: unknown) {
        access.requireMailSend();
        const input = mailPreviewSchema.parse(body);
        const mailbox = await mailAccountsRepository.runtime(req.context.userId, input.mailAccountId);
        if (mailbox.tenantId !== access.tenantId || mailbox.accountId !== input.mailAccountId) {
            throw new BadRequestError('Mailbox is unavailable in this workspace.');
        }
        if (!mailbox.smtp.host || !mailbox.smtp.user || !mailbox.smtp.pass) {
            throw new BadRequestError('Configure this mailbox SMTP settings before sending.');
        }
        const nonce = randomUUID();
        const pending: PendingMail = { kind: 'mail_send', nonce, createdAt: Date.now(), input, from: mailbox.smtp.senderEmail || mailbox.smtp.user };
        await copilotSessionService.setState(access.tenantId, req.employee!.id, { pendingAction: pending as unknown as Record<string, unknown> });
        return { nonce, from: pending.from, to: input.to, cc: input.cc, bcc: input.bcc,
            subject: input.subject, bodyText: input.bodyText, attachments: [], expiresAt: new Date(pending.createdAt + 15 * 60 * 1000).toISOString() };
    }

    async confirm(req: Request, access: CopilotAccess, nonce: string) {
        access.requireMailSend();
        const pending = (await copilotSessionService.getState(access.tenantId, req.employee!.id)).pendingAction as PendingMail | undefined;
        if (!pending || pending.kind !== 'mail_send' || pending.nonce !== nonce) throw new ConflictError('Mail preview was already used or has expired.');
        if (Date.now() - pending.createdAt > 15 * 60 * 1000) {
            await copilotSessionService.clearState(access.tenantId, req.employee!.id);
            throw new ConflictError('Mail preview expired. Nothing was sent.');
        }
        const input = mailPreviewSchema.parse(pending.input);
        const mailbox = await mailAccountsRepository.runtime(req.context.userId, input.mailAccountId);
        if (mailbox.tenantId !== access.tenantId || mailbox.accountId !== input.mailAccountId
            || (mailbox.smtp.senderEmail || mailbox.smtp.user) !== pending.from) {
            throw new ConflictError('The sender mailbox changed. Preview the message again.');
        }
        const consumed = await copilotSessionService.consumePendingAction(access.tenantId, req.employee!.id, 'mail_send', nonce);
        if (!consumed) throw new ConflictError('Mail preview was already used.');
        const key = automationIdempotencyService.buildKey(access.tenantId, 'copilot.mail.send', 'MailPreview', nonce, 'smtp');
        const outcome = await automationIdempotencyService.runOnce(access.tenantId, key,
            { eventName: 'copilot.mail.send', entityType: 'MailPreview', entityId: nonce, actionType: 'smtp' },
            async () => {
                try {
                    return await emailsService.sendEmail(access.tenantId, req.context.userId, {
                        mailAccountId: input.mailAccountId,
                        toAddresses: input.to.map((email) => ({ email })),
                        ccAddresses: input.cc.map((email) => ({ email })),
                        bccAddresses: input.bcc.map((email) => ({ email })),
                        subject: input.subject, bodyText: input.bodyText,
                    }, { employeeId: req.employee!.id, userId: req.context.userId });
                } catch {
                    throw new AutomationSideEffectUncertainError('Email outcome is uncertain. Check the Sent folder and SMTP provider before retrying.');
                }
            });
        if (!outcome.executed || !outcome.result) return { status: 'already_processed', message: 'This send was already processed. Check the Sent folder.' };
        return { status: 'sent', emailId: outcome.result.id, message: 'Email sent.' };
    }
}

export const copilotMailService = new CopilotMailService();
