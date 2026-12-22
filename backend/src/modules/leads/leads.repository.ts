import { prisma } from '../../config/database';
import { LeadStatus, LeadTemperature, Prisma } from '@prisma/client';
import { CreateLeadDto, UpdateLeadDto, LeadQueryDto } from './leads.dto';
import {
  DataAccessContext,
  buildLeadAccessWhere,
  mergeWhereWithAccess,
} from '../../common/access/data-access';

export class LeadsRepository {
  // Default includes for lead queries
  private readonly defaultInclude = {
    leadSource: true,
    leadOwnerEmployee: { include: { user: { select: { firstName: true, lastName: true } } } },
    assignedTo: {
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            avatar: true,
          },
        },
      },
    },
    createdBy: {
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    },
    tags: {
      include: {
        tag: true,
      },
    },
    contactedDetails: true,
    convertedToClient: {
      select: { id: true, clientName: true, primaryEmail: true },
    },
    convertedToContact: {
      select: { id: true, contactName: true, email: true },
    },
    convertedToDeal: {
      select: { id: true, name: true, dealStatus: true, dealValue: true },
    },
  };

  /**
   * Create a new lead
   */
  async create(
    tenantId: string,
    data: CreateLeadDto,
    createdById?: string,
    onCreated?: (tx: Prisma.TransactionClient, lead: any) => Promise<void>,
  ) {
    const { tagIds, ...leadData } = data;
    const create = (client: Pick<Prisma.TransactionClient, 'lead'>) => client.lead.create({
      data: {
        ...leadData,
        tenantId,
        leadScoreScale: data.leadScore == null ? null : 100,
        createdById,
        companyName: data.companyName || data.organization || '',
        organization: data.organization || data.companyName || null,
        phone: data.phone || data.mobileNo || null,
        mobileNo: data.mobileNo || data.phone || null,
        potentialValue: data.potentialValue ? new Prisma.Decimal(data.potentialValue) : null,
        annualRevenue: data.annualRevenue ? new Prisma.Decimal(data.annualRevenue) : null,
        tags: tagIds?.length
          ? {
            create: tagIds.map((tagId) => ({
              tag: { connect: { id: tagId } },
            })),
          }
          : undefined,
      },
      include: this.defaultInclude,
    });

    if (!onCreated) return create(prisma);

    return prisma.$transaction(async (tx) => {
      const lead = await create(tx);
      await onCreated(tx, lead);
      return lead;
    });
  }

  /**
   * Find lead by ID
   */
  async findById(id: string, tenantId: string, client: Pick<Prisma.TransactionClient, 'lead'> = prisma) {
    return client.lead.findFirst({
      where: { id, tenantId },
      include: this.defaultInclude,
    });
  }

  /**
   * Find leads with filters and pagination
   */
  async findMany(tenantId: string, query: LeadQueryDto, dataAccess?: DataAccessContext) {
    const {
      page: rawPage = 1,
      limit: rawLimit = 20,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      search,
      status,
      temperature,
      leadSourceId,
      leadOwnerType,
      leadOwnerEmployeeId,
      createdById,
      assignedToId,
      convertedToClientId,
      convertedToContactId,
      convertedToDealId,
      startDate,
      endDate,
      minValue,
      maxValue,
    } = query;

    const page = Number(rawPage) || 1;
    const limit = Number(rawLimit) || 20;

    const baseWhere: Prisma.LeadWhereInput = {
      tenantId,
      ...(status && { status }),
      ...(temperature && { temperature }),
      ...(leadSourceId && { leadSourceId }),
      ...(leadOwnerType && { leadOwnerType }),
      ...(leadOwnerEmployeeId && { leadOwnerEmployeeId }),
      ...(createdById && { createdById: createdById === 'system' ? null : createdById }),
      ...(assignedToId && { assignedToId: assignedToId === 'unassigned' ? null : assignedToId }),
      ...(convertedToClientId && { convertedToClientId }),
      ...(convertedToContactId && { convertedToContactId }),
      ...(convertedToDealId && { convertedToDealId }),
      ...(startDate || endDate
        ? {
          createdAt: {
            ...(startDate && { gte: startDate }),
            ...(endDate && { lte: endDate }),
          },
        }
        : {}),
      ...(minValue !== undefined || maxValue !== undefined
        ? {
          potentialValue: {
            ...(minValue !== undefined && { gte: minValue }),
            ...(maxValue !== undefined && { lte: maxValue }),
          },
        }
        : {}),
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { companyName: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search, mode: 'insensitive' } },
          { location: { contains: search, mode: 'insensitive' } },
          { city: { contains: search, mode: 'insensitive' } },
          { zipCode: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };
    const where = mergeWhereWithAccess(baseWhere, buildLeadAccessWhere(dataAccess));

    // Build orderBy
    let orderBy: Prisma.LeadOrderByWithRelationInput = {};
    if (sortBy === 'name') {
      orderBy = { firstName: sortOrder };
    } else if (sortBy === 'value') {
      orderBy = { potentialValue: sortOrder };
    } else {
      orderBy = { [sortBy]: sortOrder };
    }

    const [data, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        include: this.defaultInclude,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.lead.count({ where }),
    ]);

    return { data, total };
  }

  /**
   * Update lead
   */
  async update(
    id: string,
    tenantId: string,
    data: UpdateLeadDto,
    client: Pick<Prisma.TransactionClient, 'lead' | 'leadTag'> = prisma,
  ) {
    // Verify tenant ownership
    const existing = await client.lead.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error('Lead not found or access denied');

    const { tagIds, ...leadData } = data;
    const scoreChanged = data.leadScore !== undefined && data.leadScore !== existing.leadScore;

    // If tagIds provided, update tags
    if (tagIds !== undefined) {
      // Delete existing tags
      await client.leadTag.deleteMany({
        where: { leadId: id },
      });

      // Create new tags
      if (tagIds.length > 0) {
        await client.leadTag.createMany({
          data: tagIds.map((tagId) => ({
            leadId: id,
            tagId,
          })),
        });
      }
    }

    return client.lead.update({
      where: { id_tenantId: { id, tenantId } },
      data: {
        ...leadData,
        // Full-payload saves must not overwrite a concurrent score or its provenance.
        leadScore: scoreChanged ? data.leadScore : undefined,
        leadScoreScale: scoreChanged ? (data.leadScore === null ? null : 100) : undefined,
        companyName: data.companyName !== undefined || data.organization !== undefined
          ? data.companyName || data.organization || null
          : undefined,
        organization: data.organization !== undefined || data.companyName !== undefined
          ? data.organization || data.companyName || null
          : undefined,
        // Each number changes only when it is sent (NEW-047): a phone edit must not overwrite a
        // separate mobile number. A cleared value falls back to the other number.
        phone: data.phone !== undefined
          ? data.phone || data.mobileNo || null
          : undefined,
        mobileNo: data.mobileNo !== undefined
          ? data.mobileNo || data.phone || null
          : undefined,
        potentialValue: data.potentialValue !== undefined
          ? data.potentialValue
            ? new Prisma.Decimal(data.potentialValue)
            : null
          : undefined,
        annualRevenue: data.annualRevenue !== undefined
          ? data.annualRevenue
            ? new Prisma.Decimal(data.annualRevenue)
            : null
          : undefined,
      },
      include: this.defaultInclude,
    });
  }

  /**
   * Delete lead
   */
  async delete(id: string, tenantId: string) {
    return prisma.lead.deleteMany({
      where: { id, tenantId },
    });
  }

  /**
   * Update lead status
   */
  async updateStatus(id: string, tenantId: string, status: LeadStatus) {
    // Verify tenant ownership
    const existing = await prisma.lead.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error('Lead not found or access denied');

    return prisma.lead.update({
      where: { id_tenantId: { id, tenantId } },
      data: { status },
      include: this.defaultInclude,
    });
  }

  /**
   * Assign lead to employee
   */
  async assign(
    id: string,
    tenantId: string,
    assignedToId: string | null,
    client: Pick<Prisma.TransactionClient, 'lead'> = prisma,
  ) {
    // Verify tenant ownership
    const existing = await client.lead.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error('Lead not found or access denied');

    return client.lead.update({
      where: { id_tenantId: { id, tenantId } },
      data: { assignedToId },
      include: this.defaultInclude,
    });
  }

  /**
   * Bulk assign leads
   */
  async bulkAssign(
    ids: string[],
    tenantId: string,
    assignedToId: string,
    client: Pick<Prisma.TransactionClient, 'lead'> = prisma,
  ) {
    return client.lead.updateMany({
      where: {
        id: { in: ids },
        tenantId,
      },
      data: { assignedToId },
    });
  }

  /**
   * Bulk update status
   */
  async bulkUpdateStatus(ids: string[], tenantId: string, status: LeadStatus) {
    return prisma.lead.updateMany({
      where: {
        id: { in: ids },
        tenantId,
      },
      data: { status },
    });
  }

  /**
   * Mark lead as converted
   */
  async markConverted(id: string, tenantId: string, clientId: string, contactId?: string | null, dealId?: string | null) {
    // Verify tenant ownership
    const existing = await prisma.lead.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error('Lead not found or access denied');

    return prisma.lead.update({
      where: { id_tenantId: { id, tenantId } },
      data: {
        status: 'WON',
        convertedAt: new Date(),
        convertedToClientId: clientId,
        convertedToContactId: contactId ?? undefined,
        convertedToDealId: dealId ?? undefined,
      },
      include: this.defaultInclude,
    });
  }

  /**
   * Get pipeline data (leads grouped by status)
   */
  async getPipeline(tenantId: string, filters?: {
    assignedToId?: string;
    leadSourceId?: string;
    temperature?: LeadTemperature;
  }, dataAccess?: DataAccessContext) {
    const baseWhere: Prisma.LeadWhereInput = {
      tenantId,
      ...(filters?.assignedToId && { assignedToId: filters.assignedToId }),
      ...(filters?.leadSourceId && { leadSourceId: filters.leadSourceId }),
      ...(filters?.temperature && { temperature: filters.temperature }),
    };
    const where = mergeWhereWithAccess(baseWhere, buildLeadAccessWhere(dataAccess));

    const statuses: LeadStatus[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];

    const pipeline = await Promise.all(
      statuses.map(async (status) => {
        const [leads, aggregation] = await Promise.all([
          prisma.lead.findMany({
            where: { ...where, status },
            include: this.defaultInclude,
            orderBy: { createdAt: 'desc' },
          }),
          prisma.lead.aggregate({
            where: { ...where, status },
            _count: { id: true },
            _sum: { potentialValue: true },
          }),
        ]);

        return {
          status,
          count: aggregation._count.id,
          totalValue: Number(aggregation._sum.potentialValue || 0),
          leads,
        };
      })
    );

    return pipeline;
  }

  /**
   * Get lead statistics
   */
  async getStatistics(tenantId: string, startDate?: Date, endDate?: Date, dataAccess?: DataAccessContext) {
    const dateFilter = startDate || endDate
      ? {
        createdAt: {
          ...(startDate && { gte: startDate }),
          ...(endDate && { lte: endDate }),
        },
      }
      : {};

    const baseWhere = mergeWhereWithAccess(
      { tenantId, ...dateFilter },
      buildLeadAccessWhere(dataAccess),
    );

    const [
      total,
      byStatus,
      byTemperature,
      bySource,
      valueStats,
      convertedCount,
      thisMonthNew,
      thisMonthConverted,
    ] = await Promise.all([
      // Total count
      prisma.lead.count({ where: baseWhere }),

      // By status
      prisma.lead.groupBy({
        by: ['status'],
        where: baseWhere,
        _count: { status: true },
      }),

      // By temperature
      prisma.lead.groupBy({
        by: ['temperature'],
        where: baseWhere,
        _count: { temperature: true },
      }),

      // By source
      prisma.lead.groupBy({
        by: ['leadSourceId'],
        where: { ...baseWhere, leadSourceId: { not: null } },
        _count: { leadSourceId: true },
      }),

      // Value statistics
      prisma.lead.aggregate({
        where: baseWhere,
        _sum: { potentialValue: true },
        _avg: { potentialValue: true },
      }),

      // Converted count
      prisma.lead.count({
        where: { ...baseWhere, status: 'WON' },
      }),

      // New this month
      prisma.lead.count({
        where: {
          tenantId,
          createdAt: {
            gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
          },
        },
      }),

      // Converted this month
      prisma.lead.count({
        where: {
          tenantId,
          status: 'WON',
          convertedAt: {
            gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
          },
        },
      }),
    ]);

    // Get source names
    const sourceIds = bySource.map((s) => s.leadSourceId).filter(Boolean) as string[];
    const sources = await prisma.leadSource.findMany({
      where: { id: { in: sourceIds } },
      select: { id: true, name: true },
    });

    const sourceMap = new Map(sources.map((s) => [s.id, s.name]));

    return {
      total,
      byStatus: byStatus.reduce(
        (acc, curr) => ({ ...acc, [curr.status]: curr._count.status }),
        {} as Record<LeadStatus, number>
      ),
      byTemperature: byTemperature.reduce(
        (acc, curr) => ({ ...acc, [curr.temperature]: curr._count.temperature }),
        {} as Record<LeadTemperature, number>
      ),
      bySource: bySource.map((s) => ({
        sourceId: s.leadSourceId!,
        sourceName: sourceMap.get(s.leadSourceId!) || 'Unknown',
        count: s._count.leadSourceId,
      })),
      totalValue: Number(valueStats._sum.potentialValue || 0),
      averageValue: Number(valueStats._avg.potentialValue || 0),
      conversionRate: total > 0 ? (convertedCount / total) * 100 : 0,
      newThisMonth: thisMonthNew,
      convertedThisMonth: thisMonthConverted,
    };
  }

  /**
   * Check if employee exists in tenant
   */
  async employeeExists(employeeId: string, tenantId: string): Promise<boolean> {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId, isActive: true },
    });
    return !!employee;
  }

  /**
   * Check if lead source exists in tenant
   */
  async leadSourceExists(leadSourceId: string, tenantId: string): Promise<boolean> {
    const source = await prisma.leadSource.findFirst({
      where: { id: leadSourceId, tenantId },
    });
    return !!source;
  }

  /**
   * Check if tags exist in tenant
   */
  async tagsExist(tagIds: string[], tenantId: string): Promise<boolean> {
    const count = await prisma.tag.count({
      where: { id: { in: tagIds }, tenantId },
    });
    return count === tagIds.length;
  }
}

export const leadsRepository = new LeadsRepository();
