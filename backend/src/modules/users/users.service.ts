import crypto from 'crypto';
import { UserStatus } from '@prisma/client';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { generatePasswordResetToken } from '../../common/utils/jwt';
import { config } from '../../config';
import { DEFAULT_EMAIL_TEMPLATES } from '../settings/settings.constants';
import { settingsManager } from '../settings/settings.manager';
import { settingsRepository } from '../settings/settings.repository';
import {
  type CreateUserDto,
  type InviteUserDto,
  type InviteUserResponseDto,
  type MembershipMutationActor,
  type UpdateUserDto,
  type UserListResponseDto,
  type UserQueryDto,
  type UserResponseDto,
  toUserResponseDto,
} from './users.dto';
import { usersRepository } from './users.repository';

function interpolateTemplate(template: string, variables: Record<string, string>): string {
  return Object.entries(variables).reduce(
    (output, [key, value]) => output.replace(new RegExp(`{{${key}}}`, 'g'), value),
    template
  );
}

export class UsersService {
  private createTemporaryPassword(): string {
    return `Temp-${crypto.randomBytes(6).toString('hex')}!`;
  }

  private async sendInviteSetPasswordEmail(args: {
    tenantId: string;
    user: { id: string; email: string; firstName: string; passwordChangedAt: Date | null };
    roleName: string;
  }): Promise<boolean> {
    const settings = await settingsRepository.ensure(args.tenantId);
    const inviteTemplate = DEFAULT_EMAIL_TEMPLATES.TEAM_INVITE;
    const workspaceName = settings.tenant?.name || 'Your workspace';
    const setPasswordToken = generatePasswordResetToken({
      userId: args.user.id,
      email: args.user.email,
      passwordChangedAt: args.user.passwordChangedAt?.toISOString() || null,
    });
    const setPasswordLink = `${config.frontend.url.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(setPasswordToken)}`;
    const delivery = await tenantMailerService.sendSignupEmail({
      to: args.user.email,
      subject: interpolateTemplate(inviteTemplate.subject, {
        workspaceName,
        firstName: args.user.firstName,
        roleName: args.roleName,
        setPasswordLink,
      }),
      html: interpolateTemplate(inviteTemplate.bodyHtml, {
        workspaceName,
        firstName: args.user.firstName,
        roleName: args.roleName,
        setPasswordLink,
      }),
      text: interpolateTemplate(inviteTemplate.bodyText, {
        workspaceName,
        firstName: args.user.firstName,
        roleName: args.roleName,
        setPasswordLink,
      }),
    });

    return delivery.sent;
  }

  async create(data: CreateUserDto, tenantId: string, actor?: MembershipMutationActor): Promise<UserResponseDto> {
    await settingsManager.assertUsageWithinPlan(tenantId, 'users');

    const existing = await usersRepository.findByEmail(data.email);
    if (existing) {
      throw new BadRequestError('Email already exists', ErrorCodes.USER_EMAIL_TAKEN);
    }

    const role = data.roleId
      ? await usersRepository.findRoleById(data.roleId, tenantId)
      : await usersRepository.findDefaultRole(tenantId);
    if (!role) {
      throw new BadRequestError('Role not found');
    }
    this.assertCanAssignRole(actor, role);
    await this.assertSingleDispatcher(role.id, role.name, tenantId);

    const user = await usersRepository.createWithMembership(
      {
        ...data,
        password: data.password || this.createTemporaryPassword(),
        roleId: role.id,
      },
      tenantId
    );

    return toUserResponseDto(user);
  }

