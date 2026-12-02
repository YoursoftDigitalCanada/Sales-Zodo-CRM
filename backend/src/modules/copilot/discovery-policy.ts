import { randomUUID } from 'crypto';
import { getRedisClient } from '../../config/redis';
import { logger } from '../../common/utils/logger';
import { DiscoveryQuery, DiscoveryResult, DiscoverySource, prepareDiscoveryResults, validateDiscoveryQuery } from './discovery-candidates';

export interface DiscoveryPermitStore {
  reserve(tenantId: string, userId: string, sourceId: string, token: string, now: number): Promise<'ok' | 'quota' | 'busy'>;
  release(tenantId: string, sourceId: string, token: string): Promise<void>;
}

/** Redis atomic quota + tenant/source concurrency. No Redis means discovery fails closed. */
export class RedisDiscoveryPermitStore implements DiscoveryPermitStore {
  async reserve(tenantId: string, userId: string, sourceId: string, token: string, now: number): Promise<'ok' | 'quota' | 'busy'> {
    const redis = getRedisClient();
    if (!redis) throw new Error('Discovery quota store unavailable.');
    const minute = Math.floor(now / 60000);
    const userKey = `discovery:quota:user:${tenantId}:${userId}:${minute}`;
    const tenantKey = `discovery:quota:tenant:${tenantId}:${minute}`;
    const activeKey = `discovery:active:${tenantId}:${sourceId}`;
    const script = `
      redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', ARGV[1])
      if tonumber(redis.call('GET', KEYS[1]) or '0') >= 3 or tonumber(redis.call('GET', KEYS[2]) or '0') >= 20 then return 'quota' end
      if redis.call('ZCARD', KEYS[3]) >= 2 then return 'busy' end
      redis.call('INCR', KEYS[1]); redis.call('EXPIRE', KEYS[1], 120)
      redis.call('INCR', KEYS[2]); redis.call('EXPIRE', KEYS[2], 120)
      redis.call('ZADD', KEYS[3], ARGV[2], ARGV[3]); redis.call('EXPIRE', KEYS[3], 30)
      return 'ok'
    `;
    const result = await redis.eval(script, 3, userKey, tenantKey, activeKey, now, now + 15000, token);
    if (result !== 'ok' && result !== 'quota' && result !== 'busy') throw new Error('Discovery quota store failed.');
    return result;
  }
  async release(tenantId: string, sourceId: string, token: string): Promise<void> {
    const redis = getRedisClient();
    if (redis) await redis.zrem(`discovery:active:${tenantId}:${sourceId}`, token);
  }
}

export class DiscoveryPolicy {
  constructor(private readonly permits: DiscoveryPermitStore = new RedisDiscoveryPermitStore(),
    private readonly enabledTenants = () => process.env.COPILOT_DISCOVERY_TENANTS || '',
    private readonly enabledSources = () => process.env.COPILOT_DISCOVERY_SOURCES || '') {}

  async search(input: { tenantId: string; userId: string; query: DiscoveryQuery; source: DiscoverySource; canViewLeads: boolean; signal?: AbortSignal }): Promise<DiscoveryResult[]> {
    const { tenantId, userId, source, canViewLeads } = input;
    if (!canViewLeads) throw new Error('Lead view permission required for discovery.');
    if (!discoveryTenantEnabled(tenantId, this.enabledTenants())
      || !this.enabledSources().split(',').map(x => x.trim()).includes(source.id)) throw new Error('Discovery source is disabled.');
    if (!/^[a-z0-9_-]{1,50}$/i.test(source.id)) throw new Error('Invalid discovery source.');
    const query = validateDiscoveryQuery(input.query);
    if (input.signal?.aborted) throw new Error('Discovery cancelled.');
    const token = randomUUID();
    const traceId = randomUUID();
    const permit = await this.permits.reserve(tenantId, userId, source.id, token, Date.now());
    if (permit === 'quota') throw new Error('Discovery rate limit reached. Try again later.');
    if (permit === 'busy') throw new Error('Discovery source is busy. Try again shortly.');
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    let cancelled = false;
    let rejectCancellation: ((reason?: Error) => void) | undefined;
    const onAbort = () => { cancelled = true; controller.abort(); rejectCancellation?.(new Error('Discovery cancelled.')); };
    input.signal?.addEventListener('abort', onAbort, { once: true });
    logger.info('[Discovery] Search started', { traceId, tenantId, userId, source: source.id, limit: query.limit });
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error('Discovery source timed out.')); }, 10000);
      });
      const cancellation = new Promise<never>((_resolve, reject) => {
        rejectCancellation = reject;
        if (input.signal?.aborted) onAbort();
      });
      const records = await Promise.race([source.search(query, controller.signal), timeout, cancellation]);
      if (!Array.isArray(records)) throw new Error('Discovery source returned invalid results.');
      const results = prepareDiscoveryResults(query, records.slice(0, 100));
      logger.info('[Discovery] Search completed', { traceId, tenantId, source: source.id, count: results.length });
      return results;
    } catch (error) {
      logger.warn('[Discovery] Search failed', { traceId, tenantId, source: source.id, error: String(error) });
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      input.signal?.removeEventListener('abort', onAbort);
      // On timeout, hold the lease until its 15s expiry in case a connector ignores abort.
      if (!timedOut && !cancelled) await this.permits.release(tenantId, source.id, token);
    }
  }
}

export function discoveryTenantEnabled(tenantId: string, configured: string): boolean {
  const allowed = configured.split(',').map(value => value.trim());
  return Boolean(tenantId) && (allowed.includes('*') || allowed.includes(tenantId));
}

export const discoveryPolicy = new DiscoveryPolicy();
