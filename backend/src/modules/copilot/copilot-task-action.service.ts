import { randomUUID } from 'crypto';
import { Request } from 'express';
import { TaskStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { tasksService } from '../tasks/tasks.service';
import { updateTaskSchema } from '../tasks/tasks.validators';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { authorizeCopilotAction } from './copilot-action-registry';
import { copilotSessionService } from './copilot-session.service';

type TaskField = 'status' | 'title' | 'dueDate';
interface PendingTaskUpdate {
    kind: 'task_update';
    nonce: string;
    createdAt: number;
    taskId: string;
    title: string;
    field: TaskField;
    value: string;
}

function reply(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotTaskActionService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const pending = state.pendingAction as unknown as PendingTaskUpdate | undefined;
        if (pending?.kind === 'task_update') {
            access.require('tasks', 'view');
            access.require('tasks', 'update');
            if (Date.now() - pending.createdAt > 15 * 60 * 1000) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That task update expired. Nothing was changed.');
            }
            if (/^(no|cancel|stop)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Task update cancelled. Nothing was changed.');
            }
            if (!/^(yes|confirm|update)$/i.test(message.trim())) {
                return reply(`Update **${pending.title}** ${pending.field} to **${pending.value}**? Reply **yes** or **cancel**.`);
            }
            const task = await this.findTask(access, pending.taskId);
            if (!task) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That task is no longer available to you. Nothing was changed.');
            }
            const input = authorizeCopilotAction(access, 'task.update', { id: pending.taskId, field: pending.field, value: pending.value }) as { id: string; field: TaskField; value: string };
            const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, pending.kind, pending.nonce);
            if (!consumed) return reply('That task update was already processed or expired.');
            if (input.field === 'status') {
                await tasksService.updateStatus(input.id, tenantId, input.value as TaskStatus, req.employee!.userId);
            } else {
                await tasksService.update(input.id, tenantId, updateTaskSchema.shape.body.parse({ [input.field]: input.value }));
            }
            return reply(`Updated task **${task.title}**. [Open tasks](/tasks)`);
        }

        const update = message.trim().match(/^(?:set|update|change)\s+(status|title|due date)\s+(?:of|for)\s+task\s+(.+?)\s+to\s+(.+)$/i)
            || message.trim().match(/^(?:set|update|change)\s+task\s+(.+?)\s+(status|title|due date)\s+to\s+(.+)$/i);
        if (update) {
            access.require('tasks', 'view');
            access.require('tasks', 'update');
            const reversed = /^(?:set|update|change)\s+task\s+/i.test(message.trim());
            const fieldName = reversed ? update[2] : update[1];
            const identifier = reversed ? update[1] : update[2];
            const field: TaskField = fieldName.toLowerCase() === 'due date' ? 'dueDate' : fieldName.toLowerCase() as TaskField;
            const value = this.validateValue(field, update[3].trim());
            if (!value) return reply(`That ${fieldName} is invalid. Status must be TODO, IN_PROGRESS, DONE, or CANCELLED; due date must be ISO date-time with timezone.`);
            const matches = await this.searchTasks(access, identifier);
            if (matches.length !== 1) return reply(matches.length ? 'Several accessible tasks match. Use the exact task ID.' : 'I could not find an accessible task with that title or ID.');
            const draft: PendingTaskUpdate = { kind: 'task_update', nonce: randomUUID(), createdAt: Date.now(), taskId: matches[0].id, title: matches[0].title, field, value };
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
            return reply(`Update **${draft.title}** ${fieldName} to **${value}**? Reply **yes** or **cancel**.`);
        }

        const read = message.trim().match(/^(?:show|find|get|read)\s+(?:me\s+)?task\s+(.+)$/i);
        if (!read) return null;
        access.require('tasks', 'view');
        const matches = await this.searchTasks(access, read[1]);
        if (matches.length !== 1) return reply(matches.length ? 'Several accessible tasks match. Use the exact task ID.' : 'I could not find an accessible task with that title or ID.');
        const task = matches[0];
        return reply(`**${task.title}** (Task)\n- Status: ${task.status}\n- Due: ${task.dueDate?.toISOString() || 'Not set'}\n- Assigned to: ${task.assignedToId || 'Unassigned'}\n- Linked lead: ${task.leadId || 'None'}\n- Linked account: ${task.clientId || 'None'}\n- Linked contact: ${task.referenceDoctype === 'Contact' ? task.referenceDocname : 'None'}`);
    }

    private validateValue(field: TaskField, raw: string): string | null {
        if (field === 'status') {
            const status = raw.toUpperCase().replace(/\s+/g, '_');
            return ['TODO', 'IN_PROGRESS', 'DONE', 'CANCELLED'].includes(status) ? status : null;
        }
        if (field === 'title') return raw.length >= 1 && raw.length <= 255 ? raw : null;
        const parsed = z.string().datetime({ offset: true }).safeParse(raw);
        return parsed.success ? new Date(raw).toISOString() : null;
    }

    private async searchTasks(access: CopilotAccess, identifier: string) {
        const value = identifier.trim();
        const id = z.string().uuid().safeParse(value).success;
        return prisma.task.findMany({
            where: mergeWhereWithAccess({ tenantId: access.tenantId, ...(id ? { id: value } : { title: { equals: value, mode: 'insensitive' as const } }) }, access.taskWhere()),
            select: { id: true, title: true, status: true, dueDate: true, assignedToId: true, leadId: true, clientId: true, referenceDoctype: true, referenceDocname: true },
            take: 2,
        });
    }

    private async findTask(access: CopilotAccess, id: string) {
        return prisma.task.findFirst({
            where: mergeWhereWithAccess({ id, tenantId: access.tenantId }, access.taskWhere()),
            select: { id: true, title: true },
        });
    }
}

export const copilotTaskActionService = new CopilotTaskActionService();
