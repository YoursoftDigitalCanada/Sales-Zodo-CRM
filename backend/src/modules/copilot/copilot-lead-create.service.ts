import { randomUUID } from 'crypto';
import { Request } from 'express';
import type { CreateLeadDto } from '@contracts/lead';
import { CreateLeadSchema } from '@contracts/lead';
import { CopilotResponse } from './copilot-intelligence.service';
import { CopilotAccess } from './copilot-permission.guard';
import { authorizeCopilotAction } from './copilot-action-registry';
import { copilotSessionService } from './copilot-session.service';
import { duplicateDetectionService } from '../leads/duplicate-detection.service';
import { leadsManager } from '../leads/leads.manager';
import { DuplicateLeadError } from '../leads/leads.service';
import { prisma } from '../../config/database';
import { PERMISSIONS } from '../../common/constants/permissions';

type LeadField = 'fullName' | 'email' | 'phone' | 'companyName' | 'source' | 'assignedRep' | 'status' | 'budgetRange' | 'purchaseTimeline' | 'useCase';
type LeadValues = Partial<Pick<CreateLeadDto, 'firstName' | 'lastName' | 'email' | 'phone' | 'companyName' | 'leadSourceId' | 'assignedToId' | 'budgetRange' | 'purchaseTimeline' | 'useCase'>>;

interface PendingLeadCreate {
    kind: 'lead_create';
    nonce: string;
    createdAt: number;
    nextField: LeadField | 'confirm';
    values: LeadValues;
    sourceName?: string;
    repName?: string;
    requestedStatus?: 'NEW' | 'CONTACTED' | 'QUALIFIED';
}

const FIELD_ORDER: LeadField[] = ['fullName', 'email', 'phone', 'companyName', 'source', 'assignedRep', 'status', 'budgetRange', 'purchaseTimeline', 'useCase'];
const QUESTIONS: Record<LeadField, string> = {
    fullName: 'What is the lead\'s full name?',
    email: 'What is their work email?',
    phone: 'What is their phone number?',
    companyName: 'What is the company name?',
    source: 'What is the lead source? Enter an existing source name or ID, or **skip**.',
    assignedRep: 'Who should work this lead? Enter an active rep name or ID, **me**, or **auto** for normal assignment.',
    status: 'What is the lead status: **New**, **Contacted**, or **Qualified**?',
    budgetRange: 'What is the budget range? You can say **skip**.',
    purchaseTimeline: 'What is the purchase timeline? You can say **skip**.',
    useCase: 'What is the product use case or requirement? You can say **skip**.',
};
const CONFIRM = /^(yes|confirm|create|create lead)$/i;
const CANCEL = /^(no|cancel|stop)$/i;
const WORKFLOW_TTL_MS = 15 * 60 * 1000;

