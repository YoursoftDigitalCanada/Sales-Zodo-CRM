import { BbbDiscoverySource, parseBbbSearchPage } from '../../src/modules/copilot/discovery-bbb.source';

const row = (id: string, extra = {}) => ({ id, businessName: `Roofing ${id}`, reportUrl: `/ca/on/toronto/profile/roofing/${id}`, city: 'Toronto', phone: ['416-555-0100'], ...extra });
const html = (rows: unknown) => `<html><script>window.__PRELOADED_STATE__ = ${JSON.stringify({ searchResult: { results: rows } })};</script></html>`;
const query = { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' as const };

it('extracts only bounded public BBB fields and never infers website absence', async () => {
  const rows = Array.from({ length: 15 }, (_, i) => row(String(i)));
  const data = parseBbbSearchPage(html(rows), 10);
  expect(data).toHaveLength(10);
  expect(data[0]).toEqual({ source: 'bbb', sourceId: '0', sourceUrl: 'https://www.bbb.org/ca/on/toronto/profile/roofing/0', extractionVersion: 'bbb-preloaded-v1', name: 'Roofing 0', city: 'Toronto', phone: '416-555-0100' });
  expect(data[0].websiteChecked).toBeUndefined();
  expect(data[0].website).toBeUndefined();
});

it('keeps only the requested city before applying the ten-result cap', () => {
  const rows = [row('outside', { city: 'Langley' }), ...Array.from({ length: 11 }, (_, i) => row(String(i), { city: 'Surrey' }))];
  const data = parseBbbSearchPage(html(rows), 10, 'Surrey');
  expect(data).toHaveLength(10);
  expect(data.every(result => result.city === 'Surrey')).toBe(true);
  expect(data.some(result => result.sourceId === 'outside')).toBe(false);
});

it.each([0, 11])('rejects an invalid limit %s', limit => {
  expect(() => parseBbbSearchPage(html([row('1')]), limit)).toThrow('limit');
});

it('rejects changed, malformed, and challenge pages', () => {
  expect(() => parseBbbSearchPage('<html>changed</html>', 10)).toThrow('layout changed');
  expect(() => parseBbbSearchPage('<script>window.__PRELOADED_STATE__ = {bad};</script>', 10)).toThrow('malformed');
  expect(() => parseBbbSearchPage('<html>Verify you are human</html>', 10)).toThrow('blocked');
  expect(() => parseBbbSearchPage(html({}), 10)).toThrow('layout changed');
});

it('skips malformed rows and off-site links', () => {
  const data = parseBbbSearchPage(html([null, row('1', { reportUrl: 'https://evil.test/x' }), row('2', { phone: [] })]), 10);
  expect(data.map(x => x.sourceId)).toEqual(['2']);
  expect(data[0].phone).toBeUndefined();
});

it('encodes query and surfaces blocked, failed, and redirected source states', async () => {
  const get = jest.fn().mockResolvedValue({ status: 200, data: html([row('1')]), url: 'https://www.bbb.org/search' });
  const source = new BbbDiscoverySource(get);
  const result = await source.search({ ...query, industry: 'roofing & siding' }, new AbortController().signal);
  expect(result).toHaveLength(1);
  expect(new URL(get.mock.calls[0][0]).searchParams.get('find_text')).toBe('roofing & siding');
  for (const status of [403, 429, 500]) {
    get.mockResolvedValueOnce({ status, data: '', url: 'https://www.bbb.org/search' });
    await expect(source.search(query, new AbortController().signal)).rejects.toThrow();
  }
  get.mockResolvedValueOnce({ status: 200, data: html([]), url: 'https://evil.test/' });
  await expect(source.search(query, new AbortController().signal)).rejects.toThrow('redirected');
});

it('does not make a request after cancellation', async () => {
  const get = jest.fn(); const signal = new AbortController(); signal.abort();
  await expect(new BbbDiscoverySource(get).search(query, signal.signal)).rejects.toThrow('cancelled');
  expect(get).not.toHaveBeenCalled();
});

it('returns a genuine empty page as zero results and keeps missing website unknown', () => {
  expect(parseBbbSearchPage(html([]), 10)).toEqual([]);
  const rows = parseBbbSearchPage(html([row('1', { city: 'Montréal', phone: [] })]), 10);
  expect(rows[0].city).toBe('Montréal');
  expect(rows[0].websiteChecked).toBeUndefined();
});

it('surfaces a source timeout rather than an empty result', async () => {
  const get = jest.fn().mockRejectedValue(new Error('timeout'));
  await expect(new BbbDiscoverySource(get).search(query, new AbortController().signal)).rejects.toThrow('timeout');
});
