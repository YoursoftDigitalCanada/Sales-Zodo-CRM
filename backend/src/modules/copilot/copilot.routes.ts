// src/modules/copilot/copilot.routes.ts
// ============================================================================
// COPILOT ROUTES — Context-Aware Hybrid AI Assistant
//
// POST   /copilot/ask      — Main copilot chat endpoint
// DELETE /copilot/history   — Clear session conversation history
//
// Protected by: authenticate + tenantContext + ai-assistant module enablement
// Context-specific data access is enforced by CopilotPermissionGuard.
// ============================================================================

import { Router } from 'express';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { copilotController } from './copilot.controller';
import { requireAdvancedCopilot } from './copilot-rollout';
import { protectedRateLimitKey, rateLimiter } from '../../common/middleware/rateLimiter.middleware';

const router = Router();

// ── Load employee for permission checks ─────────────────────────────────
router.use(loadEmployee);
router.use(loadDataAccess);
router.use(rateLimiter({ windowMs: 15 * 60 * 1000, max: 60, keyGenerator: protectedRateLimitKey }));
router.get('/capabilities', requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.capabilities.bind(copilotController));

// ── Main copilot endpoint ───────────────────────────────────────────────
router.post('/ask',
    requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
    copilotController.ask.bind(copilotController),
);

router.post('/mail/preview', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.previewMail.bind(copilotController));
router.post('/mail/confirm', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.confirmMail.bind(copilotController));
router.post('/plans/follow-up/preview', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.previewPlan.bind(copilotController));
router.post('/plans/follow-up/confirm', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.confirmPlan.bind(copilotController));
router.get('/knowledge', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.listKnowledge.bind(copilotController));
router.post('/knowledge', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.createKnowledge.bind(copilotController));
router.get('/knowledge/:id', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.getKnowledge.bind(copilotController));
router.get('/knowledge/:id/review', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.reviewKnowledge.bind(copilotController));
router.post('/knowledge/:id/approve', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.approveKnowledge.bind(copilotController));
router.post('/knowledge/:id/revoke', requireAdvancedCopilot, requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), copilotController.revokeKnowledge.bind(copilotController));

// ── Clear session history ───────────────────────────────────────────────
router.delete('/history',
    requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
    copilotController.clearHistory.bind(copilotController),
);

export default router;
