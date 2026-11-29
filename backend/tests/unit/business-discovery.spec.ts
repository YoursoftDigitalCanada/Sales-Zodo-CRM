import { discoveryInput, normalizeBusinessResults, overpassQuery, searchBusinesses } from '../../src/modules/prospecting/business-discovery.service';

const input = discoveryInput.parse({ industry: 'roofer', city: 'Toronto', region: 'Ontario', limit: 10 });
const row = (type: string, id: number, name = 'Acme Roofing', website = 'https://www.acme.ca/path') => ({ type, id, tags: { name, website, phone: '+1 (416) 555-1212' } });

test('valid search builds bounded source query and normalized results', async () => {
  const fetcher = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ elements: [row('node', 42)] }) });
  const result = await searchBusinesses(input, fetcher as any);
  expect(overpassQuery(input)).toContain('craft"="roofer');
  expect(result).toMatchObject([{ businessName: 'Acme Roofing', website: 'acme.ca', phone: '14165551212', sourceRecordId: 'node/42', sourceUrl: 'https://www.openstreetmap.org/node/42', likelyDuplicate: false }]);
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('overpass-api.de'), expect.objectContaining({ method: 'POST', signal: expect.anything() }));
});
test('unsupported industry and excessive limit are rejected', () => {
  expect(discoveryInput.safeParse({ ...input, industry: 'insurance' }).success).toBe(false);
  expect(discoveryInput.safeParse({ ...input, limit: 26 }).success).toBe(false);
});
test('empty response stays empty and absent contact values stay null', () => {
  expect(normalizeBusinessResults({ elements: [] }, input)).toEqual([]);
  expect(normalizeBusinessResults({ elements: [{ type: 'way', id: 5, tags: { name: 'A Roof' } }] }, input)).toMatchObject([{ website: null, phone: null }]);
});
test('same source record collapses; same domain in same city is flagged, not merged', () => {
  const result = normalizeBusinessResults({ elements: [row('node', 1), row('node', 1), row('way', 2, 'Acme Branch')] }, input);
  expect(result).toHaveLength(2);
  expect(result[1].likelyDuplicate).toBe(true);
});
test('same domain in another city remains a distinct location', () => {
  const other = { ...row('node', 3), tags: { ...row('node', 3).tags, 'addr:city': 'Ottawa' } };
  expect(normalizeBusinessResults({ elements: [row('node', 1), other] }, input)[1].likelyDuplicate).toBe(false);
});
test('malformed payload fails explicitly', () => {
  expect(() => normalizeBusinessResults({ bad: true }, input)).toThrow('invalid data');
  expect(() => normalizeBusinessResults({ elements: Array(101).fill({}) }, input)).toThrow('too many');
});
test.each([429, 503])('provider status %i is a retryable error', async status => {
  await expect(searchBusinesses(input, jest.fn().mockResolvedValue({ ok: false, status }) as any)).rejects.toMatchObject({ retryable: true });
});
test('provider timeout is reported', async () => {
  const fetcher = jest.fn().mockImplementation((_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))));
  jest.useFakeTimers();
  try {
    const request = searchBusinesses(input, fetcher as any);
    jest.advanceTimersByTime(18000);
    await expect(request).rejects.toThrow('timed out');
  } finally { jest.useRealTimers(); }
});
