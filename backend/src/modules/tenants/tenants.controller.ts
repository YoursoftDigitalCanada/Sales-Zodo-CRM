import { Request, Response, NextFunction } from 'express';
import { tenantsService } from './tenants.service';
import { sendSuccess, sendNoContent } from '../../common/utils/responseFormatter';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

export class TenantsController {
    private getCurrentTenantId(req: Request): string {
        const tenantId = req.context.tenantId;
        if (req.params.id && req.params.id !== tenantId) {
            throw new NotFoundError('Tenant not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        return tenantId;
    }

    async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await tenantsService.getMany(req.context.tenantId, req.query as any);
            sendSuccess(res, result.data, undefined, 200, result.meta);
        } catch (e) { next(e); }
    }

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenant = await tenantsService.getById(this.getCurrentTenantId(req));
            sendSuccess(res, tenant);
        } catch (e) { next(e); }
    }

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenant = await tenantsService.update(this.getCurrentTenantId(req), sanitizeBody(req.body));
            sendSuccess(res, tenant, 'Tenant updated');
        } catch (e) { next(e); }
    }

    async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            await tenantsService.delete(this.getCurrentTenantId(req));
            sendNoContent(res);
        } catch (e) { next(e); }
    }

    /**
     * PATCH /tenants/business-type
     * Updates the current tenant's businessType in settings.
     * Uses the authenticated employee's tenantId — no ID in URL needed.
     */
    async updateBusinessType(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const { businessType } = sanitizeBody(req.body);
            if (!businessType || typeof businessType !== 'string') {
                res.status(400).json({ success: false, message: 'businessType is required' });
                return;
            }
            const result = await tenantsService.updateBusinessType(tenantId, businessType);
            sendSuccess(res, result, 'Business type updated');
        } catch (e) { next(e); }
    }

    async getOnboarding(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await tenantsService.getOnboarding(req.context.tenantId);
            sendSuccess(res, result);
        } catch (e) { next(e); }
    }

    async completeOnboarding(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await tenantsService.completeOnboarding(req.context.tenantId, sanitizeBody(req.body));
            sendSuccess(res, result, 'Onboarding completed');
        } catch (e) { next(e); }
    }
}

export const tenantsController = new TenantsController();
