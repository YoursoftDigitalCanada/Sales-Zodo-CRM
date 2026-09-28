import { NextFunction, Request, Response } from 'express';
import { CalendarVisibilityContext } from '../calendar/calendar.dto';
import { sendCreated, sendNoContent, sendSuccess } from '../../common/utils/responseFormatter';
import { meetingsService } from './meetings.service';

function visibilityFor(req: Request): CalendarVisibilityContext {
  const roleName = req.employee?.role?.name?.trim().toLowerCase();
  return {
    employeeId: req.context.employeeId,
    canViewAllPrivateEvents: roleName === 'owner' || roleName === 'admin' || roleName === 'manager',
  };
}

export class MeetingsController {
  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const meeting = await meetingsService.create(
        req.context.tenantId,
        req.body,
        req.user!.employeeId,
      );
      sendCreated(res, meeting, 'Meeting created');
    } catch (error) {
      next(error);
    }
  }

  async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await meetingsService.getMany(
        req.context.tenantId,
        req.query as any,
        visibilityFor(req),
      );
      sendSuccess(res, result.data, undefined, 200, result.meta);
    } catch (error) {
      next(error);
    }
  }

  async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const meeting = await meetingsService.getById(
        req.params.id,
        req.context.tenantId,
        visibilityFor(req),
      );
      sendSuccess(res, meeting);
    } catch (error) {
      next(error);
    }
  }

  async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const meeting = await meetingsService.update(
        req.params.id,
        req.context.tenantId,
        req.body,
        visibilityFor(req),
      );
      sendSuccess(res, meeting, 'Meeting updated');
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await meetingsService.delete(
        req.params.id,
        req.context.tenantId,
        visibilityFor(req),
      );
      sendNoContent(res);
    } catch (error) {
      next(error);
    }
  }
}

export const meetingsController = new MeetingsController();
