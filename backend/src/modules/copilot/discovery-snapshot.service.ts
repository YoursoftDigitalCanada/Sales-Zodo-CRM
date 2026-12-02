import { randomUUID } from 'crypto';
import { getRedisClient } from '../../config/redis';
import { DiscoveryResult, DiscoveryQuery } from './discovery-candidates';
const TTL_SECONDS = 900;
const key = (tenant: string, employee: string, id: string) => `copilot:discovery:v1:${tenant}:${employee}:${id}`;
export interface DiscoverySnapshot { id: string; tenantId: string; employeeId: string; createdAt: string; expiresAt: string; results: DiscoveryResult[]; query?: DiscoveryQuery; }
export class DiscoverySnapshotService {
  async save(tenantId: string, employeeId: string, results: DiscoveryResult[], query?: DiscoveryQuery): Promise<DiscoverySnapshot> {
    if (!tenantId || !employeeId || results.length > 10 || results.some(r => !r.sourceId || !r.sourceUrl)) throw new Error('Invalid discovery snapshot.');
    const redis = getRedisClient();
    if (!redis) throw new Error('Discovery snapshot storage is unavailable.');
    const now = Date.now();
    const snapshot: DiscoverySnapshot = { id: randomUUID(), tenantId, employeeId, createdAt: new Date(now).toISOString(), query, expiresAt: new Date(now + TTL_SECONDS * 1000).toISOString(), results: results.map(({ source, sourceId, sourceUrl, extractionVersion, name, city, phone, website, websiteChecked, websiteStatus, duplicate }) => ({ source, sourceId, sourceUrl, extractionVersion, name, city, phone, website, websiteChecked, websiteStatus, duplicate })) };
    await redis.setex(key(tenantId, employeeId, snapshot.id), TTL_SECONDS, JSON.stringify(snapshot));
    return snapshot;
  }
  async load(tenantId: string, employeeId: string, id: string): Promise<DiscoverySnapshot | null> {
    if (!tenantId || !employeeId || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    const redis = getRedisClient();
    if (!redis) throw new Error('Discovery snapshot storage is unavailable.');
    const raw = await redis.get(key(tenantId, employeeId, id));
    if (!raw) return null;
    const snapshot = JSON.parse(raw) as DiscoverySnapshot;
    if (snapshot.id !== id || snapshot.tenantId !== tenantId || snapshot.employeeId !== employeeId || Date.parse(snapshot.expiresAt) <= Date.now() || !Array.isArray(snapshot.results) || snapshot.results.length > 10) return null;
    return snapshot;
  }
}
export const discoverySnapshotService = new DiscoverySnapshotService();
