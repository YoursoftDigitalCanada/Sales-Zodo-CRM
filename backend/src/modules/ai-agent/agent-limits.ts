// src/modules/ai-agent/agent-limits.ts
// Daily counters per user and per tenant (Redis when available, memory otherwise).
import { getRedisClient } from '../../config/redis';
import { TooManyRequestsError } from '../../common/errors/HttpErrors';

const memory = new Map<string, { value: number; expires: number }>();

function dayKey(): string {
    return new Date().toISOString().slice(0, 10);
}

function secondsToMidnightUtc(): number {
    const now = new Date();
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    return Math.max(60, Math.ceil((next - now.getTime()) / 1000));
}

async function add(key: string, amount: number): Promise<number> {
    const full = `zodo:ai-agent:limit:${dayKey()}:${key}`;
    const redis = getRedisClient();
    if (redis) {
        try {
            const value = await redis.incrby(full, amount);
            if (value === amount) await redis.expire(full, secondsToMidnightUtc() + 3600);
            return value;
        } catch { /* fall through to memory */ }
    }
    const now = Date.now();
    const entry = memory.get(full);
    const value = (entry && entry.expires > now ? entry.value : 0) + amount;
    memory.set(full, { value, expires: now + secondsToMidnightUtc() * 1000 });
    return value;
}

export type LimitName = 'turns' | 'emails' | 'writes' | 'searches' | 'imports' | 'tokens' | 'compose' | 'calls' | 'messages';

/** Count `amount` against a limit and throw when the day's cap is passed. */
export async function consumeLimit(name: LimitName, scope: string, cap: number, amount = 1): Promise<void> {
    const value = await add(`${name}:${scope}`, amount);
    if (value > cap) {
        await add(`${name}:${scope}`, -amount);
        throw new TooManyRequestsError(`Daily AI limit reached for ${name} (${cap} per day). It resets at midnight UTC.`);
    }
}

/** Add usage without checking (token counts after a model call). */
export async function recordUsage(name: LimitName, scope: string, amount: number): Promise<number> {
    return add(`${name}:${scope}`, amount);
}

export async function readUsage(name: LimitName, scope: string): Promise<number> {
    return add(`${name}:${scope}`, 0);
}
