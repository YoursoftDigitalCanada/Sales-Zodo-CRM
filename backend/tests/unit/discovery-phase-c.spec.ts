import { DiscoveryMatchingService, matchingLeadIds, LeadMatchRow } from '../../src/modules/copilot/discovery-matching.service';
import { DiscoverySnapshotService } from '../../src/modules/copilot/discovery-snapshot.service';
import { prepareDiscoveryResults, DiscoveryCandidate, DiscoveryQuery } from '../../src/modules/copilot/discovery-candidates';
import { prisma } from '../../src/config/database';
import { getRedisClient } from '../../src/config/redis';

jest.mock('../../src/config/database', () => ({ prisma: { lead: { findMany: jest.fn() } } }));
jest.mock('../../src/config/redis', () => ({ getRedisClient: jest.fn() }));
const query: DiscoveryQuery = { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' };
const candidate: DiscoveryCandidate = { source: 'bbb', sourceId: '42', sourceUrl: 'https://example.org/42', name: 'Acme Roofing', city: 'Toronto', website: 'https://www.acme.ca/about', websiteChecked: true };
const lead = (override: Partial<LeadMatchRow> = {}): LeadMatchRow => ({ id: 'lead-1', companyName: 'Acme Roofing', organization: null, firstName: '', lastName: '', city: 'Toronto', location: null, phone: null, mobileNo: null, website: 'acme.ca', ...override });
const access = { tenantId: 'tenant-a', require: jest.fn(), leadWhere: () => ({ assignedToId: 'employee-a' }) } as any;

describe('discovery Phase C', () => {
  it('normalizes domains, phones and name plus city without merging different cities', () => {
    expect(matchingLeadIds(candidate, [lead()])).toEqual(['lead-1']);
    expect(matchingLeadIds({ ...candidate, website: undefined }, [lead({ city: 'Ottawa', website: null })])).toEqual([]);
    expect(matchingLeadIds({ ...candidate, website: undefined, phone: '+1 (416) 555-0199' }, [lead({ city: 'Ottawa', website: null, phone: '4165550199' })])).toEqual(['lead-1']);
  });
  it('keeps absent website unknown without successful detail check and deduplicates cross-source domain', () => {
    const unknown = prepareDiscoveryResults(query, [{ ...candidate, website: undefined, websiteChecked: false }]);
    expect(unknown[0].websiteStatus).toBe('unknown');
    const rows = prepareDiscoveryResults(query, [candidate, { ...candidate, source: 'maps', sourceId: 'other', sourceUrl: 'https://example.org/other' }]);
    expect(rows).toHaveLength(1);
  });
  it('queries only tenant and visible leads, then detects a concurrent new match on recheck', async () => {
    const findMany = prisma.lead.findMany as jest.Mock;
    findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([lead()]);
    const service = new DiscoveryMatchingService();
    expect((await service.prepare(query, [candidate], access))[0].duplicate).toBe(false);
    expect((await service.prepare(query, [candidate], access))[0].duplicate).toBe(true);
    expect(findMany.mock.calls[0][0].where).toEqual({ AND: [{ tenantId: 'tenant-a' }, { assignedToId: 'employee-a' }] });
  });
  it('stores a 15 minute employee-scoped snapshot and rejects other employees and expiry', async () => {
    const cache = new Map<string, string>();
    (getRedisClient as jest.Mock).mockReturnValue({ setex: jest.fn(async (key: string, ttl: number, value: string) => { expect(ttl).toBe(900); cache.set(key, value); }), get: jest.fn(async (key: string) => cache.get(key) || null) });
    const service = new DiscoverySnapshotService();
    const result = { ...prepareDiscoveryResults(query, [candidate])[0], crmMatchIds: [], matchCheck: 'complete' as const };
    const saved = await service.save('tenant-a', 'employee-a', [result]);
    expect(await service.load('tenant-a', 'employee-a', saved.id)).toEqual(saved);
    expect(JSON.stringify(saved)).not.toContain('crmMatchIds');
    expect(await service.load('tenant-a', 'employee-b', saved.id)).toBeNull();
    cache.set(`copilot:discovery:v1:tenant-a:employee-a:${saved.id}`, JSON.stringify({ ...saved, expiresAt: new Date(0).toISOString() }));
    expect(await service.load('tenant-a', 'employee-a', saved.id)).toBeNull();
  });
});
