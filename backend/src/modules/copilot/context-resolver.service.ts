// src/modules/copilot/context-resolver.service.ts
// ============================================================================
// CONTEXT RESOLVER SERVICE — Entity Hydration Layer
//
// Transforms lightweight frontend context { module, entityId } into
// full entity data + tenant AI context for intelligence routing.
//
// All queries are strictly tenant-scoped via tenantId.
// ============================================================================

import { tenantAIContextService } from '../analytics/ai-context.service';
import { TenantAIContext } from '../analytics/ai-context.dto';
import { analyticsRepository } from '../analytics/analytics.repository';
import { logger } from '../../common/utils/logger';
import { prisma } from '../../config/database';
import { CopilotAccess, CopilotResource } from './copilot-permission.guard';
import { BadRequestError, ForbiddenError } from '../../common/errors/HttpErrors';
import { mergeWhereWithAccess } from '../../common/access/data-access';

// ── Resolved Context DTO ────────────────────────────────────────────────

export interface ResolvedCopilotContext {
    /** Which module the user is on */
    module: string;

    /** Entity ID (if on a detail page) */
    entityId?: string;

    /** Hydrated entity data (shape depends on module) */
    entityData?: Record<string, any>;

    /** Aggregate metrics are only available with every underlying grant. */
    aiContext: TenantAIContext;
    hasMetrics: boolean;
    metricLines: string[];
}

// ── Service ─────────────────────────────────────────────────────────────

class ContextResolverService {
    private async authorizedMetricLines(tenantId: string, module: string, access: CopilotAccess): Promise<string[]> {
        if (!access.dataAccess.hasFullAccess) return [];
        const broad = ['general', 'dashboard', 'analytics'].includes(module);
        const lines: string[] = [];

        if ((broad || module === 'leads') && access.can('leads')) {
            const pipeline = await analyticsRepository.getPipelineHealth(tenantId);
            lines.push(`Pipeline: ${pipeline.total} leads.`);
        }
        if ((broad || module === 'clients') && access.can('clients')) {
            const clients = await analyticsRepository.getClientStats(tenantId);
            lines.push(`Clients: ${clients.total} total, ${clients.active} active.`);
        }
        if ((broad || module === 'projects') && access.can('projects')) {
            const projects = await analyticsRepository.getProjectStats(tenantId);
            lines.push(`Projects: ${projects.total} total, ${projects.active} active.`);
        }
        if ((broad || module === 'tasks') && access.can('tasks')) {
            const tasks = await analyticsRepository.getTaskStats(tenantId);
            lines.push(`Tasks: ${tasks.total} total, ${tasks.overdue} overdue.`);
        }
        if ((broad || module === 'finance') && access.can('invoices') && access.can('payments')) {
            const revenue = await analyticsRepository.getRevenueStats(tenantId);
            lines.push(`Revenue this month: $${revenue.thisMonth.toLocaleString()}. Outstanding: $${revenue.outstanding.toLocaleString()}.`);
        }
        if ((broad || module === 'finance') && access.can('expenses')) {
            const expenses = await analyticsRepository.getExpenseStats(tenantId);
            lines.push(`Expenses this month: $${expenses.thisMonth.toLocaleString()}.`);
        }
        if ((broad || module === 'bookings') && access.can('bookings')) {
            const bookings = await analyticsRepository.getBookingStats(tenantId);
            lines.push(`Bookings: ${bookings.total} total, ${bookings.upcoming} upcoming.`);
        }
        return lines;
    }

    private emptyContext(tenantId: string): TenantAIContext {
        return {
            tenantId,
            tenantName: 'Your organization',
            businessType: 'general',
            onboardingCompleted: false,
            zeroState: true,
            businessHealth: 'New',
            pipeline: { totalLeads: 0, newLeads: 0, qualified: 0, proposalsSent: 0, won: 0, lost: 0, conversionRate: 0, stalled: 0, stages: [] },
            revenue: { total: 0, thisMonth: 0, lastMonth: 0, outstanding: 0, growth: 0, trend: [] },
            expenses: { total: 0, thisMonth: 0, pending: 0 },
            tasks: { total: 0, completed: 0, inProgress: 0, overdue: 0, completionRate: 0 },
            clients: { total: 0, active: 0, newThisMonth: 0 },
            projects: { total: 0, active: 0, completed: 0 },
            bookings: { total: 0, pending: 0, confirmed: 0, cancelled: 0, upcoming: 0 },
            growthIndicators: { revenueGrowth: 0, leadConversion: 0, taskCompletion: 0, clientAcquisitionRate: 0, netPosition: 0 },
            insights: [],
            enabledModules: [],
            generatedAt: new Date().toISOString(),
        };
    }

