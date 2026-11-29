import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { tasksService } from '../tasks/tasks.service';
import { emailsService } from '../emails/emails.service';
import { mailAccountsRepository } from '../emails/mail-accounts.repository';
import { automationIdempotencyService } from '../automation/automation-idempotency.service';
import { CopilotAccess } from './copilot-permission.guard';
import { copilotSessionService } from './copilot-session.service';

const schema = z.object({
    leadId: z.string().uuid(), mailAccountId: z.string().uuid(),
    taskTitle: z.string().trim().min(3).max(255),
    dueDate: z.string().datetime({ offset: true }),
    subject: z.string().trim().min(1).max(255),
    bodyText: z.string().trim().min(1).max(20000),
}).strict();
type Input = z.infer<typeof schema>;
type Pending = { kind: 'follow_up_plan'; nonce: string; createdAt: number; input: Input; recipient: string; from: string };

class CopilotPlanService {
    private async inspect(req: Request, access: CopilotAccess, input: Input) {
        access.require('leads', 'view');
        access.require('tasks', 'create');
        access.requireMailSend();
        const lead = await prisma.lead.findFirst({ where: mergeWhereWithAccess({ id: input.leadId, tenantId: access.tenantId }, access.leadWhere()),
            select: { id: true, email: true, firstName: true, lastName: true } });
        if (!lead) throw new NotFoundError('Lead is not accessible.');
        if (!lead.email) throw new BadRequestError('This lead has no email address.');
        const mailbox = await mailAccountsRepository.runtime(req.context.userId, input.mailAccountId);
        if (mailbox.tenantId !== access.tenantId || mailbox.accountId !== input.mailAccountId || !mailbox.smtp.host || !mailbox.smtp.user || !mailbox.smtp.pass) {
            throw new BadRequestError('Selected mailbox is not available for sending.');
        }
        return { lead, recipient: lead.email, from: mailbox.smtp.senderEmail || mailbox.smtp.user };
    }

    async preview(req: Request, access: CopilotAccess, body: unknown) {
        const input = schema.parse(body);
        if (new Date(input.dueDate).getTime() <= Date.now()) throw new BadRequestError('Follow-up due date must be in the future.');
        const { lead, recipient, from } = await this.inspect(req, access, input);
        const pending: Pending = { kind: 'follow_up_plan', nonce: randomUUID(), createdAt: Date.now(), input, recipient, from };
        await copilotSessionService.setState(access.tenantId, req.employee!.id, { pendingAction: pending as unknown as Record<string, unknown> });
        return { nonce: pending.nonce, lead: { id: lead.id, name: `${lead.firstName} ${lead.lastName}` },
            steps: [{ type: 'task', title: input.taskTitle, dueDate: input.dueDate },
                { type: 'mail_draft', from, to: recipient, subject: input.subject, bodyText: input.bodyText, attachments: [] }],
            expiresAt: new Date(pending.createdAt + 15 * 60 * 1000).toISOString() };
    }

    async confirm(req: Request, access: CopilotAccess, nonce: string) {
        const pending = (await copilotSessionService.getState(access.tenantId, req.employee!.id)).pendingAction as Pending | undefined;
        if (!pending || pending.kind !== 'follow_up_plan' || pending.nonce !== nonce) throw new ConflictError('Plan preview is unavailable.');
        if (Date.now() - pending.createdAt > 15 * 60 * 1000) throw new ConflictError('Plan preview expired.');
        const input = schema.parse(pending.input);
        const current = await this.inspect(req, access, input);
        if (current.recipient !== pending.recipient || current.from !== pending.from) throw new ConflictError('Lead or mailbox changed. Preview the plan again.');
        if (!await copilotSessionService.consumePendingAction(access.tenantId, req.employee!.id, pending.kind, nonce)) throw new ConflictError('Plan was already processed.');

        const completed: Array<{ type: string; id: string }> = [];
        try {
            const taskKey = automationIdempotencyService.buildKey(access.tenantId, 'copilot.plan', 'FollowUp', nonce, 'task');
            const task = await automationIdempotencyService.runOnce(access.tenantId, taskKey,
                { eventName: 'copilot.plan', entityType: 'FollowUp', entityId: nonce, actionType: 'task' },
                () => tasksService.create(access.tenantId, { title: input.taskTitle, dueDate: input.dueDate, leadId: input.leadId,
                    assignedToId: req.employee!.id }, req.employee!.userId));
            if (!task.executed || !task.result) return { status: 'needs_review', completed, message: 'Task step was already processed or needs review; mail draft was not created.' };
            completed.push({ type: 'task', id: task.result.id });
            const draftKey = automationIdempotencyService.buildKey(access.tenantId, 'copilot.plan', 'FollowUp', nonce, 'mail-draft');
            const draft = await automationIdempotencyService.runOnce(access.tenantId, draftKey,
                { eventName: 'copilot.plan', entityType: 'FollowUp', entityId: nonce, actionType: 'mail-draft' },
                () => emailsService.saveDraft(access.tenantId, req.context.userId, { mailAccountId: input.mailAccountId,
                    toAddresses: [{ email: pending.recipient }], subject: input.subject, bodyText: input.bodyText, leadId: input.leadId },
                    { employeeId: req.employee!.id, userId: req.context.userId }));
            if (!draft.executed || !draft.result) return { status: 'partial', completed, message: 'Task was created; mail draft needs review. Nothing was sent.' };
            completed.push({ type: 'mail_draft', id: draft.result.id });
            return { status: 'complete', completed, message: 'Follow-up task and mail draft created. Nothing was sent.' };
        } catch {
            return { status: completed.length ? 'partial' : 'failed', completed,
                message: completed.length ? 'Task was created, but mail draft failed. Check the mailbox before retrying. Nothing was sent.' : 'Plan failed before creating a task. Check activity before retrying.' };
        }
    }
}

export const copilotPlanService = new CopilotPlanService();
