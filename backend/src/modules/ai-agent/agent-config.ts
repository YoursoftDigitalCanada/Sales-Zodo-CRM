// src/modules/ai-agent/agent-config.ts
// Settings for the AI sales agent, read from the server environment.
// Keys are added by the workspace operator; the agent never stores or echoes them.

const num = (value: string | undefined, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const agentConfig = {
    /** Anthropic key (or an `ant auth login` profile on a developer machine). */
    get anthropicConfigured(): boolean {
        return Boolean(process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim());
    },
    /** Main agent model: chat, tool choice, drafting. */
    get model(): string { return process.env.AI_AGENT_MODEL?.trim() || 'claude-sonnet-5-5'; },
    /** Cheap model for bulk jobs: reply sorting, briefing summaries. */
    get bulkModel(): string { return process.env.AI_AGENT_BULK_MODEL?.trim() || 'claude-haiku-5-5'; },
    get googleMapsKey(): string { return process.env.GOOGLE_MAPS_API_KEY?.trim() || ''; },
    get emailVerifyProvider(): 'zerobounce' | 'neverbounce' | 'none' {
        const value = (process.env.EMAIL_VERIFY_PROVIDER || '').trim().toLowerCase();
        return value === 'zerobounce' || value === 'neverbounce' ? value : 'none';
    },
    get emailVerifyKey(): string { return process.env.EMAIL_VERIFY_API_KEY?.trim() || ''; },
    /** Public base URL used in unsubscribe links (e.g. https://sales.zodo.ca). */
    get publicApiBase(): string {
        return (process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL || process.env.BACKEND_URL || '').trim().replace(/\/$/, '');
    },
    get unsubscribeSecret(): string {
        return process.env.UNSUBSCRIBE_SECRET?.trim() || process.env.JWT_SECRET?.trim() || 'zodo-unsubscribe-dev-only';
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
