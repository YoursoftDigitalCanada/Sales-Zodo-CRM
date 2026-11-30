import { randomUUID } from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/database';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { ConflictError } from '../../common/errors/HttpErrors';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';
import { tasksService } from '../tasks/tasks.service';

interface Draft {
    kind: 'task_due_date'; nonce: string; createdAt: number; nextField: 'task' | 'date' | 'confirm';
    taskId?: string; taskTitle?: string; oldDueDate?: string | null; newDueDate?: string | null;
}
const TTL_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });
const label = (date: string | null | undefined) => date ? date.slice(0, 10) : 'No follow-up date';

export function isTaskDueDateIntent(message: string): boolean {
    return /\b(?:set|update|change|move|reschedule|clear|remove)\s+(?:the\s+|a\s+)?task(?:'s)?\s+(?:follow[ -]?up|due)\s+date\b/i.test(message)
        && !/\b(?:don't|do not|never|without)\b/i.test(message);
}

function parseDate(value: string): string | null | undefined {
    if (/^(clear|remove|none)$/i.test(value)) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return undefined;
    const date = new Date(`${value}T12:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return undefined;
    return date.toISOString().slice(0, 10) === value ? date.toISOString() : undefined;
}

export class CopilotTaskDueDateService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = req.context.tenantId;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'task_due_date') {
            access.require('tasks', 'view'); access.require('tasks', 'update');
            if (Date.now() - draft.createdAt > TTL_MS) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That follow-up date change expired. Say **update task follow-up date** to start again.');
            }
            if (/^(cancel|stop|no)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Task follow-up date change cancelled. Nothing was changed.');
            }
            if (draft.nextField === 'confirm') {
                if (!/^(yes|confirm)$/i.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to save or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message.trim());
        }
        if (!isTaskDueDateIntent(message)) return null;
        access.require('tasks', 'view'); access.require('tasks', 'update');
        if (state.pendingAction) return reply('Finish or cancel your current CRM action before updating a task.');
        await this.save(tenantId, employeeId, { kind: 'task_due_date', nonce: randomUUID(), createdAt: Date.now(), nextField: 'task' });
        return reply('Which task should I update? Enter its task ID or exact title.');
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, value: string): Promise<CopilotResponse> {
        const tenantId = req.context.tenantId, employeeId = req.employee!.id;
        if (draft.nextField === 'task') {
            if (!value || value.length > 255) return reply('Enter a task ID or exact title of at most 255 characters.');
            const where = mergeWhereWithAccess({ tenantId, parentTaskId: null,
                ...(UUID.test(value) ? { id: value } : { title: { equals: value, mode: 'insensitive' as const } }),
            }, buildTaskAccessWhere(access.dataAccess));
            const matches = await prisma.task.findMany({ where, take: 11, select: { id: true, title: true, dueDate: true } });
            if (matches.length !== 1) return reply(matches.length === 0
                ? 'No accessible task matched. Enter its exact title or task ID.'
                : `Several tasks have that title. Enter the task ID: ${matches.slice(0, 10).map(t => `${t.title} (${t.id})`).join(', ')}.`);
            draft.taskId = matches[0].id; draft.taskTitle = matches[0].title;
            draft.oldDueDate = matches[0].dueDate?.toISOString() || null; draft.nextField = 'date';
            await this.save(tenantId, employeeId, draft);
            return reply(`Task **${draft.taskTitle}** has follow-up date **${label(draft.oldDueDate)}**. Enter the new date as **YYYY-MM-DD**, or **clear** to remove it.`);
        }
        const date = parseDate(value);
        if (date === undefined) return reply('Enter a valid calendar date as **YYYY-MM-DD**, or **clear**.');
        if (date === draft.oldDueDate || (date !== null && date.slice(0, 10) === draft.oldDueDate?.slice(0, 10))) {
            return reply('That task already has this follow-up date. Choose another date or **cancel**.');
        }
        draft.newDueDate = date; draft.nextField = 'confirm';
        await this.save(tenantId, employeeId, draft);
        return reply(`${this.preview(draft)}\n\nReply **yes** to save or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        access.require('tasks', 'view'); access.require('tasks', 'update');
        const tenantId = req.context.tenantId, employeeId = req.employee!.id;
        if (!draft.taskId || draft.oldDueDate === undefined || draft.newDueDate === undefined) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('That follow-up date change is incomplete. Start again.');
        }
        const where = mergeWhereWithAccess({ id: draft.taskId, tenantId, parentTaskId: null }, buildTaskAccessWhere(access.dataAccess));
        const task = await prisma.task.findFirst({ where, select: { id: true, dueDate: true } });
        if (!task) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('This task is no longer accessible. Nothing was changed.');
        }
        if ((task.dueDate?.toISOString() || null) !== draft.oldDueDate) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('The task follow-up date changed since the preview. Nothing was changed. Start again.');
        }
        const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce);
        if (!consumed) return reply('This date change was already processed or expired. Check the task before trying again.');
        try {
            const updated = await tasksService.updateDueDate(draft.taskId, tenantId,
                draft.newDueDate ? new Date(draft.newDueDate) : null,
                draft.oldDueDate ? new Date(draft.oldDueDate) : null, req.user?.userId);
            return reply(`Updated task **${draft.taskTitle}** follow-up date to **${label(draft.newDueDate)}**. [Open task](/tasks?taskId=${updated.id})`);
        } catch (error) {
            if (error instanceof ConflictError) return reply('The task follow-up date changed before saving. Nothing was changed. Start again.');
            throw error;
        }
    }
    private save(tenantId: string, employeeId: string, draft: Draft) {
        return copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
    }
    private preview(draft: Draft): string {
        return ['Please review this follow-up date change:', `- Task: ${draft.taskTitle}`,
            `- Current date: ${label(draft.oldDueDate)}`, `- New date: ${label(draft.newDueDate)}`].join('\n');
    }
}
export const copilotTaskDueDateService = new CopilotTaskDueDateService();
