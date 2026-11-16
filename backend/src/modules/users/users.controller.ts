import { Request, Response, NextFunction } from 'express';
import { AuditAction } from '@prisma/client';
import { sendCreated, sendNoContent, sendSuccess } from '../../common/utils/responseFormatter';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { auditService } from '../audit/audit.service';
import { usersService } from './users.service';
import { prisma } from '../../config/database';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

export class UsersController {
  private getActor(req: Request) {
    return {
      employeeId: req.employee?.id,
      permissions: req.permissions || [],
      role: req.employee?.role
        ? {
            name: req.employee.role.name,
            isSystemRole: req.employee.role.isSystemRole,
          }
        : null,
    };
  }

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await usersService.create(sanitizeBody(req.body), req.context.tenantId, this.getActor(req));
      await auditService.logWithContext(req, AuditAction.CREATE, 'users', `Created user ${user.email}`);
      sendCreated(res, user, 'User created successfully');
    } catch (error) {
      next(error);
    }
  }

  async invite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await usersService.invite(sanitizeBody(req.body), req.context.tenantId, this.getActor(req));
      await auditService.logWithContext(req, AuditAction.CREATE, 'users', `Invited user ${result.user.email}`);
      sendCreated(res, result, 'User invited successfully');
    } catch (error) {
      next(error);
    }
  }

  async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await usersService.getMany(req.query as any, req.context.tenantId);
      sendSuccess(res, result.data, undefined, 200, result.meta);
    } catch (error) {
      next(error);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await usersService.getById(req.params.id, req.context.tenantId);
      sendSuccess(res, user);
    } catch (error) {
      next(error);
    }
  }

  async getSessionHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const role = req.employee?.role;
      if (!role?.isSystemRole || !['Owner', 'Admin'].includes(role.name)) {
        throw new ForbiddenError('Only workspace owners and admins can view session history', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
      }
      await usersService.getById(req.params.id, req.context.tenantId);
      const page = Math.max(1, Math.min(10000, Number(req.query.page) || 1));
      const limit = 25;
      const where = {
        tenantId: req.context.tenantId,
        userId: req.params.id,
        module: 'auth',
        action: { in: [AuditAction.LOGIN, AuditAction.LOGOUT] },
      };
      const [events, total] = await Promise.all([
        prisma.auditLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit, select: { id: true, action: true, description: true, entityId: true, createdAt: true, ipAddress: true, userAgent: true, newValues: true } }),
        prisma.auditLog.count({ where }),
      ]);
      sendSuccess(res, events, undefined, 200, { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page * limit < total, hasPrevPage: page > 1 });
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await usersService.update(req.params.id, req.context.tenantId, sanitizeBody(req.body));
      await auditService.logWithContext(req, AuditAction.UPDATE, 'users', `Updated user ${user.email}`);
      sendSuccess(res, user, 'User updated successfully');
    } catch (error) {
      next(error);
    }
  }

  async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await usersService.updateStatus(req.params.id, req.context.tenantId, req.body.status, this.getActor(req));
      await auditService.logWithContext(req, AuditAction.UPDATE, 'users', `Updated user status for ${user.email}`);
      sendSuccess(res, user, 'User status updated');
    } catch (error) {
      next(error);
    }
  }

  async updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await usersService.updateRole(req.params.id, req.context.tenantId, req.body.roleId, this.getActor(req));
      await auditService.logWithContext(req, AuditAction.PERMISSION_CHANGE, 'users', `Updated role for ${user.email}`);
      sendSuccess(res, user, 'User role updated');
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await usersService.delete(req.params.id, req.context.tenantId, this.getActor(req));
      await auditService.logWithContext(req, AuditAction.DELETE, 'users', `Removed user ${req.params.id} from workspace`);
      sendNoContent(res);
    } catch (error) {
      next(error);
    }
  }
}

export const usersController = new UsersController();
