import { parseDiscoveryRequest, prepareDiscoveryResults, validateDiscoveryQuery } from '../../src/modules/copilot/discovery-candidates';

const query = { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' as const };
const business = (id: string, overrides = {}) => ({
  source: 'directory', sourceId: id, sourceUrl: `https://example.org/${id}`,
  name: `Roofing ${id}`, city: 'Toronto', ...overrides,
});

describe('discovery candidates', () => {
  it('parses a bounded website-filtered chat search', () => {
    expect(parseDiscoveryRequest('Find 10 roofing companies in Toronto without a website')).toEqual(queryWith('roofing', 'not_listed'));
    expect(parseDiscoveryRequest('Show my overdue tasks')).toBeNull();
    expect(() => parseDiscoveryRequest('Find 11 roofing companies in Toronto')).toThrow();
  });
  it('requires bounded searches and valid filters', () => {
    expect(() => validateDiscoveryQuery({ ...query, limit: 11 })).toThrow();
    expect(() => validateDiscoveryQuery({ ...query, limit: 0 })).toThrow();
    expect(() => validateDiscoveryQuery({ ...query, industry: ' ' })).toThrow();
    expect(() => validateDiscoveryQuery({ ...query, website: 'missing' as any })).toThrow();
  });

  it('filters businesses without a listed website and caps output at ten', () => {
    const candidates = Array.from({ length: 20 }, (_, i) => business(`${i}`, i % 2 ? { website: `site${i}.ca` } : {}));
    const results = prepareDiscoveryResults({ ...query, website: 'not_listed' }, candidates);
    expect(results).toHaveLength(10);
    expect(results.every(result => result.websiteStatus === 'not_listed')).toBe(true);
  });

  it('deduplicates source ID, domain, phone, and name plus city', () => {
    const candidates = [business('1', { website: 'https://www.one.ca', phone: '+1 416 555 0100' }),
      business('1'), business('2', { website: 'one.ca' }),
      business('3', { phone: '14165550100' }),
      business('4', { name: 'Roofing 1' }), business('5')];
    expect(prepareDiscoveryResults(query, candidates).map(result => result.sourceId)).toEqual(['1', '5']);
  });

  it('flags existing CRM matches and ignores malformed source rows', () => {
    const results = prepareDiscoveryResults(query, [business('1'), business('2'), business('3', { name: '' })],
      [business('other', { name: 'Roofing 1' })]);
    expect(results).toHaveLength(2);
    expect(results[0].duplicate).toBe(true);
    expect(results[1].duplicate).toBe(false);
  });
});

function queryWith(industry: string, website: 'not_listed') {
  return { industry, location: 'Toronto', limit: 10, website };
}
