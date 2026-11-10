import { Router } from 'express';
import { leadsController } from './leads.controller';
import {
  authenticate,
  loadEmployee,
} from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { requireAccessibleLead } from '../../common/middleware/entity-access.middleware';
import {
  requirePermission,
  requireAnyPermission,
  requirePermissionForBodyFields,
  requirePermissionWhen,
} from '../../common/middleware/permission.middleware';
import { requireLegacyRoofingModule } from '../../common/middleware/legacy-roofing-module.middleware';
import { requireExplicitRoofingModule } from '../../common/middleware/module.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import {
  createLeadSchema,
  updateLeadSchema,
  leadQuerySchema,
  leadIdSchema,
  leadActivitiesQuerySchema,
  leadStatusUpdateSchema,
  convertLeadSchema,
  bulkAssignSchema,
  assignLeadSchema,
  bulkStatusSchema,
  pipelineQuerySchema,
  setEstimationMethodSchema,
  checkDuplicatesSchema,
  mergeLeadsSchema,
  importLeadsSchema,
} from './leads.validators';
import { inspectionsController } from './inspections.controller';
import {
  createInspectionForLeadSchema,
  updateInspectionForLeadSchema,
  inspectionIdForLeadSchema,
  inspectionListForLeadSchema,
} from './inspections.validators';
import { insuranceClaimsController } from './insurance-claims.controller';
import { uploadLeadImportPreview } from './lead-import-upload.middleware';
import { uploadRateLimiter } from '../../common/middleware/rateLimiter.middleware';
import {
  createInsuranceClaimSchema,
  updateInsuranceClaimSchema,
  insuranceClaimIdSchema,
  insuranceClaimListSchema,
} from './insurance-claims.validators';

const router = Router();

// All routes require authentication and employee context
router.use(authenticate);
router.use(loadEmployee);
router.use(loadDataAccess);

/**
 * @swagger
 * /leads:
 *   get:
 *     summary: Get leads with filters and pagination
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/PageParam'
 *       - $ref: '#/components/parameters/LimitParam'
 *       - $ref: '#/components/parameters/SearchParam'
 *       - name: status
 *         in: query
 *         schema:
 *           type: string
 *           enum: [NEW, CONTACTED, QUALIFIED, PROPOSAL, NEGOTIATION, WON, LOST]
 *       - name: temperature
 *         in: query
 *         schema:
 *           type: string
 *           enum: [COLD, WARM, HOT]
 *       - name: assignedToId
 *         in: query
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: List of leads
 */
router.get(
  '/',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(leadQuerySchema),
  leadsController.getMany.bind(leadsController)
);

/**
 * @swagger
 * /leads/pipeline:
 *   get:
 *     summary: Get leads grouped by status (pipeline view)
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.get(
  '/pipeline',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(pipelineQuerySchema),
  leadsController.getPipeline.bind(leadsController)
);

/**
 * @swagger
 * /leads/statistics:
 *   get:
 *     summary: Get lead statistics
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.get(
  '/statistics',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  leadsController.getStatistics.bind(leadsController)
);

/**
 * @swagger
 * /leads:
 *   post:
 *     summary: Create a new lead
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - firstName
 *               - lastName
 *             properties:
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               phone:
 *                 type: string
 *               companyName:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [NEW, CONTACTED, QUALIFIED, PROPOSAL, NEGOTIATION, WON, LOST]
 *               temperature:
 *                 type: string
 *                 enum: [COLD, WARM, HOT]
 *     responses:
 *       201:
 *         description: Lead created
 */
router.post(
  '/',
  requirePermission(PERMISSIONS.LEADS_CREATE),
  requirePermissionForBodyFields(PERMISSIONS.LEADS_ASSIGN, ['assignedToId', 'leadOwnerEmployeeId']),
  validate(createLeadSchema),
  leadsController.create.bind(leadsController)
);

/**
 * @swagger
 * /leads/bulk/assign:
 *   post:
 *     summary: Bulk assign leads
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/bulk/assign',
  requirePermission(PERMISSIONS.LEADS_ASSIGN),
  validate(bulkAssignSchema),
  leadsController.bulkAssign.bind(leadsController)
);

/**
 * @swagger
 * /leads/bulk/status:
 *   post:
 *     summary: Bulk update lead status
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/bulk/status',
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(bulkStatusSchema),
  leadsController.bulkUpdateStatus.bind(leadsController)
);

/**
 * @swagger
 * /leads/import:
 *   post:
 *     summary: Import leads
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/import/preview',
  requirePermission(PERMISSIONS.LEADS_IMPORT),
  uploadRateLimiter,
  uploadLeadImportPreview,
  leadsController.previewImport.bind(leadsController),
);

router.post(
  '/import',
  requirePermission(PERMISSIONS.LEADS_IMPORT),
  requirePermissionWhen(
    PERMISSIONS.LEADS_ASSIGN,
    (req) => Array.isArray(req.body?.leads) && req.body.leads.some(
      (lead: unknown) => Boolean(
        lead
        && typeof lead === 'object'
        && Object.prototype.hasOwnProperty.call(lead, 'assignedToId')
      ),
    ),
  ),
  validate(importLeadsSchema),
  leadsController.import.bind(leadsController)
);

/**
 * @swagger
 * /leads/export:
 *   post:
 *     summary: Export leads
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/export',
  requirePermission(PERMISSIONS.LEADS_EXPORT),
  leadsController.export.bind(leadsController)
);

/**
 * @swagger
 * /leads/check-duplicates:
 *   post:
 *     summary: Check for duplicate leads before creation
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/check-duplicates',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(checkDuplicatesSchema),
  leadsController.checkDuplicates.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}:
 *   get:
 *     summary: Get lead by ID
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/IdParam'
 */
