import crypto from 'crypto';
import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { config } from '../../config';

export type PublicLinkResource = 'proposal' | 'quote';

export interface PublicLinkClaims extends JwtPayload {
  type: 'public-link';
  version: 1;
  resourceType: PublicLinkResource;
  entityId: string;
  tenantId: string;
}

interface CreatePublicLinkTokenInput {
  resourceType: PublicLinkResource;
  entityId: string;
  tenantId: string;
  expiresIn?: SignOptions['expiresIn'];
}

const PUBLIC_LINK_AUDIENCE = 'sales-crm-public-link';
const MAX_PUBLIC_TOKEN_LENGTH = 4096;

export function createPublicLinkToken({
  resourceType,
  entityId,
  tenantId,
  expiresIn = '30d',
}: CreatePublicLinkTokenInput): string {
  if (!entityId.trim() || !tenantId.trim()) {
    throw new Error('Public link requires an entity and tenant');
  }

  const payload: Omit<PublicLinkClaims, keyof JwtPayload> & Partial<JwtPayload> = {
    type: 'public-link',
    version: 1,
    resourceType,
    entityId,
    tenantId,
  };

  return jwt.sign(payload, config.jwt.accessSecret, {
    algorithm: 'HS256',
    audience: PUBLIC_LINK_AUDIENCE,
    expiresIn,
    issuer: config.app.name,
    jwtid: crypto.randomUUID(),
    subject: `${resourceType}:${entityId}`,
  });
}

export function verifyPublicLinkToken(
  token: string,
  expectedResourceType: PublicLinkResource,
): PublicLinkClaims {
  const normalizedToken = String(token || '').trim();
  if (!normalizedToken || normalizedToken.length > MAX_PUBLIC_TOKEN_LENGTH) {
    throw new Error('Invalid public link');
  }

  const decoded = jwt.verify(normalizedToken, config.jwt.accessSecret, {
    algorithms: ['HS256'],
    audience: PUBLIC_LINK_AUDIENCE,
    issuer: config.app.name,
  });

  if (
    typeof decoded === 'string'
    || decoded.type !== 'public-link'
    || decoded.version !== 1
    || decoded.resourceType !== expectedResourceType
    || typeof decoded.entityId !== 'string'
    || !decoded.entityId.trim()
    || typeof decoded.tenantId !== 'string'
    || !decoded.tenantId.trim()
    || decoded.sub !== `${expectedResourceType}:${decoded.entityId}`
  ) {
    throw new Error('Invalid public link');
  }

  return decoded as PublicLinkClaims;
}