    private inferModuleFromMessage(message?: string): string | undefined {
        if (!message) return undefined;
        const lower = message.toLowerCase();

        if (/\blead\b/.test(lower)) return 'leads';
        if (/\bcontact\b/.test(lower)) return 'contacts';
        if (/\bclient\b|\bcustomer\b/.test(lower)) return 'clients';
        if (/\bproject\b|\bjob\b/.test(lower)) return 'projects';
        if (/\binvoice\b|\bbill\b/.test(lower)) return 'invoices';
        if (/\bquote\b|\bestimate\b|\bproposal\b/.test(lower)) return 'quotes';

        return undefined;
    }

    private extractEntitySearchText(message?: string): string {
        if (!message) return '';

        let normalized = ` ${message.toLowerCase()} `;
        const phrasesToRemove = [
            'can you',
            'could you',
            'please',
            'tell me',
            'show me',
            'give me',
            'the detail of',
            'details of',
            'detail of',
            'detail',
            'details',
            'information',
            'info',
            'about',
            'for',
            'regarding',
            'record',
            'lead',
            'client',
            'customer',
            'contact',
            'project',
            'job',
            'invoice',
            'bill',
            'quote',
            'estimate',
            'proposal',
        ];

        for (const phrase of phrasesToRemove) {
            normalized = normalized.replace(new RegExp(`\\b${phrase.replace(/\s+/g, '\\s+')}\\b`, 'gi'), ' ');
        }

        normalized = normalized.replace(/[^a-z0-9@.\- ]+/gi, ' ');
        return normalized.replace(/\s+/g, ' ').trim();
    }

    private scoreCandidate(haystacks: Array<string | null | undefined>, searchText: string, searchTokens: string[]): number {
        const values = haystacks
            .map((value) => String(value || '').trim().toLowerCase())
            .filter(Boolean);
        if (!values.length) return 0;

        let score = 0;
        for (const value of values) {
            if (searchText && value === searchText) score = Math.max(score, 120);
            else if (searchText && value.includes(searchText)) score = Math.max(score, 90);

            const matchedTokens = searchTokens.filter((token) => value.includes(token)).length;
            if (matchedTokens > 0) {
                score = Math.max(score, matchedTokens * 20);
                if (matchedTokens === searchTokens.length && searchTokens.length > 1) {
                    score = Math.max(score, 80);
                }
            }
        }

        return score;
    }

    private async resolveEntityFromMessage(
        tenantId: string,
        module: string,
        message: string,
        access: CopilotAccess,
        page?: string,
    ): Promise<{ module: string; entityId?: string } | null> {
        const searchText = this.extractEntitySearchText(message);
        if (!searchText) return null;

        const searchTokens = searchText.split(' ').filter((token) => token.length >= 2);
        if (!searchTokens.length) return null;

        const inferredModule = this.inferModuleFromMessage(message);
        const requestedModule = inferredModule || module;
        const candidates = requestedModule === 'general' || requestedModule === 'dashboard' || requestedModule === 'analytics'
            ? ['leads', 'clients', 'projects', 'invoices', 'quotes']
            : requestedModule === 'finance'
                ? page === 'proposals' ? ['quotes'] : page?.includes('invoice') ? ['invoices'] : ['invoices', 'quotes']
                : [requestedModule];
        const modulesToSearch = candidates.filter((candidate) => access.can(candidate as CopilotResource));
        if (inferredModule && !modulesToSearch.length) {
            access.require(inferredModule as CopilotResource);
        }

        let bestMatch: { module: string; entityId: string; score: number } | null = null;

        for (const candidateModule of modulesToSearch) {
            const match = await this.searchModuleEntity(candidateModule, tenantId, searchText, searchTokens, access);
            if (match && (!bestMatch || match.score > bestMatch.score)) {
                bestMatch = match;
            }
        }

        return bestMatch ? { module: bestMatch.module, entityId: bestMatch.entityId } : null;
    }

