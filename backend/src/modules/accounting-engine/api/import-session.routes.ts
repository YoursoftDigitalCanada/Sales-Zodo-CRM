import { Router } from 'express';
import { PERMISSIONS } from '../../../common/constants/permissions';
import { requireTenantModules } from '../../../common/middleware/module.middleware';
import { requireAnyPermission, requirePermission } from '../../../common/middleware/permission.middleware';
import { validate } from '../../../common/middleware/validate.middleware';
import { importSessionController } from './import-session.controller';
import {
  createSessionSchema,
  uploadFileSchema,
  sessionIdSchema,
  rawTxIdSchema,
  matchActionSchema,
  updateRawTxSchema,
  listRawTxQuerySchema,
  listSessionsQuerySchema,
  auditLogQuerySchema,
  statementExportSchema,
} from './import-session.validators';

const router = Router();
router.use(requireTenantModules('bookkeeping'));

const canCreateBookkeeping = requirePermission(PERMISSIONS.BOOKKEEPING_CREATE);
const canViewBookkeeping = requirePermission(PERMISSIONS.BOOKKEEPING_VIEW);
const canUpdateBookkeeping = requirePermission(PERMISSIONS.BOOKKEEPING_UPDATE);
const canDeleteBookkeeping = requirePermission(PERMISSIONS.BOOKKEEPING_DELETE);
const canExportBookkeeping = requireAnyPermission([PERMISSIONS.BOOKKEEPING_EXPORT, PERMISSIONS.BOOKKEEPING_REPORTS, PERMISSIONS.BOOKKEEPING_VIEW]);

// Import Sessions
router.post('/', canCreateBookkeeping, validate(createSessionSchema), importSessionController.createSession);
router.get('/', canViewBookkeeping, validate(listSessionsQuerySchema), importSessionController.listSessions);
router.get('/:sessionId', canViewBookkeeping, validate(sessionIdSchema), importSessionController.getSession);
router.post('/:sessionId/cancel', canDeleteBookkeeping, validate(sessionIdSchema), importSessionController.cancelSession);

// File Upload & Processing
router.post('/:sessionId/upload', canCreateBookkeeping, validate(uploadFileSchema), importSessionController.uploadFile);
router.post('/:sessionId/process', canCreateBookkeeping, validate(sessionIdSchema), importSessionController.processSession);
router.post('/:sessionId/finalize', canCreateBookkeeping, validate(sessionIdSchema), importSessionController.finalizeSession);

// Raw Transactions
router.get('/:sessionId/raw-transactions', canViewBookkeeping, validate(sessionIdSchema), validate(listRawTxQuerySchema), importSessionController.listRawTransactions);
router.get('/:sessionId/export', canExportBookkeeping, validate(statementExportSchema), importSessionController.exportStatement);
router.put('/:sessionId/raw-transactions/:rawTxId', canUpdateBookkeeping, validate(updateRawTxSchema), importSessionController.updateRawTransaction);

// Transfer Matching
router.get('/:sessionId/matches', canViewBookkeeping, validate(sessionIdSchema), importSessionController.getMatches);
router.post('/:sessionId/matches/:rawTxId/confirm', canUpdateBookkeeping, validate(matchActionSchema), importSessionController.confirmMatch);
router.post('/:sessionId/matches/:rawTxId/reject', canUpdateBookkeeping, validate(rawTxIdSchema), importSessionController.rejectMatch);

// AI Categorization
router.post('/:sessionId/ai-categorize', canCreateBookkeeping, validate(sessionIdSchema), importSessionController.aiCategorize);

// Review Queue & Duplicates
router.get('/:sessionId/review-queue', canViewBookkeeping, validate(sessionIdSchema), validate(listRawTxQuerySchema), importSessionController.getReviewQueue);
router.get('/:sessionId/duplicates', canViewBookkeeping, validate(sessionIdSchema), validate(listRawTxQuerySchema), importSessionController.getDuplicates);

export default router;
