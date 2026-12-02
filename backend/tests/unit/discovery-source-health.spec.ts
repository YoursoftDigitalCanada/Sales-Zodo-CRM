import { checkDiscoverySourceHealth } from '../../src/modules/copilot/discovery-source-health';

const source = { id: 'bbb', search: jest.fn() };
const base = { tenantId: 'tenant-a', userId: 'user-a', canViewLeads: true, source, industry: 'roofing', location: 'Toronto' };

it('probes through policy with one result and retains tenant permission checks', async () => {
  const search = jest.fn().mockResolvedValue([{ sourceId: '1' }]);
  const status = await checkDiscoverySourceHealth({ ...base, policy: { search } as any });
  expect(status).toEqual({ status: 'healthy', count: 1 });
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-a', userId: 'user-a', canViewLeads: true,
    source, query: { industry: 'roofing', location: 'Toronto', limit: 1, website: 'any' } }));
  expect(source.search).not.toHaveBeenCalled();
});

it('reports empty and blocked states without fabricating records', async () => {
  const search = jest.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('BBB blocked or rate-limited the request (403).'));
  expect(await checkDiscoverySourceHealth({ ...base, policy: { search } as any })).toEqual({ status: 'empty', count: 0 });
  expect(await checkDiscoverySourceHealth({ ...base, policy: { search } as any })).toEqual({ status: 'blocked', count: 0 });
});

it.each([
  ['Discovery source is disabled.', 'disabled'],
  ['Lead view permission required for discovery.', 'disabled'],
  ['BBB search layout changed.', 'layout_changed'],
  ['Discovery source timed out.', 'timed_out'],
  ['Google Maps browser worker is not configured.', 'unavailable'],
] as const)('classifies %s', async (message, expected) => {
  const policy = { search: jest.fn().mockRejectedValue(new Error(message)) } as any;
  expect(await checkDiscoverySourceHealth({ ...base, policy })).toEqual({ status: expected, count: 0 });
});
