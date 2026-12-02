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