  async invite(data: InviteUserDto, tenantId: string, actor?: MembershipMutationActor): Promise<InviteUserResponseDto> {
    const existing = await usersRepository.findByEmail(data.email);
    if (existing) {
      const workspaceUser = await usersRepository.findById(existing.id, tenantId);
      if (!workspaceUser) {
        throw new BadRequestError('Email already exists', ErrorCodes.USER_EMAIL_TAKEN);
      }

      const inviteEmailSent = data.sendInviteEmail === false ? false : await this.sendInviteSetPasswordEmail({
        tenantId,
        user: workspaceUser,
        roleName: workspaceUser.employees[0]?.role?.name || 'Team Member',
      });

      return {
        user: toUserResponseDto(workspaceUser),
        inviteEmailSent,
      };
    }

    await settingsManager.assertUsageWithinPlan(tenantId, 'users');

    const role = await usersRepository.findRoleById(data.roleId, tenantId);
    if (!role) {
      throw new BadRequestError('Role not found');
    }
    this.assertCanAssignRole(actor, role);
    await this.assertSingleDispatcher(role.id, role.name, tenantId);

    const temporaryPassword = this.createTemporaryPassword();
    const firstName = data.firstName?.trim() || data.email.split('@')[0];
    const lastName = data.lastName?.trim() || '';

    const user = await usersRepository.createWithMembership(
      {
        email: data.email,
        firstName,
        lastName,
        phone: data.phone || null,
        password: temporaryPassword,
        roleId: role.id,
        department: data.department || null,
        position: data.position || null,
      },
      tenantId
    );

    let inviteEmailSent = false;

    if (data.sendInviteEmail !== false) {
      try {
        inviteEmailSent = await this.sendInviteSetPasswordEmail({
          tenantId,
          user,
          roleName: role.name,
        });
      } catch {
        inviteEmailSent = false;
      }
    }

    return {
      user: toUserResponseDto(user),
      temporaryPassword: inviteEmailSent ? undefined : temporaryPassword,
      inviteEmailSent,
    };
  }

  async getById(id: string, tenantId: string): Promise<UserResponseDto> {
    const user = await usersRepository.findById(id, tenantId);
    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    const presence = await usersRepository.getPresenceForUsers([id], tenantId);
    return toUserResponseDto(user, presence.get(id));
  }

