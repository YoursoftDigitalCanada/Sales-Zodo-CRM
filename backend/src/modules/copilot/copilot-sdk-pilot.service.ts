import { fork } from 'child_process';
import path from 'path';
import { Request } from 'express';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotLeadCreateService } from './copilot-lead-create.service';
import { copilotSessionService } from './copilot-session.service';
import { copilotTaskCreateService } from './copilot-task-create.service';
import { copilotTaskReassignService } from './copilot-task-reassign.service';
import { copilotTaskStatusService } from './copilot-task-status.service';
import { copilotTaskDueDateService } from './copilot-task-due-date.service';

const TIMEOUT_MS = 15000;
const MAX_TOOL_CALLS = 4;

export function sdkPilotEnabled(tenantId: string): boolean {
    return (process.env.COPILOT_SDK_TENANTS || '').split(',').map(v => v.trim()).includes(tenantId);
}

export function isLeadReadIntent(message: string): boolean {
    return /\b(lead|leads)\b/i.test(message) && /\b(find|search|show|list|details?|who|which|tell)\b/i.test(message)
        && !/\b(create|add|update|delete|assign|send|call)\b/i.test(message);
}

export function isLeadCreateIntent(message: string): boolean {
    return /\b(?:create|add|new)\s+(?:a\s+|new\s+)?lead\b(?!\s+source)/i.test(message)
        && !/\b(?:don't|do not|never|without)\b/i.test(message);
}

export async function runLeadCreatePilot(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    access.require('leads', 'create');
    if (access.tenantId !== req.context.tenantId) throw new Error('Tenant mismatch');
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY || '', COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini' },
    });
    return new Promise<CopilotResponse | null>((resolve, reject) => {
        let settled = false;
        const finish = (result: CopilotResponse | null, error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        child.on('error', () => finish(null));
        child.on('exit', () => finish(null));
        child.on('message', async (raw: any) => {
            if (raw?.type === 'error' || raw?.type === 'result') return finish(null);
            if (raw?.type !== 'tool' || raw.name !== 'begin_lead_create') return;
            try {
                const state = await copilotSessionService.getState(access.tenantId, req.employee!.id);
                if (state.pendingAction) {
                    return finish({ answer: 'Finish or cancel your current CRM action before starting another lead.', suggestedActions: [], suggestedFollowUps: [] });
                }
                const response = await copilotLeadCreateService.tryHandle(req, 'create a lead', access);
                finish(response);
            } catch (error: any) {
                finish(null, error);
            }
        });
        child.send({ type: 'run', mode: 'lead_create', text: message.slice(0, 2000) });
    });
}

export async function runTaskCreatePilot(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    access.require('tasks', 'create');
    if (access.tenantId !== req.context.tenantId) throw new Error('Tenant mismatch');
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY || '', COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini' },
    });
    return new Promise<CopilotResponse | null>((resolve, reject) => {
        let settled = false;
        const finish = (result: CopilotResponse | null, error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        child.on('error', () => finish(null));
        child.on('exit', () => finish(null));
        child.on('message', async (raw: any) => {
            if (raw?.type === 'error' || raw?.type === 'result') return finish(null);
            if (raw?.type !== 'tool' || raw.name !== 'begin_task_create') return;
            try {
                const response = await copilotTaskCreateService.tryHandle(req, 'create a task', access);
                finish(response);
            } catch (error: any) {
                finish(null, error);
            }
        });
        child.send({ type: 'run', mode: 'task_create', text: message.slice(0, 2000) });
    });
}

export async function runTaskReassignPilot(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    access.require('tasks', 'view');
    access.requireTaskAssign();
    if (access.tenantId !== req.context.tenantId) throw new Error('Tenant mismatch');
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY || '', COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini' },
    });
    return new Promise<CopilotResponse | null>((resolve, reject) => {
        let settled = false;
        const finish = (result: CopilotResponse | null, error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        child.on('error', () => finish(null));
        child.on('exit', () => finish(null));
        child.on('message', async (raw: any) => {
            if (raw?.type === 'error' || raw?.type === 'result') return finish(null);
            if (raw?.type !== 'tool' || raw.name !== 'begin_task_reassign') return;
            try {
                const response = await copilotTaskReassignService.tryHandle(req, 'reassign task', access);
                finish(response);
            } catch (error: any) {
                finish(null, error);
            }
        });
        child.send({ type: 'run', mode: 'task_reassign', text: message.slice(0, 2000) });
    });
}

