import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { config } from '../../config';

export type DiscoveryQuery = { region: string; titles: string[]; industries: string[]; page: number };
export type DiscoveredPerson = { id: string; firstName: string; lastName: string; company: string; title: string; region: string; industry: string; website: string };

export function discoveryQuery(value: unknown): DiscoveryQuery {
  if (!value || typeof value !== 'object') throw new BadRequestError('Discovery criteria required');
  const input = value as Record<string, unknown>;
  const region = String(input.region || '').trim();
  const titles = Array.isArray(input.titles) ? input.titles.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean) : [];
  const industries = Array.isArray(input.industries) ? input.industries.filter((item): item is string => typeof item === 'string').map(item => item.trim().toLowerCase()).filter(Boolean) : [];
  const page = Number(input.page || 1);
  if (region.length < 2 || region.length > 100 || titles.length > 5 || industries.length > 5 || [...titles, ...industries].some(item => item.length > 100) || !Number.isInteger(page) || page < 1 || page > 5) throw new BadRequestError('Invalid discovery criteria');
  return { region, titles, industries, page };
}

export function signDiscovery(tenantId: string, actorId: string, campaignId: string, query: DiscoveryQuery, results: DiscoveredPerson[]) {
  const expires = Date.now() + 10 * 60_000;
  const body = JSON.stringify({ tenantId, actorId, campaignId, query, results, expires });
  return `${expires}.${createHmac('sha256', config.jwt.accessSecret).update(body).digest('hex')}`;
}

export function verifyDiscovery(token: string, tenantId: string, actorId: string, campaignId: string, query: DiscoveryQuery, results: DiscoveredPerson[]) {
  const [expiry, mac] = token.split('.');
  const expires = Number(expiry);
  if (!Number.isSafeInteger(expires) || expires < Date.now() || expires > Date.now() + 11 * 60_000 || !/^[0-9a-f]{64}$/.test(mac || '')) throw new BadRequestError('Discovery preview expired');
  const body = JSON.stringify({ tenantId, actorId, campaignId, query, results, expires });
  const expected = createHmac('sha256', config.jwt.accessSecret).update(body).digest();
  if (!timingSafeEqual(Buffer.from(mac, 'hex'), expected)) throw new BadRequestError('Discovery preview does not match');
}

export async function searchApolloPeople(key: string, query: DiscoveryQuery, fetcher: typeof fetch = fetch): Promise<DiscoveredPerson[]> {
  const params = new URLSearchParams({ page: String(query.page), per_page: '20' });
  params.append('organization_locations[]', query.region);
  query.titles.forEach(value => params.append('person_titles[]', value));
  query.industries.forEach(value => params.append('organization_industries[]', value));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  let response: Response;
  try { response = await fetcher(`https://api.apollo.io/api/v1/mixed_people/api_search?${params}`, { method: 'POST', headers: { 'x-api-key': key, accept: 'application/json' }, signal: controller.signal }); }
  catch { throw new BadRequestError('Discovery provider is unavailable; retry later'); }
  finally { clearTimeout(timeout); }
  if (!response.ok) throw new BadRequestError(response.status === 401 || response.status === 403 ? 'Discovery provider key is invalid or lacks People Search access' : 'Discovery provider search failed');
  let payload: { people?: unknown[] };
  try { payload = await response.json() as { people?: unknown[] }; }
  catch { throw new BadRequestError('Discovery provider returned an invalid response'); }
  if (!Array.isArray(payload.people)) throw new BadRequestError('Discovery provider returned an invalid response');
  return payload.people.slice(0, 20).flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const person = item as Record<string, any>;
    const id = String(person.id || '');
    const firstName = String(person.first_name || '').trim();
    const lastName = String(person.last_name || '').trim();
    const company = String(person.organization?.name || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || !firstName || !lastName || !company) return [];
    return [{ id, firstName: firstName.slice(0, 100), lastName: lastName.slice(0, 100), company: company.slice(0, 200), title: String(person.title || '').slice(0, 150), region: query.region, industry: String(person.organization?.industry || '').slice(0, 150), website: String(person.organization?.website_url || '').slice(0, 255) }];
  });
}
