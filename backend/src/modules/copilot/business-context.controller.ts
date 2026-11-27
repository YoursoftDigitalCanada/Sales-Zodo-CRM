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
      sendSuccess(res, { ...current(tenant.settings), automationStatus: 'not_configured' });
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
          settings: { ...settings, businessAiContext: parsed.data } as Prisma.InputJsonObject,
        }, select: { settings: true } });
      });
      sendSuccess(res, { ...current(tenant.settings), automationStatus: 'not_configured' });
    } catch (error) { next(error); }
  },
};
