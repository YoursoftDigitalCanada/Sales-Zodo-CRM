import { DiscoveryPolicy } from './discovery-policy';
import { DiscoveryQuery, DiscoverySource } from './discovery-candidates';

export type DiscoverySourceHealth =
  | { status: 'healthy' | 'empty'; count: number }
  | { status: 'disabled' | 'blocked' | 'layout_changed' | 'timed_out' | 'unavailable'; count: 0 };

/** An explicit, permissioned, one-result probe. It never bypasses discovery flags or quotas. */
export async function checkDiscoverySourceHealth(input: {
  policy: DiscoveryPolicy; tenantId: string; userId: string; canViewLeads: boolean;
  source: DiscoverySource; industry: string; location: string; signal?: AbortSignal;
}): Promise<DiscoverySourceHealth> {
  const query: DiscoveryQuery = { industry: input.industry, location: input.location, limit: 1, website: 'any' };
  try {
    const results = await input.policy.search({ tenantId: input.tenantId, userId: input.userId,
      canViewLeads: input.canViewLeads, source: input.source, query, signal: input.signal });
    return { status: results.length ? 'healthy' : 'empty', count: results.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/disabled|permission required/i.test(message)) return { status: 'disabled', count: 0 };
    if (/blocked|rate.limit|403|429|challenge/i.test(message)) return { status: 'blocked', count: 0 };
    if (/layout changed|malformed|invalid results/i.test(message)) return { status: 'layout_changed', count: 0 };
    if (/timed out|timeout|cancelled/i.test(message)) return { status: 'timed_out', count: 0 };
    return { status: 'unavailable', count: 0 };
  }
}
