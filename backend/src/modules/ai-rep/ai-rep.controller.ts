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
import * as messages from './ai-rep.messages';
import { getMessagingStatus, removeMessagingConnection, saveMessagingConnection, verifySendersOwnership } from './messaging/messaging-connection';
import { getMetaStatus, removeMetaConnection, rotateMetaVerifyToken, saveMetaConnection, setWhatsAppProvider, syncMetaTemplates, testMetaConnection } from './messaging/meta-connection';
import { CALL_VOICES, connectNumber, disconnectNumber, getProvisioningStatus, setCallVoice, testCall, turnOffCalling, turnOnCalling } from './voice/voice-provisioning';
import { ENROLLMENT_STATUSES, TEMPLATE_PURPOSES } from './ai-rep.types';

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

// Every free-text input of the messaging routes loses control characters (a NUL would otherwise reach the database).
const cleanLine = (value: string) => stripControl(value).replace(/\s+/g, ' ').trim();
const optionalText = (max: number) => z.string().max(max * 4).transform(cleanLine).pipe(z.string().max(max)).nullable().optional();
const messagingConnectionSchema = z.object({
    accountSid: optionalText(60),
    authToken: z.string().trim().min(1).max(200).optional(),
    smsFrom: optionalText(40),
    whatsappFrom: optionalText(40),
    messagingServiceSid: optionalText(60),
}).strict();

const metaConnectionSchema = z.object({
    wabaId: z.string().trim().max(40).optional(),
    phoneNumberId: z.string().trim().max(40).optional(),
    accessToken: z.string().trim().min(1).max(1000).optional(),
    appSecret: z.string().trim().min(1).max(200).optional(),
}).strict();
const providerSchema = z.object({ provider: z.enum(['TWILIO', 'META']) }).strict();
const turnOnSchema = z.object({ greetingName: z.string().max(400).transform(cleanLine).pipe(z.string().max(120)).optional() }).strict();
const connectNumberSchema = z.object({
    accountSid: z.string().trim().max(60).optional(),
    authToken: z.string().trim().max(100).optional(),
    phoneNumber: z.string().trim().min(1).max(40),
    useSmsAccount: z.boolean().optional(),
}).strict();
const callVoiceSchema = z.object({ voice: z.enum(CALL_VOICES) }).strict();
const testCallSchema = z.object({ to: z.string().trim().min(1).max(40) }).strict();

