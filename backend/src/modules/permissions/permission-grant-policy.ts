import { ForbiddenError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { isLegacyRoofingDeploymentEnabled } from '../automation/legacy-automation.guard';

export interface PermissionGrantActor {
  permissionCodes: readonly string[];
  isSystemOwner: boolean;
}

export function assertPermissionGrantsAllowed(
  permissions: Array<{ id: string; code: string }>,
  actor: PermissionGrantActor | undefined,
  existingPermissionIds: readonly string[] = [],
): void {
  if (!actor) {
    throw new ForbiddenError('Permission assignment requires an authenticated administrator', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
  }

  const existing = new Set(existingPermissionIds);
  const additions = permissions.filter((permission) => !existing.has(permission.id));

  if (!isLegacyRoofingDeploymentEnabled() && additions.some((permission) => permission.code.startsWith('roof-estimator.'))) {
    throw new ForbiddenError('Roofing permissions are unavailable in this Sales CRM deployment', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
  }

  if (!actor.isSystemOwner && additions.some((permission) => !actor.permissionCodes.includes(permission.code))) {
    throw new ForbiddenError('You cannot grant permissions that you do not hold', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
  }
}