  async getMany(query: UserQueryDto, tenantId: string): Promise<UserListResponseDto> {
    const { data, total } = await usersRepository.findMany(query, tenantId);
    const presence = await usersRepository.getPresenceForUsers(data.map((user) => user.id), tenantId);
    const page = query.page || 1;
    const limit = query.limit || 20;
    const totalPages = Math.ceil(total / limit);

    return {
      data: data.map((user) => toUserResponseDto(user, presence.get(user.id))),
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  async update(id: string, tenantId: string, data: UpdateUserDto): Promise<UserResponseDto> {
    const existing = await usersRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    const user = await usersRepository.update(id, tenantId, data);
    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return toUserResponseDto(user);
  }

  async updateStatus(
    id: string,
    tenantId: string,
    status: UserStatus,
    actor?: MembershipMutationActor,
  ): Promise<UserResponseDto> {
    const existing = await usersRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (status === 'PENDING_VERIFICATION') {
      throw new BadRequestError('Verification status cannot be changed by a workspace administrator', ErrorCodes.INVALID_INPUT);
    }
    if (status === 'ACTIVE' && existing.status !== 'ACTIVE') {
      throw new BadRequestError('This account is disabled at the platform level', ErrorCodes.INVALID_INPUT);
    }
    await this.assertCanModifyMembership(actor, existing, tenantId, status !== 'ACTIVE');

    const user = await usersRepository.updateStatus(id, tenantId, status);
    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return toUserResponseDto(user);
  }

  async updateRole(
    id: string,
    tenantId: string,
    roleId: string,
    actor?: MembershipMutationActor,
  ): Promise<UserResponseDto> {
    const role = await this.assertRoleAssignmentAllowed(roleId, tenantId, actor, id);

    const user = await usersRepository.updateRole(id, tenantId, role.id);
    if (!user) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return toUserResponseDto(user);
  }

  async delete(id: string, tenantId: string, actor?: MembershipMutationActor): Promise<void> {
    await this.assertMembershipRemovalAllowed(id, tenantId, actor);

    await usersRepository.deactivateMembership(id, tenantId);
  }

  async assertRoleAssignmentAllowed(
    roleId: string,
    tenantId: string,
    actor?: MembershipMutationActor,
    targetUserId?: string,
  ) {
    const role = await usersRepository.findRoleById(roleId, tenantId);
    if (!role) {
      throw new BadRequestError('Role not found');
    }

    const existing = targetUserId
      ? await usersRepository.findById(targetUserId, tenantId)
      : null;
    const currentRoleId = existing?.employees[0]?.role?.id;
    const changesRole = currentRoleId !== role.id;

    if (changesRole) {
      this.assertCanAssignRole(actor, role);
      if (existing) {
        await this.assertCanModifyMembership(actor, existing, tenantId, true);
      }
    }

    await this.assertSingleDispatcher(role.id, role.name, tenantId, targetUserId);
    return role;
  }

  async assertMembershipRemovalAllowed(
    userId: string,
    tenantId: string,
    actor?: MembershipMutationActor,
  ): Promise<void> {
    const existing = await usersRepository.findById(userId, tenantId);
    if (!existing) {
      throw new NotFoundError('User not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    await this.assertCanModifyMembership(actor, existing, tenantId, true);
  }

  private isSystemOwner(actor?: MembershipMutationActor): boolean {
    return Boolean(actor?.role?.isSystemRole && actor.role.name === 'Owner');
  }

  private isSystemAdministrator(actor?: MembershipMutationActor): boolean {
    return Boolean(actor?.role?.isSystemRole && ['Owner', 'Admin'].includes(actor.role.name));
  }

  private assertCanAssignRole(
    actor: MembershipMutationActor | undefined,
    role: { name: string; isSystemRole?: boolean; permissions?: Array<{ permission: { code: string } }> },
  ): void {
    if (role.isSystemRole && ['Owner', 'Admin'].includes(role.name) && !this.isSystemOwner(actor)) {
      throw new ForbiddenError(
        'Only the workspace owner can assign Owner or Admin roles',
        ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS,
      );
    }

    if (this.isSystemAdministrator(actor)) return;

    const grants = role.permissions;
    if (!Array.isArray(grants) || !Array.isArray(actor?.permissions)) {
      throw new ForbiddenError(
        'Role assignment could not be verified',
        ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS,
      );
    }
    const actorGrants = new Set(actor.permissions);
    if (grants.some(({ permission }) => !actorGrants.has(permission.code))) {
      throw new ForbiddenError(
        'You cannot assign a role with permissions you do not hold',
        ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS,
      );
    }
  }

  private async assertCanModifyMembership(
    actor: MembershipMutationActor | undefined,
    user: Awaited<ReturnType<typeof usersRepository.findById>>,
    tenantId: string,
    removesCurrentAccess: boolean,
  ): Promise<void> {
    const membership = user?.employees[0];
    const role = membership?.role;
    if (!role) return;

    if (role.isSystemRole && ['Owner', 'Admin'].includes(role.name) && !this.isSystemOwner(actor)) {
      throw new ForbiddenError(
        'Only the workspace owner can change an Owner or Admin account',
        ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS,
      );
    }

    if (removesCurrentAccess && role.isSystemRole && role.name === 'Owner' && membership.isActive) {
      const ownerCount = await usersRepository.countActiveSystemOwners(tenantId);
      if (ownerCount <= 1) {
        throw new BadRequestError('The workspace must keep at least one active Owner', ErrorCodes.INVALID_INPUT);
      }
    }
  }

  private async assertSingleDispatcher(
    roleId: string,
    roleName: string,
    tenantId: string,
    excludeUserId?: string,
  ): Promise<void> {
    if (roleName !== 'Lead Dispatcher') return;

    const existingDispatchers = await usersRepository.countActiveRoleMembers(roleId, tenantId, excludeUserId);
    if (existingDispatchers > 0) {
      throw new BadRequestError(
        'Only one active Lead Dispatcher can be assigned per workspace',
        ErrorCodes.INVALID_INPUT,
      );
    }
  }
}

export const usersService = new UsersService();
