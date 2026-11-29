import { Router } from 'express';
import { invoicesController } from './invoices.controller';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { requireTenantModules } from '../../common/middleware/module.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireDocumentAccess, requireAccessibleDocumentLinks, requireFullDocumentAccess } from '../../common/middleware/document-access.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { createInvoiceSchema, updateInvoiceSchema, invoiceQuerySchema, invoiceIdSchema, recordInvoicePaymentSchema, updateInvoicePaymentStatusSchema } from './invoices.validators';
import { uploadMultiple, uploadSingle } from '../../common/middleware/multer.config';

const router = Router();
const requirePaymentsModule = requireTenantModules('payments');
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

router.get('/defaults', requirePermission(PERMISSIONS.INVOICES_CREATE), invoicesController.getCreationDefaults.bind(invoicesController));
router.get('/', requirePermission(PERMISSIONS.INVOICES_VIEW), validate(invoiceQuerySchema), invoicesController.getMany.bind(invoicesController));
router.post('/', requirePermission(PERMISSIONS.INVOICES_CREATE), validate(createInvoiceSchema), requireAccessibleDocumentLinks, invoicesController.create.bind(invoicesController));
router.get('/export/csv', requirePermission(PERMISSIONS.INVOICES_VIEW), validate(invoiceQuerySchema), invoicesController.exportCsv.bind(invoicesController));
router.post('/import/csv', requirePermission(PERMISSIONS.INVOICES_CREATE), requireFullDocumentAccess, uploadSingle, invoicesController.importCsv.bind(invoicesController));
router.post('/import/pdfs', requirePermission(PERMISSIONS.INVOICES_CREATE), requireFullDocumentAccess, uploadMultiple, invoicesController.importPdfs.bind(invoicesController));
router.get('/:id', requirePermission(PERMISSIONS.INVOICES_VIEW), requireDocumentAccess('invoice'), validate(invoiceIdSchema), invoicesController.getById.bind(invoicesController));
router.get('/:id/pdf', requirePermission(PERMISSIONS.INVOICES_VIEW), requireDocumentAccess('invoice'), validate(invoiceIdSchema), invoicesController.downloadPdf.bind(invoicesController));
router.post('/:id/save-document', requirePermission(PERMISSIONS.INVOICES_UPDATE), requireDocumentAccess('invoice', 'edit'), validate(invoiceIdSchema), invoicesController.saveDocument.bind(invoicesController));
router.put('/:id', requirePermission(PERMISSIONS.INVOICES_UPDATE), requireDocumentAccess('invoice', 'edit'), validate(invoiceIdSchema), validate(updateInvoiceSchema), requireAccessibleDocumentLinks, invoicesController.update.bind(invoicesController));
router.post('/:id/send', requirePermission(PERMISSIONS.INVOICES_UPDATE), requireDocumentAccess('invoice', 'edit'), validate(invoiceIdSchema), invoicesController.send.bind(invoicesController));
router.post('/:id/payments', requirePaymentsModule, requirePermission(PERMISSIONS.PAYMENTS_CREATE), requireDocumentAccess('invoice', 'edit'), validate(invoiceIdSchema), validate(recordInvoicePaymentSchema), invoicesController.recordPayment.bind(invoicesController));
router.patch('/:id/payments/:paymentId/status', requirePaymentsModule, requirePermission(PERMISSIONS.PAYMENTS_UPDATE), requireDocumentAccess('invoice', 'edit'), validate(updateInvoicePaymentStatusSchema), invoicesController.updatePaymentStatus.bind(invoicesController));
router.patch('/:id/paid', requirePaymentsModule, requirePermission(PERMISSIONS.PAYMENTS_CREATE), requirePermission(PERMISSIONS.INVOICES_MARK_PAID), requireDocumentAccess('invoice', 'edit'), validate(invoiceIdSchema), invoicesController.markAsPaid.bind(invoicesController));
router.delete('/:id', requirePermission(PERMISSIONS.INVOICES_DELETE), requireDocumentAccess('invoice', 'delete'), validate(invoiceIdSchema), invoicesController.delete.bind(invoicesController));

export default router;
