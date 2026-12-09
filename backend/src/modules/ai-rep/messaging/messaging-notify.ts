// Notices about messaging that go to a tenant's owners and admins (never to a lead).

import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { notificationsService } from '../../notifications/notifications.service';

const MAX_ADMINS = 5;

/** User ids of the tenant's Owner and Admin employees (a few, oldest first). */
export async function adminUserIds(tenantId: string): Promise<string[]> {
  const rows = await prisma.employee.findMany({
    where: { tenantId, isActive: true, role: { isSystemRole: true, name: { in: ['Owner', 'Admin'] } } },
    orderBy: { createdAt: 'asc' },
    take: MAX_ADMINS,
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

export async function notifyTenantAdmins(
  tenantId: string,
  n: { title: string; message: string; type?: 'INFO' | 'WARNING'; actionUrl?: string; actionLabel?: string; metadata?: Record<string, unknown> },
): Promise<void> {
  try {
    for (const userId of await adminUserIds(tenantId)) {
      await notificationsService.create({
        userId,
        tenantId,
        title: n.title,
        message: n.message,
        type: n.type ?? 'INFO',
        actionUrl: n.actionUrl ?? '/ai/sales-rep',
        actionLabel: n.actionLabel ?? 'Open AI Sales Rep',
        metadata: { source: 'ai-rep', ...(n.metadata ?? {}) },
      });
    }
  } catch (error) {
    logger.warn('[AI Rep] messaging notice failed', { tenantId, error: (error as Error).message });
  }
}
