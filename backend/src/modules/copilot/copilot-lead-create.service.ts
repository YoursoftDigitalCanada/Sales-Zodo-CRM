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

type LeadField = 'fullName' | 'email' | 'phone' | 'companyName';
type LeadValues = Partial<Pick<CreateLeadDto, 'firstName' | 'lastName' | 'email' | 'phone' | 'companyName'>>;

interface PendingLeadCreate {
    kind: 'lead_create';
    nonce: string;
    createdAt: number;
    nextField: LeadField | 'confirm';
    values: LeadValues;
}

const FIELD_ORDER: LeadField[] = ['fullName', 'email', 'phone', 'companyName'];
const QUESTIONS: Record<LeadField, string> = {
    fullName: 'What is the lead\'s full name?',
    email: 'What is their work email?',
    phone: 'What is their phone number?',
    companyName: 'What is the company name?',
};
const CONFIRM = /^(yes|confirm|create|create lead)$/i;
const CANCEL = /^(no|cancel|stop)$/i;
const CORRECTION = /^(name|full name|email|phone|company|company name)\s*[:=]\s*(.+)$/i;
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
                if (!CONFIRM.test(message.trim())) {
                    const correction = CORRECTION.exec(message.trim());
                    if (correction) return this.correct(tenantId, employeeId, pending, correction[1], correction[2]);
                    return response(`${this.preview(pending.values)}\n\nReply **yes** to create, **cancel** to stop, or correct a field with **email: new@example.com**.`);
                }
                return this.confirm(req, access, pending);
            }
            return this.collect(tenantId, employeeId, pending, message);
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

    private async collect(tenantId: string, employeeId: string, draft: PendingLeadCreate, answer: string): Promise<CopilotResponse> {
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
        return response(`${this.preview(draft.values)}\n\nReply **yes** to create or **cancel** to stop.`);
    }

    private async correct(tenantId: string, employeeId: string, draft: PendingLeadCreate, label: string, value: string): Promise<CopilotResponse> {
        const field: LeadField = label.toLowerCase().includes('name') && !label.toLowerCase().includes('company')
            ? 'fullName' : label.toLowerCase().includes('company') ? 'companyName' : label.toLowerCase() as LeadField;
        if (field === 'fullName') {
            const parts = value.trim().split(/\s+/).filter(Boolean);
            if (parts.length < 2) return response('Please provide both first and last name.');
            const first = CreateLeadSchema.shape.firstName.safeParse(parts[0]);
            const last = CreateLeadSchema.shape.lastName.safeParse(parts.slice(1).join(' '));
            if (!first.success || !last.success) return response('Please provide a valid first and last name.');
            draft.values.firstName = first.data;
            draft.values.lastName = last.data;
        } else {
            const parsed = CreateLeadSchema.shape[field].safeParse(value.trim());
            if (!parsed.success) return response(parsed.error.issues[0]?.message || `Please provide a valid ${field}.`);
            draft.values[field] = parsed.data;
        }
        const checked = await duplicateDetectionService.findDuplicates(tenantId, draft.values);
        if (checked.hasDuplicates) return response('A possible duplicate exists with those details. Please correct the draft or cancel. Nothing was saved.');
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
        return response(`${this.preview(draft.values)}\n\nReply **yes** to create, **cancel** to stop, or correct another field.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: PendingLeadCreate): Promise<CopilotResponse> {
        const data = authorizeCopilotAction(access, 'lead.create', draft.values) as CreateLeadDto;
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce);
        if (!consumed) return response('That lead creation was already processed or expired. Search leads before trying again.');

        try {
            const lead = await leadsManager.createLead(req, tenantId, data, employeeId);
            return response(`Created lead **${lead.fullName}** for **${data.companyName}**. [Open lead](/leads/${lead.id})`);
        } catch (error) {
            if (error instanceof DuplicateLeadError) {
                return response('A possible duplicate was found before saving. Review leads or ask your manager. Nothing was saved.');
            }
            throw error;
        }
    }

    private preview(values: LeadValues): string {
        return [
            'Please review this lead:',
            `- Name: ${values.firstName} ${values.lastName}`,
            `- Email: ${values.email}`,
            `- Phone: ${values.phone}`,
            `- Company: ${values.companyName}`,
        ].join('\n');
    }
}

export const copilotLeadCreateService = new CopilotLeadCreateService();
