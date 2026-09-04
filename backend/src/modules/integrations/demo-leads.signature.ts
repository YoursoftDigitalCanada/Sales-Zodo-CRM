import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { config } from '../../config';
import { ServiceUnavailableError, UnauthorizedError } from '../../common/errors/HttpErrors';

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function verifyDemoLeadSignature(
  body: unknown,
  timestamp: string,
  signature: string,
  publicKeyBase64: string,
  now = Date.now(),
): boolean {
  const timestampSeconds = Number(timestamp);
  if (!Number.isInteger(timestampSeconds)) return false;
  if (Math.abs(now - timestampSeconds * 1000) > MAX_CLOCK_SKEW_MS) return false;
  if (!signature || signature.length > 512) return false;

  try {
    const publicKeyPem = Buffer.from(publicKeyBase64, 'base64').toString('utf8');
    const message = `${timestamp}.${JSON.stringify(body ?? {})}`;
    return crypto.verify(
      null,
      Buffer.from(message),
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(signature, 'base64'),
    );
  } catch {
    return false;
  }
}

export function requireDemoLeadSignature(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const publicKey = config.demoLeadIntegration.signingPublicKeyBase64;
  if (!publicKey) {
    next(new ServiceUnavailableError('Demo lead intake is not configured.'));
    return;
  }

  const timestamp = req.get('x-zodo-timestamp') || '';
  const signature = req.get('x-zodo-signature') || '';
  if (!verifyDemoLeadSignature(req.body, timestamp, signature, publicKey)) {
    next(new UnauthorizedError('Invalid demo lead signature.', 'DEMO_LEAD_SIGNATURE_INVALID'));
    return;
  }

  next();
}
