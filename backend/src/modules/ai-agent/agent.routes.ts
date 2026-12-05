// src/modules/ai-agent/agent.routes.ts
// /ai-agent — the AI sales agent (chat that can act, approvals, briefing, lead finder).
// Behind authenticate + tenantContext + the ai-assistant module; every tool
// re-checks the user's own permissions.
import { Router } from 'express';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { agentController } from './agent.controller';

const router = Router();
router.use(loadEmployee);
router.use(loadDataAccess);
router.use(requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW));

router.get('/status', agentController.status);
router.post('/chat', agentController.chat);
router.post('/decide', agentController.decide);
router.get('/conversations', agentController.list);
router.get('/conversations/:id', agentController.get);
router.patch('/conversations/:id', agentController.update);
router.delete('/conversations/:id', agentController.discard);
router.get('/briefing', agentController.briefing);
router.post('/finder/search', agentController.finderSearch);
router.post('/finder/import', agentController.finderImport);

export default router;
