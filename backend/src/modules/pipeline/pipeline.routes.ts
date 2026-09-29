import { Router } from "express";
import { authenticate, loadEmployee } from "../../common/middleware/auth.middleware";
import { requirePermissionWhen } from "../../common/middleware/permission.middleware";
import { requireTenantModules } from "../../common/middleware/module.middleware";
import { validate } from "../../common/middleware/validate.middleware";
import { PERMISSIONS } from "../../common/constants/permissions";
import { pipelineController } from "./pipeline.controller";
import { pipelineTransitionRequestSchema } from "./pipeline.validators";

const router = Router();

router.use(authenticate);
router.use(loadEmployee);

const requireLeadModule = requireTenantModules("leads");
const requireDealModule = requireTenantModules("projects");

router.post(
  "/transition",
  validate(pipelineTransitionRequestSchema),
  (req, res, next) => req.body.entityType === "LEAD"
    ? requireLeadModule(req, res, next)
    : requireDealModule(req, res, next),
  requirePermissionWhen(PERMISSIONS.LEADS_UPDATE, (req) => req.body.entityType === "LEAD"),
  requirePermissionWhen(PERMISSIONS.PROJECTS_UPDATE, (req) => req.body.entityType === "PROJECT"),
  pipelineController.transition.bind(pipelineController),
);

export default router;
