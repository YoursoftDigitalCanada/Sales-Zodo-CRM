import { z } from 'zod';

export const discoveryInput = z.object({
  industry: z.enum(['roofer', 'plumber', 'electrician', 'dentist', 'lawyer', 'restaurant']),
  city: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{M} .'-]+$/u),
  region: z.string().trim().min(2).max(80).regex(/^[\p{L}\p{M} .'-]+$/u),
  limit: z.number().int().min(1).max(25).default(25),
}).strict();
export type DiscoveryInput = z.infer<typeof discoveryInput>;
export type BusinessResult = {
  businessName: string; website: string | null; phone: string | null;
  city: string; region: string; source: 'OPENSTREETMAP'; sourceRecordId: string;
  sourceUrl: string; matchedIndustry: DiscoveryInput['industry'];
  likelyDuplicate: boolean;
};

const tags: Record<DiscoveryInput['industry'], [string, string][]> = {
  roofer: [['craft', 'roofer']], plumber: [['craft', 'plumber']],
  electrician: [['craft', 'electrician']], dentist: [['amenity', 'dentist']],
  lawyer: [['office', 'lawyer']], restaurant: [['amenity', 'restaurant']],
};

function website(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    return host.includes('.') && !/\s/.test(host) ? host : null;
  } catch { return null; }
}
function phone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}
function escapeOverpass(value: string): string { return value.replace(/[\\"]/g, '\\$&'); }
export function overpassQuery(input: DiscoveryInput): string {
  const area = `area["name"="${escapeOverpass(input.region)}"]["boundary"="administrative"]->.region;area(area.region)["name"="${escapeOverpass(input.city)}"]["boundary"="administrative"]->.searchArea;`;
  const selectors = tags[input.industry].map(([key, value]) => `nwr["${key}"="${value}"](area.searchArea);`).join('');
  return `[out:json][timeout:15];${area}(${selectors});out center ${Math.min(100, input.limit * 4)};`;
}
export class DiscoverySourceError extends Error {
  constructor(message: string, public readonly retryable: boolean) { super(message); }
}
export function configuredOverpassEndpoint(value = process.env.PROSPECTING_OVERPASS_URL): string {
  if (!value) throw new DiscoverySourceError('Configure a licensed Overpass endpoint before discovery', false);
  let url: URL;
  try { url = new URL(value); } catch { throw new DiscoverySourceError('Invalid Overpass endpoint configuration', false); }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/interpreter')) {
    throw new DiscoverySourceError('Invalid Overpass endpoint configuration', false);
  }
  if (['overpass-api.de', 'overpass.kumi.systems'].includes(url.hostname.toLowerCase())) {
    throw new DiscoverySourceError('Public Overpass instances cannot serve Zodo discovery; configure a licensed endpoint', false);
  }
  return url.toString();
}
export function normalizeBusinessResults(payload: unknown, input: DiscoveryInput): BusinessResult[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as any).elements)) throw new DiscoverySourceError('Discovery source returned invalid data', false);
  const elements = (payload as any).elements;
  if (elements.length > 100) throw new DiscoverySourceError('Discovery source returned too many records', false);
  const seenIds = new Set<string>();
  const seenDomains = new Set<string>();
  const results: BusinessResult[] = [];
  for (const item of elements) {
    if (!item || !['node', 'way', 'relation'].includes(item.type) || !Number.isSafeInteger(item.id) || item.id <= 0 || !item.tags || typeof item.tags !== 'object') continue;
    const name = String(item.tags.name || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!name) continue;
    const sourceRecordId = `${item.type}/${item.id}`;
    if (seenIds.has(sourceRecordId)) continue;
    seenIds.add(sourceRecordId);
    const domain = website(item.tags.website || item.tags['contact:website']);
    const location = `${String(item.tags['addr:city'] || input.city).toLowerCase()}|${String(item.tags['addr:state'] || input.region).toLowerCase()}`;
    const domainKey = domain ? `${domain}|${location}` : '';
    const likelyDuplicate = Boolean(domainKey && seenDomains.has(domainKey));
    if (domainKey) seenDomains.add(domainKey);
    results.push({ businessName: name, website: domain, phone: phone(item.tags.phone || item.tags['contact:phone']),
      city: String(item.tags['addr:city'] || input.city).trim().slice(0, 80), region: String(item.tags['addr:state'] || input.region).trim().slice(0, 80),
      source: 'OPENSTREETMAP', sourceRecordId, sourceUrl: `https://www.openstreetmap.org/${sourceRecordId}`,
      matchedIndustry: input.industry, likelyDuplicate });
    if (results.length >= input.limit) break;
  }
  return results;
}
export async function searchBusinesses(input: DiscoveryInput, fetcher: typeof fetch = fetch): Promise<BusinessResult[]> {
  const endpoint = configuredOverpassEndpoint();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const response = await fetcher(endpoint, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'ZodoCRM-Discovery/1.0 (https://zodo.ca/contact/)' },
      body: new URLSearchParams({ data: overpassQuery(input) }), signal: controller.signal,
    });
    if (!response.ok) throw new DiscoverySourceError(response.status === 406 ? 'Discovery endpoint rejected this app; check provider authorization' : response.status === 429 ? 'Discovery source is rate limited' : 'Discovery source is unavailable', response.status === 429 || response.status >= 500);
    return normalizeBusinessResults(await response.json(), input);
  } catch (error) {
    if (error instanceof DiscoverySourceError) throw error;
    throw new DiscoverySourceError(controller.signal.aborted ? 'Discovery source timed out' : 'Discovery source is unavailable', true);
  } finally { clearTimeout(timer); }
}
