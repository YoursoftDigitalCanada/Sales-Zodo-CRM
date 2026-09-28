import { NextFunction, Request, Response, Router } from 'express';
import { timelineController } from './timeline.controller';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { requireAllPermissions, requirePermission } from '../../common/middleware/permission.middleware';
import { PERMISSIONS } from '../../common/constants/permissions';
import { requireTenantModules } from '../../common/middleware/module.middleware';

const router = Router();

const ENTITY_VIEW_PERMISSIONS: Record<string, string> = {
    Lead: PERMISSIONS.LEADS_VIEW,
    Client: PERMISSIONS.CLIENTS_VIEW,
    Contact: PERMISSIONS.CONTACTS_VIEW,
    Project: PERMISSIONS.PROJECTS_VIEW,
    Task: PERMISSIONS.TASKS_VIEW,
    Invoice: PERMISSIONS.INVOICES_VIEW,
    Employee: PERMISSIONS.EMPLOYEES_VIEW,
};

const RELATED_VIEW_PERMISSIONS: Record<string, string[]> = {
    Lead: [PERMISSIONS.LEADS_VIEW, PERMISSIONS.CLIENTS_VIEW],
    Client: [
        PERMISSIONS.CLIENTS_VIEW,
        PERMISSIONS.LEADS_VIEW,
        PERMISSIONS.PROJECTS_VIEW,
        PERMISSIONS.INVOICES_VIEW,
    ],
};

const ENTITY_MODULES: Record<string, string[]> = {
    Lead: ['leads'],
    Client: ['clients'],
    Contact: ['clients'],
    Project: ['projects'],
    Task: ['tasks'],
    Invoice: ['invoices'],
    Employee: ['team'],
};

const RELATED_MODULES: Record<string, string[]> = {
    Lead: ['leads', 'clients'],
    Client: ['clients', 'leads', 'projects', 'invoices'],
};

export function requireEntityTimelineModules(req: Request, res: Response, next: NextFunction): void {
    const modules = ENTITY_MODULES[req.params.entityType];
    if (!modules) return next();
    requireTenantModules(...modules)(req, res, next);
}

export function requireRelatedTimelineModules(req: Request, res: Response, next: NextFunction): void {
    const modules = RELATED_MODULES[req.params.entityType] || ENTITY_MODULES[req.params.entityType];
    if (!modules) return next();
    requireTenantModules(...modules)(req, res, next);
}

export function requireEntityTimelinePermission(req: Request, res: Response, next: NextFunction): void {
    const permission = ENTITY_VIEW_PERMISSIONS[req.params.entityType];
    if (!permission) return next();
    void requirePermission(permission)(req, res, next);
}

export function requireRelatedTimelinePermission(req: Request, res: Response, next: NextFunction): void {
    const entityType = req.params.entityType;
    const permissions = RELATED_VIEW_PERMISSIONS[entityType]
        || (ENTITY_VIEW_PERMISSIONS[entityType] ? [ENTITY_VIEW_PERMISSIONS[entityType]] : []);
    if (permissions.length === 0) return next();
    void requireAllPermissions(permissions)(req, res, next);
}

// All timeline routes require authentication (applied globally in routes/index.ts)
// + loadEmployee for RBAC context
router.use(loadEmployee);

// GET /timeline/:entityType/:entityId/related — cross-entity timeline
router.get('/:entityType/:entityId/related', requireRelatedTimelineModules, requireRelatedTimelinePermission, (req, res, next) =>
    timelineController.getRelatedTimeline(req, res, next),
);

// GET /timeline/:entityType/:entityId — single entity timeline
router.get('/:entityType/:entityId', requireEntityTimelineModules, requireEntityTimelinePermission, (req, res, next) =>
    timelineController.getEntityTimeline(req, res, next),
);

export default router;
