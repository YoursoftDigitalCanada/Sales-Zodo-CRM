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
    'client.update': { resource: 'clients', permission: 'update', confirmation: 'required', schema: recordUpdateSchema },
    'contact.search': { resource: 'contacts', permission: 'view', confirmation: 'none', schema: recordSearchSchema },
    'contact.update': { resource: 'contacts', permission: 'update', confirmation: 'required', schema: recordUpdateSchema },
} as const satisfies Record<string, ActionDefinition>;

export type CopilotActionName = keyof typeof COPILOT_ACTIONS;

export function authorizeCopilotAction(
    access: CopilotAccess,
    name: string,
    input: unknown,
): unknown {
    const definition = (COPILOT_ACTIONS as Record<string, ActionDefinition>)[name];
    if (!definition) throw new Error('Unsupported assistant action.');
    access.require(definition.resource, definition.permission);
    return definition.schema.parse(input);
}
