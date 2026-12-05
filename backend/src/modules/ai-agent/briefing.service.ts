// src/modules/ai-agent/briefing.service.ts
// The daily briefing: overdue and due tasks, stalled leads, new leads,
// replies from leads (sorted, with a next step), and follow-up status.
import { LeadStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { buildTaskAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { CopilotAccess } from '../copilot/copilot-permission.guard';
import { agentConfig } from './agent-config';
import { AgentActor, auditAgentAction } from './agent-audit';
import { sortReplies, summarizeBriefing, ReplySorting } from './agent-llm';
import { outreachService } from './outreach.service';

export const OPEN_LEAD_STATUSES: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'NO_RESPONSE', 'FUTURE_FOLLOW_UP', 'DORMANT_PROPOSAL'];
export const STALLED_AFTER_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

const leadName = (l: { firstName: string; lastName: string; companyName: string | null }) =>
    [l.companyName, `${l.firstName} ${l.lastName}`.trim()].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ');

export interface RecentReply {
    id: string;
    from: string;
    subject: string;
    receivedAt: string | null;
    leadId: string | null;
    preview: string;
    category?: ReplySorting['category'];
    nextStep?: string;
}

export const briefingService = {
    async recentReplies(access: CopilotAccess, actor: AgentActor, days: number, limit: number, sort: boolean): Promise<RecentReply[]> {
        const since = new Date(Date.now() - days * DAY);
        const myLeadEmails = access.can('leads')
            ? (await prisma.lead.findMany({
                where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId: access.tenantId, email: { not: '' }, status: { in: OPEN_LEAD_STATUSES } }, access.leadWhere()),
                select: { email: true }, take: 2000, orderBy: { updatedAt: 'desc' },
            })).map((l) => (l.email || '').toLowerCase()).filter(Boolean)
            : [];
        const rows = await prisma.email.findMany({
            where: {
                tenantId: access.tenantId,
                mailboxOwnerUserId: actor.userId,
                status: 'RECEIVED',
                deletedAt: null,
                OR: [{ receivedAt: { gte: since } }, { receivedAt: null, createdAt: { gte: since } }],
                AND: [{ OR: [{ leadId: { not: null } }, { fromAddress: { in: myLeadEmails, mode: 'insensitive' } }] }],
            },
            select: { id: true, fromAddress: true, fromName: true, subject: true, bodyText: true, receivedAt: true, createdAt: true, leadId: true },
            orderBy: { createdAt: 'desc' },
            take: Math.min(limit, 30),
        });
        const replies: RecentReply[] = rows.map((r) => ({
            id: r.id,
            from: r.fromName ? `${r.fromName} <${r.fromAddress}>` : r.fromAddress,
            subject: r.subject,
            receivedAt: (r.receivedAt || r.createdAt)?.toISOString() || null,
            leadId: r.leadId,
            preview: (r.bodyText || '').replace(/\s+/g, ' ').trim().slice(0, 600),
        }));
        if (sort && replies.length && agentConfig.anthropicConfigured) {
            try {
                const sorted = await sortReplies(access.tenantId, replies.map((r) => ({ id: r.id, from: r.from, subject: r.subject, text: r.preview })));
                const byId = new Map(sorted.map((s) => [s.id, s]));
                for (const reply of replies) {
                    const s = byId.get(reply.id);
                    if (!s) continue;
                    reply.category = s.category;
                    reply.nextStep = s.nextStep;
                    if (s.category === 'unsubscribe') {
                        const address = rows.find((r) => r.id === reply.id)?.fromAddress;
                        if (address && !(await outreachService.isSuppressed(access.tenantId, address))) {
                            await outreachService.suppress(access.tenantId, address, 'UNSUBSCRIBED', 'reply asked to stop');
                            await auditAgentAction(actor, {
                                action: 'UPDATE', tool: 'sort_replies', entityType: 'EmailSuppression',
                                description: `Added ${address} to the do-not-email list (their reply asked to stop)`,
                                details: { emailId: reply.id },
                            });
                        }
                    }
                }
            } catch (error) {
                logger.warn('[AI agent] reply sorting failed', { error: (error as Error).message });
            }
        }
        return replies;
    },

    async build(access: CopilotAccess, actor: AgentActor, firstName: string, options: { summary: boolean; sortReplies: boolean }) {
        const now = new Date();
        const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(startOfDay.getTime() + DAY);
        const tenantId = access.tenantId;
        const taskWhere = buildTaskAccessWhere(access.dataAccess);
        const openTask = { notIn: ['COMPLETED', 'DONE', 'CANCELLED'] as Array<'COMPLETED' | 'DONE' | 'CANCELLED'> };

        const [overdueTasks, dueToday, stalledLeads, newLeads, sequences] = await Promise.all([
            access.can('tasks') ? prisma.task.findMany({
                where: mergeWhereWithAccess<Prisma.TaskWhereInput>({ tenantId, assignedToId: actor.employeeId, status: openTask, dueDate: { lt: startOfDay } }, taskWhere),
                select: { id: true, title: true, dueDate: true, priority: true, leadId: true }, orderBy: { dueDate: 'asc' }, take: 10,
            }) : [],
            access.can('tasks') ? prisma.task.findMany({
                where: mergeWhereWithAccess<Prisma.TaskWhereInput>({ tenantId, assignedToId: actor.employeeId, status: openTask, dueDate: { gte: startOfDay, lt: endOfDay } }, taskWhere),
                select: { id: true, title: true, dueDate: true, priority: true, leadId: true }, orderBy: { dueDate: 'asc' }, take: 10,
            }) : [],
            access.can('leads') ? prisma.lead.findMany({
                where: mergeWhereWithAccess<Prisma.LeadWhereInput>({
                    tenantId, assignedToId: actor.employeeId, status: { in: OPEN_LEAD_STATUSES },
                    updatedAt: { lt: new Date(now.getTime() - STALLED_AFTER_DAYS * DAY) },
                }, access.leadWhere()),
                select: { id: true, firstName: true, lastName: true, companyName: true, status: true, updatedAt: true, potentialValue: true },
                orderBy: [{ potentialValue: { sort: 'desc', nulls: 'last' } }, { updatedAt: 'asc' }], take: 10,
            }) : [],
            access.can('leads') ? prisma.lead.findMany({
                where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId, createdAt: { gte: new Date(now.getTime() - DAY) } }, access.leadWhere()),
                select: { id: true, firstName: true, lastName: true, companyName: true, status: true, temperature: true },
                orderBy: { createdAt: 'desc' }, take: 10,
            }) : [],
            prisma.aiFollowUpSequence.groupBy({
                by: ['status'], where: { tenantId, createdByEmployeeId: actor.employeeId, updatedAt: { gte: new Date(now.getTime() - 7 * DAY) } }, _count: true,
            }),
        ]);
        const replies = await this.recentReplies(access, actor, 2, 15, options.sortReplies);

        const facts = {
            date: now.toDateString(),
            overdueTasks: overdueTasks.map((t) => ({ id: t.id, title: t.title, due: t.dueDate?.toISOString().slice(0, 10), priority: t.priority })),
            tasksDueToday: dueToday.map((t) => ({ id: t.id, title: t.title, priority: t.priority })),
            stalledLeads: stalledLeads.map((l) => ({
                id: l.id, name: leadName(l), status: l.status,
                daysSinceUpdate: Math.floor((now.getTime() - l.updatedAt.getTime()) / DAY),
                value: l.potentialValue ? Number(l.potentialValue) : null,
            })),
            newLeads: newLeads.map((l) => ({ id: l.id, name: leadName(l), status: l.status, temperature: l.temperature })),
            replies: replies.map((r) => ({ id: r.id, from: r.from, subject: r.subject, leadId: r.leadId, category: r.category, nextStep: r.nextStep })),
            followUps: Object.fromEntries(sequences.map((s) => [s.status.toLowerCase(), s._count])),
        };
        let summary = '';
        if (options.summary && agentConfig.anthropicConfigured) {
            try { summary = await summarizeBriefing(tenantId, firstName, facts); }
            catch (error) { logger.warn('[AI agent] briefing summary failed', { error: (error as Error).message }); }
        }
        return { generatedAt: now.toISOString(), summary, ...facts, replies };
    },
};