    private async searchModuleEntity(
        module: string,
        tenantId: string,
        searchText: string,
        searchTokens: string[],
        access: CopilotAccess,
    ): Promise<{ module: string; entityId: string; score: number } | null> {
        access.require(module as CopilotResource);
        const searchVariants = Array.from(new Set([searchText, ...searchTokens].filter((value) => value.length >= 2)));

        if (module === 'leads') {
            const rows = await prisma.lead.findMany({
                where: mergeWhereWithAccess({
                    tenantId,
                    OR: searchVariants.flatMap((term) => ([
                        { firstName: { contains: term, mode: 'insensitive' as const } },
                        { lastName: { contains: term, mode: 'insensitive' as const } },
                        { companyName: { contains: term, mode: 'insensitive' as const } },
                        { email: { contains: term, mode: 'insensitive' as const } },
                    ])),
                }, access.leadWhere()),
                select: { id: true, firstName: true, lastName: true, companyName: true, email: true },
                take: 8,
            });

            let best: { module: string; entityId: string; score: number } | null = null;
            for (const row of rows) {
                const score = this.scoreCandidate(
                    [row.firstName, row.lastName, `${row.firstName || ''} ${row.lastName || ''}`.trim(), row.companyName, row.email],
                    searchText,
                    searchTokens,
                );
                if (score > 0 && (!best || score > best.score)) {
                    best = { module: 'leads', entityId: row.id, score };
                }
            }
            return best;
        }

        if (module === 'clients') {
            const rows = await prisma.client.findMany({
                where: mergeWhereWithAccess({
                    tenantId,
                    OR: searchVariants.flatMap((term) => ([
                        { clientName: { contains: term, mode: 'insensitive' as const } },
                        { companyName: { contains: term, mode: 'insensitive' as const } },
                        { primaryEmail: { contains: term, mode: 'insensitive' as const } },
                        { contactName: { contains: term, mode: 'insensitive' as const } },
                    ])),
                }, access.clientWhere()),
                select: { id: true, clientName: true, companyName: true, primaryEmail: true, contactName: true },
                take: 8,
            });

            let best: { module: string; entityId: string; score: number } | null = null;
            for (const row of rows) {
                const score = this.scoreCandidate([row.clientName, row.companyName, row.primaryEmail, row.contactName], searchText, searchTokens);
                if (score > 0 && (!best || score > best.score)) {
                    best = { module: 'clients', entityId: row.id, score };
                }
            }
            return best;
        }

        if (module === 'projects') {
            const rows = await prisma.project.findMany({
                where: mergeWhereWithAccess({
                    tenantId,
                    deletedAt: null,
                    OR: searchVariants.flatMap((term) => ([
                        { name: { contains: term, mode: 'insensitive' as const } },
                        { projectNumber: { contains: term, mode: 'insensitive' as const } },
                    ])),
                }, access.projectWhere()),
                select: {
                    id: true,
                    name: true,
                    projectNumber: true,
                },
                take: 8,
            });

            let best: { module: string; entityId: string; score: number } | null = null;
            for (const row of rows) {
                const score = this.scoreCandidate([row.name, row.projectNumber], searchText, searchTokens);
                if (score > 0 && (!best || score > best.score)) {
                    best = { module: 'projects', entityId: row.id, score };
                }
            }
            return best;
        }

        if (module === 'quotes') {
            const quotes = await prisma.quote.findMany({
                where: {
                    tenantId,
                    OR: searchVariants.flatMap((term) => ([
                        { quoteNumber: { contains: term, mode: 'insensitive' as const } },
                    ])),
                },
                select: {
                    id: true,
                    quoteNumber: true,
                },
                take: 6,
            });

            let best: { module: string; entityId: string; score: number } | null = null;
            for (const row of quotes) {
                const score = this.scoreCandidate(
                    [row.quoteNumber],
                    searchText,
                    searchTokens,
                );
                if (score > 0 && (!best || score > best.score)) {
                    best = { module: 'finance', entityId: row.id, score };
                }
            }
            return best;
        }

        if (module === 'invoices') {
            const invoices = await prisma.invoice.findMany({
                where: {
                    tenantId,
                    OR: searchVariants.flatMap((term) => ([
                        { invoiceNumber: { contains: term, mode: 'insensitive' as const } },
                    ])),
                },
                select: {
                    id: true,
                    invoiceNumber: true,
                },
                take: 6,
            });

            let best: { module: string; entityId: string; score: number } | null = null;
            for (const row of invoices) {
                const score = this.scoreCandidate([row.invoiceNumber], searchText, searchTokens);
                if (score > 0 && (!best || score > best.score)) {
                    best = { module: 'finance', entityId: row.id, score };
                }
            }
            return best;
        }

        return null;
    }

