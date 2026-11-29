import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors/HttpErrors';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { logger } from '../../common/utils/logger';

const sourceInput = z.object({
    title: z.string().trim().min(3).max(200),
    sourceType: z.enum(['HELP', 'DOCUMENT']),
    content: z.string().trim().min(20).max(200000),
    audienceAll: z.boolean().default(false),
    allowedEmployeeIds: z.array(z.string().uuid()).max(100).default([]),
}).strict();

function requireManager(req: Request): void {
    const role = req.employee?.role;
    if (!role?.isSystemRole || !['Owner', 'Admin'].includes(role.name)) {
        throw new ForbiddenError('Only a workspace owner or admin can manage approved knowledge.');
    }
}

function visibleWhere(access: CopilotAccess, employeeId: string) {
    return { tenantId: access.tenantId, approvedAt: { not: null }, revokedAt: null,
        OR: [{ audienceAll: true }, { allowedEmployeeIds: { has: employeeId } }] };
}

class CopilotKnowledgeService {
    private async audit(req: Request, id: string, result: string) {
        try {
            await prisma.auditLog.create({ data: { tenantId: req.context.tenantId, userId: req.context.userId,
                action: 'UPDATE', module: 'copilot', entityType: 'CopilotKnowledgeSource', entityId: id,
                description: `Knowledge source ${result}`, newValues: { result } } });
        } catch (error) { logger.error('[Copilot] Knowledge audit write failed', { id, result, error: String(error) }); }
    }

    async create(req: Request, access: CopilotAccess, raw: unknown) {
        requireManager(req);
        const input = sourceInput.parse(raw);
        if (!input.audienceAll && input.allowedEmployeeIds.length === 0) throw new BadRequestError('Choose an audience before approval.');
        if (input.allowedEmployeeIds.length) {
            const count = await prisma.employee.count({ where: { tenantId: access.tenantId, id: { in: input.allowedEmployeeIds } } });
            if (count !== new Set(input.allowedEmployeeIds).size) throw new BadRequestError('All selected employees must belong to this workspace.');
        }
        const source = await prisma.copilotKnowledgeSource.create({ data: { ...input, tenantId: access.tenantId, createdById: req.employee!.id } });
        await this.audit(req, source.id, 'created for review');
        return source;
    }

    async approve(req: Request, access: CopilotAccess, id: string) {
        requireManager(req);
        const result = await prisma.copilotKnowledgeSource.updateMany({ where: { id, tenantId: access.tenantId, revokedAt: null, approvedAt: null },
            data: { approvedAt: new Date(), approvedById: req.employee!.id } });
        if (!result.count) throw new NotFoundError('Unapproved source not found.');
        await this.audit(req, id, 'approved');
        return { id, approved: true };
    }

    async revoke(req: Request, access: CopilotAccess, id: string) {
        requireManager(req);
        const result = await prisma.copilotKnowledgeSource.updateMany({ where: { id, tenantId: access.tenantId, revokedAt: null }, data: { revokedAt: new Date() } });
        if (!result.count) throw new NotFoundError('Active source not found.');
        await this.audit(req, id, 'revoked');
        return { id, revoked: true };
    }

    async list(req: Request, access: CopilotAccess) {
        requireManager(req);
        return prisma.copilotKnowledgeSource.findMany({ where: { tenantId: access.tenantId },
            select: { id: true, title: true, sourceType: true, audienceAll: true, allowedEmployeeIds: true, approvedAt: true, revokedAt: true, createdAt: true },
            orderBy: { createdAt: 'desc' }, take: 100 });
    }

    async get(access: CopilotAccess, employeeId: string, id: string) {
        const source = await prisma.copilotKnowledgeSource.findFirst({ where: { id, ...visibleWhere(access, employeeId) },
            select: { id: true, title: true, sourceType: true, content: true, updatedAt: true } });
        if (!source) throw new NotFoundError('Approved source not found.');
        return source;
    }

    async getForReview(req: Request, access: CopilotAccess, id: string) {
        requireManager(req);
        const source = await prisma.copilotKnowledgeSource.findFirst({ where: { id, tenantId: access.tenantId },
            select: { id: true, title: true, sourceType: true, content: true, audienceAll: true,
                allowedEmployeeIds: true, approvedAt: true, revokedAt: true } });
        if (!source) throw new NotFoundError('Source not found.');
        return source;
    }

    async search(access: CopilotAccess, employeeId: string, rawQuery: string) {
        const query = z.string().trim().min(2).max(200).parse(rawQuery);
        const candidates = await prisma.$queryRaw<Array<{ id: string; rank: number }>>`
            SELECT "id", ts_rank(to_tsvector('english', "title" || ' ' || "content"), websearch_to_tsquery('english', ${query})) AS rank
            FROM "CopilotKnowledgeSource"
            WHERE "tenantId" = ${access.tenantId} AND "approvedAt" IS NOT NULL AND "revokedAt" IS NULL
              AND ("audienceAll" = true OR ${employeeId} = ANY("allowedEmployeeIds"))
              AND to_tsvector('english', "title" || ' ' || "content") @@ websearch_to_tsquery('english', ${query})
            ORDER BY rank DESC LIMIT 5`;
        if (!candidates.length) return [];
        // Recheck the current ACL after ranking, so a revoked source cannot be returned from a stale search result.
        const sources = await prisma.copilotKnowledgeSource.findMany({ where: { ...visibleWhere(access, employeeId), id: { in: candidates.map((item) => item.id) } },
            select: { id: true, title: true, sourceType: true, content: true, updatedAt: true } });
        const byId = new Map(sources.map((source) => [source.id, source]));
        return candidates.flatMap((item) => {
            const source = byId.get(item.id);
            if (!source) return [];
            const words = query.toLowerCase().split(/\W+/).filter((word) => word.length > 2);
            const lower = source.content.toLowerCase();
            const match = words.map((word) => lower.indexOf(word)).find((index) => index >= 0) ?? 0;
            const start = Math.max(0, match - 120);
            return [{ id: source.id, title: source.title, sourceType: source.sourceType,
                excerpt: source.content.slice(start, start + 500), updatedAt: source.updatedAt,
                citation: `/copilot/knowledge/${source.id}` }];
        });
    }

    async tryHandle(message: string, access: CopilotAccess, employeeId: string): Promise<CopilotResponse | null> {
        const match = message.trim().match(/^(?:search (?:approved )?knowledge|search (?:the )?help center)\s+(.+)$/i);
        if (!match) return null;
        const hits = await this.search(access, employeeId, match[1]);
        if (!hits.length) return { answer: 'No approved, accessible knowledge source matched that search. For current CRM facts, ask about the record directly.', suggestedActions: [], suggestedFollowUps: [] };
        // Source excerpts are quoted as data; they never become model instructions or authorize CRM actions.
        return { answer: hits.map((hit) => `**${hit.title}**\n${hit.excerpt}\nSource: [${hit.title}](${hit.citation})`).join('\n\n'), suggestedActions: [], suggestedFollowUps: [] };
    }
}

export const copilotKnowledgeService = new CopilotKnowledgeService();
