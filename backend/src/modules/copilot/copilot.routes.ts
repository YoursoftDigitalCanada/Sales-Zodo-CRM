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
import { businessContextController } from './business-context.controller';

const router = Router();

// ── Load employee for permission checks ─────────────────────────────────
router.use(loadEmployee);
router.use(loadDataAccess);

router.get('/business-context', requirePermission(PERMISSIONS.SETTINGS_VIEW), businessContextController.get);
router.put('/business-context', requirePermission(PERMISSIONS.SETTINGS_UPDATE), businessContextController.update);

// ── Main copilot endpoint ───────────────────────────────────────────────
router.post('/ask',
    requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
    copilotController.ask.bind(copilotController),
);

router.get('/state',
    requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
    copilotController.getState.bind(copilotController),
);

// ── Clear session history ───────────────────────────────────────────────
router.delete('/history',
    requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
    copilotController.clearHistory.bind(copilotController),
);

export default router;