const channelSchema = z.enum(['SMS', 'WHATSAPP']);
const templateFields = {
    purpose: z.enum(TEMPLATE_PURPOSES),
    name: z.string().max(400).transform(cleanLine).pipe(z.string().min(1).max(80)),
    contentSid: z.string().trim().regex(/^HX[0-9a-fA-F]{32}$/, 'a Content SID starts with HX and has 34 characters'),
    language: z.string().trim().regex(/^[a-z]{2,3}([_-][A-Za-z]{2})?$/, 'a language code such as en or en_US'),
    variables: z.array(z.enum(messages.TEMPLATE_VARIABLES)).max(8),
    preview: z.string().max(4096).transform(stripControl).pipe(z.string().trim().max(1024)).nullable(),
    active: z.boolean(),
};
const templateCreateSchema = z.object({
    purpose: templateFields.purpose,
    name: templateFields.name,
    contentSid: templateFields.contentSid,
    language: templateFields.language.optional(),
    variables: templateFields.variables.optional(),
    preview: templateFields.preview.optional(),
    active: templateFields.active.optional(),
}).strict();
const templateUpdateSchema = z.object(templateFields).partial().strict();
const testMessageSchema = z.object({ channel: channelSchema, to: z.string().max(120).transform(cleanLine).pipe(z.string().min(5).max(30)), templateId: z.string().uuid().optional() }).strict();
const consentSchema = z.object({
    sms: z.boolean().optional(),
    whatsapp: z.boolean().optional(),
    source: z.string().max(200).transform(stripControl).pipe(z.string().trim().max(80)).optional(),
}).strict().refine((v) => v.sms !== undefined || v.whatsapp !== undefined, { message: 'give sms or whatsapp' });
const doNotMessageSchema = z.object({ channel: channelSchema, blocked: z.boolean() }).strict();
const conversationSchema = z.object({ limit: z.coerce.number().int().min(1).max(50).optional(), before: z.string().max(200).optional() }).strict();
const manualMessageSchema = z.object({ channel: channelSchema, text: z.string().min(1).max(2000).transform(stripControl), clientKey: z.string().uuid() }).strict();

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

    // ── WhatsApp and SMS (Phase 3) ────────────────────────────────────────
    getMessagingConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await getMessagingStatus(tenantId));
    }),

    saveMessagingConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await saveMessagingConnection(tenantId, parse(messagingConnectionSchema, req.body), { verify: verifySendersOwnership }));
    }),

    deleteMessagingConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        await removeMessagingConnection(tenantId);
        ok(res, await getMessagingStatus(tenantId));
    }),

    testMessagingConnection: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await messages.testMessagingConnection(tenantId));
    }),

    // ── Meta WhatsApp (own Meta account) ──────────────────────────────────
    getMetaConnection: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await getMetaStatus(context(req).tenantId));
    }),

    saveMetaConnection: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await saveMetaConnection(context(req).tenantId, parse(metaConnectionSchema, req.body)));
    }),

    deleteMetaConnection: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await removeMetaConnection(context(req).tenantId));
    }),

    testMetaConnection: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await testMetaConnection(context(req).tenantId));
    }),

    rotateMetaVerifyToken: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await rotateMetaVerifyToken(context(req).tenantId));
    }),

    syncMetaTemplates: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await syncMetaTemplates(context(req).tenantId));
    }),

    setWhatsAppProvider: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await setWhatsAppProvider(context(req).tenantId, parse(providerSchema, req.body).provider));
    }),

    // ── One-click AI calling (platform provisioning) ──────────────────────
    provisioningStatus: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await getProvisioningStatus(context(req).tenantId));
    }),

    turnOnCalling: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await turnOnCalling(context(req).tenantId, parse(turnOnSchema, req.body ?? {})));
    }),

    reconnectCalling: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await turnOnCalling(context(req).tenantId, { ...parse(turnOnSchema, req.body ?? {}), rotate: true }));
    }),

    turnOffCalling: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await turnOffCalling(context(req).tenantId));
    }),

    connectCallNumber: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await connectNumber(context(req).tenantId, parse(connectNumberSchema, req.body)));
    }),

    disconnectCallNumber: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await disconnectNumber(context(req).tenantId));
    }),

    setCallVoice: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await setCallVoice(context(req).tenantId, parse(callVoiceSchema, req.body).voice));
    }),

    testCall: wrap(async (req, res) => {
        requireAdmin(req);
        ok(res, await testCall(context(req).tenantId, parse(testCallSchema, req.body).to));
    }),

    messagingSummary: wrap(async (req, res) => {
        const { tenantId } = context(req);
        ok(res, await messages.messagingSummary(tenantId));
    }),

    listTemplates: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, { items: await messages.listTemplates(tenantId) });
    }),

    createTemplate: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        const body = parse(templateCreateSchema, req.body);
        res.status(201);
        ok(res, await messages.createTemplate(tenantId, body));
    }),

    updateTemplate: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await messages.updateTemplate(tenantId, idParam(req, 'id'), parse(templateUpdateSchema, req.body)));
    }),

    deleteTemplate: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId } = context(req);
        ok(res, await messages.deleteTemplate(tenantId, idParam(req, 'id')));
    }),

    sendTestMessage: wrap(async (req, res) => {
        requireAdmin(req);
        const { tenantId, userId } = context(req);
        ok(res, await messages.sendTestMessage(tenantId, userId, parse(testMessageSchema, req.body)));
    }),

    leadMessaging: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await messages.leadMessaging(tenantId, idParam(req, 'leadId'), actor));
    }),

    setConsent: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await messages.setConsent(tenantId, idParam(req, 'leadId'), actor, parse(consentSchema, req.body)));
    }),

    doNotMessage: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        const body = parse(doNotMessageSchema, req.body);
        ok(res, await messages.setDoNotMessage(tenantId, idParam(req, 'leadId'), actor, body.channel, body.blocked));
    }),

    conversation: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await messages.conversation(tenantId, idParam(req, 'leadId'), actor, parse(conversationSchema, req.query)));
    }),

    sendMessage: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await messages.sendManualMessage(tenantId, idParam(req, 'leadId'), actor, parse(manualMessageSchema, req.body)));
    }),

    messagingOverview: wrap(async (req, res) => {
        const { tenantId, actor } = context(req);
        ok(res, await messages.messagingOverview(tenantId, actor));
    }),
};
