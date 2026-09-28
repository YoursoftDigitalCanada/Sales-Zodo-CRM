import crypto from 'crypto';

export const DEFAULT_FILE_SHARE_HOURS = 7 * 24;
export const MAX_FILE_SHARE_HOURS = 30 * 24;

export function createFileShareToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashFileShareToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function normalizeShareExpiryHours(value?: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FILE_SHARE_HOURS;
  return Math.min(Math.max(Math.trunc(value as number), 1), MAX_FILE_SHARE_HOURS);
}
