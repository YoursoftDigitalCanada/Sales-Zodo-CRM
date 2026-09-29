import { Request, Response, NextFunction } from 'express';
import { rolesService } from './roles.service';
import { sendSuccess, sendCreated, sendNoContent } from '../../common/utils/responseFormatter';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import type { PermissionGrantActor } from '../permissions/permission-grant-policy';

export class RolesController {
    private getGrantActor(req: Request): PermissionGrantActor {
        return {
            permissionCodes: req.permissions || [],
            isSystemOwner: Boolean(req.employee?.role?.isSystemRole && req.employee.role.name === 'Owner'),
        };
    }

    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const role = await rolesService.create(req.context.tenantId, sanitizeBody(req.body), this.getGrantActor(req));
            sendCreated(res, role, 'Role created');
        } catch (e) { next(e); }
    }

    async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await rolesService.getMany(req.context.tenantId, req.query as any);
            sendSuccess(res, result.data, undefined, 200, result.meta);
        } catch (e) { next(e); }
    }

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const role = await rolesService.getById(req.params.id, req.context.tenantId);
            sendSuccess(res, role);
        } catch (e) { next(e); }
    }

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const role = await rolesService.update(req.params.id, req.context.tenantId, sanitizeBody(req.body), this.getGrantActor(req));
            sendSuccess(res, role, 'Role updated');
        } catch (e) { next(e); }
    }

    async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            await rolesService.delete(req.params.id, req.context.tenantId);
            sendNoContent(res);
        } catch (e) { next(e); }
    }
}

export const rolesController = new RolesController();
