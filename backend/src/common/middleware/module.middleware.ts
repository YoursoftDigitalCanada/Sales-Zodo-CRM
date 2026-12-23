// src/common/middleware/module.middleware.ts
// ============================================================================
// MODULE GUARD MIDDLEWARE — Tenant-Aware Module Enforcement
//
// Checks if the requested module is enabled for the tenant before allowing
// route access. Returns 403 if the module is disabled.
//
// Prerequisites:
//   - tenantContext middleware must run BEFORE moduleGuard
//   - req.tenant must be populated with the tenant object (including settings)
//
// Usage in routes:
//   protectedRouter.use(moduleGuard);  // applies globally to all routes
// ============================================================================

import { Request, Response, NextFunction } from 'express';
import { ForbiddenError } from '../errors/HttpErrors';
import { ErrorCodes } from '../errors/errorCodes';
import { ROUTE_MODULE_MAP, CORE_MODULES } from '../constants/modules.guard';
import { logger } from '../utils/logger';
import {
    isLegacyRoofingDeploymentEnabled,
    LEGACY_ROOFING_AUTOMATION_MODULE,
    LEGACY_ROOFING_PRODUCT_MODULES,
} from '../../modules/automation/legacy-automation.guard';

/**
 * Tenant settings shape for module configuration.
 */
interface TenantModuleSettings {
    enabledModules?: string[];
    [key: string]: any;
}

/**
 * Extracts the route prefix from the request path.
 * Handles paths like /api/v1/leads/123 → "leads"
 */
function extractRoutePrefix(req: Request): string | null {
    // req.baseUrl + req.path gives the full path relative to the app
    // but inside the protectedRouter, req.path starts at the module level
    // We need the first segment of the path within the protected router
    const fullPath = req.originalUrl;

    // Match: /api/v1/<prefix>/...
    const match = fullPath.match(/\/api\/v\d+\/([^/?]+)/);
    return match ? match[1] : null;
}

function getEnabledModules(req: Request): string[] | null {
    const settings = req.tenant?.settings as TenantModuleSettings | null | undefined;
    if (
        !settings
        || !Array.isArray(settings.enabledModules)
        || !settings.enabledModules.every((moduleSlug) => typeof moduleSlug === 'string')
    ) {
        return null;
    }

    return settings.enabledModules as string[];
}

const OWN_ACCESS_CONTEXT_PATH = /^\/api\/v\d+\/permissions\/current\/?$/;

/** GET /api/v1/permissions/current, ignoring the query string. */
export function isOwnAccessContextRequest(req: Request): boolean {
    if (req.method !== 'GET') return false;
    const path = String(req.originalUrl || '').split('?')[0];
    return OWN_ACCESS_CONTEXT_PATH.test(path);
}

function moduleDisabled(message: string): ForbiddenError {
    return new ForbiddenError(message, ErrorCodes.MODULE_DISABLED);
}

function hasTrustedTenantContext(req: Request): boolean {
    return Boolean(
        req.context?.tenantId
        && req.tenant?.id
        && req.context.tenantId === req.tenant.id,
    );
}

/**
 * Roofing sub-resources require both a roofing deployment and the tenant's
 * explicit roofing module grant. Legacy boolean flags do not satisfy it.
 */
export function requireExplicitRoofingModule(
    req: Request,
    _res: Response,
    next: NextFunction,
): void {
    try {
        const enabledModules = getEnabledModules(req);
        if (
            !hasTrustedTenantContext(req)
            || !isLegacyRoofingDeploymentEnabled()
            || !enabledModules?.includes(LEGACY_ROOFING_AUTOMATION_MODULE)
        ) {
            throw moduleDisabled('This roofing workflow module is not enabled for this organization.');
        }

        next();
    } catch (error) {
        next(error);
    }
}

/** Require every named tenant module for routes that expose multiple resources. */
export function requireTenantModules(...requiredModules: string[]) {
    return (req: Request, _res: Response, next: NextFunction): void => {
        try {
            const enabledModules = getEnabledModules(req);
            if (!hasTrustedTenantContext(req) || !enabledModules) {
                throw moduleDisabled('Tenant module context is unavailable.');
            }
            const missing = requiredModules.find((moduleSlug) => !enabledModules.includes(moduleSlug));
            if (missing) {
                throw moduleDisabled(`The "${missing}" module is not enabled for your organization.`);
            }
            next();
        } catch (error) {
            next(error);
        }
    };
}

