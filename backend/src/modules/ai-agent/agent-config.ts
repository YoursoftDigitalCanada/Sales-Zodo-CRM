// src/modules/ai-agent/agent-config.ts
// Settings for the AI sales agent. It reuses keys the CRM already has:
// OPENAI_API_KEY / OPENAI_MODEL for the model, the Google Places key used by
// address search, and the JWT secret for signing unsubscribe links.
import { createHmac } from 'crypto';
import { config } from '../../config';
import { publicApiOrigin } from '../emails/email-open-tracking';

const num = (value: string | undefined, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const agentConfig = {
    get aiConfigured(): boolean { return Boolean(config.ai.openaiApiKey?.trim()); },
    get apiKey(): string { return config.ai.openaiApiKey?.trim() || ''; },
    /** Main agent model; defaults to the CRM's OPENAI_MODEL. */
    get model(): string { return process.env.AI_AGENT_MODEL?.trim() || config.ai.openaiModel; },
    /** Model for bulk jobs (reply sorting, briefing summary). */
    get bulkModel(): string { return process.env.AI_AGENT_BULK_MODEL?.trim() || config.ai.openaiModel; },
    /** Same key as address search (GOOGLE_PLACES_API_KEY, else geocoding / Maps JS key). */
    get googleMapsKey(): string { return config.integrations.google.placesApiKey?.trim() || ''; },
    /** Public API origin, the same one email open-tracking uses. */
    get publicApiBase(): string { return publicApiOrigin(); },
    /** Derived from the JWT secret, so no extra setting is needed. */
    get unsubscribeSecret(): string {
        const base = process.env.UNSUBSCRIBE_SECRET?.trim() || config.jwt.accessSecret || 'zodo-unsubscribe-dev-only';
        return createHmac('sha256', base).update('zodo-unsubscribe-v1').digest('hex');
    },
    limits: {
        get turnsPerUserPerDay(): number { return num(process.env.AI_AGENT_DAILY_TURNS, 200); },
        get emailsPerUserPerDay(): number { return num(process.env.AI_AGENT_DAILY_EMAILS, 50); },
        get writesPerUserPerDay(): number { return num(process.env.AI_AGENT_DAILY_WRITES, 200); },
        get searchesPerTenantPerDay(): number { return num(process.env.AI_AGENT_DAILY_LEAD_SEARCHES, 100); },
        get importsPerTenantPerDay(): number { return num(process.env.AI_AGENT_DAILY_LEAD_IMPORTS, 500); },
        get tokensPerTenantPerDay(): number { return num(process.env.AI_AGENT_DAILY_TOKENS, 3_000_000); },
    },
    /** Hard stop on model calls per user message, so a confused loop cannot run away. */
    maxStepsPerTurn: 12,
};
