import { rolesRepository } from './roles.repository';
import { CreateRoleDto, UpdateRoleDto, RoleQueryDto, toRoleResponseDto } from './roles.dto';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { isSystemRole } from '../../common/constants/roles';
import { permissionsRepository } from '../permissions/permissions.repository';
import { assertPermissionGrantsAllowed, type PermissionGrantActor } from '../permissions/permission-grant-policy';

export class RolesService {
    async create(tenantId: string, data: CreateRoleDto, actor?: PermissionGrantActor) {
        if (isSystemRole(data.name)) {
            throw new BadRequestError('System role names are reserved', ErrorCodes.INVALID_INPUT);
        }

        const normalized = await this.normalizeAndValidatePermissions(data, actor);
        const role = await rolesRepository.create(tenantId, normalized);
        const dto = toRoleResponseDto(role);

        activityLogger.log({
            tenantId, entityType: 'Role', entityId: dto.id,
            action: 'CREATE', module: 'roles',
            description: `Created role "${(role as any).name || dto.id}"`,
            metadata: { roleName: (role as any).name },
        });

        return dto;
    }

    async getById(id: string, tenantId: string) {
        const role = await rolesRepository.findById(id, tenantId);
        if (!role) throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toRoleResponseDto(role);
    }

    async getMany(tenantId: string, query: RoleQueryDto) {
        const { data, total } = await rolesRepository.findMany(tenantId, query);
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(toRoleResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async update(id: string, tenantId: string, data: UpdateRoleDto, actor?: PermissionGrantActor) {
        const existing = await rolesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);

        if (data.name && data.name !== existing.name && (existing.isSystemRole || isSystemRole(data.name))) {
            throw new BadRequestError('System role names cannot be changed or reused', ErrorCodes.INVALID_INPUT);
        }
        if (existing.isSystemRole && data.isDefault !== undefined && data.isDefault !== existing.isDefault) {
            throw new BadRequestError('System role defaults cannot be changed', ErrorCodes.INVALID_INPUT);
        }
        if (existing.isSystemRole && data.permissionIds !== undefined) {
            throw new BadRequestError(`${existing.name} permissions are managed by the system`, ErrorCodes.INVALID_INPUT);
        }

        const normalized = await this.normalizeAndValidatePermissions(
            data,
            actor,
            existing.permissions.map((rolePermission) => rolePermission.permission.id),
        );
        const role = await rolesRepository.update(id, tenantId, normalized);
        const dto = toRoleResponseDto(role);

        activityLogger.log({
            tenantId, entityType: 'Role', entityId: dto.id,
            action: 'UPDATE', module: 'roles',
            description: `Updated role "${(role as any).name || dto.id}"`,
            metadata: { updatedFields: Object.keys(data) },
        });

        return dto;
    }

    async delete(id: string, tenantId: string) {
        const existing = await rolesRepository.findById(id, tenantId);
        if (!existing) throw new NotFoundError('Role not found', ErrorCodes.RESOURCE_NOT_FOUND);

        if (existing.isSystemRole) {
            throw new BadRequestError('System roles cannot be deleted', ErrorCodes.INVALID_INPUT);
        }
        if ((existing as any)._count?.employees > 0) {
            throw new BadRequestError('Reassign this role\'s users before deleting it', ErrorCodes.INVALID_INPUT);
        }
        if (existing.isDefault) {
            throw new BadRequestError('Choose another default role before deleting this role', ErrorCodes.INVALID_INPUT);
        }

        await rolesRepository.delete(id, tenantId);

        activityLogger.log({
            tenantId, entityType: 'Role', entityId: id,
            action: 'DELETE', module: 'roles',
            description: `Deleted role "${(existing as any).name || id}"`,
        });

    }

    private async normalizeAndValidatePermissions<T extends CreateRoleDto | UpdateRoleDto>(
        data: T,
        actor?: PermissionGrantActor,
        existingPermissionIds: readonly string[] = [],
    ): Promise<T> {
        if (data.permissionIds === undefined) {
            return data;
        }

        const permissionIds = Array.from(new Set(data.permissionIds));
        let permissions: Array<{ id: string; code: string }> = [];
        if (permissionIds.length > 0) {
            permissions = await permissionsRepository.findByIds(permissionIds);
            if (permissions.length !== permissionIds.length) {
                throw new BadRequestError('One or more permissions are invalid', ErrorCodes.INVALID_INPUT);
            }
        }
        assertPermissionGrantsAllowed(permissions, actor, existingPermissionIds);

        return { ...data, permissionIds };
    }
}

export const rolesService = new RolesService();
