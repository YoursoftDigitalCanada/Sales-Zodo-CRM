import crypto from 'crypto';

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isHashedRefreshToken(token: string): boolean {
  return SHA256_HEX_PATTERN.test(token);
}
