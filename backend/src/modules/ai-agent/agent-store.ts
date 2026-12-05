// src/modules/ai-agent/agent-store.ts
// Saved AI assistant conversations (database), private to the employee who
// had them. Two lists per conversation: `messages` is the model's history,
// kept exactly as returned and only ever appended to; `transcript` is what the
// chat page shows, cards and lead tables included.
import { randomUUID } from 'crypto';
import type OpenAI from 'openai';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { getRedisClient } from '../../config/redis';

type MessageParam = OpenAI.Chat.ChatCompletionMessageParam;
type ToolResult = OpenAI.Chat.ChatCompletionToolMessageParam;

export interface ActionPreview {
    title: string;
    /** Label/value rows the user reviews before approving. */
    fields: Array<{ label: string; value: string }>;
    /** Plain-text email body, when the action sends or schedules mail. */
    body?: string;
    warning?: string;
}

export interface PendingAction {
    id: string;          // the tool call id
    tool: string;
    kind: 'write' | 'send';
    input: Record<string, unknown>;
    preview: ActionPreview;
}

/** A lead-finder result table as shown in the chat (no tenant id). */
export interface TranscriptFinder {
    id: string;
    query: string;
    location: string;
    createdAt: string;
    candidates: unknown[];
}

export interface TranscriptEntry {
    id: string;
    role: 'user' | 'assistant';
    text: string;
    at: number;
    actions?: Array<Pick<PendingAction, 'id' | 'tool' | 'kind' | 'preview'>>;
    /** action id → approved? Missing while still waiting. */
    decided?: Record<string, boolean>;
    finder?: TranscriptFinder[];
    /** search id → candidate ids already imported from that table. */
    imported?: Record<string, string[]>;
    completed?: Array<{ tool: string; ok: boolean; summary: string }>;
    error?: boolean;
}

export interface AgentConversation {
    id: string;
    tenantId: string;
    employeeId: string;
    userId: string;
    title: string;
    pinned: boolean;
    messages: MessageParam[];
    /** Set while write actions wait for the user's decision. */
    pending: { results: ToolResult[]; actions: PendingAction[] } | null;
    transcript: TranscriptEntry[];
    createdAt: number;
    updatedAt: number;
    /** Not saved yet. */
    isNew?: boolean;
}

export interface ConversationSummary {
    id: string;
    title: string;
    pinned: boolean;
    preview: string;
    needsApproval: boolean;
    lastMessageAt: string;
    createdAt: string;
}

/** Past this size a conversation is closed and the user starts a new one. */
export const MAX_CONVERSATION_BYTES = 900_000;
export const DEFAULT_TITLE = 'New conversation';

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const json = (value: unknown) => value as Prisma.InputJsonValue;

