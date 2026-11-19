import { z } from 'zod';
import { CopilotAccess, CopilotResource } from './copilot-permission.guard';
import { CreateLeadSchema } from '@contracts/lead';

const recordSearchSchema = z.object({
    name: z.string().trim().max(255).optional(),
    email: z.string().trim().max(255).optional(),
    phone: z.string().trim().max(30).optional(),
}).strict().refine((value) => Boolean(value.name || value.email || value.phone), 'A record identifier is required.');

const recordUpdateSchema = z.object({
    id: z.string().trim().min(1).max(128),
    field: z.enum(['name', 'email', 'phone', 'status', 'notes']),
    value: z.string().trim().min(1).max(2000),
}).strict();

const leadCreateSchema = CreateLeadSchema.pick({
    firstName: true, lastName: true, email: true, phone: true, companyName: true,
    leadSourceId: true, assignedToId: true, budgetRange: true, purchaseTimeline: true, useCase: true,
}).strict();

const accountCreateSchema = z.object({
    clientName: z.string().trim().min(1).max(255),
    primaryEmail: z.string().trim().email(),
    primaryPhone: z.string().trim().min(1).max(30),
}).strict();

const contactCreateSchema = z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().email(),
    mobilePhone: z.string().trim().min(1).max(30),
    companyId: z.string().uuid(),
}).strict();

const taskCreateSchema = z.object({
    title: z.string().trim().min(1).max(255),
    dueDate: z.string().datetime().optional(),
    leadId: z.string().uuid().optional(),
    clientId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
    projectId: z.string().uuid().optional(),
    assignedToId: z.string().uuid().optional(),
}).strict();

const taskUpdateSchema = z.object({
    id: z.string().uuid(),
    field: z.enum(['status', 'title', 'dueDate']),
    value: z.string().trim().min(1).max(255),
}).strict();

const dealCreateSchema = z.object({
    name: z.string().trim().min(1).max(255),
    clientId: z.string().uuid(),
    contactId: z.string().uuid(),
    dealValue: z.number().positive(),
    dealOwnerId: z.string().uuid(),
    expectedClosureDate: z.string().datetime(),
}).strict();

const dealStageSchema = z.object({
    id: z.string().uuid(),
    stage: z.enum(['Qualification', 'Demo Scheduled', 'Demo Completed', 'Proposal Sent', 'Negotiation', 'Won', 'Lost']),
    lostReason: z.string().trim().min(1).max(2000).optional(),
}).strict();

const meetingCreateSchema = z.object({
    title: z.string().trim().min(1).max(255),
    startTime: z.string().datetime(),
    endTime: z.string().datetime(),
    timezone: z.string().trim().min(1).max(50),
    clientId: z.string().uuid(),
    referenceDoctype: z.literal('Deal'),
    referenceDocname: z.string().uuid(),
    attendeeIds: z.array(z.string().uuid()).min(1),
}).strict();

const proposalDraftSchema = z.object({
    dealId: z.string().uuid(),
    clientId: z.string().uuid(),
    contactId: z.string().uuid(),
    title: z.string().trim().min(1).max(500),
    validUntil: z.string().datetime(),
    currency: z.string().trim().min(3).max(3),
    items: z.array(z.object({
        description: z.string().trim().min(1).max(500),
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
        total: z.number().min(0),
    }).strict()).min(1).max(1),
}).strict();

type ActionDefinition = {
    resource: CopilotResource;
    permission: 'view' | 'create' | 'update';
    confirmation: 'none' | 'required';
    schema: z.ZodTypeAny;
};

export const COPILOT_ACTIONS = {
    'lead.search': { resource: 'leads', permission: 'view', confirmation: 'none', schema: recordSearchSchema },
    'lead.create': { resource: 'leads', permission: 'create', confirmation: 'required', schema: leadCreateSchema },
    'lead.update': { resource: 'leads', permission: 'update', confirmation: 'required', schema: recordUpdateSchema },
    'client.search': { resource: 'clients', permission: 'view', confirmation: 'none', schema: recordSearchSchema },
    'client.create': { resource: 'clients', permission: 'create', confirmation: 'required', schema: accountCreateSchema },
    'client.update': { resource: 'clients', permission: 'update', confirmation: 'required', schema: recordUpdateSchema },
    'contact.search': { resource: 'contacts', permission: 'view', confirmation: 'none', schema: recordSearchSchema },
    'contact.create': { resource: 'contacts', permission: 'create', confirmation: 'required', schema: contactCreateSchema },
    'contact.update': { resource: 'contacts', permission: 'update', confirmation: 'required', schema: recordUpdateSchema },
    'task.create': { resource: 'tasks', permission: 'create', confirmation: 'required', schema: taskCreateSchema },
    'task.update': { resource: 'tasks', permission: 'update', confirmation: 'required', schema: taskUpdateSchema },
    'deal.create': { resource: 'projects', permission: 'create', confirmation: 'required', schema: dealCreateSchema },
    'deal.stage': { resource: 'projects', permission: 'update', confirmation: 'required', schema: dealStageSchema },
    'meeting.create': { resource: 'meetings', permission: 'create', confirmation: 'required', schema: meetingCreateSchema },
    'proposal.draft': { resource: 'quotes', permission: 'create', confirmation: 'required', schema: proposalDraftSchema },
} as const satisfies Record<string, ActionDefinition>;

export type CopilotActionName = keyof typeof COPILOT_ACTIONS;

export function authorizeCopilotAction(
    access: CopilotAccess,
    name: string,
    input: unknown,
): unknown {
    const definition = (COPILOT_ACTIONS as Record<string, ActionDefinition>)[name];
    if (!definition) throw new Error('Unsupported assistant action.');
    if (name === 'proposal.draft') access.requireDocumentModule('quotes', 'create');
    else access.require(definition.resource, definition.permission);
    return definition.schema.parse(input);
}