function response(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotLeadCreateService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const pending = state.pendingAction as unknown as PendingLeadCreate | undefined;

        if (pending?.kind === 'lead_create') {
            access.require('leads', 'create');
            if (Date.now() - pending.createdAt > WORKFLOW_TTL_MS) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return response('That lead draft expired. Say **create a lead** to start again.');
            }
            if (CANCEL.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return response('Lead creation cancelled. Nothing was saved.');
            }
            if (pending.nextField === 'confirm') {
                if (!CONFIRM.test(message.trim())) return response(`${this.preview(pending)}\n\nReply **yes** to create or **cancel** to stop.`);
                return this.confirm(req, access, pending);
            }
            return this.collect(tenantId, employeeId, pending, message, access);
        }

        if (!/\b(?:create|add|new)\s+(?:a\s+|new\s+)?lead\b(?!\s+source)/i.test(message)) return null;
        access.require('leads', 'create');
        const draft: PendingLeadCreate = {
            kind: 'lead_create', nonce: randomUUID(), createdAt: Date.now(),
            nextField: 'fullName', values: {},
        };
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
        return response(QUESTIONS.fullName);
    }

    private async collect(tenantId: string, employeeId: string, draft: PendingLeadCreate, answer: string, access: CopilotAccess): Promise<CopilotResponse> {
        const value = answer.trim();
        const field = draft.nextField as LeadField;
        if (field === 'fullName') {
            const parts = value.split(/\s+/).filter(Boolean);
            if (parts.length < 2) return response('Please provide both first and last name.');
            const firstName = CreateLeadSchema.shape.firstName.safeParse(parts[0]);
            const lastName = CreateLeadSchema.shape.lastName.safeParse(parts.slice(1).join(' '));
            if (!firstName.success || !lastName.success) return response('Please provide a valid first and last name.');
            draft.values.firstName = firstName.data;
            draft.values.lastName = lastName.data;
        } else if (field === 'source') {
            if (value.toLowerCase() !== 'skip') {
                access.requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW, 'lead-sources');
                const sources = await prisma.leadSource.findMany({
                    where: { tenantId, isActive: true, OR: [{ id: value }, { name: { equals: value, mode: 'insensitive' } }] },
                    select: { id: true, name: true }, take: 2,
                });
                if (sources.length !== 1) return response(sources.length ? 'More than one source has that name. Enter its exact ID.' : 'I could not find an active source with that name. Try an exact name or ID.');
                draft.values.leadSourceId = sources[0].id;
                draft.sourceName = sources[0].name;
            }
        } else if (field === 'assignedRep') {
            if (value.toLowerCase() !== 'auto') {
                access.requirePermission(PERMISSIONS.LEADS_ASSIGN, 'leads');
                if (value.toLowerCase() !== 'me') access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
                const [firstName, ...lastName] = value.split(/\s+/);
                const reps = await prisma.employee.findMany({
                    where: { tenantId, isActive: true, ...(value.toLowerCase() === 'me' ? { id: employeeId } : {
                        OR: [{ id: value }, { user: { OR: [
                            { firstName: { equals: value, mode: 'insensitive' } },
                            { lastName: { equals: value, mode: 'insensitive' } },
                            { email: { equals: value, mode: 'insensitive' } },
                        ] } }, ...(lastName.length ? [{ user: {
                            firstName: { equals: firstName, mode: 'insensitive' as const },
                            lastName: { equals: lastName.join(' '), mode: 'insensitive' as const },
                        } }] : [])],
                    }) },
                    select: { id: true, user: { select: { firstName: true, lastName: true } } }, take: 2,
                });
                if (reps.length !== 1) return response(reps.length ? 'More than one active rep matches. Enter the exact employee ID.' : 'I could not find an active rep. Try an exact name, email, or employee ID.');
                draft.values.assignedToId = reps[0].id;
                draft.repName = `${reps[0].user.firstName} ${reps[0].user.lastName}`.trim();
            }
        } else if (field === 'status') {
            const status = value.toUpperCase().replace(/\s+/g, '_');
            if (status !== 'NEW' && status !== 'CONTACTED' && status !== 'QUALIFIED') return response('Choose **New**, **Contacted**, or **Qualified**.');
            if (status !== 'NEW') access.require('leads', 'update');
            draft.requestedStatus = status;
        } else if (field === 'budgetRange' || field === 'purchaseTimeline' || field === 'useCase') {
            if (value.toLowerCase() !== 'skip') {
                const parsed = CreateLeadSchema.shape[field].safeParse(value);
                if (!parsed.success || !value) return response(parsed.success ? `Please provide a valid ${field} or say skip.` : parsed.error.issues[0]?.message || `Please provide a valid ${field}.`);
                draft.values[field] = parsed.data || undefined;
            }
        } else {
            const parsed = CreateLeadSchema.shape[field].safeParse(value);
            if (!parsed.success) return response(parsed.error.issues[0]?.message || `Please provide a valid ${field}.`);
            draft.values[field] = parsed.data;
        }

        const nextIndex = FIELD_ORDER.indexOf(field) + 1;
        if (nextIndex < FIELD_ORDER.length) {
            draft.nextField = FIELD_ORDER[nextIndex];
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
            return response(QUESTIONS[draft.nextField]);
        }

        const checked = await duplicateDetectionService.findDuplicates(tenantId, draft.values);
        if (checked.hasDuplicates) {
            await copilotSessionService.clearState(tenantId, employeeId);
            return response('A possible duplicate already exists. Review leads or ask your manager before creating another record. Nothing was saved.');
        }

        draft.nextField = 'confirm';
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
        return response(`${this.preview(draft)}\n\nReply **yes** to create or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: PendingLeadCreate): Promise<CopilotResponse> {
        const data = authorizeCopilotAction(access, 'lead.create', draft.values) as CreateLeadDto;
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        if (data.leadSourceId) {
            access.requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW, 'lead-sources');
            const source = await prisma.leadSource.findFirst({ where: { id: data.leadSourceId, tenantId, isActive: true }, select: { id: true } });
            if (!source) return response('That lead source is no longer active. Cancel and start again.');
        }
        if (data.assignedToId) {
            access.requirePermission(PERMISSIONS.LEADS_ASSIGN, 'leads');
            if (data.assignedToId !== employeeId) access.requirePermission(PERMISSIONS.USERS_VIEW, 'users');
            const rep = await prisma.employee.findFirst({ where: { id: data.assignedToId, tenantId, isActive: true }, select: { id: true } });
            if (!rep) return response('That assigned rep is no longer active. Cancel and start again.');
        }
        if (draft.requestedStatus && draft.requestedStatus !== 'NEW') access.require('leads', 'update');
        const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce);
        if (!consumed) return response('That lead creation was already processed or expired. Search leads before trying again.');

        try {
            const lead = await leadsManager.createLead(req, tenantId, { ...data, status: 'NEW' }, employeeId);
            if (draft.requestedStatus && draft.requestedStatus !== 'NEW') {
                try {
                    await leadsManager.updateLeadStatus(req, lead.id, tenantId, draft.requestedStatus);
                } catch {
                    return response(`Created lead **${lead.fullName}**, but its requested status could not be applied. It remains **New**. [Open lead](/leads/${lead.id})`);
                }
            }
            return response(`Created lead **${lead.fullName}** for **${data.companyName}**${draft.requestedStatus && draft.requestedStatus !== 'NEW' ? ` as **${draft.requestedStatus}**` : ''}. [Open lead](/leads/${lead.id})`);
        } catch (error) {
            if (error instanceof DuplicateLeadError) {
                return response('A possible duplicate was found before saving. Review leads or ask your manager. Nothing was saved.');
            }
            throw error;
        }
    }

    private preview(draft: PendingLeadCreate): string {
        const values = draft.values;
        return [
            'Please review this lead:',
            `- Name: ${values.firstName} ${values.lastName}`,
            `- Email: ${values.email}`,
            `- Phone: ${values.phone}`,
            `- Company: ${values.companyName}`,
            `- Source: ${draft.sourceName || 'Not specified'}`,
            `- Assigned rep: ${draft.repName || 'Automatic assignment'}`,
            `- Status: ${draft.requestedStatus || 'NEW'}`,
            `- Budget: ${values.budgetRange || 'Not specified'}`,
            `- Timeline: ${values.purchaseTimeline || 'Not specified'}`,
            `- Use case: ${values.useCase || 'Not specified'}`,
        ].join('\n');
    }
}

export const copilotLeadCreateService = new CopilotLeadCreateService();