function previewOf(transcript: TranscriptEntry[]): string {
    for (let i = transcript.length - 1; i >= 0; i--) {
        const entry = transcript[i];
        const text = entry.text
            ?.replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
            .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/[#*_`>[\]]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (text) return `${entry.role === 'user' ? 'You: ' : ''}${text}`.slice(0, 200);
        if (entry.actions?.length) return `Waiting for your OK: ${entry.actions[0].preview.title}`.slice(0, 200);
        if (entry.finder?.length) return `Found ${entry.finder[0].candidates.length} businesses`;
    }
    return '';
}

function pendingOf(value: unknown): AgentConversation['pending'] {
    const p = value as AgentConversation['pending'];
    return p && Array.isArray(p.actions) && p.actions.length && Array.isArray(p.results) ? p : null;
}

export function titleFrom(message: string): string {
    const clean = message.replace(/\s+/g, ' ').trim();
    if (!clean) return DEFAULT_TITLE;
    return clean.length > 70 ? `${clean.slice(0, 67).replace(/\s+\S*$/, '')}…` : clean;
}

export const agentStore = {
    create(tenantId: string, employeeId: string, userId: string): AgentConversation {
        const now = Date.now();
        return {
            id: randomUUID(), tenantId, employeeId, userId, title: DEFAULT_TITLE, pinned: false,
            messages: [], pending: null, transcript: [], createdAt: now, updatedAt: now, isNew: true,
        };
    },

    async load(tenantId: string, employeeId: string, id: string): Promise<AgentConversation | null> {
        if (!isId(id)) return null;
        const row = await prisma.aiAgentConversation.findFirst({ where: { id, tenantId, employeeId } });
        if (!row) return null;
        return {
            id: row.id, tenantId: row.tenantId, employeeId: row.employeeId, userId: row.userId,
            title: row.title, pinned: row.pinned,
            messages: (row.messages as unknown as MessageParam[]) || [],
            pending: pendingOf(row.pending),
            transcript: (row.transcript as unknown as TranscriptEntry[]) || [],
            createdAt: row.createdAt.getTime(), updatedAt: row.updatedAt.getTime(),
        };
    },

    /** Saves the conversation; returns the size of the model history in bytes. */
    async save(conversation: AgentConversation): Promise<number> {
        conversation.updatedAt = Date.now();
        const messages = JSON.stringify(conversation.messages);
        const data = {
            title: conversation.title.slice(0, 200),
            pinned: conversation.pinned,
            preview: previewOf(conversation.transcript),
            needsApproval: Boolean(conversation.pending?.actions.length),
            messages: json(conversation.messages),
            pending: conversation.pending ? json(conversation.pending) : Prisma.DbNull,
            transcript: json(conversation.transcript),
            lastMessageAt: new Date(conversation.transcript.at(-1)?.at || conversation.updatedAt),
        };
        if (conversation.isNew) {
            await prisma.aiAgentConversation.create({
                data: { id: conversation.id, tenantId: conversation.tenantId, employeeId: conversation.employeeId, userId: conversation.userId, ...data },
            });
            conversation.isNew = false;
        } else {
            await prisma.aiAgentConversation.updateMany({
                where: { id: conversation.id, tenantId: conversation.tenantId, employeeId: conversation.employeeId },
                data,
            });
        }
        return messages.length;
    },

    async list(tenantId: string, employeeId: string, options: { q?: string; limit?: number; before?: string } = {}): Promise<ConversationSummary[]> {
        const q = options.q?.trim();
        const before = options.before ? new Date(options.before) : null;
        const rows = await prisma.aiAgentConversation.findMany({
            where: {
                tenantId, employeeId,
                ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { preview: { contains: q, mode: 'insensitive' } }] } : {}),
                ...(before && !Number.isNaN(before.getTime()) ? { lastMessageAt: { lt: before } } : {}),
            },
            orderBy: { lastMessageAt: 'desc' },
            take: Math.min(Math.max(options.limit || 50, 1), 100),
            select: { id: true, title: true, pinned: true, preview: true, needsApproval: true, lastMessageAt: true, createdAt: true },
        });
        return rows.map((r) => ({ ...r, lastMessageAt: r.lastMessageAt.toISOString(), createdAt: r.createdAt.toISOString() }));
    },

    async update(tenantId: string, employeeId: string, id: string, patch: { title?: string; pinned?: boolean }): Promise<boolean> {
        if (!isId(id)) return false;
        const result = await prisma.aiAgentConversation.updateMany({
            where: { id, tenantId, employeeId },
            data: {
                ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 200) || DEFAULT_TITLE } : {}),
                ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
            },
        });
        return result.count > 0;
    },

    async remove(tenantId: string, employeeId: string, id: string): Promise<boolean> {
        if (!isId(id)) return false;
        const result = await prisma.aiAgentConversation.deleteMany({ where: { id, tenantId, employeeId } });
        return result.count > 0;
    },
};

const key = (tenantId: string, employeeId: string, id: string) => `zodo:ai-agent:conv:${tenantId}:${employeeId}:${id}`;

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
