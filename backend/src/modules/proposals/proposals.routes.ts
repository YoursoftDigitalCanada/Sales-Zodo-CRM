import { Router } from 'express';
import { proposalsController } from './proposals.controller';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireDocumentAccess, requireAccessibleDocumentLinks } from '../../common/middleware/document-access.middleware';
import { assertDocumentAccess } from '../../common/access/document-access';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { validateQuery, validateBody } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createProposalSchema, updateProposalSchema, proposalQuerySchema } from './proposals.validators';
import { z } from 'zod';

const router = Router();
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

// CRUD
router.get('/', requirePermission(PERMISSIONS.QUOTES_VIEW), validateQuery(proposalQuerySchema), proposalsController.getMany.bind(proposalsController));
router.post('/', requirePermission(PERMISSIONS.QUOTES_CREATE), validateBody(createProposalSchema), async (req, _res, next) => {
    try {
        if (!req.dataAccess) throw new ForbiddenError('Document access context is unavailable');
        await assertDocumentAccess(req.context.tenantId, 'proposal', req.body.quoteId, 'view', req.dataAccess);
        next();
    } catch (error) { next(error); }
}, requireAccessibleDocumentLinks, proposalsController.create.bind(proposalsController));
router.post('/generate', requirePermission(PERMISSIONS.QUOTES_UPDATE), validateBody(z.object({ proposalId: z.string().uuid() })), async (req, _res, next) => {
    try {
        if (!req.dataAccess) throw new ForbiddenError('Document access context is unavailable');
        await assertDocumentAccess(req.context.tenantId, 'legacy-proposal', req.body.proposalId, 'edit', req.dataAccess);
        next();
    } catch (error) { next(error); }
}, proposalsController.generate.bind(proposalsController));
router.get('/:id', requirePermission(PERMISSIONS.QUOTES_VIEW), requireDocumentAccess('legacy-proposal'), proposalsController.getById.bind(proposalsController));
router.put('/:id', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('legacy-proposal', 'edit'), validateBody(updateProposalSchema), requireAccessibleDocumentLinks, proposalsController.update.bind(proposalsController));
router.delete('/:id', requirePermission(PERMISSIONS.QUOTES_DELETE), requireDocumentAccess('legacy-proposal', 'delete'), proposalsController.delete.bind(proposalsController));

// PDF operations
router.get('/:id/pdf', requirePermission(PERMISSIONS.QUOTES_VIEW), requireDocumentAccess('legacy-proposal'), proposalsController.downloadPdf.bind(proposalsController));
router.post('/:id/regenerate', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('legacy-proposal', 'edit'), proposalsController.regeneratePdf.bind(proposalsController));

// Stage 4: Send proposal to lead
router.post('/:id/send', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('legacy-proposal', 'edit'), proposalsController.send.bind(proposalsController));

export default router;
