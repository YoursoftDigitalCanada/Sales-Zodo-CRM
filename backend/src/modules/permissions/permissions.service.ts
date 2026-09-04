import { permissionsRepository } from './permissions.repository';
import { toPermissionResponseDto } from './permissions.dto';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';

export class PermissionsService {
    async getAll() {
        const permissions = await permissionsRepository.findAll();
        return permissions.map(toPermissionResponseDto);
    }

    async getByModule(module: string) {
        const permissions = await permissionsRepository.findByModule(module);
        return permissions.map(toPermissionResponseDto);
    }

    async getAllModules() {
        return permissionsRepository.getAllModules();
    }

    async getRolePermissions(roleId: string, tenantId: string) {
        const permissions = await permissionsRepository.findRolePermissions(roleId, tenantId);
        if (!permissions) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }

        return permissions.map(toPermissionResponseDto);
    }

    async assignPermissionsToRole(roleId: string, tenantId: string, permissionIds: string[]) {
        const role = await permissionsRepository.findRole(roleId, tenantId);
        if (!role) {
            throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        if (role.isSystemRole) {
            throw new BadRequestError(`${role.name} permissions are managed by the system`, ErrorCodes.INVALID_INPUT);
        }

        const uniquePermissionIds = Array.from(new Set(permissionIds));
        // Validate all permission IDs exist
        if (uniquePermissionIds.length > 0) {
            const found = await permissionsRepository.findByIds(uniquePermissionIds);
            if (found.length !== uniquePermissionIds.length) {
                throw new NotFoundError('One or more permissions not found', ErrorCodes.RESOURCE_NOT_FOUND);
            }
        }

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
