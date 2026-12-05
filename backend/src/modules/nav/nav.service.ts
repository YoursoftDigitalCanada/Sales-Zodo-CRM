import type { Request } from 'express';
import { TaskStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { PERMISSIONS } from '../../common/constants/permissions';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import { ROUTE_MODULE_MAP } from '../../common/constants/modules.guard';
import {
    buildLeadAccessWhere,
    buildTaskAccessWhere,
    mergeWhereWithAccess,
} from '../../common/access/data-access';
import { notificationsService } from '../notifications/notifications.service';
import { supportTicketsService } from '../support-tickets/support-tickets.service';
import { mailAccountsRepository } from '../emails/mail-accounts.repository';

/**
 * Every count the workspace menu shows, in one request. The shell used to pull
 * 200 tasks, 200 emails, 20 leads, every conversation and every leave request
 * on each page just to count them; these are COUNT queries instead.
 * Each source keeps the permission, module and data-access rules of the
 * endpoint it replaces.
 */
export type NavBadgeSource = 'tasks' | 'leads' | 'emails' | 'chat' | 'support' | 'notifications' | 'leave';

export interface NavBadges {
    tasksPending?: number;
    leadsRecent?: boolean;
    emailsUnread?: number;
    chatUnread?: number;
    ticketsActive?: number;
    notificationsUnread?: number;
    leavePending?: number;
}

const RECENT_LEAD_WINDOW_MS = 1000 * 60 * 60 * 24 * 3;

const SOURCES: Record<NavBadgeSource, { permission: string; routePrefix: string | null }> = {
    tasks: { permission: PERMISSIONS.TASKS_VIEW, routePrefix: 'tasks' },
    leads: { permission: PERMISSIONS.LEADS_VIEW, routePrefix: 'leads' },
    emails: { permission: PERMISSIONS.EMAILS_VIEW, routePrefix: 'emails' },
    chat: { permission: PERMISSIONS.CHAT_VIEW, routePrefix: 'chat' },
    support: { permission: PERMISSIONS.SUPPORT_VIEW, routePrefix: 'support-tickets' },
    notifications: { permission: PERMISSIONS.NOTIFICATIONS_VIEW, routePrefix: null },
    leave: { permission: PERMISSIONS.EMPLOYEES_VIEW, routePrefix: 'employees' },
};

export const NAV_BADGE_SOURCES = Object.keys(SOURCES) as NavBadgeSource[];

function isOwnerOrAdmin(req: Request): boolean {
    const role = req.employee?.role;
    return Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));
}

function moduleEnabled(req: Request, routePrefix: string | null): boolean {
    if (!routePrefix) return true;
    const enabled = (req.tenant?.settings as { enabledModules?: unknown } | null)?.enabledModules;
    if (!Array.isArray(enabled)) return false;
    return (ROUTE_MODULE_MAP[routePrefix] || []).some((slug) => enabled.includes(slug));
}

export function canReadSource(req: Request, source: NavBadgeSource): boolean {
    const { permission, routePrefix } = SOURCES[source];
    const allowed = isOwnerOrAdmin(req) || hasPermissionWithAliases(req.permissions || [], permission);
    return allowed && moduleEnabled(req, routePrefix);
}

const loaders: Record<NavBadgeSource, (req: Request) => Promise<NavBadges>> = {
    async tasks(req) {
        const where = mergeWhereWithAccess(
            {
                tenantId: req.context.tenantId,
                parentTaskId: null,
                status: { notIn: [TaskStatus.COMPLETED, TaskStatus.DONE, TaskStatus.CANCELLED] },
            },
            buildTaskAccessWhere(req.dataAccess),
        );
        return { tasksPending: await prisma.task.count({ where }) };
    },

    async leads(req) {
        const where = mergeWhereWithAccess(
            { tenantId: req.context.tenantId, createdAt: { gte: new Date(Date.now() - RECENT_LEAD_WINDOW_MS) } },
            buildLeadAccessWhere(req.dataAccess),
        );
        const recent = await prisma.lead.findFirst({ where, select: { id: true } });
        return { leadsRecent: Boolean(recent) };
    },

    async emails(req) {
        // Same mailbox the inbox list shows: the user's default (or first active) account.
        const account = await mailAccountsRepository.getDefault(req.context.userId);
        if (!account || account.tenantId !== req.context.tenantId) return { emailsUnread: 0 };
        const now = new Date();
        const emailsUnread = await prisma.email.count({
            where: {
                tenantId: req.context.tenantId,
                mailboxOwnerUserId: req.context.userId,
                mailAccountId: account.id,
                folder: 'INBOX',
                deletedAt: null,
                isRead: false,
                OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
            },
        });
        return { emailsUnread };
    },

    async chat(req) {
        const employeeId = req.employee?.id || req.user?.employeeId;
        if (!employeeId) return { chatUnread: 0 };
        const result = await prisma.chatParticipant.aggregate({
            where: {
                employeeId,
                leftAt: null,
                isArchived: false,
                room: { tenantId: req.context.tenantId },
            },
            _sum: { unreadCount: true },
        });
        return { chatUnread: Number(result._sum.unreadCount || 0) };
    },

    async support(req) {
        const stats = await supportTicketsService.getRequesterStats(req.context.tenantId, {
            userId: req.user?.userId,
            email: req.user?.email,
        }) as unknown as Record<string, unknown>;
        const active = Number(stats.open || 0) + Number(stats.inProgress || 0) + Number(stats.waiting || 0);
        return { ticketsActive: active };
    },

    async notifications(req) {
        const counts = await notificationsService.getCounts(req.user!.userId, req.context.tenantId);
        return { notificationsUnread: Number(counts.unread || 0) };
    },

    async leave(req) {
        const employeeId = req.context.employeeId || req.user?.employeeId;
        // Admins see every pending request; everyone else sees their own.
        if (!isOwnerOrAdmin(req) && !employeeId) return { leavePending: 0 };
        const leavePending = await prisma.leaveRequest.count({
            where: {
                tenantId: req.context.tenantId,
                ...(isOwnerOrAdmin(req) ? {} : { employeeId }),
                status: { equals: 'pending', mode: 'insensitive' },
            },
        });
        return { leavePending };
    },
};

export async function getNavBadges(req: Request, requested: NavBadgeSource[]): Promise<NavBadges> {
    const sources = requested.filter((source) => canReadSource(req, source));
    const parts = await Promise.all(
        // One failing source must not blank the others, matching the old per-call `.catch(() => ({}))`.
        sources.map((source) => loaders[source](req).catch(() => ({}) as NavBadges)),
    );
    return Object.assign({}, ...parts);
}
