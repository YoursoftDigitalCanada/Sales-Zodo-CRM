import crypto from 'crypto';
import { Request } from 'express';
import { getRequestIp } from '../../common/utils/request-ip';

function fingerprint(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);
}

function clientAddress(req: Request): string {
  return getRequestIp(req);
}

export function passwordResetRequestRateLimitKey(req: Request): string {
  const email = String(req.body?.email || '').trim().toLowerCase();
  return `password-reset-request:${fingerprint(email || 'missing')}:${fingerprint(clientAddress(req))}`;
}

export function passwordResetSubmissionRateLimitKey(req: Request): string {
  const token = String(req.body?.token || '').trim();
  return token
    ? `password-reset-token:${fingerprint(token)}`
    : `password-reset-ip:${fingerprint(clientAddress(req))}`;
}
