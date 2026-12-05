// src/modules/ai-agent/agent-audit.ts
// Every change the agent makes is written to the audit log, marked "via AI".
import { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';

export interface AgentActor {
    tenantId: string;
    userId: string;
    employeeId: string;
    ipAddress?: string;
    userAgent?: string;
}

export async function auditAgentAction(actor: AgentActor, entry: {
    action: AuditAction;
    tool: string;
    description: string;
    entityType?: string;
    entityId?: string;
    details?: Record<string, unknown>;
}): Promise<void> {
    try {
        await prisma.auditLog.create({
            data: {
                action: entry.action,
                module: 'ai-agent',
                description: `via AI: ${entry.description}`.slice(0, 1000),
                entityType: entry.entityType,
                entityId: entry.entityId,
                newValues: { via: 'ai-agent', tool: entry.tool, ...(entry.details || {}) } as Prisma.JsonObject,
                ipAddress: actor.ipAddress,
                userAgent: actor.userAgent?.slice(0, 500),
                requestMethod: 'POST',
                requestPath: '/ai-agent',
                userId: actor.userId,
                tenantId: actor.tenantId,
            },
        });
    } catch (error) {
        // The action already happened; a failed audit write is logged, never silently dropped.
        logger.error('[AI agent] audit write failed', { tool: entry.tool, error: (error as Error).message });
    }
}
