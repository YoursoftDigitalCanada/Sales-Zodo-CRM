// src/modules/ai-agent/agent-tools.ts
// The tools the AI agent can use. Each tool calls the CRM's own services and
// checks the signed-in user's permissions. Reads run straight away; creates and
// updates ("write") and anything that emails someone ("send") wait for the
// user to approve a preview card. There is no delete tool.
import { z } from 'zod';
import { LeadStatus, LeadTemperature, Prisma } from '@prisma/client';
import { CreateLeadSchema, UpdateLeadSchema } from '@contracts/lead';
import { prisma } from '../../config/database';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { CopilotAccess } from '../copilot/copilot-permission.guard';
import { leadsService } from '../leads/leads.service';
import { tasksService } from '../tasks/tasks.service';
import { createTaskSchema } from '../tasks/tasks.validators';
import { emailsService } from '../emails/emails.service';
import { agentConfig } from './agent-config';
import { consumeLimit } from './agent-limits';
import { AgentActor, auditAgentAction } from './agent-audit';
import type { ActionPreview } from './agent-store';
import { briefingService, OPEN_LEAD_STATUSES } from './briefing.service';
import { buildOutreachBody, isPersonalEmail, normalizeEmail, outreachService } from './outreach.service';
import { leadFinderService } from './lead-finder/finder.service';
import { verifyEmail } from './lead-finder/verify';

export interface ToolContext {
    access: CopilotAccess;
    actor: AgentActor;
    firstName: string;
    email: { draft: boolean; send: boolean };
}

export interface AgentTool {
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
    schema: z.ZodTypeAny;
    kind: 'read' | 'write' | 'send';
    available(ctx: ToolContext): boolean;
    preview?(ctx: ToolContext, input: any): Promise<ActionPreview>;
    run(ctx: ToolContext, input: any): Promise<unknown>;
}

const DAY = 24 * 60 * 60 * 1000;
const LEAD_STATUSES = Object.values(LeadStatus) as string[];
const TEMPERATURES = Object.values(LeadTemperature) as string[];
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: 'string', description, ...extra });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

const leadLabel = (l: { firstName: string; lastName: string; companyName?: string | null }) =>
    [l.companyName, `${l.firstName} ${l.lastName}`.trim()].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ');

async function visibleLead(ctx: ToolContext, leadId: string) {
    ctx.access.require('leads', 'view');
    const lead = await prisma.lead.findFirst({
        where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ id: leadId, tenantId: ctx.access.tenantId }, ctx.access.leadWhere()),
    });
    if (!lead) throw new Error('That lead was not found or you do not have access to it.');
    return lead;
}

async function guardRecipient(ctx: ToolContext, email: string) {
    if (await outreachService.isSuppressed(ctx.access.tenantId, email)) {
        throw new ForbiddenError(`${email} is on the do-not-email list (unsubscribed or asked to stop). The agent will not email them.`);
    }
}

async function findLeadByEmail(ctx: ToolContext, email: string) {
    if (!ctx.access.can('leads')) return null;
    return prisma.lead.findFirst({
        where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId: ctx.access.tenantId, email: { equals: email, mode: 'insensitive' } }, ctx.access.leadWhere()),
        select: { id: true },
    });
}

const emailInput = z.object({
    to: z.string().trim().email().max(254),
    toName: z.string().trim().max(120).optional(),
    subject: z.string().trim().min(1).max(300),
    body: z.string().trim().min(1).max(10_000),
    leadId: z.string().uuid().optional(),
}).strict();

const emailSchemaJson = {
    to: str('Recipient email address'),
    toName: str('Recipient name'),
    subject: str('Subject line'),
    body: str('Plain-text email body, signed off as the user. No unsubscribe line: it is added automatically.'),
    leadId: str('CRM lead id this email is about, when there is one'),
};

/** Builds the message the user's own mailbox sends; outreach to leads gets the unsubscribe footer. */
async function composeEmail(ctx: ToolContext, input: z.infer<typeof emailInput>) {
    const leadId = input.leadId || (await findLeadByEmail(ctx, input.to))?.id;
    if (input.leadId) await visibleLead(ctx, input.leadId);
    const body = leadId
        ? buildOutreachBody(ctx.access.tenantId, input.to, input.body)
        : { bodyText: input.body, bodyHtml: input.body.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('') };
    return { leadId, ...body };
}

const followUpInput = z.object({
    leadId: z.string().uuid(),
    steps: z.array(z.object({
        daysFromNow: z.number().min(0).max(60),
        subject: z.string().trim().min(1).max(300),
        body: z.string().trim().min(1).max(6000),
    }).strict()).min(1).max(5),
}).strict();

function stepTimes(steps: Array<{ daysFromNow: number }>): Date[] {
    const now = Date.now();
    return steps.map((s) => {
        if (s.daysFromNow === 0) return new Date(now + 5 * 60 * 1000);
        const at = new Date(now + Math.round(s.daysFromNow) * DAY);
        // Business mornings: 9:30 server time, skipping Saturday and Sunday.
        at.setHours(9, 30, 0, 0);
        while (at.getDay() === 0 || at.getDay() === 6) at.setTime(at.getTime() + DAY);
        return at;
    });
}

