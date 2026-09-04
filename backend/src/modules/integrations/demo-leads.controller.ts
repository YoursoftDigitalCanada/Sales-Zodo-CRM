import { NextFunction, Request, Response } from 'express';
import { demoLeadsIntegrationService } from './demo-leads.service';

export class DemoLeadsIntegrationController {
  async sync(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await demoLeadsIntegrationService.sync(req.body);
      res.status(result.created ? 201 : 200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
}

export const demoLeadsIntegrationController = new DemoLeadsIntegrationController();
