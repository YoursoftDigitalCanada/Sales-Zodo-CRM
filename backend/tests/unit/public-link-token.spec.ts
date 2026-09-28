import jwt from 'jsonwebtoken';
import { config } from '../../src/config';
import {
  createPublicLinkToken,
  verifyPublicLinkToken,
} from '../../src/common/security/public-link-token';

describe('public link tokens', () => {
  it('binds a signed token to its tenant, entity, and resource type', () => {
    const token = createPublicLinkToken({
      resourceType: 'proposal',
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
    });

    expect(verifyPublicLinkToken(token, 'proposal')).toEqual(expect.objectContaining({
      type: 'public-link',
      version: 1,
      resourceType: 'proposal',
      entityId: 'proposal-1',
      tenantId: 'tenant-1',
      sub: 'proposal:proposal-1',
    }));
    expect(() => verifyPublicLinkToken(token, 'quote')).toThrow('Invalid public link');
  });

  it('rejects tampered and expired tokens', () => {
    const token = createPublicLinkToken({
      resourceType: 'quote',
      entityId: 'quote-1',
      tenantId: 'tenant-1',
    });
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
    const expired = jwt.sign(
      {
        type: 'public-link',
        version: 1,
        resourceType: 'quote',
        entityId: 'quote-1',
        tenantId: 'tenant-1',
      },
      config.jwt.accessSecret,
      {
        algorithm: 'HS256',
        audience: 'sales-crm-public-link',
        expiresIn: -1,
        issuer: config.app.name,
        subject: 'quote:quote-1',
      },
    );

    expect(() => verifyPublicLinkToken(tampered, 'quote')).toThrow();
    expect(() => verifyPublicLinkToken(expired, 'quote')).toThrow();
  });
});
