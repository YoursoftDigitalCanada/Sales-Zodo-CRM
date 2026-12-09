// /ai-rep/reports - the Results tab. Business-wide numbers: an owner or admin only (a rep sees his own leads elsewhere).
// The tenant always comes from the session; the date range is the only input and is validated.

import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { BadRequestError, ForbiddenError } from '../../../common/errors/HttpErrors';
import { CopilotAccess } from '../../copilot/copilot-permission.guard';
import { getResults } from './reports.service';
import { getReportSettings, saveReportSettings } from './reports.settings';

const rangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date like 2026-12-01').optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date like 2026-12-31').optional(),
    days: z.coerce.number().int().min(1).max(366).optional(),
  })
  .strict();

function isAdmin(req: Request): boolean {
  const role = req.employee?.role as { isSystemRole?: boolean; name?: string } | undefined;
  return Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));
}

function requireAdmin(req: Request): void {
  if (!isAdmin(req)) throw new ForbiddenError('Only an owner or admin can see the results.');
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

export const reportsController = {
  results: wrap(async (req, res) => {
    requireAdmin(req);
    const parsed = rangeSchema.safeParse(req.query);
    if (!parsed.success) throw new BadRequestError(parsed.error.issues.map((i) => `${i.path.join('.') || 'query'}: ${i.message}`).join('; '));
    const { tenantId } = new CopilotAccess(req);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data: await getResults(tenantId, parsed.data) });
  }),

  getSettings: wrap(async (req, res) => {
    requireAdmin(req);
    const { tenantId } = new CopilotAccess(req);
    res.json({ success: true, data: { settings: await getReportSettings(tenantId) } });
  }),

  saveSettings: wrap(async (req, res) => {
    requireAdmin(req);
    const { tenantId } = new CopilotAccess(req);
    res.json({ success: true, data: { settings: await saveReportSettings(tenantId, req.user!.userId, req.body) } });
  }),
};
