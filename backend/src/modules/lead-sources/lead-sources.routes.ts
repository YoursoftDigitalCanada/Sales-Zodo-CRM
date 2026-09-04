import { Router } from 'express';
import { leadSourcesController } from './lead-sources.controller';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import {
  createLeadSourceSchema,
  updateLeadSourceSchema,
  leadSourceQuerySchema,
  leadSourceIdSchema,
  leadSourceLogQuerySchema,
} from './lead-sources.validators';

const router = Router();

router.use(loadEmployee);

// ── Static lists (must be before /:id routes) ──────────────────────
/**
 * GET /lead-sources/types
 * Get available source types for the "Add Source" wizard
 */
router.get(
  '/types',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  leadSourcesController.getTypes.bind(leadSourcesController)
);

/**
 * GET /lead-sources/active
 * Get all active lead sources (for dropdowns)
 */
router.get(
  '/active',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  leadSourcesController.getActive.bind(leadSourcesController)
);

/**
 * GET /lead-sources/statistics
 * Get per-source statistics
 */
router.get(
  '/statistics',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  leadSourcesController.getStatistics.bind(leadSourcesController)
);

/**
 * GET /lead-sources/stats/summary
 * Get summary stats across all sources
 */
router.get(
  '/stats/summary',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  leadSourcesController.getStatsSummary.bind(leadSourcesController)
);

// ── CRUD ────────────────────────────────────────────────────────────
/**
 * GET /lead-sources
 * List sources with pagination, search, and filters
 */
router.get(
  '/',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  validate(leadSourceQuerySchema),
  leadSourcesController.getMany.bind(leadSourcesController)
);

/**
 * POST /lead-sources
 * Create a new lead source
 */
router.post(
  '/',
  requirePermission(PERMISSIONS.LEAD_SOURCES_CREATE),
  validate(createLeadSourceSchema),
  leadSourcesController.create.bind(leadSourcesController)
);

/**
 * GET /lead-sources/:id
 * Get lead source details
 */
router.get(
  '/:id',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  validate(leadSourceIdSchema),
  leadSourcesController.getById.bind(leadSourcesController)
);

/**
 * PUT /lead-sources/:id
 * Update a lead source
 */
router.put(
  '/:id',
  requirePermission(PERMISSIONS.LEAD_SOURCES_UPDATE),
  validate(leadSourceIdSchema),
  validate(updateLeadSourceSchema),
  leadSourcesController.update.bind(leadSourcesController)
);

/**
 * DELETE /lead-sources/:id
 * Delete a lead source
 */
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.LEAD_SOURCES_DELETE),
  validate(leadSourceIdSchema),
  leadSourcesController.delete.bind(leadSourcesController)
);

// ── Actions ─────────────────────────────────────────────────────────
/**
 * POST /lead-sources/:id/pause
 * Pause a lead source
 */
router.post(
  '/:id/pause',
  requirePermission(PERMISSIONS.LEAD_SOURCES_UPDATE),
  validate(leadSourceIdSchema),
  leadSourcesController.pause.bind(leadSourcesController)
);

/**
 * POST /lead-sources/:id/resume
 * Resume a lead source
 */
router.post(
  '/:id/resume',
  requirePermission(PERMISSIONS.LEAD_SOURCES_UPDATE),
  validate(leadSourceIdSchema),
  leadSourcesController.resume.bind(leadSourcesController)
);

/**
 * POST /lead-sources/:id/test
 * Test connection
 */
router.post(
  '/:id/test',
  requirePermission(PERMISSIONS.LEAD_SOURCES_UPDATE),
  validate(leadSourceIdSchema),
  leadSourcesController.testConnection.bind(leadSourcesController)
);

// ── Webhook Management ──────────────────────────────────────────────
/**
 * POST /lead-sources/:id/webhook/regenerate
 * Regenerate webhook secret
 */
router.post(
  '/:id/webhook/regenerate',
  requirePermission(PERMISSIONS.LEAD_SOURCES_UPDATE),
  validate(leadSourceIdSchema),
  leadSourcesController.regenerateWebhookSecret.bind(leadSourcesController)
);

// ── Logs ────────────────────────────────────────────────────────────
/**
 * GET /lead-sources/:id/logs
 * Get webhook/event logs
 */
router.get(
  '/:id/logs',
  requirePermission(PERMISSIONS.LEAD_SOURCES_VIEW),
  validate(leadSourceIdSchema),
  validate(leadSourceLogQuerySchema),
  leadSourcesController.getLogs.bind(leadSourcesController)
);

export default router;
