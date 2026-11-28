import { leadsRepository } from './leads.repository';
import {
  LeadResponseDto,
  LeadListResponseDto,
  LeadPipelineDto,
  LeadStatisticsDto,
  toLeadResponseDto,
  stripLegacyLeadFields,
} from './leads.dto';
import type {
  CreateLeadDto,
  UpdateLeadDto,
  LeadQueryDto,
  ConvertLeadDto,
} from '@contracts/lead';
import {
  NotFoundError,
  BadRequestError,
  ForbiddenError,
} from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { Prisma, LeadStatus, LeadTemperature, LeadLifecycleStage, ClientType, TaskStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { prisma } from '../../config/database';
import { resolveLeadAttribution, type LeadOwnerType } from './lead-attribution';
import { logger } from '../../common/utils/logger';
import { clientLifecycleService } from '../../common/services/client-lifecycle.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import {
  DataAccessContext,
  buildLeadAccessWhere,
  mergeWhereWithAccess,
} from '../../common/access/data-access';
import {
  detectLeadSource,
  LeadSourceRequestMetadata,
} from './lead-source-detector';
import { duplicateDetectionService } from './duplicate-detection.service';
import { findLeadContact } from './lead-contact-matching';

// Custom error class for duplicate detection
export class DuplicateLeadError extends Error {
  public readonly statusCode = 409;
  public readonly duplicates: any[];
  constructor(message: string, duplicates: any[]) {
    super(message);
    this.name = 'DuplicateLeadError';
    this.duplicates = duplicates;
  }
}

// ── Lifecycle Stage Auto-Progression Map ────────────────────────────────
// Maps LeadStatus → appropriate LeadLifecycleStage
const STATUS_TO_LIFECYCLE: Partial<Record<LeadStatus, LeadLifecycleStage>> = {
  NEW: 'SUBSCRIBER',
  CONTACTED: 'LEAD',
  QUALIFIED: 'MQL',
  PROPOSAL: 'SQL',
  NEGOTIATION: 'OPPORTUNITY',
  WON: 'OPPORTUNITY',
  // Inactive/closure states don't change lifecycle — lead stays at whatever stage it was
  // LOST, DUPLICATE, UNQUALIFIED, NO_RESPONSE, OUT_OF_SERVICE_AREA, FUTURE_FOLLOW_UP, DORMANT_PROPOSAL
};

// Terminal and inactive statuses that should not be counted as active leads
const INACTIVE_STATUSES: LeadStatus[] = [
  'WON', 'LOST', 'DUPLICATE', 'UNQUALIFIED', 'NO_RESPONSE',
  'OUT_OF_SERVICE_AREA', 'FUTURE_FOLLOW_UP', 'DORMANT_PROPOSAL',
];

// Statuses that require a mandatory closureReason
const REASON_REQUIRED_STATUSES: LeadStatus[] = ['LOST', 'DUPLICATE', 'UNQUALIFIED'];

// Statuses that require reactivateAt date
const REACTIVATION_REQUIRED_STATUSES: LeadStatus[] = ['FUTURE_FOLLOW_UP'];

type LeadConversionTransactionResult =
  | {
      alreadyConverted: true;
      clientId: string;
      contactId?: string;
      dealId: string;
    }
  | {
      alreadyConverted: false;
      client: any;
      contact: any | null;
      deal: any;
    };

export class LeadsService {
  // ── CREATE ──────────────────────────────────────────────────────────────

