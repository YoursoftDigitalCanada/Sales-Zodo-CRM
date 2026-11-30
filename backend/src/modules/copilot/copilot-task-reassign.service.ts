import { randomUUID } from 'crypto';
import { Request } from 'express';
import { prisma } from '../../config/database';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';
import { tasksService } from '../tasks/tasks.service';
import { ConflictError } from '../../common/errors/HttpErrors';

interface Draft {
    kind: 'task_reassign'; nonce: string; createdAt: number; nextField: 'task' | 'assignee' | 'confirm';
    taskId?: string; taskTitle?: string; oldAssignedToId?: string | null; oldAssigneeLabel?: string;
    newAssignedToId?: string | null; newAssigneeLabel?: string;
}
const TTL_MS = 15 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });

export function isTaskReassignIntent(message: string): boolean {
    return /\b(?:assign|reassign|transfer)\s+(?:the\s+|a\s+)?task\b/i.test(message)
        && !/\b(?:don't|do not|never|without)\b/i.test(message);
}

export class CopilotTaskReassignService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = req.context.tenantId;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'task_reassign') {
            access.require('tasks', 'view');
            access.requireTaskAssign();
            if (Date.now() - draft.createdAt > TTL_MS) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That reassignment draft expired. Say **reassign task** to start again.');
            }
            if (/^(cancel|stop|no)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Task reassignment cancelled. Nothing was changed.');
            }
            if (draft.nextField === 'confirm') {
                if (!/^(yes|confirm|assign)$/i.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to reassign or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message.trim());
        }
        if (!isTaskReassignIntent(message)) return null;
        access.require('tasks', 'view');
        access.requireTaskAssign();
        if (state.pendingAction) return reply('Finish or cancel your current CRM action before reassigning a task.');
        const next: Draft = { kind: 'task_reassign', nonce: randomUUID(), createdAt: Date.now(), nextField: 'task' };
        await this.save(tenantId, employeeId, next);
        return reply('Which task should I reassign? Enter its task ID or exact title.');
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, value: string): Promise<CopilotResponse> {
        const tenantId = req.context.tenantId;
        const employeeId = req.employee!.id;
        if (draft.nextField === 'task') {
            if (!value || value.length > 255) return reply('Enter a task ID or exact title of at most 255 characters.');
            const where = mergeWhereWithAccess({ tenantId, parentTaskId: null,
                ...(UUID.test(value) ? { id: value } : { title: { equals: value, mode: 'insensitive' as const } }),
            }, buildTaskAccessWhere(access.dataAccess));
            const matches = await prisma.task.findMany({ where, take: 11, select: {
                id: true, title: true, assignedToId: true,
                assignedTo: { select: { user: { select: { firstName: true, lastName: true } } } },
            } });
            if (matches.length !== 1) return reply(matches.length === 0
                ? 'No accessible task matched. Enter its exact title or task ID.'
                : `Several tasks have that title. Enter the task ID: ${matches.slice(0, 10).map(t => `${t.title} (${t.id})`).join(', ')}.`);
            const task = matches[0];
            draft.taskId = task.id;
            draft.taskTitle = task.title;
            draft.oldAssignedToId = task.assignedToId;
            draft.oldAssigneeLabel = task.assignedTo ? `${task.assignedTo.user.firstName} ${task.assignedTo.user.lastName}` : 'Unassigned';
            draft.nextField = 'assignee';
            await this.save(tenantId, employeeId, draft);
            return reply(`Task **${task.title}** is assigned to **${draft.oldAssigneeLabel}**. Who should own it now? Reply **me**, an employee’s full name or work email, or **unassigned**.`);
        }
        if (/^(unassigned|none)$/i.test(value)) {
            draft.newAssignedToId = null;
            draft.newAssigneeLabel = 'Unassigned';
        } else if (/^me$/i.test(value)) {
            draft.newAssignedToId = employeeId;
            draft.newAssigneeLabel = 'You';
        } else {
            const names = value.split(/\s+/);
            const people = await prisma.employee.findMany({ where: { tenantId, isActive: true, user: { OR: [
                { email: { equals: value, mode: 'insensitive' } },
                ...(names.length > 1 ? [{ AND: [
                    { firstName: { equals: names[0], mode: 'insensitive' as const } },
                    { lastName: { equals: names.slice(1).join(' '), mode: 'insensitive' as const } },
                ] }] : [
                    { firstName: { equals: value, mode: 'insensitive' as const } },
                    { lastName: { equals: value, mode: 'insensitive' as const } },
                ]),
            ] } }, select: { id: true, user: { select: { firstName: true, lastName: true, email: true } } }, take: 11 });
            if (people.length !== 1) return reply(people.length === 0
                ? 'No active employee matched. Enter their exact work email, **me**, or **unassigned**.'
                : `Several employees matched. Enter the exact work email: ${people.slice(0, 10).map(p => p.user.email).join(', ')}.`);
            draft.newAssignedToId = people[0].id;
            draft.newAssigneeLabel = `${people[0].user.firstName} ${people[0].user.lastName}`;
        }
        if (draft.newAssignedToId === draft.oldAssignedToId) {
            return reply('That task is already assigned to this person. Choose a different employee or **unassigned**.');
        }
        draft.nextField = 'confirm';
        await this.save(tenantId, employeeId, draft);
        return reply(`${this.preview(draft)}\n\nReply **yes** to reassign or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        access.require('tasks', 'view');
        access.requireTaskAssign();
        if (!draft.taskId || draft.newAssignedToId === undefined || draft.oldAssignedToId === undefined) {
            await copilotSessionService.clearState(req.context.tenantId, req.employee!.id);
            return reply('That reassignment draft is incomplete. Start again.');
        }
        const where = mergeWhereWithAccess({ id: draft.taskId, tenantId: req.context.tenantId, parentTaskId: null },
            buildTaskAccessWhere(access.dataAccess));
        const task = await prisma.task.findFirst({ where, select: { id: true, assignedToId: true } });
        if (!task) {
            await copilotSessionService.clearState(req.context.tenantId, req.employee!.id);
            return reply('This task is no longer accessible. Nothing was changed.');
        }
        if (task.assignedToId !== draft.oldAssignedToId) {
            await copilotSessionService.clearState(req.context.tenantId, req.employee!.id);
            return reply('The task assignment changed since the preview. Nothing was changed. Start again.');
        }
        const consumed = await copilotSessionService.consumePendingAction(req.context.tenantId, req.employee!.id, draft.kind, draft.nonce);
        if (!consumed) return reply('This reassignment was already processed or expired. Check the task before trying again.');
        try {
            const updated = await tasksService.assign(draft.taskId, req.context.tenantId, draft.newAssignedToId,
                draft.oldAssignedToId, req.user?.userId);
            return reply(`Reassigned task **${updated.title}** to **${draft.newAssigneeLabel}**. [Open task](/tasks?taskId=${updated.id})`);
        } catch (error) {
            if (error instanceof ConflictError) return reply('The task assignment changed before saving. Nothing was changed. Start again.');
            throw error;
        }
    }

    private save(tenantId: string, employeeId: string, draft: Draft) {
        return copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
    }
    private preview(draft: Draft): string {
        return ['Please review this reassignment:', `- Task: ${draft.taskTitle}`, `- Current assignee: ${draft.oldAssigneeLabel}`,
            `- New assignee: ${draft.newAssigneeLabel}`].join('\n');
    }
}

export const copilotTaskReassignService = new CopilotTaskReassignService();
