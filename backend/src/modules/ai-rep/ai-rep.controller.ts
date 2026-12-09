// src/modules/ai-rep/ai-rep.controller.ts
// /ai-rep — the AI Sales Rep API. Validation is strict (zod); the tenant always
// comes from the authenticated request, never from the body. Settings changes and
// the global pause are for the Owner/Admin roles only; everything else is limited
// to the leads the caller may access.
import { stripControl } from './ai-rep.text';
import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { CopilotAccess } from '../copilot/copilot-permission.guard';
import { agentConfig } from '../ai-agent/agent-config';
import { aiRepService, ServiceActor } from './ai-rep.service';
import { connectionInfo, disconnect, getCall, listCalls, markDoNotCall, openRecording, saveConnectionSettings, testConnection } from './ai-rep.calls';
import { getSettings, knowledgeReady, suggestedProducts, updateSettings } from './ai-rep.settings';
import { ENROLLMENT_STATUSES } from './ai-rep.types';

const idSchema = z.string().uuid();

const listSchema = z.object({
    status: z.enum(ENROLLMENT_STATUSES).optional(),
    // Control characters (a NUL byte, for one) are removed: they are never part of a name and break database text.
    q: z.string().transform(stripControl).pipe(z.string().trim().max(120)).optional(),
    // Comma-separated lead ids (up to 100): used by the leads list to show a chip per lead.
    leadIds: z.string().transform((v) => v.split(',').map((x) => x.trim()).filter(Boolean)).pipe(z.array(z.string().uuid()).max(100)).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().uuid().optional(),
}).strict();

const callListSchema = z.object({
    leadId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    cursor: z.string().uuid().optional(),
}).strict();

const connectionSchema = z.object({
    baseUrl: z.string().trim().min(1).max(300),
    apiKey: z.string().trim().min(1).max(500).optional(),
    webhookSecret: z.string().trim().min(1).max(500).optional(),
    enabled: z.boolean().optional(),
}).strict();

const enrollSchema = z.object({
    leadIds: z.array(z.string().uuid()).min(1).max(200),
}).strict();

const approveSchema = z.object({
    subject: z.string().trim().min(1).max(300).optional(),
    body: z.string().trim().min(1).max(20000).optional(),
}).strict();

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
    const result = schema.safeParse(input);
    if (!result.success) throw new BadRequestError(result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
    return result.data;
}

function isAdmin(req: Request): boolean {
    const role = req.employee?.role as { isSystemRole?: boolean; name?: string } | undefined;
    return Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));
}

function requireAdmin(req: Request): void {
    if (!isAdmin(req)) throw new ForbiddenError('Only an owner or admin can do this.');
}

function context(req: Request): { tenantId: string; userId: string; actor: ServiceActor } {
    const access = new CopilotAccess(req);
    const userId = req.user!.userId;
    return {
        tenantId: access.tenantId,
        userId,
        actor: { userId, leadWhere: isAdmin(req) ? undefined : access.leadWhere() },
    };
}

function idParam(req: Request, name: string): string {
    const parsed = idSchema.safeParse(req.params[name]);
    if (!parsed.success) throw new BadRequestError('Invalid id.');
    return parsed.data;
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
};

const ok = (res: Response, data: unknown) => res.json({ success: true, data });

export const aiRepController = {
    getSettings: wrap(async (req, res) => {
        const { tenantId } = context(req);
        const settings = await getSettings(tenantId);
        const products = (settings.knowledge as { products?: unknown[] }).products;
        ok(res, {
            settings,
            knowledgeReady: knowledgeReady(settings.knowledge),
            aiConfigured: agentConfig.aiConfigured,
            suggestedProducts: Array.isArray(products) && products.length > 0 ? [] : await suggestedProducts(tenantId),
        });
    }),

    updateSettings: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId, userId } = context(req);
        const settings = await updateSettings(tenantId, userId, req.body);
        ok(res, { settings, knowledgeReady: knowledgeReady(settings.knowledge) });
    }),

    overview: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.overview(tenantId, actor));
    }),

    list: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.list(tenantId, parse(listSchema, req.query), actor));
    }),

    enroll: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        const body = parse(enrollSchema, req.body);
        ok(res, { results: await aiRepService.enroll(tenantId, body.leadIds, actor) });
    }),

    forLead: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.forLead(tenantId, idParam(req, 'leadId'), actor));
    }),

    approve: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        const id = idParam(req, 'id');
        const edits = parse(approveSchema, req.body ?? {});
        ok(res, await aiRepService.approve(tenantId, id, Object.keys(edits).length ? edits : undefined, actor));
    }),

    pause: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.pause(tenantId, idParam(req, 'id'), actor));
    }),

    resume: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.resume(tenantId, idParam(req, 'id'), actor));
    }),

    stop: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.stop(tenantId, idParam(req, 'id'), actor));
    }),

    takeover: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await aiRepService.takeover(tenantId, idParam(req, 'id'), actor));
    }),

    pauseAll: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId, userId } = context(req);
        ok(res, await aiRepService.pauseAll(tenantId, userId));
    }),

    resumeAll: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId, userId } = context(req);
        ok(res, await aiRepService.resumeAll(tenantId, userId));
    }),

    // ── Phone calls (Phase 2) ─────────────────────────────────────────────
    listCalls: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await listCalls(tenantId, parse(callListSchema, req.query), actor));
    }),

    getCall: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await getCall(tenantId, idParam(req, 'id'), actor));
    }),

    // Streams the audio from the platform; the key never leaves the server.
    recording: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        const range = typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/.test(req.headers.range) ? req.headers.range : undefined;
        const audio = await openRecording(tenantId, idParam(req, 'id'), actor, range);
        if (audio.status === 416) {
            res.status(416);
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('Accept-Ranges', 'bytes');
            if (audio.contentRange) res.setHeader('Content-Range', audio.contentRange);
            res.end();
            return;
        }
        res.status(audio.status === 206 ? 206 : 200);
        res.setHeader('Content-Type', audio.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Accept-Ranges', 'bytes');
        if (audio.contentLength) res.setHeader('Content-Length', audio.contentLength);
        if (audio.contentRange) res.setHeader('Content-Range', audio.contentRange);
        res.on('close', () => audio.stream.destroy());
        audio.stream.on('error', () => res.destroy());
        audio.stream.pipe(res);
    }),

    doNotCall: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await markDoNotCall(tenantId, idParam(req, 'leadId'), actor));
    }),

    getConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await connectionInfo(tenantId));
    }),

    saveConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await saveConnectionSettings(tenantId, parse(connectionSchema, req.body)));
    }),

    deleteConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await disconnect(tenantId));
    }),

    testConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await testConnection(tenantId));
    }),
};
