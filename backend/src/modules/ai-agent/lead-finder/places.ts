// src/modules/ai-agent/lead-finder/places.ts
// Google Places API (New) text search. Replaces scraping Google Maps pages,
// which Google's terms do not allow. Needs GOOGLE_MAPS_API_KEY.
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

const FIELD_MASK = [
    'places.id', 'places.displayName', 'places.formattedAddress', 'places.addressComponents',
    'places.nationalPhoneNumber', 'places.internationalPhoneNumber', 'places.websiteUri',
    'places.rating', 'places.userRatingCount', 'places.businessStatus', 'places.googleMapsUri',
    'places.primaryTypeDisplayName', 'nextPageToken',
].join(',');

interface RawPlace {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    addressComponents?: Array<{ longText?: string; shortText?: string; types?: string[] }>;
    nationalPhoneNumber?: string;
    internationalPhoneNumber?: string;
    websiteUri?: string;
    rating?: number;
    userRatingCount?: number;
    businessStatus?: string;
    googleMapsUri?: string;
    primaryTypeDisplayName?: { text?: string };
}

const component = (place: RawPlace, type: string, short = false) => {
    const found = place.addressComponents?.find((c) => c.types?.includes(type));
    return (short ? found?.shortText : found?.longText) || undefined;
};

export class PlacesNotConfiguredError extends Error {
    constructor() { super('Lead finder needs a Google Maps Platform key (GOOGLE_MAPS_API_KEY) on the server.'); }
}

export async function searchPlaces(textQuery: string, limit: number, regionCode = 'CA'): Promise<PlaceResult[]> {
    const key = agentConfig.googleMapsKey;
    if (!key) throw new PlacesNotConfiguredError();
    const results: PlaceResult[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 3 && results.length < limit; page++) {
        const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK },
            body: JSON.stringify({ textQuery, pageSize: Math.min(20, limit - results.length), regionCode, ...(pageToken ? { pageToken } : {}) }),
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
            const detail = await response.text().catch(() => '');
            throw new Error(`Google Places search failed (${response.status}). ${detail.slice(0, 200)}`);
        }
        const data = await response.json() as { places?: RawPlace[]; nextPageToken?: string };
        for (const place of data.places || []) {
            if (!place.id || !place.displayName?.text) continue;
            results.push({
                placeId: place.id,
                name: place.displayName.text.trim().slice(0, 255),
                address: place.formattedAddress,
                city: component(place, 'locality') || component(place, 'postal_town'),
                province: component(place, 'administrative_area_level_1', true),
                postalCode: component(place, 'postal_code'),
                country: component(place, 'country', true),
                phone: place.nationalPhoneNumber || place.internationalPhoneNumber,
                website: place.websiteUri,
                rating: place.rating,
                reviewCount: place.userRatingCount,
                category: place.primaryTypeDisplayName?.text,
                businessStatus: place.businessStatus,
                mapsUrl: place.googleMapsUri,
            });
        }
        pageToken = data.nextPageToken;
        if (!pageToken) break;
    }
    return results.slice(0, limit);
}
