import { Router } from 'express';
import { contractsController } from './contracts.controller';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireDocumentAccess, requireAccessibleDocumentLinks } from '../../common/middleware/document-access.middleware';
import { validateQuery, validateBody, validateParams, idParamSchema } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createContractSchema, updateContractSchema, contractQuerySchema, updateContractStatusSchema, sendContractSchema, resendOwnerContractSchema, createContractTemplateSchema, updateContractTemplateSchema, contractTemplateQuerySchema, prepareReadyPdfSchema } from './contracts.validators';
import { uploadContractDraft } from './contract-import.middleware';
import { protectedRateLimitKey, rateLimiter } from '../../common/middleware/rateLimiter.middleware';

const router = Router();
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

router.get('/templates', requirePermission(PERMISSIONS.CONTRACTS_VIEW), validateQuery(contractTemplateQuerySchema), contractsController.listTemplates.bind(contractsController));
router.post('/templates', requirePermission(PERMISSIONS.CONTRACTS_CREATE), validateBody(createContractTemplateSchema), contractsController.createTemplate.bind(contractsController));
router.get('/templates/:id', requirePermission(PERMISSIONS.CONTRACTS_VIEW), validateParams(idParamSchema), contractsController.getTemplate.bind(contractsController));
router.put('/templates/:id', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), validateParams(idParamSchema), validateBody(updateContractTemplateSchema), contractsController.updateTemplate.bind(contractsController));
router.patch('/templates/:id', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), validateParams(idParamSchema), validateBody(updateContractTemplateSchema), contractsController.updateTemplate.bind(contractsController));
router.delete('/templates/:id', requirePermission(PERMISSIONS.CONTRACTS_DELETE), validateParams(idParamSchema), contractsController.deleteTemplate.bind(contractsController));

router.post('/import-draft', requirePermission(PERMISSIONS.CONTRACTS_CREATE), rateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 20,
    keyGenerator: protectedRateLimitKey,
}), uploadContractDraft, contractsController.importDraft.bind(contractsController));

router.get('/', requirePermission(PERMISSIONS.CONTRACTS_VIEW), validateQuery(contractQuerySchema), contractsController.getMany.bind(contractsController));
router.post('/', requirePermission(PERMISSIONS.CONTRACTS_CREATE), validateBody(createContractSchema), requireAccessibleDocumentLinks, contractsController.create.bind(contractsController));
router.get('/:id', requirePermission(PERMISSIONS.CONTRACTS_VIEW), requireDocumentAccess('contract'), contractsController.getById.bind(contractsController));
router.get('/:id/pdf', requirePermission(PERMISSIONS.CONTRACTS_VIEW), requireDocumentAccess('contract'), contractsController.downloadPdf.bind(contractsController));
router.post('/:id/ready-pdf', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateParams(idParamSchema), rateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 20,
    keyGenerator: protectedRateLimitKey,
}), uploadContractDraft, contractsController.uploadReadyPdf.bind(contractsController));
router.post('/:id/ready-pdf/prepare', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateParams(idParamSchema), validateBody(prepareReadyPdfSchema), contractsController.prepareReadyPdf.bind(contractsController));
router.put('/:id', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateBody(updateContractSchema), requireAccessibleDocumentLinks, contractsController.update.bind(contractsController));
router.delete('/:id', requirePermission(PERMISSIONS.CONTRACTS_DELETE), requireDocumentAccess('contract', 'delete'), contractsController.delete.bind(contractsController));
router.patch('/:id/status', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateBody(updateContractStatusSchema), contractsController.updateStatus.bind(contractsController));
router.post('/:id/send', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateBody(sendContractSchema), contractsController.send.bind(contractsController));
router.post('/:id/resend-owner', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), validateBody(resendOwnerContractSchema), contractsController.resendOwner.bind(contractsController));
router.post('/:id/sign', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), contractsController.sign.bind(contractsController));
router.post('/:id/decline', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), contractsController.decline.bind(contractsController));
router.post('/:id/save-document', requirePermission(PERMISSIONS.CONTRACTS_UPDATE), requireDocumentAccess('contract', 'edit'), contractsController.saveDocument.bind(contractsController));
router.post('/:id/create-invoice', requirePermission(PERMISSIONS.INVOICES_CREATE), requireDocumentAccess('contract', 'edit'), contractsController.createInvoice.bind(contractsController));

export default router;
