import { discoveryQuery, searchApolloPeople, signDiscovery, verifyDiscovery } from '../../src/modules/prospecting/apollo-source';

test('discovery query is bounded and requires a region', () => {
  expect(discoveryQuery({ region: 'Ontario', titles: ['Owner'], page: 2 })).toEqual({ region: 'Ontario', titles: ['Owner'], industries: [], page: 2 });
  expect(() => discoveryQuery({ region: '', page: 1 })).toThrow();
  expect(() => discoveryQuery({ region: 'Ontario', page: 6 })).toThrow();
});

test('preview token binds actor, campaign, query and results', () => {
  const query = discoveryQuery({ region: 'Ontario', titles: ['Owner'] });
  const results = [{ id: 'person123', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', title: 'Owner', region: 'Ontario', industry: '', website: '' }];
  const token = signDiscovery('tenant-a', 'actor-a', 'campaign-a', query, results);
  expect(() => verifyDiscovery(token, 'tenant-a', 'actor-a', 'campaign-a', query, results)).not.toThrow();
  expect(() => verifyDiscovery(token, 'tenant-b', 'actor-a', 'campaign-a', query, results)).toThrow();
  expect(() => verifyDiscovery(token, 'tenant-a', 'actor-a', 'campaign-a', query, [{ ...results[0], company: 'Other' }])).toThrow();
});

test('People Search uses only the free search endpoint and does not invent contact fields', async () => {
  const fetcher = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ people: [{ id: 'person123', first_name: 'Ada', last_name: 'Lovelace', title: 'Owner', organization: { name: 'Acme', industry: 'software' }, email: 'hidden@example.com' }] }) });
  const people = await searchApolloPeople('test-key', discoveryQuery({ region: 'Ontario', titles: ['Owner'] }), fetcher as unknown as typeof fetch);
  expect(fetcher.mock.calls[0][0]).toContain('/mixed_people/api_search?');
  expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { 'x-api-key': 'test-key' } });
  expect(people).toEqual([{ id: 'person123', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', title: 'Owner', region: 'Ontario', industry: 'software', website: '' }]);
});
