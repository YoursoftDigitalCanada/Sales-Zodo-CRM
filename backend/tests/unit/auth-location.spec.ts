import { authLocationAuditValues, authLocationSchema } from '../../src/modules/auth/auth-location';
import { loginSchema, refreshTokenSchema } from '../../src/modules/auth/auth.validators';

describe('auth event location', () => {
  const location = { latitude: 49.1913, longitude: -122.849, accuracyMeters: 32 };

  it('accepts optional device location for login and logout', () => {
    expect(loginSchema.parse({ body: { email: 'rep@example.com', password: 'secret', location } }).body.location).toEqual(location);
    expect(refreshTokenSchema.parse({ body: { refreshToken: 'token', location } }).body.location).toEqual(location);
    expect(loginSchema.parse({ body: { email: 'rep@example.com', password: 'secret' } }).body.location).toBeUndefined();
  });

  it('rejects invalid or extra location data', () => {
    expect(() => authLocationSchema.parse({ ...location, latitude: 91 })).toThrow();
    expect(() => authLocationSchema.parse({ ...location, accuracyMeters: -1 })).toThrow();
    expect(() => authLocationSchema.parse({ ...location, label: 'trusted' })).toThrow();
  });

  it('marks locations as device-reported and keeps unavailable locations empty', () => {
    expect(authLocationAuditValues(location)).toEqual({ location: expect.objectContaining({ ...location, source: 'device' }) });
    expect(authLocationAuditValues()).toBeUndefined();
  });

  it('accepts city and country without changing the required coordinate validation', () => {
    const namedLocation = { ...location, city: 'Surrey', country: 'Canada' };
    expect(authLocationSchema.parse(namedLocation)).toEqual(namedLocation);
    expect(authLocationAuditValues(namedLocation)).toEqual({ location: expect.objectContaining(namedLocation) });
  });
});