/**
 * Module Guard Middleware
 *
 * Checks if the route's module is enabled for the current tenant.
 * Core modules (dashboard, auth, settings, etc.) always pass through.
 * Optional modules are checked against tenant.settings.enabledModules.
 */
export function moduleGuard(
    req: Request,
    res: Response,
    next: NextFunction
): void {
    try {
        const routePrefix = extractRoutePrefix(req);
        const tenant = req.tenant;

        if (
            !tenant
            || !req.context?.tenantId
            || req.context.tenantId !== tenant.id
        ) {
            logger.warn('moduleGuard: trusted tenant context not available', {
                path: req.originalUrl,
                userId: req.user?.userId,
                contextTenantId: req.context?.tenantId,
                loadedTenantId: req.tenant?.id,
            });
            throw moduleDisabled('Tenant module context is unavailable.');
        }

        // The signed-in user's own access context must load on every plan (NEW-069): it is
        // how a session learns its workspace gained or lost modules. Only this exact GET is
        // exempt; every other /permissions route stays behind the team module.
        if (isOwnAccessContextRequest(req)) {
            return next();
        }

        // moduleGuard only runs in the protected tenant router. If a path
        // cannot be classified, it must not bypass module enforcement.
        if (!routePrefix) {
            logger.warn('moduleGuard: route prefix could not be resolved', {
                path: req.originalUrl,
                tenantId: req.context.tenantId,
            });
            throw moduleDisabled('Module access could not be verified.');
        }

        // Core modules are always enabled — skip the check
        if ((CORE_MODULES as readonly string[]).includes(routePrefix)) {
            return next();
        }

        // Find the module slug for this route
        const moduleSlugs = ROUTE_MODULE_MAP[routePrefix];

        // Every protected prefix must be deliberately classified as core or
        // optional so new mounts cannot silently bypass module checks.
        if (!moduleSlugs || moduleSlugs.length === 0) {
            logger.warn('moduleGuard: protected route has no module mapping', {
                routePrefix,
                path: req.originalUrl,
                tenantId: req.context.tenantId,
            });
            throw moduleDisabled('Module access could not be verified.');
        }

        if (
            moduleSlugs.some((moduleSlug) => LEGACY_ROOFING_PRODUCT_MODULES.has(moduleSlug))
            && !isLegacyRoofingDeploymentEnabled()
        ) {
            logger.info('Legacy roofing module access blocked in Sales CRM deployment', {
                routePrefix,
                path: req.originalUrl,
                userId: req.user?.userId,
                acceptedModules: moduleSlugs,
            });
            return next(new ForbiddenError(
                'This legacy workflow module is not enabled for this deployment.',
                ErrorCodes.MODULE_DISABLED,
            ));
        }

        const enabledModules = getEnabledModules(req);
        if (!enabledModules) {
            logger.warn('moduleGuard: tenant module configuration is missing or invalid', {
                routePrefix,
                path: req.originalUrl,
                tenantId: req.context.tenantId,
            });
            throw moduleDisabled('Module access could not be verified for this organization.');
        }

        // Check if the module is enabled
        const isEnabled = moduleSlugs.some((moduleSlug) => enabledModules.includes(moduleSlug));

        if (!isEnabled) {
            logger.info('Module access blocked — not enabled for tenant', {
                tenantId: tenant.id,
                tenantSlug: tenant.slug,
                module: moduleSlugs[0],
                acceptedModules: moduleSlugs,
                routePrefix,
                path: req.originalUrl,
                userId: req.user?.userId,
            });

            throw new ForbiddenError(
                `The "${moduleSlugs[0]}" module is not enabled for your organization. Contact your administrator to enable it.`,
                ErrorCodes.MODULE_DISABLED
            );
        }

        next();
    } catch (error) {
        next(error);
    }
}
