import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { projectsRepository } from './projects.repository';
import { normalizeProjectDto, ProjectQueryDto, toNumber } from './projects.dto';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../common/errors/HttpErrors';
import { AppError } from '../../common/errors/AppError';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { DataAccessContext } from '../../common/access/data-access';
import { liveInvoiceSyncService } from './live-invoice-sync.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import type { CRMEventMap, CRMEventName, DealStageChangedEvent, DealWonEvent } from '../../common/events/event-bus';
import { automationIdempotencyService } from '../automation/automation-idempotency.service';
import { isLegacyRoofingAutomationEnabled } from '../automation/legacy-automation.guard';
import { logger } from '../../common/utils/logger';
import { randomUUID } from 'crypto';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import { PERMISSIONS } from '../../common/constants/permissions';

export interface DealReadAccess {
  permissions: string[];
  enabledModules: string[];
  isSystemAdmin: boolean;
}

const NOT_FOUND_MESSAGES = new Set([
  'PROJECT_NOT_FOUND',
  'PROJECT_TASK_NOT_FOUND',
  'PROJECT_MATERIAL_NOT_FOUND',
  'PROJECT_LABOR_NOT_FOUND',
  'PROJECT_EXPENSE_NOT_FOUND',
  'PROJECT_CREW_ASSIGNMENT_NOT_FOUND',
  'PROJECT_DOCUMENT_NOT_FOUND',
  'PROJECT_PHOTO_NOT_FOUND',
  'PROJECT_NOTE_NOT_FOUND',
  'PROJECT_INSPECTION_NOT_FOUND',
  'PROJECT_CHANGE_ORDER_NOT_FOUND',
  'QUOTE_NOT_FOUND',
]);

const DEAL_STAGES = ['Qualification', 'Demo Scheduled', 'Demo Completed', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'] as const;

const DEAL_STAGE_PROBABILITY: Record<string, number> = {
  Qualification: 25,
  'Demo Scheduled': 40,
  'Demo Completed': 45,
  'Proposal Sent': 50,
  Negotiation: 60,
  Won: 100,
  Lost: 0,
};

const SALES_DEAL_HIDDEN_KEYS = new Set([
  'projectType',
  'propertyType',
  'roofType',
  'roofSquares',
  'roofPitch',
  'roofLayers',
  'stories',
  'shingleManufacturer',
  'shingleProduct',
  'shingleColor',
  'jobSiteAddress',
  'jobSiteAddress2',
  'jobSiteCity',
  'jobSiteState',
  'jobSiteZip',
  'jobSiteCountry',
  'latitude',
  'longitude',
  'isInsuranceJob',
  'insuranceCompany',
  'claimNumber',
  'policyNumber',
  'deductible',
  'dateOfLoss',
  'permitRequired',
  'permitNumber',
  'permitStatus',
  'permitPulledDate',
  'permitApprovedDate',
  'warrantyType',
  'warrantyYears',
  'stage',
  'projectStageHistory',
  'projectMaterials',
  'projectLaborEntries',
  'projectExpenses',
  'crewAssignments',
  'projectInspections',
  'changeOrders',
  'weatherDelays',
  'projectPhotos',
]);

function toSalesDealResponse<T>(value: T): T {
  if (typeof value === 'bigint') return value.toString() as T;
  if (Array.isArray(value)) {
    return value.map((item) => toSalesDealResponse(item)) as T;
  }
  if (!value || typeof value !== 'object' || value instanceof Date) return value;

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !SALES_DEAL_HIDDEN_KEYS.has(key))
      .map(([key, nestedValue]) => [key, toSalesDealResponse(nestedValue)]),
  ) as T;
}

function limitDealRelations<T>(deal: T, access: DealReadAccess): T {
  const result = deal as Record<string, unknown>;
  const canView = (permission: string, modules: string[]) =>
    modules.some((module) => access.enabledModules.includes(module))
    && (access.isSystemAdmin || hasPermissionWithAliases(access.permissions, permission));
  const relations: Array<[string, string, string[]]> = [
    ['client', PERMISSIONS.CLIENTS_VIEW, ['clients']],
    ['contacts', PERMISSIONS.CONTACTS_VIEW, ['clients']],
    ['lead', PERMISSIONS.LEADS_VIEW, ['leads']],
    ['quote', PERMISSIONS.QUOTES_VIEW, ['finance', 'quotes', 'proposals']],
    ['tasks', PERMISSIONS.TASKS_VIEW, ['tasks']],
    ['emails', PERMISSIONS.EMAILS_VIEW, ['letterbox', 'communication']],
    ['invoices', PERMISSIONS.INVOICES_VIEW, ['invoices']],
    ['payments', PERMISSIONS.PAYMENTS_VIEW, ['payments']],
    ['customerSubscriptions', PERMISSIONS.SUBSCRIPTIONS_VIEW, ['subscriptions']],
  ];
  for (const [key, permission, modules] of relations) {
    if (!canView(permission, modules)) delete result[key];
  }
  if (result._count && typeof result._count === 'object') {
    const counts = result._count as Record<string, unknown>;
    if (!canView(PERMISSIONS.INVOICES_VIEW, ['invoices'])) delete counts.invoices;
    if (!canView(PERMISSIONS.PAYMENTS_VIEW, ['payments'])) delete counts.payments;
  }
  return deal;
}

function mapProjectError(error: unknown): never {
  if (error instanceof AppError) {
    throw error;
  }

  if (error instanceof Error && NOT_FOUND_MESSAGES.has(error.message)) {
    throw new NotFoundError('Requested resource not found', ErrorCodes.RESOURCE_NOT_FOUND);
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      throw new ConflictError('A project resource with this unique value already exists', ErrorCodes.RESOURCE_ALREADY_EXISTS);
    }
    if (error.code === 'P2003') {
      throw new BadRequestError('Invalid related resource reference', ErrorCodes.INVALID_INPUT);
    }
  }

  if (error instanceof Error) {
    throw new BadRequestError(error.message, ErrorCodes.INVALID_INPUT);
  }

  throw new BadRequestError('Deal operation failed', ErrorCodes.INVALID_INPUT);
}

