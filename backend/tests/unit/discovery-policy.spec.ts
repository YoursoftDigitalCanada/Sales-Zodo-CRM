jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn() } }));
import { DiscoveryPolicy, DiscoveryPermitStore, discoveryTenantEnabled } from '../../src/modules/copilot/discovery-policy';
import { DiscoverySource } from '../../src/modules/copilot/discovery-candidates';

const query = { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' as const };
const input = (source: DiscoverySource) => ({ tenantId: 'tenant-a', userId: 'user-a', source, query, canViewLeads: true });
function setup(outcome: 'ok' | 'quota' | 'busy' = 'ok') {
  const permits: DiscoveryPermitStore = { reserve: jest.fn().mockResolvedValue(outcome), release: jest.fn().mockResolvedValue(undefined) };
  return { permits, policy: new DiscoveryPolicy(permits, () => 'tenant-a', () => 'maps') };
}
const result = (id: number) => ({ source: 'maps', sourceId: `${id}`, sourceUrl: `https://example.org/${id}`, name: `Roofer ${id}`, city: 'Toronto' });

describe('discovery policy', () => {
  it('allows every tenant with the explicit wildcard and keeps the empty flag disabled', () => {
    expect(discoveryTenantEnabled('existing-tenant', '*')).toBe(true);
    expect(discoveryTenantEnabled('future-tenant', '*')).toBe(true);
    expect(discoveryTenantEnabled('future-tenant', 'existing-tenant')).toBe(false);
    expect(discoveryTenantEnabled('future-tenant', '')).toBe(false);
    expect(discoveryTenantEnabled('', '*')).toBe(false);
  });

  it('searches for a newly created tenant when the wildcard is enabled', async () => {
    const permits: DiscoveryPermitStore = { reserve: jest.fn().mockResolvedValue('ok'), release: jest.fn().mockResolvedValue(undefined) };
    const source = { id: 'maps', search: jest.fn().mockResolvedValue([]) };
    const policy = new DiscoveryPolicy(permits, () => '*', () => 'maps');
    await expect(policy.search({ ...input(source), tenantId: 'future-tenant' })).resolves.toEqual([]);
    expect(source.search).toHaveBeenCalledTimes(1);
  });
  it('never calls a source when tenant/source flag is off or permission absent', async () => {
    const source = { id: 'maps', search: jest.fn() };
    const permits = { reserve: jest.fn(), release: jest.fn() } as unknown as DiscoveryPermitStore;
    const policy = new DiscoveryPolicy(permits, () => '', () => 'maps');
    await expect(policy.search(input(source))).rejects.toThrow('disabled');
    await expect(new DiscoveryPolicy(permits, () => 'tenant-a', () => '').search(input(source))).rejects.toThrow('disabled');
    await expect(new DiscoveryPolicy(permits, () => 'tenant-a', () => 'maps').search({ ...input(source), canViewLeads: false })).rejects.toThrow('permission');
    expect(source.search).not.toHaveBeenCalled();
    expect(permits.reserve).not.toHaveBeenCalled();
  });

  it('caps source output at ten and releases permit', async () => {
    const { policy, permits } = setup();
    const source = { id: 'maps', search: jest.fn().mockResolvedValue(Array.from({ length: 30 }, (_, i) => result(i))) };
    const data = await policy.search(input(source));
    expect(data).toHaveLength(10);
    expect(source.search).toHaveBeenCalledTimes(1);
    expect(permits.release).toHaveBeenCalledTimes(1);
  });

  it.each(['quota', 'busy'] as const)('rejects %s before a source call', async outcome => {
    const { policy } = setup(outcome);
    const source = { id: 'maps', search: jest.fn() };
    await expect(policy.search(input(source))).rejects.toThrow();
    expect(source.search).not.toHaveBeenCalled();
  });

  it('rejects malformed results and releases permit', async () => {
    const { policy, permits } = setup();
    const source = { id: 'maps', search: jest.fn().mockResolvedValue({ bad: true }) };
    await expect(policy.search(input(source))).rejects.toThrow('invalid results');
    expect(permits.release).toHaveBeenCalledTimes(1);
  });

  it('aborts a timed-out source and holds its lease', async () => {
    jest.useFakeTimers();
    try {
      const { policy, permits } = setup();
      let signal: AbortSignal | undefined;
      const source = { id: 'maps', search: jest.fn().mockImplementation((_query, passedSignal) => {
        signal = passedSignal;
        return new Promise(() => undefined);
      }) };
      const pending = policy.search(input(source));
      await Promise.resolve(); await Promise.resolve();
      jest.advanceTimersByTime(10000);
      await expect(pending).rejects.toThrow('timed out');
      expect(signal?.aborted).toBe(true);
      expect(permits.release).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });

  it('cancels before calling a source and cancels an active source', async () => {
    const { policy, permits } = setup();
    const source = { id: 'maps', search: jest.fn().mockImplementation(() => new Promise(() => undefined)) };
    const early = new AbortController(); early.abort();
    await expect(policy.search({ ...input(source), signal: early.signal })).rejects.toThrow('cancelled');
    expect(source.search).not.toHaveBeenCalled();
    const active = new AbortController();
    const pending = policy.search({ ...input(source), signal: active.signal });
    await Promise.resolve(); await Promise.resolve();
    active.abort();
    await expect(pending).rejects.toThrow('cancelled');
    expect(permits.release).not.toHaveBeenCalled();
  });
});
