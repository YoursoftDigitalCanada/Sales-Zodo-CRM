import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createClientSchema } from '../clients/clients.validators';
import { createContactSchema } from '../contacts/contacts.validators';
import { createTaskSchema } from '../tasks/tasks.validators';
import { clientsService } from '../clients/clients.service';
import { contactsService } from '../contacts/contacts.service';
import { tasksService } from '../tasks/tasks.service';
import { CopilotResponse } from './copilot-intelligence.service';
import { CopilotAccess, CopilotResource } from './copilot-permission.guard';
import { authorizeCopilotAction } from './copilot-action-registry';
import { copilotSessionService } from './copilot-session.service';

type Entity = 'account' | 'contact' | 'task';
type Field = 'name' | 'email' | 'phone' | 'account' | 'title' | 'dueDate' | 'link' | 'assignee';
type Values = Record<string, string>;

interface Draft {
    kind: 'record_create';
    entity: Entity;
    nonce: string;
    createdAt: number;
    index: number;
    values: Values;
    labels: Record<string, string>;
}

const FIELDS: Record<Entity, Field[]> = {
    account: ['name', 'email', 'phone'],
    contact: ['name', 'email', 'phone', 'account'],
    task: ['title', 'dueDate', 'link', 'assignee'],
};
const QUESTIONS: Record<Field, string> = {
    name: 'What is the full name?',
    email: 'What is the email address?',
    phone: 'What is the phone number?',
    account: 'Which account should this contact belong to? Enter its exact name or ID.',
    title: 'What is the task title?',
    dueDate: 'When is it due? Enter an ISO date and time with timezone, such as 2026-12-01T14:00:00Z, or **skip**.',
    link: 'Which record is this task for? Enter **lead**, **account**, **contact**, or **deal** followed by its ID, or **none**.',
    assignee: 'Who owns the task? Enter **me**, an active employee email or ID, or **unassigned**.',
};
const CONFIRM = /^(yes|confirm|create|create account|create contact|create task)$/i;
const CANCEL = /^(no|cancel|stop)$/i;
const UUID = z.string().uuid();