  /**
   * Create a new lead
   */
  async create(
    tenantId: string,
    data: CreateLeadDto,
    createdById?: string,
    requestMetadata?: LeadSourceRequestMetadata,
    options?: { skipDuplicateCheck?: boolean; onCreated?: (tx: Prisma.TransactionClient, lead: any) => Promise<void> }
  ): Promise<LeadResponseDto> {
    data = stripLegacyLeadFields(data);

    let attribution;
    try {
      attribution = resolveLeadAttribution({
        leadOwnerType: data.leadOwnerType,
        leadOwnerEmployeeId: data.leadOwnerType === 'EMPLOYEE'
          ? data.leadOwnerEmployeeId || createdById || null
          : data.leadOwnerEmployeeId,
      });
    } catch (error) {
      throw new BadRequestError((error as Error).message, ErrorCodes.INVALID_INPUT);
    }
    if (attribution.leadOwnerEmployeeId &&
        !await leadsRepository.employeeExists(attribution.leadOwnerEmployeeId, tenantId)) {
      throw new BadRequestError('Lead owner employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
    }
    data.leadOwnerType = attribution.leadOwnerType as 'COMPANY' | 'EMPLOYEE';
    data.leadOwnerEmployeeId = attribution.leadOwnerEmployeeId;

    // Validate assigned employee
    if (data.assignedToId) {
      const exists = await leadsRepository.employeeExists(data.assignedToId, tenantId);
      if (!exists) {
        throw new BadRequestError('Assigned employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
      }
    }

    // ── Duplicate detection ──────────────────────────────────────────────
    if (!options?.skipDuplicateCheck) {
      const dupResult = await duplicateDetectionService.findDuplicates(tenantId, {
        phone: data.phone,
        email: data.email,
      });
      if (dupResult.hasDuplicates) {
        throw new DuplicateLeadError(
          'Potential duplicate leads found. Review matches before creating.',
          dupResult.duplicates,
        );
      }
    }

    // Validate lead source
    if (data.leadSourceId) {
      const exists = await leadsRepository.leadSourceExists(data.leadSourceId, tenantId);
      if (!exists) {
        throw new BadRequestError('Lead source not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    // Validate tags
    if (data.tagIds?.length) {
      const exists = await leadsRepository.tagsExist(data.tagIds, tenantId);
      if (!exists) {
        throw new BadRequestError('One or more tags not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    const detectedSourceName = await this.applyLeadSourceAutoDetection(
      tenantId,
      data,
      requestMetadata
    );

    // ── Auto-generate leadNumber (LD-YYYY-XXXX) within tenant scope ─────
    const leadNumber = await this.generateLeadNumber(tenantId);
    (data as any).leadNumber = leadNumber;

    // ── Territory-first assignment, then round-robin fallback ────────────
    // Respect explicit null from manual forms so "Unassigned" stays unassigned.
    if (data.assignedToId === undefined) {
      try {
        const territoryAssignee = await this.findTerritoryAssignee(tenantId, data);
        if (territoryAssignee) {
          data.assignedToId = territoryAssignee.employeeId;
          logger.info('[LeadsService] Territory assignment applied', {
            tenantId,
            leadNumber,
            assignedToId: territoryAssignee.employeeId,
            sourceId: territoryAssignee.sourceId,
          });
        } else {
          // Find active sales employees, pick the one with fewest active leads
          const salesEmployees = await prisma.employee.findMany({
            where: {
              tenantId,
              isActive: true,
              role: {
                OR: [
                  { name: { in: ['Sales Rep', 'Sales Manager'] } },
                  { name: { in: ['Owner', 'Admin'] }, isSystemRole: true },
                ],
              },
            },
            select: {
              id: true,
              userId: true,
              _count: {
                select: {
                  assignedLeads: {
                    where: { status: { notIn: INACTIVE_STATUSES } },
                  },
                },
              },
            },
            orderBy: { assignedLeads: { _count: 'asc' } },
            take: 1,
          });
          if (salesEmployees.length > 0) {
            data.assignedToId = salesEmployees[0].id;
            logger.info('[LeadsService] Round-robin assigned', {
              tenantId, leadNumber,
              assignedToId: salesEmployees[0].id,
            });
          }
        }
      } catch (err) {
        logger.warn('[LeadsService] Auto-assignment failed, proceeding unassigned', { err });
      }
    }

    let preparedRecords: Awaited<ReturnType<LeadsService['ensureLeadSalesRecords']>> | undefined;
    const lead = await leadsRepository.create(tenantId, data as any, createdById, async (tx, created) => {
      await tx.leadActivity.create({ data: {
        leadId: created.id,
        type: 'ATTRIBUTION',
        title: 'Lead sourcing recorded',
        metadata: { leadOwnerType: created.leadOwnerType, leadOwnerEmployeeId: created.leadOwnerEmployeeId,
          sourceId: created.leadSourceId, createdById: created.createdById, assignedToId: created.assignedToId },
      } });
      await domainEventOutbox.enqueue(tx, 'lead.created', {
        tenantId,
        leadId: created.id,
        leadName: [created.firstName, created.middleName, created.lastName].filter(Boolean).join(' '),
        ownerId: created.assignedToId || undefined,
        ownerUserId: created.assignedTo?.userId || undefined,
        source: created.leadSource?.name || detectedSourceName,
        email: created.email || undefined,
        phone: created.phone || undefined,
        companyName: created.companyName || undefined,
        leadNumber: created.leadNumber || undefined,
      }, { entityType: 'Lead', entityId: created.id, dedupeKey: `lead.created:${created.id}` });
      preparedRecords = await this.ensureLeadSalesRecords(tenantId, created, createdById, { logPreparation: false, tx });
      await options?.onCreated?.(tx, created);
    });
    if (preparedRecords) {
      await this.logLeadSalesPreparation(tenantId, lead as any, createdById, preparedRecords);
    }

    const hydratedLead = await leadsRepository.findById((lead as any).id, tenantId);
    const dto = toLeadResponseDto(hydratedLead || lead);

    // ▸ Timeline: log activity
    await this.logActivity(tenantId, dto.id, 'CREATED', 'Lead created', {
      name: dto.fullName,
      email: dto.email,
      source: dto.leadSource?.name || detectedSourceName,
    });

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: dto.id,
      action: 'CREATE', module: 'leads',
      description: `Lead created: ${dto.fullName}`,
      metadata: { name: dto.fullName, email: dto.email, status: dto.status,
        leadOwnerType: dto.leadOwnerType, leadOwnerEmployeeId: dto.leadOwnerEmployeeId,
        createdById, assignedToId: lead.assignedToId, leadSourceId: lead.leadSourceId },
    });

    logger.debug('[LeadsService] Lead created', { leadId: dto.id, tenantId });

    return dto;
  }

  private async ensureLeadSalesRecords(
    tenantId: string,
    lead: any,
    createdById?: string,
    options: { logPreparation?: boolean; tx?: Prisma.TransactionClient } = {},
  ) {
    const { logPreparation = true } = options;
    const fullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ').trim();
    const organizationName = (lead.companyName || lead.organization || fullName || 'New Lead').trim();
    const companyOnly = !lead.lastName && lead.firstName === lead.companyName;
    const phone = lead.phone || lead.mobileNo || '';
    const email = lead.email || '';
    const dueDate = lead.followUpDateTime
      ? new Date(lead.followUpDateTime)
      : new Date(Date.now() + 24 * 60 * 60 * 1000);

    const prepare = async (tx: Prisma.TransactionClient) => {
      const clientSearch: Prisma.ClientWhereInput[] = lead.companyName || lead.organization
        ? [
          { clientName: { equals: organizationName, mode: 'insensitive' } },
          { companyName: { equals: organizationName, mode: 'insensitive' } },
        ]
        : email ? [{ primaryEmail: { equals: email, mode: 'insensitive' } }] : [];

      const existingClient = lead.convertedToClientId
        ? await tx.client.findFirst({ where: { id: lead.convertedToClientId, tenantId } })
        : clientSearch.length ? await tx.client.findFirst({
          where: {
            tenantId,
            OR: clientSearch,
          },
        }) : null;

      const client = existingClient || await tx.client.create({
        data: {
          tenantId,
          clientType: lead.companyName || lead.organization ? 'BUSINESS' : 'INDIVIDUAL',
          clientName: organizationName,
          companyName: lead.companyName || lead.organization ? organizationName : null,
          primaryEmail: email,
          primaryPhone: phone,
          status: 'PROSPECT',
          lifecycleStage: 'PROSPECT',
          assignedOwnerId: lead.assignedToId || null,
          website: lead.website || null,
          noOfEmployees: lead.companySize || null,
          annualRevenue: lead.annualRevenue || null,
          industry: lead.industry || null,
          territory: lead.territory || lead.teamRegion || null,
          organizationAddress: lead.location || null,
          streetAddress: lead.location || null,
          city: lead.city || null,
          province: lead.state || null,
          postalCode: lead.zipCode || null,
          country: lead.country || null,
          internalNotes: lead.notes || lead.useCase || null,
          contactName: companyOnly ? null : fullName || null,
          position: companyOnly ? null : lead.jobTitle || null,
          directPhone: phone || null,
          leadSource: lead.leadSource?.name || lead.leadSourceUTM || null,
          budgetRange: lead.budgetRange || null,
          preferredContactMethod: lead.preferredContactMethod || null,
          nextFollowUp: dueDate,
        },
      });

      const existingContact = companyOnly ? null : await findLeadContact(tx, tenantId, client.id, lead);
      const accountPrimaryContact = companyOnly ? null : await tx.contact.findFirst({
          where: {
            tenantId,
            companyId: client.id,
            isPrimaryContact: true,
            ...(existingContact ? { id: { not: existingContact.id } } : {}),
          },
          select: { id: true },
        });

      const contact = companyOnly ? null : existingContact
        ? await tx.contact.update({
          where: { id: existingContact.id },
          data: {
            companyId: existingContact.companyId || client.id,
            type: existingContact.type || 'LEAD',
            jobTitle: existingContact.jobTitle || lead.jobTitle || undefined,
            officePhone: existingContact.officePhone || lead.phone || undefined,
            mobilePhone: existingContact.mobilePhone || lead.mobileNo || lead.phone || undefined,
            assignedToId: existingContact.assignedToId || lead.assignedToId || undefined,
            notes: existingContact.notes || lead.notes || undefined,
            preferredContactMethod: existingContact.preferredContactMethod || lead.preferredContactMethod || undefined,
            isPrimaryContact: existingContact.isPrimaryContact || !accountPrimaryContact,
          },
        })
        : await tx.contact.create({
          data: {
            tenantId,
            companyId: client.id,
            type: 'LEAD',
            contactName: fullName || organizationName,
            firstName: lead.firstName || null,
            lastName: lead.lastName || null,
            email,
            officePhone: lead.phone || null,
            mobilePhone: lead.mobileNo || lead.phone || null,
            jobTitle: lead.jobTitle || null,
            relationshipStatus: 'Active',
            preferredContactMethod: lead.preferredContactMethod || null,
            assignedToId: lead.assignedToId || null,
            notes: lead.notes || lead.useCase || null,
            isPrimaryContact: !accountPrimaryContact,
          },
        });

      const existingTask = await tx.task.findFirst({
        where: {
          tenantId,
          leadId: lead.id,
          referenceDoctype: 'Lead',
          referenceDocname: lead.id,
          title: { startsWith: 'Follow up new lead' },
        },
      });

      const task = existingTask || await tx.task.create({
        data: {
          tenantId,
          title: `Follow up new lead: ${fullName || organizationName}`,
          description: [
            lead.useCase ? `Use case: ${lead.useCase}` : null,
            lead.productInterest ? `Product interest: ${lead.productInterest}` : null,
            lead.buyingIntent ? `Buying intent: ${lead.buyingIntent}` : null,
            lead.budgetRange ? `Budget: ${lead.budgetRange}` : null,
            lead.purchaseTimeline || lead.workTimeline ? `Timeline: ${lead.purchaseTimeline || lead.workTimeline}` : null,
          ].filter(Boolean).join('\n') || null,
          status: 'TODO',
          priority: lead.temperature === 'HOT' || lead.buyingIntent === 'High' ? 'HIGH' : 'MEDIUM',
          dueDate,
          assignedToId: lead.assignedToId || null,
          createdById: createdById || null,
          leadId: lead.id,
          clientId: client.id,
          referenceDoctype: 'Lead',
          referenceDocname: lead.id,
        },
      });

      await tx.lead.update({
        where: { id: lead.id },
        data: {
          convertedToClientId: client.id,
          convertedToContactId: contact?.id || null,
        },
      });

      return {
        client,
        contact,
        task,
        clientWasCreated: !existingClient,
        contactWasCreated: Boolean(contact && !existingContact),
        taskWasCreated: !existingTask,
      };
    };
    const result = options.tx ? await prepare(options.tx) : await this.runSerializable(prepare);

    if (logPreparation) {
      await this.logLeadSalesPreparation(tenantId, lead, createdById, result);
    }
    return result;
  }

  private async logLeadSalesPreparation(
    tenantId: string,
    lead: any,
    createdById: string | undefined,
    result: { client: any; contact: any | null; task: any; clientWasCreated: boolean; contactWasCreated: boolean; taskWasCreated: boolean },
  ): Promise<void> {
    const fullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ').trim();
    const organizationName = (lead.companyName || lead.organization || fullName || 'New Lead').trim();
    const auditUserId = createdById
      ? (await prisma.employee.findFirst({ where: { id: createdById, tenantId }, select: { userId: true } }))?.userId
      : undefined;
      await this.logActivity(tenantId, lead.id, 'CREATED', result.contact ? 'Account, contact and follow-up task prepared' : 'Account and follow-up task prepared', {
        clientId: result.client.id,
        contactId: result.contact?.id,
        taskId: result.task.id,
      });

      activityLogger.log({
        tenantId,
        entityType: 'Lead',
        entityId: lead.id,
        action: 'CREATE',
        module: 'leads',
        description: result.contact ? 'Prepared account, contact and follow-up task for new lead' : 'Prepared account and follow-up task for company lead',
        userId: auditUserId,
        metadata: {
          clientId: result.client.id,
          contactId: result.contact?.id,
          taskId: result.task.id,
        },
      });

      activityLogger.log({
        tenantId,
        entityType: 'Client',
        entityId: result.client.id,
        action: result.clientWasCreated ? 'CREATE' : 'UPDATE',
        module: 'lead-automation',
        description: `Organization prepared from lead: ${organizationName}`,
        userId: auditUserId,
        metadata: {
          leadId: lead.id,
          contactId: result.contact?.id,
          taskId: result.task.id,
          autoCreated: true,
        },
      });

      if (result.contact) activityLogger.log({
        tenantId,
        entityType: 'Contact',
        entityId: result.contact.id,
        action: result.contactWasCreated ? 'CREATE' : 'UPDATE',
        module: 'lead-automation',
        description: `Primary contact prepared from lead: ${fullName || lead.email || organizationName}`,
        userId: auditUserId,
        metadata: {
          leadId: lead.id,
          clientId: result.client.id,
          taskId: result.task.id,
          autoCreated: true,
        },
      });

      activityLogger.log({
        tenantId,
        entityType: 'Task',
        entityId: result.task.id,
        action: result.taskWasCreated ? 'CREATE' : 'UPDATE',
        module: 'lead-automation',
        description: `First follow-up task prepared for lead: ${fullName || organizationName}`,
        userId: auditUserId,
        metadata: {
          leadId: lead.id,
          clientId: result.client.id,
          contactId: result.contact?.id,
          autoCreated: result.taskWasCreated,
        },
      });
  }

  private async ensureQualifiedLeadDeal(
    tenantId: string,
    lead: any,
    actorUserId?: string,
  ): Promise<string> {
    if (!lead.convertedToClientId || !lead.convertedToContactId) {
      await this.ensureLeadSalesRecords(tenantId, lead, actorUserId, { logPreparation: false });
      lead = await leadsRepository.findById(lead.id, tenantId);
    }

    const result = await this.runSerializable((tx) => this.createQualifiedLeadDeal(tx, tenantId, lead));
    await this.logQualifiedDealCreation(tenantId, lead, result, actorUserId);
    return result.deal.id;
  }

  private async createQualifiedLeadDeal(tx: Prisma.TransactionClient, tenantId: string, lead: any) {
    if (!lead.convertedToClientId || !lead.convertedToContactId) {
      throw new BadRequestError('Add a named contact to this lead before qualifying it and opening a deal.', ErrorCodes.VALIDATION_FAILED);
    }
    const fullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ').trim();
    const organizationName = lead.companyName || lead.organization || fullName || 'Qualified Lead';
    const dealValue = lead.potentialValue || lead.annualRevenue || null;

      const existingDeal = lead.convertedToDealId
        ? await tx.project.findFirst({ where: { id: lead.convertedToDealId, tenantId, deletedAt: null } })
        : await tx.project.findFirst({ where: { tenantId, leadId: lead.id, deletedAt: null } });

      if (existingDeal) {
        if (lead.convertedToDealId !== existingDeal.id) {
          await tx.lead.update({
            where: { id_tenantId: { id: lead.id, tenantId } },
            data: { convertedToDealId: existingDeal.id },
          });
        }
        return {
          deal: existingDeal,
          scheduleDemoTask: null,
          scheduleDemoTaskWasCreated: false,
          dealWasCreated: false,
        };
      }

      const createdDeal = await tx.project.create({
        data: {
          tenantId,
          leadId: lead.id,
          clientId: lead.convertedToClientId || null,
          name: `${organizationName} Deal`,
          description: lead.notes || lead.useCase || null,
          projectNumber: await this.generateDealNumber(tx, tenantId),
          status: 'ACTIVE',
          priority: lead.temperature === 'HOT' ? 'HIGH' : 'NORMAL',
          projectType: 'OTHER',
          salesRepId: lead.assignedToId || null,
          projectManagerId: lead.assignedToId || null,
          organization: lead.convertedToClientId || null,
          organizationName,
          nextStep: lead.nextStep || 'Schedule demo or qualification call',
          dealStatus: 'Qualification',
          dealOwnerId: lead.assignedToId || null,
          leadOwnerType: lead.leadOwnerType || null,
          leadOwnerEmployeeId: lead.leadOwnerEmployeeId || null,
          probability: 25,
          expectedDealValue: dealValue,
          dealValue,
          expectedClosureDate: lead.followUpDateTime || null,
          sourceId: lead.leadSourceId || null,
          leadName: fullName || organizationName,
          website: lead.website || null,
          noOfEmployees: lead.companySize || null,
          jobTitle: lead.jobTitle || null,
          territory: lead.territory || lead.teamRegion || null,
          annualRevenue: lead.annualRevenue || null,
          salutation: lead.salutation || null,
          firstName: lead.firstName || null,
          lastName: lead.lastName || null,
          email: lead.email || null,
          mobileNo: lead.mobileNo || lead.phone || null,
          phone: lead.phone || lead.mobileNo || null,
          gender: lead.gender || null,
          contactId: lead.convertedToContactId || null,
          total: dealValue,
          netTotal: dealValue,
          currency: 'CAD',
          createdById: lead.createdById || null,
        },
      });

      if (lead.convertedToContactId) {
        await tx.contactDeal.create({
          data: {
            tenantId,
            contactId: lead.convertedToContactId,
            dealId: createdDeal.id,
            role: 'Decision Maker',
            isPrimary: true,
          },
        });
      }

      await tx.lead.update({
        where: { id_tenantId: { id: lead.id, tenantId } },
        data: {
          convertedToDealId: createdDeal.id,
        },
      });

      const existingScheduleDemoTask = await tx.task.findFirst({
        where: {
          tenantId,
          projectId: createdDeal.id,
          referenceDoctype: 'LeadQualified',
          referenceDocname: `${lead.id}:schedule-demo`,
        },
      });

      const scheduleDemoTask = existingScheduleDemoTask || await tx.task.create({
          data: {
            tenantId,
            title: `Schedule demo: ${organizationName}`,
            description: `Lead is qualified. Book the sales discovery call or product demo and confirm attendees.`,
            status: 'TODO',
            priority: 'HIGH',
            dueDate: lead.followUpDateTime || new Date(Date.now() + 24 * 60 * 60 * 1000),
            assignedToId: lead.assignedToId || null,
            createdById: lead.createdById || null,
            leadId: lead.id,
            clientId: lead.convertedToClientId || null,
            projectId: createdDeal.id,
            referenceDoctype: 'LeadQualified',
            referenceDocname: `${lead.id}:schedule-demo`,
          },
        });

      await domainEventOutbox.enqueue(tx, 'deal.created', {
        tenantId,
        dealId: createdDeal.id,
        projectId: createdDeal.id,
        dealName: createdDeal.name,
        clientId: lead.convertedToClientId,
        contactId: lead.convertedToContactId,
        leadId: lead.id,
        stageName: 'Qualification',
        value: dealValue ? Number(dealValue) : 0,
        probability: 25,
        expectedCloseDate: lead.followUpDateTime || undefined,
        ownerId: lead.assignedToId || undefined,
        ownerUserId: lead.assignedTo?.userId || undefined,
      }, { entityType: 'Deal', entityId: createdDeal.id, dedupeKey: `deal.created:${createdDeal.id}` });

      return {
        deal: createdDeal,
        scheduleDemoTask,
        scheduleDemoTaskWasCreated: !existingScheduleDemoTask,
        dealWasCreated: true,
      };
  }

  private async logQualifiedDealCreation(
    tenantId: string,
    lead: any,
    result: Awaited<ReturnType<LeadsService['createQualifiedLeadDeal']>>,
    actorUserId?: string,
  ): Promise<void> {
    const { deal, scheduleDemoTask, scheduleDemoTaskWasCreated, dealWasCreated } = result;

    if (!dealWasCreated || !scheduleDemoTask) {
      return;
    }
    const fullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ').trim();
    const organizationName = lead.companyName || lead.organization || fullName || 'Qualified Lead';

    await this.logActivity(tenantId, lead.id, 'CONVERTED', 'Qualified lead opened as deal', {
      dealId: deal.id,
      dealName: deal.name,
    });

    activityLogger.log({
      tenantId,
      entityType: 'Project',
      entityId: deal.id,
      action: 'CREATE',
      module: 'deals',
      description: `Created deal from qualified lead: ${deal.name}`,
      userId: actorUserId,
      metadata: {
        leadId: lead.id,
        clientId: lead.convertedToClientId,
        contactId: lead.convertedToContactId,
      },
    });

    if (lead.convertedToContactId) {
      activityLogger.log({
        tenantId,
        entityType: 'Contact',
        entityId: lead.convertedToContactId,
        action: 'UPDATE',
        module: 'deals',
        description: `Added as Decision Maker on deal: ${deal.name}`,
        userId: actorUserId,
        metadata: { leadId: lead.id, dealId: deal.id, role: 'Decision Maker' },
      });
    }

    activityLogger.log({
      tenantId,
      entityType: 'Task',
      entityId: scheduleDemoTask.id,
      action: scheduleDemoTaskWasCreated ? 'CREATE' : 'UPDATE',
      module: 'lead-automation',
      description: `Schedule demo task prepared for qualified lead: ${organizationName}`,
      userId: actorUserId,
      metadata: {
        leadId: lead.id,
        dealId: deal.id,
        clientId: lead.convertedToClientId,
        contactId: lead.convertedToContactId,
        autoCreated: scheduleDemoTaskWasCreated,
      },
    });

  }

  // ── READ ────────────────────────────────────────────────────────────────

  /**
   * Get lead by ID
   */
  async getById(id: string, tenantId: string): Promise<LeadResponseDto> {
    const lead = await leadsRepository.findById(id, tenantId);

    if (!lead) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    return toLeadResponseDto(lead);
  }

  /**
   * Get leads with filters and pagination
   */
  async getMany(
    tenantId: string,
    query: LeadQueryDto,
    dataAccess?: DataAccessContext,
  ): Promise<LeadListResponseDto> {
    const { data, total } = await leadsRepository.findMany(tenantId, query, dataAccess);
    const page = query.page || 1;
    const limit = query.limit || 20;
    const totalPages = Math.ceil(total / limit);

    return {
      data: data.map(toLeadResponseDto),
      meta: {
        page,
        limit,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  // ── UPDATE ──────────────────────────────────────────────────────────────

  /**
   * Update lead — with lifecycle stage and timeline hooks
   */
  async update(
    id: string,
    tenantId: string,
    data: UpdateLeadDto,
    actorEmployeeId?: string,
  ): Promise<LeadResponseDto> {
    data = stripLegacyLeadFields(data);

    // Check if lead exists
    const existing = await leadsRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    if (data.leadOwnerType !== undefined || data.leadOwnerEmployeeId !== undefined) {
      let attribution;
      try {
        attribution = resolveLeadAttribution({
          ...data,
          leadOwnerEmployeeId: data.leadOwnerType === 'EMPLOYEE' && !data.leadOwnerEmployeeId &&
            existing.leadOwnerType !== 'EMPLOYEE' ? actorEmployeeId : data.leadOwnerEmployeeId,
        }, {
          leadOwnerType: existing.leadOwnerType as LeadOwnerType,
          leadOwnerEmployeeId: existing.leadOwnerEmployeeId,
        });
      } catch (error) {
        throw new BadRequestError((error as Error).message, ErrorCodes.INVALID_INPUT);
      }
      if (attribution.leadOwnerEmployeeId &&
          !await leadsRepository.employeeExists(attribution.leadOwnerEmployeeId, tenantId)) {
        throw new BadRequestError('Lead owner employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
      }
      data.leadOwnerType = attribution.leadOwnerType as 'COMPANY' | 'EMPLOYEE';
      data.leadOwnerEmployeeId = attribution.leadOwnerEmployeeId;
    }

    // Validate assigned employee
    if (data.assignedToId) {
      const exists = await leadsRepository.employeeExists(data.assignedToId, tenantId);
      if (!exists) {
        throw new BadRequestError('Assigned employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
      }
    }

    // Validate lead source
    if (data.leadSourceId) {
      const exists = await leadsRepository.leadSourceExists(data.leadSourceId, tenantId);
      if (!exists) {
        throw new BadRequestError('Lead source not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    // Validate tags
    if (data.tagIds?.length) {
      const exists = await leadsRepository.tagsExist(data.tagIds, tenantId);
      if (!exists) {
        throw new BadRequestError('One or more tags not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
    }

    if (data.status === 'QUALIFIED' && (!existing.convertedToClientId || !existing.convertedToContactId)) {
      await this.ensureLeadSalesRecords(tenantId, { ...existing, ...data }, undefined, { logPreparation: false });
    }
    const transitionId = randomUUID();
    const result = await this.runSerializable(async (tx) => {
      const previous = await leadsRepository.findById(id, tenantId, tx);
      if (!previous) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const lifecycle = data.status ? STATUS_TO_LIFECYCLE[data.status] : undefined;
      const updateData = lifecycle && lifecycle !== previous.lifecycleStage
        ? { ...data, lifecycleStage: lifecycle }
        : data;
      let updated = await leadsRepository.update(id, tenantId, updateData as any, tx);
      if (previous.assignedToId !== updated.assignedToId) {
        await this.transferLeadTasks(tx, tenantId, [{ leadId: id, previousAssigneeId: previous.assignedToId }], updated.assignedToId, actorEmployeeId);
      }
      if (previous.leadOwnerType !== updated.leadOwnerType ||
          previous.leadOwnerEmployeeId !== updated.leadOwnerEmployeeId) {
        await tx.leadActivity.create({ data: {
          leadId: id,
          type: 'ATTRIBUTION',
          title: 'Lead sourcing changed',
          metadata: { previousType: previous.leadOwnerType, previousEmployeeId: previous.leadOwnerEmployeeId,
            newType: updated.leadOwnerType, newEmployeeId: updated.leadOwnerEmployeeId,
            actorEmployeeId: actorEmployeeId || null },
        } });
      }
      const dealResult = data.status === 'QUALIFIED' && (previous.status !== 'QUALIFIED' || !previous.convertedToDealId)
        ? await this.createQualifiedLeadDeal(tx, tenantId, updated)
        : undefined;
      if (dealResult) updated = await leadsRepository.findById(id, tenantId, tx) || updated;
      if (data.status) await this.enqueueStatusEvents(tx, tenantId, previous, updated, data.status, transitionId);

      const changedFields = this.detectChangedFields(previous, data);
      if (changedFields.length > 0) {
        await domainEventOutbox.enqueue(tx, 'lead.updated', {
          tenantId,
          leadId: id,
          leadName: [updated.firstName, updated.middleName, updated.lastName].filter(Boolean).join(' '),
          changedFields,
          ownerId: updated.assignedToId || undefined,
          ownerUserId: updated.assignedTo?.userId || undefined,
        }, { entityType: 'Lead', entityId: id, dedupeKey: `lead.updated:${id}:${transitionId}` });
      }
      return { updated, dealResult, changedFields };
    });
    const lead = result.updated;
    if (result.dealResult) await this.logQualifiedDealCreation(tenantId, lead, result.dealResult);

    const dto = toLeadResponseDto(lead);

    // ▸ Timeline: log field changes
    const { changedFields } = result;
    if (changedFields.length > 0) {
      await this.logActivity(tenantId, id, 'UPDATED', `Updated: ${changedFields.join(', ')}`, {
        changedFields,
      });
    }

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: id,
      action: 'UPDATE', module: 'leads',
      description: changedFields.length > 0 ? `Lead updated: ${changedFields.join(', ')}` : 'Lead updated',
      metadata: { changedFields, actorEmployeeId: actorEmployeeId || null,
        ...(changedFields.includes('leadOwnerType') || changedFields.includes('leadOwnerEmployeeId')
          ? { previousLeadOwnerType: existing.leadOwnerType,
            previousLeadOwnerEmployeeId: existing.leadOwnerEmployeeId,
            leadOwnerType: lead.leadOwnerType,
            leadOwnerEmployeeId: lead.leadOwnerEmployeeId }
          : {}) },
    });

    logger.debug('[LeadsService] Lead updated', { leadId: id, tenantId, changedFields });

    return dto;
  }

  // ── DELETE ──────────────────────────────────────────────────────────────

  /**
   * Delete lead
   */
  async delete(id: string, tenantId: string): Promise<void> {
    const existing = await leadsRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    await leadsRepository.delete(id, tenantId);

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: id,
      action: 'DELETE', module: 'leads',
      description: `Lead deleted: ${existing.firstName} ${existing.lastName}`,
      metadata: { firstName: existing.firstName, lastName: existing.lastName, email: existing.email },
    });

    logger.debug('[LeadsService] Lead deleted', { leadId: id, tenantId });
  }

  // ── STATUS UPDATE + LIFECYCLE PROGRESSION ──────────────────────────────

  private async prepareQualifiedLead(id: string, tenantId: string): Promise<void> {
    const lead = await leadsRepository.findById(id, tenantId);
    if (!lead) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (!lead.convertedToClientId || !lead.convertedToContactId) {
      // Preparation may commit separately, but neither status nor its event is visible until the deal transaction commits.
      await this.ensureLeadSalesRecords(tenantId, lead, undefined, { logPreparation: false });
    }
  }

  private async enqueueStatusEvents(
    tx: Prisma.TransactionClient,
    tenantId: string,
    previous: any,
    lead: any,
    status: LeadStatus,
    transitionId: string,
    closureReason?: string,
  ): Promise<void> {
    if (previous.status === status) return;

    const leadName = `${previous.firstName} ${previous.lastName}`;
    const ownerId = lead.assignedToId || undefined;
    const ownerUserId = lead.assignedTo?.userId || undefined;
    const identity = (eventName: string) => ({
      entityType: 'Lead', entityId: lead.id,
      dedupeKey: `${eventName}:${lead.id}:${transitionId}`,
    });
    await domainEventOutbox.enqueue(tx, 'lead.statusChanged', {
      tenantId, leadId: lead.id, leadName,
      oldStatus: previous.status, newStatus: status,
      ownerId, ownerUserId,
      email: lead.email || undefined,
      companyName: lead.companyName || undefined,
    }, identity('lead.statusChanged'));

    if (status === 'QUALIFIED') {
      await domainEventOutbox.enqueue(tx, 'lead.qualified', {
        tenantId, leadId: lead.id, leadName,
        estimationMethod: 'SALES_QUALIFICATION', ownerId, ownerUserId,
      }, identity('lead.qualified'));
    } else if (status === 'CONTACTED') {
      await domainEventOutbox.enqueue(tx, 'lead.contacted', {
        tenantId, leadId: lead.id, leadName,
        ownerId, ownerUserId, contactedAt: new Date(),
      }, identity('lead.contacted'));
    } else if (status === 'UNQUALIFIED' || status === 'LOST') {
      await domainEventOutbox.enqueue(tx, 'lead.disqualified', {
        tenantId, leadId: lead.id, leadName,
        ownerId, ownerUserId, reason: closureReason || status,
      }, identity('lead.disqualified'));
    }
  }

  private async persistStatusTransition(
    id: string,
    tenantId: string,
    status: LeadStatus,
    reason?: { closureReason?: string; duplicateOfLeadId?: string; reactivateAt?: string },
  ) {
    if (status === 'QUALIFIED') await this.prepareQualifiedLead(id, tenantId);
    const transitionId = randomUUID();
    const result = await this.runSerializable(async (tx) => {
      const include = {
        assignedTo: { include: { user: true } },
        leadSource: true,
        tags: { include: { tag: true } },
      };
      const previous = await tx.lead.findFirst({ where: { id, tenantId }, include });
      if (!previous) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);

      const lifecycle = STATUS_TO_LIFECYCLE[status];
      const lifecycleChanged = Boolean(lifecycle && lifecycle !== previous.lifecycleStage);
      const data: Prisma.LeadUpdateInput = {
        status,
        ...(lifecycleChanged ? { lifecycleStage: lifecycle } : {}),
      };
      const inactive = INACTIVE_STATUSES.includes(status);
      data.closureReason = inactive ? reason?.closureReason || null : null;
      data.duplicateOfLeadId = status === 'DUPLICATE' ? reason?.duplicateOfLeadId || null : null;
      data.reactivateAt = status === 'FUTURE_FOLLOW_UP' && reason?.reactivateAt ? new Date(reason.reactivateAt) : null;
      data.closedAt = inactive
        ? previous.status === status ? previous.closedAt || new Date() : new Date()
        : null;

      let lead = await tx.lead.update({ where: { id_tenantId: { id, tenantId } }, data, include });
      let dealResult: Awaited<ReturnType<LeadsService['createQualifiedLeadDeal']>> | undefined;
      if (status === 'QUALIFIED' && (previous.status !== 'QUALIFIED' || !previous.convertedToDealId)) {
        dealResult = await this.createQualifiedLeadDeal(tx, tenantId, lead);
        lead = await tx.lead.findFirst({ where: { id, tenantId }, include }) || lead;
      }

      await this.enqueueStatusEvents(tx, tenantId, previous, lead, status, transitionId, reason?.closureReason);
      return {
        lead, oldStatus: previous.status, oldLifecycle: previous.lifecycleStage,
        lifecycleChanged, dealResult,
      };
    });
    if (result.dealResult) {
      await this.logQualifiedDealCreation(tenantId, result.lead, result.dealResult);
    }
    return result;
  }

  /**
   * Update lead status with automatic lifecycle stage progression
   */
  async updateStatus(
    id: string,
    tenantId: string,
    status: LeadStatus
  ): Promise<LeadResponseDto> {
    if (REASON_REQUIRED_STATUSES.includes(status as LeadStatus)) {
      throw new BadRequestError('A reason is required for this lead status', ErrorCodes.VALIDATION_FAILED);
    }
    const transition = await this.persistStatusTransition(id, tenantId, status);
    const { oldStatus, oldLifecycle, lifecycleChanged, lead } = transition;
    const dto = toLeadResponseDto(lead);

    // ▸ Timeline: log status change with lifecycle context
    await this.logActivity(tenantId, id, 'STATUS_CHANGE',
      `Status: ${oldStatus} → ${status}${lifecycleChanged ? ` (lifecycle: ${oldLifecycle} → ${STATUS_TO_LIFECYCLE[status]})` : ''}`,
      { oldStatus, newStatus: status, oldLifecycle, newLifecycle: lifecycleChanged ? STATUS_TO_LIFECYCLE[status] : undefined }
    );

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: id,
      action: 'STATUS_CHANGE', module: 'leads',
      description: `Lead status: ${oldStatus} → ${status}`,
      metadata: { oldStatus, newStatus: status, oldLifecycle, newLifecycle: lifecycleChanged ? STATUS_TO_LIFECYCLE[status] : undefined },
    });

    logger.info('[LeadsService] Lead status updated', {
      leadId: id, tenantId, oldStatus, newStatus: status,
      lifecycleChanged,
    });

    return dto;
  }

  /**
   * Update lead status with reason capture for inactive/closure states.
   * Enforces business rules:
   * - LOST, DUPLICATE → require closureReason
   * - DUPLICATE → require duplicateOfLeadId
   * - FUTURE_FOLLOW_UP → require reactivateAt date
   */
  async updateStatusWithReason(
    id: string,
    tenantId: string,
    payload: {
      status: LeadStatus;
      closureReason?: string;
      duplicateOfLeadId?: string;
      reactivateAt?: string;
    }
  ): Promise<LeadResponseDto> {
    const { status, closureReason, duplicateOfLeadId, reactivateAt } = payload;

    // ── Validate mandatory fields for specific statuses ──────────────────
    if (REASON_REQUIRED_STATUSES.includes(status) && !closureReason) {
      throw new BadRequestError(
        `A closure reason is required when setting status to ${status}`,
        ErrorCodes.VALIDATION_FAILED
      );
    }

    if (status === 'DUPLICATE' && !duplicateOfLeadId) {
      throw new BadRequestError(
        'duplicateOfLeadId is required when marking a lead as DUPLICATE',
        ErrorCodes.VALIDATION_FAILED
      );
    }

    if (status === 'DUPLICATE' && duplicateOfLeadId) {
      if (duplicateOfLeadId === id) {
        throw new BadRequestError(
          'A lead cannot be marked as a duplicate of itself',
          ErrorCodes.VALIDATION_FAILED
        );
      }

      const duplicateTarget = await prisma.lead.findFirst({
        where: { id: duplicateOfLeadId, tenantId },
        select: { id: true },
      });
      if (!duplicateTarget) {
        throw new BadRequestError(
          'Duplicate lead target was not found in this organization',
          ErrorCodes.RESOURCE_NOT_FOUND
        );
      }
    }

    if (REACTIVATION_REQUIRED_STATUSES.includes(status) && !reactivateAt) {
      throw new BadRequestError(
        'reactivateAt date is required for FUTURE_FOLLOW_UP status',
        ErrorCodes.VALIDATION_FAILED
      );
    }

    if (reactivateAt && !Number.isFinite(new Date(reactivateAt).getTime())) {
      throw new BadRequestError('reactivateAt must be a valid date', ErrorCodes.VALIDATION_FAILED);
    }

    const transition = await this.persistStatusTransition(id, tenantId, status, {
      closureReason, duplicateOfLeadId, reactivateAt,
    });
    const { oldStatus, lead } = transition;
    const dto = toLeadResponseDto(lead);

    // ▸ Timeline
    const reasonText = closureReason ? ` (Reason: ${closureReason})` : '';
    await this.logActivity(tenantId, id, 'STATUS_CHANGE',
      `Status: ${oldStatus} → ${status}${reasonText}`,
      { oldStatus, newStatus: status, closureReason, duplicateOfLeadId, reactivateAt }
    );

    // ▸ Audit
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: id,
      action: 'STATUS_CHANGE', module: 'leads',
      description: `Lead status: ${oldStatus} → ${status}${reasonText}`,
      metadata: { oldStatus, newStatus: status, closureReason, duplicateOfLeadId, reactivateAt },
    });

    logger.info('[LeadsService] Lead status updated with reason', {
      leadId: id, tenantId, oldStatus, newStatus: status, closureReason,
    });

    return dto;
  }

  // ── SET ESTIMATION METHOD ───────────────────────────────────────────────

  /**
   * Set estimation method for a qualified lead and trigger estimation workflow.
   * Lead must be at QUALIFIED stage or beyond to set estimation method.
   */
  async setEstimationMethod(
    id: string,
    tenantId: string,
    estimationMethod: 'PHYSICAL_INSPECTION' | 'AI_ESTIMATION' | 'BOTH'
  ): Promise<LeadResponseDto> {
    const existing = await leadsRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Validate lead is at QUALIFIED stage or beyond
    const validStatuses: LeadStatus[] = ['QUALIFIED', 'PROPOSAL', 'NEGOTIATION'];
    if (!validStatuses.includes(existing.status)) {
      throw new BadRequestError(
        `Lead must be at QUALIFIED stage or beyond to set estimation method. Current status: ${existing.status}`
      );
    }

    if (!existing.convertedToClientId || !existing.convertedToContactId) {
      await this.prepareQualifiedLead(id, tenantId);
    }
    const eventId = randomUUID();
    const result = await this.runSerializable(async (tx) => {
      const include = {
        assignedTo: { include: { user: true } },
        leadSource: true,
        tags: { include: { tag: true } },
      };
      const current = await tx.lead.findFirst({ where: { id, tenantId }, include });
      if (!current) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (!validStatuses.includes(current.status)) {
        throw new BadRequestError(`Lead must be at QUALIFIED stage or beyond to set estimation method. Current status: ${current.status}`);
      }
      let lead = await tx.lead.update({
        where: { id_tenantId: { id, tenantId } }, data: { estimationMethod }, include,
      });
      const dealResult = !lead.convertedToDealId
        ? await this.createQualifiedLeadDeal(tx, tenantId, lead)
        : undefined;
      if (dealResult) lead = await tx.lead.findFirst({ where: { id, tenantId }, include }) || lead;

      if (current.estimationMethod !== estimationMethod) {
        await domainEventOutbox.enqueue(tx, 'lead.qualified', {
          tenantId, leadId: id,
          leadName: `${current.firstName} ${current.lastName}`,
          estimationMethod,
          propertyAddress: (current as any).propertyAddress || undefined,
          ownerId: lead.assignedToId || undefined,
          ownerUserId: lead.assignedTo?.userId || undefined,
        }, { entityType: 'Lead', entityId: id, dedupeKey: `lead.qualified:${id}:estimation:${eventId}` });
      }
      return { lead, dealResult };
    });
    if (result.dealResult) await this.logQualifiedDealCreation(tenantId, result.lead, result.dealResult);
    const dto = toLeadResponseDto(result.lead);

    // Log activity
    await this.logActivity(tenantId, id, 'UPDATE',
      `Estimation method set to: ${estimationMethod.replace(/_/g, ' ').toLowerCase()}`,
      { estimationMethod }
    );

    logger.info('[LeadsService] Estimation method set', {
      leadId: id, tenantId, estimationMethod,
    });

    return dto;
  }

  // ── ASSIGNMENT ─────────────────────────────────────────────────────────


  /**
   * Assign lead to employee
   */
  async assign(
    id: string,
    tenantId: string,
    assignedToId: string | null,
    actorEmployeeId?: string,
  ): Promise<LeadResponseDto> {
    const existing = await leadsRepository.findById(id, tenantId);
    if (!existing) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    if (assignedToId) {
      const employeeExists = await leadsRepository.employeeExists(assignedToId, tenantId);
      if (!employeeExists) {
        throw new BadRequestError('Assigned employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
      }
    }

    if (existing.assignedToId === assignedToId) {
      return toLeadResponseDto(existing);
    }

    const lead = await this.runSerializable(async (tx) => {
      const previous = await leadsRepository.findById(id, tenantId, tx);
      if (!previous) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const updated = await leadsRepository.assign(id, tenantId, assignedToId, tx);
      await this.transferLeadTasks(tx, tenantId, [{ leadId: id, previousAssigneeId: previous.assignedToId }], assignedToId, actorEmployeeId);
      return updated;
    });
    const dto = toLeadResponseDto(lead);

    // ▸ Timeline: log assignment
    const previousName = existing.assignedTo
      ? `${(existing.assignedTo as any)?.user?.firstName || ''} ${(existing.assignedTo as any)?.user?.lastName || ''}`.trim()
      : 'Unassigned';
    const newName = dto.assignedTo
      ? `${dto.assignedTo.user?.firstName || ''} ${dto.assignedTo.user?.lastName || ''}`.trim()
      : 'Unassigned';

    await this.logActivity(tenantId, id, 'ASSIGNED',
      `Assigned: ${previousName} → ${newName}`,
      { previousAssignee: existing.assignedToId, newAssignee: assignedToId, actorEmployeeId }
    );

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: id,
      action: 'UPDATE', module: 'leads',
      description: `Lead assigned: ${previousName} → ${newName}`,
      metadata: { previousAssignee: existing.assignedToId, newAssignee: assignedToId },
    });

    logger.debug('[LeadsService] Lead assigned', { leadId: id, tenantId, assignedToId });

    return dto;
  }

  // ── BULK OPERATIONS ────────────────────────────────────────────────────

  /**
   * Bulk assign leads — with event emission for each
   */
  async bulkAssign(
    leadIds: string[],
    tenantId: string,
    assignedToId: string,
    dataAccess?: DataAccessContext,
    actorEmployeeId?: string,
  ): Promise<number> {
    const employeeExists = await leadsRepository.employeeExists(assignedToId, tenantId);
    if (!employeeExists) {
      throw new BadRequestError('Assigned employee not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
    }

    const accessibleLeadIds = await this.requireAccessibleBulkLeadIds(leadIds, tenantId, dataAccess);
    const result = await this.runSerializable(async (tx) => {
      const previous = await tx.lead.findMany({
        where: { tenantId, id: { in: accessibleLeadIds } },
        select: { id: true, assignedToId: true },
      });
      const updated = await leadsRepository.bulkAssign(accessibleLeadIds, tenantId, assignedToId, tx);
      await this.transferLeadTasks(tx, tenantId, previous.map(lead => ({ leadId: lead.id, previousAssigneeId: lead.assignedToId })), assignedToId, actorEmployeeId);
      return updated;
    });

    // ▸ Timeline: log bulk assignment
    for (const leadId of accessibleLeadIds) {
      await this.logActivity(tenantId, leadId, 'ASSIGNED', 'Bulk assigned', {
        assignedToId,
        bulkOperation: true,
      });
    }

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: leadIds[0] || '',
      action: 'UPDATE', module: 'leads',
      description: `Bulk assigned ${result.count} leads`,
      metadata: { leadIds: accessibleLeadIds, assignedToId, count: result.count },
    });

    logger.info('[LeadsService] Bulk assign', { count: result.count, tenantId });

    return result.count;
  }

  /**
   * Bulk update status — with lifecycle progression and event emission
   */
  async bulkUpdateStatus(
    leadIds: string[],
    tenantId: string,
    status: LeadStatus,
    dataAccess?: DataAccessContext,
  ): Promise<number> {
    // ▸ Lifecycle: compute lifecycle stage for the new status
    const newLifecycle = STATUS_TO_LIFECYCLE[status];
    const updateData: any = { status };
    if (newLifecycle) {
      updateData.lifecycleStage = newLifecycle;
    }

    const accessibleLeadIds = await this.requireAccessibleBulkLeadIds(leadIds, tenantId, dataAccess);
    if (status === 'QUALIFIED') {
      for (const leadId of accessibleLeadIds) await this.prepareQualifiedLead(leadId, tenantId);
    }
    const eventId = randomUUID();
    const where = mergeWhereWithAccess(
      { tenantId, id: { in: accessibleLeadIds } },
      buildLeadAccessWhere(dataAccess),
    );
    const deals = await this.runSerializable(async (tx) => {
      const include = {
        assignedTo: { include: { user: true } },
        leadSource: true,
        tags: { include: { tag: true } },
      };
      const currentLeads = await tx.lead.findMany({ where, include });
      if (currentLeads.length !== accessibleLeadIds.length) {
        throw new NotFoundError('One or more leads were not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      const byId = new Map(currentLeads.map((lead) => [lead.id, lead]));
      const createdDeals: Array<{ lead: any; dealResult: Awaited<ReturnType<LeadsService['createQualifiedLeadDeal']>> }> = [];
      for (const leadId of accessibleLeadIds) {
        const previous = byId.get(leadId)!;
        let lead = await tx.lead.update({
          where: { id_tenantId: { id: leadId, tenantId } },
          data: updateData,
          include,
        });
        if (status === 'QUALIFIED' && (previous.status !== 'QUALIFIED' || !previous.convertedToDealId)) {
          const dealResult = await this.createQualifiedLeadDeal(tx, tenantId, lead);
          if (dealResult.dealWasCreated) createdDeals.push({ lead, dealResult });
          lead = await tx.lead.findFirst({ where: { id: leadId, tenantId }, include }) || lead;
        }
        await this.enqueueStatusEvents(tx, tenantId, previous, lead, status, `${eventId}:${leadId}`);
      }
      return createdDeals;
    });
    for (const { lead, dealResult } of deals) {
      await this.logQualifiedDealCreation(tenantId, lead, dealResult);
    }

    // ▸ Timeline: retain the existing bulk operation audit behavior.
    for (const leadId of accessibleLeadIds) {
      await this.logActivity(tenantId, leadId, 'STATUS_CHANGE',
        `Bulk status change → ${status}${newLifecycle ? ` (lifecycle → ${newLifecycle})` : ''}`,
        { newStatus: status, newLifecycle, bulkOperation: true }
      );
    }

    // ▸ Audit: centralized audit trail
    activityLogger.log({
      tenantId, entityType: 'Lead', entityId: leadIds[0] || '',
      action: 'UPDATE', module: 'leads',
      description: `Bulk updated ${accessibleLeadIds.length} leads to status ${status}`,
      metadata: { leadIds: accessibleLeadIds, status, count: accessibleLeadIds.length },
    });

    logger.info('[LeadsService] Bulk status update', {
      count: accessibleLeadIds.length, tenantId, newStatus: status,
      lifecycleStage: newLifecycle,
    });

    return accessibleLeadIds.length;
  }

  // ── PIPELINE & STATS ──────────────────────────────────────────────────

  /**
   * Get pipeline data
   */
  async getPipeline(
    tenantId: string,
    filters?: {
      assignedToId?: string;
      leadSourceId?: string;
      temperature?: LeadTemperature;
    },
    dataAccess?: DataAccessContext,
  ): Promise<LeadPipelineDto[]> {
    const pipeline = await leadsRepository.getPipeline(tenantId, filters, dataAccess);

    return pipeline.map((stage) => ({
      status: stage.status,
      count: stage.count,
      totalValue: stage.totalValue,
      leads: stage.leads.map(toLeadResponseDto),
    }));
  }

  /**
   * Get lead statistics
   */
  async getStatistics(
    tenantId: string,
    startDate?: Date,
    endDate?: Date,
    dataAccess?: DataAccessContext,
  ): Promise<LeadStatisticsDto> {
    return leadsRepository.getStatistics(tenantId, startDate, endDate, dataAccess);
  }

  // ── ACCESS CONTROL ─────────────────────────────────────────────────────

  /**
   * Get lead for update/delete (with ownership check)
   */
  async getForModification(
    id: string,
    tenantId: string,
    employeeId: string,
    permissions: string[]
  ): Promise<LeadResponseDto> {
    const lead = await leadsRepository.findById(id, tenantId);

    if (!lead) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Check if user can modify all leads or only their own
    const canModifyAll = permissions.includes('leads.update') || permissions.includes('leads.delete');
    const isAssigned = lead.assignedToId === employeeId;
    const isCreator = lead.createdById === employeeId;

    if (!canModifyAll && !isAssigned && !isCreator) {
      throw new ForbiddenError(
        'You can only modify leads assigned to you or created by you',
        ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS
      );
    }

    return toLeadResponseDto(lead);
  }

  // ── CONVERSION ──────────────────────────────────────────────────────────

  /**
   * Convert a lead into crm-develop-style sales records:
   * Account/Organization (Client), primary Contact, and Deal (Project).
   *
   * Transactional: linked records, lead state, and domain events commit together.
   */
  async convertToClient(
    leadId: string,
    tenantId: string,
    options: ConvertLeadDto,
    actorUserId?: string,
  ): Promise<{ clientId: string; contactId?: string; dealId: string }> {
    // ── Validate ──────────────────────────────────────────────────────────
    const lead = await leadsRepository.findById(leadId, tenantId);

    if (!lead) {
      throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    if (lead.converted && lead.convertedToClientId && lead.convertedToDealId) {
      return {
        clientId: lead.convertedToClientId,
        contactId: lead.convertedToContactId || undefined,
        dealId: lead.convertedToDealId,
      };
    }
    if (lead.converted) {
      throw new BadRequestError(
        'Lead conversion is incomplete and requires review',
        ErrorCodes.VALIDATION_FAILED
      );
    }
    if (!lead.convertedToContactId && !lead.lastName && lead.firstName === lead.companyName) {
      throw new BadRequestError('Add a named contact to this company lead before converting it to a deal.', ErrorCodes.VALIDATION_FAILED);
    }

    // ── Atomic writes ─────────────────────────────────────────────────────
    // Normalize clientType: frontend sends 'COMPANY' but Prisma enum is 'BUSINESS'
    const normalizedClientType = (options.clientType === 'COMPANY' ? 'BUSINESS' : options.clientType || 'BUSINESS') as ClientType;
    const isBusinessClient = normalizedClientType === 'BUSINESS';
    const organizationName = lead.organization || lead.companyName || `${lead.firstName} ${lead.lastName}`;
    const leadFullName = [lead.firstName, lead.middleName, lead.lastName].filter(Boolean).join(' ');
    const dealValue = lead.potentialValue || lead.annualRevenue || null;
    const result: LeadConversionTransactionResult = await prisma.$transaction(async (tx) => {
      // Claim conversion inside the transaction. Concurrent requests for the
      // same lead cannot both create downstream CRM records.
      const claim = await tx.lead.updateMany({
        where: { id: leadId, tenantId, converted: false },
        data: { converted: true, convertedAt: new Date() },
      });
      if (claim.count === 0) {
        const convertedLead = await tx.lead.findFirst({
          where: { id: leadId, tenantId },
          select: {
            converted: true,
            convertedToClientId: true,
            convertedToContactId: true,
            convertedToDealId: true,
          },
        });
        if (
          convertedLead?.converted
          && convertedLead.convertedToClientId
          && convertedLead.convertedToDealId
        ) {
          return {
            alreadyConverted: true as const,
            clientId: convertedLead.convertedToClientId,
            contactId: convertedLead.convertedToContactId || undefined,
            dealId: convertedLead.convertedToDealId,
          };
        }
        throw new BadRequestError(
          'Lead conversion is already in progress or requires review',
          ErrorCodes.VALIDATION_FAILED
        );
      }

      // 1. Create account/organization — maps CRM Lead organization fields.
      const existingClient = lead.convertedToClientId
        ? await tx.client.findFirst({ where: { id: lead.convertedToClientId, tenantId } })
        : await tx.client.findFirst({
          where: {
            tenantId,
            OR: isBusinessClient
              ? [
                { clientName: { equals: organizationName, mode: 'insensitive' } },
                { companyName: { equals: organizationName, mode: 'insensitive' } },
              ]
              : lead.email ? [{ primaryEmail: { equals: lead.email, mode: 'insensitive' } }] : [
                { clientName: { equals: leadFullName, mode: 'insensitive' } },
              ],
          },
        });

      const client = existingClient || await tx.client.create({
        data: {
          tenantId,
          clientType: normalizedClientType,
          clientName:
            isBusinessClient
              ? organizationName
              : leadFullName,
          companyName: isBusinessClient ? organizationName : null,
          primaryEmail: lead.email || '',
          primaryPhone: lead.phone || lead.mobileNo || '',
          status: 'ACTIVE',
          assignedOwnerId: lead.assignedToId,
          internalNotes: lead.notes,
          streetAddress: lead.location || null,
          city: lead.city || null,
          province: lead.state || null,
          postalCode: lead.zipCode || null,
          // Lead source
          leadSource: lead.leadSource?.name || lead.leadSourceUTM || null,
          preferredContactMethod: lead.preferredContactMethod || null,
          bestTimeToContact: lead.bestTimeToContact || null,
          secondaryPhone: lead.secondaryPhone || null,
        },
      });

      // 2. Link the lead's contact without replacing an existing account primary.
      let contact = await findLeadContact(tx, tenantId, client.id, lead);
      const accountPrimaryContact = await tx.contact.findFirst({
        where: {
          tenantId,
          companyId: client.id,
          isPrimaryContact: true,
          ...(contact ? { id: { not: contact.id } } : {}),
        },
        select: { id: true },
      });

      if (!contact) {
        contact = await tx.contact.create({
          data: {
            tenantId,
            companyId: client.id,
            type: 'LEAD',
            contactName: leadFullName || organizationName,
            email: lead.email || '',
            officePhone: lead.phone,
            mobilePhone: lead.mobileNo,
            jobTitle: lead.jobTitle,
            isPrimaryContact: !accountPrimaryContact,
          },
        });
      } else if (contact.companyId !== client.id || !contact.isPrimaryContact) {
        contact = await tx.contact.update({
          where: { id: contact.id },
          data: {
            companyId: contact.companyId || client.id,
            isPrimaryContact: contact.isPrimaryContact || !accountPrimaryContact,
            jobTitle: contact.jobTitle || lead.jobTitle || undefined,
            mobilePhone: contact.mobilePhone || lead.mobileNo || undefined,
            officePhone: contact.officePhone || lead.phone || undefined,
          },
        });
      }

      // 3. Create/reuse deal — our Project model is the Sales Deal surface.
      const existingDeal = lead.convertedToDealId
        ? await tx.project.findFirst({ where: { id: lead.convertedToDealId, tenantId, deletedAt: null } })
        : await tx.project.findFirst({ where: { tenantId, leadId: lead.id, deletedAt: null } });
      if (existingDeal && existingDeal.clientId !== client.id) {
        throw new BadRequestError('The linked deal belongs to a different organization and requires review', ErrorCodes.VALIDATION_FAILED);
      }

      const deal = existingDeal || await tx.project.create({
        data: {
          tenantId,
          leadId: lead.id,
          clientId: client.id,
          name: `${organizationName} Deal`,
          description: lead.notes || lead.useCase || null,
          projectNumber: await this.generateDealNumber(tx, tenantId),
          status: 'ACTIVE',
          priority: lead.temperature === 'HOT' ? 'HIGH' : 'NORMAL',
          projectType: 'OTHER',
          salesRepId: lead.assignedToId,
          projectManagerId: lead.assignedToId,
          organization: client.id,
          organizationName,
          nextStep: lead.nextStep || null,
          dealStatus: 'Qualification',
          dealOwnerId: lead.assignedToId,
          probability: 25,
          expectedDealValue: dealValue,
          dealValue,
          expectedClosureDate: lead.followUpDateTime || null,
          sourceId: lead.leadSourceId || null,
          leadName: leadFullName || organizationName,
          website: lead.website || null,
          noOfEmployees: lead.companySize || null,
          jobTitle: lead.jobTitle || null,
          territory: lead.territory || null,
          annualRevenue: lead.annualRevenue || null,
          salutation: lead.salutation || null,
          firstName: lead.firstName || null,
          lastName: lead.lastName || null,
          email: lead.email || null,
          mobileNo: lead.mobileNo || lead.phone || null,
          phone: lead.phone || lead.mobileNo || null,
          gender: lead.gender || null,
          contactId: contact?.id || null,
          total: dealValue,
          netTotal: dealValue,
          currency: 'CAD',
          createdById: lead.createdById || null,
        },
      });

      if (contact) {
        await tx.contactDeal.upsert({
          where: { contactId_dealId: { contactId: contact.id, dealId: deal.id } },
          create: {
            tenantId,
            contactId: contact.id,
            dealId: deal.id,
            role: 'Decision Maker',
            isPrimary: true,
          },
          update: {},
        });
      }

      // 4. Mark lead as converted and store all crm-develop-style links.
      const convertedLead = await tx.lead.update({
        where: { id_tenantId: { id: leadId, tenantId } },
        data: {
          status: 'WON',
          converted: true,
          convertedAt: new Date(),
          convertedToClientId: client.id,
          convertedToContactId: contact?.id || null,
          convertedToDealId: deal.id,
        },
      });
      await this.enqueueStatusEvents(tx, tenantId, lead, convertedLead, 'WON', `conversion:${leadId}`);

      if (!existingClient) {
        await domainEventOutbox.enqueue(tx, 'client.created', {
          tenantId,
          clientId: client.id,
          clientName: client.clientName,
          clientType: client.clientType,
          ownerUserId: actorUserId,
        }, { entityType: 'Client', entityId: client.id, dedupeKey: `client.created:${client.id}` });
      }
      if (!existingDeal) {
        await domainEventOutbox.enqueue(tx, 'deal.created', {
          tenantId,
          dealId: deal.id,
          projectId: deal.id,
          dealName: deal.name,
          clientId: client.id,
          contactId: contact?.id,
          leadId,
          value: dealValue ? Number(dealValue) : 0,
          probability: 25,
          ownerId: lead.assignedToId || undefined,
          stageName: 'Qualification',
          expectedCloseDate: lead.followUpDateTime || undefined,
        }, { entityType: 'Deal', entityId: deal.id, dedupeKey: `deal.created:${deal.id}` });
      }
      await domainEventOutbox.enqueue(tx, 'lead.converted', {
        tenantId,
        leadId,
        leadName: leadFullName,
        clientId: client.id,
        contactId: contact?.id,
        dealId: deal.id,
        clientType: normalizedClientType,
        convertedByUserId: actorUserId || '',
        ownerUserId: lead.assignedTo?.user?.id,
      }, { entityType: 'Lead', entityId: leadId, dedupeKey: `lead.converted:${leadId}` });

      return { alreadyConverted: false as const, client, contact, deal };
    });

    if (result.alreadyConverted) {
      return {
        clientId: result.clientId,
        contactId: result.contactId,
        dealId: result.dealId,
      };
    }

    // Timeline: log conversion activity on the lead
    await this.logActivity(tenantId, leadId, 'CONVERTED', 'Lead converted to account, contact and deal', {
      clientId: result.client.id,
      clientName: result.client.clientName,
      clientType: normalizedClientType,
      contactId: result.contact?.id,
      dealId: result.deal.id,
      dealName: result.deal.name,
    });

    // Lifecycle: new client → ONBOARDING
    await clientLifecycleService.progressTo(result.client.id, tenantId, 'ONBOARDING');

    logger.info('[LeadsService] Lead converted to client', {
      leadId,
      clientId: result.client.id,
      contactId: result.contact?.id,
      dealId: result.deal.id,
      tenantId,
    });

    return {
      clientId: result.client.id,
      contactId: result.contact?.id,
      dealId: result.deal.id,
    };
  }

  private async generateDealNumber(tx: any, tenantId: string): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `DEAL-${year}-`;
    const latest = await tx.project.findFirst({
      where: { tenantId, projectNumber: { startsWith: prefix } },
      orderBy: { projectNumber: 'desc' },
      select: { projectNumber: true },
    });
    const latestSeq = latest?.projectNumber ? Number(latest.projectNumber.split('-').pop()) || 0 : 0;
    return `${prefix}${String(latestSeq + 1).padStart(4, '0')}`;
  }

  // ── PRIVATE HELPERS ────────────────────────────────────────────────────

  /**
   * Auto-detect lead source when the source is not explicitly selected.
   * Priority: UTM -> form origin -> referral -> Website.
   */
  private async applyLeadSourceAutoDetection(
    tenantId: string,
    data: CreateLeadDto,
    requestMetadata?: LeadSourceRequestMetadata
  ): Promise<string | undefined> {
    const metadata: LeadSourceRequestMetadata = {
      ...requestMetadata,
      utmSource: data.leadSourceUTM || requestMetadata?.utmSource || null,
      utmMedium: data.leadMediumUTM || requestMetadata?.utmMedium || null,
      utmCampaign: data.leadCampaignUTM || requestMetadata?.utmCampaign || null,
      landingPageUrl: data.landingPageURL || requestMetadata?.landingPageUrl || null,
    };

    if (!data.leadSourceUTM && metadata.utmSource) data.leadSourceUTM = metadata.utmSource;
    if (!data.leadMediumUTM && metadata.utmMedium) data.leadMediumUTM = metadata.utmMedium;
    if (!data.leadCampaignUTM && metadata.utmCampaign) data.leadCampaignUTM = metadata.utmCampaign;
    if (!data.landingPageURL && metadata.landingPageUrl) data.landingPageURL = metadata.landingPageUrl;

    if (data.leadSourceId) return undefined;

    const detected = detectLeadSource(metadata);

    const normalizedSourceName = detected.sourceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const normalizedUtm = (metadata.utmSource || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

    const nameCandidates = Array.from(
      new Set([detected.sourceName, metadata.utmSource].filter(Boolean) as string[])
    );
    const slugCandidates = Array.from(
      new Set([detected.normalizedKey, normalizedSourceName, normalizedUtm].filter(Boolean))
    );

    const explicitFilters: Array<Record<string, unknown>> = [
      ...nameCandidates.map((name) => ({
        name: { equals: name, mode: 'insensitive' as const },
      })),
      ...slugCandidates.map((slug) => ({
        slug: { equals: slug, mode: 'insensitive' as const },
      })),
    ];

    let matchedSource: { id: string; name: string } | null = null;

    if (explicitFilters.length > 0) {
      matchedSource = await prisma.leadSource.findFirst({
        where: { tenantId, isActive: true, OR: explicitFilters as any },
        select: { id: true, name: true },
      });
    }

    if (!matchedSource) {
      matchedSource = await prisma.leadSource.findFirst({
        where: { tenantId, isActive: true, sourceType: detected.sourceType },
        select: { id: true, name: true },
      });
    }

    if (matchedSource) {
      data.leadSourceId = matchedSource.id;
    }

    logger.debug('[LeadsService] Lead source auto-detected', {
      tenantId,
      matchedBy: detected.matchedBy,
      sourceType: detected.sourceType,
      sourceName: matchedSource?.name || detected.sourceName,
      leadSourceId: matchedSource?.id,
    });

    return matchedSource?.name || detected.sourceName;
  }

  private async generateLeadNumber(tenantId: string): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `LD-${year}-`;

    const latestLeadForYear = await prisma.lead.findFirst({
      where: {
        tenantId,
        leadNumber: { startsWith: prefix },
      },
      orderBy: { leadNumber: 'desc' },
      select: { leadNumber: true },
    });

    const latestSequence = latestLeadForYear?.leadNumber
      ? Number(latestLeadForYear.leadNumber.slice(prefix.length))
      : 0;
    const nextSequence = Number.isFinite(latestSequence) ? latestSequence + 1 : 1;

    return `${prefix}${String(nextSequence).padStart(4, '0')}`;
  }

  /**
   * Resolve territory-based assignment if configured.
   */
  private async findTerritoryAssignee(
    tenantId: string,
    data: CreateLeadDto
  ): Promise<{ employeeId: string; sourceId: string } | null> {
    const territorySources = await prisma.leadSource.findMany({
      where: {
        tenantId,
        isActive: true,
        assignmentMethod: 'TERRITORY',
      },
      select: {
        id: true,
        assignedUserId: true,
        territoryRules: true,
      },
    });

    if (!territorySources.length) {
      return null;
    }

    for (const source of territorySources) {
      const rules = this.normalizeTerritoryRules(source.territoryRules);
      if (!rules.length) continue;

      for (const rule of rules) {
        if (!this.territoryRuleMatchesLead(rule, data)) {
          continue;
        }

        const employee = await this.resolveTerritoryEmployee(
          tenantId,
          rule,
          source.assignedUserId || null
        );

        if (employee) {
          return { employeeId: employee.id, sourceId: source.id };
        }
      }
    }

    return null;
  }

  private normalizeTerritoryRules(rawRules: unknown): Record<string, unknown>[] {
    if (!rawRules) return [];

    if (Array.isArray(rawRules)) {
      return rawRules.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
    }

    if (typeof rawRules === 'object') {
      const rulesObject = rawRules as Record<string, unknown>;
      const nested = rulesObject.rules || rulesObject.territories;

      if (Array.isArray(nested)) {
        return nested.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
      }

      return [rulesObject];
    }

    return [];
  }

  private getRuleValue(rule: Record<string, unknown>, keys: string[]): string | null {
    for (const key of keys) {
      const directValue = rule[key];
      if (typeof directValue === 'string' && directValue.trim()) {
        return directValue.trim();
      }

      const locationObject = rule.location;
      if (locationObject && typeof locationObject === 'object') {
        const nestedValue = (locationObject as Record<string, unknown>)[key];
        if (typeof nestedValue === 'string' && nestedValue.trim()) {
          return nestedValue.trim();
        }
      }
    }

    return null;
  }

  private territoryRuleMatchesLead(rule: Record<string, unknown>, data: CreateLeadDto): boolean {
    const ruleState = this.getRuleValue(rule, ['province', 'state']);
    const ruleCity = this.getRuleValue(rule, ['city']);
    const ruleZip = this.getRuleValue(rule, ['zipCode', 'zip', 'postalCode']);
    const ruleAddressContains = this.getRuleValue(rule, ['addressContains', 'area', 'location']);

    const leadState = this.normalizeLocationToken(data.state);
    const leadCity = this.normalizeLocationToken(data.city);
    const leadZip = this.normalizeLocationToken(data.zipCode);
    const leadAddress = this.normalizeLocationToken(data.location);

    const hasRuleConstraint = Boolean(ruleState || ruleCity || ruleZip || ruleAddressContains);
    if (!hasRuleConstraint) return false;

    if (ruleState && this.normalizeLocationToken(ruleState) !== leadState) {
      return false;
    }

    if (ruleCity && this.normalizeLocationToken(ruleCity) !== leadCity) {
      return false;
    }

    if (ruleZip) {
      const normalizedRuleZip = this.normalizeLocationToken(ruleZip).replace(/\s+/g, '');
      const normalizedLeadZip = leadZip.replace(/\s+/g, '');

      if (!normalizedLeadZip) return false;

      if (normalizedRuleZip.endsWith('*')) {
        const prefix = normalizedRuleZip.slice(0, -1);
        if (!normalizedLeadZip.startsWith(prefix)) {
          return false;
        }
      } else if (normalizedRuleZip !== normalizedLeadZip) {
        return false;
      }
    }

    if (ruleAddressContains) {
      const normalizedAddressNeedle = this.normalizeLocationToken(ruleAddressContains);
      if (!leadAddress.includes(normalizedAddressNeedle)) {
        return false;
      }
    }

    return true;
  }

  private async resolveTerritoryEmployee(
    tenantId: string,
    rule: Record<string, unknown>,
    sourceAssignedUserId: string | null
  ): Promise<{ id: string } | null> {
    const ruleEmployeeId = this.getRuleValue(rule, ['ownerEmployeeId', 'employeeId', 'assignedToId']);
    if (ruleEmployeeId) {
      const employee = await prisma.employee.findFirst({
        where: { tenantId, id: ruleEmployeeId, isActive: true },
        select: { id: true },
      });
      if (employee) return employee;
    }

    const ruleUserId = this.getRuleValue(rule, ['ownerUserId', 'userId']) || sourceAssignedUserId;
    if (!ruleUserId) return null;

    return prisma.employee.findFirst({
      where: {
        tenantId,
        userId: ruleUserId,
        isActive: true,
      },
      select: { id: true },
    });
  }

  private normalizeLocationToken(value?: string | null): string {
    return (value || '').trim().toLowerCase();
  }

  /**
   * Log a lead activity entry for the timeline
   */
  private async logActivity(
    tenantId: string,
    leadId: string,
    type: string,
    title: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, tenantId },
        select: { id: true },
      });
      if (!lead) {
        logger.warn('[LeadsService] Refused activity log for a lead outside the tenant', {
          tenantId,
          leadId,
          type,
        });
        return;
      }

      await prisma.leadActivity.create({
        data: {
          leadId,
          type,
          title,
          description: title,
          metadata: metadata as any,
        },
      });
    } catch (err) {
      // Non-blocking: don't fail the main operation if activity logging fails
      logger.warn('[LeadsService] Failed to log activity', { leadId, type, err });
    }
  }

  private async requireAccessibleBulkLeadIds(
    leadIds: string[],
    tenantId: string,
    dataAccess?: DataAccessContext,
  ): Promise<string[]> {
    const uniqueLeadIds = Array.from(new Set(leadIds));
    const where = mergeWhereWithAccess(
      { tenantId, id: { in: uniqueLeadIds } },
      buildLeadAccessWhere(dataAccess),
    );
    const leads = await prisma.lead.findMany({ where, select: { id: true } });

    if (leads.length !== uniqueLeadIds.length) {
      throw new NotFoundError('One or more leads were not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    return leads.map((lead) => lead.id);
  }

  /**
   * Detect which fields changed between existing record and update data
   */
  private detectChangedFields(existing: any, data: UpdateLeadDto): string[] {
    const trackableFields = [
      'firstName', 'lastName', 'email', 'phone', 'companyName',
      'jobTitle', 'website', 'location', 'status', 'temperature',
      'potentialValue', 'notes', 'assignedToId', 'leadSourceId',
      'leadOwnerType', 'leadOwnerEmployeeId',
      'city', 'state', 'zipCode', 'urgencyLevel', 'preferredContactMethod',
      'bestTimeToContact', 'issueDescription',
      'confirmedName', 'confirmedPhone', 'confirmedEmail', 'confirmedAddress',
      'secondaryPhone', 'isDecisionMaker',
      'budgetRange', 'workTimeline',
      'financingNeeded', 'gettingOtherQuotes', 'topPriority',
      'leadScore', 'disqualifiedReason', 'nextStep', 'qualificationCallNotes',
    ];
    const changed: string[] = [];

    for (const field of trackableFields) {
      if (field in data && (data as any)[field] !== (existing as any)[field]) {
        changed.push(field);
      }
    }

    return changed;
  }

  private async transferLeadTasks(
    tx: Prisma.TransactionClient,
    tenantId: string,
    leads: Array<{ leadId: string; previousAssigneeId: string | null }>,
    assignedToId: string | null,
    actorEmployeeId?: string,
  ): Promise<void> {
    for (const { leadId, previousAssigneeId } of leads) {
      // An unowned lead has no former owner's work to transfer. Tasks explicitly
      // assigned to another teammate remain with that teammate.
      if (!previousAssigneeId || previousAssigneeId === assignedToId) continue;
      const where = {
        tenantId,
        leadId,
        assignedToId: previousAssigneeId,
        status: { notIn: [TaskStatus.DONE, TaskStatus.COMPLETED, TaskStatus.CANCELLED] },
      };
      const tasks = await tx.task.findMany({ where, select: { id: true, status: true } });
      if (tasks.length === 0) continue;
      await tx.task.updateMany({
        where: { ...where, id: { in: tasks.map(task => task.id) } },
        data: { assignedToId },
      });
      await tx.leadActivity.create({ data: {
        leadId,
        type: 'TASK_HANDOFF',
        title: `${tasks.length} open task${tasks.length === 1 ? '' : 's'} transferred`,
        metadata: {
          previousAssigneeId,
          newAssigneeId: assignedToId,
          actorEmployeeId: actorEmployeeId || null,
          tasks: tasks.map(task => ({ id: task.id, status: task.status })),
        },
      } });
    }
  }

  private async runSerializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await prisma.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const prismaError = error && typeof error === 'object'
          ? error as { code?: string; meta?: { target?: string | string[] } }
          : null;
        const target = prismaError?.meta?.target;
        const dealNumberCollision = prismaError?.code === 'P2002'
          && (Array.isArray(target)
            ? target.includes('tenantId') && target.includes('projectNumber')
            : typeof target === 'string' && target.includes('tenantId') && target.includes('projectNumber'));
        const retryable = prismaError?.code === 'P2034' || dealNumberCollision;
        if (!retryable || attempt === maxAttempts) throw error;
      }
    }
    throw new Error('Serializable transaction retry limit exceeded');
  }
}

export const leadsService = new LeadsService();
