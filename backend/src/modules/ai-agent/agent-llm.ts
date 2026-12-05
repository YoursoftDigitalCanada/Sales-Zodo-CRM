// src/modules/ai-agent/agent-llm.ts
// The Anthropic client and the small one-shot model jobs (reply sorting,
// briefing summary). The agent loop itself lives in agent.service.ts.
import Anthropic from '@anthropic-ai/sdk';
import { agentConfig } from './agent-config';
import { recordUsage } from './agent-limits';

let client: Anthropic | null = null;

export function anthropic(): Anthropic {
    if (!agentConfig.anthropicConfigured) {
        throw new Error('The AI agent needs an Anthropic API key (ANTHROPIC_API_KEY) on the server.');
    }
    if (!client) client = new Anthropic({ maxRetries: 2, timeout: 120_000 });
    return client;
}

export async function countTokens(tenantId: string, usage: { input_tokens?: number | null; output_tokens?: number | null } | undefined) {
    if (!usage) return;
    await recordUsage('tokens', tenantId, (usage.input_tokens || 0) + (usage.output_tokens || 0));
}

export type ReplyCategory = 'interested' | 'question' | 'meeting_request' | 'not_interested' | 'unsubscribe' | 'out_of_office' | 'wrong_person' | 'other';

export interface ReplySorting {
    id: string;
    category: ReplyCategory;
    nextStep: string;
}

const REPLY_SCHEMA = {
    type: 'object',
    properties: {
        replies: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    id: { type: 'string' },
                    category: { type: 'string', enum: ['interested', 'question', 'meeting_request', 'not_interested', 'unsubscribe', 'out_of_office', 'wrong_person', 'other'] },
                    nextStep: { type: 'string', description: 'One short sentence: what the sales rep should do next.' },
                },
                required: ['id', 'category', 'nextStep'],
                additionalProperties: false,
            },
        },
    },
    required: ['replies'],
    additionalProperties: false,
} as const;

/** Sort inbound replies into categories with a suggested next step (bulk model). */
export async function sortReplies(tenantId: string, replies: Array<{ id: string; from: string; subject: string; text: string }>): Promise<ReplySorting[]> {
    if (!replies.length) return [];
    const list = replies.map((r) => `<reply id="${r.id}">\nFrom: ${r.from}\nSubject: ${r.subject}\n${r.text.slice(0, 1500)}\n</reply>`).join('\n');
    const response = await anthropic().messages.create({
        model: agentConfig.bulkModel,
        max_tokens: 4000,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA as unknown as Record<string, unknown> } },
        system: 'You sort email replies a B2B sales team received from leads. "unsubscribe" means the sender asked to stop getting emails. "out_of_office" is an automatic away message. Next steps are short and practical.',
        messages: [{ role: 'user', content: `Sort each reply.\n\n${list}` }],
    });
    await countTokens(tenantId, response.usage);
    if (response.stop_reason === 'refusal') return [];
    const text = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text || '{}';
    try {
        const parsed = JSON.parse(text) as { replies?: ReplySorting[] };
        const ids = new Set(replies.map((r) => r.id));
        return (parsed.replies || []).filter((r) => ids.has(r.id));
    } catch {
        return [];
    }
}

/** A short plain-language summary of the briefing numbers (bulk model). */
export async function summarizeBriefing(tenantId: string, firstName: string, facts: unknown): Promise<string> {
    const response = await anthropic().messages.create({
        model: agentConfig.bulkModel,
        max_tokens: 1200,
        output_config: { effort: 'low' },
        system: 'You write a sales rep\'s morning briefing from CRM facts. Four sentences at most, then up to three bullet points of what to do first, most important first. Use only the facts given; name leads and tasks exactly as given. No greeting beyond the first name.',
        messages: [{ role: 'user', content: `Rep: ${firstName}\nFacts (JSON):\n${JSON.stringify(facts)}` }],
    });
    await countTokens(tenantId, response.usage);
    if (response.stop_reason === 'refusal') return '';
    return response.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim();
}