    /**
     * Resolve frontend context into full entity data + AI context.
     *
     * Aggregate only when all contributing data grants are present; otherwise
     * fetch individual authorized summaries and hydrate permitted entities.
     */
    async resolve(
        tenantId: string,
        module?: string,
        entityId?: string,
        message?: string,
        access?: CopilotAccess,
        page?: string,
    ): Promise<ResolvedCopilotContext> {
        if (!access || access.tenantId !== tenantId) {
            throw new ForbiddenError('Tenant access context is unavailable.');
        }
        let resolvedModule = module === 'accounts' ? 'clients' : module === 'deals' ? 'projects' : module || 'general';
        access.requireContext(module, page);
        if (entityId && !['leads', 'clients', 'projects', 'finance', 'invoices', 'quotes'].includes(resolvedModule)) {
            throw new BadRequestError('An entity ID requires a supported context module.');
        }

        const hasMetrics = access.canBuildAggregate();
        const aiContext = hasMetrics
            ? await tenantAIContextService.buildContext(tenantId)
            : this.emptyContext(tenantId);

        let resolvedEntityId = entityId;
        if (!resolvedEntityId && message) {
            const inferred = await this.resolveEntityFromMessage(tenantId, resolvedModule, message, access, page);
            if (inferred?.entityId) {
                resolvedModule = inferred.module;
                resolvedEntityId = inferred.entityId;
            }
        }

        const metricLines = hasMetrics ? [] : await this.authorizedMetricLines(tenantId, resolvedModule, access);

        // If no entity, return context-only
        if (!resolvedEntityId) {
            return { module: resolvedModule, aiContext, hasMetrics, metricLines };
        }

        // Hydrate entity data based on module
        let entityData: Record<string, any> | undefined;

        try {
            entityData = await this.hydrateEntity(resolvedModule, resolvedEntityId, tenantId, access, page, message);
        } catch (err: any) {
            if (err?.statusCode === 403) throw err;
            // An absent entity must not introduce unscoped fallback reads.
            logger.warn('[Copilot] Entity hydration failed', {
                module: resolvedModule,
                entityId: resolvedEntityId,
                tenantId,
                error: err.message,
            });
        }

        return {
            module: resolvedModule,
            entityId: resolvedEntityId,
            entityData,
            aiContext,
            hasMetrics,
            metricLines,
        };
    }

    /**
     * Hydrate a specific entity based on module type.
     * Returns a flat, AI-friendly data object.
     */
    private async hydrateEntity(
        module: string,
        entityId: string,
        tenantId: string,
        access: CopilotAccess,
        page?: string,
        message?: string,
    ): Promise<Record<string, any> | undefined> {
        switch (module) {
            case 'leads':
                access.require('leads');
                return this.hydrateLead(entityId, tenantId, access);

            case 'clients':
                access.require('clients');
                return this.hydrateClient(entityId, tenantId, access);

            case 'projects':
                access.require('projects');
                return this.hydrateProject(entityId, tenantId, access);

            case 'finance':
            case 'invoices':
            case 'quotes':
                return this.hydrateFinance(entityId, tenantId, access, page, message, module);

            default:
                // No entity hydration needed for this module
                return undefined;
        }
    }

    // ── Entity Hydrators ────────────────────────────────────────────────

    private async hydrateLead(id: string, tenantId: string, access: CopilotAccess): Promise<Record<string, any>> {
        const lead = await prisma.lead.findFirst({
            where: mergeWhereWithAccess({ id, tenantId }, access.leadWhere()),
            select: {
                id: true, firstName: true, lastName: true, email: true,
                companyName: true, status: true, temperature: true,
                potentialValue: true, createdAt: true, notes: true,
            },
        });
        if (!lead) throw new BadRequestError('Lead not found.');
        return {
            type: 'lead',
            id: lead.id,
            name: `${lead.firstName} ${lead.lastName}`.trim(),
            email: lead.email,
            company: lead.companyName,
            status: lead.status,
            temperature: lead.temperature,
            value: lead.potentialValue ? Number(lead.potentialValue) : null,
            source: 'Not included',
            assignedTo: 'Not included',
            createdAt: lead.createdAt,
            notes: lead.notes,
        };
    }

