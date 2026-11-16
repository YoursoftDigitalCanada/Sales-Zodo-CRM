export interface AuthLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

// Location is optional: denied permission or a slow device must never block authentication.
export async function getAuthLocation(): Promise<AuthLocation | undefined> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return undefined;

  return Promise.race([
    new Promise<AuthLocation | undefined>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracy }),
        () => resolve(undefined),
        { enableHighAccuracy: false, maximumAge: 0, timeout: 2500 },
      );
    }),
    new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 3000)),
  ]);
}
