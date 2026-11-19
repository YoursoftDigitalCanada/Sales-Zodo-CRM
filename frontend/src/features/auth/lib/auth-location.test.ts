import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAuthLocation } from './auth-location';

describe('getAuthLocation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns city and country when reverse lookup succeeds', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (success: (value: unknown) => void) => success({
          coords: { latitude: 49.1913, longitude: -122.849, accuracy: 32 },
        }),
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ address: { city: 'Surrey', country: 'Canada' } }),
    }));
    expect(await getAuthLocation()).toEqual({
      latitude: 49.1913,
      longitude: -122.849,
      accuracyMeters: 32,
      city: 'Surrey',
      country: 'Canada',
    });
  });

  it('does not block sign-in when permission is denied', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (_success: unknown, error: () => void) => error(),
      },
    });
    expect(await getAuthLocation()).toBeUndefined();
  });
});
