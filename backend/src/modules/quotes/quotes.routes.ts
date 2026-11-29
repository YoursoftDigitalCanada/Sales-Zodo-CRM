import { Router } from 'express';
import { quotesController } from './quotes.controller';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireDocumentAccess, requireAccessibleDocumentLinks } from '../../common/middleware/document-access.middleware';
import { validateQuery, validateBody } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createQuoteSchema, updateQuoteSchema, quoteQuerySchema } from './quotes.validators';

const router = Router();
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

router.get('/', requirePermission(PERMISSIONS.QUOTES_VIEW), validateQuery(quoteQuerySchema), quotesController.getMany.bind(quotesController));
router.post('/', requirePermission(PERMISSIONS.QUOTES_CREATE), validateBody(createQuoteSchema), requireAccessibleDocumentLinks, quotesController.create.bind(quotesController));
router.get('/:id', requirePermission(PERMISSIONS.QUOTES_VIEW), requireDocumentAccess('proposal'), quotesController.getById.bind(quotesController));
router.get('/:id/pdf', requirePermission(PERMISSIONS.QUOTES_VIEW), requireDocumentAccess('proposal'), quotesController.downloadPdf.bind(quotesController));
router.put('/:id', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('proposal', 'edit'), validateBody(updateQuoteSchema), requireAccessibleDocumentLinks, quotesController.update.bind(quotesController));
router.delete('/:id', requirePermission(PERMISSIONS.QUOTES_DELETE), requireDocumentAccess('proposal', 'delete'), quotesController.delete.bind(quotesController));
router.patch('/:id/status', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('proposal', 'edit'), quotesController.updateStatus.bind(quotesController));
router.post('/:id/send', requirePermission(PERMISSIONS.QUOTES_UPDATE), requireDocumentAccess('proposal', 'edit'), quotesController.send.bind(quotesController));

export default router;
