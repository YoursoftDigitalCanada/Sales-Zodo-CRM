export interface AuthLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  city?: string;
  country?: string;
}

// Location is optional: denied permission or a slow device must never block authentication.
export async function getAuthLocation(): Promise<AuthLocation | undefined> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return undefined;

  const location = await Promise.race([
    new Promise<AuthLocation | undefined>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracy }),
        () => resolve(undefined),
        { enableHighAccuracy: false, maximumAge: 0, timeout: 2500 },
      );
    }),
    new Promise<undefined>((resolve) => globalThis.setTimeout(() => resolve(undefined), 3000)),
  ]);
  if (!location) return undefined;

  // Use coarse coordinates for the city lookup; never delay sign-in if it fails.
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 1800);
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', location.latitude.toFixed(2));
    url.searchParams.set('lon', location.longitude.toFixed(2));
    url.searchParams.set('zoom', '10');
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return location;
    const { address } = await response.json() as { address?: Record<string, string> };
    const city = address?.city || address?.town || address?.village || address?.municipality || address?.county;
    const country = address?.country;
    return { ...location, ...(city ? { city: city.slice(0, 100) } : {}), ...(country ? { country: country.slice(0, 100) } : {}) };
  } catch {
    return location;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}
