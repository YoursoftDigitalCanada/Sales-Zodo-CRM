// src/modules/ai-agent/briefing-notifier.ts
// Each morning, a notification for every rep with overdue tasks or stalled
// leads, pointing to their briefing in the AI assistant. Runs in the worker
// (or the API process when BACKGROUND_JOBS=all). Turn off with AI_DAILY_BRIEFING=off.
import { prisma } from '../../config/database';
import { getRedisClient } from '../../config/redis';
import { logger } from '../../common/utils/logger';
import { PERMISSIONS } from '../../common/constants/permissions';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import { notificationsService } from '../notifications/notifications.service';
import { OPEN_LEAD_STATUSES, STALLED_AFTER_DAYS } from './briefing.service';

const DAY = 24 * 60 * 60 * 1000;
const memorySent = new Set<string>();

async function claimDay(tenantId: string, day: string): Promise<boolean> {
    const key = `zodo:ai-agent:briefing-sent:${day}:${tenantId}`;
    const redis = getRedisClient();
    if (redis) {
        try { return (await redis.set(key, '1', 'EX', 30 * 60 * 60, 'NX')) === 'OK'; } catch { /* memory */ }
    }
    if (memorySent.has(key)) return false;
    memorySent.add(key);
    return true;
}

export async function sendDailyBriefings(now = new Date()): Promise<number> {
    const day = now.toISOString().slice(0, 10);
    const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
    const tenants = await prisma.tenant.findMany({ where: { status: { in: ['ACTIVE', 'TRIAL'] } }, select: { id: true, settings: true } });
    let sent = 0;
    for (const tenant of tenants) {
        const modules = (tenant.settings as { enabledModules?: unknown } | null)?.enabledModules;
        if (!Array.isArray(modules) || !modules.includes('ai-assistant')) continue;
        if (!(await claimDay(tenant.id, day))) continue;
        try {
            const [overdue, stalled] = await Promise.all([
                prisma.task.groupBy({
                    by: ['assignedToId'], _count: true,
                    where: { tenantId: tenant.id, assignedToId: { not: null }, status: { notIn: ['COMPLETED', 'DONE', 'CANCELLED'] }, dueDate: { lt: startOfDay } },
                }),
                prisma.lead.groupBy({
                    by: ['assignedToId'], _count: true,
                    where: { tenantId: tenant.id, assignedToId: { not: null }, status: { in: OPEN_LEAD_STATUSES }, updatedAt: { lt: new Date(now.getTime() - STALLED_AFTER_DAYS * DAY) } },
                }),
            ]);
            const counts = new Map<string, { overdue: number; stalled: number }>();
            for (const row of overdue) if (row.assignedToId) counts.set(row.assignedToId, { overdue: row._count, stalled: 0 });
            for (const row of stalled) if (row.assignedToId) counts.set(row.assignedToId, { overdue: counts.get(row.assignedToId)?.overdue || 0, stalled: row._count });
            if (!counts.size) continue;
            const employees = await prisma.employee.findMany({
                where: { tenantId: tenant.id, id: { in: [...counts.keys()] }, isActive: true },
                select: { id: true, userId: true, role: { select: { name: true, isSystemRole: true, permissions: { select: { permission: { select: { code: true } } } } } } },
            });
            for (const employee of employees) {
                const role = employee.role;
                const codes = role?.permissions.map((p) => p.permission.code) || [];
                const admin = Boolean(role?.isSystemRole && ['Owner', 'Admin'].includes(role.name));
                const canAssistant = admin || hasPermissionWithAliases(codes, PERMISSIONS.SALES_ASSISTANT_VIEW);
                const c = counts.get(employee.id)!;
                const parts = [
                    c.overdue ? `${c.overdue} overdue task${c.overdue === 1 ? '' : 's'}` : '',
                    c.stalled ? `${c.stalled} lead${c.stalled === 1 ? '' : 's'} with no update in ${STALLED_AFTER_DAYS}+ days` : '',
                ].filter(Boolean);
                await notificationsService.create({
                    userId: employee.userId,
                    tenantId: tenant.id,
                    title: 'Your sales briefing',
                    message: `${parts.join(' · ')}.`,
                    type: c.overdue ? 'WARNING' : 'INFO',
                    actionUrl: canAssistant ? '/ai/sales-assistant?briefing=1' : (c.overdue ? '/tasks' : '/leads?assignedToMe=true'),
                    actionLabel: canAssistant ? 'Open briefing' : 'Open',
                    metadata: { source: 'ai-daily-briefing', day },
                    expiresAt: new Date(now.getTime() + 2 * DAY),
                });
                sent++;
            }
        } catch (error) {
            logger.error('[AI briefing] tenant failed', { tenantId: tenant.id, error: (error as Error).message });
        }
    }
    return sent;
}

let timer: NodeJS.Timeout | null = null;

export const briefingNotifier = {
    start() {
        if (timer || (process.env.AI_DAILY_BRIEFING || '').toLowerCase() === 'off') return;
        const hour = Number(process.env.AI_BRIEFING_HOUR ?? 8);
        const tick = () => {
            const now = new Date();
            if (now.getHours() < hour || now.getHours() > hour + 3) return;
            void sendDailyBriefings(now).then((n) => {
                if (n) logger.info(`[AI briefing] sent ${n} morning briefing notification(s)`);
            }).catch((error) => logger.error('[AI briefing] run failed', { error: (error as Error).message }));
        };
        timer = setInterval(tick, 15 * 60 * 1000);
        timer.unref?.();
        setTimeout(tick, 30_000).unref?.();
    },
    stop() {
        if (timer) clearInterval(timer);
        timer = null;
    },
};