    private async hydrateClient(id: string, tenantId: string, access: CopilotAccess): Promise<Record<string, any>> {
        const client = await prisma.client.findFirst({
            where: mergeWhereWithAccess({ id, tenantId }, access.clientWhere()),
            select: {
                id: true, clientName: true, primaryEmail: true, primaryPhone: true,
                companyName: true, status: true, createdAt: true,
            },
        });
        if (!client) throw new BadRequestError('Client not found.');
        const contactsCount = access.can('contacts')
            ? await prisma.contact.count({ where: mergeWhereWithAccess({ tenantId, companyId: id }, access.contactWhere()) })
            : undefined;
        const projectsCount = access.can('projects')
            ? await prisma.project.count({ where: mergeWhereWithAccess({ tenantId, clientId: id, deletedAt: null }, access.projectWhere()) })
            : undefined;
        return {
            type: 'client',
            id: client.id,
            name: client.clientName,
            email: client.primaryEmail,
            phone: client.primaryPhone,
            company: client.companyName,
            status: client.status,
            contactsCount,
            projectsCount,
            createdAt: client.createdAt,
        };
    }

    private async hydrateProject(id: string, tenantId: string, access: CopilotAccess): Promise<Record<string, any>> {
        const project = await prisma.project.findFirst({
            where: mergeWhereWithAccess({ id, tenantId, deletedAt: null }, access.projectWhere()),
            select: {
                id: true, name: true, status: true, startDate: true,
                endDate: true, budget: true, progress: true, clientId: true,
            },
        });
        if (!project) throw new BadRequestError('Project not found.');
        const client = project.clientId && access.can('clients')
            ? await prisma.client.findFirst({ where: mergeWhereWithAccess({ id: project.clientId, tenantId }, access.clientWhere()), select: { clientName: true } })
            : null;
        const tasksCount = access.dataAccess.hasFullAccess && access.can('tasks')
            ? await prisma.projectTask.count({ where: { projectId: id, tenantId } })
            : undefined;
        return {
            type: 'project',
            id: project.id,
            name: project.name,
            status: project.status,
            startDate: project.startDate,
            endDate: project.endDate,
            budget: project.budget ? Number(project.budget) : null,
            progress: project.progress,
            client: client?.clientName || null,
            tasksCount,
        };
    }

    private async hydrateFinance(
        id: string,
        tenantId: string,
        access: CopilotAccess,
        page?: string,
        message?: string,
        module?: string,
    ): Promise<Record<string, any> | undefined> {
        const inferred = this.inferModuleFromMessage(message);
        const invoiceOnly = module === 'invoices' || inferred === 'invoices' || (!inferred && page?.includes('invoice'));
        const quoteOnly = module === 'quotes' || inferred === 'quotes' || (!inferred && page === 'proposals');
        const invoice = !quoteOnly && access.can('invoices') ? await prisma.invoice.findFirst({
            where: { id, tenantId },
            select: {
                id: true,
                invoiceNumber: true,
                total: true,
                amountPaid: true,
                amountDue: true,
                status: true,
                dueDate: true,
                clientId: true,
            },
        }) : null;

        if (invoice) {
            const client = access.can('clients')
                ? await prisma.client.findFirst({ where: { id: invoice.clientId, tenantId }, select: { clientName: true } })
                : null;
            return {
                type: 'invoice',
                id: invoice.id,
                name: invoice.invoiceNumber,
                client: client?.clientName || null,
                total: invoice.total,
                amountPaid: invoice.amountPaid,
                amountDue: invoice.amountDue,
                status: invoice.status,
                dueDate: invoice.dueDate,
            };
        }

        const quote = !invoiceOnly && access.can('quotes') ? await prisma.quote.findFirst({
            where: { id, tenantId },
            select: {
                id: true,
                quoteNumber: true,
                total: true,
                status: true,
                validUntil: true,
                clientId: true,
                leadId: true,
            },
        }) : null;

        if (!quote) return undefined;

        const client = quote.clientId && access.can('clients')
            ? await prisma.client.findFirst({ where: { id: quote.clientId, tenantId }, select: { clientName: true } })
            : null;
        const lead = quote.leadId && access.can('leads')
            ? await prisma.lead.findFirst({ where: { id: quote.leadId, tenantId }, select: { firstName: true, lastName: true } })
            : null;

        return {
            type: 'quote',
            id: quote.id,
            name: quote.quoteNumber,
            client: client?.clientName || `${lead?.firstName || ''} ${lead?.lastName || ''}`.trim() || null,
            total: quote.total,
            status: quote.status,
            validUntil: quote.validUntil,
        };
    }
}

export const contextResolverService = new ContextResolverService();
