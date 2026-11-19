import { Router } from 'express';
import { z } from 'zod';
import { authenticate, loadEmployee } from '../../common/middleware/auth.middleware';
import { requirePermission } from '../../common/middleware/permission.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireDocumentAccess, requireAccessibleDocumentLinks, requireFullDocumentAccess } from '../../common/middleware/document-access.middleware';
import { requireTenantModules } from '../../common/middleware/module.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { billingController } from './billing.controller';
import { createPaymentBodySchema, updatePaymentBodySchema } from './billing.validators';

const router = Router();
const idSchema = z.object({ params: z.object({ id: z.string().uuid() }) }).passthrough();
const bodySchema = z.object({ body: z.object({}).passthrough() }).passthrough();
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);
router.use('/subscriptions', requireTenantModules('subscriptions'));
router.use('/pricing-plans', requireTenantModules('pricing-plans'));
router.use('/invoices', requireTenantModules('invoices'));
router.use('/payments', requireTenantModules('payments'));
router.use('/renewal-reminders', requireTenantModules('subscriptions'));

router.get('/subscriptions', requirePermission(PERMISSIONS.SUBSCRIPTIONS_VIEW), billingController.listSubscriptions.bind(billingController));
router.post('/subscriptions', requirePermission(PERMISSIONS.SUBSCRIPTIONS_CREATE), validate(bodySchema), requireAccessibleDocumentLinks, billingController.createSubscription.bind(billingController));
router.get('/subscriptions/:id', requirePermission(PERMISSIONS.SUBSCRIPTIONS_VIEW), requireDocumentAccess('subscription'), validate(idSchema), billingController.getSubscription.bind(billingController));
router.put('/subscriptions/:id', requirePermission(PERMISSIONS.SUBSCRIPTIONS_UPDATE), requireDocumentAccess('subscription', 'edit'), validate(idSchema), validate(bodySchema), requireAccessibleDocumentLinks, billingController.updateSubscription.bind(billingController));
router.patch('/subscriptions/:id/pause', requirePermission(PERMISSIONS.SUBSCRIPTIONS_UPDATE), requireDocumentAccess('subscription', 'edit'), validate(idSchema), billingController.pauseSubscription.bind(billingController));
router.patch('/subscriptions/:id/cancel', requirePermission(PERMISSIONS.SUBSCRIPTIONS_UPDATE), requireDocumentAccess('subscription', 'edit'), validate(idSchema), billingController.cancelSubscription.bind(billingController));
router.patch('/subscriptions/:id/reactivate', requirePermission(PERMISSIONS.SUBSCRIPTIONS_UPDATE), requireDocumentAccess('subscription', 'edit'), validate(idSchema), billingController.reactivateSubscription.bind(billingController));

router.get('/pricing-plans', requirePermission(PERMISSIONS.PRICING_PLANS_VIEW), billingController.listPricingPlans.bind(billingController));
router.post('/pricing-plans', requirePermission(PERMISSIONS.PRICING_PLANS_CREATE), validate(bodySchema), billingController.createPricingPlan.bind(billingController));
router.put('/pricing-plans/:id', requirePermission(PERMISSIONS.PRICING_PLANS_UPDATE), validate(idSchema), validate(bodySchema), billingController.updatePricingPlan.bind(billingController));

router.get('/invoices', requirePermission(PERMISSIONS.INVOICES_VIEW), billingController.listInvoices.bind(billingController));
router.post('/invoices', requirePermission(PERMISSIONS.INVOICES_CREATE), validate(bodySchema), requireAccessibleDocumentLinks, billingController.createInvoice.bind(billingController));
router.patch('/invoices/:id/sent', requirePermission(PERMISSIONS.INVOICES_UPDATE), requireDocumentAccess('invoice', 'edit'), validate(idSchema), billingController.markInvoiceSent.bind(billingController));
router.patch('/invoices/:id/paid', requireTenantModules('payments'), requirePermission(PERMISSIONS.PAYMENTS_CREATE), requirePermission(PERMISSIONS.INVOICES_MARK_PAID), requireDocumentAccess('invoice', 'edit'), validate(idSchema), validate(bodySchema), billingController.markInvoicePaid.bind(billingController));

router.get('/payments', requirePermission(PERMISSIONS.PAYMENTS_VIEW), billingController.listPayments.bind(billingController));
router.post('/payments', requirePermission(PERMISSIONS.PAYMENTS_CREATE), validate(createPaymentBodySchema), billingController.recordPayment.bind(billingController));
router.get('/payments/:id', requirePermission(PERMISSIONS.PAYMENTS_VIEW), requireDocumentAccess('payment'), validate(idSchema), billingController.getPayment.bind(billingController));
router.put('/payments/:id', requirePermission(PERMISSIONS.PAYMENTS_UPDATE), requireDocumentAccess('payment', 'edit'), validate(idSchema), validate(updatePaymentBodySchema), billingController.updatePayment.bind(billingController));
router.delete('/payments/:id', requirePermission(PERMISSIONS.PAYMENTS_DELETE), requireDocumentAccess('payment', 'delete'), validate(idSchema), billingController.voidPayment.bind(billingController));

router.post('/renewal-reminders', requirePermission(PERMISSIONS.SUBSCRIPTIONS_UPDATE), requireFullDocumentAccess, validate(bodySchema), billingController.renewalReminders.bind(billingController));

export default router;
