import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';
import { tasksService } from '../tasks/tasks.service';
import { createTaskSchema } from '../tasks/tasks.validators';

type Field = 'title' | 'assignee' | 'dueDate' | 'priority' | 'confirm';
interface Draft {
    kind: 'task_create'; nonce: string; createdAt: number; nextField: Field;
    values: { title?: string; assignedToId?: string | null; assigneeLabel?: string; dueDate?: string | null; priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' };
}
const TTL_MS = 15 * 60 * 1000;
const intent = /\b(?:create|add|make|new)\s+(?:a\s+|new\s+)?task\b/i;
const negative = /\b(?:don't|do not|never|without)\b/i;
const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });

export function isTaskCreateIntent(message: string): boolean {
    return intent.test(message) && !negative.test(message);
}

export class CopilotTaskCreateService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = req.context.tenantId;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'task_create') {
            access.require('tasks', 'create');
            if (Date.now() - draft.createdAt > TTL_MS) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That task draft expired. Say **create a task** to start again.');
            }
            if (/^(cancel|stop|no)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Task creation cancelled. Nothing was saved.');
            }
            if (draft.nextField === 'confirm') {
                if (!/^(yes|confirm|create)$/i.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to create or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message);
        }
        if (!isTaskCreateIntent(message)) return null;
        access.require('tasks', 'create');
        if (state.pendingAction) return reply('Finish or cancel your current CRM action before starting a task.');
        const next: Draft = { kind: 'task_create', nonce: randomUUID(), createdAt: Date.now(), nextField: 'title', values: {} };
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
        return reply('What is the task title?');
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, message: string): Promise<CopilotResponse> {
        const value = message.trim();
        const tenantId = req.context.tenantId;
        const employeeId = req.employee!.id;
        if (draft.nextField === 'title') {
            const parsed = z.string().min(1).max(255).safeParse(value);
            if (!parsed.success) return reply('Please provide a task title of 1–255 characters.');
            draft.values.title = parsed.data;
            draft.nextField = 'assignee';
            await this.save(tenantId, employeeId, draft);
            return reply('Who should own this task? Reply **me**, an employee’s full name or work email, or **unassigned**.');
        }
        if (draft.nextField === 'assignee') {
            if (/^(unassigned|none)$/i.test(value)) {
                draft.values.assignedToId = null;
                draft.values.assigneeLabel = 'Unassigned';
            } else {
                access.requireTaskAssign();
                if (/^me$/i.test(value)) {
                    draft.values.assignedToId = employeeId;
                    draft.values.assigneeLabel = 'You';
                } else {
                    const names = value.split(/\s+/);
                    const people = await prisma.employee.findMany({
                        where: { tenantId, isActive: true, user: { OR: [
                            { email: { equals: value, mode: 'insensitive' } },
                            ...(names.length > 1 ? [{ AND: [
                                { firstName: { equals: names[0], mode: 'insensitive' as const } },
                                { lastName: { equals: names.slice(1).join(' '), mode: 'insensitive' as const } },
                            ] }] : [
                                { firstName: { equals: value, mode: 'insensitive' as const } },
                                { lastName: { equals: value, mode: 'insensitive' as const } },
                            ]),
                        ] } },
                        select: { id: true, user: { select: { firstName: true, lastName: true, email: true } } }, take: 11,
                    });
                    if (people.length !== 1) {
                        return reply(people.length === 0
                            ? 'No active employee matched. Please enter their exact work email, **me**, or **unassigned**.'
                            : `Several employees matched. Enter the exact work email: ${people.slice(0, 10).map(p => p.user.email).join(', ')}.`);
                    }
                    draft.values.assignedToId = people[0].id;
                    draft.values.assigneeLabel = `${people[0].user.firstName} ${people[0].user.lastName}`;
                }
            }
            draft.nextField = 'dueDate';
            await this.save(tenantId, employeeId, draft);
            return reply('When is it due? Enter date and time with timezone, for example **2026-12-05T17:00:00-05:00**, or **none**.');
        }
        if (draft.nextField === 'dueDate') {
            if (/^(none|no due date)$/i.test(value)) draft.values.dueDate = null;
            else {
                const parsed = z.string().datetime({ offset: true }).safeParse(value);
                if (!parsed.success) return reply('Use a date and time with timezone, such as **2026-12-05T17:00:00-05:00**, or **none**.');
                draft.values.dueDate = new Date(parsed.data).toISOString();
            }
            draft.nextField = 'priority';
            await this.save(tenantId, employeeId, draft);
            return reply('What priority? Reply **low**, **medium**, **high**, or **urgent**.');
        }
        const priority = value.toUpperCase();
        if (!['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)) return reply('Reply **low**, **medium**, **high**, or **urgent**.');
        draft.values.priority = priority as Draft['values']['priority'];
        draft.nextField = 'confirm';
        await this.save(tenantId, employeeId, draft);
        return reply(`${this.preview(draft)}\n\nReply **yes** to create or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        access.require('tasks', 'create');
        if (draft.values.assignedToId) access.requireTaskAssign();
        const data = { title: draft.values.title, assignedToId: draft.values.assignedToId,
            dueDate: draft.values.dueDate, priority: draft.values.priority, status: 'TODO', tags: [], subtasks: [] };
        const parsed = createTaskSchema.parse({ body: data }).body;
        const consumed = await copilotSessionService.consumePendingAction(req.context.tenantId, req.employee!.id, draft.kind, draft.nonce);
        if (!consumed) return reply('That task creation was already processed or expired. Check tasks before trying again.');
        const task = await tasksService.create(req.context.tenantId, parsed, req.employee!.id);
        return reply(`Created task **${task.title}**. [Open task](/tasks?taskId=${task.id})`);
    }

    private save(tenantId: string, employeeId: string, draft: Draft) {
        return copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
    }
    private preview(draft: Draft): string {
        return ['Please review this task:', `- Title: ${draft.values.title}`, `- Assigned to: ${draft.values.assigneeLabel}`,
            `- Due: ${draft.values.dueDate || 'No due date'}`, `- Priority: ${draft.values.priority}`].join('\n');
    }
}

export const copilotTaskCreateService = new CopilotTaskCreateService();
