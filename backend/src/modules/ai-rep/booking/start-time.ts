// A meeting start time sent by a person or a page: an ISO 8601 date and time WITH an offset (or Z), a real date, and not
// absurdly far in the past or the future. Checked before anything is read from the database.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/;
/** A time that began a few minutes ago can still be a slot the guest was shown; nothing older. */
const PAST_GRACE_MS = 10 * 60_000;
export const MAX_AHEAD_DAYS = 400;

export function parseStartsAt(value: unknown, now: Date = new Date()): Date | null {
  if (typeof value !== 'string' || value.length > 40 || !ISO.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  // A date that rolled over (30 February) is not the date that was written.
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
  if (ms < now.getTime() - PAST_GRACE_MS || ms > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) return null;
  return new Date(ms);
}

export const START_TIME_MESSAGE = 'must be a date and time with a time zone, such as 2026-12-10T15:00:00Z, within the next year';

/** Any real date within five years of now (the services are not the place for the stricter rule: a past time is simply "taken"). */
export function plausibleStart(value: Date, now: Date): boolean {
  const ms = value.getTime();
  return Number.isFinite(ms) && Math.abs(ms - now.getTime()) <= 5 * 365 * 86_400_000;
}