export class ProjectsService {
  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      mapProjectError(error);
    }
  }

  private async syncProjectRevenueState(
    projectId: string,
    tenantId: string,
    options?: { allowCompletedSync?: boolean; syncLegacyInvoiceDraft?: boolean },
  ) {
    const current = await projectsRepository.findById(projectId, tenantId);
    const isCompleted = (current as any)?.status === 'COMPLETED' || Boolean((current as any)?.isCompleted);
    if (isCompleted && !options?.allowCompletedSync) {
      return;
    }

    await projectsRepository.recalculateFinancials(projectId, tenantId);
    if (options?.syncLegacyInvoiceDraft !== false) {
      await this.syncLegacyProjectInvoiceDraft(tenantId, projectId, options);
    }
  }

  private async syncLegacyProjectInvoiceDraft(
    tenantId: string,
    projectId: string,
    options?: { allowCompletedSync?: boolean },
  ) {
    if (!(await isLegacyRoofingAutomationEnabled(tenantId))) {
      return;
    }

    await liveInvoiceSyncService.syncProjectInvoiceDraft(tenantId, projectId, options);
  }

  private async getProjectDetailOrThrow(projectId: string, tenantId: string) {
    const project = await projectsRepository.findById(projectId, tenantId);
    if (!project) {
      throw new NotFoundError('Deal not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return project;
  }

  private async validateDealReferences(tenantId: string, data: Record<string, any>, current?: Record<string, any>, clientDb: Prisma.TransactionClient | typeof prisma = prisma) {
    const clientId = data.clientId !== undefined ? data.clientId : current?.clientId;
    const contactId = data.contactId !== undefined ? data.contactId : current?.contactId;
    const leadId = data.leadId !== undefined ? data.leadId : current?.leadId;
    const ownerId = data.dealOwnerId || data.salesRepId || data.projectManagerId || current?.dealOwnerId || current?.salesRepId || current?.projectManagerId;
    const sourceId = data.sourceId !== undefined ? data.sourceId : current?.sourceId;
    const quoteId = data.quoteId !== undefined ? data.quoteId : current?.quoteId;

    if (clientId) {
      const client = await clientDb.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } });
      if (!client) {
        throw new BadRequestError('Linked account does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    if (contactId) {
      const contact = await clientDb.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true, companyId: true } });
      if (!contact) {
        throw new BadRequestError('Linked contact does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (clientId && contact.companyId !== clientId) {
        throw new BadRequestError('Linked contact must belong to the selected account', ErrorCodes.VALIDATION_FAILED);
      }
    }

    if (leadId) {
      const lead = await clientDb.lead.findFirst({ where: { id: leadId, tenantId }, select: { id: true } });
      if (!lead) {
        throw new BadRequestError('Linked lead does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    if (ownerId) {
      const owner = await clientDb.employee.findFirst({ where: { id: ownerId, tenantId, isActive: true }, select: { id: true } });
      if (!owner) {
        throw new BadRequestError('Linked owner does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    if (sourceId) {
      const source = await clientDb.leadSource.findFirst({ where: { id: sourceId, tenantId }, select: { id: true } });
      if (!source) {
        throw new BadRequestError('Linked source does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    if (quoteId) {
      const quote = await clientDb.quote.findFirst({ where: { id: quoteId, tenantId }, select: { id: true, clientId: true, leadId: true } });
      if (!quote) {
        throw new BadRequestError('Linked proposal does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      if (clientId && quote.clientId && quote.clientId !== clientId) {
        throw new BadRequestError('Linked proposal belongs to a different account', ErrorCodes.VALIDATION_FAILED);
      }
      if (leadId && quote.leadId && quote.leadId !== leadId) {
        throw new BadRequestError('Linked proposal belongs to a different lead', ErrorCodes.VALIDATION_FAILED);
      }
    }
  }

  async create(tenantId: string, data: Record<string, any>, createdById?: string) {
    const dto = normalizeProjectDto(data);
    return this.guarded(async () => {
      const { project, contactLinkCreated } = await prisma.$transaction(async (tx) => {
        const project = await projectsRepository.create(tenantId, dto, createdById, tx);
        const contactLinkCreated = await this.ensureDealContactLink(tenantId, project.id, (project as any).contactId, tx);
        return { project, contactLinkCreated };
      });
      if (contactLinkCreated) this.logDealContactLink(tenantId, project.id, (project as any).contactId, createdById);
      await this.syncProjectRevenueState(project.id, tenantId);
      return this.getProjectDetailOrThrow(project.id, tenantId);
    });
  }

  async createDeal(tenantId: string, data: Record<string, any>, createdById?: string) {
    const dto = normalizeProjectDto({
      ...data,
      dealStatus: this.canonicalDealStage(data.dealStatus || data.stage || 'Qualification'),
      status: data.status || 'ACTIVE',
      projectType: data.projectType || 'OTHER',
      propertyType: data.propertyType || 'COMMERCIAL',
    });

    return this.guarded(async () => {
      const { deal, contactLinkCreated } = await prisma.$transaction(async (tx) => {
        await this.validateDealReferences(tenantId, dto, undefined, tx);
        await this.attachDealContactFromPayload(tenantId, dto, undefined, tx);
        this.validateDealInput(dto);
        const created = await projectsRepository.create(tenantId, dto, createdById, tx);
        const contactLinkCreated = await this.ensureDealContactLink(tenantId, created.id, (created as any).contactId, tx);
        await this.enqueueDealCreated(tx, tenantId, created);
        return { deal: created, contactLinkCreated };
      });
      if (contactLinkCreated) this.logDealContactLink(tenantId, deal.id, (deal as any).contactId, createdById);
      await this.syncProjectRevenueState(deal.id, tenantId, { syncLegacyInvoiceDraft: false });
      const detail = await this.getProjectDetailOrThrow(deal.id, tenantId);
      return toSalesDealResponse(detail);
    });
  }

  private async createFromQuoteRecord(
    tenantId: string,
    quoteId: string,
    userId?: string,
    syncLegacyInvoiceDraft = true,
  ) {
    return this.guarded(async () => {
      const project = await projectsRepository.createFromQuote(tenantId, quoteId, userId, async (tx, created) => {
        await this.enqueueDealCreated(tx, tenantId, created);
        await this.enqueueDealWon(tx, tenantId, created, `proposal-conversion:${quoteId}`);
      });
      const projectId = (project as any)?.id;
      if (!projectId) {
        throw new NotFoundError('Deal not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      await this.syncProjectRevenueState(projectId, tenantId, { syncLegacyInvoiceDraft });
      return this.getProjectDetailOrThrow(projectId, tenantId);
    });
  }

  async createFromQuote(tenantId: string, quoteId: string, userId?: string) {
    return this.createFromQuoteRecord(tenantId, quoteId, userId, true);
  }

  async createDealFromQuote(tenantId: string, quoteId: string, userId?: string) {
    return toSalesDealResponse(await this.createFromQuoteRecord(tenantId, quoteId, userId, false));
  }

  async getById(id: string, tenantId: string) {
    return this.guarded(async () => {
      const current = await this.getProjectDetailOrThrow(id, tenantId);
      const isCompleted = (current as any)?.status === 'COMPLETED' || Boolean((current as any)?.isCompleted);
      if (!isCompleted) {
        await this.syncLegacyProjectInvoiceDraft(tenantId, id);
      }
      return this.getProjectDetailOrThrow(id, tenantId);
    });
  }

  async getDealById(id: string, tenantId: string, access: DealReadAccess) {
    return this.guarded(async () => limitDealRelations(
      toSalesDealResponse(await this.getProjectDetailOrThrow(id, tenantId)), access,
    ));
  }

  async getMany(tenantId: string, query: ProjectQueryDto, dataAccess?: DataAccessContext) {
    return this.guarded(async () => {
      const { data, total } = await projectsRepository.findMany(tenantId, query, dataAccess);
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;
      const totalPages = Math.ceil(total / limit);

      return {
        data,
        meta: {
          page,
          limit,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      };
    });
  }

  async getDeals(tenantId: string, query: ProjectQueryDto, dataAccess?: DataAccessContext) {
    const result = await this.getMany(tenantId, query, dataAccess);
    return { ...result, data: toSalesDealResponse(result.data) };
  }

  async getDealsByStage(tenantId: string, query: ProjectQueryDto, dataAccess?: DataAccessContext) {
    return this.guarded(async () => {
      const { data } = await this.getMany(tenantId, { ...query, limit: query.limit ?? 500 }, dataAccess);
      const columns = DEAL_STAGES.map((stage) => {
        const deals = data.filter((deal: any) => this.canonicalDealStage(deal.dealStatus) === stage);
        return {
          stage,
          probability: DEAL_STAGE_PROBABILITY[stage],
          count: deals.length,
          value: deals.reduce((sum: number, deal: any) => sum + this.getDealValue(deal), 0),
          deals,
        };
      });

      return toSalesDealResponse({
        stages: columns,
        totals: {
          count: data.length,
          open: data.filter((deal: any) => !['Won', 'Lost'].includes(this.canonicalDealStage(deal.dealStatus))).length,
          won: data.filter((deal: any) => this.canonicalDealStage(deal.dealStatus) === 'Won').length,
          lost: data.filter((deal: any) => this.canonicalDealStage(deal.dealStatus) === 'Lost').length,
          value: data.reduce((sum: number, deal: any) => sum + this.getDealValue(deal), 0),
        },
      });
    });
  }

  async getKanban(tenantId: string, dataAccess?: DataAccessContext) {
    return this.guarded(() => projectsRepository.getKanban(tenantId, dataAccess));
  }

  async getCalendar(tenantId: string, dataAccess?: DataAccessContext) {
    return this.guarded(() => projectsRepository.getCalendar(tenantId, dataAccess));
  }

  async getMap(tenantId: string, dataAccess?: DataAccessContext) {
    return this.guarded(() => projectsRepository.getMap(tenantId, dataAccess));
  }

  async getSummaryStats(tenantId: string, dataAccess?: DataAccessContext) {
    return this.guarded(() => projectsRepository.getSummaryStats(tenantId, dataAccess));
  }

  async update(
    id: string,
    tenantId: string,
    data: Record<string, any>,
    actorUserId?: string,
    options?: { syncLegacyInvoiceDraft?: boolean },
  ) {
    const dto = normalizeProjectDto(data);
    return this.guarded(async () => {
      if (dto.dealStatus) {
        dto.dealStatus = this.canonicalDealStage(dto.dealStatus);
      }
      const mutationId = randomUUID();
      const { project, contactLinkCreated } = await prisma.$transaction(async (tx) => {
        const before = await projectsRepository.findById(id, tenantId, tx);
        if (!before) throw new NotFoundError('Deal not found', ErrorCodes.RESOURCE_NOT_FOUND);
        await this.validateDealReferences(tenantId, dto, before as any, tx);
        await this.attachDealContactFromPayload(tenantId, dto, before as any, tx);
        this.validateDealInput(dto, before as any);

        let updated;
        try {
          updated = await projectsRepository.update(id, tenantId, dto, tx, before.updatedAt);
        } catch (error) {
          if ((error as { code?: string })?.code === 'P2025') {
            throw new ConflictError('Deal changed while you were editing it. Refresh and try again.', ErrorCodes.INVALID_INPUT);
          }
          throw error;
        }
        const fromStage = this.canonicalDealStage((before as any).dealStatus);
        const toStage = this.canonicalDealStage((updated as any).dealStatus);
        if (fromStage !== toStage) {
          await this.enqueueDealStageChanged(tx, tenantId, updated, before, mutationId, actorUserId);
          if (toStage === 'Won') await this.enqueueDealWon(tx, tenantId, updated, mutationId);
          if (toStage === 'Lost') await this.enqueueDealLost(tx, tenantId, updated, mutationId);
        }

        const previousValue = this.getDealValue(before as any);
        const nextValue = this.getDealValue(updated as any);
        if (previousValue !== nextValue) {
          await this.enqueueDealValueChanged(tx, tenantId, updated, previousValue, nextValue, mutationId);
        }
        const previousOwner = this.getDealOwner(before as any);
        const nextOwner = this.getDealOwner(updated as any);
        if (previousOwner !== nextOwner) {
          await this.enqueueDealOwnerChanged(tx, tenantId, updated, previousOwner, nextOwner, mutationId);
        }
        const contactLinkCreated = await this.ensureDealContactLink(tenantId, updated.id, (updated as any).contactId, tx);
        return { project: updated, contactLinkCreated };
      });
      if (contactLinkCreated) this.logDealContactLink(tenantId, project.id, (project as any).contactId, actorUserId);
      await this.syncProjectRevenueState(project.id, tenantId, options);
      return this.getProjectDetailOrThrow(project.id, tenantId);
    });
  }

  async updateDeal(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    return toSalesDealResponse(await this.update(id, tenantId, data, actorUserId, {
      syncLegacyInvoiceDraft: false,
    }));
  }

  async moveDealStage(id: string, tenantId: string, stage: string, data: Record<string, any> = {}, actorUserId?: string) {
    const targetStage = this.canonicalDealStage(stage);
    return this.updateDeal(id, tenantId, {
      ...data,
      dealStatus: targetStage,
      probability: data.probability ?? DEAL_STAGE_PROBABILITY[targetStage],
      status: targetStage === 'Won' ? 'COMPLETED' : targetStage === 'Lost' ? 'CANCELLED' : 'ACTIVE',
      closedDate: ['Won', 'Lost'].includes(targetStage) ? data.closedDate || new Date() : data.closedDate,
    }, actorUserId);
  }

  async markDealWon(id: string, tenantId: string, data: Record<string, any> = {}, actorUserId?: string) {
    return this.moveDealStage(id, tenantId, 'Won', data, actorUserId);
  }

  async markDealLost(id: string, tenantId: string, data: Record<string, any> = {}, actorUserId?: string) {
    if (!data.lostReason) {
      const current = await this.getProjectDetailOrThrow(id, tenantId);
      if (!(current as any).lostReason) {
        throw new BadRequestError('Lost reason is required when a deal is marked Lost', ErrorCodes.VALIDATION_FAILED);
      }
    }
    return this.moveDealStage(id, tenantId, 'Lost', data, actorUserId);
  }

  async processDealStageChange(event: DealStageChangedEvent): Promise<void> {
    if (!event.tenantId || !event.dealId || event.projectId !== event.dealId) {
      throw new BadRequestError('A tenant-scoped Deal stage event is required');
    }
    if (await isLegacyRoofingAutomationEnabled(event.tenantId)) return;
    await this.runDealStageAutomation(
      event.tenantId, event.dealId, event.newStageName,
      { lostReason: event.lostReason }, event.changedById,
    );
  }

  async processDealWon(event: DealWonEvent): Promise<void> {
    const dealId = event.dealId || event.projectId;
    if (!dealId) return;
    if (!event.tenantId || (event.dealId && event.projectId && event.dealId !== event.projectId)) {
      throw new BadRequestError('A tenant-scoped Deal won event is required');
    }
    if (await isLegacyRoofingAutomationEnabled(event.tenantId)) return;
    await this.runDealStageAutomation(event.tenantId, dealId, 'Won');
  }

  private async runDealStageAutomation(
    tenantId: string,
    projectId: string,
    dealStatus: string,
    previousProject?: any,
    actorUserId?: string,
  ): Promise<void> {
    const project = await projectsRepository.findById(projectId, tenantId);
    const targetStage = this.canonicalDealStage(dealStatus);
    if (!project || this.canonicalDealStage((project as any).dealStatus) !== targetStage) return;
    const normalizedStatus = this.normalizeDealStage(targetStage);
    const key = automationIdempotencyService.buildKey(
      tenantId,
      'deal.stageChanged',
      'Deal',
      projectId,
      `stage-workflow:${normalizedStatus}`,
    );

    const claim = await automationIdempotencyService.runOnce(tenantId, key, {
      eventName: 'deal.stageChanged',
      entityType: 'Deal',
      entityId: projectId,
      actionType: `stage-workflow:${normalizedStatus}`,
    }, async () => {
      const current = await projectsRepository.findById(projectId, tenantId);
      if (!current || this.canonicalDealStage((current as any).dealStatus) !== targetStage) {
        return { stage: normalizedStatus, superseded: true };
      }
      if (normalizedStatus === 'demo scheduled') {
        await this.ensureDemoAutomation(tenantId, current as any, actorUserId);
      } else if (normalizedStatus === 'proposal sent') {
        await this.ensureProposalAutomation(tenantId, current as any, actorUserId);
      } else if (normalizedStatus === 'demo completed') {
        await this.ensureDemoCompletedAutomation(tenantId, current as any, actorUserId);
      } else if (normalizedStatus === 'won') {
        await this.ensureDealWonAutomation(tenantId, current as any, actorUserId);
      } else if (normalizedStatus === 'lost') {
        await this.ensureDealLostAutomation(tenantId, current as any, previousProject, actorUserId);
      }
      return { stage: normalizedStatus };
    });
    if (!claim.executed) {
      const persisted = await automationIdempotencyService.getByKey(tenantId, key);
      if (persisted?.status !== 'COMPLETED') {
        throw new ServiceUnavailableError('Deal stage workflow is still pending; retry durable delivery');
      }
    }
  }

  private normalizeDealStage(value: string | null | undefined): string {
    return String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  }

  private canonicalDealStage(value: string | null | undefined): string {
    const normalized = this.normalizeDealStage(value || 'Qualification');
    const map: Record<string, string> = {
      qualification: 'Qualification',
      qualified: 'Qualification',
      'demo scheduled': 'Demo Scheduled',
      'demo booked': 'Demo Scheduled',
      'demo completed': 'Demo Completed',
      'demo done': 'Demo Completed',
      'proposal sent': 'Proposal Sent',
      proposal: 'Proposal Sent',
      negotiation: 'Negotiation',
      won: 'Won',
      closed: 'Won',
      lost: 'Lost',
    };
    return map[normalized] || 'Qualification';
  }

  private validateDealInput(data: Record<string, any>, current?: Record<string, any>) {
    const nextClientId = data.clientId !== undefined ? data.clientId : current?.clientId;
    const targetStage = data.dealStatus ? this.canonicalDealStage(data.dealStatus) : this.canonicalDealStage(current?.dealStatus);
    const nextValue = this.getDealValue({ ...current, ...data });

    if (data.clientId === null || data.clientId === '') {
      throw new BadRequestError('A deal must belong to an Account', ErrorCodes.VALIDATION_FAILED);
    }

    if (!nextClientId && data.dealStatus) {
      throw new BadRequestError('A deal must belong to an Account', ErrorCodes.VALIDATION_FAILED);
    }

    const nextContactId = data.contactId !== undefined ? data.contactId : current?.contactId;
    const hasKnownDealContacts = Array.isArray(current?.contacts) && current.contacts.length > 0;
    if (!nextContactId && !hasKnownDealContacts) {
      throw new BadRequestError('A deal must have at least one Contact', ErrorCodes.VALIDATION_FAILED);
    }

    if (targetStage === 'Won' && nextValue <= 0) {
      throw new BadRequestError('Won deals must have a deal value', ErrorCodes.VALIDATION_FAILED);
    }

    if (targetStage === 'Lost' && !(data.lostReason || current?.lostReason)) {
      throw new BadRequestError('Lost reason is required when a deal is marked Lost', ErrorCodes.VALIDATION_FAILED);
    }
  }

  private async ensureDealContactLink(
    tenantId: string,
    dealId: string,
    contactId: string | null | undefined,
    clientDb: Prisma.TransactionClient | typeof prisma = prisma,
  ): Promise<boolean> {
    if (!contactId) return false;

    const existing = await clientDb.contactDeal.findFirst({
      where: { tenantId, contactId, dealId },
    });
    if (existing) {
      if (!existing.isPrimary || existing.role !== 'Decision Maker') {
        await clientDb.contactDeal.update({
          where: { id: existing.id },
          data: { isPrimary: true, role: existing.role || 'Decision Maker' },
        });
      }
      return false;
    }

    await clientDb.contactDeal.create({
      data: {
        tenantId,
        contactId,
        dealId,
        role: 'Decision Maker',
        isPrimary: true,
      },
    });
    return true;
  }

  private logDealContactLink(tenantId: string, dealId: string, contactId: string | null | undefined, actorUserId?: string) {
    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: dealId,
      action: 'UPDATE',
      module: 'deals',
      description: 'Primary contact linked to deal',
      userId: actorUserId,
      metadata: { contactId },
    });
  }

  private async attachDealContactFromPayload(tenantId: string, data: Record<string, any>, current?: Record<string, any>, clientDb: Prisma.TransactionClient | typeof prisma = prisma) {
    if (data.contactId || current?.contactId) return;
    const clientId = data.clientId || current?.clientId;
    if (!clientId) return;

    const fullName = [data.firstName, data.lastName].filter(Boolean).join(' ').trim() || data.leadName || data.contactName;
    const email = String(data.email || '').trim();
    const phone = String(data.phone || data.mobileNo || '').trim();
    if (!fullName && !email && !phone) return;
    if (!email) {
      throw new BadRequestError('A new deal Contact requires an email address, or select an existing Contact', ErrorCodes.VALIDATION_FAILED);
    }

    const matches = await clientDb.contact.findMany({
      where: {
        tenantId,
        email: { equals: email, mode: 'insensitive' },
      },
      take: 2,
    });
    if (matches.length > 1) {
      throw new BadRequestError('Multiple Contacts use this email address. Select the correct Contact.', ErrorCodes.VALIDATION_FAILED);
    }
    const existing = matches[0];

    if (existing?.companyId && existing.companyId !== clientId) {
      throw new BadRequestError(
        'The matching Contact belongs to another Account. Select the correct Contact or use a different email address.',
        ErrorCodes.VALIDATION_FAILED,
      );
    }

    const contact = existing || await clientDb.contact.create({
      data: {
        tenantId,
        companyId: clientId,
        type: 'LEAD',
        contactName: fullName || email,
        firstName: data.firstName || null,
        lastName: data.lastName || null,
        email,
        officePhone: data.phone || null,
        mobilePhone: data.mobileNo || data.phone || null,
        jobTitle: data.jobTitle || null,
        relationshipStatus: 'Active',
        assignedToId: data.dealOwnerId || data.salesRepId || data.projectManagerId || null,
        isPrimaryContact: true,
      },
    });

    if (!contact.companyId) {
      await clientDb.contact.update({ where: { id_tenantId: { id: contact.id, tenantId } }, data: { companyId: clientId } });
    }
    data.contactId = contact.id;
  }

  private addDays(date: Date, days: number): Date {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
  }

  private nextBusinessDate(daysFromNow: number, hour = 10): Date {
    const date = this.addDays(new Date(), daysFromNow);
    date.setHours(hour, 0, 0, 0);
    while (date.getDay() === 0 || date.getDay() === 6) {
      date.setDate(date.getDate() + 1);
    }
    return date;
  }

  private getDealOwner(project: any): string | null {
    return project.dealOwnerId || project.salesRepId || project.projectManagerId || null;
  }

  private async resolveAutomationCreator(tenantId: string, project: any, actorUserId?: string): Promise<string | null> {
    const creatorId = actorUserId || project.createdById;
    if (!creatorId) return null;
    const employee = await prisma.employee.findFirst({
      where: {
        tenantId,
        isActive: true,
        OR: [{ id: creatorId }, { userId: creatorId }],
      },
      select: { id: true },
    });
    return employee?.id || null;
  }

  private getDealValue(project: any): number {
    return toNumber(project.dealValue ?? project.expectedDealValue ?? project.contractValue ?? project.budget ?? project.total ?? 0);
  }

  private async recordDealEvent<E extends CRMEventName>(
    tx: Prisma.TransactionClient,
    eventName: E,
    payload: CRMEventMap[E],
    dealId: string,
    dedupeKey: string,
  ) {
    try {
      await domainEventOutbox.enqueue(tx, eventName, payload, { entityType: 'Deal', entityId: dealId, dedupeKey });
    } catch (error) {
      logger.error('[ProjectsService] Unable to record durable deal event', {
        tenantId: payload.tenantId,
        dealId,
        eventName,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new ServiceUnavailableError('Deal automation event could not be recorded. No deal changes were saved; please retry.');
    }
  }

  private dealEventPayload(tenantId: string, project: any) {
    const ownerId = this.getDealOwner(project) || undefined;
    return {
      tenantId,
      dealId: project.id,
      projectId: project.id,
      dealName: project.name || project.organizationName || project.leadName || 'Deal',
      clientId: project.clientId || undefined,
      contactId: project.contactId || undefined,
      leadId: project.leadId || undefined,
      value: this.getDealValue(project),
      probability: project.probability !== null && project.probability !== undefined ? Number(project.probability) : undefined,
      ownerId,
      ownerUserId: undefined,
    };
  }

  private async enqueueDealCreated(tx: Prisma.TransactionClient, tenantId: string, project: any) {
    await this.recordDealEvent(tx, 'deal.created', {
      ...this.dealEventPayload(tenantId, project),
      stageName: this.canonicalDealStage(project.dealStatus),
      expectedCloseDate: project.expectedClosureDate || undefined,
    }, project.id, `deal.created:${project.id}`);
  }

  private async enqueueDealStageChanged(tx: Prisma.TransactionClient, tenantId: string, project: any, previousProject: any, mutationId: string, changedById?: string) {
    await this.recordDealEvent(tx, 'deal.stageChanged', {
      ...this.dealEventPayload(tenantId, project),
      previousStageName: this.canonicalDealStage(previousProject?.dealStatus),
      newStageName: this.canonicalDealStage(project.dealStatus),
      lostReason: project.lostReason || previousProject?.lostReason || undefined,
      changedById,
    }, project.id, `deal.stageChanged:${project.id}:${mutationId}`);
  }

  private async enqueueDealValueChanged(tx: Prisma.TransactionClient, tenantId: string, project: any, previousValue: number, newValue: number, mutationId: string) {
    await this.recordDealEvent(tx, 'deal.valueChanged', {
      tenantId,
      dealId: project.id,
      projectId: project.id,
      dealName: project.name || project.organizationName || 'Deal',
      previousValue,
      newValue,
      ownerId: this.getDealOwner(project) || undefined,
    }, project.id, `deal.valueChanged:${project.id}:${mutationId}`);
  }

  private async enqueueDealOwnerChanged(tx: Prisma.TransactionClient, tenantId: string, project: any, previousOwnerId: string | null, newOwnerId: string | null, mutationId: string) {
    await this.recordDealEvent(tx, 'deal.ownerChanged', {
      tenantId,
      dealId: project.id,
      projectId: project.id,
      dealName: project.name || project.organizationName || 'Deal',
      previousOwnerId: previousOwnerId || undefined,
      newOwnerId: newOwnerId || undefined,
    }, project.id, `deal.ownerChanged:${project.id}:${mutationId}`);
  }

  private async enqueueDealWon(tx: Prisma.TransactionClient, tenantId: string, project: any, mutationId: string) {
    await this.recordDealEvent(tx, 'deal.won', {
      tenantId,
      dealId: project.id,
      projectId: project.id,
      dealName: project.name || project.organizationName || 'Deal',
      leadId: project.leadId || undefined,
      leadName: project.leadName || project.name || undefined,
      clientId: project.clientId || undefined,
      quoteId: project.quoteId || undefined,
      total: this.getDealValue(project),
      ownerId: this.getDealOwner(project) || undefined,
    }, project.id, `deal.won:${project.id}:${mutationId}`);
  }

  private async enqueueDealLost(tx: Prisma.TransactionClient, tenantId: string, project: any, mutationId: string) {
    await this.recordDealEvent(tx, 'deal.lost', {
      tenantId,
      dealId: project.id,
      projectId: project.id,
      dealName: project.name || project.organizationName || 'Deal',
      clientId: project.clientId || undefined,
      leadId: project.leadId || undefined,
      lostReason: project.lostReason || 'Not specified',
      ownerId: this.getDealOwner(project) || undefined,
    }, project.id, `deal.lost:${project.id}:${mutationId}`);
  }

  private getDealContactEmail(project: any): string {
    return String(project.email || project.contact?.email || '').trim();
  }

  private async ensureTask(
    tenantId: string,
    project: any,
    input: {
      key: string;
      title: string;
      description?: string;
      dueDate: Date;
      priority?: 'LOW' | 'NORMAL' | 'MEDIUM' | 'HIGH' | 'URGENT';
      clientId?: string | null;
      leadId?: string | null;
      actorUserId?: string;
    },
  ) {
    const creatorEmployeeId = await this.resolveAutomationCreator(tenantId, project, input.actorUserId);
    const existing = await prisma.task.findFirst({
      where: {
        tenantId,
        projectId: project.id,
        referenceDoctype: 'DealAutomation',
        referenceDocname: `${project.id}:${input.key}`,
      },
    });

    if (existing) return existing;

    const task = await prisma.task.create({
      data: {
        tenantId,
        title: input.title,
        description: input.description || null,
        status: 'TODO',
        priority: input.priority || 'MEDIUM',
        dueDate: input.dueDate,
        assignedToId: this.getDealOwner(project),
        createdById: creatorEmployeeId,
        projectId: project.id,
        clientId: input.clientId || project.clientId || null,
        leadId: input.leadId || project.leadId || null,
        referenceDoctype: 'DealAutomation',
        referenceDocname: `${project.id}:${input.key}`,
      },
    });

    activityLogger.log({
      tenantId,
      entityType: 'Task',
      entityId: task.id,
      action: 'CREATE',
      module: 'deal-automation',
      description: input.title,
      userId: input.actorUserId,
      metadata: {
        dealId: project.id,
        clientId: input.clientId || project.clientId || null,
        leadId: input.leadId || project.leadId || null,
        automationKey: input.key,
      },
    });

    return task;
  }

  private async ensureDemoAutomation(tenantId: string, project: any, actorUserId?: string): Promise<void> {
    const creatorEmployeeId = await this.resolveAutomationCreator(tenantId, project, actorUserId);
    const existingMeeting = await prisma.calendarEvent.findFirst({
      where: {
        tenantId,
        eventType: 'MEETING',
        status: 'SCHEDULED',
        startTime: { gt: new Date() },
        OR: [
          { referenceDoctype: 'DealAutomation', referenceDocname: `${project.id}:demo` },
          { referenceDoctype: 'Deal', referenceDocname: project.id },
        ],
      },
      orderBy: { startTime: 'asc' },
    });
    const demoStart = existingMeeting
      ? new Date(existingMeeting.startTime)
      : project.expectedClosureDate ? new Date(project.expectedClosureDate) : this.nextBusinessDate(1, 10);
    if (Number.isNaN(demoStart.getTime())) demoStart.setTime(this.nextBusinessDate(1, 10).getTime());
    const demoEnd = existingMeeting ? new Date(existingMeeting.endTime) : new Date(demoStart);
    if (!existingMeeting) demoEnd.setHours(demoEnd.getHours() + 1);

    const meeting = existingMeeting || await prisma.calendarEvent.create({
      data: {
        tenantId,
        title: `Demo: ${project.organizationName || project.name}`,
        description: `Software demo for deal "${project.name}".`,
        eventType: 'MEETING',
        status: 'SCHEDULED',
        startTime: demoStart,
        endTime: demoEnd,
        timezone: 'UTC',
        reminderMinutes: 30,
        priority: 'HIGH',
        category: 'DEMO',
        createdById: creatorEmployeeId,
        clientId: project.clientId || null,
        leadId: project.leadId || null,
        referenceDoctype: 'DealAutomation',
        referenceDocname: `${project.id}:demo`,
      },
    });

    if (!existingMeeting) {
      activityLogger.log({
        tenantId,
        entityType: 'CalendarEvent',
        entityId: meeting.id,
        action: 'CREATE',
        module: 'deal-automation',
        description: `Demo meeting created for deal "${project.name}"`,
        userId: actorUserId,
        metadata: { dealId: project.id, clientId: project.clientId, leadId: project.leadId },
      });
    }

    await this.ensureDemoConfirmationDraft(tenantId, project, meeting, actorUserId);

    await this.ensureTask(tenantId, project, {
      key: 'demo-preparation',
      title: `Prepare demo: ${project.organizationName || project.name}`,
      description: `Prepare demo agenda, pain points, and Sales CRM workflow for "${project.name}".`,
      dueDate: this.addDays(demoStart, -1),
      priority: 'HIGH',
      actorUserId,
    });

    const followUpDate = this.addDays(demoEnd, 1);
    await this.ensureTask(tenantId, project, {
      key: 'demo-follow-up',
      title: `Follow up after demo: ${project.organizationName || project.name}`,
      description: `Review demo outcome and confirm next step for "${project.name}".`,
      dueDate: followUpDate,
      priority: 'HIGH',
      actorUserId,
    });

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: project.id,
      action: 'CREATE',
      module: 'deal-automation',
      description: `Demo scheduled automation prepared for deal "${project.name}"`,
      userId: actorUserId,
      metadata: { meetingId: meeting.id },
    });
  }

  private async ensureDemoConfirmationDraft(
    tenantId: string,
    project: any,
    meeting: any,
    actorUserId?: string,
  ): Promise<void> {
    const recipient = this.getDealContactEmail(project);
    if (!recipient) return;

    const existing = await prisma.email.findFirst({
      where: {
        tenantId,
        projectId: project.id,
        status: 'DRAFT',
        subject: { contains: `Demo confirmation` },
      },
    });
    if (existing) return;

    const email = await prisma.email.create({
      data: {
        tenantId,
        fromAddress: 'sales@zodo.ca',
        fromName: 'Zodo Sales',
        toAddresses: [{ email: recipient, name: project.leadName || project.organizationName || project.name }],
        subject: `Demo confirmation: ${project.organizationName || project.name}`,
        bodyText: `Hi,\n\nYour Sales CRM demo is scheduled for ${new Date(meeting.startTime).toLocaleString()}.\n\nWe look forward to showing how Sales CRM can help your sales team manage leads, accounts, proposals, and follow-ups.\n\nThanks,\nZodo Sales`,
        status: 'DRAFT',
        folder: 'DRAFTS',
        isRead: true,
        sentById: project.createdById || null,
        clientId: project.clientId || null,
        contactId: project.contactId || null,
        leadId: project.leadId || null,
        projectId: project.id,
        scheduledFor: new Date(meeting.startTime),
      },
    });

    activityLogger.log({
      tenantId,
      entityType: 'Email',
      entityId: email.id,
      action: 'CREATE',
      module: 'deal-automation',
      description: `Demo confirmation email drafted for ${recipient}`,
      userId: actorUserId,
      metadata: { recipient, meetingId: meeting.id, dealId: project.id },
    });
  }

  private async ensureDemoCompletedAutomation(tenantId: string, project: any, actorUserId?: string): Promise<void> {
    await prisma.project.update({
      where: { id: project.id },
      data: { nextStep: 'Send proposal' },
    });

    await this.ensureTask(tenantId, project, {
      key: 'send-proposal',
      title: `Send proposal: ${project.organizationName || project.name}`,
      description: `Demo completed for "${project.name}". Capture outcome and send proposal.`,
      dueDate: this.nextBusinessDate(1, 10),
      priority: 'HIGH',
      actorUserId,
    });

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: project.id,
      action: 'STATUS_CHANGE',
      module: 'deal-automation',
      description: `Demo completed for deal "${project.name}". Next step set to send proposal.`,
      userId: actorUserId,
      metadata: { nextStep: 'Send proposal' },
    });
  }

  private async ensureProposalAutomation(tenantId: string, project: any, actorUserId?: string): Promise<void> {
    await this.ensureTask(tenantId, project, {
      key: 'proposal-follow-up',
      title: `Follow up on proposal: ${project.organizationName || project.name}`,
      description: `Confirm proposal delivery for deal "${project.name}" and follow up with the client.`,
      dueDate: this.nextBusinessDate(2, 10),
      priority: 'HIGH',
      actorUserId,
    });

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: project.id,
      action: 'CREATE',
      module: 'deal-automation',
      description: `Proposal follow-up prepared for deal "${project.name}"`,
      userId: actorUserId,
      metadata: { dealId: project.id },
    });
  }

  private async ensureDealWonAutomation(tenantId: string, project: any, actorUserId?: string): Promise<void> {
    if (!project.clientId) {
      throw new BadRequestError('A client/account is required before marking a deal Won', ErrorCodes.VALIDATION_FAILED);
    }

    const followUpDate = this.addDays(new Date(), 30);

    await prisma.client.update({
      where: { id_tenantId: { id: project.clientId, tenantId } },
      data: {
        status: 'ACTIVE',
        lifecycleStage: 'ONBOARDING',
        nextFollowUp: followUpDate,
      },
    });

    if (project.leadId) {
      await prisma.lead.update({
        where: { id_tenantId: { id: project.leadId, tenantId } },
        data: {
          status: 'WON',
          converted: true,
          convertedAt: new Date(),
          convertedToClientId: project.clientId,
          convertedToDealId: project.id,
          convertedToContactId: project.contactId || undefined,
        },
      });
    }

    await prisma.project.update({
      where: { id: project.id },
      data: {
        status: 'COMPLETED',
        closedDate: project.closedDate || new Date(),
      },
    });

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: project.id,
      action: 'STATUS_CHANGE',
      module: 'deal-automation',
      description: `Deal won automation completed for "${project.name}"`,
      userId: actorUserId,
      metadata: { clientId: project.clientId },
    });
  }

  private async ensureDealLostAutomation(
    tenantId: string,
    project: any,
    previousProject: any,
    actorUserId?: string,
  ): Promise<void> {
    await prisma.project.update({
      where: { id: project.id },
      data: {
        status: 'CANCELLED',
        closedDate: project.closedDate || new Date(),
      },
    });

    if (project.leadId) {
      await prisma.lead.update({
        where: { id_tenantId: { id: project.leadId, tenantId } },
        data: {
          status: 'LOST',
          lostReason: project.lostReason || previousProject?.lostReason || 'Not specified',
          lostNotes: project.lostNotes || previousProject?.lostNotes || null,
          closedAt: new Date(),
        },
      });
    }

    if (project.expectedClosureDate) {
      await this.ensureTask(tenantId, project, {
        key: 'lost-follow-up',
        title: `Future follow-up for lost deal: ${project.organizationName || project.name}`,
        description: `Deal was lost. Reason: ${project.lostReason || previousProject?.lostReason || 'Not specified'}. Revisit if timing changes.`,
        dueDate: new Date(project.expectedClosureDate),
        priority: 'NORMAL',
        actorUserId,
      });
    }

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: project.id,
      action: 'STATUS_CHANGE',
      module: 'deal-automation',
      description: `Deal lost automation completed for "${project.name}"`,
      userId: actorUserId,
      metadata: {
        lostReason: project.lostReason || previousProject?.lostReason,
        followUpDate: project.expectedClosureDate || null,
      },
    });
  }

  async updateStage(id: string, tenantId: string, stageId: string, changedById?: string, notes?: string) {
    if (!await isLegacyRoofingAutomationEnabled(tenantId)) {
      throw new BadRequestError('This stage workflow is not available for this Sales CRM tenant');
    }
    return this.guarded(() => projectsRepository.updateStage(
      id, tenantId, stageId, changedById, notes,
      async (tx, before, updated, historyId) => {
        await domainEventOutbox.enqueue(tx, 'project.stageChanged', {
          tenantId,
          projectId: id,
          projectName: updated.name || '',
          clientId: updated.clientId || undefined,
          clientName: updated.client?.clientName || undefined,
          previousStageSlug: before.stage?.slug || undefined,
          previousStageName: before.stage?.name || undefined,
          newStageSlug: updated.stage.slug,
          newStageName: updated.stage.name,
          contractValue: updated.contractValue ? Number(updated.contractValue) : undefined,
          changedById,
          projectManagerId: updated.projectManagerId || undefined,
          salesRepId: updated.salesRepId || undefined,
        }, { entityType: 'Project', entityId: id, dedupeKey: `project.stageChanged:${id}:${historyId}` });
      },
    ));
  }

  async updateStatus(id: string, tenantId: string, status: string) {
    return this.guarded(async () => {
      const project = await projectsRepository.updateStatus(id, tenantId, status);
      const allowCompletedSync = status === 'COMPLETED';
      await this.syncProjectRevenueState(project.id, tenantId, { allowCompletedSync });
      return this.getProjectDetailOrThrow(project.id, tenantId);
    });
  }

  async assignProjectManager(id: string, tenantId: string, projectManagerId?: string | null) {
    return this.guarded(() => projectsRepository.assignProjectManager(id, tenantId, projectManagerId));
  }

  async delete(id: string, tenantId: string) {
    return this.guarded(async () => {
      await projectsRepository.softDelete(id, tenantId);
    });
  }

  async getFinancials(id: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getFinancials(id, tenantId));
  }

  async getProfitability(id: string, tenantId: string) {
    return this.guarded(async () => {
      const financials = await projectsRepository.getFinancials(id, tenantId);
      const contractValue = toNumber(financials.project?.contractValue);
      const actualCost = financials.materialsCost + financials.laborCost + financials.expensesCost;
      const grossProfit = contractValue - actualCost;
      const profitMargin = contractValue > 0 ? (grossProfit / contractValue) * 100 : 0;

      return {
        project: financials.project,
        contractValue,
        actualCost,
        grossProfit,
        profitMargin,
        estimatedCost: toNumber(financials.project?.estimatedCost),
        invoiced: financials.invoiced,
        paid: financials.paid,
        outstanding: financials.invoiced - financials.paid,
        breakdown: {
          materials: financials.materialsCost,
          labor: financials.laborCost,
          expenses: financials.expensesCost,
        },
      };
    });
  }

  async recalculateFinancials(id: string, tenantId: string) {
    return this.guarded(async () => {
      const result = await projectsRepository.recalculateFinancials(id, tenantId);
      await this.syncLegacyProjectInvoiceDraft(tenantId, id);
      return result;
    });
  }

  async getTasks(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getTasks(projectId, tenantId));
  }

  async createTask(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.createTask(projectId, tenantId, data, userId));
  }

  async updateTask(projectId: string, taskId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updateTask(projectId, taskId, tenantId, data));
  }

  async completeTask(projectId: string, taskId: string, tenantId: string, userId?: string) {
    return this.guarded(() => projectsRepository.completeTask(projectId, taskId, tenantId, userId));
  }

  async deleteTask(projectId: string, taskId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.deleteTask(projectId, taskId, tenantId));
  }

  async getMaterials(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getMaterials(projectId, tenantId));
  }

  async addMaterial(projectId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(async () => {
      const material = await projectsRepository.addMaterial(projectId, tenantId, data);
      await this.syncProjectRevenueState(projectId, tenantId);
      return material;
    });
  }

  async updateMaterial(projectId: string, materialId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(async () => {
      const material = await projectsRepository.updateMaterial(projectId, materialId, tenantId, data);
      await this.syncProjectRevenueState(projectId, tenantId);
      return material;
    });
  }

  async deleteMaterial(projectId: string, materialId: string, tenantId: string) {
    return this.guarded(async () => {
      const deleted = await projectsRepository.deleteMaterial(projectId, materialId, tenantId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return deleted;
    });
  }

  async importMaterialsFromQuote(projectId: string, tenantId: string) {
    return this.guarded(async () => {
      const result = await projectsRepository.importMaterialsFromQuote(projectId, tenantId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return result;
    });
  }

  async getLabor(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getLabor(projectId, tenantId));
  }

  async addLabor(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(async () => {
      const labor = await projectsRepository.addLabor(projectId, tenantId, data, userId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return labor;
    });
  }

  async updateLabor(projectId: string, laborId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(async () => {
      const labor = await projectsRepository.updateLabor(projectId, laborId, tenantId, data);
      await this.syncProjectRevenueState(projectId, tenantId);
      return labor;
    });
  }

  async deleteLabor(projectId: string, laborId: string, tenantId: string) {
    return this.guarded(async () => {
      const deleted = await projectsRepository.deleteLabor(projectId, laborId, tenantId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return deleted;
    });
  }

  async getLaborSummary(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getLaborSummary(projectId, tenantId));
  }

  async getExpenses(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getExpenses(projectId, tenantId));
  }

  async addExpense(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(async () => {
      const expense = await projectsRepository.addExpense(projectId, tenantId, data, userId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return expense;
    });
  }

  async updateExpense(projectId: string, expenseId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(async () => {
      const expense = await projectsRepository.updateExpense(projectId, expenseId, tenantId, data);
      await this.syncProjectRevenueState(projectId, tenantId);
      return expense;
    });
  }

  async deleteExpense(projectId: string, expenseId: string, tenantId: string) {
    return this.guarded(async () => {
      const deleted = await projectsRepository.deleteExpense(projectId, expenseId, tenantId);
      await this.syncProjectRevenueState(projectId, tenantId);
      return deleted;
    });
  }

  async getCrewAssignments(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getCrewAssignments(projectId, tenantId));
  }

  async assignCrew(projectId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.assignCrew(projectId, tenantId, data));
  }

  async updateCrewAssignment(projectId: string, assignmentId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updateCrewAssignment(projectId, assignmentId, tenantId, data));
  }

  async deleteCrewAssignment(projectId: string, assignmentId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.deleteCrewAssignment(projectId, assignmentId, tenantId));
  }

  async getDocuments(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getDocuments(projectId, tenantId));
  }

  async attachDocument(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.attachDocument(projectId, tenantId, data, userId));
  }

  async removeDocument(projectId: string, docId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.removeDocument(projectId, docId, tenantId));
  }

  async getPhotos(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getPhotos(projectId, tenantId));
  }

  async uploadPhoto(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.uploadPhoto(projectId, tenantId, data, userId));
  }

  async updatePhoto(projectId: string, photoId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updatePhoto(projectId, photoId, tenantId, data));
  }

  async deletePhoto(projectId: string, photoId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.deletePhoto(projectId, photoId, tenantId));
  }

  async getNotes(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getNotes(projectId, tenantId));
  }

  async addNote(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.addNote(projectId, tenantId, data, userId));
  }

  async updateNote(projectId: string, noteId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updateNote(projectId, noteId, tenantId, data));
  }

  async deleteNote(projectId: string, noteId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.deleteNote(projectId, noteId, tenantId));
  }

  async getCommunications(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getCommunications(projectId, tenantId));
  }

  async logCommunication(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.logCommunication(projectId, tenantId, data, userId));
  }

  async getInspections(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getInspections(projectId, tenantId));
  }

  async scheduleInspection(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.scheduleInspection(projectId, tenantId, data, userId));
  }

  async updateInspection(projectId: string, inspId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updateInspection(projectId, inspId, tenantId, data));
  }

  async recordInspectionResult(projectId: string, inspId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.recordInspectionResult(projectId, inspId, tenantId, data));
  }

  async getChangeOrders(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getChangeOrders(projectId, tenantId));
  }

  async createChangeOrder(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.createChangeOrder(projectId, tenantId, data, userId));
  }

  async updateChangeOrder(projectId: string, coId: string, tenantId: string, data: Record<string, any>) {
    return this.guarded(() => projectsRepository.updateChangeOrder(projectId, coId, tenantId, data));
  }

  async approveChangeOrder(projectId: string, coId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.approveChangeOrder(projectId, coId, tenantId));
  }

  async getWeatherDelays(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getWeatherDelays(projectId, tenantId));
  }

  async addWeatherDelay(projectId: string, tenantId: string, data: Record<string, any>, userId?: string) {
    return this.guarded(() => projectsRepository.addWeatherDelay(projectId, tenantId, data, userId));
  }

  async getTimeline(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getTimeline(projectId, tenantId));
  }

  async getStageHistory(projectId: string, tenantId: string) {
    return this.guarded(() => projectsRepository.getStageHistory(projectId, tenantId));
  }
}

export const projectsService = new ProjectsService();
