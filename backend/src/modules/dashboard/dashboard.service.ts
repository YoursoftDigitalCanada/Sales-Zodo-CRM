import {
  buildClientAccessWhere,
  buildLeadAccessWhere,
  type DataAccessContext,
} from '../../common/access/data-access';
import { PERMISSIONS } from '../../common/constants/permissions';
import { logger } from '../../common/utils/logger';
import { prisma } from '../../config/database';
import { clientsService } from '../clients/clients.service';
import { leadsService } from '../leads/leads.service';
import { invoicesService } from '../invoices/invoices.service';
import { projectsService } from '../projects/projects.service';
import { quotesService } from '../quotes/quotes.service';
import { tasksService } from '../tasks/tasks.service';
import { isLegacyRoofingDeploymentEnabled, LEGACY_ROOFING_AUTOMATION_MODULE } from '../automation/legacy-automation.guard';

type LeadsListResult = Awaited<ReturnType<typeof leadsService.getMany>>;
type ClientsListResult = Awaited<ReturnType<typeof clientsService.getMany>>;
type ProjectsListResult = Awaited<ReturnType<typeof projectsService.getMany>>;
type InvoicesListResult = Awaited<ReturnType<typeof invoicesService.getMany>>;
type QuotesListResult = Awaited<ReturnType<typeof quotesService.getMany>>;
type TaskStatsResult = Awaited<ReturnType<typeof tasksService.getStatistics>>;

interface InspectionItem {
  id: string;
  inspectionDate: Date | null;
  inspectionType?: string | null;
  totalEstimate?: number | null;
  leadId: string | null;
  clientId?: string | null;
  lead?: {
    id: string;
    firstName?: string;
    lastName?: string;
    companyName?: string | null;
    propertyAddress?: string | null;
    city?: string | null;
    state?: string | null;
    zipCode?: string | null;
  } | null;
  client?: {
    id: string;
    clientName?: string | null;
    companyName?: string | null;
    primaryEmail?: string | null;
    primaryPhone?: string | null;
    streetAddress?: string | null;
    city?: string | null;
    province?: string | null;
    postalCode?: string | null;
  } | null;
}

export interface DashboardSummaryIncludes {
  includeLeads?: boolean;
  includeInvoices?: boolean;
  includeProjects?: boolean;
  includeClients?: boolean;
  includeTasks?: boolean;
  includeQuotes?: boolean;
  includeInspections?: boolean;
}

export interface DashboardSummaryDto {
  leads: LeadsListResult['data'];
  invoices: InvoicesListResult['data'];
  projects: ProjectsListResult['data'];
  quotes: QuotesListResult['data'];
  inspections: InspectionItem[];
  clients: ClientsListResult['data'];
  projectsCount: number;
  clientsCount: number;
  pendingTasks: number;
  totalEarnings: number;
  revenueCollected: number;
  revenueCurrentPeriod: number;
  revenuePreviousPeriod: number;
  revenueAvailable: boolean;
}

interface RevenueSummary {
  collected: number;
  currentPeriod: number;
  previousPeriod: number;
  available: boolean;
}

const EMPTY_LEADS_RESULT: LeadsListResult = {
  data: [],
  meta: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  },
};

const EMPTY_CLIENTS_RESULT: ClientsListResult = {
  data: [],
  meta: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  },
};

const EMPTY_PROJECTS_RESULT: ProjectsListResult = {
  data: [],
  meta: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  },
};

const EMPTY_INVOICES_RESULT: InvoicesListResult = {
  data: [],
  meta: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  },
};

const EMPTY_QUOTES_RESULT: QuotesListResult = {
  data: [],
  meta: {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPrevPage: false,
  },
};

const EMPTY_TASK_STATS: TaskStatsResult = {
  total: 0,
  todo: 0,
  inProgress: 0,
  review: 0,
  done: 0,
  overdue: 0,
};

