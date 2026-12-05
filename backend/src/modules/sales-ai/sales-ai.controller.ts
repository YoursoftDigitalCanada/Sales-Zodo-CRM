import { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { salesAIService } from './sales-ai.service';
import { writeEmailService } from './write-email.service';

function requestPermissions(req: Request): string[] | undefined {
  const role = req.employee?.role;
  if (role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin')) {
    return undefined;
  }
  return req.permissions || [];
}

function actorUserId(req: Request): string | undefined {
  return req.user?.userId || req.employee?.userId;
}

export class SalesAIController {
  salesChat(req: Request, res: Response, next: NextFunction) {
    salesAIService.salesChat(req.context.tenantId, sanitizeBody(req.body), actorUserId(req), requestPermissions(req)).then((data) => sendSuccess(res, data)).catch(next);
  }
  scoreLead(req: Request, res: Response, next: NextFunction) {
    salesAIService.scoreLead(req.context.tenantId, sanitizeBody(req.body), actorUserId(req)).then((data) => sendSuccess(res, data, 'Lead scored')).catch(next);
  }
  generateEmail(req: Request, res: Response, next: NextFunction) {
    salesAIService.generateEmail(req.context.tenantId, sanitizeBody(req.body), actorUserId(req)).then((data) => sendSuccess(res, data, 'Email generated')).catch(next);
  }
  writeEmail(req: Request, res: Response, next: NextFunction) {
    writeEmailService.write(req.context.tenantId, actorUserId(req), requestPermissions(req), req.body).then((data) => sendSuccess(res, data, 'Email written')).catch(next);
  }
  dealInsights(req: Request, res: Response, next: NextFunction) {
    salesAIService.dealInsights(req.context.tenantId, sanitizeBody(req.body), actorUserId(req)).then((data) => sendSuccess(res, data, 'Deal insight generated')).catch(next);
  }
  summarizeActivity(req: Request, res: Response, next: NextFunction) {
    salesAIService.summarizeActivity(req.context.tenantId, sanitizeBody(req.body), actorUserId(req)).then((data) => sendSuccess(res, data, 'Activity summarized')).catch(next);
  }
  followUpSuggestions(req: Request, res: Response, next: NextFunction) {
    salesAIService.followUpSuggestions(req.context.tenantId, sanitizeBody(req.body), actorUserId(req)).then((data) => sendSuccess(res, data, 'Follow-up suggestions generated')).catch(next);
  }
  queryCRM(req: Request, res: Response, next: NextFunction) {
    salesAIService.queryCRM(req.context.tenantId, sanitizeBody(req.body), actorUserId(req), requestPermissions(req)).then((data) => sendSuccess(res, data, 'CRM query complete')).catch(next);
  }
}

export const salesAIController = new SalesAIController();
