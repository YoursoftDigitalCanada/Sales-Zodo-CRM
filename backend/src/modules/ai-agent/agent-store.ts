// src/modules/ai-agent/agent-store.ts
// Conversation state for the AI agent. The message list is kept exactly as the
// model returned it (thinking blocks included) and only ever appended to.
import { randomUUID } from 'crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { getRedisClient } from '../../config/redis';

type MessageParam = Anthropic.Beta.BetaMessageParam;
type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

export interface ActionPreview {
    title: string;
    /** Label/value rows the user reviews before approving. */
    fields: Array<{ label: string; value: string }>;
    /** Plain-text email body, when the action sends or schedules mail. */
    body?: string;
    warning?: string;
}

export interface PendingAction {
    id: string;          // the tool_use id
    tool: string;
    kind: 'write' | 'send';
    input: Record<string, unknown>;
    preview: ActionPreview;
}

export interface AgentConversation {
    id: string;
    tenantId: string;
    employeeId: string;
    userId: string;
    messages: MessageParam[];
    /** Set while write actions wait for the user's decision. */
    pending: { results: ToolResult[]; actions: PendingAction[] } | null;
    createdAt: number;
    updatedAt: number;
}

const TTL_SECONDS = 24 * 60 * 60;
/** Past this size a conversation is closed and the user starts a new one. */
export const MAX_CONVERSATION_BYTES = 900_000;
const memory = new Map<string, { value: string; expires: number }>();

const key = (tenantId: string, employeeId: string, id: string) => `zodo:ai-agent:conv:${tenantId}:${employeeId}:${id}`;

export const agentStore = {
    create(tenantId: string, employeeId: string, userId: string): AgentConversation {
        const now = Date.now();
        return { id: randomUUID(), tenantId, employeeId, userId, messages: [], pending: null, createdAt: now, updatedAt: now };
    },

    async load(tenantId: string, employeeId: string, id: string): Promise<AgentConversation | null> {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
        const k = key(tenantId, employeeId, id);
        const redis = getRedisClient();
        let raw: string | null = null;
        if (redis) {
            try { raw = await redis.get(k); } catch { raw = null; }
        }
        if (raw === null) {
            const entry = memory.get(k);
            raw = entry && entry.expires > Date.now() ? entry.value : null;
        }
        if (!raw) return null;
        const parsed = JSON.parse(raw) as AgentConversation;
        return parsed.tenantId === tenantId && parsed.employeeId === employeeId ? parsed : null;
    },

    async save(conversation: AgentConversation): Promise<number> {
        conversation.updatedAt = Date.now();
        const raw = JSON.stringify(conversation);
        const k = key(conversation.tenantId, conversation.employeeId, conversation.id);
        const redis = getRedisClient();
        if (redis) {
            try { await redis.set(k, raw, 'EX', TTL_SECONDS); return raw.length; } catch { /* memory fallback */ }
        }
        memory.set(k, { value: raw, expires: Date.now() + TTL_SECONDS * 1000 });
        if (memory.size > 2000) {
            const now = Date.now();
            for (const [entryKey, entry] of memory) if (entry.expires <= now) memory.delete(entryKey);
        }
        return raw.length;
    },

    async remove(tenantId: string, employeeId: string, id: string): Promise<void> {
        const k = key(tenantId, employeeId, id);
        memory.delete(k);
        const redis = getRedisClient();
        if (redis) await redis.del(k).catch(() => undefined);
    },
};

const memoryLocks = new Set<string>();

/** One request at a time per conversation. Returns a release function, or null when busy. */
export async function lockConversation(tenantId: string, employeeId: string, id: string): Promise<(() => Promise<void>) | null> {
    const lockKey = `${key(tenantId, employeeId, id)}:lock`;
    const redis = getRedisClient();
    if (redis) {
        try {
            const token = randomUUID();
            const ok = await redis.set(lockKey, token, 'PX', 180_000, 'NX');
            if (!ok) return null;
            return async () => {
                const current = await redis.get(lockKey).catch(() => null);
                if (current === token) await redis.del(lockKey).catch(() => undefined);
            };
        } catch { /* memory lock below */ }
    }
    if (memoryLocks.has(lockKey)) return null;
    memoryLocks.add(lockKey);
    return async () => { memoryLocks.delete(lockKey); };
}