export class DashboardService {
  private async getRevenueSummary(tenantId: string): Promise<RevenueSummary> {
    const now = new Date();
    const currentStart = new Date(now.getTime() - 7 * 86400000);
    const previousStart = new Date(now.getTime() - 14 * 86400000);
    const where = { tenantId, invoiceId: { not: null } };
    const [groups, recentPayments] = await Promise.all([
      prisma.invoicePayment.groupBy({ by: ['status'], where, _sum: { amount: true, refundAmount: true } }),
      prisma.invoicePayment.findMany({
        where: {
          ...where,
          OR: [
            { paymentDate: { gte: previousStart, lte: now } },
            { refundedAt: { gte: previousStart, lte: now } },
          ],
        },
        select: { status: true, amount: true, refundAmount: true, paymentDate: true, refundedAt: true },
      }),
    ]);

    const collected = groups.reduce((total, group) => {
      const amount = Number(group._sum.amount || 0);
      const refunded = Number(group._sum.refundAmount || 0);
      if (group.status === 'SUCCESSFUL') return total + amount;
      if (group.status === 'PARTIALLY_REFUNDED') return total + amount - refunded;
      return total;
    }, 0);
    const movement = (start: Date, end: Date) => recentPayments.reduce((total, payment) => {
      const amount = Number(payment.amount || 0);
      const refund = Number(payment.refundAmount || 0);
      const paymentTime = payment.paymentDate.getTime();
      const refundTime = payment.refundedAt?.getTime();
      if (['SUCCESSFUL', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(payment.status)
        && paymentTime >= start.getTime() && paymentTime < end.getTime()
        && (payment.status !== 'REFUNDED' || refundTime !== undefined)) total += amount;
      if (refundTime !== undefined && refundTime >= start.getTime() && refundTime < end.getTime()) {
        if (payment.status === 'PARTIALLY_REFUNDED') total -= refund;
        if (payment.status === 'REFUNDED') total -= amount;
      }
      return total;
    }, 0);

    return {
      collected: Math.round(collected * 100) / 100,
      currentPeriod: Math.round(movement(currentStart, now) * 100) / 100,
      previousPeriod: Math.round(movement(previousStart, currentStart) * 100) / 100,
      available: true,
    };
  }

  private shouldLoad(
    enabled: boolean | undefined,
    permissions: Set<string>,
    permissionCode: string,
    enabledModules: Set<string>,
    moduleSlug: string,
    isSystemAdmin: boolean,
  ): boolean {
    return enabled !== false
      && enabledModules.has(moduleSlug)
      && (isSystemAdmin || permissions.has(permissionCode));
  }

  private async safeLoad<T>(label: string, fallback: T, loader: () => Promise<T>): Promise<T> {
    try {
      return await loader();
    } catch (error) {
      logger.warn('[DashboardService] Failed to load summary segment', {
        segment: label,
        error: error instanceof Error ? error.message : String(error),
      });
      return fallback;
    }
  }

  private async getRecentInspections(tenantId: string, dataAccess?: DataAccessContext): Promise<InspectionItem[]> {
    const leadAccessWhere = buildLeadAccessWhere(dataAccess);
    const clientAccessWhere = buildClientAccessWhere(dataAccess);
    const inspections = await prisma.leadInspection.findMany({
      where: {
        tenantId,
        inspectionDate: { not: null },
        ...(
          dataAccess?.hasFullAccess
            ? {}
            : {
                OR: [
                  ...(Object.keys(leadAccessWhere).length > 0 ? [{ lead: leadAccessWhere }] : []),
                  ...(Object.keys(clientAccessWhere).length > 0 ? [{ client: clientAccessWhere }] : []),
                ],
              }
        ),
      },
      include: {
        lead: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            companyName: true,
            propertyAddress: true,
            city: true,
            state: true,
            zipCode: true,
          },
        },
        client: {
          select: {
            id: true,
            clientName: true,
            companyName: true,
            primaryEmail: true,
            primaryPhone: true,
            streetAddress: true,
            city: true,
            province: true,
            postalCode: true,
          },
        },
      },
      orderBy: [{ inspectionDate: 'asc' }, { createdAt: 'desc' }],
      take: 20,
    });

