import { z } from 'zod';

export const authLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).max(100000),
  city: z.string().trim().min(1).max(100).optional(),
  country: z.string().trim().min(1).max(100).optional(),
}).strict();

export type AuthLocation = z.infer<typeof authLocationSchema>;

export function authLocationAuditValues(location?: AuthLocation) {
  return location ? { location: { ...location, source: 'device', capturedAt: new Date().toISOString() } } : undefined;
}
