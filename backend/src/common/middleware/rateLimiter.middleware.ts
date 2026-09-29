import rateLimit, { Options } from 'express-rate-limit';
import { Request, Response } from 'express';
import { config } from '../../config';
import { TooManyRequestsError } from '../errors/HttpErrors';
import { getRequestIp } from '../utils/request-ip';
import { CORE_MODULES, ROUTE_MODULE_MAP } from '../constants/modules.guard';

export function isBearerProtectedRequest(req: Request): boolean {
  if (!/^Bearer\s+\S+$/i.test(req.get('authorization') || '')) return false;
  const prefix = req.originalUrl.match(/^\/api\/v\d+\/([^/?]+)/)?.[1];
  if (!prefix || prefix === 'auth') return false;
  return (CORE_MODULES as readonly string[]).includes(prefix)
    || Object.prototype.hasOwnProperty.call(ROUTE_MODULE_MAP, prefix);
}

export function shouldSkipDefaultRateLimit(req: Request): boolean {
  return req.path === '/health' || req.path === '/api/health'
    || isBearerProtectedRequest(req);
}

export function protectedRateLimitKey(req: Request): string {
  const tenantId = req.context?.tenantId;
  const userId = req.user?.userId;
  return tenantId && userId ? `${tenantId}:${userId}` : getRequestIp(req);
}

/**
 * Default rate limiter configuration
 */
export const defaultRateLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.maxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again later.',
      code: 'TOO_MANY_REQUESTS',
      retryAfter: Math.ceil(config.rateLimit.windowMs / 1000),
    });
  },
  keyGenerator: (req: Request) => {
    return getRequestIp(req);
  },
  skip: shouldSkipDefaultRateLimit,
});

// Bearer-protected routes also have a much higher, coarse IP ceiling before
// JWT verification. The normal quota is applied per tenant/user after auth.
export const protectedPreAuthRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 6000,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getRequestIp,
  skip: (req: Request) => !isBearerProtectedRequest(req),
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again later.',
      code: 'TOO_MANY_REQUESTS',
      retryAfter: 60,
    });
  },
});

/**
 * Create custom rate limiter
 */
export function rateLimiter(options: Partial<Options> = {}) {
  return rateLimit({
    windowMs: options.windowMs || config.rateLimit.windowMs,
    max: options.max || config.rateLimit.maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req: Request, res: Response) => {
      res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
        code: 'TOO_MANY_REQUESTS',
        retryAfter: Math.ceil((options.windowMs || config.rateLimit.windowMs) / 1000),
      });
    },
    keyGenerator: (req: Request) => {
      return req.user?.userId || getRequestIp(req);
    },
    ...options,
  });
}

/**
 * Strict rate limiter for sensitive endpoints (login, register, etc.)
 */
export const strictRateLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30, // 30 attempts per IP
});

/**
 * API rate limiter (more relaxed)
 */
export const apiRateLimiter = rateLimiter({
  windowMs: 60 * 1000, // 1 minute
  max: 4000, // Module navigation can fan out into many authenticated requests.
  keyGenerator: protectedRateLimitKey,
});

/**
 * Upload rate limiter
 */
export const uploadRateLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // 50 uploads per hour
});