export const AGENT_TOOLS: AgentTool[] = [
    // ── Reads ───────────────────────────────────────────────────────────────
    {
        name: 'search_crm',
        kind: 'read',
        description: 'Search leads, clients and contacts the user can see, by name, company, email or phone. Use before creating or updating a record, to find its id and avoid duplicates.',
        input_schema: obj({
            query: str('Name, company, email or phone to look for'),
            types: { type: 'array', items: { type: 'string', enum: ['lead', 'client', 'contact'] }, description: 'Which record types; default all' },
        }, ['query']),
        schema: z.object({ query: z.string().trim().min(1).max(200), types: z.array(z.enum(['lead', 'client', 'contact'])).optional() }).strict(),
        available: (ctx) => ['leads', 'clients', 'contacts'].some((r) => ctx.access.can(r as 'leads')),
        async run(ctx, { query, types }) {
            const want = new Set(types?.length ? types : ['lead', 'client', 'contact']);
            const q = { contains: query, mode: 'insensitive' as const };
            const { tenantId } = ctx.access;
            const results: unknown[] = [];
            if (want.has('lead') && ctx.access.can('leads')) {
                const rows = await prisma.lead.findMany({
                    where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId, OR: [{ firstName: q }, { lastName: q }, { companyName: q }, { email: q }, { phone: q }, { organization: q }] }, ctx.access.leadWhere()),
                    select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, status: true, temperature: true, updatedAt: true },
                    take: 8, orderBy: { updatedAt: 'desc' },
                });
                results.push(...rows.map((r) => ({ type: 'lead', id: r.id, name: leadLabel(r), email: r.email, phone: r.phone, status: r.status, temperature: r.temperature, updated: r.updatedAt.toISOString().slice(0, 10) })));
            }
            if (want.has('client') && ctx.access.can('clients')) {
                const rows = await prisma.client.findMany({
                    where: mergeWhereWithAccess<Prisma.ClientWhereInput>({ tenantId, OR: [{ clientName: q }, { primaryEmail: q }, { primaryPhone: q }] }, ctx.access.clientWhere()),
                    select: { id: true, clientName: true, primaryEmail: true, primaryPhone: true, status: true }, take: 6,
                });
                results.push(...rows.map((r) => ({ type: 'client', id: r.id, name: r.clientName, email: r.primaryEmail, phone: r.primaryPhone, status: r.status })));
            }
            if (want.has('contact') && ctx.access.can('contacts')) {
                const rows = await prisma.contact.findMany({
                    where: mergeWhereWithAccess<Prisma.ContactWhereInput>({ tenantId, OR: [{ contactName: q }, { email: q }, { mobilePhone: q }] }, ctx.access.contactWhere()),
                    select: { id: true, contactName: true, email: true, mobilePhone: true }, take: 6,
                });
                results.push(...rows.map((r) => ({ type: 'contact', id: r.id, name: r.contactName, email: r.email, phone: r.mobilePhone })));
            }
            return { count: results.length, results };
        },
    },
    {
        name: 'list_leads',
        kind: 'read',
        description: 'List leads with filters: status, temperature, mine only, created in the last N days, or stalled (no update for N days). Use for questions like "hot leads", "new leads this week", "leads going cold".',
        input_schema: obj({
            status: { type: 'array', items: { type: 'string', enum: LEAD_STATUSES } },
            temperature: { type: 'string', enum: TEMPERATURES },
            mineOnly: { type: 'boolean', description: 'Only leads assigned to the user' },
            createdWithinDays: { type: 'integer', minimum: 1, maximum: 365 },
            stalledForDays: { type: 'integer', minimum: 1, maximum: 365, description: 'Open leads not updated for at least this many days' },
            limit: { type: 'integer', minimum: 1, maximum: 50 },
        }),
        schema: z.object({
            status: z.array(z.nativeEnum(LeadStatus)).optional(),
            temperature: z.nativeEnum(LeadTemperature).optional(),
            mineOnly: z.boolean().optional(),
            createdWithinDays: z.number().int().min(1).max(365).optional(),
            stalledForDays: z.number().int().min(1).max(365).optional(),
            limit: z.number().int().min(1).max(50).optional(),
        }).strict(),
        available: (ctx) => ctx.access.can('leads'),
        async run(ctx, input) {
            const where: Prisma.LeadWhereInput = { tenantId: ctx.access.tenantId };
            if (input.status?.length) where.status = { in: input.status };
            else if (input.stalledForDays) where.status = { in: OPEN_LEAD_STATUSES };
            if (input.temperature) where.temperature = input.temperature;
            if (input.mineOnly) where.assignedToId = ctx.actor.employeeId;
            if (input.createdWithinDays) where.createdAt = { gte: new Date(Date.now() - input.createdWithinDays * DAY) };
            if (input.stalledForDays) where.updatedAt = { lt: new Date(Date.now() - input.stalledForDays * DAY) };
            const [total, rows] = await Promise.all([
                prisma.lead.count({ where: mergeWhereWithAccess(where, ctx.access.leadWhere()) }),
                prisma.lead.findMany({
                    where: mergeWhereWithAccess(where, ctx.access.leadWhere()),
                    select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, status: true, temperature: true, potentialValue: true, leadScore: true, updatedAt: true, createdAt: true },
                    orderBy: input.stalledForDays ? { updatedAt: 'asc' } : { createdAt: 'desc' },
                    take: input.limit || 15,
                }),
            ]);
            return {
                total,
                leads: rows.map((r) => ({
                    id: r.id, name: leadLabel(r), email: r.email, phone: r.phone, status: r.status, temperature: r.temperature,
                    value: r.potentialValue ? Number(r.potentialValue) : null, score: r.leadScore,
                    created: r.createdAt.toISOString().slice(0, 10), lastUpdated: r.updatedAt.toISOString().slice(0, 10),
                })),
            };
        },
    },
    {
        name: 'get_lead',
        kind: 'read',
        description: 'Full details for one lead: contact info, status, notes, recent emails, open tasks and any active follow-up sequence.',
        input_schema: obj({ leadId: str('Lead id') }, ['leadId']),
        schema: z.object({ leadId: z.string().uuid() }).strict(),
        available: (ctx) => ctx.access.can('leads'),
        async run(ctx, { leadId }) {
            const lead = await visibleLead(ctx, leadId);
            const [emails, tasks, sequence] = await Promise.all([
                prisma.email.findMany({
                    where: { tenantId: ctx.access.tenantId, deletedAt: null, mailboxOwnerUserId: ctx.actor.userId, OR: [{ leadId }, ...(lead.email ? [{ fromAddress: { equals: lead.email, mode: 'insensitive' as const } }] : [])] },
                    select: { id: true, subject: true, status: true, fromAddress: true, sentAt: true, receivedAt: true, scheduledFor: true, firstOpenedAt: true },
                    orderBy: { createdAt: 'desc' }, take: 8,
                }),
                ctx.access.can('tasks') ? prisma.task.findMany({
                    where: mergeWhereWithAccess<Prisma.TaskWhereInput>({ tenantId: ctx.access.tenantId, leadId, status: { notIn: ['COMPLETED', 'DONE', 'CANCELLED'] } }, buildTaskAccessWhere(ctx.access.dataAccess)),
                    select: { id: true, title: true, dueDate: true, status: true }, take: 10,
                }) : [],
                prisma.aiFollowUpSequence.findFirst({ where: { tenantId: ctx.access.tenantId, leadId, status: 'ACTIVE' }, include: { steps: { select: { stepNumber: true, scheduledFor: true } } } }),
            ]);
            return {
                id: lead.id, name: leadLabel(lead), firstName: lead.firstName, lastName: lead.lastName, companyName: lead.companyName,
                email: lead.email, phone: lead.phone, website: lead.website, city: lead.city, status: lead.status, temperature: lead.temperature,
                value: lead.potentialValue ? Number(lead.potentialValue) : null, notes: (lead.notes || '').slice(0, 2000),
                created: lead.createdAt.toISOString(), lastUpdated: lead.updatedAt.toISOString(),
                suppressed: lead.email ? await outreachService.isSuppressed(ctx.access.tenantId, lead.email) : false,
                emails: emails.map((e) => ({ subject: e.subject, status: e.status, from: e.fromAddress, sent: e.sentAt, received: e.receivedAt, scheduledFor: e.scheduledFor, opened: Boolean(e.firstOpenedAt) })),
                openTasks: tasks,
                activeFollowUp: sequence ? { id: sequence.id, steps: sequence.steps } : null,
            };
        },
    },
    {
        name: 'pipeline_summary',
        kind: 'read',
        description: 'Counts of leads by status and temperature, new leads this week, and leads won or lost in the last 30 days.',
        input_schema: obj({ mineOnly: { type: 'boolean' } }),
        schema: z.object({ mineOnly: z.boolean().optional() }).strict(),
        available: (ctx) => ctx.access.can('leads'),
        async run(ctx, { mineOnly }) {
            const base = mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId: ctx.access.tenantId, ...(mineOnly ? { assignedToId: ctx.actor.employeeId } : {}) }, ctx.access.leadWhere());
            const [byStatus, byTemp, newThisWeek, won30, lost30] = await Promise.all([
                prisma.lead.groupBy({ by: ['status'], where: base, _count: true }),
                prisma.lead.groupBy({ by: ['temperature'], where: { AND: [base, { status: { in: OPEN_LEAD_STATUSES } }] }, _count: true }),
                prisma.lead.count({ where: { AND: [base, { createdAt: { gte: new Date(Date.now() - 7 * DAY) } }] } }),
                prisma.lead.count({ where: { AND: [base, { status: 'WON', updatedAt: { gte: new Date(Date.now() - 30 * DAY) } }] } }),
                prisma.lead.count({ where: { AND: [base, { status: 'LOST', updatedAt: { gte: new Date(Date.now() - 30 * DAY) } }] } }),
            ]);
            return {
                byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count])),
                openByTemperature: Object.fromEntries(byTemp.map((r) => [r.temperature, r._count])),
                newThisWeek, wonLast30Days: won30, lostLast30Days: lost30,
            };
        },
    },
    {
        name: 'list_tasks',
        kind: 'read',
        description: 'The user\'s open tasks: overdue, due today, or all open.',
        input_schema: obj({ when: { type: 'string', enum: ['overdue', 'today', 'open'] }, limit: { type: 'integer', minimum: 1, maximum: 50 } }),
        schema: z.object({ when: z.enum(['overdue', 'today', 'open']).optional(), limit: z.number().int().min(1).max(50).optional() }).strict(),
        available: (ctx) => ctx.access.can('tasks'),
        async run(ctx, { when = 'open', limit = 20 }) {
            const start = new Date(); start.setHours(0, 0, 0, 0);
            const where: Prisma.TaskWhereInput = { tenantId: ctx.access.tenantId, assignedToId: ctx.actor.employeeId, status: { notIn: ['COMPLETED', 'DONE', 'CANCELLED'] } };
            if (when === 'overdue') where.dueDate = { lt: start };
            if (when === 'today') where.dueDate = { gte: start, lt: new Date(start.getTime() + DAY) };
            const rows = await prisma.task.findMany({
                where: mergeWhereWithAccess(where, buildTaskAccessWhere(ctx.access.dataAccess)),
                select: { id: true, title: true, dueDate: true, priority: true, status: true, leadId: true },
                orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }], take: limit,
            });
            return { count: rows.length, tasks: rows };
        },
    },
    {
        name: 'recent_replies',
        kind: 'read',
        description: 'Emails leads sent the user recently, sorted into interested / question / meeting request / not interested / unsubscribe / out of office, each with a suggested next step. Unsubscribe requests are added to the do-not-email list automatically.',
        input_schema: obj({ days: { type: 'integer', minimum: 1, maximum: 30 }, limit: { type: 'integer', minimum: 1, maximum: 30 } }),
        schema: z.object({ days: z.number().int().min(1).max(30).optional(), limit: z.number().int().min(1).max(30).optional() }).strict(),
        available: (ctx) => ctx.email.draft,
        run: (ctx, { days = 3, limit = 15 }) => briefingService.recentReplies(ctx.access, ctx.actor, days, limit, true),
    },
    {
        name: 'daily_briefing',
        kind: 'read',
        description: 'Today\'s briefing for the user: overdue and due tasks, stalled leads, new leads, recent replies with next steps, follow-up status.',
        input_schema: obj({}),
        schema: z.object({}).strict(),
        available: () => true,
        run: (ctx) => briefingService.build(ctx.access, ctx.actor, ctx.firstName, { summary: false, sortReplies: ctx.email.draft }),
    },
    {
        name: 'find_businesses',
        kind: 'read',
        description: 'Find businesses to prospect (Google Places), e.g. "roofing contractors" in "Calgary, AB". Optionally reads each business website\'s contact page for a published email and checks it. Shows the user a review table where they tick which to import — do not import unless asked. Each search costs API credits: keep limit small unless the user asks for more.',
        input_schema: obj({
            query: str('Kind of business, e.g. "dental clinics"'),
            location: str('City and province/state, e.g. "Mississauga, ON"'),
            limit: { type: 'integer', minimum: 1, maximum: 40 },
            readWebsites: { type: 'boolean', description: 'Read contact pages for emails (default true)' },
            verifyEmails: { type: 'boolean', description: 'Check found emails\' domains accept mail (default true)' },
        }, ['query', 'location']),
        schema: z.object({
            query: z.string().trim().min(2).max(120), location: z.string().trim().min(2).max(120),
            limit: z.number().int().min(1).max(40).optional(), readWebsites: z.boolean().optional(), verifyEmails: z.boolean().optional(),
        }).strict(),
        available: (ctx) => ctx.access.can('leads'),
        async run(ctx, input) {
            const search = await leadFinderService.find(ctx.access, {
                query: input.query, location: input.location, limit: input.limit || 15,
                readWebsites: input.readWebsites !== false, verifyEmails: input.verifyEmails !== false,
            });
            return {
                searchId: search.id,
                shownToUserAsTable: true,
                found: search.candidates.length,
                alreadyInCrm: search.candidates.filter((c) => c.duplicateLeadIds.length).length,
                withEmail: search.candidates.filter((c) => c.email).length,
                top: search.candidates.slice(0, 10).map((c) => ({ id: c.id, name: c.name, city: c.city, score: c.score, email: c.email, emailCheck: c.emailCheck?.verdict, phone: c.phone, website: c.website, duplicate: c.duplicateLeadIds.length > 0 })),
            };
        },
    },
    {
        name: 'check_email',
        kind: 'read',
        description: 'Check that an email address is well formed and its domain accepts mail, before sending to it. It cannot confirm the mailbox itself exists.',
        input_schema: obj({ email: str('Address to check') }, ['email']),
        schema: z.object({ email: z.string().trim().email().max(254) }).strict(),
        available: () => true,
        run: async (_ctx, { email }) => verifyEmail(email),
    },

    // ── Writes (approval needed) ─────────────────────────────────────────────
    {
        name: 'create_lead',
        kind: 'write',
        description: 'Create a lead. Search first so you do not create a duplicate. First name, last name, company, email and phone are required by the CRM.',
        input_schema: obj({
            firstName: str('First name'), lastName: str('Last name'), companyName: str('Company'),
            email: str('Email'), phone: str('Phone (North American)'), website: str('Website'), city: str('City'),
            status: { type: 'string', enum: LEAD_STATUSES }, temperature: { type: 'string', enum: TEMPERATURES },
            notes: str('Notes'), assignToMe: { type: 'boolean', description: 'Assign the lead to the user' },
        }, ['firstName', 'lastName', 'companyName', 'email', 'phone']),
        schema: z.object({
            firstName: z.string(), lastName: z.string(), companyName: z.string(), email: z.string(), phone: z.string(),
            website: z.string().optional(), city: z.string().max(100).optional(), status: z.nativeEnum(LeadStatus).optional(),
            temperature: z.nativeEnum(LeadTemperature).optional(), notes: z.string().max(5000).optional(), assignToMe: z.boolean().optional(),
        }).strict(),
        available: (ctx) => ctx.access.can('leads', 'create'),
        async preview(_ctx, i) {
            return {
                title: 'Create lead',
                fields: [
                    { label: 'Name', value: `${i.firstName} ${i.lastName}` }, { label: 'Company', value: i.companyName },
                    { label: 'Email', value: i.email }, { label: 'Phone', value: i.phone },
                    ...(i.website ? [{ label: 'Website', value: i.website }] : []), ...(i.city ? [{ label: 'City', value: i.city }] : []),
                    { label: 'Status', value: i.status || 'NEW' }, ...(i.temperature ? [{ label: 'Temperature', value: i.temperature }] : []),
                    ...(i.assignToMe ? [{ label: 'Assigned to', value: 'You' }] : []),
                ],
                body: i.notes,
            };
        },
        async run(ctx, i) {
            ctx.access.require('leads', 'create');
            const data = CreateLeadSchema.parse({
                firstName: i.firstName, lastName: i.lastName, companyName: i.companyName, email: i.email, phone: i.phone,
                website: i.website || '', city: i.city || null, status: i.status || 'NEW', ...(i.temperature ? { temperature: i.temperature } : {}),
                notes: [i.notes, `Created by the AI assistant for ${ctx.firstName} on ${new Date().toISOString().slice(0, 10)}.`].filter(Boolean).join('\n'),
                ...(i.assignToMe ? { assignedToId: ctx.actor.employeeId } : {}),
            });
            const lead = await leadsService.create(ctx.access.tenantId, data, ctx.actor.employeeId);
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'create_lead', entityType: 'Lead', entityId: lead.id, description: `Created lead ${i.firstName} ${i.lastName} (${i.companyName})` });
            return { created: true, leadId: lead.id, link: `/leads/${lead.id}` };
        },
    },
    {
        name: 'update_lead',
        kind: 'write',
        description: 'Change a lead: status, temperature, contact details, value, or add a note. Use get_lead or search_crm first for the id.',
        input_schema: obj({
            leadId: str('Lead id'),
            status: { type: 'string', enum: LEAD_STATUSES }, temperature: { type: 'string', enum: TEMPERATURES },
            email: str('New email'), phone: str('New phone'), companyName: str('New company name'), website: str('New website'),
            potentialValue: { type: 'number', minimum: 0 }, addNote: str('Text to add to the lead notes'),
            lostReason: str('Why it was lost, when status is LOST'), assignToMe: { type: 'boolean' },
        }, ['leadId']),
        schema: z.object({
            leadId: z.string().uuid(), status: z.nativeEnum(LeadStatus).optional(), temperature: z.nativeEnum(LeadTemperature).optional(),
            email: z.string().optional(), phone: z.string().optional(), companyName: z.string().optional(), website: z.string().optional(),
            potentialValue: z.number().min(0).optional(), addNote: z.string().max(5000).optional(), lostReason: z.string().max(255).optional(),
            assignToMe: z.boolean().optional(),
        }).strict(),
        available: (ctx) => ctx.access.can('leads', 'update'),
        async preview(ctx, i) {
            const lead = await visibleLead(ctx, i.leadId);
            const fields: ActionPreview['fields'] = [{ label: 'Lead', value: leadLabel(lead) }];
            if (i.status) fields.push({ label: 'Status', value: `${lead.status} → ${i.status}` });
            if (i.temperature) fields.push({ label: 'Temperature', value: `${lead.temperature} → ${i.temperature}` });
            if (i.email) fields.push({ label: 'Email', value: `${lead.email || '—'} → ${i.email}` });
            if (i.phone) fields.push({ label: 'Phone', value: `${lead.phone || '—'} → ${i.phone}` });
            if (i.companyName) fields.push({ label: 'Company', value: `${lead.companyName || '—'} → ${i.companyName}` });
            if (i.website) fields.push({ label: 'Website', value: i.website });
            if (i.potentialValue !== undefined) fields.push({ label: 'Value', value: String(i.potentialValue) });
            if (i.lostReason) fields.push({ label: 'Lost reason', value: i.lostReason });
            if (i.assignToMe) fields.push({ label: 'Assigned to', value: 'You' });
            return { title: 'Update lead', fields, body: i.addNote ? `Add note: ${i.addNote}` : undefined };
        },
        async run(ctx, i) {
            ctx.access.require('leads', 'update');
            const lead = await visibleLead(ctx, i.leadId);
            const raw: Record<string, unknown> = {};
            for (const k of ['status', 'temperature', 'email', 'phone', 'companyName', 'website', 'potentialValue', 'lostReason'] as const) if (i[k] !== undefined) raw[k] = i[k];
            if (i.assignToMe) raw.assignedToId = ctx.actor.employeeId;
            if (i.addNote) raw.notes = [lead.notes, `${new Date().toISOString().slice(0, 10)} (via AI): ${i.addNote}`].filter(Boolean).join('\n');
            const data = UpdateLeadSchema.parse(raw);
            await leadsService.update(i.leadId, ctx.access.tenantId, data, ctx.actor.employeeId);
            await auditAgentAction(ctx.actor, { action: i.status ? 'STATUS_CHANGE' : 'UPDATE', tool: 'update_lead', entityType: 'Lead', entityId: i.leadId, description: `Updated lead ${leadLabel(lead)}`, details: { changed: Object.keys(raw) } });
            return { updated: true, leadId: i.leadId, changed: Object.keys(raw) };
        },
    },
    {
        name: 'create_task',
        kind: 'write',
        description: 'Create a task (a call, follow-up, meeting prep) for the user, optionally linked to a lead.',
        input_schema: obj({
            title: str('Task title'), description: str('Details'), dueDate: str('Due date-time, ISO 8601 with timezone offset'),
            priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] }, leadId: str('Lead id to link'),
        }, ['title']),
        schema: z.object({
            title: z.string().trim().min(1).max(255), description: z.string().max(5000).optional(), dueDate: z.string().datetime({ offset: true }).optional(),
            priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(), leadId: z.string().uuid().optional(),
        }).strict(),
        available: (ctx) => ctx.access.can('tasks', 'create'),
        async preview(ctx, i) {
            const lead = i.leadId ? await visibleLead(ctx, i.leadId) : null;
            return {
                title: 'Create task',
                fields: [
                    { label: 'Task', value: i.title }, { label: 'Due', value: i.dueDate ? new Date(i.dueDate).toLocaleString('en-CA') : 'No due date' },
                    { label: 'Priority', value: i.priority || 'MEDIUM' }, { label: 'Assigned to', value: 'You' },
                    ...(lead ? [{ label: 'Lead', value: leadLabel(lead) }] : []),
                ],
                body: i.description,
            };
        },
        async run(ctx, i) {
            ctx.access.require('tasks', 'create');
            if (i.leadId) await visibleLead(ctx, i.leadId);
            const data = createTaskSchema.parse({ body: {
                title: i.title, description: i.description || null, priority: i.priority || 'MEDIUM',
                dueDate: i.dueDate ? new Date(i.dueDate).toISOString() : null, leadId: i.leadId || null, assignedToId: ctx.actor.employeeId,
            } }).body;
            const task = await tasksService.create(ctx.access.tenantId, data, ctx.actor.employeeId);
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'create_task', entityType: 'Task', entityId: task.id, description: `Created task "${i.title}"` });
            return { created: true, taskId: task.id, link: `/tasks?taskId=${task.id}` };
        },
    },
    {
        name: 'import_found_businesses',
        kind: 'write',
        description: 'Import businesses from a find_businesses search as leads. Only when the user names which ones (by name or number); duplicates are skipped.',
        input_schema: obj({ searchId: str('searchId from find_businesses'), businessIds: { type: 'array', items: { type: 'string' }, description: 'ids from the search results' }, assignToMe: { type: 'boolean' } }, ['searchId', 'businessIds']),
        schema: z.object({ searchId: z.string().uuid(), businessIds: z.array(z.string().min(1).max(300)).min(1).max(40), assignToMe: z.boolean().optional() }).strict(),
        available: (ctx) => ctx.access.can('leads', 'create'),
        async preview(ctx, i) {
            const { loadSearch } = await import('./lead-finder/finder.service');
            const search = await loadSearch(ctx.access.tenantId, i.searchId);
            const picked = search?.candidates.filter((c) => i.businessIds.includes(c.id)) || [];
            return {
                title: `Import ${picked.length} business${picked.length === 1 ? '' : 'es'} as leads`,
                fields: picked.slice(0, 12).map((c) => ({ label: c.name, value: [c.city, c.email, c.phone].filter(Boolean).join(' · ') || '—' })),
                warning: picked.some((c) => c.duplicateLeadIds.length) ? 'Some are already in the CRM and will be skipped.' : undefined,
            };
        },
        async run(ctx, i) {
            const result = await leadFinderService.importCandidates(ctx.access, ctx.actor, i.searchId, i.businessIds, Boolean(i.assignToMe));
            return { imported: result.created.length, skipped: result.skipped };
        },
    },
    {
        name: 'add_to_do_not_email',
        kind: 'write',
        description: 'Put an address on the do-not-email list (they asked to stop, bounced, or the user says so). Active follow-ups to it stop.',
        input_schema: obj({ email: str('Address'), reason: { type: 'string', enum: ['UNSUBSCRIBED', 'REPLIED_STOP', 'BOUNCED', 'MANUAL'] } }, ['email']),
        schema: z.object({ email: z.string().trim().email().max(254), reason: z.enum(['UNSUBSCRIBED', 'REPLIED_STOP', 'BOUNCED', 'MANUAL']).optional() }).strict(),
        available: (ctx) => ctx.access.can('leads', 'update'),
        preview: async (_ctx, i) => ({ title: 'Add to do-not-email list', fields: [{ label: 'Email', value: i.email }, { label: 'Reason', value: i.reason || 'MANUAL' }] }),
        async run(ctx, i) {
            await outreachService.suppress(ctx.access.tenantId, i.email, i.reason || 'MANUAL', `added by ${ctx.firstName} via AI`);
            await auditAgentAction(ctx.actor, { action: 'UPDATE', tool: 'add_to_do_not_email', entityType: 'EmailSuppression', description: `Added ${normalizeEmail(i.email)} to the do-not-email list` });
            return { done: true };
        },
    },
    {
        name: 'stop_follow_up',
        kind: 'write',
        description: 'Stop the active follow-up sequence for a lead; unsent steps are unscheduled and kept as drafts.',
        input_schema: obj({ leadId: str('Lead id') }, ['leadId']),
        schema: z.object({ leadId: z.string().uuid() }).strict(),
        available: (ctx) => ctx.email.send,
        async preview(ctx, i) {
            const lead = await visibleLead(ctx, i.leadId);
            return { title: 'Stop follow-up emails', fields: [{ label: 'Lead', value: leadLabel(lead) }] };
        },
        async run(ctx, i) {
            await visibleLead(ctx, i.leadId);
            const active = await prisma.aiFollowUpSequence.findMany({ where: { tenantId: ctx.access.tenantId, leadId: i.leadId, status: 'ACTIVE' }, select: { id: true } });
            for (const s of active) await outreachService.stopSequence(s.id, `Stopped by ${ctx.firstName}`);
            await auditAgentAction(ctx.actor, { action: 'UPDATE', tool: 'stop_follow_up', entityType: 'Lead', entityId: i.leadId, description: `Stopped ${active.length} follow-up sequence(s)` });
            return { stopped: active.length };
        },
    },

    // ── Email (approval needed for every send) ───────────────────────────────
    {
        name: 'save_email_draft',
        kind: 'write',
        description: 'Save an email as a draft in the user\'s mailbox for them to edit and send later.',
        input_schema: obj(emailSchemaJson, ['to', 'subject', 'body']),
        schema: emailInput,
        available: (ctx) => ctx.email.draft,
        preview: async (_ctx, i) => ({ title: 'Save email draft', fields: [{ label: 'To', value: i.toName ? `${i.toName} <${i.to}>` : i.to }, { label: 'Subject', value: i.subject }], body: i.body }),
        async run(ctx, i) {
            const composed = await composeEmail(ctx, i);
            const draft = await emailsService.saveDraft(ctx.access.tenantId, ctx.actor.userId, {
                toAddresses: [{ email: i.to, name: i.toName }], subject: i.subject, bodyText: composed.bodyText, bodyHtml: composed.bodyHtml, leadId: composed.leadId,
            }, { employeeId: ctx.actor.employeeId, userId: ctx.actor.userId });
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'save_email_draft', entityType: 'Email', entityId: draft.id, description: `Saved draft to ${i.to}: "${i.subject}"` });
            return { saved: true, emailId: draft.id, link: '/mail' };
        },
    },
    {
        name: 'send_email',
        kind: 'send',
        description: 'Send an email now from the user\'s own mailbox. The user sees the full email and must approve it. Emails to leads get an unsubscribe line automatically.',
        input_schema: obj(emailSchemaJson, ['to', 'subject', 'body']),
        schema: emailInput,
        available: (ctx) => ctx.email.send,
        async preview(ctx, i) {
            const suppressed = await outreachService.isSuppressed(ctx.access.tenantId, i.to);
            return {
                title: 'Send email now',
                fields: [{ label: 'To', value: i.toName ? `${i.toName} <${i.to}>` : i.to }, { label: 'Subject', value: i.subject }],
                body: i.body,
                warning: suppressed ? 'This address is on the do-not-email list. Sending will be refused.' : undefined,
            };
        },
        async run(ctx, i) {
            await guardRecipient(ctx, i.to);
            await consumeLimit('emails', ctx.actor.userId, agentConfig.limits.emailsPerUserPerDay);
            const composed = await composeEmail(ctx, i);
            const sent = await emailsService.sendEmail(ctx.access.tenantId, ctx.actor.userId, {
                toAddresses: [{ email: i.to, name: i.toName }], subject: i.subject, bodyText: composed.bodyText, bodyHtml: composed.bodyHtml, leadId: composed.leadId,
            }, { employeeId: ctx.actor.employeeId, userId: ctx.actor.userId });
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'send_email', entityType: 'Email', entityId: (sent as { id?: string })?.id, description: `Sent email to ${i.to}: "${i.subject}"` });
            return { sent: true, to: i.to };
        },
    },
    {
        name: 'schedule_email',
        kind: 'send',
        description: 'Schedule an email from the user\'s mailbox for a later time. The user approves the full email first.',
        input_schema: obj({ ...emailSchemaJson, sendAt: str('When to send, ISO 8601 with timezone offset') }, ['to', 'subject', 'body', 'sendAt']),
        schema: emailInput.extend({ sendAt: z.string().datetime({ offset: true }) }),
        available: (ctx) => ctx.email.send,
        preview: async (_ctx, i) => ({
            title: 'Schedule email',
            fields: [{ label: 'To', value: i.toName ? `${i.toName} <${i.to}>` : i.to }, { label: 'Subject', value: i.subject }, { label: 'Sends', value: new Date(i.sendAt).toLocaleString('en-CA') }],
            body: i.body,
        }),
        async run(ctx, i) {
            const at = new Date(i.sendAt);
            if (at.getTime() < Date.now() + 60_000) throw new Error('The send time must be in the future.');
            await guardRecipient(ctx, i.to);
            await consumeLimit('emails', ctx.actor.userId, agentConfig.limits.emailsPerUserPerDay);
            const composed = await composeEmail(ctx, i);
            const draft = await emailsService.saveDraft(ctx.access.tenantId, ctx.actor.userId, {
                toAddresses: [{ email: i.to, name: i.toName }], subject: i.subject, bodyText: composed.bodyText, bodyHtml: composed.bodyHtml,
                leadId: composed.leadId, scheduledFor: at.toISOString(),
            }, { employeeId: ctx.actor.employeeId, userId: ctx.actor.userId });
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'schedule_email', entityType: 'Email', entityId: draft.id, description: `Scheduled email to ${i.to} for ${at.toISOString()}: "${i.subject}"` });
            return { scheduled: true, emailId: draft.id, sendAt: at.toISOString() };
        },
    },
    {
        name: 'start_follow_up',
        kind: 'send',
        description: 'Set up a follow-up sequence (1–5 emails) for one lead, sent from the user\'s mailbox on business mornings. It stops by itself when the lead replies or unsubscribes. Not allowed for personal addresses (gmail etc.) or the do-not-email list. Write each email in full; day 0 sends in about 5 minutes.',
        input_schema: obj({
            leadId: str('Lead id'),
            steps: {
                type: 'array', minItems: 1, maxItems: 5,
                items: obj({ daysFromNow: { type: 'number', minimum: 0, maximum: 60 }, subject: str('Subject'), body: str('Plain-text body, no unsubscribe line') }, ['daysFromNow', 'subject', 'body']),
            },
        }, ['leadId', 'steps']),
        schema: followUpInput,
        available: (ctx) => ctx.email.send && ctx.access.can('leads'),
        async preview(ctx, i) {
            const lead = await visibleLead(ctx, i.leadId);
            const times = stepTimes(i.steps);
            const problems = [
                !lead.email ? 'This lead has no email address.' : '',
                lead.email && isPersonalEmail(lead.email) ? 'Personal address: cold sequences are not allowed.' : '',
                lead.email && await outreachService.isSuppressed(ctx.access.tenantId, lead.email) ? 'On the do-not-email list.' : '',
            ].filter(Boolean);
            return {
                title: `Start ${i.steps.length}-email follow-up`,
                fields: [{ label: 'Lead', value: `${leadLabel(lead)} <${lead.email || 'no email'}>` },
                    ...i.steps.map((s: { subject: string }, n: number) => ({ label: `Email ${n + 1} · ${times[n].toLocaleString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`, value: s.subject }))],
                body: i.steps.map((s: { subject: string; body: string }, n: number) => `— Email ${n + 1}: ${s.subject}\n\n${s.body}`).join('\n\n'),
                warning: problems.join(' ') || 'Stops automatically if the lead replies or unsubscribes.',
            };
        },
        async run(ctx, i) {
            const lead = await visibleLead(ctx, i.leadId);
            if (!lead.email) throw new Error('This lead has no email address.');
            const recipient = normalizeEmail(lead.email);
            if (isPersonalEmail(recipient)) throw new ForbiddenError('Cold follow-up sequences are not sent to personal addresses (gmail, hotmail, etc.).');
            await guardRecipient(ctx, recipient);
            const existing = await prisma.aiFollowUpSequence.findFirst({ where: { tenantId: ctx.access.tenantId, leadId: lead.id, status: 'ACTIVE' }, select: { id: true } });
            if (existing) throw new Error('This lead already has an active follow-up. Stop it first.');
            await consumeLimit('emails', ctx.actor.userId, agentConfig.limits.emailsPerUserPerDay, i.steps.length);
            const times = stepTimes(i.steps);
            const sequence = await prisma.aiFollowUpSequence.create({
                data: { tenantId: ctx.access.tenantId, leadId: lead.id, recipientEmail: recipient, createdByEmployeeId: ctx.actor.employeeId, mailboxOwnerUserId: ctx.actor.userId },
            });
            try {
                for (let n = 0; n < i.steps.length; n++) {
                    const step = i.steps[n];
                    const body = buildOutreachBody(ctx.access.tenantId, recipient, step.body);
                    const draft = await emailsService.saveDraft(ctx.access.tenantId, ctx.actor.userId, {
                        toAddresses: [{ email: recipient, name: `${lead.firstName} ${lead.lastName}`.trim() || undefined }],
                        subject: step.subject, bodyText: body.bodyText, bodyHtml: body.bodyHtml, leadId: lead.id, scheduledFor: times[n].toISOString(),
                    }, { employeeId: ctx.actor.employeeId, userId: ctx.actor.userId });
                    await prisma.aiFollowUpStep.create({ data: { sequenceId: sequence.id, stepNumber: n + 1, emailId: draft.id, scheduledFor: times[n] } });
                }
            } catch (error) {
                await outreachService.stopSequence(sequence.id, 'Setup failed');
                throw error;
            }
            await auditAgentAction(ctx.actor, { action: 'CREATE', tool: 'start_follow_up', entityType: 'Lead', entityId: lead.id, description: `Started a ${i.steps.length}-email follow-up to ${recipient}`, details: { sequenceId: sequence.id } });
            return { started: true, sequenceId: sequence.id, sends: times.map((t) => t.toISOString()) };
        },
    },
];

export const toolByName = new Map(AGENT_TOOLS.map((t) => [t.name, t]));

/** Tools offered to the model for this user, in a fixed order (keeps the prompt cache warm). */
export function toolsFor(ctx: ToolContext): AgentTool[] {
    return AGENT_TOOLS.filter((t) => t.available(ctx));
}