export async function runTaskStatusPilot(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    access.require('tasks', 'view'); access.require('tasks', 'update');
    if (access.tenantId !== req.context.tenantId) throw new Error('Tenant mismatch');
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY || '', COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini' },
    });
    return new Promise<CopilotResponse | null>((resolve, reject) => {
        let settled = false;
        const finish = (result: CopilotResponse | null, error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        child.on('error', () => finish(null));
        child.on('exit', () => finish(null));
        child.on('message', async (raw: any) => {
            if (raw?.type === 'error' || raw?.type === 'result') return finish(null);
            if (raw?.type !== 'tool' || raw.name !== 'begin_task_status_update') return;
            try {
                const response = await copilotTaskStatusService.tryHandle(req, 'update task status', access);
                finish(response);
            } catch (error: any) {
                finish(null, error);
            }
        });
        child.send({ type: 'run', mode: 'task_status', text: message.slice(0, 2000) });
    });
}

export async function runTaskDueDatePilot(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    access.require('tasks', 'view'); access.require('tasks', 'update');
    if (access.tenantId !== req.context.tenantId) throw new Error('Tenant mismatch');
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { OPENAI_API_KEY: process.env.OPENAI_API_KEY || '', COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini' },
    });
    return new Promise<CopilotResponse | null>((resolve, reject) => {
        let settled = false;
        const finish = (result: CopilotResponse | null, error?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(result);
        };
        const timer = setTimeout(() => finish(null), TIMEOUT_MS);
        child.on('error', () => finish(null));
        child.on('exit', () => finish(null));
        child.on('message', async (raw: any) => {
            if (raw?.type === 'error' || raw?.type === 'result') return finish(null);
            if (raw?.type !== 'tool' || raw.name !== 'begin_task_due_date_update') return;
            try {
                const response = await copilotTaskDueDateService.tryHandle(req, 'update task follow-up date', access);
                finish(response);
            } catch (error: any) {
                finish(null, error);
            }
        });
        child.send({ type: 'run', mode: 'task_due_date', text: message.slice(0, 2000) });
    });
}

export async function runReadOnlyLeadPilot(tenantId: string, message: string, access: CopilotAccess): Promise<string> {
    access.require('leads', 'view');
    if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
    // The release build links this package inside backend/dist, alongside the compiled API.
    const workerPath = path.resolve(__dirname, '../../../../agent-runtime/index.mjs');
    const child = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: {
            OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
            COPILOT_SDK_MODEL: process.env.COPILOT_SDK_MODEL || 'gpt-4.1-mini',
        },
    });
    let toolCalls = 0;
    return new Promise<string>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error, answer?: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            child.kill();
            if (error) reject(error);
            else resolve(answer || 'I could not find a reliable answer.');
        };
        const timer = setTimeout(() => finish(new Error('Agent timed out')), TIMEOUT_MS);
        child.on('error', error => finish(error));
        child.on('exit', code => { if (!settled) finish(new Error(`Agent exited: ${code}`)); });
        child.on('message', async (raw: any) => {
            if (raw?.type === 'result') return finish(undefined, String(raw.answer).slice(0, 4000));
            if (raw?.type === 'error') return finish(new Error(String(raw.error)));
            if (raw?.type !== 'tool') return;
            const id = raw.id;
            try {
                if (++toolCalls > MAX_TOOL_CALLS) throw new Error('Tool limit reached');
                access.require('leads', 'view');
                const result = await executeReadTool(tenantId, access, raw.name, raw.args);
                if (!settled) child.send({ type: 'tool_result', id, result });
            } catch (error: any) {
                if (!settled) child.send({ type: 'tool_result', id, error: error?.message || 'Tool failed' });
            }
        });
        child.send({ type: 'run', text: message.slice(0, 2000) });
    });
}

export async function executeReadTool(tenantId: string, access: CopilotAccess, name: string, args: any) {
    if (access.tenantId !== tenantId) throw new Error('Tenant mismatch');
    access.require('leads', 'view');
    if (name === 'get_lead') {
        const id = String(args?.id || '');
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('Invalid lead ID');
        const row = await prisma.lead.findFirst({ where: mergeWhereWithAccess({ tenantId, id }, access.leadWhere()) });
        return row ? publicLead(row) : null;
    }
    if (name === 'search_leads') {
        const query = String(args?.query || '').trim().slice(0, 120);
        if (query.length < 2) throw new Error('Search query too short');
        const where = mergeWhereWithAccess({ tenantId, OR: [
            { firstName: { contains: query, mode: 'insensitive' as const } },
            { lastName: { contains: query, mode: 'insensitive' as const } },
            { companyName: { contains: query, mode: 'insensitive' as const } },
            { email: { contains: query, mode: 'insensitive' as const } },
            { phone: { contains: query, mode: 'insensitive' as const } },
        ] }, access.leadWhere());
        const rows = await prisma.lead.findMany({ where, take: 10, orderBy: { updatedAt: 'desc' } });
        return rows.map(publicLead);
    }
    throw new Error('Unknown tool');
}

function publicLead(row: any) {
    return { id: row.id, name: `${row.firstName || ''} ${row.lastName || ''}`.trim(), company: row.companyName,
        email: row.email, phone: row.phone, status: row.status, notes: String(row.notes || '').slice(0, 500) };
}
