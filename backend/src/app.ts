import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import path from 'path';
import { config } from './config';

// Middleware imports
import {
  corsMiddleware,
  corsErrorHandler,
  requestId,
  requestLogger,
  requestTiming,
  requestLocalization,
  defaultRateLimiter,
  protectedPreAuthRateLimiter,
  errorHandler,
  notFoundHandler,
} from './common/middleware';

// Route imports
import { registerRoutes } from './routes';

// Swagger
import { setupSwagger } from './config/swagger';

/**
 * Create and configure Express application
 */
export function createApp(): Application {
  const app = express();

  // =========================================================================
  // TRUST PROXY (required for correct client IP behind Nginx/reverse proxy)
  // Without this, req.ip returns the proxy's IP → rate limiting blocks ALL users
  // =========================================================================
  app.set('trust proxy', process.env.TRUSTED_PROXY_CIDRS?.trim() || 'loopback');

  // =========================================================================
  // SECURITY MIDDLEWARE
  // =========================================================================

  // Helmet for security headers
  app.use(
    helmet({
      contentSecurityPolicy: config.app.isProduction ? undefined : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // CORS
  app.use(corsMiddleware);
  app.use(corsErrorHandler);

  // =========================================================================
  // PARSING MIDDLEWARE
  // =========================================================================

  // Contract designs can be 10 MB; allow room for the surrounding request fields
  // without increasing the limit on unrelated JSON endpoints.
  app.use(`/api/${config.app.apiVersion}/contracts`, express.json({ limit: '11mb' }));

  // The AI agent platform's signed webhook needs the exact bytes it signed, so this one path
  // is read raw before the JSON parser (which then skips it).
  app.use(`/api/${config.app.apiVersion}/public/ai-rep/voice-events`, express.raw({ type: () => true, limit: '2mb' }));
  // Twilio's signed messaging webhooks: the form fields are checked as received, so the body is read raw here too.
  app.use(`/api/${config.app.apiVersion}/public/twilio/messaging`, express.raw({ type: () => true, limit: '64kb' }));
  // Meta's signed WhatsApp webhook (X-Hub-Signature-256 is over the exact bytes), read raw as well.
  app.use(`/api/${config.app.apiVersion}/public/meta/whatsapp`, express.raw({ type: () => true, limit: '1mb' }));

  // Body parsing
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Compression
  app.use(compression());

  // Tenant branding is intentionally public because it is embedded in emails,
  // public documents, and the CRM shell. All other uploaded files are served by
  // authenticated or tokenized file endpoints.
  // Organization logos are public for the same reason (shown on documents and lists).
  app.get('/uploads/:tenantId/:folder(settings|client-logos)/:fileName', (req: Request, res: Response) => {
    const { tenantId, fileName, folder } = req.params;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId);
    const isSafeFileName = fileName === path.basename(fileName) && /^[a-zA-Z0-9._-]+$/.test(fileName);

    if (!isUuid || !isSafeFileName) {
      res.status(404).end();
      return;
    }

    const uploadRoot = path.resolve(config.upload.uploadPath);
    const brandingRoot = path.resolve(uploadRoot, tenantId, folder === 'client-logos' ? 'client-logos' : 'settings');
    const assetPath = path.resolve(brandingRoot, fileName);
    const relativePath = path.relative(brandingRoot, assetPath);

    if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
      res.status(404).end();
      return;
    }

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(assetPath, (error) => {
      if (error && !res.headersSent) res.status(404).end();
    });
  });

  // =========================================================================
  // REQUEST TRACKING MIDDLEWARE
  // =========================================================================

  // Request ID
  app.use(requestId);

  // Request timing
  app.use(requestTiming);

  // Request logging
  app.use(requestLogger);

  // Per-user browser locale and timezone
  app.use(requestLocalization);

  // =========================================================================
  // RATE LIMITING
  // =========================================================================

  // Apply default rate limiter to all routes
  app.use(defaultRateLimiter);
  app.use(protectedPreAuthRateLimiter);

  // =========================================================================
  // HEALTH CHECK (before auth)
  // =========================================================================

  app.get('/health', (req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      message: 'OK',
      timestamp: new Date().toISOString(),
      environment: config.app.env,
    });
  });

  app.get('/api/health', async (req: Request, res: Response) => {
    try {
      // Check database connection
      const { checkDatabaseHealth } = await import('./config/database');
      const dbHealthy = await checkDatabaseHealth();

      res.status(dbHealthy ? 200 : 503).json({
        success: dbHealthy,
        message: dbHealthy ? 'All systems operational' : 'Database connection failed',
        timestamp: new Date().toISOString(),
        environment: config.app.env,
        version: process.env.npm_package_version || '1.0.0',
        services: {
          database: dbHealthy ? 'healthy' : 'unhealthy',
        },
      });
    } catch (error) {
      res.status(503).json({
        success: false,
        message: 'Health check failed',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // =========================================================================
  // API DOCUMENTATION
  // =========================================================================

  if (!config.app.isProduction) {
    setupSwagger(app);
  }

  // =========================================================================
  // API ROUTES
  // =========================================================================

  registerRoutes(app);

  // =========================================================================
  // ERROR HANDLING
  // =========================================================================

  // 404 handler
  app.use(notFoundHandler);

  // Global error handler
  app.use(errorHandler);

  return app;
}

// Export configured app
export const app = createApp();
