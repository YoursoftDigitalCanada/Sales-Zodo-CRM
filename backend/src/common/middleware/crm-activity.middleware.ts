import { AuditAction } from '@prisma/client';
import { type Request, type Response, type NextFunction } from 'express';
import { auditService } from '../../modules/audit/audit.service';

const TRACKED_MODULES = new Set([
  'leads', 'lead-sources', 'forms', 'clients', 'organizations', 'contacts', 'groups',
  'employees', 'roles', 'projects', 'pipeline', 'tasks', 'calendar', 'meetings',
  'invoices', 'billing', 'quotes', 'bookkeeping', 'services', 'contracts', 'proposals',
  'files', 'folders', 'documents', 'emails', 'engagement', 'support-tickets',
  'applications', 'tags', 'wallet',
]);
const READ_ONLY_ACTIONS = new Set(['preview', 'search', 'validate', 'check', 'generate', 'suggest', 'score', 'sync']);

export function classifyCrmActivity(method: string, path: string): { action: AuditAction; module: string; description: string } | null {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return null;
  const [module, ...segments] = path.replace(/^\/api\/[^/]+/, '').split('/').filter(Boolean);
  if (!TRACKED_MODULES.has(module)) return null;
  if (segments.some((segment) => READ_ONLY_ACTIONS.has(segment))) return null;

  const label = module === 'projects' || module === 'pipeline' ? 'deal'
    : module === 'clients' || module === 'organizations' ? 'organization'
      : module.endsWith('s') ? module.slice(0, -1).replace(/-/g, ' ') : module.replace(/-/g, ' ');
  const action = method === 'DELETE' ? AuditAction.DELETE
    : method === 'POST' ? AuditAction.CREATE : AuditAction.UPDATE;
  const verb = method === 'DELETE' ? 'Deleted' : method === 'POST' ? segments.length === 0 ? 'Created' : 'Submitted' : 'Updated';
  const detail = segments.filter((segment) => !segment.startsWith(':') && !/^\d+$/.test(segment) && !/^[0-9a-f-]{32,}$/i.test(segment)).join(' ').replace(/-/g, ' ');
  return { action, module, description: `${verb} ${label}${detail ? `: ${detail}` : ''}` };
}

export function trackCrmActivity(req: Request, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 300 || !req.user || !req.context?.tenantId) return;
    const originalPath = req.originalUrl.split('?')[0];
    const module = originalPath.replace(/^\/api\/[^/]+\//, '').split('/')[0];
    const routePath = typeof req.route?.path === 'string' ? req.route.path : null;
    const activity = classifyCrmActivity(req.method, routePath ? `/${module}${routePath}` : originalPath);
    if (!activity) return;
    void auditService.logWithContext(req, activity.action, activity.module, activity.description);
  });
  next();
}
