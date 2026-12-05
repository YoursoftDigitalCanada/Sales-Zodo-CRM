// src/modules/ai-agent/lead-finder/places.ts
// Google Places text search + place details, on the same Places API and key
// the CRM already uses for address search (GOOGLE_PLACES_API_KEY, or the
// geocoding / Maps JS key it falls back to). Replaces scraping Google Maps
// pages, which Google's terms do not allow.
import { agentConfig } from '../agent-config';

export interface PlaceResult {
    placeId: string;
    name: string;
    address?: string;
    city?: string;
    province?: string;
    postalCode?: string;
    country?: string;
    phone?: string;
    website?: string;
    rating?: number;
    reviewCount?: number;
    category?: string;
    businessStatus?: string;
    mapsUrl?: string;
}

interface SearchHit {
    place_id?: string;
    name?: string;
    formatted_address?: string;
    rating?: number;
    user_ratings_total?: number;
    business_status?: string;
    types?: string[];
}

interface Details {
    formatted_phone_number?: string;
    international_phone_number?: string;
    website?: string;
    url?: string;
    address_components?: Array<{ long_name?: string; short_name?: string; types?: string[] }>;
}

const BASE = 'https://maps.googleapis.com/maps/api/place';
const GENERIC_TYPES = new Set(['point_of_interest', 'establishment', 'premise', 'store', 'food']);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PlacesNotConfiguredError extends Error {
    constructor() { super('Lead finder needs the Google Places key the CRM uses for address search (GOOGLE_PLACES_API_KEY) on the server.'); }
}

async function call<T>(path: string, params: Record<string, string>): Promise<T & { status?: string; error_message?: string }> {
    const url = new URL(`${BASE}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Google Places request failed (${response.status}).`);
    return response.json() as Promise<T & { status?: string; error_message?: string }>;
}

function category(types?: string[]): string | undefined {
    const t = types?.find((x) => !GENERIC_TYPES.has(x));
    return t ? t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : undefined;
}

export async function searchPlaces(textQuery: string, limit: number, regionCode = 'CA'): Promise<PlaceResult[]> {
    const key = agentConfig.googleMapsKey;
    if (!key) throw new PlacesNotConfiguredError();

    const hits: SearchHit[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 3 && hits.length < limit; page++) {
        // A next_page_token takes a moment to become valid.
        if (pageToken) await sleep(2000);
        const data = await call<{ results?: SearchHit[]; next_page_token?: string }>('textsearch/json',
            pageToken ? { pagetoken: pageToken, key } : { query: textQuery, region: regionCode.toLowerCase(), key });
        if (data.status === 'INVALID_REQUEST' && pageToken) {
            await sleep(2000);
            page--;
            continue;
        }
        if (data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
            throw new Error(`Google Places search failed (${data.status}). ${String(data.error_message || '').slice(0, 200)}`);
        }
        hits.push(...(data.results || []).filter((h) => h.place_id && h.name));
        pageToken = data.next_page_token;
        if (!pageToken) break;
    }

    const chosen = hits.slice(0, limit);
    const results: PlaceResult[] = new Array(chosen.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(5, chosen.length) }, async () => {
        while (next < chosen.length) {
            const i = next++;
            const hit = chosen[i];
            let details: Details = {};
            try {
                const data = await call<{ result?: Details }>('details/json', {
                    place_id: hit.place_id!,
                    fields: 'formatted_phone_number,international_phone_number,website,url,address_components',
                    key,
                });
                if (data.status === 'OK' && data.result) details = data.result;
            } catch {
                // Keep the search result without details.
            }
            const component = (type: string, short = false) => {
                const found = details.address_components?.find((c) => c.types?.includes(type));
                return (short ? found?.short_name : found?.long_name) || undefined;
            };
            results[i] = {
                placeId: hit.place_id!,
                name: hit.name!.trim().slice(0, 255),
                address: hit.formatted_address,
                city: component('locality') || component('postal_town'),
                province: component('administrative_area_level_1', true),
                postalCode: component('postal_code'),
                country: component('country', true),
                phone: details.formatted_phone_number || details.international_phone_number,
                website: details.website,
                rating: hit.rating,
                reviewCount: hit.user_ratings_total,
                category: category(hit.types),
                businessStatus: hit.business_status,
                mapsUrl: details.url,
            };
        }
    }));
    return results;
}
