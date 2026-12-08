// src/modules/ai-rep/ai-rep.routes.ts
// /ai-rep — AI Sales Rep. Same guards as /ai-agent; admin-only routes are checked
// in the controller.
import { Router } from 'express';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { aiRepController } from './ai-rep.controller';

const router = Router();
router.use(loadEmployee);
router.use(loadDataAccess);
router.use(requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW));

router.get('/settings', aiRepController.getSettings);
router.put('/settings', aiRepController.updateSettings);
router.get('/overview', aiRepController.overview);
router.get('/enrollments', aiRepController.list);
router.post('/enrollments', aiRepController.enroll);
router.get('/leads/:leadId', aiRepController.forLead);
router.post('/enrollments/:id/approve', aiRepController.approve);
router.post('/enrollments/:id/pause', aiRepController.pause);
router.post('/enrollments/:id/resume', aiRepController.resume);
router.post('/enrollments/:id/stop', aiRepController.stop);
router.post('/enrollments/:id/takeover', aiRepController.takeover);
router.post('/pause-all', aiRepController.pauseAll);
router.post('/resume-all', aiRepController.resumeAll);

export default router;
