import { extractGoogleMapsListings, GoogleMapsDiscoverySource, resolveGoogleMapsExecutablePath } from '../../src/modules/copilot/discovery-google-maps.source';
import { chromium } from 'playwright-core';

const query = { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' as const };
const href = 'https://www.google.com/maps/place/Alpine+Roofing/data=!4m7!3m6!1s0xabc:0xdef!8m2!3d43.6!4d-79.3';

function pageFixture(rows: Array<{ name: string; href: string; card?: string; website?: string }>) {
  const links = {
    count: jest.fn().mockResolvedValue(rows.length),
    nth: (i: number) => ({ innerText: async () => rows[i].name, getAttribute: async () => rows[i].href,
      locator: () => ({ innerText: async () => rows[i].card || '', locator: () => ({ first: () => ({ getAttribute: async () => rows[i].website || null }) }) }) }),
    first: () => ({ waitFor: jest.fn().mockResolvedValue(undefined) }),
  };
  const feed = { first: () => ({ evaluate: jest.fn().mockResolvedValue(undefined) }) };
  return { locator: jest.fn((selector: string) => selector.includes('a[href') ? links : feed),
    goto: jest.fn().mockResolvedValue(undefined), url: () => 'https://www.google.com/maps/search/roofing',
    waitForTimeout: jest.fn().mockResolvedValue(undefined) } as any;
}

it('extracts visible listings with stable IDs, bounded output, and listed website links', async () => {
  const page = pageFixture(Array.from({ length: 12 }, (_, i) => ({ name: `Roofing ${i}`, href: href.replace('Alpine+Roofing', `Roofing+${i}`).replace('0xabc', `0x${i}`), card: 'Toronto, ON · (416) 555-0100', website: 'https://example.ca/' })));
  const rows = await extractGoogleMapsListings(page, query);
  expect(rows).toHaveLength(10);
  expect(rows[0].sourceId).toBe('0x0:0xdef');
  expect(rows[0].extractionVersion).toBe('maps-visible-card-v1');
  expect(rows[0].phone).toBe('(416) 555-0100');
  expect(rows[0].website).toBe('https://example.ca/');
  expect(rows[0].websiteChecked).toBeUndefined();
  expect((await extractGoogleMapsListings(pageFixture([{ name: 'No site', href, card: 'Toronto, ON' }]), query))[0].website).toBeUndefined();
});

it('skips duplicate and off-site links', async () => {
  const page = pageFixture([{ name: 'Alpine', href, card: 'Toronto, ON' }, { name: 'Alpine', href, card: 'Toronto, ON' }, { name: 'Fake', href: 'https://evil.test/maps/place/x', card: 'Toronto, ON' }]);
  expect((await extractGoogleMapsListings(page, query)).map(x => x.name)).toEqual(['Alpine']);
});

it('only returns listings whose visible card text verifies the requested locality', async () => {
  const local = await extractGoogleMapsListings(pageFixture([
    { name: 'Toronto Roofing', href, card: 'Roofing company · 416-555-0199 · Toronto, ON' },
  ]), query);
  const nearby = await extractGoogleMapsListings(pageFixture([
    { name: 'Mississauga Roofing', href, card: 'Roofing company · 905-555-0199 · Mississauga, ON' },
  ]), query);
  expect(local.map(result => ({ name: result.name, city: result.city }))).toEqual([{ name: 'Toronto Roofing', city: 'Toronto' }]);
  expect(nearby).toEqual([]);
});

it('closes the browser on success and rejects absent browser configuration', async () => {
  const page = pageFixture([{ name: 'Alpine', href, card: 'Toronto, ON' }]);
  const close = jest.fn().mockResolvedValue(undefined);
  const source = new GoogleMapsDiscoverySource({ open: jest.fn().mockResolvedValue({ page, close }) });
  expect(await source.search({ ...query, limit: 1 }, new AbortController().signal)).toHaveLength(1);
  expect(close).toHaveBeenCalledTimes(1);
  const previous = process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  delete process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  try { await expect(new GoogleMapsDiscoverySource().search(query, new AbortController().signal)).rejects.toThrow('not configured'); }
  finally { if (previous) process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH = previous; }
});

it('uses Playwright bundled Chromium by default and honors an explicit executable override', () => {
  const previous = process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  delete process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  try {
    expect(resolveGoogleMapsExecutablePath()).toBe(chromium.executablePath());
    process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH = '/opt/chromium/custom-browser';
    expect(resolveGoogleMapsExecutablePath()).toBe('/opt/chromium/custom-browser');
  } finally {
    if (previous) process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH = previous;
    else delete process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  }
});

it('rejects unexpected navigation, changed layout, and cancellation', async () => {
  const page = pageFixture([]); const close = jest.fn().mockResolvedValue(undefined);
  page.locator = jest.fn((selector: string) => selector === 'body'
    ? { innerText: jest.fn().mockResolvedValue('Search unavailable') }
    : { first: () => ({ waitFor: jest.fn().mockRejectedValue(new Error('timeout')) }) });
  page.url = () => 'https://www.google.com/maps/search/roofing';
  const source = new GoogleMapsDiscoverySource({ open: jest.fn().mockResolvedValue({ page, close }) });
  await expect(source.search(query, new AbortController().signal)).rejects.toThrow('layout changed');
  expect(close).toHaveBeenCalled();
  const cancelled = new AbortController(); cancelled.abort();
  await expect(source.search(query, cancelled.signal)).rejects.toThrow('cancelled');
});

it('returns a genuine no-results page as empty and leaves missing websites unknown', async () => {
  const page = pageFixture([]);
  page.locator = jest.fn((selector: string) => selector === 'body'
    ? { innerText: jest.fn().mockResolvedValue('No results found') }
    : { first: () => ({ waitFor: jest.fn().mockRejectedValue(new Error('timeout')) }) });
  const source = new GoogleMapsDiscoverySource({ open: jest.fn().mockResolvedValue({ page, close: jest.fn().mockResolvedValue(undefined) }) });
  expect(await source.search(query, new AbortController().signal)).toEqual([]);
  expect((await extractGoogleMapsListings(pageFixture([{ name: 'No website', href, card: 'Toronto, ON' }]), query))[0].websiteChecked).toBeUndefined();
});

it('surfaces browser navigation timeouts and closes the worker', async () => {
  const page = pageFixture([]);
  page.goto.mockRejectedValue(new Error('navigation timeout'));
  const close = jest.fn().mockResolvedValue(undefined);
  const source = new GoogleMapsDiscoverySource({ open: jest.fn().mockResolvedValue({ page, close }) });
  await expect(source.search(query, new AbortController().signal)).rejects.toThrow('navigation timeout');
  expect(close).toHaveBeenCalled();
});
