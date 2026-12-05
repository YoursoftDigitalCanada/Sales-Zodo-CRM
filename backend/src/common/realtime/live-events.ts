import type { Response } from 'express';
import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { getRedisClient } from '../../config/redis';
import { logger } from '../utils/logger';
import { invalidateAuthCache, onAuthCacheInvalidated } from '../cache/auth-cache';

/**
 * Live "something changed" signals for the signed-in workspace.
 *
 * Browsers keep one Server-Sent Events stream open (GET /live/stream). When a
 * notification, chat message, email, task, ticket, leave request, lead or
 * access change is written, the matching tabs get `{ topic }` and refresh just
 * that piece, instead of every tab polling every endpoint on a timer.
 *
 * Signals carry no record data, only the topic, so a missed or extra signal
 * costs at most one refresh. With REDIS_URL set, signals (and auth-cache
 * clears) travel through Redis pub/sub so the worker process and every API
 * instance stay in step; without it they stay inside this process.
 */
export type LiveTopic = 'notifications' | 'chat' | 'emails' | 'tasks' | 'tickets' | 'leave' | 'leads' | 'access';

export interface LiveSignal {
    tenantId: string;
    topic: LiveTopic;
    /** Only these users' tabs; omitted means everyone in the workspace. */
    userIds?: string[];
}

interface LiveClient {
    res: Response;
    tenantId: string;
    userId: string;
}

const CHANNEL = 'zodo:live';
const COALESCE_MS = 750;
const HEARTBEAT_MS = 25_000;
const instanceId = randomUUID();

const clients = new Map<string, LiveClient>();
const pending = new Map<string, LiveSignal>();
let flushTimer: NodeJS.Timeout | null = null;

function deliver(signal: LiveSignal): void {
    const targets = signal.userIds ? new Set(signal.userIds) : null;
    const frame = `event: change\ndata: ${JSON.stringify({ topic: signal.topic })}\n\n`;
    for (const client of clients.values()) {
        if (client.tenantId !== signal.tenantId) continue;
        if (targets && !targets.has(client.userId)) continue;
        client.res.write(frame);
    }
}

/* ── Redis bridge (optional) ─────────────────────────────────────────────── */

type BridgeMessage =
    | { origin: string; kind: 'live'; signal: LiveSignal }
    | { origin: string; kind: 'auth-cache'; scope: Parameters<typeof invalidateAuthCache>[0]; key?: string };

let publisher: ReturnType<typeof getRedisClient> = null;
let bridgeReady = false;

function startBridge(): void {
    if (bridgeReady || !process.env.REDIS_URL) return;
    publisher = getRedisClient();
    if (!publisher) return;
    bridgeReady = true;
    const subscriber = publisher.duplicate();
    subscriber.subscribe(CHANNEL).catch((error) => logger.warn('Live events: Redis subscribe failed', { error }));
    subscriber.on('message', (_channel, raw) => {
        try {
            const message = JSON.parse(raw) as BridgeMessage;
            if (message.origin === instanceId) return;
            if (message.kind === 'live') deliver(message.signal);
            if (message.kind === 'auth-cache') invalidateAuthCache(message.scope, message.key, false);
        } catch {
            /* ignore malformed frames */
        }
    });
    onAuthCacheInvalidated((scope, key) => {
        void publisher?.publish(CHANNEL, JSON.stringify({ origin: instanceId, kind: 'auth-cache', scope, key } satisfies BridgeMessage)).catch(() => undefined);
    });
}

function flush(): void {
    flushTimer = null;
    const signals = [...pending.values()];
    pending.clear();
    for (const signal of signals) {
        deliver(signal);
        if (bridgeReady) {
            void publisher?.publish(CHANNEL, JSON.stringify({ origin: instanceId, kind: 'live', signal } satisfies BridgeMessage)).catch(() => undefined);
        }
    }
}

/** Queue a signal; bursts (e.g. 40 synced emails) collapse into one per topic. */
export function publishLive(signal: LiveSignal): void {
    if (!signal.tenantId) return;
    const key = `${signal.tenantId}|${signal.topic}|${(signal.userIds || []).slice().sort().join(',')}`;
    pending.set(key, signal);
    if (!flushTimer) {
        flushTimer = setTimeout(flush, COALESCE_MS);
        flushTimer.unref?.();
    }
}

/** Attach an SSE response for one signed-in tab. Returns the cleanup function. */
export function subscribeLive(res: Response, meta: { tenantId: string; userId: string }): () => void {
    startBridge();
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: {}\n\n`);

    const id = randomUUID();
    clients.set(id, { res, ...meta });
    const heartbeat = setInterval(() => res.write(`event: ping\ndata: {}\n\n`), HEARTBEAT_MS);
    heartbeat.unref?.();

    let closed = false;
    return () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        clients.delete(id);
        res.end();
    };
}

/* ── Publish on writes ───────────────────────────────────────────────────── */

const WRITE_ACTIONS = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const MODEL_TOPICS: Record<string, LiveTopic> = {
    Notification: 'notifications',
    Email: 'emails',
    Task: 'tasks',
    SupportTicket: 'tickets',
    LeaveRequest: 'leave',
    Lead: 'leads',
    Employee: 'access',
    Role: 'access',
    Tenant: 'access',
};

function firstString(...values: unknown[]): string | undefined {
    return values.find((value): value is string => typeof value === 'string' && value.length > 0);
}

// Guarded: test doubles of the Prisma client have no middleware support.
if (typeof (prisma as { $use?: unknown }).$use === 'function') prisma.$use(async (params, next) => {
    const result = await next(params);
    const topic = params.model && WRITE_ACTIONS.has(params.action) ? MODEL_TOPICS[params.model] : undefined;
    if (!topic) return result;
    // Leads only matter to the menu when one is created.
    if (topic === 'leads' && params.action !== 'create' && params.action !== 'createMany') return result;

    try {
        const args = (params.args || {}) as { data?: any; where?: any };
        const data = Array.isArray(args.data) ? args.data[0] : args.data;
        const row = result && typeof result === 'object' && !Array.isArray(result) ? (result as Record<string, unknown>) : {};
        const tenantId = params.model === 'Tenant'
            ? firstString(row.id, args.where?.id)
            : firstString(row.tenantId, data?.tenantId, args.where?.tenantId);
        if (!tenantId) return result;

        let userIds: string[] | undefined;
        if (topic === 'notifications') {
            const userId = firstString(row.userId, data?.userId, args.where?.userId);
            userIds = userId ? [userId] : undefined;
        } else if (topic === 'emails') {
            const owner = firstString(row.mailboxOwnerUserId, data?.mailboxOwnerUserId, args.where?.mailboxOwnerUserId);
            userIds = owner ? [owner] : undefined;
        }
        publishLive({ tenantId, topic, userIds });
    } catch {
        /* a signal is best-effort; never fail the write */
    }
    return result;
});
