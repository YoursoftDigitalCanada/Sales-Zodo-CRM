import { DiscoveryCandidate, DiscoveryQuery, DiscoverySource, validateDiscoveryQuery } from './discovery-candidates';
import { searchPlaces } from '../ai-agent/lead-finder/places';

/**
 * Google business discovery through the official Places API, on the CRM's existing Places key.
 * Replaces reading Google Maps pages in a headless browser, which Google's terms do not allow.
 */
export class GooglePlacesDiscoverySource implements DiscoverySource {
  readonly id = 'google_maps';

  async search(query: DiscoveryQuery, signal: AbortSignal): Promise<DiscoveryCandidate[]> {
    const valid = validateDiscoveryQuery(query);
    if (signal.aborted) throw new Error('Discovery cancelled.');
    const places = await searchPlaces(`${valid.industry} in ${valid.location}`, valid.limit);
    if (signal.aborted) throw new Error('Discovery cancelled.');
    return places.map((place) => ({
      source: 'google_maps',
      sourceId: place.placeId,
      sourceUrl: place.mapsUrl || `https://www.google.com/maps/place/?q=place_id:${place.placeId}`,
      extractionVersion: 'places-api-textsearch',
      name: place.name,
      city: place.city || valid.location,
      phone: place.phone,
      website: place.website,
      websiteChecked: true,
    }));
  }
}
