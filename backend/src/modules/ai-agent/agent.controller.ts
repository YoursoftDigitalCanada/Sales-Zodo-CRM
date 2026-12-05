// src/modules/ai-agent/agent.controller.ts
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { PERMISSIONS } from '../../common/constants/permissions';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import { CopilotAccess } from '../copilot/copilot-permission.guard';
import { agentConfig } from './agent-config';
import { readUsage } from './agent-limits';
import { agentService } from './agent.service';
import { briefingService } from './briefing.service';
import { ToolContext, toolsFor } from './agent-tools';
import { leadFinderService } from './lead-finder/finder.service';
import { auditAgentAction } from './agent-audit';

const chatSchema = z.object({
    conversationId: z.string().uuid().optional(),
    message: z.string().trim().min(1).max(4000),
    page: z.string().trim().max(200).optional(),
}).strict();

const decideSchema = z.object({
    conversationId: z.string().uuid(),
    decisions: z.array(z.object({ id: z.string().min(1).max(200), approve: z.boolean() }).strict()).min(1).max(20),
    page: z.string().trim().max(200).optional(),
}).strict();

const finderSearchSchema = z.object({
    query: z.string().trim().min(2).max(120),
    location: z.string().trim().min(2).max(120),
    limit: z.number().int().min(1).max(40).optional(),
    readWebsites: z.boolean().optional(),
    verifyEmails: z.boolean().optional(),
}).strict();

const finderImportSchema = z.object({
    searchId: z.string().uuid(),
    ids: z.array(z.string().min(1).max(300)).min(1).max(40),
    assignToMe: z.boolean().optional(),
}).strict();

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
    const result = schema.safeParse(body);
    if (!result.success) throw new BadRequestError(result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
    return result.data;
}

function toolContext(req: Request): ToolContext {
    const access = new CopilotAccess(req);
    const employee = req.employee!;
    const role = employee.role as { isSystemRole?: boolean; name?: string } | undefined;
    const admin = Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));
    const permissions = req.permissions || [];
    const modules = (req.tenant?.settings as { enabledModules?: string[] } | null)?.enabledModules || [];
    const mailModule = modules.includes('letterbox') || modules.includes('communication');
    const grant = (code: string) => admin || hasPermissionWithAliases(permissions, code);
    const user = (employee as unknown as { user?: { firstName?: string | null } }).user;
    return {
        access,
        actor: {
            tenantId: access.tenantId,
            userId: req.user!.userId,
            employeeId: employee.id,
            ipAddress: req.ip,
            userAgent: req.get('user-agent') || undefined,
        },
        firstName: user?.firstName?.trim() || 'there',
        email: {
            draft: mailModule && grant(PERMISSIONS.EMAILS_CREATE),
            send: mailModule && grant(PERMISSIONS.EMAILS_SEND),
        },
    };
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
};

export const agentController = {
    status: wrap(async (req, res) => {
        const ctx = toolContext(req);
        res.json({
            success: true,
            data: {
                configured: agentConfig.anthropicConfigured,
                model: agentConfig.model,
                leadFinder: Boolean(agentConfig.googleMapsKey),
                emailVerification: agentConfig.emailVerifyProvider,
                unsubscribeLinks: Boolean(agentConfig.publicApiBase),
                canSendEmail: ctx.email.send,
                tools: toolsFor(ctx).map((t) => ({ name: t.name, kind: t.kind })),
                usedToday: { turns: await readUsage('turns', ctx.actor.userId), emails: await readUsage('emails', ctx.actor.userId) },
                limits: { turns: agentConfig.limits.turnsPerUserPerDay, emails: agentConfig.limits.emailsPerUserPerDay },
            },
        });
    }),

    chat: wrap(async (req, res) => {
        const body = parse(chatSchema, req.body);
        res.json({ success: true, data: await agentService.chat(toolContext(req), body) });
    }),

    decide: wrap(async (req, res) => {
        const body = parse(decideSchema, req.body);
        res.json({ success: true, data: await agentService.decide(toolContext(req), body) });
    }),

    discard: wrap(async (req, res) => {
        const id = String(req.params.id || '');
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new BadRequestError('Invalid conversation id.');
        await agentService.discard(toolContext(req), id);
        res.json({ success: true });
    }),

    briefing: wrap(async (req, res) => {
        const ctx = toolContext(req);
        const summary = req.query.summary === '1' && agentConfig.anthropicConfigured;
        res.json({ success: true, data: await briefingService.build(ctx.access, ctx.actor, ctx.firstName, { summary, sortReplies: summary && ctx.email.draft }) });
    }),

    finderSearch: wrap(async (req, res) => {
        const body = parse(finderSearchSchema, req.body);
        const ctx = toolContext(req);
        const search = await leadFinderService.find(ctx.access, {
            query: body.query, location: body.location, limit: body.limit || 20,
            readWebsites: body.readWebsites !== false, verifyEmails: body.verifyEmails !== false,
        });
        res.json({ success: true, data: search });
    }),

    /** The user ticked these rows in the review table: that is the approval. */
    finderImport: wrap(async (req, res) => {
        const body = parse(finderImportSchema, req.body);
        const ctx = toolContext(req);
        const result = await leadFinderService.importCandidates(ctx.access, ctx.actor, body.searchId, body.ids, Boolean(body.assignToMe));
        await auditAgentAction(ctx.actor, {
            action: 'IMPORT', tool: 'lead_finder_table', entityType: 'Lead',
            description: `Imported ${result.created.length} lead(s) from the lead finder table`, details: { searchId: body.searchId, skipped: result.skipped.length },
        });
        res.json({ success: true, data: result });
    }),
};
