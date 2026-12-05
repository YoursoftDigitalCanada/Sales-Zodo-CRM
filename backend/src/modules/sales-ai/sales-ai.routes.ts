import { Router } from 'express';
import { z } from 'zod';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { requirePermission, requirePermissionWhen } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { salesAIController } from './sales-ai.controller';
import { REFINE_OPTIONS } from './write-email.service';

const router = Router();
const bodySchema = z.object({ body: z.object({}).passthrough() }).passthrough();
export const scoreLeadSchema = z.object({ body: z.object({
  leadId: z.string().uuid(),
  confirmUpdate: z.boolean().optional(),
}) });

const optionalId = z.string().uuid().optional();
export const writeEmailSchema = z.object({ body: z.object({
  instruction: z.string().trim().max(2000).optional(),
  refine: z.enum(REFINE_OPTIONS).optional(),
  current: z.object({ subject: z.string().max(300).optional(), body: z.string().max(20000).optional() }).optional(),
  to: z.string().trim().max(500).optional(),
  leadId: optionalId,
  clientId: optionalId,
  contactId: optionalId,
  replyTo: z.object({
    from: z.string().max(300).optional(),
    subject: z.string().max(300).optional(),
    date: z.string().max(80).optional(),
    text: z.string().max(20000).optional(),
  }).optional(),
}).refine((body) => Boolean(body.instruction || body.refine), { message: 'Tell the AI what to write.' }) });

router.use(loadEmployee);

router.post(
  '/sales-chat',
  requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
  validate(bodySchema),
  requirePermissionWhen(PERMISSIONS.PROJECTS_VIEW, (req) => Boolean(req.body.dealId || req.body.projectId)),
  salesAIController.salesChat.bind(salesAIController),
);
router.post('/score-lead', requirePermission(PERMISSIONS.LEAD_SCORING_VIEW), requirePermission(PERMISSIONS.LEADS_VIEW), validate(scoreLeadSchema), requirePermissionWhen(PERMISSIONS.LEADS_UPDATE, (req) => req.body.confirmUpdate === true), salesAIController.scoreLead.bind(salesAIController));
router.post(
  '/generate-email',
  requirePermission(PERMISSIONS.EMAIL_GENERATOR_VIEW),
  validate(bodySchema),
  requirePermissionWhen(PERMISSIONS.LEADS_VIEW, (req) => Boolean(req.body.leadId)),
  requirePermissionWhen(PERMISSIONS.PROJECTS_VIEW, (req) => Boolean(req.body.dealId || req.body.projectId)),
  requirePermissionWhen(PERMISSIONS.CLIENTS_VIEW, (req) => Boolean(req.body.clientId || req.body.accountId)),
  requirePermissionWhen(PERMISSIONS.CONTACTS_VIEW, (req) => Boolean(req.body.contactId)),
  requirePermissionWhen(PERMISSIONS.EMAILS_CREATE, (req) => req.body.storeDraft === true),
  salesAIController.generateEmail.bind(salesAIController),
);
// "Help me write" in the compose windows: anyone who can write emails.
router.post(
  '/write-email',
  requirePermission(PERMISSIONS.EMAILS_CREATE),
  validate(writeEmailSchema),
  requirePermissionWhen(PERMISSIONS.LEADS_VIEW, (req) => Boolean(req.body.leadId)),
  requirePermissionWhen(PERMISSIONS.CLIENTS_VIEW, (req) => Boolean(req.body.clientId)),
  requirePermissionWhen(PERMISSIONS.CONTACTS_VIEW, (req) => Boolean(req.body.contactId)),
  salesAIController.writeEmail.bind(salesAIController),
);
router.post(
  '/deal-insights',
  requirePermission(PERMISSIONS.DEAL_INSIGHTS_VIEW),
  requirePermission(PERMISSIONS.PROJECTS_VIEW),
  validate(bodySchema),
  requirePermissionWhen(PERMISSIONS.PROJECTS_UPDATE, (req) => req.body.confirmUpdate === true),
  salesAIController.dealInsights.bind(salesAIController),
);
router.post(
  '/summarize-activity',
  requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
  validate(bodySchema),
  requirePermissionWhen(PERMISSIONS.LEADS_VIEW, (req) => Boolean(req.body.leadId)),
  requirePermissionWhen(PERMISSIONS.PROJECTS_VIEW, (req) => Boolean(req.body.dealId || req.body.projectId)),
  requirePermissionWhen(PERMISSIONS.CLIENTS_VIEW, (req) => Boolean(req.body.clientId || req.body.accountId)),
  requirePermissionWhen(PERMISSIONS.CONTACTS_VIEW, (req) => Boolean(req.body.contactId)),
  salesAIController.summarizeActivity.bind(salesAIController),
);
router.post(
  '/follow-up-suggestions',
  requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW),
  validate(bodySchema),
  requirePermissionWhen(PERMISSIONS.LEADS_VIEW, (req) => Boolean(req.body.leadId)),
  requirePermissionWhen(PERMISSIONS.PROJECTS_VIEW, (req) => Boolean(req.body.dealId || req.body.projectId)),
  salesAIController.followUpSuggestions.bind(salesAIController),
);
router.post('/query-crm', requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW), validate(bodySchema), salesAIController.queryCRM.bind(salesAIController));

export default router;
