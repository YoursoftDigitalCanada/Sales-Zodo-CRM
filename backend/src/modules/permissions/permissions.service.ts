import { permissionsRepository } from './permissions.repository';
import { toPermissionResponseDto } from './permissions.dto';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { assertPermissionGrantsAllowed, type PermissionGrantActor } from './permission-grant-policy';
import { isLegacyRoofingDeploymentEnabled } from '../automation/legacy-automation.guard';

function visibleInDeployment<T extends { code: string }>(permissions: T[]): T[] {
    return isLegacyRoofingDeploymentEnabled()
        ? permissions
        : permissions.filter((permission) => !permission.code.startsWith('roof-estimator.'));
}

export class PermissionsService {
    async getAll() {
        const permissions = await permissionsRepository.findAll();
        return visibleInDeployment(permissions).map(toPermissionResponseDto);
    }

    async getByModule(module: string) {
        const permissions = await permissionsRepository.findByModule(module);
        return visibleInDeployment(permissions).map(toPermissionResponseDto);
    }

    async getAllModules() {
        const modules = await permissionsRepository.getAllModules();
        return isLegacyRoofingDeploymentEnabled() ? modules : modules.filter((module) => module !== 'roof-estimator');
    }

    async getRolePermissions(roleId: string, tenantId: string) {
        const permissions = await permissionsRepository.findRolePermissions(roleId, tenantId);
        if (!permissions) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        return permissions.map(toPermissionResponseDto);
    }

    async assignPermissionsToRole(roleId: string, tenantId: string, permissionIds: string[], actor?: PermissionGrantActor) {
        const role = await permissionsRepository.findRole(roleId, tenantId);
        if (!role) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (role.isSystemRole) {
            throw new BadRequestError(`${role.name} permissions are managed by the system`, ErrorCodes.INVALID_INPUT);
        }

        const uniquePermissionIds = Array.from(new Set(permissionIds));
        let found: Array<{ id: string; code: string }> = [];
        // Validate all permission IDs exist
        if (uniquePermissionIds.length > 0) {
            found = await permissionsRepository.findByIds(uniquePermissionIds);
            if (found.length !== uniquePermissionIds.length) {
                throw new NotFoundError('One or more permissions not found', ErrorCodes.RESOURCE_NOT_FOUND);
            }
        }
        const existingPermissions = await permissionsRepository.findRolePermissions(roleId, tenantId);
        if (!existingPermissions) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        assertPermissionGrantsAllowed(found, actor, existingPermissions.map((permission) => permission.id));

        const permissions = await permissionsRepository.syncRolePermissions(roleId, tenantId, uniquePermissionIds);
        if (!permissions) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        activityLogger.log({
            tenantId,
            entityType: 'Role',
            entityId: roleId,
            action: 'UPDATE',
            module: 'permissions',
            description: `Updated permissions for role "${role.name}"`,
            metadata: {
                roleName: role.name,
                permissionCount: uniquePermissionIds.length,
            },
        });
        return permissions.map(toPermissionResponseDto);
    }
}

export const permissionsService = new PermissionsService();
