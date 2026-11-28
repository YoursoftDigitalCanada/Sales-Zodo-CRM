import { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

const schema = z.object({
  businessName: z.string().trim().max(160).default(''),
  description: z.string().trim().max(5000).default(''),
  services: z.string().trim().max(10000).default(''),
  idealCustomer: z.string().trim().max(3000).default(''),
  serviceArea: z.string().trim().max(2000).default(''),
  openingHours: z.string().trim().max(2000).default(''),
  frequentlyAskedQuestions: z.string().trim().max(12000).default(''),
  agentInstructions: z.string().trim().max(5000).default(''),
  escalationInstructions: z.string().trim().max(3000).default(''),
  approvedWhatsAppTemplate: z.string().trim().max(2000).default(''),
  prospectIndustries: z.string().trim().max(3000).default(''),
  prospectCompanySizes: z.string().trim().max(1000).default(''),
  prospectJobTitles: z.string().trim().max(3000).default(''),
  prospectExclusions: z.string().trim().max(3000).default(''),
  approvedClaims: z.string().trim().max(5000).default(''),
  prospectLanguage: z.string().trim().max(100).default('English'),
}).strict();

const defaults = schema.parse({});
function current(settings: unknown) {
  const value = settings && typeof settings === 'object' && !Array.isArray(settings)
    ? (settings as Record<string, unknown>).businessAiContext : undefined;
  return schema.parse({ ...defaults, ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) });
}

export const businessContextController = {
  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: req.context.tenantId }, select: { settings: true } });
      const context = current(tenant.settings);
      const settings = tenant.settings && typeof tenant.settings === 'object' && !Array.isArray(tenant.settings) ? tenant.settings as Record<string, unknown> : {};
      sendSuccess(res, { ...context, automationStatus: context.services && context.idealCustomer && context.serviceArea ? 'ready_for_drafts' : 'needs_business_context', lastUpdatedAt: settings.businessAiContextUpdatedAt || null, lastUpdatedBy: settings.businessAiContextUpdatedBy || null });
    } catch (error) { next(error); }
  },
  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) throw new BadRequestError('Invalid business context', ErrorCodes.VALIDATION_FAILED);
      const tenant = await prisma.$transaction(async (tx) => {
        const existing = await tx.tenant.findUniqueOrThrow({ where: { id: req.context.tenantId }, select: { settings: true } });
        const settings = existing.settings && typeof existing.settings === 'object' && !Array.isArray(existing.settings)
          ? existing.settings as Record<string, unknown> : {};
        return tx.tenant.update({ where: { id: req.context.tenantId }, data: {
          settings: { ...settings, businessAiContext: parsed.data, businessAiContextUpdatedAt: new Date().toISOString(), businessAiContextUpdatedBy: req.user?.userId || null } as Prisma.InputJsonObject,
        }, select: { settings: true } });
      });
      const context = current(tenant.settings);
      const settings = tenant.settings && typeof tenant.settings === 'object' && !Array.isArray(tenant.settings) ? tenant.settings as Record<string, unknown> : {};
      sendSuccess(res, { ...context, automationStatus: context.services && context.idealCustomer && context.serviceArea ? 'ready_for_drafts' : 'needs_business_context', lastUpdatedAt: settings.businessAiContextUpdatedAt || null, lastUpdatedBy: settings.businessAiContextUpdatedBy || null });
    } catch (error) { next(error); }
  },
};