    return inspections.map((inspection) => ({
      id: inspection.id,
      inspectionDate: inspection.inspectionDate,
      inspectionType: inspection.inspectionType,
      totalEstimate: inspection.totalEstimate ? Number(inspection.totalEstimate) : null,
      leadId: inspection.leadId,
      clientId: inspection.clientId,
      lead: inspection.lead
        ? {
            id: inspection.lead.id,
            firstName: inspection.lead.firstName,
            lastName: inspection.lead.lastName,
            companyName: inspection.lead.companyName,
            propertyAddress: inspection.lead.propertyAddress,
            city: inspection.lead.city,
            state: inspection.lead.state,
            zipCode: inspection.lead.zipCode,
          }
        : null,
      client: inspection.client
        ? {
            id: inspection.client.id,
            clientName: inspection.client.clientName,
            companyName: inspection.client.companyName,
            primaryEmail: inspection.client.primaryEmail,
            primaryPhone: inspection.client.primaryPhone,
            streetAddress: inspection.client.streetAddress,
            city: inspection.client.city,
            province: inspection.client.province,
            postalCode: inspection.client.postalCode,
          }
        : null,
    }));
  }

  async getSummary(input: {
    tenantId: string;
    permissions: string[];
    enabledModules: string[];
    isSystemAdmin?: boolean;
    dataAccess?: DataAccessContext;
    includes?: DashboardSummaryIncludes;
  }): Promise<DashboardSummaryDto> {
    const permissions = new Set(input.permissions);
    const enabledModules = new Set(input.enabledModules);
    const includes = input.includes ?? {};
    const shouldLoad = (enabled: boolean | undefined, permission: string, moduleSlug: string) =>
      this.shouldLoad(enabled, permissions, permission, enabledModules, moduleSlug, Boolean(input.isSystemAdmin));

    const leadsPromise = shouldLoad(includes.includeLeads, PERMISSIONS.LEADS_VIEW, 'leads')
      ? this.safeLoad('leads', EMPTY_LEADS_RESULT, () => leadsService.getMany(input.tenantId, {
          limit: 20,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        }, input.dataAccess))
      : Promise.resolve(EMPTY_LEADS_RESULT);

    const invoicesPromise = shouldLoad(includes.includeInvoices, PERMISSIONS.INVOICES_VIEW, 'invoices')
      ? this.safeLoad('invoices', EMPTY_INVOICES_RESULT, () => invoicesService.getMany(input.tenantId, {
          limit: 20,
          sortBy: 'issueDate',
          sortOrder: 'desc',
        }))
      : Promise.resolve(EMPTY_INVOICES_RESULT);

    const revenuePromise = shouldLoad(includes.includeInvoices, PERMISSIONS.INVOICES_VIEW, 'invoices')
      && shouldLoad(includes.includeInvoices, PERMISSIONS.PAYMENTS_VIEW, 'payments')
      ? this.safeLoad<RevenueSummary>('revenue', { collected: 0, currentPeriod: 0, previousPeriod: 0, available: false },
          () => this.getRevenueSummary(input.tenantId))
      : Promise.resolve<RevenueSummary>({ collected: 0, currentPeriod: 0, previousPeriod: 0, available: false });

    const projectsPromise = shouldLoad(includes.includeProjects, PERMISSIONS.PROJECTS_VIEW, 'projects')
      ? this.safeLoad('projects', EMPTY_PROJECTS_RESULT, () => projectsService.getMany(input.tenantId, {
          limit: 20,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        }, input.dataAccess))
      : Promise.resolve(EMPTY_PROJECTS_RESULT);

    const clientsPromise = shouldLoad(includes.includeClients, PERMISSIONS.CLIENTS_VIEW, 'clients')
      ? this.safeLoad('clients', EMPTY_CLIENTS_RESULT, () => clientsService.getMany(input.tenantId, {
          limit: 20,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        }, input.dataAccess))
      : Promise.resolve(EMPTY_CLIENTS_RESULT);

    const tasksPromise = shouldLoad(includes.includeTasks, PERMISSIONS.TASKS_VIEW, 'tasks')
      ? this.safeLoad('tasks', EMPTY_TASK_STATS, () => tasksService.getStatistics(input.tenantId, input.dataAccess))
      : Promise.resolve(EMPTY_TASK_STATS);

    const quotesPromise = shouldLoad(includes.includeQuotes, PERMISSIONS.QUOTES_VIEW, 'finance')
      ? this.safeLoad('quotes', EMPTY_QUOTES_RESULT, () => quotesService.getMany(input.tenantId, {
          limit: 20,
          sortBy: 'createdAt',
          sortOrder: 'desc',
        }))
      : Promise.resolve(EMPTY_QUOTES_RESULT);

    const inspectionsPromise = isLegacyRoofingDeploymentEnabled()
      && shouldLoad(includes.includeInspections, PERMISSIONS.LEADS_VIEW, LEGACY_ROOFING_AUTOMATION_MODULE)
      ? this.safeLoad('inspections', [], () => this.getRecentInspections(input.tenantId, input.dataAccess))
      : Promise.resolve([]);

    const [leadsResult, invoicesResult, projectsResult, clientsResult, taskStats, quotesResult, inspections, revenue] =
      await Promise.all([
        leadsPromise,
        invoicesPromise,
        projectsPromise,
        clientsPromise,
        tasksPromise,
        quotesPromise,
        inspectionsPromise,
        revenuePromise,
      ]);

    return {
      leads: leadsResult.data,
      invoices: invoicesResult.data,
      projects: projectsResult.data,
      quotes: quotesResult.data,
      inspections,
      clients: clientsResult.data,
      projectsCount: projectsResult.meta.total,
      clientsCount: clientsResult.meta.total,
      pendingTasks: taskStats.todo + taskStats.inProgress,
      totalEarnings: revenue.collected,
      revenueCollected: revenue.collected,
      revenueCurrentPeriod: revenue.currentPeriod,
      revenuePreviousPeriod: revenue.previousPeriod,
      revenueAvailable: revenue.available,
    };
  }
}

export const dashboardService = new DashboardService();
