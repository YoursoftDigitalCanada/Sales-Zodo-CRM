/** Source-neutral discovery contract. Connectors must supply data they may lawfully return. */
export interface DiscoveryCandidate {
  source: string;
  sourceId: string;
  sourceUrl: string;
  name: string;
  city?: string;
  phone?: string;
  website?: string;
}

export interface DiscoveryQuery {
  industry: string;
  location: string;
  limit: number;
  website: 'any' | 'listed' | 'not_listed';
}

export interface DiscoverySource {
  id: string;
  search(query: DiscoveryQuery): Promise<DiscoveryCandidate[]>;
}

export interface DiscoveryResult extends DiscoveryCandidate {
  websiteStatus: 'listed' | 'not_listed';
  duplicate: boolean;
}

const domain = (website?: string): string => {
  if (!website) return '';
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`)
      .hostname.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
};

const normalized = (value?: string): string => (value || '').toLowerCase()
  .normalize('NFKD').replace(/[^a-z0-9]/g, '');

export function validateDiscoveryQuery(query: DiscoveryQuery): DiscoveryQuery {
  const industry = query.industry?.trim();
  const location = query.location?.trim();
  if (!industry || !location || industry.length > 100 || location.length > 100) {
    throw new Error('Industry and location are required (maximum 100 characters each).');
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 10) {
    throw new Error('Discovery limit must be between 1 and 10.');
  }
  if (!['any', 'listed', 'not_listed'].includes(query.website)) {
    throw new Error('Unsupported website filter.');
  }
  return { ...query, industry, location };
}

/** Conservative parser: ambiguity is returned for a clarifying chat question. */
export function parseDiscoveryRequest(message: string): DiscoveryQuery | null {
  const intent = /\b(?:find|discover|search|dhoondo|dhundo|lao|bring|show)\b/i.test(message);
  const business = /\b(?:businesses|companies|shops|contractors|leads|roofers|roofing)\b/i.test(message);
  if (!intent || !business) return null;
  const limitMatch = /\b(\d{1,3})\s+(?:(?:[a-z]+\s+){0,3})(?:businesses|companies|shops|contractors|leads|roofers)\b/i.exec(message);
  const limit = limitMatch ? Number(limitMatch[1]) : 10;
  const locationMatch = /\b(?:in|near|around)\s+([a-z][a-z\s'-]{1,70}?)(?=\s+(?:with|without|who|that|which|jinki|jinke|having)\b|[,.!?]|$)/i.exec(message);
  if (!locationMatch) return null;
  const industryPart = message.slice(0, locationMatch.index)
    .replace(/\b(?:find|discover|search|dhoondo|dhundo|lao|bring|show|me|for|please|businesses|companies|shops|contractors|leads|in|near|around)\b/gi, ' ')
    .replace(/\b\d{1,3}\b/g, ' ').trim().replace(/\s+/g, ' ');
  if (!industryPart) return null;
  const missingWebsite = /\b(?:without|no|don't have|do not have|missing)\s+(?:a\s+)?website\b|\bwebsite\s+(?:nahi|nahin|not listed|missing)\b/i.test(message);
  const listedWebsite = /\b(?:with|having)\s+(?:a\s+)?website\b/i.test(message);
  return validateDiscoveryQuery({ industry: industryPart, location: locationMatch[1].trim(), limit,
    website: missingWebsite ? 'not_listed' : listedWebsite ? 'listed' : 'any' });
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
    if (!candidate.name?.trim() || !candidate.sourceId?.trim() || !candidate.sourceUrl?.trim()) continue;
    const keys = candidateKeys(candidate);
    if (keys.some(key => seen.has(key))) continue;
    keys.forEach(key => seen.add(key));
    const websiteStatus = domain(candidate.website) ? 'listed' : 'not_listed';
    if (query.website !== 'any' && query.website !== websiteStatus) continue;
    results.push({ ...candidate, name: candidate.name.trim(), websiteStatus,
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
