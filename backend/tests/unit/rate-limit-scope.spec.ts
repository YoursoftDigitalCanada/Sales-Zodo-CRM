import { Request } from 'express';
import {
  isBearerProtectedRequest,
  protectedRateLimitKey,
  shouldSkipDefaultRateLimit,
} from '../../src/common/middleware/rateLimiter.middleware';

function request(url: string, authorization?: string): Request {
  return {
    originalUrl: url,
    path: url.split('?')[0],
    get: (name: string) => name.toLowerCase() === 'authorization' ? authorization : undefined,
    ip: '203.0.113.10',
  } as unknown as Request;
}

describe('CRM rate-limit scopes', () => {
  it('moves authenticated protected traffic to the per-user limiter', () => {
    expect(isBearerProtectedRequest(request('/api/v1/leads', 'Bearer valid-token'))).toBe(true);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/leads?limit=20', 'Bearer valid-token'))).toBe(true);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/bookkeeping/transactions', 'Bearer valid-token'))).toBe(true);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/dashboard', 'Bearer valid-token'))).toBe(true);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/leads'))).toBe(false);
  });

  it('keeps public and authentication requests under the IP limiter', () => {
    expect(isBearerProtectedRequest(request('/api/v1/auth/login', 'Bearer arbitrary-token'))).toBe(false);
    expect(isBearerProtectedRequest(request('/api/v1/public/forms/form-id', 'Bearer arbitrary-token'))).toBe(false);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/auth/login', 'Bearer arbitrary-token'))).toBe(false);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/public/forms/form-id', 'Bearer arbitrary-token'))).toBe(false);
    expect(shouldSkipDefaultRateLimit(request('/api/v1/webhooks/leads/source', 'Bearer arbitrary-token'))).toBe(false);
    expect(shouldSkipDefaultRateLimit(request('/api/health'))).toBe(true);
  });

  it('isolates authenticated quotas by tenant and user', () => {
    const first = request('/api/v1/leads', 'Bearer valid-token');
    first.context = { tenantId: 'tenant-a' } as Request['context'];
    first.user = { userId: 'user-a' } as Request['user'];
    const second = request('/api/v1/leads', 'Bearer valid-token');
    second.context = { tenantId: 'tenant-b' } as Request['context'];
    second.user = { userId: 'user-a' } as Request['user'];
    const third = request('/api/v1/leads', 'Bearer valid-token');
    third.context = { tenantId: 'tenant-a' } as Request['context'];
    third.user = { userId: 'user-b' } as Request['user'];

    expect(protectedRateLimitKey(first)).toBe('tenant-a:user-a');
    expect(protectedRateLimitKey(second)).not.toBe(protectedRateLimitKey(first));
    expect(protectedRateLimitKey(third)).not.toBe(protectedRateLimitKey(first));
  });
});