router.get(
  '/:id',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(leadIdSchema),
  requireAccessibleLead(),
  leadsController.getById.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/activities:
 *   get:
 *     summary: Get lead activities
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.get(
  '/:id/activities',
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(leadIdSchema),
  validate(leadActivitiesQuerySchema),
  requireAccessibleLead(),
  leadsController.getActivities.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}:
 *   put:
 *     summary: Update lead
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.put(
  '/:id',
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  requirePermissionForBodyFields(PERMISSIONS.LEADS_ASSIGN, ['assignedToId', 'leadOwnerType', 'leadOwnerEmployeeId']),
  validate(leadIdSchema),
  validate(updateLeadSchema),
  requireAccessibleLead(),
  leadsController.update.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/status:
 *   patch:
 *     summary: Update lead status
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.patch(
  '/:id/status',
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(leadIdSchema),
  validate(leadStatusUpdateSchema),
  requireAccessibleLead(),
  leadsController.updateStatus.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/assign:
 *   patch:
 *     summary: Assign lead to employee
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.patch(
  '/:id/assign',
  requirePermission(PERMISSIONS.LEADS_ASSIGN),
  validate(leadIdSchema),
  validate(assignLeadSchema),
  requireAccessibleLead(),
  leadsController.assign.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/estimation-method:
 *   patch:
 *     summary: Set estimation method for a qualified lead
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/IdParam'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - estimationMethod
 *             properties:
 *               estimationMethod:
 *                 type: string
 *                 enum: [PHYSICAL_INSPECTION, AI_ESTIMATION, BOTH]
 */
router.patch(
  '/:id/estimation-method',
  requireLegacyRoofingModule,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(setEstimationMethodSchema),
  requireAccessibleLead(),
  leadsController.setEstimationMethod.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/convert:
 *   post:
 *     summary: Convert lead to client
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/:id/convert',
  requirePermission(PERMISSIONS.LEADS_CONVERT),
  validate(convertLeadSchema),
  requireAccessibleLead(),
  leadsController.convert.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}:
 *   delete:
 *     summary: Delete lead
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.LEADS_DELETE),
  validate(leadIdSchema),
  requireAccessibleLead(),
  leadsController.delete.bind(leadsController)
);

/**
 * @swagger
 * /leads/{id}/merge:
 *   post:
 *     summary: Merge a source lead into this target lead
 *     tags: [Leads]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/:id/merge',
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(mergeLeadsSchema),
  requireAccessibleLead(),
  leadsController.merge.bind(leadsController)
);

// ============================================
// INSPECTION SUB-RESOURCE ROUTES
// ============================================

/**
 * GET /leads/inspections/all
 * Get all inspections across all leads (must be before /:leadId routes)
 */
router.get(
  '/inspections/all',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_VIEW),
  inspectionsController.getAll.bind(inspectionsController)
);

/**
 * GET /leads/:leadId/inspections
 * Get all inspections for a lead
 */
router.get(
  '/:leadId/inspections',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(inspectionListForLeadSchema),
  requireAccessibleLead('leadId'),
  inspectionsController.getByLeadId.bind(inspectionsController)
);

/**
 * POST /leads/:leadId/inspections
 * Create a new inspection
 */
router.post(
  '/:leadId/inspections',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(createInspectionForLeadSchema),
  requireAccessibleLead('leadId'),
  inspectionsController.createForLead.bind(inspectionsController)
);

/**
 * GET /leads/:leadId/inspections/:inspectionId
 * Get a specific inspection
 */
router.get(
  '/:leadId/inspections/:inspectionId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(inspectionIdForLeadSchema),
  requireAccessibleLead('leadId'),
  inspectionsController.getById.bind(inspectionsController)
);

/**
 * PUT /leads/:leadId/inspections/:inspectionId
 * Update an inspection
 */
router.put(
  '/:leadId/inspections/:inspectionId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(updateInspectionForLeadSchema),
  requireAccessibleLead('leadId'),
  inspectionsController.update.bind(inspectionsController)
);

/**
 * DELETE /leads/:leadId/inspections/:inspectionId
 * Delete an inspection
 */
router.delete(
  '/:leadId/inspections/:inspectionId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_DELETE),
  validate(inspectionIdForLeadSchema),
  requireAccessibleLead('leadId'),
  inspectionsController.delete.bind(inspectionsController)
);

// ============================================
// INSURANCE CLAIM SUB-RESOURCE ROUTES
// ============================================

router.get(
  '/:leadId/insurance-claims',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(insuranceClaimListSchema),
  requireAccessibleLead('leadId'),
  insuranceClaimsController.getByLeadId.bind(insuranceClaimsController)
);

router.post(
  '/:leadId/insurance-claims',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(createInsuranceClaimSchema),
  requireAccessibleLead('leadId'),
  insuranceClaimsController.create.bind(insuranceClaimsController)
);

router.get(
  '/:leadId/insurance-claims/:claimId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_VIEW),
  validate(insuranceClaimIdSchema),
  requireAccessibleLead('leadId'),
  insuranceClaimsController.getById.bind(insuranceClaimsController)
);

router.put(
  '/:leadId/insurance-claims/:claimId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_UPDATE),
  validate(updateInsuranceClaimSchema),
  requireAccessibleLead('leadId'),
  insuranceClaimsController.update.bind(insuranceClaimsController)
);

router.delete(
  '/:leadId/insurance-claims/:claimId',
  requireExplicitRoofingModule,
  requirePermission(PERMISSIONS.LEADS_DELETE),
  validate(insuranceClaimIdSchema),
  requireAccessibleLead('leadId'),
  insuranceClaimsController.delete.bind(insuranceClaimsController)
);

export default router;