function reply(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotRecordCreateService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'record_create') {
            const resource = this.resource(draft.entity);
            access.require(resource, 'create');
            if (Date.now() - draft.createdAt > 15 * 60 * 1000) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That draft expired. Nothing was saved.');
            }
            if (CANCEL.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Creation cancelled. Nothing was saved.');
            }
            if (draft.index === FIELDS[draft.entity].length) {
                if (!CONFIRM.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to create or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(draft, message, access, employeeId);
        }

        const intent = message.trim().match(/^(?:please\s+)?(?:create|add|new)\s+(?:a\s+|an\s+)?(account|organization|client|contact|task)$/i);
        if (!intent) return null;
        const entity: Entity = /^(account|organization|client)$/i.test(intent[1]) ? 'account' : intent[1].toLowerCase() as Entity;
        access.require(this.resource(entity), 'create');
        const next: Draft = { kind: 'record_create', entity, nonce: randomUUID(), createdAt: Date.now(), index: 0, values: {}, labels: {} };
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
        return reply(entity === 'account' ? 'What is the account or company name?' : QUESTIONS[FIELDS[entity][0]]);
    }

    private resource(entity: Entity): CopilotResource {
        return entity === 'account' ? 'clients' : entity === 'contact' ? 'contacts' : 'tasks';
    }

    private async collect(draft: Draft, answer: string, access: CopilotAccess, employeeId: string): Promise<CopilotResponse> {
        const field = FIELDS[draft.entity][draft.index];
        const value = answer.trim();
        if (!value) return reply(QUESTIONS[field]);
        if (field === 'name' || field === 'title') {
            const maximum = field === 'title' ? 255 : 255;
            if (value.length > maximum) return reply(`That ${field} is too long.`);
            if (field === 'name' && draft.entity === 'contact' && value.split(/\s+/).length < 2) return reply('Please provide first and last name.');
            draft.values[field] = value;
        } else if (field === 'email') {
            if (!z.string().email().safeParse(value).success) return reply('Please enter a valid email address.');
            draft.values.email = value;
        } else if (field === 'phone') {
            if (value.length > 30) return reply('Please enter a valid phone number.');
            draft.values.phone = value;
        } else if (field === 'account') {
            access.require('clients', 'view');
            const matches = await prisma.client.findMany({
                where: mergeWhereWithAccess({ tenantId: access.tenantId, OR: [{ id: value }, { clientName: { equals: value, mode: 'insensitive' as const } }] }, access.clientWhere()),
                select: { id: true, clientName: true }, take: 2,
            });
            if (matches.length !== 1) return reply(matches.length ? 'More than one account matches. Enter its exact ID.' : 'I could not find an accessible account. Enter an exact name or ID.');
            draft.values.companyId = matches[0].id;
            draft.labels.account = matches[0].clientName;
        } else if (field === 'dueDate') {
            if (value.toLowerCase() !== 'skip') {
                const date = z.string().datetime({ offset: true }).safeParse(value);
                if (!date.success || new Date(value).getTime() <= Date.now()) return reply('Enter a future ISO date and time with timezone, or say **skip**.');
                draft.values.dueDate = new Date(value).toISOString();
            }
        } else if (field === 'link') {
            if (value.toLowerCase() !== 'none') {
                const match = value.match(/^(lead|account|contact|deal)\s+([a-f0-9-]+)$/i);
                if (!match || !UUID.safeParse(match[2]).success) return reply('Enter lead, account, contact, or deal followed by its UUID, or **none**.');
                const kind = match[1].toLowerCase() as 'lead' | 'account' | 'contact' | 'deal';
                const linked = await this.findLinked(access, kind, match[2]);
                if (!linked) return reply('That linked record is not available to you. Enter another ID or **none**.');
                draft.values[kind === 'account' ? 'clientId' : kind === 'deal' ? 'projectId' : `${kind}Id`] = match[2];
                draft.labels.link = `${kind}: ${linked}`;
            }
        } else if (field === 'assignee') {
            if (value.toLowerCase() !== 'unassigned') {
                access.requirePermission(PERMISSIONS.TASKS_ASSIGN, 'tasks');
                if (value.toLowerCase() !== 'me') access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
                const matches = await prisma.employee.findMany({
                    where: { tenantId: access.tenantId, isActive: true, ...(value.toLowerCase() === 'me' ? { id: employeeId } : {
                        OR: [{ id: value }, { user: { email: { equals: value, mode: 'insensitive' } } }],
                    }) },
                    select: { id: true, user: { select: { firstName: true, lastName: true } } }, take: 2,
                });
                if (matches.length !== 1) return reply(matches.length ? 'More than one employee matches. Enter an exact ID.' : 'I could not find an active employee. Enter an email or ID.');
                draft.values.assignedToId = matches[0].id;
                draft.labels.assignee = `${matches[0].user.firstName} ${matches[0].user.lastName}`.trim();
            }
        }

        draft.index++;
        if (draft.index < FIELDS[draft.entity].length) {
            await copilotSessionService.setState(access.tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
            return reply(QUESTIONS[FIELDS[draft.entity][draft.index]]);
        }
        if (draft.entity === 'account' && await this.accountDuplicate(access.tenantId, draft.values.name)) {
            await copilotSessionService.clearState(access.tenantId, employeeId);
            return reply('An account with that name already exists. Nothing was saved.');
        }
        await copilotSessionService.setState(access.tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
        return reply(`${this.preview(draft)}\n\nReply **yes** to create or **cancel** to stop.`);
    }

    private async findLinked(access: CopilotAccess, kind: 'lead' | 'account' | 'contact' | 'deal', id: string): Promise<string | null> {
        const tenantId = access.tenantId;
        if (kind === 'deal') {
            access.require('projects', 'view');
            const deal = await prisma.project.findFirst({ where: mergeWhereWithAccess({ id, tenantId, deletedAt: null }, access.projectWhere()), select: { name: true } });
            return deal?.name || null;
        }
        if (kind === 'lead') {
            access.require('leads', 'view');
            const lead = await prisma.lead.findFirst({ where: mergeWhereWithAccess({ id, tenantId }, access.leadWhere()), select: { firstName: true, lastName: true } });
            return lead ? `${lead.firstName} ${lead.lastName}` : null;
        }
        if (kind === 'account') {
            access.require('clients', 'view');
            const account = await prisma.client.findFirst({ where: mergeWhereWithAccess({ id, tenantId }, access.clientWhere()), select: { clientName: true } });
            return account?.clientName || null;
        }
        access.require('contacts', 'view');
        const contact = await prisma.contact.findFirst({ where: mergeWhereWithAccess({ id, tenantId }, access.contactWhere()), select: { contactName: true } });
        return contact?.contactName || null;
    }

    private async accountDuplicate(tenantId: string, name: string): Promise<boolean> {
        return Boolean(await prisma.client.findFirst({ where: { tenantId, clientName: { equals: name, mode: 'insensitive' } }, select: { id: true } }));
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        access.require(this.resource(draft.entity), 'create');
        if (draft.entity === 'account' && await this.accountDuplicate(tenantId, draft.values.name)) return reply('An account with that name already exists. Cancel this draft and search accounts.');
        if (draft.entity === 'contact') {
            if (!await this.findLinked(access, 'account', draft.values.companyId)) return reply('The linked account is no longer available. Cancel and start again.');
        }
        if (draft.entity === 'task') {
            for (const kind of ['lead', 'account', 'contact', 'deal'] as const) {
                const id = draft.values[kind === 'account' ? 'clientId' : kind === 'deal' ? 'projectId' : `${kind}Id`];
                if (id && !await this.findLinked(access, kind, id)) {
                    return reply('The linked record is no longer available. Cancel and start again.');
                }
            }
            if (draft.values.assignedToId) {
                access.requirePermission(PERMISSIONS.TASKS_ASSIGN, 'tasks');
                if (draft.values.assignedToId !== employeeId) access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
                if (!await prisma.employee.findFirst({ where: { id: draft.values.assignedToId, tenantId, isActive: true }, select: { id: true } })) {
                    return reply('The assigned employee is no longer active. Cancel and start again.');
                }
            }
        }
        const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce);
        if (!consumed) return reply('This creation was already processed or expired. Search records before retrying.');

        if (draft.entity === 'account') {
            const input = authorizeCopilotAction(access, 'client.create', {
                clientName: draft.values.name, primaryEmail: draft.values.email, primaryPhone: draft.values.phone,
            });
            const data = createClientSchema.shape.body.parse({ ...input as object, clientType: 'BUSINESS', status: 'PROSPECT', lifecycleStage: 'PROSPECT' });
            const account = await clientsService.create(tenantId, data, req.employee!.userId);
            return reply(`Created account **${account.clientName}**. [Open accounts](/accounts)`);
        }
        if (draft.entity === 'contact') {
            const [firstName, ...rest] = draft.values.name.split(/\s+/);
            const input = authorizeCopilotAction(access, 'contact.create', {
                firstName, lastName: rest.join(' '), email: draft.values.email, mobilePhone: draft.values.phone, companyId: draft.values.companyId,
            });
            const data = createContactSchema.shape.body.parse(input);
            const contact = await contactsService.create(tenantId, data, access.dataAccess);
            return reply(`Created contact **${contact.contactName}** for **${draft.labels.account}**. [Open contacts](/contacts)`);
        }
        const input = authorizeCopilotAction(access, 'task.create', draft.values);
        const data = createTaskSchema.shape.body.parse(input);
        const task = await tasksService.create(tenantId, data, employeeId);
        return reply(`Created task **${task.title}**. [Open tasks](/tasks)`);
    }

    private preview(draft: Draft): string {
        if (draft.entity === 'account') return `Please review this account:\n- Name: ${draft.values.name}\n- Email: ${draft.values.email}\n- Phone: ${draft.values.phone}`;
        if (draft.entity === 'contact') return `Please review this contact:\n- Name: ${draft.values.name}\n- Email: ${draft.values.email}\n- Phone: ${draft.values.phone}\n- Account: ${draft.labels.account}`;
        return `Please review this task:\n- Title: ${draft.values.title}\n- Due: ${draft.values.dueDate || 'Not set'}\n- Linked record: ${draft.labels.link || 'None'}\n- Assigned to: ${draft.labels.assignee || 'Unassigned'}`;
    }
}

export const copilotRecordCreateService = new CopilotRecordCreateService();
