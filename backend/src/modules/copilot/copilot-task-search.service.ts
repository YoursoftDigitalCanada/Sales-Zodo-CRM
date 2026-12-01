import { Request } from 'express';
import { Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';
import { copilotTaskStatusService } from './copilot-task-status.service';
import { copilotTaskReassignService } from './copilot-task-reassign.service';
import { copilotTaskDueDateService } from './copilot-task-due-date.service';

const PAGE_SIZE = 10;
const MAX_OFFSET = 190;
const REFERENCE_TTL_MS = 15 * 60 * 1000;
const CLOSED: TaskStatus[] = ['DONE', 'COMPLETED', 'CANCELLED'];
const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });
const negative = /\b(?:don't|do not|never|without)\b/i;
const write = /\b(?:create|add|make|update|change|mark|complete|assign|reassign|transfer|set|move|reschedule|clear|remove|delete)\b/i;

export function isTaskSearchIntent(message: string): boolean {
    return /\btasks?\b/i.test(message) && !negative.test(message) && !write.test(message)
        && (/\b(?:show|list|find|search|which|what|my|mine|mere|overdue|today|tomorrow|pending|blocked|review|completed|done|in.progress|open|all)\b/i.test(message)
            || /\btasks?\s+(?:for|assigned to)\b/i.test(message) || /\b\w+'s\s+tasks?\b/i.test(message)
            || /\b[a-z][a-z .'-]{1,70}\s+ke\s+tasks?\b/i.test(message));
}

function zoneParts(date: Date, zone: string) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
    return { year: values.year, month: values.month, day: values.day, hour: values.hour, minute: values.minute, second: values.second };
}

function localStart(year: number, month: number, day: number, zone: string): Date {
    const target = Date.UTC(year, month - 1, day);
    let instant = target;
    for (let attempt = 0; attempt < 3; attempt++) {
        const local = zoneParts(new Date(instant), zone);
        const rendered = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
        instant += target - rendered;
    }
    return new Date(instant);
}

export function dateWindow(now: Date, zone: string, daysFromToday: number): { start: Date; end: Date } {
    const local = zoneParts(now, zone);
    const target = new Date(Date.UTC(local.year, local.month - 1, local.day + daysFromToday));
    return { start: localStart(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate(), zone),
        end: localStart(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate() + 1, zone) };
}

function statusFilter(message: string): TaskStatus[] | undefined {
    if (/\bin[ -]?progress\b/i.test(message)) return ['IN_PROGRESS'];
    if (/\b(?:completed|done)\b/i.test(message)) return ['COMPLETED', 'DONE'];
    if (/\bblocked\b/i.test(message)) return ['BLOCKED'];
    if (/\breview\b/i.test(message)) return ['REVIEW'];
    if (/\bpending\b/i.test(message)) return ['PENDING'];
    if (/\bto[ -]?do\b/i.test(message)) return ['TODO'];
    if (/\bcancelled|canceled\b/i.test(message)) return ['CANCELLED'];
    return undefined;
}

function assigneeName(message: string): string | null {
    const cleaned = message.replace(/^\s*(?:show|list|find|search)\s+/i, '');
    const possessive = /^([a-z][a-z .'-]{1,70})'s\s+(?:(?:in[ -]?progress|overdue|pending|blocked|completed|review)\s+)?tasks?\b/i.exec(cleaned);
    const hinglish = /^([a-z][a-z .'-]{1,70})\s+ke\s+(?:(?:in[ -]?progress|overdue|pending|blocked|completed|review)\s+)?tasks?\b/i.exec(cleaned);
    const email = /\btasks?\s+(?:for|assigned to)\s+([^\s@]+@[^\s@]+\.[^\s@?.!,]+)/i.exec(message);
    const forName = /\btasks?\s+(?:for|assigned to)\s+([a-z][a-z .'-]{1,70}?)(?=\s+(?:that|which|due|are|with|in|today|tomorrow|overdue|$)|[?.!,]|$)/i.exec(message);
    return (possessive?.[1] || hinglish?.[1] || email?.[1] || forName?.[1] || '').trim() || null;
}

function titleQuery(message: string): string | null {
    const match = /\btasks?\s+(?:containing|about|with title)\s+["“]?([^"”?.!]{2,120})["”]?\s*[?.!]?$/i.exec(message);
    return match?.[1]?.trim() || null;
}

function safeText(value: string): string {
    return value.replace(/[\r\n\t]/g, ' ').replace(/[\\`*_{}\[\]()#+.!<>|~]/g, '\\$&').slice(0, 255);
}

export class CopilotTaskSearchService {
    async tryHandleReference(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const match = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|[1-9]|10)(?:st|nd|rd|th)?\s+task\b/i.exec(message);
        if (!match || negative.test(message)) return null;
        const kind = /\b(?:mark|set|move)\b.*\b(?:complete|completed|done|in[ -]?progress|pending|blocked|review|cancelled|canceled)\b/i.test(message)
            ? 'status' : /\b(?:assign|reassign|transfer)\b/i.test(message) ? 'reassign'
                : /\b(?:set|update|change|reschedule|move|clear|remove)\b.*\b(?:due|follow[ -]?up)\s+date\b/i.test(message) ? 'due' : null;
        if (!kind) return null;
        access.require('tasks', 'view');
        const tenantId = req.context.tenantId, employeeId = req.employee!.id;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const state = await copilotSessionService.getState(tenantId, employeeId);
        if (state.pendingAction) return reply('Finish or cancel the current CRM action first.');
        const results = state.lastTaskResults;
        if (!results || Date.now() - results.createdAt > REFERENCE_TTL_MS) return reply('That task list expired. Search for tasks again.');
        const words = ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth'];
        const n = words.indexOf(match[1].toLowerCase()) + 1 || Number(match[1].replace(/(?:st|nd|rd|th)$/i, ''));
        const id = results.ids[n - 1];
        if (!id) return reply('That number is not on the latest task page. Search again or choose a listed number.');
        if (kind === 'status') {
            const status = /\b(in[ -]?progress|complete|completed|done|pending|blocked|review|cancelled|canceled)\b/i.exec(message)?.[1];
            if (!status) return reply('Choose a task status.');
            await copilotTaskStatusService.tryHandle(req, 'update task status', access);
            const selected = await copilotTaskStatusService.tryHandle(req, id, access);
            if (!selected?.answer.includes('What status')) return selected;
            return copilotTaskStatusService.tryHandle(req, status, access);
        }
        if (kind === 'reassign') {
            const person = /\bto\s+(.+?)\s*[.!?]?$/i.exec(message)?.[1]?.trim();
            await copilotTaskReassignService.tryHandle(req, 'reassign task', access);
            const selected = await copilotTaskReassignService.tryHandle(req, id, access);
            if (!selected?.answer.includes('Who should own')) return selected;
            return person ? copilotTaskReassignService.tryHandle(req, person, access) : selected;
        }
        const date = /\b(?:to|as)\s+(\d{4}-\d{2}-\d{2}|clear|remove|none)\s*[.!?]?$/i.exec(message)?.[1];
        await copilotTaskDueDateService.tryHandle(req, 'update task follow-up date', access);
        const selected = await copilotTaskDueDateService.tryHandle(req, id, access);
        if (!selected?.answer.includes('Enter the new date')) return selected;
        return date ? copilotTaskDueDateService.tryHandle(req, date, access) : selected;
    }

    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = req.context.tenantId, employeeId = req.employee!.id;
        if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const more = /^\s*(?:more|show more|next page|aur dikhao)\s*[.!?]?\s*$/i.test(message);
        if (!more && !isTaskSearchIntent(message)) return null;
        access.require('tasks', 'view');
        if (state.pendingAction) return reply('Finish or cancel the current CRM action before searching tasks.');
        const previous = state.lastTaskResults;
        if (more && (!previous || Date.now() - previous.createdAt > REFERENCE_TTL_MS)) {
            return reply('That task list expired. Ask for tasks again.');
        }
        const query = more ? previous!.query : message;
        const offset = more ? previous!.offset + PAGE_SIZE : 0;
        if (offset > MAX_OFFSET) return reply('This search is limited to 200 tasks. Narrow the filters and search again.');
        const owner = assigneeName(query);
        if (!owner && /\btasks?\s+(?:for|assigned to)\b/i.test(query)) {
            return reply('Enter the employee’s exact name or work email after “tasks for”.');
        }
        let assignedToId: string | undefined;
        let createdById: string | undefined;
        if (owner) {
            const tokens = owner.split(/\s+/);
            const people = await prisma.employee.findMany({ where: { tenantId, isActive: true, user: { OR: [
                { email: { equals: owner, mode: 'insensitive' } },
                ...(tokens.length > 1 ? [{ AND: [{ firstName: { equals: tokens[0], mode: 'insensitive' as const } },
                    { lastName: { equals: tokens.slice(1).join(' '), mode: 'insensitive' as const } }] }] :
                    [{ firstName: { equals: owner, mode: 'insensitive' as const } }, { lastName: { equals: owner, mode: 'insensitive' as const } }]),
            ] } }, select: { id: true, user: { select: { email: true } } }, take: 11 });
            if (people.length !== 1) {
                if (!more) await copilotSessionService.setState(tenantId, employeeId, { ...state, lastTaskResults: null });
                return reply(people.length === 0
                ? 'No active employee matched. Use their exact work email.'
                : `Several employees matched. Use an exact work email: ${people.slice(0, 10).map(p => p.user.email).join(', ')}.`);
            }
            assignedToId = people[0].id;
        } else if (/\b(?:my|mine|mere)\b/i.test(query)) {
            if (/\b(?:created|made|banaye)\b/i.test(query)) createdById = employeeId;
            else assignedToId = employeeId;
        }
        const status = statusFilter(query);
        const overdue = /\boverdue|past due\b/i.test(query);
        if (overdue && status?.some(value => CLOSED.includes(value))) return reply('Completed or cancelled tasks cannot be overdue. Choose one filter.');
        const today = /\btoday|aaj\b/i.test(query);
        const tomorrow = /\btomorrow|kal\b/i.test(query);
        if (today && tomorrow) return reply('Choose today or tomorrow for the due-date filter.');
        if (overdue && (today || tomorrow)) return reply('Choose overdue or a specific day, not both.');
        const settings = today || tomorrow ? await prisma.tenantSettings.findUnique({ where: { tenantId }, select: { timezone: true } }) : null;
        let zone = settings?.timezone || 'UTC';
        try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { zone = 'UTC'; }
        const window = today || tomorrow ? dateWindow(new Date(), zone, tomorrow ? 1 : 0) : null;
        const dueDate: Prisma.DateTimeNullableFilter | undefined = overdue ? { lt: new Date(), not: null }
            : window ? { gte: window.start, lt: window.end } : undefined;
        const base: Prisma.TaskWhereInput = { tenantId, parentTaskId: null,
            ...(assignedToId ? { assignedToId } : {}), ...(createdById ? { createdById } : {}),
            ...(status ? { status: { in: status } } : overdue || /\bopen\b/i.test(query) ? { status: { notIn: CLOSED } } : {}),
            ...(dueDate ? { dueDate } : {}),
            ...(titleQuery(query) ? { title: { contains: titleQuery(query)!, mode: 'insensitive' } } : {}),
        };
        const where = mergeWhereWithAccess(base, buildTaskAccessWhere(access.dataAccess));
        const [tasks, total] = await Promise.all([
            prisma.task.findMany({ where,
                select: { id: true, title: true, status: true, dueDate: true, assignedTo: { select: { user: { select: { firstName: true, lastName: true } } } } },
                orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], skip: offset, take: PAGE_SIZE + 1 }),
            prisma.task.count({ where }),
        ]);
        const page = tasks.slice(0, PAGE_SIZE);
        if (page.length === 0) {
            if (!more) await copilotSessionService.setState(tenantId, employeeId, { ...state, lastTaskResults: null });
            return reply(more ? 'No more accessible tasks matched.' : 'No accessible tasks matched.');
        }
        await copilotSessionService.setState(tenantId, employeeId, { ...state, lastTaskResults: { ids: page.map(t => t.id), query, offset, createdAt: Date.now() } });
        const lines = page.map((task, index) => {
            const who = task.assignedTo ? `${task.assignedTo.user.firstName} ${task.assignedTo.user.lastName}`.trim() : 'Unassigned';
            return `${index + 1}. [${safeText(task.title)}](/tasks?taskId=${task.id}) — ${task.status}; due ${task.dueDate?.toISOString() || 'not set'}; assigned to ${safeText(who)}`;
        });
        return reply(`Showing ${offset + 1}–${offset + page.length} of ${total} accessible tasks:\n${lines.join('\n')}\n\n${tasks.length > PAGE_SIZE ? 'Say **more** for the next page. ' : ''}You can refer to a task by number from this page for the next 15 minutes.`);
    }
}

export const copilotTaskSearchService = new CopilotTaskSearchService();
