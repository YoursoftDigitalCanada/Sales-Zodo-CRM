import axios from 'axios';
import { DiscoveryCandidate, DiscoveryQuery, DiscoverySource, validateDiscoveryQuery } from './discovery-candidates';

const SEARCH_URL = 'https://www.bbb.org/search';
const MAX_HTML_BYTES = 2_000_000;

type HttpGet = (url: string, signal: AbortSignal) => Promise<{ status: number; data: string; url: string }>;

const defaultGet: HttpGet = async (url, signal) => {
  const response = await axios.get<string>(url, {
    signal, responseType: 'text', timeout: 8000, maxContentLength: MAX_HTML_BYTES,
    maxRedirects: 3, validateStatus: () => true,
    headers: { 'User-Agent': 'ZodoDiscovery/1.0 (+https://zodo.ca)', Accept: 'text/html' },
  });
  return { status: response.status, data: response.data, url: response.request?.res?.responseUrl || url };
};

interface BbbRow {
  id?: unknown; businessName?: unknown; city?: unknown; state?: unknown;
  reportUrl?: unknown; phone?: unknown;
}

/** Public search-page fields only. Missing website information remains unknown. */
export function parseBbbSearchPage(html: string, limit: number, location?: string): DiscoveryCandidate[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new Error('Discovery limit must be between 1 and 10.');
  if (typeof html !== 'string' || html.length > MAX_HTML_BYTES) throw new Error('BBB search page is invalid or oversized.');
  const marker = 'window.__PRELOADED_STATE__ = ';
  const start = html.indexOf(marker);
  if (start < 0 && /verify you are human|access denied|<title[^>]*>[^<]*captcha/i.test(html)) throw new Error('BBB blocked the search request.');
  if (start < 0) throw new Error('BBB search layout changed.');
  const end = html.indexOf(';</script>', start + marker.length);
  if (end < 0) throw new Error('BBB search layout changed.');
  let state: any;
  try { state = JSON.parse(html.slice(start + marker.length, end)); }
  catch { throw new Error('BBB search data is malformed.'); }
  const rows: unknown = state?.searchResult?.results;
  if (!Array.isArray(rows)) throw new Error('BBB search layout changed.');
  const results: DiscoveryCandidate[] = [];
  const seen = new Set<string>();
  const requestedCity = location?.split(',')[0].trim().toLowerCase();
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as BbbRow;
    if (requestedCity && (typeof row.city !== 'string' || row.city.trim().toLowerCase() !== requestedCity)) continue;
    if (typeof row.id !== 'string' || typeof row.businessName !== 'string'
      || typeof row.reportUrl !== 'string' || !/^\/(?:ca|us)\//.test(row.reportUrl)) continue;
    const url = new URL(row.reportUrl, 'https://www.bbb.org');
    if (url.hostname !== 'www.bbb.org') continue;
    const identity = `${row.businessName.toLowerCase().trim()}:${typeof row.city === 'string' ? row.city.toLowerCase().trim() : ''}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    results.push({ source: 'bbb', sourceId: row.id, sourceUrl: url.toString(), extractionVersion: 'bbb-preloaded-v1', name: row.businessName,
      city: typeof row.city === 'string' ? row.city : undefined,
      phone: Array.isArray(row.phone) && typeof row.phone[0] === 'string' ? row.phone[0] : undefined });
    if (results.length >= limit) break;
  }
  return results;
}

export class BbbDiscoverySource implements DiscoverySource {
  readonly id = 'bbb';
  constructor(private readonly get: HttpGet = defaultGet) {}

  async search(query: DiscoveryQuery, signal: AbortSignal): Promise<DiscoveryCandidate[]> {
    const valid = validateDiscoveryQuery(query);
    if (signal.aborted) throw new Error('Discovery cancelled.');
    const url = new URL(SEARCH_URL);
    url.searchParams.set('find_country', 'CAN');
    url.searchParams.set('find_text', valid.industry);
    url.searchParams.set('find_loc', valid.location);
    const response = await this.get(url.toString(), signal);
    if (response.status === 403 || response.status === 429) throw new Error(`BBB blocked or rate-limited the request (${response.status}).`);
    if (response.status < 200 || response.status >= 300) throw new Error(`BBB search failed (${response.status}).`);
    if (new URL(response.url).hostname !== 'www.bbb.org') throw new Error('BBB redirected outside its site.');
    return parseBbbSearchPage(response.data, valid.limit, valid.location);
  }
}
