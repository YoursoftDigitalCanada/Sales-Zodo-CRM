/** Source-neutral discovery contract. Connectors must supply data they may lawfully return. */
export interface DiscoveryCandidate {
  source: string;
  sourceId: string;
  sourceUrl: string;
  extractionVersion?: string;
  name: string;
  city?: string;
  phone?: string;
  website?: string;
  /** True only when a detail source was checked successfully. */
  websiteChecked?: boolean;
}

export interface DiscoveryQuery {
  industry: string;
  location: string;
  limit: number;
  website: 'any' | 'listed' | 'not_listed' | 'unknown';
}

export interface DiscoverySource {
  id: string;
  search(query: DiscoveryQuery, signal: AbortSignal): Promise<DiscoveryCandidate[]>;
}

export interface DiscoveryResult extends DiscoveryCandidate {
  websiteStatus: 'listed' | 'not_listed' | 'unknown';
  duplicate: boolean;
}
export type DiscoveryIntent = { kind: 'none' } | { kind: 'clarify'; field: 'industry' | 'location'; question: string } | { kind: 'query'; query: DiscoveryQuery };

const domain = (website?: string): string => {
  if (!website) return '';
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`)
      .hostname.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
};

const normalized = (value?: string): string => (value || '').toLowerCase()
  .normalize('NFKD').replace(/[^a-z0-9]/g, '');
const cleanText = (value: unknown, max = 160): string => typeof value === 'string'
  ? value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
const validPublicUrl = (value: string): boolean => {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
};

export function validateDiscoveryQuery(query: DiscoveryQuery): DiscoveryQuery {
  const industry = typeof query?.industry === 'string' ? query.industry.trim() : '';
  const location = typeof query?.location === 'string' ? query.location.trim() : '';
  if (!industry || !location || industry.length > 100 || location.length > 100) {
    throw new Error('Industry and location are required (maximum 100 characters each).');
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 10) {
    throw new Error('Discovery limit must be between 1 and 10.');
  }
  if (!['any', 'listed', 'not_listed', 'unknown'].includes(query.website)) {
    throw new Error('Unsupported website filter.');
  }
  return { ...query, industry, location };
}

/** External business discovery is explicit; ordinary CRM lead search stays on its existing path. */
export function parseDiscoveryIntent(message: string): DiscoveryIntent {
  const intent = /\b(?:find|discover|search|dhoondo|dhundo|lao|bring|show|dikhao|batao|do)\b/i.test(message);
  const business = /\b(?:business(?:es)?|compan(?:y|ies)|shops?|contractors?|roofers?|restaurants?)\b/i.test(message);
  const external = /\b(?:google\s*maps?|bbb|external|new\s+businesses|prospects?)\b/i.test(message);
  if (!intent || (!business && !external) || (/\b(?:my|our|mere|existing|crm)\s+leads?\b/i.test(message) && !external)) return { kind: 'none' };
  const limitMatch = /\b(\d{1,3})\s+(?:(?:[a-z]+\s+){0,3})(?:business(?:es)?|compan(?:y|ies)|shops?|contractors?|roofers?)\b/i.exec(message);
  const limit = limitMatch ? Number(limitMatch[1]) : 10;
  if (limit < 1 || limit > 10) throw new Error('Discovery limit must be between 1 and 10.');
  const locationFirst = /^\s*([a-z][a-z\s'-]{1,60}?)\s+(?:mein|me)\s+(?:\d{1,3}\s+)?([a-z][a-z\s'-]{1,60}?)\s+(?:business(?:es)?|compan(?:y|ies)|shops?|contractors?)\b/i.exec(message);
  if (locationFirst) return { kind: 'query', query: validateDiscoveryQuery({
    location: locationFirst[1].trim(), industry: locationFirst[2].trim(), limit,
    website: /\bwebsite\s+(?:nahi|nahin|not listed|missing)\b/i.test(message) ? 'not_listed' : 'any',
  }) };
  const locationMatch = /\b(?:in|near|around|mein|me)\s+([a-z][a-z\s'-]{1,70}?)(?=\s+(?:with|without|who|that|which|jinki|jinke|website|ka|ki|ke|dhoondo|dhundo|dikhao|batao|find|show)\b|[,.!?]|$)/i.exec(message);
  if (!locationMatch) return { kind: 'clarify', field: 'location', question: 'Which city or region should I search?' };
  const industry = message.slice(0, locationMatch.index)
    .replace(/\b(?:find|discover|search|dhoondo|dhundo|lao|bring|show|dikhao|batao|me|for|please|business(?:es)?|compan(?:y|ies)|shops?|contractors?|leads?|google|maps?|bbb|ka|ki|ke|detail|details)\b/gi, ' ')
    .replace(/\b\d{1,3}\b/g, ' ').trim().replace(/\s+/g, ' ');
  if (!industry) return { kind: 'clarify', field: 'industry', question: 'Which type of business should I find?' };
  const missingWebsite = /\b(?:without|no|don't have|do not have|missing)\s+(?:a\s+)?website\b|\bwebsite\s+(?:nahi|nahin|not listed|missing)\b/i.test(message);
  const listedWebsite = /\b(?:with|having)\s+(?:a\s+)?website\b/i.test(message);
  return { kind: 'query', query: validateDiscoveryQuery({ industry, location: locationMatch[1].trim(), limit,
    website: missingWebsite ? 'not_listed' : listedWebsite ? 'listed' : 'any' }) };
}
export function parseDiscoveryRequest(message: string): DiscoveryQuery | null {
  const intent = parseDiscoveryIntent(message);
  return intent.kind === 'query' ? intent.query : null;
}

/** Run after a source search. `not_listed` is intentionally not a claim that no website exists. */
export function prepareDiscoveryResults(
  query: DiscoveryQuery,
  candidates: DiscoveryCandidate[],
  existing: DiscoveryCandidate[] = [],
): DiscoveryResult[] {
  validateDiscoveryQuery(query);
  const seen = new Set<string>();
  const existingKeys = new Set(existing.flatMap(candidate => candidateKeys(candidate)));
  const results: DiscoveryResult[] = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || typeof candidate.name !== 'string'
      || typeof candidate.sourceId !== 'string' || typeof candidate.sourceUrl !== 'string'
      || typeof candidate.source !== 'string' || !candidate.name.trim() || !candidate.sourceId.trim()
      || !validPublicUrl(candidate.sourceUrl) || /[\u0000-\u001f]/.test(candidate.sourceUrl)) continue;
    const clean: DiscoveryCandidate = {
      source: cleanText(candidate.source, 80), sourceId: cleanText(candidate.sourceId, 160),
      sourceUrl: candidate.sourceUrl, extractionVersion: cleanText(candidate.extractionVersion, 40) || undefined, name: cleanText(candidate.name), city: cleanText(candidate.city),
      phone: cleanText(candidate.phone, 40), website: typeof candidate.website === 'string' && domain(candidate.website) ? candidate.website : undefined,
      websiteChecked: candidate.websiteChecked === true,
    };
    if (!clean.source || !clean.sourceId || !clean.name) continue;
    const keys = candidateKeys(clean);
    if (keys.some(key => seen.has(key))) continue;
    const websiteStatus = domain(clean.website) ? 'listed' : candidate.website ? 'unknown' : clean.websiteChecked ? 'not_listed' : 'unknown';
    if (query.website !== 'any' && query.website !== websiteStatus) continue;
    keys.forEach(key => seen.add(key));
    results.push({ ...clean, websiteStatus,
      duplicate: keys.some(key => existingKeys.has(key)) });
    if (results.length === query.limit) break;
  }
  return results;
}

function candidateKeys(candidate: DiscoveryCandidate): string[] {
  const keys = [`source:${candidate.source}:${candidate.sourceId}`];
  const host = domain(candidate.website);
  if (host) keys.push(`domain:${host}`);
  const phone = normalized(candidate.phone);
  if (phone) keys.push(`phone:${phone}`);
  const name = normalized(candidate.name);
  const city = normalized(candidate.city);
  if (name && city) keys.push(`namecity:${name}:${city}`);
  return keys;
}
