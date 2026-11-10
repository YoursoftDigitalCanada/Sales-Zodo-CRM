import bcrypt from 'bcryptjs';
import { AuditAction, Prisma, UserStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { type CreateUserDto, type UpdateUserDto, type UserQueryDto } from './users.dto';
import { PRESENCE_WINDOW_MS, summarizePresence, type UserPresence } from './user-presence';

const tenantMembershipInclude = (tenantId: string) => ({
  employees: {
    where: { tenantId },
    select: {
      id: true,
      isActive: true,
      employmentStatus: true,
      department: true,
      position: true,
      role: {
        select: {
          id: true,
          name: true,
          isSystemRole: true,
        },
      },
    },
  },
});

export class UsersRepository {
  async getPresenceForUsers(userIds: string[], tenantId: string): Promise<Map<string, UserPresence>> {
    const result = new Map<string, UserPresence>();
    if (userIds.length === 0) return result;

    const now = new Date();
    const [sessions, lastSeen, logouts] = await Promise.all([
      prisma.refreshToken.findMany({
        where: {
          userId: { in: userIds },
          lastSeenAt: { gte: new Date(now.getTime() - PRESENCE_WINDOW_MS) },
          user: { employees: { some: { tenantId } } },
        },
        select: { id: true, userId: true, createdAt: true, lastSeenAt: true, expiresAt: true, revokedAt: true, forceLogoutAt: true },
      }),
      prisma.refreshToken.groupBy({
        by: ['userId'],
        where: { userId: { in: userIds }, user: { employees: { some: { tenantId } } } },
        _max: { lastSeenAt: true },
      }),
      prisma.auditLog.groupBy({
        by: ['userId'],
        where: { tenantId, userId: { in: userIds }, action: AuditAction.LOGOUT },
        _max: { createdAt: true },
      }),
    ]);

    const sessionsByUser = new Map<string, typeof sessions>();
    for (const session of sessions) {
      const userSessions = sessionsByUser.get(session.userId) || [];
      userSessions.push(session);
      sessionsByUser.set(session.userId, userSessions);
    }
    const lastSeenByUser = new Map(lastSeen.map((entry) => [entry.userId, entry._max.lastSeenAt]));
    const logoutByUser = new Map(logouts.map((entry) => [entry.userId, entry._max.createdAt]));
    for (const userId of userIds) {
      result.set(userId, summarizePresence(
        sessionsByUser.get(userId) || [],
        logoutByUser.get(userId) || null,
        now,
        lastSeenByUser.get(userId) || null,
      ));
    }
    return result;
  }

  async findRoleById(roleId: string, tenantId: string) {
    return prisma.role.findFirst({
      where: {
        id: roleId,
        tenantId,
      },
      select: {
        id: true,
        name: true,
        isSystemRole: true,
        permissions: { select: { permission: { select: { code: true } } } },
      },
    });
  }

  async findDefaultRole(tenantId: string) {
    return prisma.role.findFirst({
      where: {
        tenantId,
        isDefault: true,
      },
      select: {
        id: true,
        name: true,
        isSystemRole: true,
        permissions: { select: { permission: { select: { code: true } } } },
      },
    });
  }

  async createWithMembership(data: CreateUserDto, tenantId: string) {
    const hashedPassword = await bcrypt.hash(data.password || '', 10);

    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          tenantId,
          email: data.email.toLowerCase(),
          passwordHash: hashedPassword,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone || null,
          status: 'ACTIVE',
          emailVerified: true,
          employees: data.roleId
            ? {
                create: {
                  tenantId,
                  roleId: data.roleId,
                  department: data.department || null,
                  position: data.position || null,
                  isActive: true,
                },
              }
            : undefined,
          userPreferences: {
            create: {},
          },
        },
        include: tenantMembershipInclude(tenantId),
      });

      return user;
    });
  }

  async findById(id: string, tenantId: string) {
    return prisma.user.findFirst({
      where: {
        id,
        employees: {
          some: { tenantId },
        },
      },
      include: tenantMembershipInclude(tenantId),
    });
  }

  async findByEmail(email: string) {
    return prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    });
  }

  async findMany(query: UserQueryDto, tenantId: string) {
    const { page = 1, limit = 20, search, status, sortBy = 'createdAt', sortOrder = 'desc' } = query;
    const membershipWhere: Prisma.EmployeeWhereInput = {
      tenantId,
      ...(status === 'ACTIVE' ? { isActive: true } : {}),
      ...(status === 'SUSPENDED' || status === 'INACTIVE'
        ? { isActive: false, employmentStatus: status.toLowerCase() }
        : {}),
    };

    const where: Prisma.UserWhereInput = {
      employees: {
        some: membershipWhere,
      },
      ...(status === 'ACTIVE' || status === 'PENDING_VERIFICATION' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        include: tenantMembershipInclude(tenantId),
        orderBy: { [sortBy]: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    return { data, total };
  }

  async update(id: string, tenantId: string, data: UpdateUserDto) {
    await prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: {
          id,
          employees: {
            some: { tenantId },
          },
        },
        data: {
          ...(data.firstName !== undefined ? { firstName: data.firstName } : {}),
          ...(data.lastName !== undefined ? { lastName: data.lastName } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
        },
      });
      if (result.count === 0) {
        throw new Error('User not found or access denied');
      }

      if (data.department !== undefined || data.position !== undefined) {
        await tx.employee.updateMany({
          where: {
            tenantId,
            userId: id,
          },
          data: {
            ...(data.department !== undefined ? { department: data.department } : {}),
            ...(data.position !== undefined ? { position: data.position } : {}),
          },
        });
      }
    });

    return this.findById(id, tenantId);
  }

  async updateStatus(id: string, tenantId: string, status: UserStatus) {
    await prisma.$transaction(async (tx) => {
      const result = await tx.employee.updateMany({
        where: { tenantId, userId: id },
        data: {
          isActive: status === 'ACTIVE',
          employmentStatus: status.toLowerCase(),
        },
      });
      if (result.count === 0) {
        throw new Error('User not found or access denied');
      }
    });

    return this.findById(id, tenantId);
  }

  async updateRole(id: string, tenantId: string, roleId: string) {
    await prisma.employee.updateMany({
      where: {
        tenantId,
        userId: id,
      },
      data: { roleId },
    });

    return this.findById(id, tenantId);
  }

  async countActiveSystemOwners(tenantId: string): Promise<number> {
    return prisma.employee.count({
      where: {
        tenantId,
        isActive: true,
        user: { status: 'ACTIVE' },
        role: { name: 'Owner', isSystemRole: true },
      },
    });
  }

  async countActiveRoleMembers(roleId: string, tenantId: string, excludeUserId?: string): Promise<number> {
    return prisma.employee.count({
      where: {
        tenantId,
        roleId,
        isActive: true,
        user: {
          status: 'ACTIVE',
          ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
        },
      },
    });
  }

  async deactivateMembership(id: string, tenantId: string) {
    await prisma.$transaction(async (tx) => {
      const result = await tx.employee.updateMany({
        where: {
          tenantId,
          userId: id,
        },
        data: {
          isActive: false,
          employmentStatus: 'inactive',
        },
      });
      if (result.count === 0) {
        throw new Error('User not found or access denied');
      }
    });
  }
}

export const usersRepository = new UsersRepository();
