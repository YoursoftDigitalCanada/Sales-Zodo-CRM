import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../../common/errors/HttpErrors';

export function advancedCopilotEnabled(tenantId: string): boolean {
    const allowlist = (process.env.COPILOT_ADVANCED_TENANTS || '').split(',').map((value) => value.trim()).filter(Boolean);
    return Boolean(tenantId && (allowlist.includes('*') || allowlist.includes(tenantId)));
}

export function requireAdvancedCopilot(req: Request, _res: Response, next: NextFunction): void {
    if (!advancedCopilotEnabled(req.context?.tenantId)) {
        next(new ForbiddenError('Advanced assistant actions are not enabled for this workspace.'));
        return;
    }
    next();
}
