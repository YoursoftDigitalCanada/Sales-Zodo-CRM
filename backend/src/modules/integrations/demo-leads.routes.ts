import { Router } from 'express';
import { validate } from '../../common/middleware/validate.middleware';
import { demoLeadsIntegrationController } from './demo-leads.controller';
import { requireDemoLeadSignature } from './demo-leads.signature';
import { demoLeadSyncSchema } from './demo-leads.validators';

const router = Router();

router.post(
  '/',
  requireDemoLeadSignature,
  validate(demoLeadSyncSchema),
  demoLeadsIntegrationController.sync.bind(demoLeadsIntegrationController),
);

export default router;
