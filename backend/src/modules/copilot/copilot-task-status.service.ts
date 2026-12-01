import { randomUUID } from 'crypto';
import { Request } from 'express';
import { TaskStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { ConflictError } from '../../common/errors/HttpErrors';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';
import { tasksService } from '../tasks/tasks.service';

interface Draft {
    kind: 'task_status'; nonce: string; createdAt: number; nextField: 'task' | 'status' | 'confirm';
    taskId?: string; taskTitle?: string; oldStatus?: TaskStatus; newStatus?: TaskStatus;
}
const TTL_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });
const STATUS: Record<string, TaskStatus> = {
    todo: 'TODO', 'to do': 'TODO', pending: 'PENDING', 'in progress': 'IN_PROGRESS', started: 'IN_PROGRESS',
    review: 'REVIEW', completed: 'COMPLETED', complete: 'COMPLETED', done: 'COMPLETED',
    cancelled: 'CANCELLED', canceled: 'CANCELLED', blocked: 'BLOCKED',
};
const parseStatus = (value: string): TaskStatus | undefined => STATUS[value.trim().toLowerCase().replace(/\s+/g, ' ')];

export function isTaskStatusIntent(message: string): boolean {
    if (/\b(?:don't|do not|never|without)\b/i.test(message)) return false;
    return /\b(?:update|change|set|mark|move)\s+(?:the\s+|a\s+)?task(?:'s)?\s+status\b/i.test(message)
        || /\b(?:mark|set|move)\s+(?:the\s+|a\s+)?task\s+(?:as\s+|to\s+)?(?:done|complete|completed|in progress|pending|blocked|review|cancelled|canceled)\b/i.test(message);
}

export class CopilotTaskStatusService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = req.context.tenantId;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'task_status') {
            access.require('tasks', 'view'); access.require('tasks', 'update');
            if (Date.now() - draft.createdAt > TTL_MS) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That status change expired. Say **update task status** to start again.');
            }
            if (/^(cancel|stop|no)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Task status change cancelled. Nothing was changed.');
            }
            if (draft.nextField === 'confirm') {
                if (!/^(yes|confirm)$/i.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to save or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message.trim());
        }
        if (!isTaskStatusIntent(message) || /\b(?:don't|do not|never|without)\b/i.test(message)) return null;
        access.require('tasks', 'view'); access.require('tasks', 'update');
        if (state.pendingAction) return reply('Finish or cancel your current CRM action before updating a task.');
        await this.save(tenantId, employeeId, { kind: 'task_status', nonce: randomUUID(), createdAt: Date.now(), nextField: 'task' });
        return reply('Which task should I update? Enter its task ID or exact title.');
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, value: string): Promise<CopilotResponse> {
        const tenantId = req.context.tenantId;
        const employeeId = req.employee!.id;
        if (draft.nextField === 'task') {
            if (!value || value.length > 255) return reply('Enter a task ID or exact title of at most 255 characters.');
            const where = mergeWhereWithAccess({ tenantId, parentTaskId: null,
                ...(UUID.test(value) ? { id: value } : { title: { equals: value, mode: 'insensitive' as const } }),
            }, buildTaskAccessWhere(access.dataAccess));
            const matches = await prisma.task.findMany({ where, take: 11, select: { id: true, title: true, status: true } });
            if (matches.length !== 1) return reply(matches.length === 0
                ? 'No accessible task matched. Enter its exact title or task ID.'
                : `Several tasks have that title. Enter the task ID: ${matches.slice(0, 10).map(t => `${t.title} (${t.id})`).join(', ')}.`);
            draft.taskId = matches[0].id; draft.taskTitle = matches[0].title; draft.oldStatus = matches[0].status;
            draft.nextField = 'status';
            await this.save(tenantId, employeeId, draft);
            return reply(`Task **${draft.taskTitle}** is currently **${draft.oldStatus}**. What status should it have? Choose todo, pending, in progress, review, completed, blocked, or cancelled.`);
        }
        const status = parseStatus(value);
        if (!status) return reply('Choose a valid status: todo, pending, in progress, review, completed, blocked, or cancelled.');
        if (status === draft.oldStatus) return reply(`That task is already **${status}**. Choose another status or **cancel**.`);
        draft.newStatus = status; draft.nextField = 'confirm';
        await this.save(tenantId, employeeId, draft);
        return reply(`${this.preview(draft)}\n\nReply **yes** to save or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        access.require('tasks', 'view'); access.require('tasks', 'update');
        const tenantId = req.context.tenantId, employeeId = req.employee!.id;
        if (!draft.taskId || !draft.oldStatus || !draft.newStatus) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('That status change is incomplete. Start again.');
        }
        const where = mergeWhereWithAccess({ id: draft.taskId, tenantId, parentTaskId: null }, buildTaskAccessWhere(access.dataAccess));
        const task = await prisma.task.findFirst({ where, select: { id: true, status: true } });
        if (!task) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('This task is no longer accessible. Nothing was changed.');
        }
        if (task.status !== draft.oldStatus) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return reply('The task status changed since the preview. Nothing was changed. Start again.');
        }
        const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce);
        if (!consumed) return reply('This status change was already processed or expired. Check the task before trying again.');
        try {
            const updated = await tasksService.updateStatus(draft.taskId, tenantId, draft.newStatus, req.user?.userId, draft.oldStatus);
            return reply(`Updated task **${draft.taskTitle}** to **${draft.newStatus}**. [Open task](/tasks?taskId=${updated.id})`);
        } catch (error) {
            if (error instanceof ConflictError) return reply('The task status changed before saving. Nothing was changed. Start again.');
            throw error;
        }
    }
    private save(tenantId: string, employeeId: string, draft: Draft) {
        return copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
    }
    private preview(draft: Draft): string {
        return ['Please review this status change:', `- Task: ${draft.taskTitle}`, `- Current status: ${draft.oldStatus}`,
            `- New status: ${draft.newStatus}`].join('\n');
    }
}
export const copilotTaskStatusService = new CopilotTaskStatusService();
